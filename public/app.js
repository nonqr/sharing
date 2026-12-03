import { categories, formats, badgeNames, badgeRules, canCompleteRequest, checkPublicationAvailability, isPublicPublication, publicationQuota, reportReasons } from "./model.js";
import { icon } from "./icons.js";
import { checkPublication } from "./moderation.js";
import {
  login,
  state,
  act,
  photo,
  demo,
  submitVerification,
  verificationQueue,
  verificationNumbers,
  verificationImage,
  decideVerification,
  adminList,
  adminAction,
  decidePublicationReview,
  catalogPhoto,
  submitPublicationReport,
  decidePublicationReport,
} from "./client.js";
const app = document.querySelector("#app"),
  dialog = document.querySelector("#dialog"),
  toastEl = document.querySelector("#toast");
const tg = window.Telegram?.WebApp;
const homePage = "board";
const mainPages = ["board", "catalog", "chats", "profile"];
const publicationPageSize = 8;
const catalogPhotoUrls = new Set();
const pendingReadMarkers = new Set();
const unreadBadge = '<span class="unread-badge" aria-hidden="true" hidden></span>';
const adminRequests = new WeakSet();
let adminConfirmation;
let adminStateDirty = false;
let S,
  page = homePage,
  category = "",
  type = "",
  building = "",
  query = "",
  sort = "new",
  openChat = "",
  publicationsPage = 1,
  dialogKey = "",
  busy = false,
  timer,
  afterProfile,
  verificationObjectUrl,
  pendingVerifications = [];
let linkedPost = new URLSearchParams(location.search).get("post");
const pages = {
  catalog: ["Каталог", "catalog"],
  board: ["Стол заказов", "board"],
  favorites: ["Избранное", "heart"],
  chats: ["Сообщения", "chat"],
  profile: ["Мой профиль", "user"],
};
const catIcons = [
  "tools",
  "laptop",
  "book",
  "kitchen",
  "ball",
  "shirt",
  "more",
];
const esc = (v) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const u = (id) => S.users.find((x) => x.id === id);
const me = () => u(S.me);
function avatar(person, large = false) {
  return (
    '<span class="avatar' +
    (large ? " large" : "") +
    '" aria-hidden="true"><span>' +
    esc(Array.from(person.name)[0]) +
    "</span>" +
    (person.avatar
      ? '<img src="' +
        esc(person.avatar) +
        '" alt="" referrerpolicy="no-referrer">'
      : "") +
    "</span>"
  );
}
function verifiedMark(person) {
  return person.verified
    ? '<span class="verified-mark" role="img" aria-label="Профиль подтверждён" title="Профиль подтверждён">' +
        icon("check", 13) +
        "</span>"
    : "";
}
const post = (id) => S.posts.find((x) => x.id === id);
const chat = (id) => S.chats.find((x) => x.id === id);
const money = (n) => Number(n).toLocaleString("ru-RU") + " ₽";
const price = (p) =>
  p.type === "free"
    ? "Бесплатно"
    : p.type === "swap"
      ? p.exchange
      : p.type === "help"
        ? p.price > 0
          ? money(p.price)
          : "Бесплатно"
        : money(p.price) + (p.type === "rent" ? " / " + p.unit : "");
function status(p) {
  if (p.moderatedAt) return "Удалено";
  if (p.withdrawn) return "Снято";
  if (p.fulfilled) return "Выполнено";
  if (p.kind === "request" && p.status === "busy") return "Ждёт подтверждения";
  return {
    free: "Свободно",
    busy: "Занято",
    closed: "Закрыто",
    expired: "Ждёт продления",
    "pending-review": "На модерации",
    "rejected-review": "Отклонено модератором",
  }[p.status];
}
const inFeed = (p) =>
  !p.withdrawn && (p.status === "free" || p.status === "busy");
const badge = (p) =>
  '<span class="badge ' +
  p.type +
  '">' +
  icon(p.type, 14) +
  " " +
  esc(formats[p.type] || "Запрос") +
  "</span>";
const empty = (title, desc = "") =>
  '<div class="empty">' +
  icon("box", 35) +
  "<h3>" +
  title +
  "</h3><p>" +
  desc +
  "</p></div>";
const options = (arr, current) =>
  arr
    .map(
      ([key, label]) =>
        '<option value="' +
        esc(key) +
        '" ' +
        (String(key) === String(current) ? "selected" : "") +
        ">" +
        esc(label) +
        "</option>",
    )
    .join("");
const select = (key, arr, value, ico) =>
  '<label class="select-wrap">' +
  icon(ico, 16) +
  '<select aria-label="' +
  (key === "building" ? "Фильтр по корпусу" : "Сортировка") +
  '" id="' +
  key +
  '">' +
  options(arr, value) +
  "</select>" +
  icon("down", 14) +
  "</label>";
