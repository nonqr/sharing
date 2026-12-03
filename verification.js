import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { resolveVerifiedPublications } from "./admin.js";

const MAX_PHOTO_BYTES = 1_200_000;
export const MAX_VERIFICATION_BODY = 1_610_000;
const cipherName = "aes-256-gcm";
const nonceBytes = 12;
const tagBytes = 16;
const formatVersion = 1;

function seal(key, ticket, field, plain) {
  const nonce = randomBytes(nonceBytes);
  const cipher = createCipheriv(cipherName, key, nonce, { authTagLength: tagBytes });
  cipher.setAAD(Buffer.from(ticket + ":" + field));
  const encoded = Buffer.concat([cipher.update(plain), cipher.final()]);
  return Buffer.concat([Buffer.from([formatVersion]), nonce, cipher.getAuthTag(), encoded]);
}

function unseal(key, ticket, field, stored) {
  const data = Buffer.from(stored);
  const header = 1 + nonceBytes + tagBytes;
  if (data.length < header || data[0] !== formatVersion) throw Error("Не удалось прочитать данные заявки");
  const cipher = createDecipheriv(cipherName, key, data.subarray(1, 1 + nonceBytes), {
    authTagLength: tagBytes,
  });
  cipher.setAAD(Buffer.from(ticket + ":" + field));
  cipher.setAuthTag(data.subarray(1 + nonceBytes, header));
  return Buffer.concat([cipher.update(data.subarray(header)), cipher.final()]);
}

