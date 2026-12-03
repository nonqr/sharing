import { checkPublication } from "./moderation.js";

const repairCategory = "Инструменты";
export const categories = [
  repairCategory,
  "Техника",
  "Учёба и канцелярия",
  "Кухня и продукты",
  "Спорт и досуг",
  "Одежда и обувь",
  "Прочее",
];
const legacyCategories = new Map([
  ["Инструменты и мелкий ремонт", repairCategory],
  ["Техника и аксессуары", "Техника"],
  ["Быт и комната", "Прочее"],
  ["Учёба", "Учёба и канцелярия"],
  ["Кухня", "Кухня и продукты"],
  ["Спорт и отдых", "Спорт и досуг"],
  ["Одежда", "Одежда и обувь"],
]);
function categoryName(value) {
  return legacyCategories.get(value) ?? value;
}
export const formats = {
  rent: "Аренда",
  swap: "Обмен",
  free: "Даром",
  sale: "Продажа",
};
export const badgeNames = [
  "Меценат общаги",
  "Спаситель дедлайнов",
  "Мастер на все руки",
  "Пунктуальный сосед",
  "Легенда этажа",
  "Эко-активист",
];
export const badgeRules = [
  "Отдать даром 6 вещей",
  "Помочь по запросу из стола заказов",
  "Сдать инструмент в аренду",
  "Вернуть 10 аренд вовремя без замечаний",
  "Завершить 16 сделок с рейтингом от 4,9",
  "Передать 10 вещей через обмен или продажу",
];
export const uid = () => crypto.randomUUID();
export const reportReasons = {
  spam: "Спам или реклама",
  fraud: "Возможный обман",
  prohibited: "Нарушение правил",
  other: "Другая причина",
};

export function isPublicPublication(post) {
  return post && !post.hidden && !post.withdrawn && !post.moderatedAt &&
    (post.status === "free" || (post.kind === "item" && post.status === "busy"));
}

