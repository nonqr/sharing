import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import {
  blank,
  person,
  change,
  present,
  reminders,
  stats,
  badgeNames,
} from "../public/model.js";
import { telegramAvatar, telegramUser } from "../auth.js";
function residents() {
  const s = blank();
  s.users = ["Аня", "Игорь", "Пётр"].map((name) => ({
    ...person(name),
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
test("Аренда, защита чата, напоминания, двусторонний возврат и отзывы", () => {
  const s = residents(),
    [owner, guest, extra] = s.users.map((u) => u.id);
  const post = change(s, owner, "post", item);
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
  reminders(s, due - 3600001);
  assert.equal(s.queue.length, 2);
  reminders(s, due - 3600000);
  reminders(s, due - 1000);
  assert.equal(s.queue.length, 4);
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
    const post = change(s, owner, "post", { ...item, type });
    const chat = change(s, guest, "chat", { post });
    change(s, owner, "start", { chat, due: Date.now() + 7200000, waive: true });
    change(s, owner, "confirm", { chat, clean: true });
    change(s, guest, "confirm", { chat });
    change(s, guest, "review", { chat, text: "Спасибо", stars: 5 });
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
