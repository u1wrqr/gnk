// js/api.js — звернення до REST API jsonplaceholder.typicode.com
// адреса береться з .env.development (/api — проксі Vite) або .env.production (повна адреса)
export const BASE_URL = import.meta.env.VITE_API_URL ?? "https://jsonplaceholder.typicode.com";
export const TIMEOUT_MS = 5000;
export const PAGE_LIMIT = 4;
const IDEMPOTENT = new Set(["GET", "HEAD", "PUT", "DELETE", "OPTIONS"]);

/** Власна помилка: зберігає код стану HTTP, адресу й тіло відповіді. */
export class ApiError extends Error {
  constructor(message, { status = 0, statusText = "", url = "", data = null, cause } = {}) {
    super(message, { cause });
    this.name = "ApiError";
    this.status = status;
    this.statusText = statusText;
    this.url = url;
    this.data = data;
  }
}

/**
 * Універсальний запит на основі Fetch API.
 * @param {string} url адреса
 * @param {{method?:string, body?:any, signal?:AbortSignal, headers?:object, timeout?:number}} options
 */
export async function request(
  url,
  { method = "GET", body, signal, headers = {}, timeout = TIMEOUT_MS } = {},
) {
  const init = { method, headers: { Accept: "application/json", ...headers } };
  if (body !== undefined) {
    init.headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(body);
  }
  // сигнал тайм-ауту (TimeoutError) + сигнал користувацького скасування (AbortError)
  const signals = [AbortSignal.timeout(timeout)];
  if (signal) signals.push(signal);
  init.signal = AbortSignal.any(signals);

  const response = await fetch(url, init);

  // fetch НЕ відхиляється на 404/500, тому response.ok перевіряємо самостійно
  let data = null;
  try {
    const text = await response.text();
    data = text ? JSON.parse(text) : null; // захищений розбір JSON
  } catch (parseError) {
    if (response.ok) {
      throw new ApiError("Сервер повернув некоректний JSON", {
        status: response.status,
        statusText: response.statusText,
        url,
        cause: parseError,
      });
    }
  }
  if (!response.ok) {
    throw new ApiError(`Сервер повернув помилку ${response.status}`, {
      status: response.status,
      statusText: response.statusText,
      url,
      data,
    });
  }
  return data;
}

/** Пауза, яку можна перервати сигналом скасування. */
function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        reject(signal.reason);
      },
      { once: true },
    );
  });
}

/** Чи варто повторювати запит після цієї помилки (мережа, 5xx, 429). */
function isRetryable(error) {
  if (error.name === "AbortError" || error.name === "TimeoutError") return false;
  if (error instanceof ApiError) return error.status >= 500 || error.status === 429;
  return error instanceof TypeError; // мережевий збій: «Failed to fetch»
}

/**
 * Запит із повторами: до 3 спроб, затримка зростає 500 → 1000 мс.
 * Повторюються лише ідемпотентні методи — повтор POST створив би дублікат.
 */
export async function requestWithRetry(
  url,
  options = {},
  { attempts = 3, baseDelay = 500, onRetry } = {},
) {
  const method = (options.method || "GET").toUpperCase();
  const max = IDEMPOTENT.has(method) ? attempts : 1;
  for (let attempt = 1; ; attempt++) {
    try {
      return await request(url, options);
    } catch (error) {
      if (attempt >= max || !isRetryable(error)) throw error;
      const delay = baseDelay * 2 ** (attempt - 1);
      onRetry?.(attempt, delay, error);
      await sleep(delay, options.signal);
    }
  }
}

// ---------- прикладні функції ----------
export function getUsers({ q = "", page = 1, limit = PAGE_LIMIT, signal, onRetry } = {}) {
  const params = new URLSearchParams({ _page: page, _limit: limit });
  if (q) params.set("q", q);
  return requestWithRetry(`${BASE_URL}/users?${params}`, { signal }, { onRetry });
}
export const getUser = (id, signal) => request(`${BASE_URL}/users/${id}`, { signal });
export const getUserPosts = (id, signal) => request(`${BASE_URL}/users/${id}/posts`, { signal });
export const getUserAlbums = (id, signal) => request(`${BASE_URL}/users/${id}/albums`, { signal });

/** Паралельне завантаження: усе або нічого (Promise.all). */
export async function loadUserParallel(id, signal) {
  const t0 = performance.now();
  const [user, posts, albums] = await Promise.all([
    getUser(id, signal),
    getUserPosts(id, signal),
    getUserAlbums(id, signal),
  ]);
  return { user, posts, albums, ms: Math.round(performance.now() - t0) };
}

/** Послідовне завантаження (для порівняння часу). */
export async function loadUserSequential(id, signal) {
  const t0 = performance.now();
  const user = await getUser(id, signal);
  const posts = await getUserPosts(id, signal);
  const albums = await getUserAlbums(id, signal);
  return { user, posts, albums, ms: Math.round(performance.now() - t0) };
}

/** Promise.allSettled: збій одного ресурсу не скасовує решту. */
export async function loadSettled(requests, signal) {
  const t0 = performance.now();
  const results = await Promise.allSettled(
    requests.map((path) => request(BASE_URL + path, { signal })),
  );
  return { results, ms: Math.round(performance.now() - t0) };
}

// ---------- вправи для вкладки Network / CORS ----------
export const simpleGet = () => request(`${BASE_URL}/posts/1`); // простий запит
export const getWithCustomHeader = () =>
  request(`${BASE_URL}/posts/1`, { headers: { "X-Request-Id": crypto.randomUUID() } }); // → preflight
export const createPost = (post) => request(`${BASE_URL}/posts`, { method: "POST", body: post }); // → preflight, 201
export const notFound = () => request(`${BASE_URL}/posts/0`); // 404
export async function blockedByCors() {
  // CORS-блокування
  const response = await fetch("https://example.com/");
  return response.text();
}
