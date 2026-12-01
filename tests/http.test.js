import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../", import.meta.url));
test(
  "HTTP: два соседа публикуют вещь, резервируют, возвращают и обмениваются отзывами",
  { timeout: 30000 },
  async (t) => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "kerch-api-"));
    const child = spawn(process.execPath, ["server.js"], {
      cwd: root,
      env: {
        ...process.env,
        BOT_TOKEN: "",
        APP_URL: "https://nonqrt.alwaysdata.net/kerch/",
        NODE_ENV: "test",
        HOST: "127.0.0.1",
        PORT: "0",
        DATA_DIR: dir,
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    const exit = once(child, "exit");
    t.after(async () => {
      if (child.exitCode === null) child.kill();
      await exit;
      await rm(dir, { recursive: true, force: true });
    });
    const origin = await new Promise((resolve, reject) => {
      child.once("error", reject);
      child.stdout.on("data", (s) => {
        const match = s.toString().match(/http:\/\/127\.0\.0\.1:\d+/);
        if (match) resolve(match[0]);
      });
      child.once("exit", (c) => reject(Error("Сервер завершился: " + c)));
    });
    async function api(route, payload, token) {
      const r = await fetch(origin + "/kerch/api/" + route, {
        method: payload === undefined ? "GET" : "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: "Bearer " + token } : {}),
        },
        body: payload === undefined ? undefined : JSON.stringify(payload),
      });
      return [r.status, await r.json()];
    }
    const redirect = await fetch(origin + "/kerch", { redirect: "manual" });
    assert.equal(redirect.status, 308);
    assert.equal(redirect.headers.get("location"), "/kerch/");
    const main = await fetch(origin + "/kerch/");
    assert.equal(main.status, 200);
    assert.match(await main.text(), /src="\.\/app\.js"/);
    const alice = (await api("login", {}))[1],
      bob = (await api("login", {}))[1];
    async function action(who, action, data, operation = crypto.randomUUID()) {
      const [status, result] = await api(
        "action",
        { action, data, operation },
        who.token,
      );
      assert.equal(status, 200, result.error);
      return result;
    }
    assert.equal((await api("state"))[0], 401);
    for (const [who, name, building] of [
      [alice, "Тест А", 2],
      [bob, "Тест Б", 3],
    ])
      await action(who, "profile", { name, building, floor: 4 });
    const imageReply = await fetch(origin + "/api/photo", {
      method: "POST",
      headers: { Authorization: "Bearer " + alice.token },
      body: Buffer.from([255, 216, 255, 217]),
    });
    assert.equal(imageReply.status, 200);
    const image = (await imageReply.json()).url;
    const seed = {
      kind: "item",
      type: "rent",
      category: "Техника",
      title: "Тестовый проектор",
      description: "Для занятия",
      unit: "час",
      price: 100,
      deposit: 200,
      delivery: true,
      photos: [image],
    };
    const op = crypto.randomUUID();
    const pub = await action(alice, "post", seed, op);
    assert.equal(pub.value, (await action(alice, "post", seed, op)).value);
    const listing = (await api("state", undefined, bob.token))[1].posts.find(
      (p) => p.id === pub.value,
    );
    assert.equal(listing.owner, alice.me);
    const { value: chat } = await action(bob, "chat", { post: pub.value });
    await action(bob, "message", { chat, text: "Могу зайти сейчас" });
    const inbox = (await api("state", undefined, alice.token))[1].chats[0];
    assert.equal(inbox.messages[0].text, "Могу зайти сейчас");
    assert.equal(inbox.unread, 1);
    await action(alice, "read-chat", { chat, through: inbox.messageCursor });
    assert.equal((await api("state", undefined, alice.token))[1].chats[0].unread, 0);
    await action(alice, "start", { chat, due: Date.now() + 7200000 });
    await action(bob, "confirm", { chat });
    await action(alice, "confirm", { chat, clean: true });
    const review = await action(bob, "review", {
      chat,
      stars: 5,
      text: "Всё в срок",
    });
    assert.equal(
      review.state.posts.find((p) => p.id === pub.value).status,
      "free",
    );
    assert.equal(review.state.users.find((u) => u.id === alice.me).rating, 5);
    for (const route of [
      "/",
      "/app.js",
      "/icons.js",
      "/images/lamp.webp",
      "/images/campus.svg",
      image,
    ])
      assert.equal((await fetch(origin + route)).status, 200, route);
  },
);
