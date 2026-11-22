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
async function request(route, body, raw = false) {
  const res = await fetch("./api/" + route, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      ...(token ? { Authorization: "Bearer " + token } : {}),
      ...(body !== undefined
        ? { "Content-Type": raw ? "image/jpeg" : "application/json" }
        : {}),
    },
    body: body === undefined ? undefined : raw ? body : JSON.stringify(body),
  });
  const v = await res.json();
  if (!res.ok) throw Error(v.error || "Не удалось сохранить изменения");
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
      if (user) return user.id;
      const u = person("Сосед");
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
export async function photo(file) {
  if (file.size > 16 * 1024 * 1024)
    throw Error("Выберите фотографию меньше 16 МБ");
  const objectURL = URL.createObjectURL(file),
    im = new Image();
  im.src = objectURL;
  try {
    await im.decode();
    const k = Math.min(1, 1000 / Math.max(im.naturalWidth, im.naturalHeight)),
      c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(k * im.width));
    c.height = Math.max(1, Math.round(k * im.height));
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(im, 0, 0, c.width, c.height);
    const data = c.toDataURL("image/jpeg", 0.78);
    if (standalonePreview) return data;
    const blob = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.78));
    return (await request("photo", blob, true)).url;
  } finally {
    URL.revokeObjectURL(objectURL);
  }
}
