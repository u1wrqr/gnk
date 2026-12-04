// js/utils.js — допоміжні функції з ЛР3, оформлені як ES-модуль (export)

/** debounce з ЛР3 (js/tasks/custom-debounce-throttle.js): виклик після паузи wait мс. */
export function debounce(fn, wait) {
  let timerId = null;
  function debounced(...args) {
    const context = this;
    clearTimeout(timerId);
    timerId = setTimeout(function () {
      timerId = null;
      fn.apply(context, args);
    }, wait);
  }
  debounced.cancel = function () {
    clearTimeout(timerId);
    timerId = null;
  };
  return debounced;
}

/** Захищене читання localStorage з ЛР3 (js/storage.js): розбір JSON у try...catch. */
export function safeRead(key, fallback = null) {
  let raw = null;
  try {
    raw = window.localStorage.getItem(key);
  } catch {
    return fallback; // сховище недоступне
  }
  if (raw === null) return fallback;
  try {
    return JSON.parse(raw);
  } catch (error) {
    console.warn("utils: дані пошкоджено, ключ видалено (" + error.message + ")");
    try {
      window.localStorage.removeItem(key);
    } catch {
      /* сховище недоступне */
    }
    return fallback;
  }
}

export function safeWrite(key, value) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (error) {
    console.warn("utils: не вдалося зберегти (" + error.name + ")");
    return false;
  }
}

export function safeRemove(key) {
  try {
    window.localStorage.removeItem(key);
  } catch {
    /* сховище недоступне */
  }
}
