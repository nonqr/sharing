import test from "node:test";
import assert from "node:assert/strict";
import { createHmac, randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { DatabaseSync } from "node:sqlite";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { verificationStore } from "../verification.js";

test("Открытые заявки мигрируют в зашифрованные, а неверный ключ отклоняется", (t) => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec(`CREATE TABLE meta(key TEXT PRIMARY KEY, value TEXT);
    CREATE TABLE verification(user TEXT PRIMARY KEY,ticket TEXT UNIQUE,status TEXT,
      first_name TEXT,last_name TEXT,room TEXT,photo BLOB,submitted INTEGER)`);
  const photo = Buffer.from([255, 216, 255, 224, 1, 255, 217]);
  db.prepare("INSERT INTO verification VALUES(?,?,?,?,?,?,?,?)")
    .run("resident", "ticket", "pending", "Виктория", "Иванова", "205А", photo, 1);
  const reviewer = { telegram: 100 };
  const state = { users: [] };
  const encryptionKey = randomBytes(32).toString("base64url");
  const config = { adminIds: new Set([100]), encryptionKey,
    fail: (_, message) => { throw Error(message); },
    mutate: (fn) => fn(state),
  };
  const store = verificationStore(db, config);
  const stored = db.prepare("SELECT * FROM verification").get();
  assert.equal(stored.first_name, null);
  assert.equal(stored.last_name, null);
  assert.equal(stored.room, null);
  assert.equal(Buffer.from(stored.private_details).includes(Buffer.from("Виктория")), false);
  assert.notDeepEqual(Buffer.from(stored.photo), photo);
  assert.equal(store.list(reviewer, state)[0].room, "205А");
  assert.equal(store.list(reviewer, state)[0].studentNumber, undefined);
  assert.deepEqual(store.photo(reviewer, "ticket"), photo);
  assert.throws(() => verificationStore(db, { ...config, encryptionKey: randomBytes(32).toString("base64url") }),
    /Ключ верификации не подходит/);
  assert.deepEqual(verificationStore(db, config).photo(reviewer, "ticket"), photo);
  store.review(reviewer, "ticket", "rejected");
  const cleared = db.prepare("SELECT private_details, photo FROM verification").get();
  assert.equal(cleared.private_details, null);
  assert.equal(cleared.photo, null);
});