function toast(text) {
  toastEl.textContent = text;
  toastEl.classList.add("show");
  clearTimeout(timer);
  timer = setTimeout(() => toastEl.classList.remove("show"), 3600);
}
function nav(k) {
  const current = page === k;
  const active = current || (page === "favorites" && k === "catalog");
  return (
    '<button class="navlink ' +
    (active ? "active" : "") +
    '" data-page="' +
    k +
    '" ' +
    (current ? 'aria-current="page"' : "") +
    ">" +
    icon(pages[k][1]) +
    "<span>" +
    pages[k][0] +
    "</span>" +
    (k === "chats" ? unreadBadge : "") +
    "</button>"
  );
}
function updateUnreadBadge(button, count, label) {
  const badge = button.querySelector(".unread-badge");
  badge.hidden = count === 0;
  badge.textContent = count > 99 ? "99+" : String(count);
  button.setAttribute("aria-label", count ? `${label}, непрочитанных сообщений ${count}` : label);
}
function updateUnreadBadges() {
  const unreadByChat = new Map(S.chats.map((entry) => [entry.id, entry.unread ?? 0]));
  const total = [...unreadByChat.values()].reduce((sum, unread) => sum + unread, 0);
  for (const button of document.querySelectorAll('.navlink[data-page="chats"]'))
    updateUnreadBadge(button, total, "Сообщения");
  for (const button of document.querySelectorAll(".chat-item[data-chat]"))
    updateUnreadBadge(button, unreadByChat.get(button.dataset.chat) ?? 0,
      button.querySelector("b").textContent + ", " + button.querySelector("small").textContent);
}
function brand() {
  return (
    '<a class="brand" href="#' +
    homePage +
    '"><img src="./images/logo.svg" alt=""><span>Керчь<span class="brand-dot">.</span>Шеринг</span></a>'
  );
}
function render() {
  const showGeo = page === "favorites";
  const createLabel = page === "board" ? "Создать запрос" : "Разместить объявление";
  app.innerHTML =
    "<aside>" +
    brand() +
    '<div class="side-group"><div class="overline">Площадка</div>' +
    nav("board") +
    nav("catalog") +
    '</div><div class="side-group"><div class="overline">Личное</div>' +
    nav("chats") +
    nav("profile") +
    '</div><div class="side-bottom"><div class="campus-icon">' +
    icon("building", 22) +
    '</div><div><b>Общежитие</b><small>Керчь · корпуса 2 и 3</small></div></div></aside><main><header><div class="crumb">' +
    icon("building", 16) +
    " <span>Общежитие</span><i>/</i><b>" +
    pages[page][0] +
    '</b></div><div class="mobile-brand">' +
    brand() +
    '</div><div class="head-controls">' +
    (showGeo
      ? select(
          "building",
          [
            ["", "Оба корпуса"],
            [2, "Корпус 2"],
            [3, "Корпус 3"],
          ],
          building,
          "pin",
        )
      : "") +
    '<button class="primary create" data-do="create" aria-label="' +
    createLabel +
    '">' +
    icon("plus", 17) +
    "<span>" +
    createLabel +
    '</span></button></div></header><div class="content" id="maincontent"></div></main><nav class="mobile-nav">' +
    mainPages.map(nav).join("") +
    "</nav>";
  const target = document.querySelector("#maincontent");
  if (page === "catalog")
    target.innerHTML =
      '<section class="hero"><div class="hero-text"><div class="hero-kicker"><span></span> Студенческий шеринг</div><h1>Вещи по соседству<span>.</span></h1><p>Бери в аренду, меняйся и делись вещами<br class="desktop-break"> с соседями по общежитию.</p></div><img src="./images/campus.svg" alt="Иллюстрация второго и третьего корпусов"></section>' +
      catalogTools() +
      '<section id="feed"></section>';
  if (page === "favorites")
    target.innerHTML =
      '<div class="line favorites-heading"><h1>Избранное</h1><button class="secondary" data-page="catalog">К каталогу</button></div><section id="feed"></section>';
  if (page === "board")
    target.innerHTML =
      '<section class="pageintro"><div><h1>Стол заказов<span>.</span></h1><p>Расскажи, что ищешь</p></div>' +
      '<div class="board-art" aria-hidden="true"><img class="board-lamp" src="./images/lamp.webp" alt="">' +
      '<img class="board-headphones" src="./images/headphones.webp" alt=""></div></section><section id="feed"></section>';
  if (["catalog", "favorites", "board"].includes(page)) feed();
  if (page === "chats") renderChats();
  else updateUnreadBadges();
  if (page === "profile") target.innerHTML = profileContent(me(), true);
  syncBack();
}
function catalogTools() {
  return (
    '<div class="catalog-tools"><div class="searchbox">' +
    icon("search", 20) +
    '<input id="search" type="search" placeholder="Найти вещь" value="' +
    esc(query) +
    '" aria-label="Поиск по названию и описанию"></div>' +
    '<button class="secondary catalog-favorites" data-page="favorites">' +
    icon("heart", 18) +
    'Избранное</button></div><details class="catalog-filter-panel"><summary>Фильтры ' +
    `<span id="filter-count">${[building, category, type].filter(Boolean).length || ""}</span></summary>` +
    '<div class="catalog-filter-fields">' +
    field("Корпус", '<select id="building">' + options([["", "Оба корпуса"], [2, "Корпус 2"], [3, "Корпус 3"]], building) + "</select>") +
    field("Категория", '<select id="catalog-category">' + options([["", "Все категории"], ...categories.map((c) => [c, c])], category) + "</select>") +
    field("Формат", '<select id="catalog-type">' + options([["", "Все форматы"], ...Object.entries(formats)], type) + "</select>") +
    "</div></details>"
  );
}
function time(at) {
  const m = Math.max(1, Math.floor((Date.now() - at) / 60000));
  return m < 60
    ? m + " мин назад"
    : m < 1440
      ? Math.floor(m / 60) + " ч назад"
      : new Date(at).toLocaleDateString("ru-RU", {
          day: "numeric",
          month: "short",
        });
}
function productImage(p, index = 0) {
  const src = p.photos?.[index];
  if (src?.startsWith("/media/") && ["pending-review", "rejected-review"].includes(p.status))
    return `<img class="upload" data-catalog-photo="${esc(src.slice(7))}" alt="${esc(p.title)}">`;
  return src
    ? '<img class="' +
        (src.startsWith("/images/") ? "cutout" : "upload") +
        '" src="' +
        esc(src.startsWith("/") ? "." + src : src) +
        '" alt="' +
        esc(p.title) +
        '" loading="lazy">'
    : icon(catIcons[categories.indexOf(p.category)] || "box", 48);
}
function card(p) {
  const owner = u(p.owner),
    fav = S.favorites.includes(p.id);
  return (
    '<article class="card"><button class="card-hit" data-post="' +
    p.id +
    '" aria-label="Открыть: ' +
    esc(p.title) +
    '"></button><div class="card-photo bg-' +
    (p.photos[0]
      ?.split("/")
      .pop()
      ?.split(".")[0]
      ?.slice(0, 12)
      .replace(/[^a-z]/g, "") || "plain") +
    '">' +
    productImage(p) +
    badge(p) +
    '<button data-fav="' +
    p.id +
    '" class="fav ' +
    (fav ? "on" : "") +
    '" aria-label="' +
    (fav ? "Убрать из избранного" : "В избранное") +
    '" aria-pressed="' +
    fav +
    '">' +
    icon("heart", 18) +
    '</button></div><div class="card-body"><small class="metadata">' +
    icon("building", 14) +
    " Корпус " +
    owner.building +
    " <i>·</i> " +
    owner.floor +
    " этаж</small><h3>" +
    esc(p.title) +
    "</h3><strong>" +
    esc(price(p)) +
    '</strong><div class="card-foot"><span class="status ' +
    p.status +
    '">' +
    status(p) +
    "</span><small>" +
    time(p.created) +
    "</small></div></div></article>"
  );
}
function feed() {
  const target = document.querySelector("#feed");
  if (!target) return;
  const board = page === "board";
  const norm = (v) => v.toLowerCase().replaceAll("ё", "е");
  const rows = S.posts.filter(
    (p) =>
      (board
        ? p.kind === "request" && p.status === "free" && inFeed(p)
        : (!building || u(p.owner).building === +building) && p.kind === "item" &&
          (page === "favorites"
            ? S.favorites.includes(p.id)
            : inFeed(p) &&
              (!category || p.category === category) &&
              (!type || p.type === type) &&
              norm(query.trim())
                .split(/\s+/)
                .every((w) =>
                  norm(p.title + " " + p.description).includes(w),
                ))),
  );
  if (board) rows.reverse().sort((a, b) => a.created - b.created);
  else rows.sort((a, b) =>
    sort === "cheap"
      ? (a.price || 0) - (b.price || 0) || b.created - a.created
      : sort === "old"
        ? a.created - b.created
        : b.created - a.created,
  );
  const head =
    '<div class="section-head"><h2>' +
    (page === "board"
      ? "Открытые запросы"
      : page === "favorites"
        ? "Сохранённые вещи"
        : "Объявления рядом") +
    ' <span class="count">' +
    rows.length +
    "</span></h2>" +
    (board ? "" : select(
      "sort",
      [
        ["new", "Сначала новые"],
        ["old", "Сначала старые"],
        ["cheap", "Сначала дешевле"],
      ],
      sort,
      "sort",
    )) +
    "</div>";
  target.innerHTML =
    head +
    (rows.length
      ? page === "board"
        ? '<div class="requests">' +
          rows
            .map(
              (p) =>
                '<div class="sheet"><div class="metadata">' +
                icon("pin", 15) +
                " Корпус " +
                u(p.owner).building +
                " · " +
                u(p.owner).floor +
                " этаж · " +
                time(p.created) +
                "</div><h3>" +
                esc(p.title) +
                '</h3><div class="request-footer"><span class="request-price">' +
                esc(price(p)) +
                '</span><button class="secondary" ' +
                (p.owner === S.me ? "data-post" : "data-contact") +
                '="' +
                p.id +
                '">' +
                (p.owner === S.me ? "Мой запрос" : "Предложить помощь") +
                "</button></div></div>",
            )
            .join("") +
          "</div>"
        : '<div class="grid">' + rows.map(card).join("") + "</div>"
      : empty(
          page === "favorites"
            ? "Пока ничего не сохранено"
            : page === "board"
              ? "Пока нет запросов"
              : "Таких вещей пока нет",
          page === "favorites"
            ? "Нажмите сердечко на карточке вещи."
            : page === "catalog"
              ? "Попробуйте другой запрос или фильтр."
              : "Создайте первый запрос.",
        ));
}
const lockedDialog = () =>
  dialogKey === "registration" || dialogKey === "tutorial";
function releaseVerificationImage() {
  if (verificationObjectUrl) URL.revokeObjectURL(verificationObjectUrl);
  verificationObjectUrl = undefined;
  for (const url of catalogPhotoUrls) URL.revokeObjectURL(url);
  catalogPhotoUrls.clear();
}

function loadCatalogPhotos(container) {
  for (const image of container.querySelectorAll("img[data-catalog-photo]")) {
    const id = image.dataset.catalogPhoto;
    delete image.dataset.catalogPhoto;
    catalogPhoto(id).then((blob) => {
      if (!image.isConnected || !dialog.open) return;
      const url = URL.createObjectURL(blob);
      catalogPhotoUrls.add(url);
      image.src = url;
    }).catch(() => {
      image.alt = "Фото недоступно";
    });
  }
}

