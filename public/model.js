export const categories = [
  "Техника",
  "Кухня",
  "Учёба",
  "Инструменты",
  "Одежда",
  "Спорт и отдых",
  "Прочее",
];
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
        c.owner === id && p.type === "rent" && p.category === "Инструменты",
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
function money(v, min = 0) {
  valid(
    Number.isSafeInteger(v) && v >= min && v < 10000000,
    "Укажите корректную сумму",
  );
  return v;
}
function notice(s, to, text, buttons) {
  s.queue.push({ id: uid(), to, text, buttons, next: 0, tries: 0 });
}
export function present(s, id) {
  const viewer = s.users.find((u) => u.id === id);
  return {
    me: id,
    tutorialPending: viewer.tutorialPending === true,
    users: s.users.map(({ id, name, building, floor, avatar, badges }) => ({
      id,
      name,
      building,
      floor,
      avatar: avatar ?? null,
      badges,
      ...stats(s, id),
    })),
    posts: s.posts,
    chats: s.chats.filter((c) => [c.owner, c.guest].includes(id)),
    reviews: s.reviews,
    favorites: viewer.favorites,
  };
}
export function change(s, id, action, b, options = {}) {
  const me = s.users.find((u) => u.id === id);
  valid(me, "Пользователь не найден");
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
    valid(p, "Объявление не найдено");
    me.favorites = me.favorites.includes(p.id)
      ? me.favorites.filter((k) => k !== p.id)
      : [...me.favorites, p.id];
    return;
  }
  valid(me.building, "Сначала укажите корпус и этаж");
  if (action === "finish-tutorial") {
    me.tutorialPending = false;
    return;
  }
  if (action === "post") {
    valid(
      categories.includes(b.category) && ["item", "request"].includes(b.kind),
      "Выберите категорию",
    );
    const post = {
      id: uid(),
      owner: id,
      title: str(b.title, 90),
      description: str(b.description, 2500),
      category: b.category,
      kind: b.kind,
      status: "free",
      created: Date.now(),
      photos: [],
      type: "help",
    };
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
    s.posts.unshift(post);
    return post.id;
  }
  if (action === "chat") {
    valid(
      p && p.owner !== id && p.status !== "closed",
      "Объявление недоступно",
    );
    let c = s.chats.find(
      (c) => c.post === p.id && c.guest === id && c.status !== "closed",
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
      if (p.kind === "request") {
        c.messages.push({
          from: id,
          text: "Могу помочь по запросу!",
          at: Date.now(),
        });
        notice(s, p.owner, "Есть отклик на запрос «" + p.title + "».");
      }
    }
    return c.id;
  }
  const c = s.chats.find(
    (c) => c.id === b.chat && [c.owner, c.guest].includes(id),
  );
  valid(c, "Чат недоступен");
  const item = s.posts.find((p) => p.id === c.post);
  const other = c.owner === id ? c.guest : c.owner;
  if (action === "message") {
    c.messages.push({ from: id, text: str(b.text, 2000), at: Date.now() });
    return;
  }
  if (action === "start") {
    valid(
      id === c.owner && c.status === "talk" && item.status === "free",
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
    c.status = "active";
    item.status = "busy";
    for (const to of [c.owner, c.guest])
      notice(
        s,
        to,
        "Сделка «" +
          item.title +
          "» начата. Когда условия будут выполнены, подтвердите завершение.",
        true,
      );
    for (const n of s.queue.slice(-2)) n.chat = c.id;
    return;
  }
  if (action === "confirm") {
    valid(
      c.status === "active" || c.status === "closed",
      "Сделка ещё не началась",
    );
    if (c.status === "closed" || c.confirmed.includes(id)) return;
    c.confirmed.push(id);
    if (item.type === "rent" && id === c.owner)
      c.timely = b.clean === true && Date.now() <= c.due;
    if (c.confirmed.length === 2) {
      c.status = "closed";
      item.status = item.type === "rent" || item.temporary ? "free" : "closed";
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
  for (const u of [me, s.users.find((u) => u.id === other)])
    for (const badge of stats(s, u.id).earned)
      if (!u.badges.includes(badge)) {
        u.badges.push(badge);
        notice(s, u.id, "Новое достижение — «" + badge + "»!");
      }
}
export function reminders(s, now = Date.now()) {
  for (const c of s.chats)
    if (
      c.status === "active" &&
      c.due &&
      !c.reminded &&
      c.due > now &&
      c.due - now <= 3600000
    ) {
      c.reminded = true;
      const title = s.posts.find((p) => p.id === c.post).title;
      for (const to of [c.owner, c.guest])
        notice(
          s,
          to,
          "До возврата «" +
            title +
            "» осталось " +
            Math.ceil((c.due - now) / 60000) +
            " мин.",
        );
    }
}