test(
  "Ручная модерация, проверка профиля и хранение двух номеров после одобрения",
  { timeout: 25000 },
  async (t) => {
    const dir = await mkdtemp(path.join(tmpdir(), "kerch-review-"));
    const token = "test-only";
    const notices = path.join(dir, "notices.ndjson");
    const linkedPost = "ac487ffd-096c-421b-9a26-94da33fca9bb";
    const mock = `
      import {appendFileSync} from "node:fs";
      let linked = false;
      const interval = globalThis.setInterval;
      globalThis.setInterval = (fn, ms, ...args) => interval(fn, ms === 15000 ? 35 : ms, ...args);
      globalThis.fetch = async (url, options) => {
        if (url.endsWith("/sendMessage")) appendFileSync(${JSON.stringify(notices)}, options.body + "\\n");
        await new Promise(resolve => setTimeout(resolve, 15));
        if (url.endsWith("/getUpdates") && !linked) {
          linked = true;
          return {json: async () => ({ok:true, result:[{
            update_id: 1, message: {chat: {id: 102, type: "private"}, text: "/start post_${linkedPost}"}
          }]})};
        }
        return {json: async () => ({ok:true, result:[]})};
      };`;
    const child = spawn(
      process.execPath,
      [
        "--import",
        "data:text/javascript," + encodeURIComponent(mock),
        "server.js",
      ],
      {
        cwd: fileURLToPath(new URL("../", import.meta.url)),
        env: {
          ...process.env,
          BOT_TOKEN: token,
          ADMIN_TELEGRAM_IDS: "100",
          VERIFICATION_KEY: randomBytes(32).toString("base64url"),
          APP_URL: "https://example.test/kerch/",
          HOST: "127.0.0.1",
          PORT: "0",
          DATA_DIR: dir,
        },
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    const exit = once(child, "exit");
    t.after(async () => {
      if (child.exitCode === null) child.kill();
      await exit;
      await rm(dir, { recursive: true, force: true });
    });
    const origin = await Promise.race([
      once(child.stdout, "data").then(
        ([b]) => b.toString().match(/http:\/\/127\.0\.0\.1:\d+/)[0],
      ),
      exit.then(() => {
        throw Error("Сервер остановился");
      }),
    ]);
    const secret = createHmac("sha256", "WebAppData").update(token).digest();
    async function request(route, user, data) {
      const response = await fetch(origin + "/kerch/api/" + route, {
        method: data === undefined ? "GET" : "POST",
        headers: user ? { Authorization: "Bearer " + user.token } : {},
        body: Buffer.isBuffer(data) ? data : data === undefined ? undefined : JSON.stringify(data),
        signal: AbortSignal.timeout(5000),
      });
      const result =
        response.headers.get("content-type") === "image/jpeg"
          ? Buffer.from(await response.arrayBuffer())
          : await response.json();
      return {
        status: response.status,
        result,
        cache: response.headers.get("cache-control"),
      };
    }
    function login(id, username) {
      const auth_date = String(Math.floor(Date.now() / 1000));
      const user = JSON.stringify({ id, first_name: "Отображаемое имя", username });
      const hash = createHmac("sha256", secret)
        .update("auth_date=" + auth_date + "\nuser=" + user)
        .digest("hex");
      return request("login", null, {
        initData: new URLSearchParams({ auth_date, user, hash }).toString(),
      });
    }
    function action(actor, action, data, operation = crypto.randomUUID()) {
      return request("action", actor, { action, data, operation });
    }
    const admin = (await login(100)).result;
    const applicant = (await login(101, "test_neighbor")).result;
    const other = (await login(102)).result;
    const profile = { name: "Имя в каталоге", building: 2, floor: 3 };
    const image = Buffer.from([255, 216, 255, 224, 0, 1, 255, 217]);
    const application = {
      studentNumber: "0017293746",
      room: "205А",
      photo: image.toString("base64"),
    };
    assert.equal(
      (await request("verification/submit", applicant, application)).status,
      403,
    );
    for (const actor of [admin, applicant, other]) {
      assert.equal(
        (
          await request("action", actor, {
            action: "profile",
            data: profile,
            operation: crypto.randomUUID(),
          })
        ).status,
        200,
      );
    }
    const listing = {
      title: "Настольный вентилятор",
      description: "Могу отдать соседу",
      type: "free",
      kind: "item",
      category: "Техника",
      photos: [],
    };
    const need = { title: "Нужна настольная лампа", kind: "request" };
    assert.equal((await request("admin/users", null)).status, 401);
    assert.equal((await request("admin/users", applicant)).status, 403);

    await action(admin, "notifications", { enabled: false });
    const uploaded = await request("photo", applicant, image);
    assert.equal(uploaded.status, 200);
    const photoUrl = uploaded.result.url;
    const published = await action(applicant, "post", { ...listing, photos: [photoUrl] });
    assert.equal(published.status, 200);
    const post = published.result.value;
    const duplicate = await action(applicant, "post", { ...listing, title: listing.title.toUpperCase() });
    assert.equal(duplicate.status, 409);
    assert.match(duplicate.result.error, /объявление с таким названием/);
    assert.equal(published.result.state.posts.find((entry) => entry.id === post).status, "pending-review");
    assert.equal((await request("state", other)).result.posts.some((entry) => entry.id === post), false);
    assert.notEqual((await action(other, "chat", { post })).status, 200);
    const manualRequest = await action(applicant, "post", { ...need, title: "Нужен фен", acceptPublicationWarning: true });
    const manualId = manualRequest.result.value;
    assert.equal(manualRequest.status, 200);
    assert.equal(manualRequest.result.state.posts.find((entry) => entry.id === manualId).status, "pending-review");
    assert.equal((await request("state", other)).result.posts.some((entry) => entry.id === manualId), false);
    assert.notEqual((await action(other, "chat", { post: manualId })).status, 200);
    assert.equal((await action(other, "post", { ...need, title: "6/л/9" })).status, 422);
    assert.equal((await request("admin/publication-review", other)).status, 403);
    assert.equal((await request("admin/publication-review", other, { id: post, decision: "approve" })).status, 403);
    assert.deepEqual((await request("admin/publication-review", admin)).result.items.map((entry) => entry.id), [post, manualId]);
    const photoRoute = "catalog-photo/" + photoUrl.slice(7);
    assert.equal((await request(photoRoute, other)).status, 404);
    assert.deepEqual((await request(photoRoute, admin)).result, image);
    assert.deepEqual((await request(photoRoute, applicant)).result, image);
    assert.equal((await fetch(origin + "/kerch" + photoUrl)).status, 404);

    let sent = "";
    for (let attempt = 0; attempt < 60 && !sent.includes("Новый запрос ждёт"); attempt++) {
      await delay(35);
      sent = await readFile(notices, "utf8").catch((error) => {
        if (error.code !== "ENOENT") throw error;
        return "";
      });
    }
    const delivered = sent.trim().split("\n").map((line) => JSON.parse(line));
    const shared = delivered.find((notice) => notice.chat_id === 102 && notice.text.startsWith("Откройте публикацию"));
    assert.equal(shared.reply_markup.inline_keyboard[0][0].web_app.url, "https://example.test/kerch/?post=" + linkedPost);
    const reviewNotices = delivered.filter((notice) => notice.text.includes("Модерация публикаций"));
    assert.deepEqual(reviewNotices.map((notice) => notice.text.split(" проверки.")[0]), [
      "Новое объявление ждёт", "Новый запрос ждёт",
    ]);
    assert.ok(reviewNotices.every((notice) => notice.chat_id === 100));
    assert.equal((await request("admin/publication-review", admin, { id: post, decision: "approve" })).status, 200);
    assert.equal((await request("admin/publication-review", admin, { id: post, decision: "reject" })).status, 409);
    assert.equal((await fetch(origin + "/kerch" + photoUrl)).status, 200);
    assert.equal((await request("admin/publication-review", admin, { id: manualId, decision: "approve" })).status, 200);
    const responseToRequest = await action(other, "chat", { post: manualId });
    assert.equal(responseToRequest.status, 200);
    assert.equal((await action(other, "delete-chat", { chat: responseToRequest.result.value })).status, 200);
    assert.equal((await action(applicant, "close-request", { post: manualId })).status, 200);
    const rejected = (await action(applicant, "post", { ...listing, title: "Другая вещь" })).result.value;
    assert.equal((await request("admin/publication-review", admin, { id: rejected, decision: "reject" })).status, 200);
    assert.equal((await request("state", applicant)).result.posts.find((entry) => entry.id === rejected).status, "rejected-review");
    assert.equal((await request("state", other)).result.posts.some((entry) => entry.id === rejected), false);
    const awaitingVerification = (await action(applicant, "post", { ...need, title: "Нужен блокнот" })).result.value;
    assert.equal((await request("admin/publication-review", admin)).result.total, 1);
    assert.equal(
      (
        await request("verification/submit", applicant, {
          ...application,
          room: "нет",
        })
      ).status,
      400,
    );
    const oversized = await request("verification/submit", other, {
      ...application,
      photo: "A".repeat(1_630_000),
    });
    assert.equal(oversized.status, 413);
    assert.equal((await request("verification/submit", other, { ...application, studentNumber: "12A" })).status, 400);
    const applied = await request(
      "verification/submit",
      applicant,
      application,
    );
    assert.equal(applied.status, 201);
    assert.equal(applied.result.verification.status, "pending");
    assert.equal(
      (await request("verification/submit", applicant, application)).status,
      200,
    );
    assert.equal((await request("verification/queue", applicant)).status, 403);
    assert.equal((await request("verification/queue", other)).status, 403);
    const listed = (await request("verification/queue", admin)).result[0];
    assert.equal(listed.room, "205А");
    assert.equal(listed.studentNumber, application.studentNumber);
    assert.equal(listed.name, profile.name);
    const ticket = listed.ticket;
    const photoPath = "verification/photo/" + ticket;
    const recordPath = "verification/resident/" + applicant.me;
    assert.equal((await request(recordPath, admin)).status, 404);
    assert.equal((await request(photoPath, null)).status, 401);
    assert.equal((await request(photoPath, applicant)).status, 403);
    const evidence = await request(photoPath, admin);
    assert.equal(evidence.cache, "no-store");
    assert.deepEqual(evidence.result, image);
    assert.equal(
      (
        await request("verification/review", applicant, {
          ticket,
          decision: "approved",
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await request("verification/review", admin, {
          ticket,
          decision: "rejected",
        })
      ).status,
      200,
    );
    assert.equal((await request(photoPath, admin)).status, 404);
    assert.equal((await request(recordPath, admin)).status, 404);
    assert.equal(
      (await request("verification/submit", applicant, application)).status,
      201,
    );
    const ticket2 = (await request("verification/queue", admin)).result[0]
      .ticket;
    assert.notEqual(ticket, ticket2);
    assert.equal(
      (
        await request("verification/review", admin, {
          ticket,
          decision: "approved",
        })
      ).status,
      409,
    );
    assert.equal(
      (
        await request("verification/review", admin, {
          ticket: ticket2,
          decision: "approved",
        })
      ).status,
      200,
    );
    const state = (await request("state", other)).result;
    assert.equal(state.users.find((u) => u.id === applicant.me).verified, true);
    assert.doesNotMatch(JSON.stringify(state), /0017293746|205А/);
    assert.equal((await request("verification/photo/" + ticket2, admin)).status, 404);
    assert.equal((await request(recordPath, null)).status, 401);
    assert.equal((await request(recordPath, applicant)).status, 403);
    assert.equal((await request(recordPath, other)).status, 403);
    const savedNumbers = await request(recordPath, admin);
    assert.equal(savedNumbers.cache, "no-store");
    assert.deepEqual(savedNumbers.result, { studentNumber: application.studentNumber, room: application.room });
    const localDb = new DatabaseSync(path.join(dir, "community.sqlite"), { readOnly: true });
    try {
      const saved = localDb.prepare("SELECT photo, private_details, resident_details FROM verification WHERE user=?").get(applicant.me);
      assert.equal(saved.photo, null);
      assert.equal(saved.private_details, null);
      assert.equal(Buffer.from(saved.resident_details).includes(Buffer.from(application.studentNumber)), false);
      assert.equal(Buffer.from(saved.resident_details).includes(Buffer.from(application.room)), false);
    } finally {
      localDb.close();
    }
    const residentSummary = (await request("admin/users", admin)).result.items.find((user) => user.id === applicant.me);
    assert.equal(residentSummary.hasVerificationNumbers, true);
    assert.equal(residentSummary.studentNumber, undefined);
    assert.equal(state.posts.find((entry) => entry.id === awaitingVerification).status, "free");
    assert.equal(state.publicationWarningAccepted, false);
    const directListing = { ...listing, title: "Настольный органайзер" };
    const missingAcknowledgement = await action(applicant, "post", directListing);
    assert.equal(missingAcknowledgement.status, 400);
    assert.match(missingAcknowledgement.result.error, /Подтвердите предупреждение/);
    const direct = await action(applicant, "post", { ...directListing, acceptPublicationWarning: true });
    assert.equal(direct.status, 200);
    assert.equal(direct.result.state.posts[0].status, "free");
    assert.equal(direct.result.state.publicationWarningAccepted, true);
    assert.equal((await request("state", other)).result.publicationWarningAccepted, false);
    assert.equal((await request("admin/publication-review", admin)).result.total, 0);
    assert.equal((await request("publication-report", other, { post, reason: "fraud" })).status, 200);
    assert.equal((await request("publication-report", other, { post, reason: "fraud" })).status, 200);
    assert.equal((await request("publication-report", applicant, { post, reason: "spam" })).status, 404);
    assert.equal((await request("admin/reports", other)).status, 403);
    const reportList = (await request("admin/reports", admin)).result;
    assert.equal(reportList.total, 1);
    assert.equal(reportList.items[0].reason, "Возможный обман");
    let reportMessages = [];
    for (let attempt = 0; attempt < 60 && !reportMessages.length; attempt++) {
      await delay(35);
      reportMessages = (await readFile(notices, "utf8")).trim().split("\n")
        .map(JSON.parse).filter((entry) => entry.text.startsWith("Новая жалоба"));
    }
    assert.equal(reportMessages.length, 1);
    assert.equal(reportMessages[0].chat_id, 100);
    const decision = { id: reportList.items[0].id, decision: "dismiss" };
    assert.equal((await request("admin/report", admin, decision)).status, 200);
    assert.equal((await request("admin/reports", admin)).result.total, 0);
    assert.equal((await action(applicant, "post", { ...need, title: "6/л/9" })).status, 422);
    const prohibitedRequest = { ...need, title: "Есть bляяя", telegramUsername: "spoofed_name" };
    const blockedOperation = crypto.randomUUID();
    const blockedRequest = await action(applicant, "post", prohibitedRequest, blockedOperation);
    assert.equal(blockedRequest.status, 422);
    assert.equal(blockedRequest.result.error,
      "Поле содержит слова, ограниченные правилами публикации. При повторных попытках Ваш аккаунт будет заблокирован");
    assert.deepEqual(await action(applicant, "post", prohibitedRequest, blockedOperation), blockedRequest);
    const moderationNotices = async () => (await readFile(notices, "utf8")).trim().split("\n")
      .map((line) => JSON.parse(line))
      .filter((notice) => notice.text.includes("повторно пытается"));
    assert.equal((await moderationNotices()).length, 0);
    assert.equal((await action(applicant, "post", prohibitedRequest)).status, 422);
    assert.equal((await action(applicant, "post", prohibitedRequest)).status, 422);
    let warnings = [];
    for (let attempt = 0; attempt < 60 && !warnings.length; attempt++) {
      await delay(35);
      warnings = await moderationNotices();
    }
    assert.equal(warnings.length, 1);
    assert.equal(warnings[0].chat_id, 100);
    assert.match(warnings[0].text, /@test_neighbor \(Telegram ID 101\)/);
    assert.doesNotMatch(warnings[0].text, /spoofed_name|bляяя/);
    const publicApplicant = (await request("state", other)).result.users.find(({ id }) => id === applicant.me);
    assert.equal(publicApplicant.telegramUsername, undefined);
    const requestPost = await action(applicant, "post", need);
    assert.equal(requestPost.status, 200);
    assert.equal(requestPost.result.state.posts[0].status, "free");
    const orders = await request("admin/posts", admin);
    assert.equal(orders.cache, "no-store");
    assert.deepEqual(orders.result.items.map((item) => item.kind), ["request", "item", "request", "item", "request", "item"]);
    const opened = await action(other, "chat", { post });
    assert.equal(opened.status, 200);
    const chat = opened.result.value;
    await action(other, "message", { chat, text: "Привет, могу забрать вечером" });
    await action(other, "delete-chat", { chat });
    assert.equal((await request("state", other)).result.chats.length, 0);
    assert.equal((await request("state", admin)).result.chats.length, 0);
    assert.equal((await request("admin/chats/" + chat, other)).status, 403);
    assert.equal((await request("admin/chats", admin)).result.items[0].id, chat);
    const history = await request("admin/chats/" + chat, admin);
    assert.equal(history.cache, "no-store");
    assert.equal(history.result.items[0].text, "Привет, могу забрать вечером");
    await action(other, "chat", { post });
    await action(applicant, "start", { chat });
    assert.equal((await request("admin/remove-post", other, { id: post })).status, 403);
    assert.equal((await request("admin/remove-post", admin, { id: post })).status, 200);
    const removed = (await request("state", other)).result.posts.find((item) => item.id === post);
    assert.equal(removed.hidden, true);
    assert.equal(removed.description, undefined);
    assert.equal((await request("state", admin)).result.posts.some((item) => item.id === post), false);
    assert.equal((await action(other, "confirm", { chat })).status, 200);
    assert.equal((await action(applicant, "confirm", { chat })).status, 200);
    const cancelledByBlock = (await action(other, "chat", { post: requestPost.result.value })).result.value;
    await action(applicant, "start", { chat: cancelledByBlock });
    assert.equal(
      (await request("verification/submit", other, application)).status,
      201,
    );
    const ticket3 = (await request("verification/queue", admin)).result[0]
      .ticket;
    assert.equal(
      (
        await request("verification/review", admin, {
          ticket: ticket3,
          decision: "blocked",
        })
      ).status,
      200,
    );
    assert.equal((await request("state", other)).status, 401);
    assert.equal((await login(102)).status, 403);
    assert.equal((await request("verification/photo/" + ticket3, admin)).status, 404);
    assert.equal((await request("verification/resident/" + other.me, admin)).status, 404);
    const applicantState = (await request("state", applicant)).result;
    assert.equal(applicantState.chats.find((chat) => chat.id === cancelledByBlock).status, "cancelled");
    assert.equal((await request("admin/block", admin, { id: applicant.me })).status, 200);
    assert.equal((await request("state", applicant)).status, 401);
    assert.equal((await login(101)).status, 403);
    assert.deepEqual((await request(recordPath, admin)).result, savedNumbers.result);
    assert.equal((await request("admin/users", admin)).result.items.find((user) => user.id === applicant.me).blocked, true);
    assert.equal((await request("state", admin)).result.posts.length, 0);
    assert.equal(
      (await request("verification/submit", admin, application)).status,
      201,
    );
    const ownTicket = (await request("verification/queue", admin)).result[0]
      .ticket;
    assert.equal(
      (await request("verification/photo/" + ownTicket, admin)).status,
      200,
    );
    assert.equal(
      (
        await request("verification/review", admin, {
          ticket: ownTicket,
          decision: "blocked",
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await request("verification/review", admin, {
          ticket: ownTicket,
          decision: "approved",
        })
      ).status,
      200,
    );
  },
);