dialog.addEventListener("toggle", (event) => {
  if (event.target.matches("details[open]")) loadCatalogPhotos(event.target);
}, true);
function modal(title, inner, key) {
  releaseVerificationImage();
  dialogKey = key;
  dialog.dataset.screen = key;
  dialog.innerHTML =
    '<div class="modal-head"><h2 id="modal-title" tabindex="-1"' +
    (lockedDialog() ? " autofocus" : "") +
    ">" +
    esc(title) +
    "</h2>" +
    (lockedDialog()
      ? ""
      : '<button data-do="close" class="iconbutton" aria-label="Закрыть">' +
        icon("close") +
        "</button>") +
    "</div>" +
    '<p class="admin-feedback" role="status"></p>' +
    inner +
    '<div id="form-error" role="alert"></div>';
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
  if (key === "tutorial") document.querySelector("#modal-title").focus();
  syncBack();
}
function close(completed = false) {
  if (lockedDialog() && !completed) return;
  adminConfirmation?.close();
  releaseVerificationImage();
  pendingVerifications = [];
  dialog.close();
  dialogKey = "";
  afterProfile = null;
  syncBack();
}
function syncBack() {
  if (tg?.initData) {
    if (!lockedDialog() && (dialog.open || page !== homePage))
      tg.BackButton.show();
    else tg.BackButton.hide();
    if (tg.isVersionAtLeast("6.2")) {
      if (dialogKey === "registration") tg.enableClosingConfirmation();
      else tg.disableClosingConfirmation();
    }
  }
}
function back() {
  if (adminConfirmation?.open) adminConfirmation.close();
  else if (dialog.open) close();
  else navigate(page === "favorites" ? "catalog" : homePage);
}
tg?.BackButton?.onClick(back);
function navigate(next, push = true) {
  if (lockedDialog()) return;
  if (!Object.hasOwn(pages, next)) next = homePage;
  if (dialog.open) close();
  page = next;
  if (push && location.hash !== "#" + next)
    history.pushState(null, "", "#" + next);
  render();
  window.scrollTo(0, 0);
}
function showLinkedPublication() {
  if (!linkedPost || dialog.open || !me().building || S.tutorialPending) return;
  const wanted = post(linkedPost);
  linkedPost = null;
  if (!isPublicPublication(wanted)) {
    toast("Публикация недоступна");
    return;
  }
  navigate(wanted.kind === "request" ? "board" : "catalog");
  detail(wanted.id);
}
function detail(id) {
  const p = post(id);
  if (!p || p.hidden) return;
  const owner = u(p.owner);
  modal(
    p.title,
    '<div class="detail">' +
      (p.kind === "item"
        ? '<div class="gallery">' +
          (p.photos.length
            ? p.photos
                .map((_, i) => "<div>" + productImage(p, i) + "</div>")
                .join("")
            : "<div>" + productImage(p) + "</div>") +
          "</div>"
        : "") +
      '<div class="line">' +
      badge(p) +
      '<span class="status ' +
      p.status +
      '">' +
      status(p) +
      "</span></div><h2>" +
      esc(price(p)) +
      '</h2><small class="metadata">' +
      icon("pin", 15) +
      " Корпус " +
      owner.building +
      " · " +
      owner.floor +
      " этаж" +
      (p.kind === "item" ? " · " + esc(p.category) : "") +
      "</small>" +
      (p.description ? '<p class="wrap">' + esc(p.description) + "</p>" : "") +
      (p.deposit ? "<p>Залог " + money(p.deposit) + "</p>" : "") +
      (p.temporary ? "<p>Временный обмен с возвратом</p>" : "") +
      (p.delivery
        ? '<p class="delivery">' +
          icon("check", 16) +
          " Готов принести к двери</p>"
        : "") +
      '<button class="owner" data-user="' +
      owner.id +
      '">' +
      avatar(owner) +
      "<span><b>" +
      esc(owner.name) +
      verifiedMark(owner) +
      "</b><small>" +
      (owner.rating ? owner.rating.toFixed(1) + " ★" : "Пока нет оценок") +
      " · " +
      owner.count +
      " сделок</small></span></button>" +
      owner.badges
        .map((b) => '<span class="chip">' + esc(b) + "</span>")
        .join("") +
      (p.owner !== S.me && inFeed(p) && (p.kind !== "request" || p.status === "free")
        ? '<button class="primary wide" data-contact="' +
          p.id +
          '">' +
          icon("chat", 18) +
          (p.kind === "request" ? "Предложить помощь" : "Написать") +
          "</button>"
        : "") +
      (p.owner === S.me && (inFeed(p) || ["expired", "pending-review"].includes(p.status))
        ? (p.status === "expired"
            ? "<p>Публикация скрыта из ленты из-за неактивности.</p>"
            : "") +
          '<div class="publication-actions">' +
          (canCompleteRequest(p)
            ? '<button class="primary" data-close-request="' + p.id + '">Помощь получена</button>'
            : "") +
          (p.status === "expired"
            ? '<button class="primary" data-renew-publication="' +
              p.id +
              '">Ещё актуально (продлить)</button>'
            : "") +
          '<button class="secondary" data-withdraw-publication="' +
          p.id +
          '">Снять с публикации</button></div>'
        : "") +
      (isPublicPublication(p) && S.botUsername
        ? `<div class="publication-actions"><button class="textbtn" data-share-publication="${esc(p.id)}">Скопировать ссылку</button>
          ${p.owner !== S.me ? `<button class="textbtn danger" data-report-post="${esc(p.id)}">Пожаловаться</button>` : ""}</div>`
        : "") +
      "</div>",
    "detail",
  );
  loadCatalogPhotos(dialog);
}
function field(label, input) {
  return '<label class="field"><span>' + label + "</span>" + input + "</label>";
}
function profileForm(next) {
  afterProfile = next;
  const m = me();
  const registering = !m.building;
  modal(
    registering ? "Добро пожаловать в Керчь.Шеринг" : "Настройки профиля",
    (registering
      ? '<div class="registration-layout"><div class="registration-illustration" aria-hidden="true"><img src="./images/campus.svg" alt=""></div>'
      : "") +
      '<form id="profile-form">' +
      (registering
        ? '<p class="registration-intro">Укажи корпус и этаж, чтобы соседи знали, где встретиться.</p>'
        : "") +
      field(
        "Имя для соседей",
        '<input name="name" maxlength="48" required value="' +
          esc(m.name) +
          '">',
      ) +
      '<div class="formrow">' +
      field(
        "Корпус",
        '<select name="building" required>' +
          options(
            [
              ["", "Выберите"],
              [2, "Корпус 2"],
              [3, "Корпус 3"],
            ],
            m.building || "",
          ) +
          "</select>",
      ) +
      field(
        "Этаж",
        '<input inputmode="numeric" type="number" name="floor" min="1" max="99" required value="' +
          esc(m.floor) +
          '">',
      ) +
      "</div>" +
      '<button type="submit" class="primary wide">' +
      (registering ? "Продолжить" : "Сохранить") +
      "</button></form>" +
      (registering ? "</div>" : ""),
    registering ? "registration" : "edit-profile",
  );
}
function registrationGuide(step = 0) {
  const last = step === 1;
  modal(
    last ? "Стол заказов" : "Каталог",
    '<p class="guide-step">Шаг ' +
      (step + 1) +
      " из 2</p>" +
      '<div class="guide-illustration ' +
      (last ? "guide-board" : "") +
      '">' +
      icon(last ? "board" : "catalog", 44) +
      '</div><p class="guide-copy">' +
      (last
        ? "Что-то нужно прямо сейчас или к определённому времени? Оставь запрос, например «Нужен фен до вечера», и соседи смогут откликнуться."
        : "Здесь живут объявления соседей. Заглядывай, когда хочешь что-то купить, взять в аренду, обменять или получить даром. Свои вещи тоже можно разместить здесь.") +
      '</p><div class="guide-actions"><button class="secondary" data-do="' +
      (last ? 'guide-back">Назад' : 'guide-done">Пропустить') +
      '</button><button class="primary" data-do="' +
      (last ? 'guide-done">К запросам' : 'guide-next">Далее') +
      "</button></div>",
    "tutorial",
  );
}
function withProfile(fn) {
  if (!me().building) profileForm(fn);
  else fn();
}
function formPost() {
  const request = page === "board";
  const manualReview = !demo && !me().verified;
  const needsWarning = !demo && me().verified && !S.publicationWarningAccepted;
  const kind = request ? "request" : "item";
  const title = request ? "Новый запрос" : "Новое объявление";
  const { remaining, limit } = publicationQuota(S.posts, S.me, kind);
  if (!remaining) {
    modal(
      title,
      (request
        ? "<p>Лимит в 3 запроса достигнут. Закройте или снимите один из них, чтобы добавить новый.</p>"
        : "<p>Лимит в 5 объявлений достигнут. Снимите одно из них, чтобы добавить новое.</p>") +
        '<button class="primary" data-do="my-publications">К моим публикациям</button>',
      "publication-limit",
    );
    return;
  }
  modal(
    title,
    `<p class="publication-quota">Свободно ${remaining} из ${limit} мест.</p>` +
    (manualReview
      ? '<p class="publication-notice">Публикацию проверит модератор. Рекомендуем пройти верификацию в профиле, чтобы объявления и запросы проходили проверку автоматически.</p>'
      : "") +
    '<form id="post-form" data-kind="' +
      kind +
      '">' +
      field(
        request ? "Что нужно?" : "Название вещи",
        '<input name="title" maxlength="90" required placeholder="' +
          (request ? "Нужен фен до вечера" : "Например, настольная лампа") +
          '">',
      ) +
      (request
        ? field(
            "Стоимость, ₽",
            '<input name="price" type="number" inputmode="numeric" min="0" max="9999999" step="1" placeholder="Бесплатно">',
          )
        : field(
            "Описание",
            '<textarea name="description" required maxlength="2500" rows="3" placeholder="Условия и важные детали"></textarea>',
          ) +
          field(
            "Категория",
            '<select name="category">' +
              options(
                categories.map((c) => [c, c]),
                category,
              ) +
              "</select>",
          ) +
          field(
            "Тип сделки",
            '<select name="type" id="formtype">' +
              options(Object.entries(formats), "sale") +
              "</select>",
          ) +
          '<div id="terms"></div>' +
          field(
            "Фотографии · до 3",
            '<input type="file" name="photos" accept="image/*" multiple>',
          ) +
          '<label class="check"><input type="checkbox" name="delivery">Готов принести к двери</label>') +
      (needsWarning
        ? '<div class="publication-notice"><p>Если объявление или запрос нарушит правила, информация о нарушении будет передана администрации общежития для выяснения обстоятельств.</p>' +
          '<label class="check"><input type="checkbox" name="acceptPublicationWarning" required>Я понимаю</label></div>'
        : "") +
      '<button class="primary wide">' +
      (manualReview ? "Отправить на модерацию" : "Опубликовать") +
      '</button></form>',
    "create",
  );
  if (!request) terms();
}
function terms() {
  const t = document.querySelector("#formtype").value,
    area = document.querySelector("#terms");
  area.innerHTML =
    (t === "sale" || t === "rent"
      ? field(
          t === "rent" ? "Стоимость аренды, ₽" : "Цена, ₽",
          '<input name="price" type="number" min="1" max="9999999" step="1" required>',
        )
      : "") +
    (t === "rent"
      ? '<div class="formrow">' +
        field(
          "Период",
          '<select name="unit"><option>сутки</option><option>час</option></select>',
        ) +
        field(
          "Залог, ₽",
          '<input type="number" name="deposit" min="0" max="9999999" value="0">',
        ) +
        "</div>"
      : "") +
    (t === "swap"
      ? field(
          "На что готов обменять",
          '<input name="exchange" required maxlength="140" placeholder="Например, за шоколадку">',
        ) +
        '<label class="check"><input type="checkbox" name="temporary">Временный обмен с возвратом</label>'
      : "");
}
function verificationBanner() {
  const details = S.verification;
  if (!details) return "";
  if (details.canReview)
    return '<section class="sheet verification-banner"><button class="secondary" data-do="admin">Админ-панель</button></section>';
  const status = details.status;
  if (me().verified) return "";
  const description = {
    unverified:
      "Подтверди, что живёшь в общежитии, чтобы объявления и запросы проходили проверку автоматически.",
    pending: "Заявка отправлена. Статус появится здесь после проверки.",
    rejected:
      "Заявка отклонена. Сверь номера и убедись, что их видно на снимке. Затем отправь заявку снова.",
  }[status];
  const canSubmit =
    details.enabled &&
    me().building &&
    (status === "unverified" || status === "rejected");
  return (
    '<section class="sheet verification-banner"><div><h3>Верификация профиля</h3><p>' +
    (details.enabled ? description : "Верификация временно недоступна.") +
    '</p></div><div class="verification-actions">' +
    (canSubmit
      ? '<button class="primary" data-do="verify">' +
        (status === "rejected" ? "Подать повторно" : "Пройти верификацию") +
        "</button>"
      : "") +
    "</div></section>"
  );
}
function verificationForm() {
  modal(
    "Верификация профиля",
    '<form id="verification-form"><p>Сфотографируй студенческий на фоне двери своей комнаты. На билете достаточно показать номер. Портрет, ФИО и остальные данные можно закрыть листком бумаги. Если на двери есть номер комнаты, оставь его видимым.</p>' +
      field(
        "Номер студенческого билета",
        '<input name="studentNumber" type="text" inputmode="numeric" pattern="[0-9]{1,24}" maxlength="24" autocomplete="off" placeholder="Только цифры" required>',
      ) +
      field(
        "Номер комнаты",
        '<input name="room" maxlength="12" placeholder="Например, 205А" required>',
      ) +
      field(
        "Фото студенческого билета",
        '<input name="evidence" type="file" accept="image/*" capture="environment" required>',
      ) +
      '<p class="verification-privacy">Фото увидит только проверяющий. Мы удалим его после решения. После одобрения остаются два зашифрованных номера. Они доступны проверяющему для подтверждения проживания и разбора нарушений.</p>' +
      '<button type="submit" class="primary wide">Отправить на проверку</button></form>',
    "verification",
  );
}
const adminSections = {
  "publication-review": "Модерация публикаций",
  reports: "Жалобы", users: "Участники", posts: "Объявления и запросы", chats: "Чаты",
};
const adminBack = '<button class="textbtn" data-do="admin">К разделам</button>';

