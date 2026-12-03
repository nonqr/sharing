import { standalonePreview } from "./config.js";
import { demoData, person, uid, change, present } from "./model.js";
let database, token, actor;
export let demo = false;
const tg = window.Telegram?.WebApp;
function openPreview() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open("kerch-campus-v1", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("community");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
function local(fn) {
  return new Promise((resolve, reject) => {
    const tx = database.transaction("community", "readwrite"),
      store = tx.objectStore("community"),
      r = store.get("state");
    let result, error;
    r.onsuccess = () => {
      try {
        const s = r.result || demoData();
        result = fn(s);
        store.put(s, "state");
      } catch (e) {
        error = e;
        tx.abort();
      }
    };
    tx.oncomplete = () => resolve(result);
    tx.onabort = () => reject(error || tx.error);
    tx.onerror = () => reject(tx.error);
  });
}
function apiFetch(route, body, raw = false, signal) {
  return fetch("./api/" + route, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      ...(token ? { Authorization: "Bearer " + token } : {}),
      ...(body !== undefined
        ? { "Content-Type": raw ? "image/jpeg" : "application/json" }
        : {}),
    },
    cache: "no-store",
    signal,
    body: body === undefined ? undefined : raw ? body : JSON.stringify(body),
  });
}
async function request(route, body, raw = false, signal) {
  const res = await apiFetch(route, body, raw, signal);
  const v = await res.json().catch(() => null);
  if (!res.ok || v === null) {
    throw Object.assign(
      Error(v?.error || "Сервер временно недоступен. Попробуйте ещё раз."),
      {
        status: res.status,
      },
    );
  }
  return v;
}
export async function login(as) {
  tg?.ready();
  if (tg?.initData) tg.expand();
  if (standalonePreview) {
    database ??= await openPreview();
    demo = true;
    actor = await local((s) => {
      const user = s.users.find(
        (u) => u.id === (as || sessionStorage.getItem("kerch-demo-person")),
      );
      if (user) {
        user.verified = true;
        return user.id;
      }
      const u = person("Сосед");
      u.verified = true;
      s.users.push(u);
      return u.id;
    });
    sessionStorage.setItem("kerch-demo-person", actor);
  } else {
    token = !as && !tg?.initData && sessionStorage.getItem("kerch-session");
    demo = sessionStorage.getItem("kerch-mode") === "demo";
    if (token) {
      try {
        return await state();
      } catch {
        token = null;
      }
    }
    const v = await request("login", {
      initData: tg?.initData || "",
      demoId: as || sessionStorage.getItem("kerch-dev-person"),
    });
    token = v.token;
    demo = v.demo;
    sessionStorage.setItem("kerch-session", token);
    sessionStorage.setItem("kerch-mode", demo ? "demo" : "live");
    if (demo) sessionStorage.setItem("kerch-dev-person", v.me);
  }
  return state();
}
export const state = () =>
  standalonePreview ? local((s) => present(s, actor)) : request("state");
export async function act(action, data) {
  if (standalonePreview)
    return local((s) => ({
      value: change(s, actor, action, data, {
        photoAllowed: (v) =>
          typeof v === "string" &&
          v.startsWith("data:image/jpeg;base64,") &&
          v.length < 1070000,
      }),
      state: present(s, actor),
    }));
  const payload = { action, data, operation: uid() };
  try {
    return await request("action", payload);
  } catch (e) {
    if (!(e instanceof TypeError)) throw e;
    return request("action", payload);
  }
}
async function preparePhoto(file, maxEdge, encode) {
  if (file.size > 16 * 1024 * 1024)
    throw Error("Выберите фотографию меньше 16 МБ");
  const objectURL = URL.createObjectURL(file),
    im = new Image();
  im.src = objectURL;
  try {
    await im.decode();
    const k = Math.min(
        1,
        maxEdge / Math.max(im.naturalWidth, im.naturalHeight),
      ),
      c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(k * im.width));
    c.height = Math.max(1, Math.round(k * im.height));
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(im, 0, 0, c.width, c.height);
    return await encode(c);
  } finally {
    URL.revokeObjectURL(objectURL);
  }
}
export function photo(file) {
  return preparePhoto(file, 1000, async (canvas) => {
    if (standalonePreview) return canvas.toDataURL("image/jpeg", 0.78);
    const blob = await new Promise((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.78),
    );
    return (await request("photo", blob, true)).url;
  });
}
export async function submitVerification(studentNumber, room, file) {
  let photo;
  try {
    photo = await preparePhoto(file, 1600, (canvas) => {
      for (const quality of [0.82, 0.7, 0.58]) {
        const encoded = canvas.toDataURL("image/jpeg", quality).split(",")[1];
        if (encoded && encoded.length <= 560_000) return encoded;
      }
      const smaller = document.createElement("canvas");
      smaller.width = Math.max(1, Math.round(canvas.width * 0.72));
      smaller.height = Math.max(1, Math.round(canvas.height * 0.72));
      smaller
        .getContext("2d")
        .drawImage(canvas, 0, 0, smaller.width, smaller.height);
      const encoded = smaller.toDataURL("image/jpeg", 0.7).split(",")[1];
      if (!encoded || encoded.length > 560_000) throw Error();
      return encoded;
    });
  } catch {
    throw Error(
      "Не удалось подготовить фото. Попробуйте сделать новый снимок или выбрать другой JPEG.",
    );
  }
  const payload = { studentNumber, room, photo };
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return await request("verification/submit", payload);
    } catch (e) {
      if (!(e instanceof TypeError) && ![502, 503, 504].includes(e.status))
        throw e;
      const current = await state().catch(() => null);
      if (["pending", "approved"].includes(current?.verification?.status))
        return current;
    }
  }
  throw Error(
    "Связь прервалась. Проверьте интернет и попробуйте отправить заявку ещё раз.",
  );
}
async function withAdminTimeout(run, write = false) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    return await run(controller.signal);
  } catch (error) {
    if (!controller.signal.aborted) throw error;
    throw Error(write
      ? "Сервер не ответил вовремя. Перед повтором откройте список заново и проверьте результат."
      : "Сервер не ответил вовремя. Попробуйте открыть раздел ещё раз.");
  } finally {
    clearTimeout(timer);
  }
}

const adminRequest = (route, body) =>
  withAdminTimeout((signal) => request(route, body, false, signal), body !== undefined);
export const verificationQueue = () => adminRequest("verification/queue");
export const verificationNumbers = (id) => adminRequest("verification/resident/" + encodeURIComponent(id));
export const adminList = (section, page, chat = "") =>
  adminRequest(`admin/${section}${chat ? "/" + encodeURIComponent(chat) : ""}?page=${page}`);
export const adminAction = (action, id) => adminRequest("admin/" + action, { id });
export const submitPublicationReport = (post, reason) => request("publication-report", { post, reason });
export const decidePublicationReport = (id, decision) => adminRequest("admin/report", { id, decision });
export const decidePublicationReview = (id, decision) =>
  adminRequest("admin/publication-review", { id, decision });
export const decideVerification = (ticket, decision) =>
  adminRequest("verification/review", { ticket, decision });
export async function verificationImage(ticket) {
  return withAdminTimeout((signal) => privateImage("verification/photo/" + encodeURIComponent(ticket), signal));
}

export function catalogPhoto(id) {
  return privateImage("catalog-photo/" + encodeURIComponent(id));
}

async function privateImage(route, signal) {
  const res = await apiFetch(route, undefined, false, signal);
  if (!res.ok) throw Error((await res.json()).error);
  return res.blob();
}
