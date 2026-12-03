import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { startBot } from "../bot.js";
import {
  blank,
  person,
  change,
  present,
  stats,
  badgeNames,
  expirePublications,
  publicationQuota,
} from "../public/model.js";
import { telegramAvatar, telegramUser } from "../auth.js";
import { moderatePublications, recordRejectedRequest, reviewPublication } from "../admin.js";
function residents() {
  const s = blank();
  s.users = ["Аня", "Игорь", "Пётр"].map((name) => ({
    ...person(name),
    verified: true,
    building: 2,
    floor: 3,
  }));
  return s;
}
const item = {
  kind: "item",
  type: "rent",
  title: "Дрель",
  description: "Для полки",
  category: "Инструменты",
  unit: "час",
  deposit: 500,
  price: 100,
  photos: [],
};
test("Аренда, защита чата, двусторонний возврат и отзывы", () => {
  const s = residents(),
    [owner, guest, extra] = s.users.map((u) => u.id);
  const post = change(s, owner, "post", item);
  assert.equal(s.posts[0].category, "Инструменты");
  s.posts[0].category = "Инструменты и мелкий ремонт";
  assert.equal(present(s, guest).posts[0].category, "Инструменты");
  const chat = change(s, guest, "chat", { post }),
    second = change(s, extra, "chat", { post });
  assert.equal(chat, change(s, guest, "chat", { post }));
  change(s, guest, "message", { chat, text: "Встречаемся в холле" });
  assert.equal(
    present(s, extra).chats.some((c) => c.id === chat),
    false,
  );
  assert.throws(() => change(s, extra, "message", { chat, text: "Привет" }));
  assert.throws(() => change(s, guest, "start", { chat }));
  const due = Date.now() + 7200000;
  change(s, owner, "start", { chat, due, waive: true });
  assert.equal(s.chats.find((c) => c.id === chat).deposit, 500);
  assert.throws(() => change(s, owner, "start", { chat: second, due }));
  assert.equal(s.queue.length, 2);
  change(s, guest, "confirm", { chat });
  change(s, guest, "confirm", { chat });
  assert.equal(s.posts[0].status, "busy");
  assert.throws(() =>
    change(s, guest, "review", { chat, text: "Отлично", stars: 5 }),
  );
  change(s, owner, "confirm", { chat, clean: true });
  assert.equal(s.posts[0].status, "free");
  assert.ok(s.users[0].badges.includes("Мастер на все руки"));
  change(s, guest, "review", { chat, stars: 5, text: "Всё отлично" });
  assert.equal(stats(s, owner).rating, 5);
  assert.throws(() =>
    change(s, guest, "review", { chat, stars: 1, text: "Ещё раз" }),
  );
});

test("Словарь проверяет текст публикации и запроса по границам слов", () => {
  const s = residents(), [owner] = s.users;
  assert.throws(() => change(s, owner.id, "post", {
    kind: "request", title: "Нужен коКаин.",
  }), { status: 422 });
  assert.throws(() => change(s, owner.id, "post", {
    ...item, description: "Есть мефе\u200Bдрон",
  }), { status: 422 });
  assert.throws(() => change(s, owner.id, "post", {
    ...item, type: "swap", exchange: "На гашиш",
  }), { status: 422 });
  const warning = "Поле содержит слова, ограниченные правилами публикации. При повторных попытках Ваш аккаунт будет заблокирован";
  for (const title of [
    "педик юрист", "бля", "блядь", "Б.Л.Я.Д.Ь", "пeдик", "б л я",
    "бляяя", "блядььь", "бляяять", "blyaaaa", "bliad", "yebat",
    "xуййй", "pизdaаа", "bляaаа", "6l9", "b_l_y_a",
  ]) {
    assert.throws(() => change(s, owner.id, "post", { kind: "request", title }), {
      status: 422,
      message: warning,
    }, title);
  }
  assert.equal(s.posts.length, 0);
  for (const title of ["Педикюрный набор", "Две детали по 3 рубля", "Ремонт бляхи на ремне", "Тест на кокаинометрию", "Помощь с Bluetooth"]) {
    assert.ok(change(s, owner.id, "post", { ...item, title }));
    const request = change(s, owner.id, "post", { kind: "request", title });
    change(s, owner.id, "close-request", { post: request });
  }
});

