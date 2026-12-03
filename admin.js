import { clearPublicationReviewNotice, clearPublicationExpiry, isPublicPublication, reportReasons, uid } from "./public/model.js";
import { checkPublication, publicationIssue } from "./public/moderation.js";

const pageSize = 40;
const requestModerationWindow = 24 * 60 * 60 * 1000;

function paginate(items, page, summarize) {
  const offset = (page - 1) * pageSize;
  return {
    items: items.slice(offset, offset + pageSize).map(summarize),
    total: items.length,
    hasNext: offset + pageSize < items.length,
  };
}

export function readAdmin(state, section, page, id, verification, fail) {
  const users = new Map(state.users.map((user) => [user.id, user]));
  const name = (id) => users.get(id)?.name ?? "Участник";
  if (section === "reports") {
    const posts = new Map(state.posts.map((post) => [post.id, post]));
    return paginate(state.reports?.filter((report) => !report.resolved) ?? [], page, (report) => {
      const post = posts.get(report.post);
      return {
        id: report.id, title: post?.title ?? "Публикация недоступна", kind: post?.kind,
        reason: reportReasons[report.reason], reporter: name(report.reporter),
        author: name(post?.owner), description: post?.description, at: report.at,
        canRemove: Boolean(post && !post.moderatedAt),
      };
    });
  }
  if (section === "users")
    return paginate(state.users, page, (user) => ({
      id: user.id,
      name: user.name,
      building: user.building,
      floor: user.floor,
      blocked: user.blocked === true,
      verification: verification.profile(user).status,
      hasVerificationNumbers: verification.hasResidentDetails(user.id),
      canBlock: !verification.isReviewer(user) && !user.blocked,
    }));
  if (["posts", "publication-review", "catalog-review"].includes(section)) {
    const posts = section === "posts" ? state.posts : state.posts
      .filter((post) => post.status === "pending-review" && !users.get(post.owner)?.blocked)
      .filter((post) => section !== "catalog-review" || post.kind === "item")
      .reverse();
    return paginate(posts, page, ({ expiryTicket, ...post }) => ({
      ...post,
      author: name(post.owner),
      authorBlocked: users.get(post.owner)?.blocked === true,
    }));
  }
  if (section === "chats") {
    const titles = new Map(state.posts.map((post) => [post.id, post.title]));
    const summary = (chat) => ({
      id: chat.id,
      owner: name(chat.owner),
      guest: name(chat.guest),
      title: titles.get(chat.post) ?? "Публикация недоступна",
      count: chat.messages.length,
    });
    if (!id) return paginate(state.chats, page, summary);
    const chat = state.chats.find((chat) => chat.id === id);
    if (!chat) fail(404, "Чат не найден");
    return {
      ...summary(chat),
      ...paginate(chat.messages, page, ({ from, text, at }) => ({
        name: name(from),
        text,
        at,
      })),
    };
  }
  fail(404, "Раздел не найден");
}

export function removePublication(state, id, fail) {
  const post = state.posts.find((post) => post.id === id);
  if (!post) fail(404, "Публикация не найдена");
  if (post.moderatedAt) return;
  clearPublicationExpiry(state, post);
  if (post.status === "pending-review") clearPublicationReviewNotice(state, id);
  post.moderatedAt = Date.now();
  post.withdrawn = true;
  if (post.status !== "busy") post.status = "closed";
  for (const user of state.users)
    user.favorites = user.favorites.filter((favorite) => favorite !== id);
}

export function reportPublication(state, reporter, data, adminIds, fail) {
  if (!adminIds.size) fail(503, "Модерация временно недоступна");
  if (!Object.hasOwn(reportReasons, data?.reason)) fail(400, "Выберите причину жалобы");
  const post = state.posts.find((entry) => entry.id === data.post);
  if (!isPublicPublication(post) || post.owner === reporter ||
      state.users.find((user) => user.id === post.owner)?.blocked)
    fail(404, "Публикация недоступна");
  const reports = state.reports ??= [];
  if (reports.some((report) => report.post === post.id && report.reporter === reporter)) return;
  const now = Date.now();
  if (reports.filter((report) => report.reporter === reporter && now - report.at < 3600000).length >= 5)
    fail(429, "Можно отправить до пяти жалоб за час");
  const id = uid();
  reports.unshift({ id, reporter, post: post.id, reason: data.reason, at: now });
  for (const telegram of adminIds)
    state.queue.push({
      id: uid(), telegram, moderationAlert: true, tries: 0, next: 0,
      text: `Новая жалоба ${post.kind === "request" ? "на запрос" : "на объявление"}. Причина — ${reportReasons[data.reason]}. Откройте «Мой профиль» → «Админ-панель» → «Жалобы».`,
    });
}

export function resolvePublicationReport(state, id, remove, reviewer, fail) {
  const report = state.reports?.find((entry) => entry.id === id);
  if (!report || report.resolved) fail(409, "Жалоба уже рассмотрена");
  if (remove) removePublication(state, report.post, fail);
  report.resolved = { reviewer, at: Date.now(), remove };
}

function decidePublication(state, post, approve) {
  clearPublicationReviewNotice(state, post.id);
  post.status = approve ? "free" : "rejected-review";
  if (approve) post.activityAt = Date.now();
}

export function reviewPublication(state, id, approve, fail) {
  const post = state.posts.find((post) => post.id === id);
  const owner = state.users.find((user) => user.id === post?.owner);
  if (!post || post.status !== "pending-review" || !owner || owner.blocked)
    fail(409, "Публикация больше не ожидает проверки");
  if (approve) checkPublication(post);
  decidePublication(state, post, approve);
}

export function resolveVerifiedPublications(state, ownerId) {
  const verified = new Set(state.users.filter((user) =>
    user.verified === true && !user.blocked && (!ownerId || user.id === ownerId),
  ).map((user) => user.id));
  for (const post of state.posts) {
    if (post.status === "pending-review" && !post.withdrawn && !post.moderatedAt && verified.has(post.owner)) {
      decidePublication(state, post, !publicationIssue(post));
    }
  }
}

export function moderatePublications(state, fail) {
  for (const post of state.posts)
    if (post.kind === "request" && !post.withdrawn &&
        ["free", "busy", "expired"].includes(post.status) && publicationIssue(post))
      removePublication(state, post.id, fail);
}

export function recordRejectedRequest(state, user, adminIds, now = Date.now()) {
  if (!adminIds.size) return;
  const history = user.requestModeration ??= { attempts: [], alertedAt: null };
  const cutoff = now - requestModerationWindow;
  history.attempts = history.attempts.filter((time) => time > cutoff).slice(-2);
  history.attempts.push(now);
  if (history.attempts.length < 3 || (history.alertedAt !== null && history.alertedAt > cutoff))
    return;
  history.alertedAt = now;
  const identity = user.telegramUsername
    ? `@${user.telegramUsername} (Telegram ID ${user.telegram})`
    : `с Telegram ID ${user.telegram}`;
  for (const telegram of adminIds)
    state.queue.push({
      id: uid(),
      telegram,
      moderationAlert: true,
      tries: 0,
      next: 0,
      text: `⚠️ Пользователь ${identity} повторно пытается опубликовать запрос с запрещёнными словами. За последние 24 часа отклонено не менее трёх попыток.`,
    });
}