export function blank() {
  return { users: [], posts: [], chats: [], reviews: [], queue: [] };
}
export function person(name) {
  return {
    id: uid(),
    name,
    building: null,
    floor: null,
    favorites: [],
    badges: [],
  };
}
export function stats(s, id) {
  const done = s.chats.filter(
    (c) => c.status === "closed" && [c.owner, c.guest].includes(id),
  );
  const reviews = s.reviews.filter((r) => r.to === id);
  const rating = reviews.length
    ? reviews.reduce((a, r) => a + r.stars, 0) / reviews.length
    : null;
  const count = (predicate) =>
    done.filter((c) =>
      predicate(
        c,
        s.posts.find((p) => p.id === c.post),
      ),
    ).length;
  const earned = [
    count((c, p) => c.owner === id && p.type === "free") > 5,
    count((c, p) => c.guest === id && p.kind === "request") > 0,
    count(
      (c, p) =>
        c.owner === id &&
        p.type === "rent" &&
        categoryName(p.category) === repairCategory,
    ) > 0,
    count((c, p) => p.type === "rent" && c.guest === id && c.timely) >= 10,
    rating >= 4.9 && done.length > 15,
    count(
      (c, p) =>
        c.owner === id &&
        (p.type === "sale" || (p.type === "swap" && !p.temporary)),
    ) >= 10,
  ];
  const karma = Math.max(
    0,
    Math.min(
      100,
      done.length * 4 + reviews.reduce((n, r) => n + (r.stars - 3) * 2, 0),
    ),
  );
  return {
    count: done.length,
    rating,
    karma,
    earned: badgeNames.filter((_, i) => earned[i]),
  };
}
export function demoData() {
  const s = blank();
  const names = ["Алиса", "Миша", "Даша", "Илья", "Настя", "Кирилл"];
  s.users = names.map((n, i) => ({
    ...person(n),
    verified: true,
    building: (i % 2) + 2,
    floor: [4, 2, 5, 3, 1, 6][i],
  }));
  const rows = [
    [
      "lamp",
      "Настольная лампа",
      "Прочее",
      "sale",
      450,
      "Тёплый свет для вечернего чтения. Лампочка в комплекте.",
    ],
    [
      "headphones",
      "Наушники AirPods Max",
      "Техника",
      "rent",
      150,
      "Полноразмерные наушники с шумоподавлением. Одолжу для занятий в читальном зале.",
    ],
    [
      "ball",
      "Баскетбольный мяч",
      "Спорт и отдых",
      "swap",
      0,
      "Размер 7. Подойдёт для игры на площадке у корпуса.",
    ],
    [
      "pot",
      "Кастрюля с крышкой",
      "Кухня",
      "free",
      0,
      "Переезжаю и отдаю небольшую кастрюлю. Подходит для общей кухни.",
    ],
    [
      "plant",
      "Растение в горшке",
      "Прочее",
      "free",
      0,
      "Ищу новый подоконник для растения.",
    ],
    [
      "blender",
      "Погружной блендер",
      "Кухня",
      "rent",
      60,
      "Для супа-пюре и смузи. После использования промыть насадку.",
    ],
    [
      "racket",
      "Теннисная ракетка",
      "Спорт и отдых",
      "sale",
      800,
      "Лёгкая ракетка для прогулки на корт.",
    ],
    [
      "speaker",
      "Колонка Amazon Echo",
      "Техника",
      "swap",
      0,
      "Исправная колонка, блок питания в комплекте.",
    ],
  ];
  s.posts = rows.map(
    ([photo, title, category, type, price, description], i) => ({
      id: uid(),
      owner: s.users[i % 6].id,
      kind: "item",
      photos: ["/images/" + photo + ".webp"],
      title,
      description,
      category,
      type,
      price,
      unit: "сутки",
      deposit: i === 1 ? 1000 : 0,
      exchange: i === 2 ? "За шоколадку" : "За настольную игру",
      delivery: i % 2 === 0,
      status: "free",
      created: Date.now() - (i + 1) * 2700000,
    }),
  );
  s.posts.push({
    id: uid(),
    owner: s.users[2].id,
    kind: "request",
    type: "help",
    category: "Инструменты",
    title: "Нужен паяльник на пару часов",
    description: "Хочу починить провод у настольной лампы. Заберу и верну сам.",
    photos: [],
    created: Date.now(),
    status: "free",
  });
  return s;
}
function valid(condition, msg) {
  if (!condition) throw new Error(msg);
}
function str(v, n, required = true) {
  valid(
    typeof v === "string" && v.trim().length <= n && (!required || v.trim()),
    "Проверьте текст поля",
  );
  return v.trim();
}
const publicationLimits = { item: 5, request: 3 };
const openPublicationStatuses = ["free", "busy", "pending-review", "expired"];

function normalizedTitle(title) {
  return title.normalize("NFKC").toLowerCase().replace(/\p{Cf}/gu, "").trim().replace(/\s+/gu, " ");
}

function openPublications(posts, owner, kind) {
  return posts.filter((post) =>
    post.owner === owner && post.kind === kind && !post.withdrawn &&
    !post.moderatedAt && openPublicationStatuses.includes(post.status),
  );
}

export function publicationQuota(posts, owner, kind) {
  const limit = publicationLimits[kind];
  return { limit, remaining: Math.max(0, limit - openPublications(posts, owner, kind).length) };
}

export function checkPublicationAvailability(posts, owner, { kind, title }) {
  const openPosts = openPublications(posts, owner, kind);
  const key = normalizedTitle(title);
  const request = kind === "request";
  if (openPosts.some((post) => normalizedTitle(post.title) === key))
    throw Object.assign(Error(request
      ? "У вас уже есть запрос с таким названием."
      : "У вас уже есть объявление с таким названием."), { status: 409 });
  if (openPosts.length >= publicationLimits[kind])
    throw Object.assign(Error(request
      ? "У вас уже 3 запроса. Закройте один из них в «Моих публикациях»."
      : "У вас уже 5 объявлений. Снимите одно из них в «Моих публикациях»."), { status: 409 });
}