function openAdmin() {
  if (!S.verification?.canReview) return;
  pendingVerifications = [];
  modal(
    "Админ-панель",
    '<div class="admin-list"><button class="rowlink" data-do="verification-queue">Проверить заявки</button>' +
      Object.entries(adminSections).map(([section, title]) =>
        `<button class="rowlink" data-admin-section="${section}">${title}</button>`,
      ).join("") + "</div>",
    "admin",
  );
}

function adminRow(section, item) {
  if (section === "reports") {
    return `<details class="admin-row"><summary><b>${esc(item.title)}</b><small>${esc(item.reason)}</small></summary>
      <div class="admin-post"><small>Автор публикации — ${esc(item.author)}. Жалоба от ${esc(item.reporter)}.</small>
      ${item.description ? `<p class="wrap">${esc(item.description)}</p>` : ""}
      <div class="publication-actions"><button class="secondary" data-admin-report="${esc(item.id)}" data-report-decision="dismiss">Отклонить жалобу</button>
      ${item.canRemove ? `<button class="secondary danger" data-admin-report="${esc(item.id)}" data-report-decision="remove">Снять публикацию</button>` : ""}</div></div></details>`;
  }
  if (section === "users") {
    const statuses = { unverified: "Без верификации", pending: "На проверке", approved: "Верифицирован", rejected: "Заявка отклонена" };
    const location = item.building ? `Корпус ${item.building} · этаж ${item.floor}` : "Без регистрации";
    const actions = [
      item.hasVerificationNumbers ? `<button class="secondary" data-verification-record="${esc(item.id)}">Номера верификации</button>` : "",
      item.canBlock ? `<button class="secondary danger" data-admin-block="${esc(item.id)}">Заблокировать</button>` : "",
    ].join("");
    return `<div class="admin-row"><div><b>${esc(item.name)}</b><small>${location} · ${item.blocked ? "Заблокирован" : statuses[item.verification]}</small></div>${actions ? `<div class="publication-actions">${actions}</div>` : ""}</div>`;
  }
  if (section === "posts" || section === "publication-review") {
    const kind = item.kind === "request" ? "Запрос" : "Объявление";
    const displayStatus = item.authorBlocked && !item.moderatedAt ? "Автор заблокирован" : status(item);
    const pictures = !item.moderatedAt && !item.authorBlocked && item.photos?.length
      ? '<div class="gallery">' + item.photos.map((_, index) => `<div>${productImage(item, index)}</div>`).join("") + "</div>"
      : "";
    const actions = section === "publication-review"
      ? `<div class="publication-actions">
          <button class="primary" data-publication-review="approve" data-review-post="${esc(item.id)}">Одобрить</button>
          <button class="secondary danger" data-publication-review="reject" data-review-post="${esc(item.id)}">Отклонить</button>
        </div>`
      : item.moderatedAt ? "" : `<button class="secondary danger" data-admin-remove="${esc(item.id)}">Удалить публикацию</button>`;
    return `<details class="admin-row"><summary><b>${esc(item.title)}</b><small>${kind} · ${esc(item.author)} · ${displayStatus}</small></summary><div class="admin-post"><small>${esc(new Date(item.created).toLocaleString("ru-RU"))} · ${esc(item.category)} · ${esc(price(item))}</small>${item.description ? `<p class="wrap">${esc(item.description)}</p>` : ""}${pictures}${actions}</div></details>`;
  }
  return `<button class="rowlink" data-admin-chat="${esc(item.id)}"><b>${esc(item.title)}</b><small>${esc(item.owner)} и ${esc(item.guest)} · сообщений ${item.count}</small></button>`;
}

