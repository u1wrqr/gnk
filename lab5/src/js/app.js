// js/app.js — логіка застосунку «Довідник користувачів» (ES-модуль)
import * as api from "@/js/api.js";
import { debounce, safeRead, safeWrite, safeRemove } from "@/js/utils.js";

const CACHE_KEY = "lab04.users";
const CACHE_TTL = 5 * 60 * 1000; // кеш застаріває через 5 хвилин
const $ = (id) => document.getElementById(id);
const view = $("view");
const dom = {
  q: $("q"),
  city: $("city"),
  company: $("company"),
  meta: $("meta"),
  cards: $("cards"),
  more: $("more"),
  retry: $("retry"),
  details: $("details"),
  log: $("log"),
};

$("api-url").textContent = api.BASE_URL; // значення VITE_API_URL у підвалі сторінки

const state = { q: "", page: 1, items: [], hasMore: false, controller: null, requestId: 0 };

// ---------- побудова DOM (лише textContent, без innerHTML) ----------
function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function createCard(user) {
  const li = el("li", "user-card");
  li.dataset.id = user.id;
  li.append(
    el("h3", "user-card__name", user.name),
    el("p", "user-card__meta", `${user.username} · ${user.email}`),
    el("p", "user-card__meta", `Місто: ${user.address?.city ?? "—"}`),
    el("p", "user-card__meta", `Компанія: ${user.company?.name ?? "—"}`),
  );
  const button = el("button", "button button--small", "Докладніше");
  button.type = "button";
  button.dataset.action = "details";
  li.append(button);
  return li;
}

function renderDetails({ user, posts, albums, ms }) {
  const list = (items) => {
    const ul = el("ul", "details__list");
    items.slice(0, 3).forEach((i) => ul.append(el("li", "", i.title)));
    return ul;
  };
  dom.details.replaceChildren(
    el("h3", "details__title", user.name),
    el("p", "details__text", `${user.email} · ${user.phone} · ${user.website}`),
    el("p", "details__text", `Публікацій: ${posts.length}`),
    list(posts),
    el("p", "details__text", `Альбомів: ${albums.length}`),
    list(albums),
    el("p", "details__note", `Три запити виконано паралельно (Promise.all) за ${ms} мс`),
  );
}

// ---------- стани інтерфейсу ----------
function setState(name, { append = false } = {}) {
  view.dataset.state = name; // loading | error | empty | success
  view.classList.toggle("api-view--appending", append); // «Показати ще»: список лишається видимим
  const busy = name === "loading";
  // у стані завантаження кнопки вимкнено; поле пошуку лишається активним,
  // бо новий ввід скасовує попередній запит
  document.querySelectorAll("main button").forEach((b) => {
    b.disabled = busy;
  });
  dom.more.hidden = !(state.hasMore && (name === "success" || name === "empty" || append));
}

function showError(error) {
  let message = "Не вдалося виконати запит";
  if (error.name === "TimeoutError") message = "Сервер не відповів за 5 с";
  else if (error instanceof api.ApiError) message = error.message;
  else if (error instanceof TypeError) message = "Помилка мережі. Перевірте з’єднання";
  $("error-message").textContent = message;
  $("error-code").textContent =
    error instanceof api.ApiError ? `Код стану: ${error.status}` : `Тип помилки: ${error.name}`;
  setState("error");
}

function matches(user) {
  const city = dom.city.value.trim().toLowerCase();
  const company = dom.company.value.trim().toLowerCase();
  return (
    user.address.city.toLowerCase().includes(city) &&
    user.company.name.toLowerCase().includes(company)
  );
}

function render(note = "") {
  const visible = state.items.filter(matches);
  dom.cards.replaceChildren(...visible.map(createCard));
  dom.meta.textContent = `Завантажено записів: ${state.items.length}${note ? ". " + note : ""}`;
  setState(visible.length ? "success" : "empty");
}

// ---------- завантаження списку ----------
async function loadUsers({ reset = true, note = "" } = {}) {
  state.controller?.abort(); // скасовуємо попередній запит
  const controller = (state.controller = new AbortController());
  const id = ++state.requestId;
  if (reset) {
    state.q = dom.q.value.trim();
    state.page = 1;
  }
  const page = reset ? 1 : state.page + 1;

  $("loading-text").textContent = "Завантаження…";
  setState("loading", { append: !reset || Boolean(note) });
  try {
    const data = await api.getUsers({
      q: state.q,
      page,
      signal: controller.signal,
      onRetry: (attempt, delay) => {
        if (id === state.requestId)
          $("loading-text").textContent =
            `Збій запиту. Повторна спроба ${attempt + 1} з 3 через ${delay / 1000} с…`;
      },
    });
    if (id !== state.requestId) return;
    state.items = reset ? data : state.items.concat(data);
    state.page = page;
    state.hasMore = data.length === api.PAGE_LIMIT; // менше за _limit → дані вичерпано
    if (reset)
      safeWrite(CACHE_KEY, {
        ts: Date.now(),
        q: state.q,
        items: state.items,
        hasMore: state.hasMore,
      });
    render();
  } catch (error) {
    if (error.name === "AbortError") return; // скасовано новим запитом — не помилка
    if (id !== state.requestId) return;
    showError(error);
  }
}