function money(v, min = 0) {
  valid(
    Number.isSafeInteger(v) && v >= min && v < 10000000,
    "Укажите корректную сумму",
  );
  return v;
}
function notice(s, to, text, buttons) {
  const job = { id: uid(), to, text, buttons, next: 0, tries: 0 };
  s.queue.push(job);
  return job;
}

export function unreadMessages(chat, id) {
  const view = chat.views?.[id];
  if (view?.hidden || (chat.owner !== id && chat.guest !== id)) return 0;
  const readThrough = Math.max(view?.cleared ?? 0, view?.readThrough ?? 0);
  let unread = 0;
  for (let index = readThrough; index < chat.messages.length; index++) {
    if (chat.messages[index].from !== id) unread++;
  }
  return unread;
}

const day = 24 * 60 * 60 * 1000;
export function canCompleteRequest(post) {
  return post.kind === "request" && !post.withdrawn &&
    (post.status === "free" || post.status === "expired");
}

export function clearPublicationExpiry(state, publication) {
  if (!publication.expiryTicket) return;
  state.queue = state.queue.filter((job) => job.publicationExpiry !== publication.expiryTicket);
  delete publication.expiryTicket;
}

export function clearPublicationReviewNotice(state, postId) {
  state.queue = state.queue.filter((job) => (job.publicationReview ?? job.catalogReview) !== postId);
}

function activateDeal(state, chat, publication, other) {
  clearPublicationExpiry(state, publication);
  chat.status = "active";
  if (chat.views?.[other]) chat.views[other].hidden = false;
  publication.status = "busy";
}

