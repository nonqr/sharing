import { categories, formats, badgeNames, badgeRules } from "./model.js";
import { icon } from "./icons.js";
import { login, state, act, photo, demo } from "./client.js";
const app = document.querySelector("#app"),
  dialog = document.querySelector("#dialog"),
  toastEl = document.querySelector("#toast");
const tg = window.Telegram?.WebApp;
let S,
  page = "catalog",
  category = "",
  type = "",
  building = "",
  query = "",
  sort = "new",
  openChat = "",
  dialogKey = "",
  busy = false,
  timer,
  afterProfile;
const pages = {
  catalog: ["Каталог", "catalog"],
  board: ["Стол заказов", "board"],
  favorites: ["Избранное", "heart"],
  chats: ["Сообщения", "chat"],
  profile: ["Мой профиль", "user"],
};
const catIcons = [
  "laptop",
  "kitchen",
  "book",
  "tools",
  "shirt",
  "ball",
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
const post = (id) => S.posts.find((x) => x.id === id);
const chat = (id) => S.chats.find((x) => x.id === id);
const money = (n) => Number(n).toLocaleString("ru-RU") + " ₽";
const price = (p) =>
  p.type === "free"
    ? "Бесплатно"
    : p.type === "swap"
      ? p.exchange
      : p.type === "help"
        ? "Запрос"
        : money(p.price) + (p.type === "rent" ? " / " + p.unit : "");
const status = (p) =>
  ({ free: "Свободно", busy: "Занято", closed: "Закрыто" })[p.status];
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
  return (
    '<button class="navlink ' +
    (page === k ? "active" : "") +
    '" data-page="' +
    k +
    '" ' +
    (page === k ? 'aria-current="page"' : "") +
    ">" +
    icon(pages[k][1]) +
    "<span>" +
    pages[k][0] +
    "</span></button>"
  );
}
function brand() {
  return '<a class="brand" href="#catalog"><img src="./images/logo.svg" alt=""><span>Керчь<span class="brand-dot">.</span>Шеринг</span></a>';
}
function render() {
  const showGeo = ["catalog", "board", "favorites"].includes(page);
  app.innerHTML =
    "<aside>" +
    brand() +
    '<div class="side-group"><div class="overline">Площадка</div>' +
    nav("catalog") +
    nav("board") +
    '</div><div class="side-group"><div class="overline">Личное</div>' +
    nav("favorites") +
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
    '<button class="primary create" data-do="create">' +
    icon("plus", 17) +
    "<span>" +
    (page === "board" ? "Создать запрос" : "Разместить объявление") +
    '</span></button></div></header><div class="content" id="maincontent"></div></main><nav class="mobile-nav">' +
    Object.keys(pages).map(nav).join("") +
    "</nav>";
  const target = document.querySelector("#maincontent");
  if (page === "catalog")
    target.innerHTML =
      '<section class="hero"><div class="hero-text"><div class="hero-kicker"><span></span> Студенческий шеринг</div><h1>Вещи по соседству<span>.</span></h1><p>Бери в аренду, меняйся и делись вещами<br class="desktop-break"> с соседями по общежитию.</p></div><img src="./images/campus.svg" alt="Иллюстрация второго и третьего корпусов"></section>' +
      catalogTools() +
      '<section id="feed"></section>';
  if (page === "favorites")
    target.innerHTML = '<h1>Избранное</h1><section id="feed"></section>';
  if (page === "board")
    target.innerHTML =
      '<div class="pageintro"><div class="hero-kicker"><span></span> Запросы соседей</div><h1>Стол заказов<span>.</span></h1><p>Расскажи, что ищешь, или предложи помощь соседу.</p></div><section id="feed"></section>';
  if (["catalog", "favorites", "board"].includes(page)) feed();
  if (page === "chats") renderChats();
  if (page === "profile") target.innerHTML = profileContent(me(), true);
  syncBack();
}
function catalogTools() {
  return (
    '<div class="searchbox">' +
    icon("search", 20) +
    '<input id="search" type="search" placeholder="Найти вещь в общежитии" value="' +
    esc(query) +
    '" aria-label="Поиск по названию и описанию"></div><div class="categories">' +
    [
      ["", "Все категории", "catalog"],
      ...categories.map((c, i) => [c, c, catIcons[i]]),
    ]
      .map(
        ([key, name, ico], i) =>
          '<button aria-pressed="' +
          (key === category) +
          '" class="cat c' +
          i +
          " " +
          (key === category ? "chosen" : "") +
          '" data-category="' +
          esc(key) +
          '"><span class="cat-icon">' +
          icon(ico, 24) +
          "</span>" +
          name +
          "</button>",
      )
      .join("") +
    "</div>"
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
  const norm = (v) => v.toLowerCase().replaceAll("ё", "е");
  let rows = S.posts.filter(
    (p) =>
      (!building || u(p.owner).building === +building) &&
      (page === "board"
        ? p.kind === "request" && p.status !== "closed"
        : p.kind === "item" &&
          (page === "favorites"
            ? S.favorites.includes(p.id)
            : p.status !== "closed" &&
              (!category || p.category === category) &&
              (!type || p.type === type) &&
              norm(query.trim())
                .split(/\s+/)
                .every((w) =>
                  norm(p.title + " " + p.description).includes(w),
                ))),
  );
  rows.sort((a, b) =>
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
    select(
      "sort",
      [
        ["new", "Сначала новые"],
        ["old", "Сначала старые"],
        ["cheap", "Сначала дешевле"],
      ],
      sort,
      "sort",
    ) +
    "</div>";
  const filters =
    page === "catalog"
      ? '<div class="filters">' +
        [
          ["", "Все"],
          ["free", "Даром"],
          ["swap", "Обмен"],
          ["rent", "Аренда"],
          ["sale", "Продажа"],
        ]
          .map(
            ([k, v]) =>
              '<button data-type="' +
              k +
              '" aria-pressed="' +
              (k === type) +
              '" class="' +
              (k === type ? "chosen" : "") +
              '">' +
              (k ? icon(k, 15) : "") +
              v +
              "</button>",
          )
          .join("") +
        "</div>"
      : "";
  target.innerHTML =
    head +
    filters +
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
                "</h3><p>" +
                esc(p.description) +
                '</p><button class="secondary" ' +
                (p.owner === S.me ? "data-post" : "data-contact") +
                '="' +
                p.id +
                '">' +
                (p.owner === S.me ? "Мой запрос" : "Предложить помощь") +
                "</button></div>",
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
              : "Создайте первый запрос в своём корпусе.",
        ));
}
const lockedDialog = () =>
  dialogKey === "registration" || dialogKey === "tutorial";