test("Дубли и лимиты проверяются отдельно для автора и вида публикации", () => {
  const s = residents(), [owner, neighbor] = s.users.map((user) => user.id);
  s.users[0].verified = false;
  const first = change(s, owner, "post", { ...item, title: "Настольная лампа" }, { liveModeration: true });
  assert.throws(() => change(s, owner, "post", { ...item, title: " НАСТОЛЬНАЯ\u00a0  ЛА\u200bМПА " }), {
    status: 409,
    message: /объявление с таким названием/,
  });
  assert.ok(change(s, neighbor, "post", { ...item, title: "Настольная лампа" }));
  for (const title of ["Фен", "Утюг", "Стул", "Линейка"])
    change(s, owner, "post", { ...item, title }, { liveModeration: true });
  assert.deepEqual(publicationQuota(s.posts, owner, "item"), { limit: 5, remaining: 0 });
  assert.throws(() => change(s, owner, "post", item), { status: 409, message: /5 объявлений/ });
  reviewPublication(s, first, false, assert.fail);
  assert.deepEqual(publicationQuota(s.posts, owner, "item"), { limit: 5, remaining: 1 });
  assert.ok(change(s, owner, "post", { ...item, title: "Настольная лампа" }));

  const request = { kind: "request", title: "Настольная лампа" };
  const expiring = change(s, owner, "post", request);
  expirePublications(s, Date.now() + 86_400_001);
  assert.equal(s.posts[0].status, "expired");
  assert.throws(() => change(s, owner, "post", request), { status: 409, message: /запрос с таким названием/ });
  change(s, owner, "post", { ...request, title: "Книга" });
  change(s, owner, "post", { ...request, title: "Калькулятор" });
  assert.deepEqual(publicationQuota(s.posts, owner, "request"), { limit: 3, remaining: 0 });
  assert.throws(() => change(s, owner, "post", { ...request, title: "Ластик" }), { status: 409, message: /3 запроса/ });
  change(s, owner, "close-request", { post: expiring });
  assert.deepEqual(publicationQuota(s.posts, owner, "request"), { limit: 3, remaining: 1 });
  assert.ok(change(s, owner, "post", request));
});

test("Предупреждение о запросах приходит после трёх отказов и не чаще раза в сутки", () => {
  const s = blank(), author = { telegram: 101 }, admins = new Set([100]);
  const day = 86_400_000;
  for (const at of [1, day + 1, day + 2]) recordRejectedRequest(s, author, admins, at);
  assert.equal(s.queue.length, 0);
  recordRejectedRequest(s, author, admins, day + 3);
  recordRejectedRequest(s, author, admins, day + 4);
  assert.equal(s.queue.length, 1);
  assert.equal(s.queue[0].telegram, 100);
  assert.match(s.queue[0].text, /Telegram ID 101/);
  for (const at of [day * 2 + 3, day * 2 + 4, day * 2 + 5])
    recordRejectedRequest(s, author, admins, at);
  assert.equal(s.queue.length, 2);
});

test("Старые нарушения скрываются, активная сделка остаётся доступна в чате", () => {
  const s = residents(), [owner, helper, visitor] = s.users.map((u) => u.id);
  const id = change(s, owner, "post", { kind: "request", title: "Проверка старой записи" });
  const chat = change(s, helper, "chat", { post: id });
  change(s, owner, "start", { chat });
  s.posts[0].title = "блядь";
  moderatePublications(s, assert.fail);
  assert.equal(present(s, visitor).posts.length, 0);
  assert.equal(present(s, helper).posts[0].hidden, true);
  change(s, owner, "confirm", { chat });
  change(s, helper, "confirm", { chat });
  assert.equal(s.chats[0].status, "closed");
});