export function expirePublications(s, now = Date.now()) {
  const legacyActivity = new Map();
  for (const chat of s.chats) {
    const latest = chat.messages.at(-1)?.at ?? chat.created;
    legacyActivity.set(
      chat.post,
      Math.max(legacyActivity.get(chat.post) ?? 0, latest),
    );
  }
  const blocked = new Set(
    s.users.filter((user) => user.blocked).map((user) => user.id),
  );
  for (const publication of s.posts) {
    if (publication.status !== "free" || blocked.has(publication.owner))
      continue;
    const deadline = publication.kind === "request" ? day : 14 * day;
    const activity =
      publication.activityAt ??
      Math.max(publication.created, legacyActivity.get(publication.id) ?? 0);
    if (now < activity + deadline) continue;
    publication.status = "expired";
    publication.expiryTicket = uid();
    const message = notice(
      s,
      publication.owner,
      "«" +
        publication.title +
        "» скрыто из ленты из-за неактивности. Всё ещё актуально?",
    );
    message.publicationExpiry = publication.expiryTicket;
  }
}
export function present(s, id) {
  const viewer = s.users.find((u) => u.id === id);
  const blocked = new Set(s.users.filter((u) => u.blocked).map((u) => u.id));
  const chats = s.chats.filter((c) =>
    [c.owner, c.guest].includes(id) && !c.views?.[id]?.hidden,
  );
  const referenced = new Set(chats.map((c) => c.post));
  const hidden = (p) => p.moderatedAt || blocked.has(p.owner);
  return {
    me: id,
    notificationsEnabled: viewer.notificationsEnabled !== false,
    publicationWarningAccepted: viewer.publicationWarningAccepted === true,
    tutorialPending: viewer.tutorialPending === true,
    users: s.users.map(
      ({ id, name, building, floor, avatar, badges, verified }) => ({
        id,
        name,
        building,
        floor,
        avatar: avatar ?? null,
        verified: verified === true,
        badges,
        ...stats(s, id),
      }),
    ),
    posts: s.posts
      .filter((p) => p.owner === id || !["pending-review", "rejected-review"].includes(p.status))
      .filter((p) => !hidden(p) || referenced.has(p.id))
      .map(({ expiryTicket, ...publication }) => hidden(publication)
        ? {
            id: publication.id,
            owner: publication.owner,
            type: publication.type,
            title: "Публикация недоступна",
            status: "closed",
            hidden: true,
          }
        : { ...publication, category: categoryName(publication.category) }),
    chats: chats.map((conversation) => {
      const { views, messages, ...chat } = conversation;
      const view = views?.[id];
      const cleared = view?.cleared ?? 0;
      return {
        ...chat,
        otherBlocked: blocked.has(chat.owner === id ? chat.guest : chat.owner),
        messages: messages.slice(cleared),
        messageCursor: messages.length,
        unread: unreadMessages(conversation, id),
      };
    }),
    reviews: s.reviews,
    favorites: viewer.favorites,
  };
}
export function change(s, id, action, b, options = {}) {
  const me = s.users.find((u) => u.id === id);
  valid(me, "Пользователь не найден");
  valid(!me.blocked, "Профиль заблокирован");
  if (action === "notifications") {
    valid(
      typeof b.enabled === "boolean",
      "Не удалось сохранить настройку уведомлений",
    );
    me.notificationsEnabled = b.enabled;
    if (!b.enabled) {
      s.queue = s.queue.filter(
        (job) =>
          job.publicationReview || job.catalogReview || job.moderationAlert ||
          (job.to !== id && (!me.telegram || job.telegram !== me.telegram)),
      );
    }
    return;
  }
  if (action === "profile") {
    valid(
      [2, 3].includes(b.building) &&
        Number.isInteger(b.floor) &&
        b.floor > 0 &&
        b.floor <= 99,
      "Укажите корпус и этаж",
    );
    const firstRegistration = !me.building;
    Object.assign(me, {
      name: str(b.name, 48),
      building: b.building,
      floor: b.floor,
    });
    if (firstRegistration) me.tutorialPending = true;
    return;
  }
  const p = s.posts.find((p) => p.id === b.post);
  if (action === "favorite") {
    valid(p && !["pending-review", "rejected-review"].includes(p.status), "Объявление не найдено");
    me.favorites = me.favorites.includes(p.id)
      ? me.favorites.filter((k) => k !== p.id)
      : [...me.favorites, p.id];
    return;
  }
  valid(me.building, "Сначала укажите корпус и этаж");
  if (action === "renew-publication" || action === "withdraw-publication") {
    const renew = action === "renew-publication";
    const publication = b.ticket
      ? s.posts.find((post) => post.expiryTicket === b.ticket)
      : p;
    valid(
      publication &&
        publication.owner === id &&
        !publication.withdrawn &&
        (renew || b.ticket
          ? publication.status === "expired"
          : ["free", "busy", "expired", "pending-review"].includes(publication.status)),
      "Публикация недоступна или уже обработана",
    );
    clearPublicationExpiry(s, publication);
    if (renew) {
      publication.status = "free";
      publication.activityAt = Date.now();
    } else {
      if (publication.status === "pending-review") clearPublicationReviewNotice(s, publication.id);
      publication.withdrawn = true;
      if (publication.status !== "busy") publication.status = "closed";
    }
    return;
  }
  if (action === "close-request") {
    if (p?.owner === id && p.kind === "request" && p.fulfilled) return;
    valid(p?.owner === id && canCompleteRequest(p), "Запрос уже закрыт или есть активная сделка");
    clearPublicationExpiry(s, p);
    p.status = "closed";
    p.fulfilled = true;
    return;
  }
  if (action === "finish-tutorial") {
    me.tutorialPending = false;
    return;
  }
  if (action === "post") {
    valid(["item", "request"].includes(b.kind), "Укажите тип публикации");
    const manualReview = options.liveModeration && me.verified !== true;
    const needsWarning = options.liveModeration && me.verified === true && me.publicationWarningAccepted !== true;
    const request = b.kind === "request";
    const category = request ? "Прочее" : categoryName(b.category);
    valid(categories.includes(category), "Выберите категорию");
    const post = {
      id: uid(),
      owner: id,
      title: str(b.title, 90),
      description: request ? "" : str(b.description, 2500),
      category,
      kind: b.kind,
      status: "free",
      created: Date.now(),
      photos: [],
      type: "help",
    };
    if (request) post.price = money(b.price ?? 0);
    if (b.kind === "item") {
      valid(Object.hasOwn(formats, b.type), "Выберите формат сделки");
      valid(
        Array.isArray(b.photos) &&
          b.photos.length <= 3 &&
          b.photos.every((v) => options.photoAllowed?.(v)),
        "Проверьте фотографии",
      );
      Object.assign(post, {
        type: b.type,
        photos: b.photos,
        delivery: b.delivery === true,
        price: ["rent", "sale"].includes(b.type) ? money(b.price, 1) : 0,
        exchange: b.type === "swap" ? str(b.exchange, 140) : "",
        temporary: b.type === "swap" && b.temporary === true,
        deposit: b.type === "rent" ? money(b.deposit) : 0,
      });
      if (b.type === "rent") {
        valid(["час", "сутки"].includes(b.unit), "Выберите период");
        post.unit = b.unit;
      }
    }
    checkPublication(post);
    checkPublicationAvailability(s.posts, id, post);
    if (manualReview) post.status = "pending-review";
    if (needsWarning) {
      valid(b.acceptPublicationWarning === true, "Подтвердите предупреждение в форме публикации");
      me.publicationWarningAccepted = true;
    }
    s.posts.unshift(post);
    return post.id;
  }
  if (action === "chat") {
    valid(
      p &&
        p.owner !== id &&
        ["free", "busy"].includes(p.status) &&
        (p.kind !== "request" || p.status === "free") &&
        !p.withdrawn &&
        !s.users.find((owner) => owner.id === p.owner).blocked,
      "Объявление недоступно",
    );
    let c = s.chats.find(
      (c) => c.post === p.id && c.guest === id && ["talk", "active"].includes(c.status),
    );
    if (!c) {
      c = {
        id: uid(),
        post: p.id,
        owner: p.owner,
        guest: id,
        status: "talk",
        messages: [],
        confirmed: [],
        created: Date.now(),
      };
      s.chats.unshift(c);
      if (p.status === "free") p.activityAt = c.created;
      if (p.kind === "request") {
        c.messages.push({
          from: id,
          text: "Могу помочь по запросу!",
          at: Date.now(),
        });
        notice(s, p.owner, "Есть отклик на запрос «" + p.title + "».");
      }
    }
    if (c.views?.[id]) c.views[id].hidden = false;
    return c.id;
  }
  const c = s.chats.find(
    (c) => c.id === b.chat && [c.owner, c.guest].includes(id),
  );
  valid(c, "Чат недоступен");
  if (action === "read-chat") {
    valid(!c.views?.[id]?.hidden, "Чат недоступен");
    valid(Number.isSafeInteger(b.through) && b.through >= 0 && b.through <= c.messages.length,
      "Не удалось отметить сообщения прочитанными");
    c.views ??= {};
    const view = c.views[id] ??= {};
    view.readThrough = Math.max(view.readThrough ?? 0, view.cleared ?? 0, b.through);
    return;
  }
  if (action === "delete-chat") {
    valid(c.status !== "active", "Сначала завершите активную сделку");
    c.views ??= {};
    c.views[id] = { hidden: true, cleared: c.messages.length };
    return;
  }
  const item = s.posts.find((p) => p.id === c.post);
  const other = c.owner === id ? c.guest : c.owner;
  const neighbor = s.users.find((user) => user.id === other);
  const confirmingRequest = action === "confirm" && c.status === "talk" && item.kind === "request";
  if (action === "message" || action === "start" || confirmingRequest) {
    valid(!c.views?.[id]?.hidden, "Сначала откройте чат снова");
    valid(
      !neighbor.blocked,
      "Профиль соседа недоступен",
    );
  }
  if (action === "message") {
    const at = Date.now();
    c.messages.push({ from: id, text: str(b.text, 2000), at });
    if (c.views?.[other]) c.views[other].hidden = false;
    if (c.status !== "closed" && item.status === "free") item.activityAt = at;
    if (
      neighbor.telegram && neighbor.notificationsEnabled !== false &&
      !s.queue.some((job) => job.unreadChat && job.chat === c.id && job.to === other)
    ) {
      const job = notice(s, other, "В Керчь.Шеринг есть непрочитанные сообщения.");
      job.unreadChat = true;
      job.chat = c.id;
      job.next = at + 10_000;
    }
    return;
  }
  if (action === "start") {
    valid(
      id === c.owner && c.status === "talk" && !item.withdrawn &&
        (item.status === "free" || canCompleteRequest(item)),
      "Сделка уже начата или вещь занята",
    );
    if (item.type === "rent") {
      valid(
        Number.isSafeInteger(b.due) &&
          b.due > Date.now() &&
          b.due < Date.now() + 366 * 86400000,
        "Укажите будущий срок возврата",
      );
      c.due = b.due;
      c.deposit =
        stats(s, c.guest).karma >= 80 && b.waive === true ? 0 : item.deposit;
    }
    activateDeal(s, c, item, other);
    for (const to of [c.owner, c.guest])
      notice(
        s,
        to,
        "Сделка «" +
          item.title +
          "» начата. Когда условия будут выполнены, подтвердите завершение.",
        true,
      ).chat = c.id;
    return;
  }
  if (action === "confirm") {
    if (confirmingRequest) {
      valid(canCompleteRequest(item), "Запрос уже закрыт или выполняется в другом чате");
      activateDeal(s, c, item, other);
    }
    valid(
      c.status === "active" || c.status === "closed",
      "Сделка ещё не началась",
    );
    if (c.status === "closed" || c.confirmed.includes(id)) return;
    c.confirmed.push(id);
    if (item.kind === "request" && c.confirmed.length === 1)
      notice(s, other, "Сосед подтвердил помощь по запросу «" + item.title + "». Подтвердите со своей стороны.", true).chat = c.id;
    if (item.type === "rent" && id === c.owner)
      c.timely = b.clean === true && Date.now() <= c.due;
    if (c.confirmed.length === 2) {
      c.status = "closed";
      if (item.kind === "request") item.fulfilled = true;
      item.status =
        !item.withdrawn && (item.type === "rent" || item.temporary)
          ? "free"
          : "closed";
      if (item.status === "free") item.activityAt = Date.now();
      for (const to of [id, other])
        notice(
          s,
          to,
          "Сделка «" +
            item.title +
            "» закрыта. Оставьте оценку и отзыв в приложении.",
        );
    }
  } else if (action === "review") {
    valid(
      c.status === "closed" &&
        !s.reviews.some((r) => r.chat === c.id && r.from === id),
      "Отзыв доступен один раз после завершения",
    );
    valid(
      Number.isInteger(b.stars) && b.stars >= 1 && b.stars <= 5,
      "Выберите оценку",
    );
    s.reviews.unshift({
      chat: c.id,
      from: id,
      to: other,
      stars: b.stars,
      text: str(b.text, 1000),
      at: Date.now(),
    });
    notice(s, other, "Сосед оставил вам отзыв и оценку " + b.stars + " из 5.");
  } else throw new Error("Неизвестное действие");
  for (const u of [me, neighbor])
    for (const badge of stats(s, u.id).earned)
      if (!u.badges.includes(badge)) {
        u.badges.push(badge);
        notice(s, u.id, "Новое достижение — «" + badge + "»!");
      }
}
