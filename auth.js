import { createHmac, timingSafeEqual } from "node:crypto";
export function telegramAvatar(photo) {
  if (typeof photo !== "string" || photo.length > 2048) return null;
  if (!URL.canParse(photo)) return null;
  const url = new URL(photo);
  return url.protocol === "https:" && !url.username && !url.password
    ? url.href
    : null;
}

export function telegramUser(init, token, now = Date.now()) {
  const p = new URLSearchParams(init),
    hash = p.get("hash");
  if (!token || !/^\w{64}$/.test(hash || ""))
    throw Error("Откройте приложение заново из Telegram");
  p.delete("hash");
  const lines = [...p]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => k + "=" + v)
    .join("\n");
  const key = createHmac("sha256", "WebAppData").update(token).digest();
  const expected = createHmac("sha256", key).update(lines).digest();
  const actual = Buffer.from(hash, "hex");
  const time = Number(p.get("auth_date")),
    age = now / 1000 - time;
  if (
    actual.length !== 32 ||
    !timingSafeEqual(expected, actual) ||
    !Number.isFinite(age) ||
    age > 3600 ||
    age < -60
  )
    throw Error("Сеанс Telegram истёк. Откройте приложение заново");
  const user = JSON.parse(p.get("user") || "null");
  if (!Number.isSafeInteger(user?.id) || user.id <= 0)
    throw Error("Не удалось определить пользователя Telegram");
  return user;
}