test("Помощь по истёкшему запросу подтверждают из одного чата, автор может закрыть запрос без сделки", () => {
  const s = residents(), [owner, helper, other] = s.users.map((u) => u.id);
  const request = { kind: "request", title: "Помогите перенести стол" };
  const post = change(s, owner, "post", request);
  const chat = change(s, helper, "chat", { post });
  const rival = change(s, other, "chat", { post });
  expirePublications(s, Date.now() + 86_400_001);
  assert.equal(s.posts[0].status, "expired");
  assert.throws(() => change(s, helper, "close-request", { post }));
  change(s, helper, "confirm", { chat });
  assert.equal(s.posts[0].status, "busy");
  assert.equal(s.posts[0].expiryTicket, undefined);
  assert.equal(s.queue.some((job) => job.publicationExpiry), false);
  assert.deepEqual(s.chats.find((c) => c.id === chat).confirmed, [helper]);
  assert.throws(() => change(s, other, "confirm", { chat: rival }));
  assert.throws(() => change(s, owner, "close-request", { post }));
  change(s, owner, "confirm", { chat });
  assert.equal(s.posts[0].status, "closed");
  assert.equal(s.posts[0].fulfilled, true);
  assert.equal(stats(s, owner).count, 1);

  const second = change(s, owner, "post", request);
  const unusedChat = change(s, helper, "chat", { post: second });
  change(s, owner, "close-request", { post: second });
  assert.equal(s.posts[0].fulfilled, true);
  assert.throws(() => change(s, helper, "confirm", { chat: unusedChat }));
  assert.equal(stats(s, owner).count, 1);
});
test("Помощь по запросу и постоянный обмен закрывают публикацию", () => {
  const s = residents(),
    [owner, guest] = s.users.map((u) => u.id);
  for (const kind of ["request", "item"]) {
    const post = change(s, owner, "post", {
      ...item,
      kind,
      type: "swap",
      exchange: "На учебник",
    });
    const chat = change(s, guest, "chat", { post });
    change(s, owner, "start", { chat });
    change(s, owner, "confirm", { chat });
    change(s, guest, "confirm", { chat });
    assert.equal(s.posts.find((p) => p.id === post).status, "closed");
  }
  assert.ok(s.users[1].badges.includes(badgeNames[1]));
});
test("Пороговые достижения и освобождение от залога", () => {
  const s = residents(),
    [owner, guest] = s.users.map((u) => u.id);
  function finish(type) {
    const post = change(s, owner, "post", { ...item, type, title: `Дрель ${s.posts.length + 1}` });
    const chat = change(s, guest, "chat", { post });
    change(s, owner, "start", { chat, due: Date.now() + 7200000, waive: true });
    change(s, owner, "confirm", { chat, clean: true });
    change(s, guest, "confirm", { chat });
    change(s, guest, "review", { chat, text: "Спасибо", stars: 5 });
    if (type === "rent") change(s, owner, "withdraw-publication", { post });
  }
  for (let i = 0; i < 5; i++) finish("free");
  assert.ok(!s.users[0].badges.includes(badgeNames[0]));
  finish("free");
  for (let i = 0; i < 10; i++) finish("sale");
  for (let i = 0; i < 10; i++) finish("rent");
  assert.ok(s.users[0].badges.includes(badgeNames[0]));
  assert.ok(s.users[0].badges.includes(badgeNames[4]));
  assert.ok(s.users[0].badges.includes(badgeNames[5]));
  assert.ok(s.users[1].badges.includes(badgeNames[3]));
  assert.equal(s.chats[0].deposit, 0);
});
test("Валидация профиля, цены и вложений", () => {
  const s = residents(),
    u = s.users[0].id;
  assert.throws(() =>
    change(s, u, "profile", { building: 1, floor: 1, name: "А" }),
  );
  assert.throws(() => change(s, u, "post", { ...item, price: -10 }));
  assert.throws(() =>
    change(
      s,
      u,
      "post",
      { ...item, photos: ["a", "b", "c", "d"] },
      { photoAllowed: () => true },
    ),
  );
  assert.throws(() =>
    change(
      s,
      u,
      "post",
      { ...item, photos: ["чужое фото"] },
      { photoAllowed: () => false },
    ),
  );
});
test("Проверка подписи Telegram и срока действия", () => {
  const token = "test-only",
    now = Date.now(),
    ts = Math.floor(now / 1000),
    user = JSON.stringify({
      id: 42,
      first_name: "Тест",
      photo_url: "https://t.me/i/userpic/test/avatar.svg",
    });
  const p = new URLSearchParams({ auth_date: String(ts), user });
  const secret = createHmac("sha256", "WebAppData").update(token).digest();
  p.set(
    "hash",
    createHmac("sha256", secret)
      .update("auth_date=" + ts + "\nuser=" + user)
      .digest("hex"),
  );
  const signedUser = telegramUser(p.toString(), token, now);
  assert.equal(signedUser.id, 42);
  assert.equal(telegramAvatar(signedUser.photo_url), signedUser.photo_url);
  assert.equal(telegramAvatar(undefined), null);
  assert.equal(telegramAvatar("javascript:alert(1)"), null);
  assert.throws(() => telegramUser(p.toString(), token, now + 7200000));
  p.set("user", JSON.stringify({ id: 43 }));
  assert.throws(() => telegramUser(p.toString(), token, now));
});
test("Обучение показывается только после первой регистрации", () => {
  const s = residents();
  const registered = s.users[0];
  const newcomer = person("Ирина");
  s.users.push(newcomer);
  const profile = { name: newcomer.name, building: 2, floor: 3 };
  assert.equal(present(s, newcomer.id).tutorialPending, false);
  assert.throws(() => change(s, newcomer.id, "finish-tutorial", {}));
  change(s, newcomer.id, "profile", profile);
  assert.equal(present(s, newcomer.id).tutorialPending, true);
  assert.equal(present(s, registered.id).tutorialPending, false);
  change(s, newcomer.id, "finish-tutorial", {});
  change(s, newcomer.id, "profile", { ...profile, floor: 4 });
  const result = present(s, newcomer.id);
  assert.equal(result.tutorialPending, false);
  assert.equal(result.users.find((u) => u.id === newcomer.id).floor, 4);
});
test("Просроченные публикации скрываются, а ответить на уведомление может только автор", () => {
  const s = residents();
  const [owner, neighbor] = s.users.map((user) => user.id);
  const listing = change(s, owner, "post", item);
  const request = change(s, owner, "post", { ...item, kind: "request" });
  const busy = change(s, owner, "post", { ...item, title: "Занятая дрель" });
  const discussed = change(s, owner, "post", { ...item, title: "Обсуждаемая дрель" });
  const chat = change(s, neighbor, "chat", { post: busy });
  change(s, owner, "start", { chat, due: Date.now() + 3600000 });
  const legacyChat = change(s, neighbor, "chat", { post: discussed });
  const now = Date.now();
  const day = 86_400_000;
  const byId = (id) => s.posts.find((post) => post.id === id);
  byId(listing).created = now - 14 * day + 1;
  byId(request).created = now - day;
  byId(busy).created = now - 20 * day;
  byId(discussed).created = now - 20 * day;
  delete byId(discussed).activityAt;
  s.chats
    .find((c) => c.id === legacyChat)
    .messages.push({ from: neighbor, text: "Актуально?", at: now - day });
  expirePublications(s, now);
  assert.equal(byId(request).status, "expired");
  assert.equal(byId(listing).status, "free");
  expirePublications(s, now + 1);
  expirePublications(s, now + 2);
  assert.equal(byId(listing).status, "expired");
  assert.equal(byId(busy).status, "busy");
  assert.equal(byId(discussed).status, "free");
  assert.equal(s.queue.filter((job) => job.publicationExpiry).length, 2);
  assert.throws(() => change(s, neighbor, "chat", { post: listing }));
  const ticket = byId(listing).expiryTicket;
  assert.throws(() => change(s, neighbor, "renew-publication", { ticket }));
  change(s, owner, "renew-publication", { ticket });
  assert.equal(byId(listing).status, "free");
  assert.ok(!s.queue.some((job) => job.publicationExpiry === ticket));
  assert.throws(() => change(s, owner, "withdraw-publication", { ticket }));
  expirePublications(s, byId(listing).activityAt + 14 * day);
  assert.notEqual(byId(listing).expiryTicket, ticket);
  assert.throws(() => change(s, owner, "renew-publication", { ticket }));
  change(s, owner, "withdraw-publication", { post: listing });
  assert.equal(byId(listing).status, "closed");
  assert.equal(
    present(s, neighbor).posts.find((post) => post.id === request).expiryTicket,
    undefined,
  );
});
test("Быстрый запрос и досрочное снятие не отменяют активную сделку", () => {
  const s = residents();
  const [owner, neighbor] = s.users.map((user) => user.id);
  const request = change(s, owner, "post", {
    kind: "request",
    title: "Нужен фен",
  });
  assert.equal(s.posts[0].description, "");
  assert.equal(s.posts[0].price, 0);
  const paid = { kind: "request", title: "Нужен кабель", price: 150 };
  const paidId = change(s, owner, "post", paid);
  assert.equal(
    present(s, neighbor).posts.find((p) => p.id === paidId).price,
    150,
  );
  assert.throws(() => change(s, owner, "post", { ...paid, price: -10 }));
  assert.throws(() =>
    change(s, neighbor, "withdraw-publication", { post: request }),
  );
  change(s, owner, "withdraw-publication", { post: request });
  assert.equal(s.posts.find((p) => p.id === request).status, "closed");
  assert.throws(() => change(s, neighbor, "chat", { post: request }));
  const rental = change(s, owner, "post", item);
  const chat = change(s, neighbor, "chat", { post: rental });
  change(s, owner, "start", { chat, due: Date.now() + 3600_000 });
  change(s, owner, "withdraw-publication", { post: rental });
  assert.equal(s.posts[0].status, "busy");
  assert.equal(s.posts[0].withdrawn, true);
  assert.equal(s.chats[0].status, "active");
  change(s, owner, "confirm", { chat });
  change(s, neighbor, "confirm", { chat });
  assert.equal(s.posts[0].status, "closed");
  assert.equal(s.chats[0].status, "closed");
});
test("Уведомления включены по умолчанию и переключаются только для себя", () => {
  const s = residents();
  const [owner, neighbor] = s.users;
  owner.telegram = 123;
  s.queue = [
    { to: owner.id },
    { telegram: owner.telegram },
    { to: neighbor.id },
  ];
  assert.equal(present(s, owner.id).notificationsEnabled, true);
  change(s, owner.id, "notifications", { enabled: false });
  assert.equal(present(s, owner.id).notificationsEnabled, false);
  assert.equal(present(s, neighbor.id).notificationsEnabled, true);
  assert.deepEqual(s.queue, [{ to: neighbor.id }]);
  change(s, owner.id, "notifications", { enabled: true });
  assert.equal(present(s, owner.id).notificationsEnabled, true);
});
test("Удаление чата очищает только историю текущего участника", () => {
  const s = residents();
  const [owner, neighbor, thirdParty] = s.users.map((user) => user.id);
  const post = change(s, owner, "post", item);
  const chat = change(s, neighbor, "chat", { post });
  change(s, owner, "message", { chat, text: "Старое сообщение" });
  assert.throws(() => change(s, thirdParty, "delete-chat", { chat }));
  change(s, neighbor, "delete-chat", { chat });
  assert.equal(present(s, neighbor).chats.length, 0);
  assert.equal(present(s, owner).chats[0].messages.length, 1);
  assert.throws(() =>
    change(s, neighbor, "message", { chat, text: "Скрытый чат" }),
  );
  change(s, owner, "message", { chat, text: "Новое сообщение" });
  const visible = present(s, neighbor).chats[0];
  assert.deepEqual(
    visible.messages.map((message) => message.text),
    ["Новое сообщение"],
  );
  assert.equal(visible.views, undefined);
  assert.equal(visible.unread, 1);
  change(s, neighbor, "read-chat", { chat, through: visible.messageCursor });
  assert.equal(present(s, neighbor).chats[0].unread, 0);
  change(s, neighbor, "delete-chat", { chat });
  assert.equal(change(s, neighbor, "chat", { post }), chat);
  assert.equal(present(s, neighbor).chats[0].messages.length, 0);
  change(s, owner, "start", { chat, due: Date.now() + 3600_000 });
  assert.throws(() => change(s, neighbor, "delete-chat", { chat }));
  assert.equal(present(s, neighbor).chats[0].status, "active");
});

