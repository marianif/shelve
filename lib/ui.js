// Piccole utilità di interfaccia condivise da popup e pannello.

const MONTHS_SHORT = new Intl.DateTimeFormat("it-IT", { day: "numeric", month: "short" });
const FULL_DATE = new Intl.DateTimeFormat("it-IT", { day: "numeric", month: "long", year: "numeric" });

/** Favicon locale, servita dal browser: nessuna richiesta a Google. */
export function faviconUrl(pageUrl, size = 32) {
  const url = new URL(chrome.runtime.getURL("/_favicon/"));
  url.searchParams.set("pageUrl", pageUrl);
  url.searchParams.set("size", String(size));
  return url.toString();
}

function startOfDay(d) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/** "oggi", "ieri", "3 giorni fa", poi "12 nov". */
export function when(ts) {
  const date = new Date(ts);
  if (Number.isNaN(date.getTime())) return "";
  const days = Math.round((startOfDay(new Date()) - startOfDay(date)) / 86400000);
  if (days <= 0) return "oggi";
  if (days === 1) return "ieri";
  if (days < 7) return `${days} giorni fa`;
  return MONTHS_SHORT.format(date);
}

export function fullDate(ts) {
  const date = new Date(ts);
  return Number.isNaN(date.getTime()) ? "" : FULL_DATE.format(date);
}

export function kb(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  return `${Math.round(bytes / 1024)} KB`;
}

/** "312 link · 48 KB / 100 KB" */
export function quotaLine({ count, bytes, limit }) {
  return `${count} ${count === 1 ? "link" : "link"} · ${kb(bytes)} / ${kb(limit)}`;
}

export function debounce(fn, ms = 80) {
  let t = null;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
}