// ---------- деталі користувача (Promise.all) ----------
let detailsController = null;
async function showDetails(user) {
  detailsController?.abort();
  const controller = (detailsController = new AbortController());
  dom.details.hidden = false;
  dom.details.textContent = "Завантаження публікацій і альбомів…";
  try {
    renderDetails(await api.loadUserParallel(user.id, controller.signal));
  } catch (error) {
    if (error.name === "AbortError") return;
    const text = error.name === "TimeoutError" ? "Сервер не відповів за 5 с" : error.message;
    const retry = el("button", "button button--small", "Повторити");
    retry.type = "button";
    retry.addEventListener("click", () => showDetails(user));
    dom.details.replaceChildren(el("p", "details__text", text), retry);
  }
}

// ---------- вправи: Network, CORS, паралельність ----------
const print = (text) => {
  dom.log.hidden = false;
  dom.log.textContent += text + "\n";
};
const actions = {
  async simple() {
    const p = await api.simpleGet();
    print(`GET /posts/1 → id=${p.id}`);
  },
  async header() {
    const p = await api.getWithCustomHeader();
    print(`GET /posts/1 з X-Request-Id → id=${p.id} (у Network очікуємо OPTIONS)`);
  },
  async post() {
    const created = await api.createPost({ title: "тест", body: "текст", userId: 1 });
    print(`POST /posts → створено id=${created.id} (код 201)`);
  },
  async notfound() {
    await api.notFound();
  }, // ApiError 404 → стан помилки
  async cors() {
    try {
      await api.blockedByCors();
    } catch (e) {
      print(`fetch('https://example.com/') → ${e.name}: ${e.message}`);
    }
  },
  async compare() {
    print("Порівняння (користувач 1, три запити):");
    for (let i = 1; i <= 3; i++) {
      const seq = await api.loadUserSequential(1);
      const par = await api.loadUserParallel(1);
      print(`Спроба ${i}: послідовно ${seq.ms} мс, паралельно ${par.ms} мс`);
    }
  },
  async settled() {
    const paths = ["/users/1", "/posts?userId=1", "/todos/0"]; // останній дає 404
    const { results, ms } = await api.loadSettled(paths);
    results.forEach((r, i) =>
      print(
        `allSettled ${paths[i]} → ${r.status}` +
          (r.status === "rejected" ? ` (${r.reason.status})` : ""),
      ),
    );
    print(`allSettled завершено за ${ms} мс — дані успішних запитів збережено`);
    try {
      await Promise.all(paths.map((p) => api.request(api.BASE_URL + p)));
    } catch (e) {
      print(`Promise.all → відхилено на першій помилці: ${e.message}`);
    }
  },
};

document.querySelectorAll('[data-action]:not([data-action="details"])').forEach((btn) =>
  btn.addEventListener("click", async () => {
    const name = btn.dataset.action;
    if (name === "notfound") setState("loading", { append: true });
    try {
      await actions[name]();
      if (name === "notfound") render();
    } catch (error) {
      name === "notfound" ? showError(error) : print(`Помилка: ${error.message}`);
    }
  }),
);

// ---------- події ----------
// делегування (як у ЛР3): один обробник click на контейнері карток
dom.cards.addEventListener("click", (event) => {
  const control = event.target.closest('[data-action="details"]');
  if (!control || !dom.cards.contains(control)) return;
  const user = state.items.find((u) => String(u.id) === control.closest("[data-id]").dataset.id);
  if (user) showDetails(user);
});
dom.q.addEventListener(
  "input",
  debounce(() => loadUsers({ reset: true }), 400),
); // пауза 400 мс
dom.city.addEventListener("input", () => render());
dom.company.addEventListener("input", () => render());
dom.more.addEventListener("click", () => loadUsers({ reset: false }));
dom.retry.addEventListener("click", () => loadUsers({ reset: state.items.length === 0 }));

// ---------- запуск: спершу кеш, потім оновлення ----------
function init() {
  const cached = safeRead(CACHE_KEY);
  const fresh = cached && Array.isArray(cached.items) && Date.now() - cached.ts < CACHE_TTL;
  if (fresh) {
    Object.assign(state, { items: cached.items, q: cached.q, page: 1, hasMore: cached.hasMore });
    dom.q.value = cached.q;
    render("Показано збережені дані, оновлюємо…");
    loadUsers({ reset: true, note: "Показано збережені дані, оновлюємо…" });
  } else {
    if (cached) safeRemove(CACHE_KEY); // кеш застарів (> 5 хв)
    loadUsers({ reset: true });
  }
}
init();
