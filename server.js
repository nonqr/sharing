import http from "node:http";
import { DatabaseSync } from "node:sqlite";
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHash, randomBytes } from "node:crypto";
import {
  blank,
  demoData,
  person,
  uid,
  present,
  change,
} from "./public/model.js";
import { telegramAvatar, telegramUser } from "./auth.js";
import { startBot } from "./bot.js";
import { moderatePublications, readAdmin, recordRejectedRequest, removePublication, reportPublication, resolvePublicationReport, resolveVerifiedPublications, reviewPublication } from "./admin.js";
import { MAX_VERIFICATION_BODY, verificationStore } from "./verification.js";
const root = path.dirname(fileURLToPath(import.meta.url)),
  web = path.join(root, "public");
const token = process.env.BOT_TOKEN,
  production = Boolean(token);
const appUrl = process.env.APP_URL ? new URL(process.env.APP_URL) : null;
if (
  (production && !appUrl) ||
  (appUrl &&
    (appUrl.protocol !== "https:" ||
      appUrl.username ||
      appUrl.password ||
      appUrl.hash ||
      appUrl.search))
)
  throw Error("Задайте HTTPS-адрес APP_URL без параметров запроса");
const basePath = appUrl?.pathname.replace(/\/+$/, "") || "";
if (appUrl) appUrl.pathname = basePath + "/";
if (!production && process.env.NODE_ENV === "production")
  throw Error("Требуется BOT_TOKEN");
const host = process.env.HOST || process.env.IP || "127.0.0.1";
if (!production && !["127.0.0.1", "::1", "localhost"].includes(host))
  throw Error("Демо доступно на loopback");