test("Непрочитанные считаются для каждого участника по показанным сообщениям", () => {
  const s = residents();
  const [owner, neighbor, outsider] = s.users.map((user) => user.id);
  const post = change(s, owner, "post", { kind: "request", title: "Нужна зарядка" });
  const chat = change(s, neighbor, "chat", { post });
  const opened = present(s, owner).chats[0];
  assert.equal(opened.unread, 1);
  assert.equal(present(s, neighbor).chats[0].unread, 0);
  assert.throws(() => change(s, outsider, "read-chat", { chat, through: opened.messageCursor }));
  change(s, neighbor, "message", { chat, text: "Уже могу подойти" });
  change(s, owner, "message", { chat, text: "Спасибо!" });
  change(s, owner, "read-chat", { chat, through: opened.messageCursor });
  assert.equal(present(s, owner).chats[0].unread, 1);
  assert.equal(present(s, neighbor).chats[0].unread, 1);
  const latest = present(s, owner).chats[0];
  assert.throws(() => change(s, owner, "read-chat", { chat, through: latest.messageCursor + 1 }));
  change(s, owner, "read-chat", { chat, through: latest.messageCursor });
  change(s, owner, "read-chat", { chat, through: opened.messageCursor });
  assert.equal(present(JSON.parse(JSON.stringify(s)), owner).chats[0].unread, 0);
  assert.equal(present(s, neighbor).chats[0].unread, 1);
});