async function showAdminList(section, index = 1, thread = "") {
  if (!S.verification?.canReview || !Object.hasOwn(adminSections, section)) return;
  const view = dialog.firstElementChild;
  const data = await adminList(section, index, thread);
  if (!isCurrentAdminView(view)) return false;
  const pager = [index > 1 && [index - 1, "Назад"], data.hasNext && [index + 1, "Далее"]]
    .filter(Boolean)
    .map(([number, label]) => `<button class="secondary" data-admin-section="${section}" data-admin-index="${number}" data-admin-thread="${esc(thread)}">${label}</button>`)
    .join("");
  const rows = thread
    ? data.items.map((message) => `<div class="admin-row admin-message"><b>${esc(message.name)}</b><small>${esc(new Date(message.at).toLocaleString("ru-RU"))}</small><p>${esc(message.text)}</p></div>`).join("")
    : data.items.map((item) => adminRow(section, item)).join("");
  modal(
    thread ? data.title : adminSections[section],
    (thread
      ? '<button class="textbtn" data-admin-section="chats">К списку чатов</button>' +
        `<p class="admin-participants">${esc(data.owner)} и ${esc(data.guest)}</p>`
      : adminBack) +
      '<div class="admin-list">' + (rows || "<p>Записей пока нет.</p>") + "</div>" +
      (pager ? `<div class="admin-pager">${pager}</div>` : ""),
    "admin-list",
  );
  dialog.dataset.adminIndex = index;
  return true;
}

async function openVerificationQueue() {
  const view = dialog.firstElementChild;
  const queue = await verificationQueue();
  if (!isCurrentAdminView(view)) return false;
  pendingVerifications = queue;
  modal(
    "Заявки на верификацию",
    adminBack + '<div class="admin-list">' + (pendingVerifications.length
      ? pendingVerifications
          .map(
            (item) =>
              '<button class="rowlink" data-verification-ticket="' +
              esc(item.ticket) +
              '">' +
              esc(item.name) +
              (item.user === S.me ? " · ваша заявка" : "") +
              "<small>" +
              new Date(item.submitted).toLocaleDateString("ru-RU") +
              "</small></button>",
          )
          .join("")
      : "<p>Новых заявок нет.</p>") + "</div>",
    "verification-queue",
  );
  return true;
}
async function reviewVerification(ticket) {
  const item = pendingVerifications.find((entry) => entry.ticket === ticket);
  if (!item) return;
  const view = dialog.firstElementChild;
  const blob = await verificationImage(ticket);
  if (!isCurrentAdminView(view)) return;
  const resident = u(item.user);
  modal(
    "Проверка заявки",
    '<button class="textbtn" data-do="verification-queue">К списку заявок</button><form id="verification-review" data-ticket="' +
      esc(ticket) +
      '">' +
      '<div class="verification-review-heading"><h3>' +
      esc(item.name) +
      "</h3>" +
      (resident
        ? "<p>Корпус " +
          resident.building +
          " · этаж " +
          resident.floor +
          "</p>"
        : "") +
      `<p>Комната ${esc(item.room || "не указана в старой заявке")}</p>` +
      `<p>Номер студенческого билета ${esc(item.studentNumber || "не указан в старой заявке")}</p>` +
      '</div><img class="verification-photo" alt="Студенческий билет на фоне двери">' +
      '<div class="verification-actions">' +
      '<button type="submit" class="primary" value="approved">Одобрить</button>' +
      '<button type="submit" class="secondary" value="rejected">Отклонить</button>' +
    (!item.reviewer
        ? '<button type="submit" class="secondary danger" value="blocked">Заблокировать за обман</button>'
        : "") +
      "</div></form>",
    "verification-review",
  );
  verificationObjectUrl = URL.createObjectURL(blob);
  dialog.querySelector(".verification-photo").src = verificationObjectUrl;
}

async function showVerificationNumbers(id) {
  const view = dialog.firstElementChild;
  const index = Number(dialog.dataset.adminIndex || 1);
  const { studentNumber, room } = await verificationNumbers(id);
  if (!isCurrentAdminView(view)) return;
  modal(
    "Номера верификации",
    `<button class="textbtn" data-admin-section="users" data-admin-index="${index}">К списку участников</button>
      <div class="verification-review-heading"><h3>${esc(u(id)?.name || "Участник")}</h3>
      <p>Номер студенческого билета ${esc(studentNumber)}</p><p>Комната ${esc(room)}</p></div>`,
    "admin-verification-numbers",
  );
}

function isCurrentAdminView(view) {
  return dialog.open && dialog.firstElementChild === view;
}

async function runAdmin(message, task) {
  const view = dialog.firstElementChild;
  if (!view || !dialog.open || adminRequests.has(view) || adminConfirmation?.open) return;
  adminRequests.add(view);
  const feedback = dialog.querySelector(".admin-feedback");
  const buttons = [...dialog.querySelectorAll('button:not(:disabled):not([data-do="close"]):not([data-do="admin"])')];
  for (const button of buttons) button.disabled = true;
  feedback.classList.remove("is-error");
  feedback.textContent = message;
  try {
    await task();
    if (feedback.textContent === message) feedback.textContent = "";
  } catch (error) {
    if (isCurrentAdminView(view)) {
      feedback.classList.add("is-error");
      feedback.textContent = error.message;
    }
  } finally {
    adminRequests.delete(view);
    for (const button of buttons) button.disabled = false;
  }
}

function confirmAdmin(message, label) {
  if (adminConfirmation?.open) return Promise.resolve(false);
  const prompt = document.createElement("dialog");
  prompt.className = "admin-confirmation";
  prompt.setAttribute("aria-label", message);
  prompt.innerHTML = '<p></p><div class="publication-actions"><button class="secondary" autofocus>Отмена</button>' +
    '<button class="primary"></button></div>';
  prompt.querySelector("p").textContent = message;
  const [cancel, confirm] = prompt.querySelectorAll("button");
  confirm.textContent = label;
  cancel.addEventListener("click", () => prompt.close());
  confirm.addEventListener("click", () => prompt.close("confirm"));
  document.body.append(prompt);
  adminConfirmation = prompt;
  return new Promise((resolve) => {
    prompt.addEventListener("close", () => {
      adminConfirmation = undefined;
      prompt.remove();
      resolve(prompt.returnValue === "confirm");
    }, { once: true });
    prompt.showModal();
  });
}

async function saveAdmin(action, reload, question = "", label = "Подтвердить") {
  const view = dialog.firstElementChild;
  if (!view || !dialog.open || adminRequests.has(view)) return;
  if (question && !await confirmAdmin(question, label)) return;
  if (!isCurrentAdminView(view)) return;
  await runAdmin("Сохраняем решение…", async () => {
    await action();
    adminStateDirty = true;
    if (!isCurrentAdminView(view)) return;
    dialog.querySelector(".admin-feedback").textContent = "Решение сохранено. Обновляем список…";
    try {
      if (await reload()) dialog.querySelector(".admin-feedback").textContent = "Решение сохранено.";
    } catch (error) {
      throw Error("Решение сохранено. Не удалось обновить список. Откройте раздел ещё раз.", { cause: error });
    }
  });
}
function myPublications() {
  const posts = S.posts.filter((p) => p.owner === S.me && !p.hidden);
  const pages = Math.max(1, Math.ceil(posts.length / publicationPageSize));
  publicationsPage = Math.min(Math.max(1, publicationsPage), pages);
  const start = (publicationsPage - 1) * publicationPageSize;
  const pager = pages > 1
    ? `<nav class="publication-pager" aria-label="Страницы публикаций">
        <button class="secondary" data-publications-page="-1" ${publicationsPage === 1 ? "disabled" : ""}>Назад</button>
        <small role="status">Страница ${publicationsPage} из ${pages}</small>
        <button class="secondary" data-publications-page="1" ${publicationsPage === pages ? "disabled" : ""}>Далее</button>
      </nav>`
    : "";
  const rows = posts.slice(start, start + publicationPageSize).map((p) =>
    `<button class="rowlink" data-post="${esc(p.id)}">${esc(p.title)}
      <small>${p.kind === "request" ? "Запрос" : "Объявление"} · ${status(p)}</small>
    </button>`,
  ).join("");
  return `<section class="sheet" id="my-publications"><h3 tabindex="-1">Мои публикации</h3>
    ${pager}${rows || "<p>Здесь появятся ваши вещи и запросы.</p>"}
  </section>`;
}