function modal(title, inner, key) {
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
    inner +
    '<div id="form-error" role="alert"></div>';
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
  if (key === "tutorial") document.querySelector("#modal-title").focus();
  syncBack();
}
function close(completed = false) {
  if (lockedDialog() && !completed) return;
  dialog.close();
  dialogKey = "";
  afterProfile = null;
  syncBack();
}
function syncBack() {
  if (tg?.initData) {
    if (!lockedDialog() && (dialog.open || page !== "catalog"))
      tg.BackButton.show();
    else tg.BackButton.hide();
    if (tg.isVersionAtLeast("6.2")) {
      if (dialogKey === "registration") tg.enableClosingConfirmation();
      else tg.disableClosingConfirmation();
    }
  }
}
function back() {
  if (dialog.open) close();
  else navigate("catalog");
}
tg?.BackButton?.onClick(back);
function navigate(next) {
  if (lockedDialog()) return;
  if (!pages[next]) next = "catalog";
  if (dialog.open) close();
  page = next;
  if (location.hash !== "#" + next) history.pushState(null, "", "#" + next);
  render();
  window.scrollTo(0, 0);
}
function detail(id) {
  const p = post(id),
    owner = u(p.owner);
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
      " этаж · " +
      esc(p.category) +
      '</small><p class="wrap">' +
      esc(p.description) +
      "</p>" +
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
      "</b><small>" +
      (owner.rating ? owner.rating.toFixed(1) + " ★" : "Пока нет оценок") +
      " · " +
      owner.count +
      " сделок</small></span></button>" +
      owner.badges
        .map((b) => '<span class="chip">' + esc(b) + "</span>")
        .join("") +
      (p.owner !== S.me && p.status !== "closed"
        ? '<button class="primary wide" data-contact="' +
          p.id +
          '">' +
          icon("chat", 18) +
          (p.kind === "request" ? "Предложить помощь" : "Написать") +
          "</button>"
        : "") +
      "</div>",
    "detail",
  );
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
      (last ? 'guide-done">В каталог' : 'guide-next">Далее') +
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
  modal(
    request ? "Новый запрос" : "Новое объявление",
    '<form id="post-form" data-kind="' +
      (request ? "request" : "item") +
      '">' +
      field(
        request ? "Что нужно?" : "Название вещи",
        '<input name="title" maxlength="90" required placeholder="' +
          (request ? "Нужен фен до вечера" : "Например, настольная лампа") +
          '">',
      ) +
      field(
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
      (request
        ? ""
        : field(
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
      '<button class="primary wide">Опубликовать</button></form>',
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
function profileContent(m, own) {
  const reviews = S.reviews.filter((r) => r.to === m.id),
    ownPosts = S.posts.filter((p) => p.owner === m.id);
  return (
    '<div class="profile-top">' +
    avatar(m, true) +
    "<div><h1>" +
    esc(m.name) +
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
    '</div><div class="profile-grid"><section class="sheet"><h3>Репутация</h3><p>' +
    (m.rating ? m.rating.toFixed(1) + " ★" : "Пока нет оценок") +
    " · Завершено сделок: " +
    m.count +
    '</p><div class="line"><b>Уровень доверия</b><b>' +
    m.karma +
    ' / 100</b></div><progress max="100" value="' +
    m.karma +
    '"></progress></section><section class="sheet"><h3>Достижения</h3>' +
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
    (own
      ? '<section class="sheet"><h3>Мои публикации</h3>' +
        (ownPosts.length
          ? ownPosts
              .map(
                (p) =>
                  '<button class="rowlink" data-post="' +
                  p.id +
                  '">' +
                  esc(p.title) +
                  "<small>" +
                  status(p) +
                  "</small></button>",
              )
              .join("")
          : "<p>Здесь появятся ваши вещи и запросы.</p>") +
        "</section>"
      : "") +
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
      ? '<button class="secondary" data-do="notify">Разрешить уведомления бота</button>'
      : "")
  );
}
function chatPanel(c) {
  const p = post(c.post),
    other = u(c.owner === S.me ? c.guest : c.owner),
    reviewed = S.reviews.some((r) => r.chat === c.id && r.from === S.me);
  let actions = "";
  if (c.status === "talk" && c.owner === S.me && p.status === "free")
    actions =
      '<button class="secondary" data-start="' +
      c.id +
      '">Начать сделку</button>';
  if (c.status === "active")
    actions = c.confirmed.includes(S.me)
      ? "<small>Ждём подтверждения соседа</small>"
      : '<button class="secondary" data-confirm="' +
        c.id +
        '">' +
        (p.type === "rent" ? "Подтвердить возврат" : "Подтвердить завершение") +
        "</button>";
  if (c.status === "closed" && !reviewed)
    actions =
      '<button class="secondary" data-review="' +
      c.id +
      '">Оставить отзыв</button>';
  return (
    '<div class="chat-panel sheet"><div class="line"><b>' +
    esc(other.name) +
    '</b><button class="textbtn" data-post="' +
    p.id +
    '">' +
    esc(p.title) +
    '</button></div><div class="dealstate"><span>' +
    {
      talk: "Обсуждение условий",
      active: "Сделка в процессе",
      closed: "Сделка закрыта",
    }[c.status] +
    "</span>" +
    actions +
    "</div>" +
    (c.due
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
    '</div><form id="message-form"><input aria-label="Сообщение" name="text" required maxlength="2000" placeholder="Сообщение соседу"><button class="primary" aria-label="Отправить">' +
    icon("send", 18) +
    "</button></form></div>"
  );
}
function renderChats() {
  const target = document.querySelector("#maincontent");
  const c = chat(openChat) || S.chats[0];
  openChat = c?.id || "";
  target.innerHTML =
    "<h1>Сообщения</h1>" +
    (c
      ? '<div class="chat-layout"><div class="chat-list">' +
        S.chats
          .map(
            (v) =>
              '<button class="sheet chat-item ' +
              (v.id === c.id ? "selected" : "") +
              '" data-chat="' +
              v.id +
              '"><b>' +
              esc(u(v.owner === S.me ? v.guest : v.owner).name) +
              "</b><small>" +
              esc(post(v.post).title) +
              "</small></button>",
          )
          .join("") +
        "</div>" +
        chatPanel(c) +
        "</div>"
      : empty(
          "Пока нет диалогов",
          "Откройте объявление и нажмите «Написать».",
        ));
  const list = document.querySelector("#messages");
  if (list) list.scrollTop = list.scrollHeight;
}
async function commit(action, data) {
  const v = await act(action, data);
  S = v.state;
  return v.value;
}
async function contact(id) {
  openChat = await commit("chat", { post: id });
  navigate("chats");
}
function dealForm(id, op) {
  const c = chat(id),
    p = post(c.post);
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
      confirm: "Подтвердить завершение",
      review: "Оставить отзыв",
    }[op],
    '<form id="deal-form" data-chat="' +
      id +
      '" data-op="' +
      op +
      '"><p>' +
      esc(p.title) +
      "</p>" +
      f +
      '<button class="primary wide">' +
      (op === "review" ? "Опубликовать отзыв" : "Подтвердить") +
      "</button></form>",
    "deal",
  );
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
  const b = e.target.closest("button,a.brand");
  if (!b) return;
  const d = b.dataset;
  if (b.matches("a.brand")) {
    e.preventDefault();
    navigate("catalog");
    return;
  }
  if (d.page) {
    navigate(d.page);
    return;
  }
  if ("category" in d) {
    category = d.category;
    render();
    return;
  }
  if ("type" in d) {
    type = d.type;
    feed();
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
      } else navigate("catalog");
    });
    return;
  }
  if (d.do === "create") {
    withProfile(formPost);
    return;
  }
  if (d.do === "edit") {
    profileForm();
    return;
  }
  if (d.do === "notify") {
    if (tg?.isVersionAtLeast("6.9"))
      tg.requestWriteAccess((ok) =>
        toast(ok ? "Уведомления разрешены" : "Уведомления выключены"),
      );
    else toast("Откройте личный чат с ботом и нажмите «Старт»");
    return;
  }
  if (d.post) {
    detail(d.post);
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
  if (t.id === "building") {
    building = t.value;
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
      openChat = "";
      render();
      showWelcome();
    });
});
document.addEventListener("submit", (e) => {
  e.preventDefault();
  const f = e.target,
    fd = new FormData(f),
    b = Object.fromEntries(fd);
  guarded(async () => {
    const btn = f.querySelector("button[type=submit],button:last-child");
    if (btn) btn.disabled = true;
    try {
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
        const files = [...(f.elements.photos?.files || [])];
        if (files.length > 3)
          throw Error("Можно прикрепить до трёх фотографий");
        const id = await commit("post", {
          ...b,
          kind: f.dataset.kind,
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
        toast("Публикация размещена");
      }
      if (f.id === "message-form") {
        await commit("message", { chat: openChat, text: b.text });
        renderChats();
        document.querySelector("#message-form input")?.focus();
      }
      if (f.id === "deal-form") {
        await commit(f.dataset.op, {
          chat: f.dataset.chat,
          due: b.due ? new Date(b.due).getTime() : null,
          clean: b.clean === "on",
          waive: b.waive === "on",
          stars: +b.stars,
          text: b.text,
        });
        close();
        render();
        toast("Сохранено");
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
  dialogKey = "";
  afterProfile = null;
  syncBack();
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
window.addEventListener("popstate", () => navigate(location.hash.slice(1)));
async function refresh() {
  if (document.hidden || busy || dialog.open || !S) return;
  try {
    const prev = S,
      latest = await state();
    if (
      busy ||
      dialog.open ||
      S !== prev ||
      JSON.stringify(prev) === JSON.stringify(latest)
    )
      return;
    S = latest;
    if (page === "chats") {
      const draft = document.querySelector("#message-form input")?.value || "",
        focus = document.activeElement?.name === "text";
      renderChats();
      const inp = document.querySelector("#message-form input");
      if (inp) {
        inp.value = draft;
        if (focus) inp.focus();
      }
    } else if (document.querySelector("#feed")) feed();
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
  page = pages[location.hash.slice(1)] ? location.hash.slice(1) : "catalog";
  render();
  showWelcome();
  setInterval(refresh, 5000);
} catch (e) {
  app.innerHTML =
    '<div class="empty"><h2>Не удалось открыть приложение</h2><p>' +
    esc(e.message) +
    '</p><button class="primary" onclick="location.reload()">Повторить</button></div>';
}
