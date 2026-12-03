import { change, expirePublications, unreadMessages } from "./public/model.js";
export function startBot({ token, url, db, read, mutate, adminIds }) {
  const call = async (method, body) => {
    const res = await fetch(
      "https://api.telegram.org/bot" + token + "/" + method,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(35000),
      },
    );
    const data = await res.json();
    if (!data.ok) {
      const error = Error("Telegram " + method + " вернул " + data.error_code);
      error.code = data.error_code;
      error.retry = data.parameters?.retry_after;
      throw error;
    }
    return data.result;
  };
  const open = { text: "Открыть Керчь.Шеринг", web_app: { url } };
  async function handle(u) {
    const msg = u.message;
    if (
      msg?.chat.type === "private" &&
      /^\/start(?:@\w+)?(?: |$)/.test(msg.text || "")
    ) {
      const post = msg.text.match(/^\/start(?:@\w+)?\s+post_([a-f0-9-]{36})\s*$/)?.[1];
      const target = new URL(url);
      if (post) target.searchParams.set("post", post);
      await call("sendMessage", {
        chat_id: msg.chat.id,
        text: post ? "Откройте публикацию в Керчь.Шеринг." :
          "Добро пожаловать в Керчь.Шеринг! Выберите свой корпус и найдите нужную вещь у соседей.",
        reply_markup: { inline_keyboard: [[post
          ? { text: "Открыть публикацию", web_app: { url: target.href } }
          : open]] },
      });
    }
    const q = u.callback_query;
    if (!q) return;
    let text = "Сделка недоступна";
    try {
      const [action, id] = String(q.data || "").split(":");
      const publicationAction =
        action === "pub-renew"
          ? "renew-publication"
          : action === "pub-withdraw"
            ? "withdraw-publication"
            : null;
      if (!publicationAction && !["done", "clean"].includes(action))
        throw Error(text);
      mutate((s) => {
        const me = s.users.find((p) => p.telegram === q.from.id);
        if (!me) throw Error(text);
        if (publicationAction) {
          if (!/^[a-f0-9-]{36}$/.test(id || ""))
            throw Error("Публикация недоступна");
          change(s, me.id, publicationAction, { ticket: id });
        } else
          change(s, me.id, "confirm", { chat: id, clean: action === "clean" });
      });
      text = publicationAction
        ? action === "pub-renew"
          ? "Публикация снова в ленте"
          : "Публикация снята"
        : "Подтверждение принято";
      if (publicationAction && q.message?.chat.type === "private") {
        void call("editMessageReplyMarkup", {
          chat_id: q.message.chat.id,
          message_id: q.message.message_id,
          reply_markup: { inline_keyboard: [[open]] },
        }).catch(() => {});
      }
    } catch (e) {
      text = e.message.slice(0, 150);
    }
    await call("answerCallbackQuery", { callback_query_id: q.id, text }).catch(
      () => {},
    );
  }
  async function poll() {
    while (true) {
      try {
        const offset = Number(
          db.prepare("SELECT value FROM meta WHERE key='offset'").get()
            ?.value || 0,
        );
        const updates = await call("getUpdates", {
          offset,
          timeout: 20,
          allowed_updates: ["message", "callback_query"],
        });
        for (const u of updates) {
          await handle(u);
          db.prepare("INSERT OR REPLACE INTO meta VALUES('offset',?)").run(
            String(u.update_id + 1),
          );
        }
      } catch (e) {
        console.error("Получение событий бота временно недоступно");
        await new Promise((r) => setTimeout(r, 5000));
      }
    }
  }
  let sending = false;
  async function deliver() {
    if (sending) return;
    sending = true;
    try {
      mutate((state) => expirePublications(state));
      for (const n of read()
        .queue.filter((n) => n.next <= Date.now())
        .slice(0, 25)) {
        const state = read(),
          user = state.users.find((u) =>
            n.telegram ? u.telegram === n.telegram : u.id === n.to,
          );
        const recipient = n.telegram || user?.telegram;
        const adminNotice = n.publicationReview || n.catalogReview || n.moderationAlert;
        const chatNotice = n.unreadChat && state.chats.find((c) => c.id === n.chat);
        if (
          !state.queue.some((job) => job.id === n.id) ||
          !recipient ||
          user?.blocked ||
          (adminNotice && !adminIds.has(recipient)) ||
          (!adminNotice && user?.notificationsEnabled === false) ||
          (n.unreadChat && (!chatNotice || !unreadMessages(chatNotice, n.to)))
        ) {
          mutate((s) => {
            s.queue = s.queue.filter((x) => x.id !== n.id);
          });
          continue;
        }
        try {
          const buttons = [[open]];
          if (chatNotice) {
            const target = new URL(url);
            target.searchParams.set("chat", chatNotice.id);
            target.hash = "chats";
            buttons[0] = [{ text: "Открыть чат", web_app: { url: target.href } }];
          }
          if (n.publicationExpiry) {
            const active = state.posts.some(
              (p) =>
                p.expiryTicket === n.publicationExpiry &&
                p.status === "expired",
            );
            if (!active) {
              mutate((s) => {
                s.queue = s.queue.filter((x) => x.id !== n.id);
              });
              continue;
            }
            buttons.splice(
              0,
              1,
              [
                {
                  text: "Еще актуально (продлить)",
                  callback_data: "pub-renew:" + n.publicationExpiry,
                },
              ],
              [
                {
                  text: "Снять с публикации",
                  callback_data: "pub-withdraw:" + n.publicationExpiry,
                },
              ],
            );
          }
          if (n.buttons) {
            const c = state.chats.find((c) => c.id === n.chat);
            if (c?.status === "active") {
              const rental =
                state.posts.find((p) => p.id === c.post)?.type === "rent" &&
                n.to === c.owner;
              if (rental)
                buttons.unshift([
                  {
                    text: "Возвращено без замечаний",
                    callback_data: "clean:" + c.id,
                  },
                ]);
              buttons.unshift([
                {
                  text: rental
                    ? "Возвращено с замечанием"
                    : "Подтвердить завершение",
                  callback_data: "done:" + c.id,
                },
              ]);
            }
          }
          await call("sendMessage", {
            chat_id: recipient,
            text: n.text,
            reply_markup: { inline_keyboard: buttons },
          });
          mutate((s) => {
            s.queue = s.queue.filter((x) => x.id !== n.id);
          });
        } catch (e) {
          mutate((s) => {
            const job = s.queue.find((x) => x.id === n.id);
            if (!job) return;
            if (e.code === 403 || e.code === 400) {
              s.queue = s.queue.filter((x) => x.id !== n.id);
              return;
            }
            job.tries++;
            job.next =
              Date.now() +
              1000 * (e.retry || Math.min(3600, 2 ** Math.min(12, job.tries)));
          });
        }
      }
    } finally {
      sending = false;
    }
  }
  call("setChatMenuButton", {
    menu_button: { type: "web_app", text: "Открыть", web_app: { url } },
  }).catch(() => console.error("Не удалось настроить кнопку меню бота"));
  void poll();
  const processQueue = () =>
    deliver().catch(() => console.error("Ошибка обработки уведомлений"));
  void processQueue();
  setInterval(processQueue, 15000);
}