function profileContent(m, own) {
  const reviews = S.reviews.filter((r) => r.to === m.id);
  return (
    '<div class="profile-top">' +
    avatar(m, true) +
    "<div><h1>" +
    esc(m.name) +
    verifiedMark(m) +
    '</h1><small class="metadata">' +
    (m.building
      ? "Корпус " + m.building + " · " + m.floor + " этаж"
      : "Корпус и этаж пока не выбраны") +
    "</small></div>" +
    (own
      ? '<button class="secondary" data-do="edit">' +
        icon("edit", 16) +
        " Изменить</button>"
      : "") +
    "</div>" +
    (own ? verificationBanner() : "") +
    '<div class="profile-grid"><section class="sheet"><h3>Репутация</h3><p>' +
    (m.rating ? m.rating.toFixed(1) + " ★" : "Пока нет оценок") +
    " · Завершено сделок: " +
    m.count +
    '</p><div class="line"><b>Уровень доверия</b><b>' +
    m.karma +
    ' / 100</b></div><progress max="100" value="' +
    m.karma +
    '"></progress></section>' +
    (own ? myPublications() : "") +
    '<section class="sheet"><h3>Достижения</h3>' +
    badgeNames
      .map((b, i) => {
        const earned = m.badges.includes(b);
        return (
          '<div class="achievement ' +
          (earned ? "earned" : "") +
          '"><span class="achievement-icon" role="img" aria-label="' +
          (earned ? "Получено" : "Ещё не получено") +
          '">' +
          icon(earned ? "check" : "close", 16) +
          "</span>" +
          "<div><b>" +
          b +
          "</b><small>" +
          badgeRules[i] +
          "</small></div></div>"
        );
      })
      .join("") +
    '</section><section class="sheet"><h3>Отзывы · ' +
    reviews.length +
    "</h3>" +
    (reviews.length
      ? reviews
          .map(
            (r) =>
              "<p><b>" +
              esc(u(r.from).name) +
              " · " +
              r.stars +
              " ★</b><br>" +
              esc(r.text) +
              "</p>",
          )
          .join("")
      : "<p>Отзывы появятся после первых сделок.</p>") +
    "</section></div>" +
    (own && demo
      ? '<section class="sheet demo"><h3>Демонстрационный режим</h3>' +
        field(
          "Посмотреть приложение от лица соседа",
          '<select id="demo-user">' +
            options(
              S.users.map((v) => [
                v.id,
                v.name + (v.building ? " · корпус " + v.building : ""),
              ]),
              S.me,
            ) +
            "</select>",
        ) +
        "</section>"
      : "") +
    (own && !demo
      ? '<section class="sheet notification-setting"><label class="line"><b>Уведомления бота</b>' +
        '<input type="checkbox" role="switch" id="bot-notifications"' +
        (S.notificationsEnabled ? " checked" : "") +
        "></label><small>Чтобы получать сообщения, нажмите «Старт» в чате с ботом.</small></section>"
      : "") +
    (own && !demo ? '<p class="chat-privacy">Администратор может читать переписку для модерации.</p>' : "") +
    (own && S.supportUrl
      ? '<div class="support-footer"><a class="secondary support-link" target="_blank" rel="noopener noreferrer" href="' +
        esc(S.supportUrl) +
        '">' +
        icon("chat", 18) +
        " Поддержка</a></div>"
      : "")
  );
}
function chatPanel(c, activated) {
  const p = post(c.post),
    other = u(c.owner === S.me ? c.guest : c.owner),
    reviewed = S.reviews.some((r) => r.chat === c.id && r.from === S.me);
  let actions = "";
  const confirmLabel = p.kind === "request"
    ? c.owner === S.me ? "Подтвердить получение помощи" : "Подтвердить, что помощь оказана"
    : "Завершить сделку";
  const confirmButton = `<button class="secondary" data-confirm="${c.id}">${confirmLabel}</button>`;
  if (c.status === "talk" && canCompleteRequest(p) && !c.otherBlocked)
    actions = confirmButton;
  if (c.status === "talk" && p.kind === "request" && p.status === "closed")
    actions = '<span role="status">Запрос закрыт</span>';
  if (c.status === "talk" && p.kind === "request" && p.status === "busy" && !p.withdrawn)
    actions = '<span role="status">Помощь подтверждают в другом чате</span>';
  if (c.status === "talk" && p.kind === "item" && c.owner === S.me && p.status === "free" && !p.withdrawn && !c.otherBlocked)
    actions =
      '<button class="secondary" data-start="' +
      c.id +
      '">Начать сделку</button>';
  if (c.status === "active") {
    actions = `<span role="status" class="deal-started${activated ? " deal-flash" : ""}">${icon("check", 16)} Сделка начата</span>` +
      (c.confirmed.includes(S.me)
        ? '<span role="status" class="deal-waiting">Ждём подтверждения соседа</span>'
        : confirmButton);
  }
  if (c.status === "cancelled") actions = '<span role="status">Сделка отменена</span>';
  if (c.status === "closed" && !reviewed)
    actions =
      '<button class="secondary" data-review="' +
      c.id +
      '">Оставить отзыв</button>';
  return (
    '<div class="chat-panel sheet"><div class="line"><b>' +
    esc(other.name) +
    '</b>' +
    (p.hidden ? `<small>${esc(p.title)}</small>` : `<button class="textbtn" data-post="${p.id}">${esc(p.title)}</button>`) +
    '</div>' +
    (actions ? '<div class="dealstate">' + actions + '</div>' : "") +
    (c.due && c.status === "active"
      ? "<small>Возврат до " +
        esc(new Date(c.due).toLocaleString("ru-RU")) +
        " · Залог " +
        money(c.deposit) +
        "</small>"
      : "") +
    '<div class="messages" id="messages">' +
    (c.messages.length
      ? c.messages
          .map(
            (m) =>
              '<div class="bubble ' +
              (m.from === S.me ? "mine" : "") +
              '">' +
              esc(m.text) +
              "<small>" +
              new Date(m.at).toLocaleTimeString("ru-RU", {
                hour: "2-digit",
                minute: "2-digit",
              }) +
              "</small></div>",
          )
          .join("")
      : '<p class="quiet">Обсудите время и место встречи.</p>') +
    '</div>' +
    (c.otherBlocked ? "" : '<form id="message-form"><input aria-label="Сообщение" name="text" required maxlength="2000" placeholder="Сообщение соседу"><button class="primary" aria-label="Отправить">' + icon("send", 18) + '</button></form>') +
    (c.status === "active" ? "" : `<div class="chat-footer"><button class="textbtn delete-chat" data-delete-chat="${c.id}">Удалить чат у себя</button></div>`) +
    "</div>"
  );
}
function renderChats(activated = "") {
  const target = document.querySelector("#maincontent");
  const c = chat(openChat) || S.chats.find((entry) => entry.unread > 0) || S.chats[0];
  openChat = c?.id || "";
  target.innerHTML =
    '<h1 class="messages-heading">Сообщения</h1>' +
    (c
      ? '<div class="chat-layout"><div class="chat-list">' +
        S.chats
          .map(
            (v) =>
              '<button class="sheet chat-item ' +
              (v.id === c.id ? "selected" : "") +
              '" data-chat="' +
              v.id +
              '"><span class="chat-item-heading"><b>' +
              esc(u(v.owner === S.me ? v.guest : v.owner).name) +
              "</b>" + unreadBadge + "</span><small>" +
              esc(post(v.post).title) +
              "</small></button>",
          )
          .join("") +
        "</div>" +
        chatPanel(c, c.id === activated) +
        "</div>"
      : empty(
          "Пока нет диалогов",
          "Откройте объявление и нажмите «Написать».",
        ));
  const list = document.querySelector("#messages");
  if (list) list.scrollTop = list.scrollHeight;
  updateUnreadBadges();
  void markOpenChatRead();
}
async function markOpenChatRead() {
  if (!S || page !== "chats" || document.hidden || dialog.open || !document.querySelector("#messages")) return;
  const selected = chat(openChat);
  if (!selected?.unread) return;
  const actor = S.me;
  const through = selected.messageCursor;
  const pending = `${actor}:${selected.id}:${through}`;
  if (pendingReadMarkers.has(pending)) return;
  pendingReadMarkers.add(pending);
  try {
    await act("read-chat", { chat: selected.id, through });
    const current = chat(selected.id);
    if (S.me === actor && current?.messageCursor === through) {
      current.unread = 0;
      updateUnreadBadges();
    }
  } catch {
    // Keep the badge until the server confirms the read marker.
  } finally {
    pendingReadMarkers.delete(pending);
  }
}
async function commit(action, data) {
  const v = await act(action, data);
  S = v.state;
  updateUnreadBadges();
  return v.value;
}
async function contact(id) {
  openChat = await commit("chat", { post: id });
  navigate("chats");
}
function dealForm(id, op) {
  const c = chat(id),
    p = post(c.post);
  if (op !== "review" && (p.type !== "rent" || (op === "confirm" && c.owner !== S.me))) {
    guarded(() => applyDeal(op, { chat: id }));
    return;
  }
  let f = "";
  if (op === "start" && p.type === "rent")
    f =
      field(
        "Когда вернуть вещь?",
        '<input type="datetime-local" name="due" required>',
      ) +
      (u(c.guest).karma >= 80 && p.deposit
        ? '<label class="check"><input type="checkbox" name="waive">Освободить соседа от залога</label>'
        : "");
  if (op === "confirm" && p.type === "rent" && S.me === c.owner)
    f =
      '<label class="check"><input type="checkbox" name="clean">Вещь возвращена без замечаний</label>';
  if (op === "review")
    f =
      field(
        "Оценка",
        '<select name="stars">' +
          options(
            [5, 4, 3, 2, 1].map((n) => [n, n + " ★"]),
            5,
          ) +
          "</select>",
      ) +
      field(
        "Отзыв о соседе",
        '<textarea name="text" required maxlength="1000"></textarea>',
      );
  modal(
    {
      start: "Начать сделку",
      confirm: "Завершить сделку",
      review: "Оставить отзыв",
    }[op],
    '<form id="deal-form" data-chat="' +
      id +
      '" data-op="' +
      op +
      '">' +
      f +
      '<button class="primary wide">' +
      ({ start: "Начать сделку", confirm: "Завершить сделку", review: "Опубликовать отзыв" })[op] +
      "</button></form>",
    "deal",
  );
}
async function applyDeal(action, data) {
  const before = chat(data.chat)?.status;
  await commit(action, data);
  if (dialogKey === "deal") close();
  if (page === "chats") renderChats(before === "talk" && chat(data.chat)?.status === "active" ? data.chat : "");
}
async function guarded(fn) {
  if (busy) return;
  busy = true;
  try {
    await fn();
  } catch (e) {
    const err = document.querySelector("#form-error");
    if (dialog.open && err) err.textContent = e.message;
    else toast(e.message);
  } finally {
    busy = false;
  }
}
document.addEventListener("click", (e) => {
  const b = e.target.closest("button,a.brand,a.support-link");
  if (!b) return;
  const d = b.dataset;
  if (b.matches("a.support-link")) {
    if (tg?.initData && tg.isVersionAtLeast("6.1")) {
      e.preventDefault();
      tg.openTelegramLink(b.href);
    }
    return;
  }
  if (b.matches("a.brand")) {
    e.preventDefault();
    navigate(homePage);
    return;
  }
  if (d.page) {
    navigate(d.page);
    return;
  }
  if (d.do === "close") {
    close();
    return;
  }
  if (d.do === "guide-next" || d.do === "guide-back") {
    registrationGuide(d.do === "guide-next" ? 1 : 0);
    return;
  }
  if (d.do === "guide-done") {
    guarded(async () => {
      await commit("finish-tutorial", {});
      const next = afterProfile;
      close(true);
      if (next) {
        render();
        next();
      } else {
        navigate(homePage);
        showLinkedPublication();
      }
    });
    return;
  }
  if (d.do === "create") {
    withProfile(formPost);
    return;
  }
  if (d.do === "my-publications") {
    navigate("profile");
    const heading = document.querySelector("#my-publications h3");
    heading?.focus({ preventScroll: true });
    heading?.scrollIntoView({ block: "start" });
    return;
  }
  if (d.do === "edit") {
    profileForm();
    return;
  }
  if (d.do === "verify") {
    verificationForm();
    return;
  }
  if (d.do === "admin") {
    openAdmin();
    return;
  }
  if (d.adminSection || d.adminChat) {
    void runAdmin("Загружаем раздел…", () =>
      showAdminList(d.adminSection || "chats", Number(d.adminIndex || 1), d.adminChat || d.adminThread),
    );
    return;
  }
  if (d.publicationReview) {
    const approve = d.publicationReview === "approve";
    const index = Number(dialog.dataset.adminIndex || 1);
    void saveAdmin(
      () => decidePublicationReview(d.reviewPost, d.publicationReview),
      () => showAdminList("publication-review", index),
      approve ? "Одобрить публикацию?" : "Отклонить публикацию?",
      approve ? "Опубликовать" : "Отклонить",
    );
    return;
  }
  if (d.adminReport) {
    const index = Number(dialog.dataset.adminIndex || 1);
    void saveAdmin(
      () => decidePublicationReport(d.adminReport, d.reportDecision),
      () => showAdminList("reports", index),
      d.reportDecision === "remove" ? "Снять публикацию по жалобе?" : "",
      "Снять публикацию",
    );
    return;
  }
  if (d.adminBlock || d.adminRemove) {
    const block = Boolean(d.adminBlock);
    const index = Number(dialog.dataset.adminIndex || 1);
    void saveAdmin(
      () => adminAction(block ? "block" : "remove-post", d.adminBlock || d.adminRemove),
      () => showAdminList(block ? "users" : "posts", index),
      block ? "Заблокировать участника и скрыть его публикации?" : "Удалить публикацию из приложения?",
      block ? "Заблокировать" : "Удалить",
    );
    return;
  }
  if (d.do === "verification-queue") {
    void runAdmin("Загружаем заявки…", openVerificationQueue);
    return;
  }
  if (d.verificationTicket) {
    void runAdmin("Загружаем фото заявки…", () => reviewVerification(d.verificationTicket));
    return;
  }
  if (d.verificationRecord) {
    void runAdmin("Загружаем номера…", () => showVerificationNumbers(d.verificationRecord));
    return;
  }
  if (d.publicationsPage) {
    const section = b.closest("#my-publications");
    publicationsPage += Number(d.publicationsPage);
    section.outerHTML = myPublications();
    const updated = document.querySelector("#my-publications");
    (updated.querySelector(`[data-publications-page="${d.publicationsPage}"]:enabled`) ||
      updated.querySelector("h3")).focus({ preventScroll: true });
    return;
  }
  if (d.closeRequest) {
    guarded(async () => {
      if (!window.confirm("Закрыть запрос и убрать его со Стола заказов?")) return;
      await commit("close-request", { post: d.closeRequest });
      close();
      render();
      toast("Запрос закрыт");
    });
    return;
  }
  if (d.renewPublication || d.withdrawPublication) {
    guarded(async () => {
      const renew = Boolean(d.renewPublication);
      await commit(renew ? "renew-publication" : "withdraw-publication", {
        post: d.renewPublication || d.withdrawPublication,
      });
      close();
      render();
      toast(renew ? "Публикация снова в ленте" : "Публикация снята");
    });
    return;
  }
  if (d.post) {
    detail(d.post);
    return;
  }
  if (d.sharePublication) {
    const url = "https://t.me/" + S.botUsername + "?start=post_" + d.sharePublication;
    guarded(async () => {
      try {
        await navigator.clipboard.writeText(url);
        toast("Ссылка скопирована");
      } catch {
        modal("Ссылка на публикацию", field("Скопируйте ссылку",
          `<input type="text" readonly value="${esc(url)}">`), "share-publication");
        dialog.querySelector("input").select();
      }
    });
    return;
  }
  if (d.reportPost) {
    modal("Пожаловаться на публикацию", `<form id="report-form" data-post="${esc(d.reportPost)}">
      ${field("Причина", '<select name="reason" required><option value="">Выберите причину</option>' +
        options(Object.entries(reportReasons), "") + "</select>")}
      <button class="primary wide">Отправить жалобу</button></form>`, "report-publication");
    return;
  }
  if (d.user) {
    modal("Профиль соседа", profileContent(u(d.user), false), "user");
    return;
  }
  if (d.chat) {
    openChat = d.chat;
    renderChats();
    return;
  }
  if (d.deleteChat) {
    modal(
      "Удалить чат у себя?",
      "<p>Диалог исчезнет из вашего списка. Если сосед напишет снова, откроется чат с новым сообщением.</p>" +
        '<div class="chat-delete-actions"><button class="secondary" data-do="close">Отмена</button>' +
        '<button class="primary" data-confirm-delete-chat="' +
        esc(d.deleteChat) +
        '">Удалить</button></div>',
      "delete-chat",
    );
    return;
  }
  if (d.confirmDeleteChat) {
    guarded(async () => {
      await commit("delete-chat", { chat: d.confirmDeleteChat });
      if (openChat === d.confirmDeleteChat) openChat = "";
      close();
      renderChats();
      toast("Чат удалён из вашего списка");
    });
    return;
  }
  if (d.contact) {
    withProfile(() => guarded(() => contact(d.contact)));
    return;
  }
  if (d.fav) {
    guarded(async () => {
      await commit("favorite", { post: d.fav });
      feed();
    });
    return;
  }
  for (const op of ["start", "confirm", "review"])
    if (d[op]) dealForm(d[op], op);
});
document.addEventListener("input", (e) => {
  if (e.target.id === "search") {
    query = e.target.value;
    feed();
  }
});
document.addEventListener("change", (e) => {
  const t = e.target;
  if (t.id === "bot-notifications") {
    const enabled = t.checked;
    t.checked = S.notificationsEnabled;
    guarded(async () => {
      t.disabled = true;
      try {
        await commit("notifications", { enabled });
        render();
        toast(enabled ? "Уведомления включены" : "Уведомления выключены");
      } finally {
        t.disabled = false;
      }
    });
    return;
  }
  if (["building", "catalog-category", "catalog-type"].includes(t.id)) {
    if (t.id === "building") building = t.value;
    if (t.id === "catalog-category") category = t.value;
    if (t.id === "catalog-type") type = t.value;
    const filterCount = document.querySelector("#filter-count");
    if (filterCount) filterCount.textContent = [building, category, type].filter(Boolean).length || "";
    feed();
  }
  if (t.id === "sort") {
    sort = t.value;
    feed();
  }
  if (t.id === "formtype") terms();
  if (t.id === "demo-user")
    guarded(async () => {
      S = await login(t.value);
      publicationsPage = 1;
      openChat = "";
      render();
      showWelcome();
    });
});
document.addEventListener("submit", (e) => {
  e.preventDefault();
  const f = e.target;
  if (f.id === "verification-review") {
    const decision = e.submitter?.value;
    if (decision) void saveAdmin(
      () => decideVerification(f.dataset.ticket, decision),
      openVerificationQueue,
      decision === "blocked" ? "Подтвердить блокировку профиля за обман?" : "",
      "Заблокировать",
    );
    return;
  }
  const b = Object.fromEntries(new FormData(f));
  guarded(async () => {
    const btn =
      e.submitter || f.querySelector("button[type=submit],button:last-child");
    if (btn) btn.disabled = true;
    try {
      if (f.id === "report-form") {
        await submitPublicationReport(f.dataset.post, b.reason);
        close();
        toast("Жалоба отправлена");
      }
      if (f.id === "verification-form") {
        const file = f.elements.evidence.files[0];
        if (!file) throw Error("Добавьте фото студенческого билета");
        btn.textContent = "Отправляем фото…";
        try {
          S = await submitVerification(b.studentNumber, b.room, file);
        } finally {
          btn.textContent = "Отправить на проверку";
        }
        close();
        render();
        toast("Заявка отправлена");
      }
      if (f.id === "profile-form") {
        await commit("profile", {
          ...b,
          building: +b.building,
          floor: +b.floor,
        });
        if (S.tutorialPending) {
          render();
          registrationGuide();
          return;
        }
        close(true);
        render();
        toast("Профиль сохранён");
      }
      if (f.id === "post-form") {
        const draft = { ...b, kind: f.dataset.kind };
        // Live requests must reach the server even when the word filter rejects them.
        if (demo || draft.kind === "item") {
          checkPublication(draft);
          checkPublicationAvailability(S.posts, S.me, draft);
        }
        const files = [...(f.elements.photos?.files || [])];
        if (files.length > 3)
          throw Error("Можно прикрепить до трёх фотографий");
        const id = await commit("post", {
          ...draft,
          acceptPublicationWarning: b.acceptPublicationWarning === "on",
          photos: await Promise.all(files.map(photo)),
          delivery: b.delivery === "on",
          temporary: b.temporary === "on",
          price: Number(b.price || 0),
          deposit: Number(b.deposit || 0),
        });
        close();
        category = "";
        type = "";
        query = "";
        building = "";
        sort = "new";
        render();
        detail(id);
        const queuedMessage = draft.kind === "request"
          ? "Запрос отправлен на модерацию"
          : "Объявление отправлено на модерацию";
        toast(post(id)?.status === "pending-review"
          ? queuedMessage
          : "Публикация размещена");
      }
      if (f.id === "message-form") {
        await commit("message", { chat: openChat, text: b.text });
        renderChats();
        document.querySelector("#message-form input")?.focus();
      }
      if (f.id === "deal-form") {
        await applyDeal(f.dataset.op, {
          chat: f.dataset.chat,
          due: b.due ? new Date(b.due).getTime() : null,
          clean: b.clean === "on",
          waive: b.waive === "on",
          stars: +b.stars,
          text: b.text,
        });
      }
    } finally {
      if (btn) btn.disabled = false;
    }
  });
});
document.addEventListener(
  "error",
  (e) => {
    if (e.target.matches?.(".avatar img")) e.target.remove();
  },
  true,
);
dialog.addEventListener("cancel", (e) => {
  if (lockedDialog()) e.preventDefault();
});
dialog.addEventListener("close", () => {
  if (dialog.open) return;
  if (dialog.dataset.screen === "admin-verification-numbers") dialog.replaceChildren();
  releaseVerificationImage();
  pendingVerifications = [];
  dialogKey = "";
  afterProfile = null;
  syncBack();
  if (adminStateDirty) {
    adminStateDirty = false;
    void refresh();
  }
  void markOpenChatRead();
});
dialog.addEventListener("click", (e) => {
  if (e.target === dialog) {
    const r = dialog.getBoundingClientRect();
    if (
      e.clientX < r.left ||
      e.clientX > r.right ||
      e.clientY < r.top ||
      e.clientY > r.bottom
    )
      close();
  }
});
window.addEventListener("popstate", () =>
  navigate(location.hash.slice(1), false),
);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) void refresh();
});
async function refresh() {
  if (document.hidden || busy || dialog.open || !S) return;
  try {
    const prev = S,
      latest = await state();
    if (
      busy ||
      dialog.open ||
      S !== prev
    )
      return;
    if (JSON.stringify(prev) === JSON.stringify(latest)) {
      void markOpenChatRead();
      return;
    }
    S = latest;
    if (page === "chats") {
      const selected = openChat;
      const draft = document.querySelector("#message-form input")?.value || "",
        focus = document.activeElement?.name === "text";
      const activated = prev.chats.some((c) => c.id === selected && c.status === "talk") &&
        latest.chats.some((c) => c.id === selected && c.status === "active");
      renderChats(activated ? selected : "");
      const inp = document.querySelector("#message-form input");
      if (inp && openChat === selected) {
        inp.value = draft;
        if (focus) inp.focus();
      }
    } else if (document.querySelector("#feed")) {
      feed();
      updateUnreadBadges();
    }
    else render();
  } catch (e) {
    toast(e.message);
  }
}
function showWelcome() {
  if (!me().building) profileForm();
  else if (S.tutorialPending) registrationGuide();
}
try {
  S = await login();
  const requested = location.hash.slice(1);
  page = Object.hasOwn(pages, requested) ? requested : homePage;
  if (page === "chats") {
    const linkedChat = new URLSearchParams(location.search).get("chat");
    openChat = chat(linkedChat)?.id ?? "";
  }
  render();
  showWelcome();
  showLinkedPublication();
  setInterval(refresh, 5000);
} catch (e) {
  app.innerHTML =
    '<div class="empty"><h2>Не удалось открыть приложение</h2><p>' +
    esc(e.message) +
    '</p><button class="primary" onclick="location.reload()">Повторить</button></div>';
}