const dir = path.resolve(
  root,
  process.env.DATA_DIR || "data/" + (production ? "live" : "demo"),
);
mkdirSync(dir, { recursive: true });
const db = new DatabaseSync(
  path.join(dir, (production ? "community" : "preview") + ".sqlite"),
);
db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=4000; PRAGMA secure_delete=ON;
CREATE TABLE IF NOT EXISTS community(id INTEGER PRIMARY KEY, body TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(hash TEXT PRIMARY KEY, user TEXT NOT NULL, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS media(id TEXT PRIMARY KEY, owner TEXT NOT NULL, content BLOB NOT NULL);
CREATE TABLE IF NOT EXISTS operations(actor TEXT, id TEXT, result TEXT, PRIMARY KEY(actor,id));
CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY, value TEXT);`);
if (!db.prepare("SELECT id FROM community LIMIT 1").get())
  db.prepare("INSERT INTO community VALUES(1,?)").run(
    JSON.stringify(production ? blank() : demoData()),
  );
const read = () =>
  JSON.parse(db.prepare("SELECT body FROM community WHERE id=1").get().body);
function mutate(fn) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const s = read(),
      v = fn(s);
    db.prepare("UPDATE community SET body=? WHERE id=1").run(JSON.stringify(s));
    db.exec("COMMIT");
    return v;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
function fail(status, msg) {
  throw Object.assign(Error(msg), { status });
}
const adminIds = new Set(
  (process.env.ADMIN_TELEGRAM_IDS || "")
    .split(",")
    .map(Number)
    .filter((id) => Number.isSafeInteger(id) && id > 0),
);
const verification = verificationStore(db, {
  adminIds, fail, mutate, encryptionKey: process.env.VERIFICATION_KEY,
});
if (production)
  mutate((state) => {
    // Drop undelivered notifications from earlier versions before starting the bot.
    const retiredNotice = /^(?:До возврата «.*» осталось \d+ мин\.|Объявление «.*» (?:одобрено и опубликовано в каталоге|отклонено модератором)\.)$/s;
    state.queue = state.queue.filter((job) => !job.verificationTicket && !retiredNotice.test(job.text));
    moderatePublications(state, fail);
    resolveVerifiedPublications(state);
  });
const supportName = (process.env.SUPPORT_TELEGRAM_USERNAME || "").trim();
const supportUrl = /^[a-zA-Z0-9_]{5,32}$/.test(supportName)
  ? "https://t.me/" + supportName
  : null;
const botUsername = process.env.BOT_USERNAME || "kerch_share_bot";
function userState(state, user) {
  return {
    ...present(state, user.id),
    verification: verification.profile(user),
    supportUrl,
    botUsername: production && /^[a-zA-Z0-9_]{5,32}$/.test(botUsername) ? botUsername : null,
  };
}
async function body(req, limit) {
  const chunks = [];
  let len = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    len += chunk.length;
    if (len > limit) {
      req.resume();
      fail(413, "Слишком большой файл");
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
const hash = (s) => createHash("sha256").update(s).digest("hex");
const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
};
const limitMap = new Map();
function throttle(key, limit) {
  const now = Date.now(),
    v = limitMap.get(key) || { n: 0, end: 0 };
  if (v.end <= now) {
    v.n = 0;
    v.end = now + 60000;
  }
  v.n++;
  limitMap.set(key, v);
  if (v.n > limit) fail(429, "Слишком много действий. Подождите минуту");
}
setInterval(() => {
  for (const [k, v] of limitMap) if (v.end <= Date.now()) limitMap.delete(k);
  db.prepare("DELETE FROM sessions WHERE expires<?").run(Date.now());
}, 60000).unref();
const server = http.createServer(async (req, res) => {
  const json = (v, status = 200) => {
    res.writeHead(status, {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    });
    res.end(JSON.stringify(v));
  };
  try {
    const url = new URL(req.url, "http://localhost"),
      method = req.method;
    const pathname = decodeURIComponent(url.pathname);
    if (basePath && pathname === basePath && ["GET", "HEAD"].includes(method)) {
      res.writeHead(308, { Location: basePath + "/" + url.search });
      return res.end();
    }
    const route =
      basePath && pathname.startsWith(basePath + "/")
        ? pathname.slice(basePath.length)
        : pathname;
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "same-origin");
    if (method === "POST" && req.headers.origin) {
      const allowed = appUrl?.origin || "http://" + req.headers.host;
      if (req.headers.origin !== allowed)
        fail(403, "Недопустимый источник запроса");
    }
    if (route === "/api/login" && method === "POST") {
      throttle(req.socket.remoteAddress + ":login", 100);
      const payload = JSON.parse((await body(req, 20000)).toString() || "{}");
      const t = production ? telegramUser(payload.initData, token) : null;
      const key = randomBytes(32).toString("hex");
      const me = mutate((s) => {
        let u = t
          ? s.users.find((v) => v.telegram === t.id)
          : s.users.find((v) => v.id === payload.demoId && !v.telegram);
        if (!u) {
          u = person(
            t ? String(t.first_name || "Сосед").slice(0, 48) : "Сосед",
          );
          if (t) u.telegram = t.id;
          s.users.push(u);
        }
        if (u.blocked) fail(403, "Профиль заблокирован");
        if (t) {
          u.avatar = telegramAvatar(t.photo_url);
          u.telegramUsername = typeof t.username === "string" && /^[a-z0-9_]{1,32}$/i.test(t.username)
            ? t.username
            : null;
        } else u.verified = true;
        db.prepare("INSERT INTO sessions VALUES(?,?,?)").run(
          hash(key),
          u.id,
          Date.now() + 7 * 86400000,
        );
        return u.id;
      });
      return json({ token: key, me, demo: !production });
    }
    if (route.startsWith("/api/")) {
      const key = (req.headers.authorization || "").replace(/^Bearer /, "");
      const id = db
        .prepare("SELECT user FROM sessions WHERE hash=? AND expires>?")
        .get(hash(key), Date.now())?.user;
      if (!id) fail(401, "Откройте приложение заново");
      const state = read();
      const user = state.users.find((candidate) => candidate.id === id);
      if (!user || user.blocked) fail(403, "Профиль заблокирован");
      if (route === "/api/state" && method === "GET")
        return json(userState(state, user));
      if (route.startsWith("/api/admin/")) verification.requireReviewer(user);
      if (method === "GET" && route.startsWith("/api/admin/")) {
        const [, section, target] = route.match(
          /^\/api\/admin\/(users|posts|chats|publication-review|catalog-review|reports)(?:\/([a-f0-9-]{36}))?$/,
        ) || [];
        const page = Number(url.searchParams.get("page") ?? 1);
        if (!section || (target && section !== "chats")) fail(404, "Раздел не найден");
        if (!Number.isSafeInteger(page) || page < 1) fail(400, "Страница недоступна");
        return json(readAdmin(state, section, page, target, verification, fail));
      }
      if (route === "/api/verification/queue" && method === "GET")
        return json(verification.list(user, state));
      const verificationRecord = route.match(/^\/api\/verification\/resident\/([a-f0-9-]{36})$/);
      if (verificationRecord && method === "GET") {
        return json(verification.residentDetails(user, verificationRecord[1]));
      }
      const catalogPhoto = route.match(/^\/api\/catalog-photo\/([a-f0-9-]{36})$/);
      if (catalogPhoto && method === "GET") {
        const photo = db.prepare("SELECT content, owner FROM media WHERE id=?").get(catalogPhoto[1]);
        const canReview = verification.isReviewer(user);
        const available = photo && (photo.owner === id || canReview) &&
          state.posts.some((post) => post.owner === photo.owner && !post.moderatedAt &&
            post.photos?.includes("/media/" + catalogPhoto[1]) &&
            ["pending-review", "rejected-review"].includes(post.status));
        if (!available) fail(404, "Нет фотографии");
        res.writeHead(200, { "Content-Type": "image/jpeg", "Cache-Control": "no-store" });
        return res.end(Buffer.from(photo.content));
      }
      const evidence = route.match(
        /^\/api\/verification\/photo\/([a-f0-9-]{36})$/,
      );
      if (evidence && method === "GET") {
        const bytes = verification.photo(user, evidence[1]);
        res.writeHead(200, {
          "Content-Type": "image/jpeg",
          "Cache-Control": "no-store",
          "Cross-Origin-Resource-Policy": "same-origin",
        });
        return res.end(bytes);
      }
      if (method !== "POST") fail(405, "Метод недоступен");
      throttle(id + ":write", 90);
      if (route === "/api/publication-report") {
        const data = JSON.parse((await body(req, 4000)).toString());
        mutate((current) => reportPublication(current, id, data, adminIds, fail));
        return json({ ok: true });
      }
      if (route === "/api/admin/report") {
        const data = JSON.parse((await body(req, 4000)).toString());
        if (!["remove", "dismiss"].includes(data?.decision)) fail(400, "Выберите решение");
        mutate((current) => resolvePublicationReport(current, data.id, data.decision === "remove", id, fail));
        return json({ ok: true });
      }
      if (route === "/api/admin/publication-review" || route === "/api/admin/catalog-review") {
        const data = JSON.parse((await body(req, 4000)).toString());
        if (typeof data?.id !== "string" || !/^[a-f0-9-]{36}$/.test(data.id) ||
            !["approve", "reject"].includes(data.decision))
          fail(400, "Проверьте решение и публикацию");
        mutate((current) => reviewPublication(current, data.id, data.decision === "approve", fail));
        return json({ ok: true });
      }
      if (route === "/api/admin/block" || route === "/api/admin/remove-post") {
        const data = JSON.parse((await body(req, 4000)).toString());
        if (typeof data?.id !== "string" || !/^[a-f0-9-]{36}$/.test(data.id))
          fail(400, "Запись не найдена");
        mutate((current) => {
          if (route === "/api/admin/block") verification.blockResident(current, data.id);
          else removePublication(current, data.id, fail);
        });
        return json({ ok: true });
      }
      if (route === "/api/verification/submit") {
        throttle(id + ":verification", 5);
        const submitted = verification.submit(
          user,
          JSON.parse((await body(req, MAX_VERIFICATION_BODY)).toString()),
        );
        return json(userState(read(), user), submitted ? 201 : 200);
      }
      if (route === "/api/verification/review") {
        const data = JSON.parse((await body(req, 4000)).toString());
        if (!/^[a-f0-9-]{36}$/.test(data?.ticket || ""))
          fail(400, "Заявка недоступна");
        verification.review(user, data.ticket, data.decision);
        return json({ ok: true });
      }
      if (route === "/api/photo") {
        if (!user.building) fail(403, "Сначала укажите корпус и этаж");
        const bytes = await body(req, 800000);
        if (bytes[0] !== 255 || bytes[1] !== 216 || bytes[2] !== 255)
          fail(400, "Ожидается изображение JPEG");
        const image = uid();
        const owner = read().users.find((candidate) => candidate.id === id);
        if (!owner?.building || owner.blocked) fail(403, "Загрузка недоступна");
        db.prepare("INSERT INTO media VALUES(?,?,?)").run(image, id, bytes);
        return json({ url: "/media/" + image });
      }
      if (route === "/api/action") {
        const b = JSON.parse((await body(req, 24000)).toString());
        if (!/^[a-f0-9-]{36}$/.test(b.operation || ""))
          fail(400, "Нет идентификатора операции");
        const value = mutate((s) => {
          const actor = s.users.find((candidate) => candidate.id === id);
          if (!actor || actor.blocked) fail(403, "Профиль заблокирован");
          const saved = db
            .prepare("SELECT result FROM operations WHERE actor=? AND id=?")
            .get(id, b.operation);
          if (saved) return JSON.parse(saved.result);
          const createsPublication = production && b.action === "post";
          const needsReview = createsPublication && actor.verified !== true;
          if (needsReview && !adminIds.size)
            fail(503, "Модерация публикаций временно недоступна");
          let result;
          try {
            result = change(s, id, b.action, b.data, {
              liveModeration: production,
              photoAllowed: (v) =>
                typeof v === "string" &&
                v.startsWith("/media/") &&
                !!db
                  .prepare("SELECT id FROM media WHERE id=? AND owner=?")
                  .get(v.slice(7), id),
            }) ?? null;
          } catch (error) {
            if (!createsPublication || b.data?.kind !== "request" || error.status !== 422)
              throw error;
            recordRejectedRequest(s, actor, adminIds);
            result = { requestModerationError: error.message };
          }
          if (needsReview && typeof result === "string") {
            const subject = b.data.kind === "request" ? "Новый запрос ждёт" : "Новое объявление ждёт";
            for (const telegram of adminIds)
              s.queue.push({
                id: uid(), telegram, publicationReview: result, tries: 0, next: 0,
                text: `${subject} проверки. Откройте «Мой профиль» → «Админ-панель» → «Модерация публикаций».`,
              });
          }
          db.prepare("INSERT INTO operations VALUES(?,?,?)").run(
            id,
            b.operation,
            JSON.stringify(result),
          );
          return result;
        });
        if (value?.requestModerationError) return json({ error: value.requestModerationError }, 422);
        return json({ value, state: userState(read(), user) });
      }
      fail(404, "Не найдено");
    }
    if (method !== "GET" && method !== "HEAD") fail(405, "Метод недоступен");
    if (route.startsWith("/media/")) {
      const row = db
        .prepare("SELECT content, owner FROM media WHERE id=?")
        .get(route.slice(7));
      if (!row) fail(404, "Нет фотографии");
      const state = read();
      const references = state.posts.filter((post) => post.photos?.includes(route));
      if (state.users.find((user) => user.id === row.owner)?.blocked ||
          !references.some((post) => !post.moderatedAt &&
            !["pending-review", "rejected-review"].includes(post.status)))
        fail(404, "Нет фотографии");
      res.writeHead(200, {
        "Content-Type": "image/jpeg",
        "Cache-Control": "private, no-cache",
      });
      return res.end(Buffer.from(row.content));
    }
    const file = path.resolve(
      web,
      "." + (route === "/" ? "/index.html" : route),
    );
    if (!file.startsWith(web + path.sep) || !types[path.extname(file)])
      fail(404, "Не найдено");
    let content;
    try {
      content = readFileSync(file);
    } catch {
      fail(404, "Не найдено");
    }
    res.writeHead(200, { "Content-Type": types[path.extname(file)] });
    res.end(method === "HEAD" ? undefined : content);
  } catch (e) {
    json({ error: e.message }, e.status || 400);
  }
});
server.listen(Number(process.env.PORT || 4173), host, () => {
  console.log(
    "Керчь.Шеринг: http://" +
      host +
      ":" +
      server.address().port +
      " • " +
      (production ? "Telegram" : "локальная демонстрация"),
  );
  if (production) startBot({ token, url: appUrl.href, db, read, mutate, adminIds });
});