test("Бот объединяет сообщения в чате и пропускает уже прочитанные", async (t) => {
  const s = residents();
  const [owner, neighbor] = s.users;
  owner.telegram = 101;
  neighbor.telegram = 102;
  let now = Date.now();
  let deliver;
  const sent = [];
  t.mock.method(Date, "now", () => now);
  t.mock.method(globalThis, "setInterval", (fn) => { deliver = fn; });
  t.mock.method(globalThis, "fetch", async (url, options) => {
    if (url.endsWith("/getUpdates")) return new Promise(() => {});
    if (url.endsWith("/sendMessage")) sent.push(JSON.parse(options.body));
    return { json: async () => ({ ok: true }) };
  });
  startBot({
    token: "test-only",
    url: "https://example.test/kerch/",
    db: { prepare: () => ({ get: () => undefined }) },
    read: () => s,
    mutate: (fn) => fn(s),
    adminIds: new Set(),
  });
  const post = change(s, owner.id, "post", item);
  const chat = change(s, neighbor.id, "chat", { post });
  const message = (from, text) => change(s, from, "message", { chat, text });
  message(neighbor.id, "Первое личное сообщение");
  message(neighbor.id, "Второе личное сообщение");
  assert.equal(s.queue.length, 1);
  await deliver();
  assert.equal(sent.length, 0);
  now += 10_000;
  await deliver();
  assert.deepEqual(sent, [{
    chat_id: owner.telegram,
    text: "В Керчь.Шеринг есть непрочитанные сообщения.",
    reply_markup: { inline_keyboard: [[{
      text: "Открыть чат",
      web_app: { url: "https://example.test/kerch/?chat=" + chat + "#chats" },
    }]] },
  }]);

  message(owner.id, "Ответ успели прочитать");
  const visible = present(s, neighbor.id).chats[0];
  change(s, neighbor.id, "read-chat", { chat, through: visible.messageCursor });
  now += 15_000;
  await deliver();
  assert.equal(s.queue.length, 0);
  assert.equal(sent.length, 1);

  message(owner.id, "Ещё один ответ");
  change(s, neighbor.id, "notifications", { enabled: false });
  message(owner.id, "Уведомления отключены");
  assert.equal(s.queue.length, 0);
  now += 15_000;
  await deliver();
  assert.equal(sent.length, 1);
});
