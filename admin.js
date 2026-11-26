import { clearCatalogReviewNotice, clearPublicationExpiry, uid } from "./public/model.js";
import { publicationIssue } from "./public/moderation.js";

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
  if (section === "users")
    return paginate(state.users, page, (user) => ({
      id: user.id,
      name: user.name,
      building: user.building,
      floor: user.floor,
      blocked: user.blocked === true,
      verification: verification.profile(user).status,
      canBlock: !verification.isReviewer(user) && !user.blocked,
    }));
  if (section === "posts" || section === "catalog-review") {
    const posts = section === "posts" ? state.posts : state.posts
      .filter((post) => post.status === "pending-review" && !users.get(post.owner)?.blocked)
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
  if (post.status === "pending-review") clearCatalogReviewNotice(state, id);
  post.moderatedAt = Date.now();
  post.withdrawn = true;
  if (post.status !== "busy") post.status = "closed";
  for (const user of state.users)
    user.favorites = user.favorites.filter((favorite) => favorite !== id);
}

export function reviewCatalogPost(state, id, approve, fail) {
  const post = state.posts.find((post) => post.id === id);
  const owner = state.users.find((user) => user.id === post?.owner);
  if (!post || post.kind !== "item" || post.status !== "pending-review" || !owner || owner.blocked)
    fail(409, "Объявление больше не ожидает проверки");
  clearCatalogReviewNotice(state, id);
  post.status = approve ? "free" : "rejected-review";
  if (approve) post.activityAt = Date.now();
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
