const MAX_PHOTO_BYTES = 1_200_000;
export const MAX_VERIFICATION_BODY = 1_610_000;

function verificationName(value, field, fail) {
  const name = typeof value === "string" ? value.trim().normalize("NFC") : "";
  if (!/^[\p{L}\p{M}][\p{L}\p{M} '\u2019-]{0,59}$/u.test(name)) {
    fail(400, "Проверьте поле «" + field + "»");
  }
  return name;
}

export function verificationStore(db, { adminIds, fail, mutate }) {
  db.exec(`CREATE TABLE IF NOT EXISTS verification (
    user TEXT PRIMARY KEY,
    ticket TEXT NOT NULL UNIQUE,
    status TEXT NOT NULL CHECK (status IN ('pending','approved','rejected','blocked')),
    first_name TEXT,
    last_name TEXT,
    room TEXT,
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
  const isReviewer = (user) => adminIds.has(user.telegram);
  function requireReviewer(user) {
    if (!isReviewer(user)) fail(403, "Эта страница доступна проверяющему");
  }
  const status = db.prepare("SELECT status FROM verification WHERE user = ?");
  const pending = db.prepare(
    "SELECT ticket, user, first_name AS firstName, last_name AS lastName, room, submitted " +
      "FROM verification WHERE status = 'pending' ORDER BY submitted, ticket",
  );
  const photo = db.prepare(
    "SELECT photo FROM verification WHERE ticket = ? AND status = 'pending'",
  );
  const submit = db.prepare(
    "INSERT INTO verification(user,ticket,status,first_name,last_name,room,photo,submitted) " +
      "VALUES(?,?,'pending',?,?,?,?,?) ON CONFLICT(user) DO UPDATE SET " +
      "ticket=excluded.ticket,status=excluded.status,first_name=excluded.first_name," +
      "last_name=excluded.last_name,room=excluded.room,photo=excluded.photo,submitted=excluded.submitted " +
      "WHERE verification.status = 'rejected'",
  );
  const decide = db.prepare(
    "UPDATE verification SET status=?, first_name=NULL, last_name=NULL, room=NULL, photo=NULL " +
      "WHERE ticket=? AND status='pending' RETURNING user",
  );
  const clearApplication = db.prepare(
    "UPDATE verification SET status='blocked', first_name=NULL, last_name=NULL, room=NULL, photo=NULL WHERE user=?",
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
      job.to !== id && !cancelled.has(job.chat) && !pendingPosts.has(job.catalogReview),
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
    submit(user, data) {
      if (!adminIds.size) fail(503, "Верификация сейчас недоступна");
      if (!user.building) fail(403, "Сначала укажите корпус и этаж");
      const firstName = verificationName(data?.firstName, "Имя", fail);
      const lastName = verificationName(data?.lastName, "Фамилия", fail);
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
        const result = submit.run(
          user.id,
          crypto.randomUUID(),
          firstName,
          lastName,
          room,
          image,
          Date.now(),
        );
        if (!result.changes) fail(409, "Заявка уже рассмотрена");
        return true;
      });
    },
    list(user, state) {
      requireReviewer(user);
      const reviewers = new Set(state.users.filter(isReviewer).map((candidate) => candidate.id));
      return pending.all().map((application) => ({
        ...application,
        reviewer: reviewers.has(application.user),
      }));
    },
    photo(user, id) {
      requireReviewer(user);
      const row = photo.get(id);
      if (!row) fail(404, "Фото больше недоступно");
      return row.photo;
    },
    review(user, id, decision) {
      requireReviewer(user);
      if (!["approved", "rejected", "blocked"].includes(decision)) {
        fail(400, "Выберите решение");
      }
      mutate((state) => {
        const row = decide.get(decision, id);
        if (!row) fail(409, "Эта заявка уже рассмотрена");
        if (decision === "blocked") blockResident(state, row.user);
        if (decision === "approved") state.users.find((candidate) => candidate.id === row.user).verified = true;
      });
    },
  };
}