export function verificationStore(db, { adminIds, fail, mutate, encryptionKey = "" }) {
  const key = Buffer.from(encryptionKey, "base64url");
  if ((adminIds.size || encryptionKey) && (key.length !== 32 || key.toString("base64url") !== encryptionKey))
    throw Error("Для верификации нужен 32-байтный VERIFICATION_KEY в формате base64url");
  db.exec(`CREATE TABLE IF NOT EXISTS verification (
    user TEXT PRIMARY KEY,
    ticket TEXT NOT NULL UNIQUE,
    status TEXT NOT NULL CHECK (status IN ('pending','approved','rejected','blocked')),
    first_name TEXT,
    last_name TEXT,
    room TEXT,
    private_details BLOB,
    resident_details BLOB,
    photo BLOB,
    submitted INTEGER NOT NULL
  )`);
  const columns = new Set(
    db
      .prepare("PRAGMA table_info(verification)")
      .all()
      .map((column) => column.name),
  );
  if (!columns.has("room")) {
    db.exec("ALTER TABLE verification ADD COLUMN room TEXT");
  }
  if (!columns.has("private_details")) {
    db.exec("ALTER TABLE verification ADD COLUMN private_details BLOB");
  }
  if (!columns.has("resident_details")) {
    db.exec("ALTER TABLE verification ADD COLUMN resident_details BLOB");
  }
  if (key.length) {
    const fingerprint = createHash("sha256").update(key).digest("hex");
    const legacy = db.prepare(
      "SELECT ticket, first_name AS firstName, last_name AS lastName, room, photo FROM verification " +
      "WHERE status='pending' AND private_details IS NULL",
    );
    const migrate = db.prepare(
      "UPDATE verification SET private_details=?, photo=?, first_name=NULL, last_name=NULL, room=NULL WHERE ticket=?",
    );
    db.exec("BEGIN IMMEDIATE");
    let migrated = false;
    try {
      const knownKey = db.prepare("SELECT value FROM meta WHERE key='verification_key'").get()?.value;
      if (knownKey && knownKey !== fingerprint) throw Error("Ключ верификации не подходит к этой базе");
      for (const { ticket, photo, ...details } of legacy.all()) {
        migrate.run(seal(key, ticket, "details", JSON.stringify(details)),
          seal(key, ticket, "photo", photo), ticket);
        migrated = true;
      }
      db.prepare("INSERT OR IGNORE INTO meta VALUES('verification_key', ?)").run(fingerprint);
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
    if (migrated) db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
  }
  const isReviewer = (user) => adminIds.has(user.telegram);
  function requireReviewer(user) {
    if (!isReviewer(user)) fail(403, "Эта страница доступна проверяющему");
  }
  const status = db.prepare("SELECT status FROM verification WHERE user = ?");
  const pending = db.prepare(
    "SELECT ticket, user, private_details AS privateDetails, submitted " +
      "FROM verification WHERE status = 'pending' ORDER BY submitted, ticket",
  );
  const photo = db.prepare(
    "SELECT photo FROM verification WHERE ticket = ? AND status = 'pending'",
  );
  const pendingDetails = db.prepare(
    "SELECT user, private_details AS privateDetails FROM verification WHERE ticket = ? AND status = 'pending'",
  );
  const residentDetails = db.prepare(
    "SELECT ticket, resident_details AS details FROM verification WHERE user=? AND resident_details IS NOT NULL",
  );
  const hasResidentDetails = db.prepare(
    "SELECT 1 FROM verification WHERE user=? AND resident_details IS NOT NULL",
  );
  const submit = db.prepare(
    "INSERT INTO verification(user,ticket,status,private_details,photo,submitted) " +
    "VALUES(?,?,'pending',?,?,?) ON CONFLICT(user) DO UPDATE SET " +
      "ticket=excluded.ticket,status=excluded.status,first_name=NULL,last_name=NULL,room=NULL," +
      "private_details=excluded.private_details,photo=excluded.photo,submitted=excluded.submitted " +
      "WHERE verification.status = 'rejected'",
  );
  const decide = db.prepare(
    "UPDATE verification SET status=?, first_name=NULL, last_name=NULL, room=NULL, private_details=NULL, photo=NULL, resident_details=? " +
      "WHERE ticket=? AND status='pending'",
  );
  const clearApplication = db.prepare(
    "UPDATE verification SET status='blocked', first_name=NULL, last_name=NULL, room=NULL, private_details=NULL, photo=NULL WHERE user=?",
  );
  function blockResident(state, id) {
    const resident = state.users.find((candidate) => candidate.id === id);
    if (!resident) fail(404, "Участник не найден");
    if (isReviewer(resident)) fail(400, "Нельзя заблокировать администратора");
    if (resident.blocked) return;
    resident.blocked = true;
    resident.verified = false;
    clearApplication.run(id);
    db.prepare("DELETE FROM sessions WHERE user=?").run(id);
    const pendingPosts = new Set(state.posts
      .filter((post) => post.owner === id && post.status === "pending-review")
      .map((post) => post.id));
    const cancelled = new Set();
    for (const chat of state.chats) {
      if (chat.status !== "active" || (chat.owner !== id && chat.guest !== id)) continue;
      chat.status = "cancelled";
      cancelled.add(chat.id);
      const post = state.posts.find((candidate) => candidate.id === chat.post);
      if (post?.status === "busy") post.status = "closed";
    }
    state.queue = state.queue.filter((job) =>
      job.to !== id && !cancelled.has(job.chat) && !pendingPosts.has(job.publicationReview ?? job.catalogReview),
    );
  }
  return {
    isReviewer,
    requireReviewer,
    blockResident,
    profile(user) {
      return {
        enabled: adminIds.size > 0,
        canReview: isReviewer(user),
        status: status.get(user.id)?.status ?? "unverified",
      };
    },
    hasResidentDetails(id) {
      return Boolean(hasResidentDetails.get(id));
    },
    residentDetails(user, id) {
      requireReviewer(user);
      const row = residentDetails.get(id);
      if (!row) fail(404, "Сохранённых номеров нет");
      return JSON.parse(unseal(key, row.ticket, "resident", row.details).toString());
    },
    submit(user, data) {
      if (!adminIds.size) fail(503, "Верификация сейчас недоступна");
      if (!user.building) fail(403, "Сначала укажите корпус и этаж");
      const studentNumber = typeof data?.studentNumber === "string" ? data.studentNumber.trim() : "";
      if (!/^[0-9]{1,24}$/.test(studentNumber)) fail(400, "Укажите номер студенческого билета цифрами");
      const room =
        typeof data?.room === "string" ? data.room.trim().normalize("NFC") : "";
      if (!/^[\p{L}\d /-]{1,12}$/u.test(room) || !/\d/.test(room)) {
        fail(400, "Укажите номер комнаты, например 205А");
      }
      const input = data?.photo;
      if (
        typeof input !== "string" ||
        input.length > 1_600_000 ||
        !/^[A-Za-z0-9+/]+={0,2}$/.test(input)
      ) {
        fail(400, "Добавьте фото студенческого билета");
      }
      const image = Buffer.from(input, "base64");
      if (
        image.length > MAX_PHOTO_BYTES ||
        image.length < 5 ||
        image[0] !== 255 ||
        image[1] !== 216 ||
        image[2] !== 255 ||
        image.at(-2) !== 255 ||
        image.at(-1) !== 217
      ) {
        fail(400, "Не удалось прочитать фото. Сделайте снимок ещё раз");
      }
      return mutate((state) => {
        const applicant = state.users.find(
          (candidate) => candidate.id === user.id,
        );
        if (!applicant || applicant.blocked) fail(403, "Профиль заблокирован");
        if (status.get(user.id)?.status === "pending") return false;
        const ticket = crypto.randomUUID();
        const result = submit.run(
          user.id,
          ticket,
          seal(key, ticket, "details", JSON.stringify({ studentNumber, room })),
          seal(key, ticket, "photo", image),
          Date.now(),
        );
        if (!result.changes) fail(409, "Заявка уже рассмотрена");
        return true;
      });
    },
    list(user, state) {
      requireReviewer(user);
      const residents = new Map(state.users.map((candidate) => [candidate.id, candidate]));
      return pending.all().map(({ privateDetails, ...application }) => {
        const { studentNumber, room } = JSON.parse(unseal(key, application.ticket, "details", privateDetails).toString());
        const applicant = residents.get(application.user);
        return {
          ...application, studentNumber, room,
          name: applicant?.name ?? "Участник",
          reviewer: Boolean(applicant && isReviewer(applicant)),
        };
      });
    },
    photo(user, id) {
      requireReviewer(user);
      const row = photo.get(id);
      if (!row) fail(404, "Фото больше недоступно");
      return unseal(key, id, "photo", row.photo);
    },
    review(user, id, decision) {
      requireReviewer(user);
      if (!["approved", "rejected", "blocked"].includes(decision)) {
        fail(400, "Выберите решение");
      }
      mutate((state) => {
        const row = pendingDetails.get(id);
        if (!row) fail(409, "Эта заявка уже рассмотрена");
        let saved = null;
        if (decision === "approved") {
          const { studentNumber, room } = JSON.parse(unseal(key, id, "details", row.privateDetails).toString());
          if (studentNumber && room) saved = seal(key, id, "resident", JSON.stringify({ studentNumber, room }));
        }
        decide.run(decision, saved, id);
        if (decision === "blocked") blockResident(state, row.user);
        if (decision === "approved") {
          state.users.find((candidate) => candidate.id === row.user).verified = true;
          resolveVerifiedPublications(state, row.user);
        }
      });
    },
  };
}
