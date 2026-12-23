import {
  listItems,
  removeItem,
  putItem,
  putThumb,
  getThumb,
  getThumbs,
  exportLibrary,
  importLibrary,
  usage
} from "../lib/store.js";
import { faviconUrl, when, quotaLine, debounce } from "../lib/ui.js";

const $ = (id) => document.getElementById(id);

const SVG = {
  chevron: '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3 4.5 6 7.5 9 4.5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  copy: '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="5.5" y="5.5" width="8" height="8" rx="1.6" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M10.5 5.5V3.9A1.4 1.4 0 0 0 9.1 2.5H3.9A1.4 1.4 0 0 0 2.5 3.9v5.2a1.4 1.4 0 0 0 1.4 1.4h1.6" fill="none" stroke="currentColor" stroke-width="1.3"/></svg>',
  trash: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 4.5h10M6.5 4.5V3.2h3v1.3M4.6 4.5l.6 8.3h5.6l.6-8.3" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>'
};

let items = [];
let query = "";
let alphabetical = false;
let renderToken = 0;
let toastTimer = null;
let undoAction = null;

const objectUrls = new Map();
const collapsed = new Set(readCollapsed());

boot().catch((error) => toast(String(error?.message || error)));

async function boot() {
  wire();
  paintSort();
  await refresh();
}

/* -------------------------------- Eventi --------------------------------- */

function wire() {
  $("q").addEventListener(
    "input",
    debounce(() => {
      query = $("q").value.trim().toLowerCase();
      $("clearQ").hidden = !query;
      render();
    }, 70)
  );

  $("clearQ").addEventListener("click", () => {
    $("q").value = "";
    query = "";
    $("clearQ").hidden = true;
    render();
    $("q").focus();
  });

  $("sort").addEventListener("click", () => {
    alphabetical = !alphabetical;
    paintSort();
    render();
  });

  $("menuBtn").addEventListener("click", (event) => {
    event.stopPropagation();
    $("menu").hidden = !$("menu").hidden;
  });

  document.addEventListener("click", () => {
    $("menu").hidden = true;
  });

  $("menu").addEventListener("click", (event) => event.stopPropagation());

  $("exp").addEventListener("click", doExport);
  $("imp").addEventListener("click", () => $("file").click());
  $("file").addEventListener("change", doImport);
  $("toastAct").addEventListener("click", () => {
    const run = undoAction;
    hideToast();
    if (run) run();
  });

  chrome.storage.onChanged.addListener((_changes, area) => {
    if (area === "sync") refresh();
  });
}

/* -------------------------------- Dati ----------------------------------- */

async function refresh() {
  items = await listItems();
  await render();
  await paintQuota();
}

function visibleItems() {
  if (!query) return items;
  return items.filter((it) => {
    const haystack = `${it.title || ""} ${it.url || ""} ${it.site || ""} ${it.host || ""} ${it.note || ""}`.toLowerCase();
    return haystack.includes(query);
  });
}

function groupsOf(shown) {
  const map = new Map();
  for (const item of shown) {
    const key = item.site || "no domain";
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(item);
  }
  const groups = [...map.entries()].map(([site, entries]) => ({ site, entries }));
  groups.sort((a, b) => {
    if (alphabetical) return a.site.localeCompare(b.site, "en");
    return newestOf(b.entries) - newestOf(a.entries);
  });
  return groups;
}

function newestOf(entries) {
  return entries.reduce((max, it) => Math.max(max, it.savedAt || 0), 0);
}

/* -------------------------------- Disegno -------------------------------- */

async function render() {
  const token = ++renderToken;
  const shown = visibleItems();
  const groups = groupsOf(shown);

  const thumbs = await getThumbs(shown.map((it) => it.id));
  if (token !== renderToken) return;

  const list = $("list");
  list.replaceChildren();

  for (const group of groups) {
    list.append(groupSection(group, thumbs));
  }

  const empty = $("empty");
  empty.hidden = shown.length > 0;
  empty.textContent =
    items.length === 0
      ? "Nothing here yet. Open a page and click the Shelve icon in the browser toolbar."
      : "No links match your search.";

  $("count").textContent =
    shown.length === items.length ? String(items.length) : `${shown.length}/${items.length}`;
}

function groupSection({ site, entries }, thumbs) {
  const isCollapsed = collapsed.has(site);

  const section = document.createElement("section");
  section.className = `group${isCollapsed ? " collapsed" : ""}`;

  const head = document.createElement("div");
  head.className = "ghead";

  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.className = "gtoggle";
  toggle.innerHTML = SVG.chevron;
  toggle.title = isCollapsed ? "Open group" : "Close group";
  toggle.setAttribute("aria-expanded", String(!isCollapsed));
  toggle.addEventListener("click", () => {
    const next = !collapsed.has(site);
    if (next) collapsed.add(site);
    else collapsed.delete(site);
    writeCollapsed();
    section.classList.toggle("collapsed", next);
    toggle.setAttribute("aria-expanded", String(!next));
    toggle.title = next ? "Open group" : "Close group";
  });

  const favicon = document.createElement("img");
  favicon.className = "gfav";
  favicon.width = 14;
  favicon.height = 14;
  favicon.alt = "";
  favicon.src = faviconUrl(entries[0].url, 32);

  const name = document.createElement("span");
  name.className = "gname";
  name.textContent = site;
  name.title = site;

  const count = document.createElement("span");
  count.className = "gcount";
  count.textContent = String(entries.length);

  const openAll = document.createElement("button");
  openAll.type = "button";
  openAll.className = "gopen";
  openAll.textContent = "Open all";
  openAll.title = `Open ${entries.length} ${entries.length === 1 ? "tab" : "tabs"} in ${site}`;
  openAll.addEventListener("click", () => openAllOf(entries));

  head.append(toggle, favicon, name, count, openAll);
  section.append(head);

  const list = document.createElement("ul");
  list.className = "entries";
  for (const item of entries) list.append(itemRow(item, thumbs.get(item.id)));
  section.append(list);

  return section;
}

function itemRow(item, blob) {
  const row = document.createElement("li");
  row.className = "item";

  const thumb = document.createElement("button");
  thumb.type = "button";
  thumb.className = "thumb";
  thumb.tabIndex = -1;
  thumb.setAttribute("aria-hidden", "true");

  let url = objectUrls.get(item.id);
  if (!url && blob) {
    url = URL.createObjectURL(blob);
    objectUrls.set(item.id, url);
  }

  if (url) {
    thumb.classList.add("has");
    const img = document.createElement("img");
    img.src = url;
    img.alt = "";
    thumb.append(img);
  } else {
    thumb.classList.add("fallback");
    thumb.textContent = (item.site || "?").slice(0, 1).toUpperCase();
  }
  thumb.addEventListener("click", () => openItem(item));

  const body = document.createElement("div");
  body.className = "ibody";

  const link = document.createElement("a");
  link.className = "ititle";
  link.href = item.url;
  link.textContent = item.title || item.url;
  link.title = item.url;
  link.addEventListener("click", (event) => {
    event.preventDefault();
    openItem(item);
  });

  const meta = document.createElement("div");
  meta.className = "imeta";
  meta.textContent = [item.host || item.site, when(item.savedAt)].filter(Boolean).join(" · ");

  body.append(link, meta);

  if (item.note) {
    const note = document.createElement("div");
    note.className = "inote";
    note.textContent = item.note;
    note.title = item.note;
    body.append(note);
  }

  const actions = document.createElement("div");
  actions.className = "iacts";

  const copy = document.createElement("button");
  copy.type = "button";
  copy.dataset.act = "copy";
  copy.title = "Copy link";
  copy.innerHTML = SVG.copy;
  copy.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(item.url);
      toast("Link copied.");
    } catch {
      toast("The browser did not allow copying.");
    }
  });

  const remove = document.createElement("button");
  remove.type = "button";
  remove.dataset.act = "del";
  remove.title = "Delete";
  remove.innerHTML = SVG.trash;
  remove.addEventListener("click", () => deleteWithUndo(item));

  actions.append(copy, remove);
  row.append(thumb, body, actions);

  return row;
}

/* -------------------------------- Azioni --------------------------------- */

function openItem(item) {
  chrome.tabs.create({ url: item.url });
}

function openAllOf(entries) {
  for (const item of entries) {
    chrome.tabs.create({ url: item.url, active: false });
  }
  toast(`${entries.length} ${entries.length === 1 ? "tab" : "tabs"} opened.`);
}

async function deleteWithUndo(item) {
  const blob = await getThumb(item.id).catch(() => null);
  await removeItem(item.id);

  items = items.filter((it) => it.id !== item.id);
  const url = objectUrls.get(item.id);
  if (url) {
    URL.revokeObjectURL(url);
    objectUrls.delete(item.id);
  }

  await render();
  await paintQuota();

  toast("Deleted.", {
    label: "Undo",
    run: async () => {
      await putItem(item);
      if (blob) await putThumb(item.id, blob).catch(() => {});
      await refresh();
    }
  });
}

async function doExport() {
  try {
    const payload = await exportLibrary();
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    const day = new Date().toISOString().slice(0, 10);
    anchor.href = url;
    anchor.download = `shelve-${day}.json`;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    toast(`${payload.items.length} ${payload.items.length === 1 ? "link" : "links"} exported.`);
  } catch (error) {
    toast(String(error?.message || error));
  }
}

async function doImport(event) {
  const file = event.target.files?.[0];
  event.target.value = "";
  if (!file) return;

  try {
    const payload = JSON.parse(await file.text());
    const result = await importLibrary(payload, { merge: true });
    await refresh();
    toast(result.added ? `${result.added} ${result.added === 1 ? "link" : "links"} imported.` : "No new links: they were all already there.");
  } catch (error) {
    toast(String(error?.message || error));
  }
}

async function paintQuota() {
  try {
    const state = await usage();
    $("quota").textContent = quotaLine(state);
    $("quota").title = "Space used in browser sync";
  } catch {
    $("quota").textContent = "";
  }
}

function paintSort() {
  $("sort").textContent = alphabetical ? "A–Z" : "Recent";
  $("sort").classList.toggle("on", alphabetical);
  $("sort").title = alphabetical
    ? "Sorted by site name: click to go back to most recent"
    : "Sorted by date: click to sort by site name";
}

/* -------------------------------- Toast ---------------------------------- */

function toast(text, action = null) {
  clearTimeout(toastTimer);
  undoAction = action?.run || null;

  $("toastText").textContent = text;
  $("toastAct").hidden = !action;
  if (action) $("toastAct").textContent = action.label;
  $("toast").hidden = false;

  toastTimer = setTimeout(hideToast, action ? 6000 : 2400);
}

function hideToast() {
  clearTimeout(toastTimer);
  $("toast").hidden = true;
  undoAction = null;
}

/* --------------------------- Gruppi chiusi ------------------------------- */

function readCollapsed() {
  try {
    const raw = JSON.parse(localStorage.getItem("collapsed") || "[]");
    return Array.isArray(raw) ? raw.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function writeCollapsed() {
  localStorage.setItem("collapsed", JSON.stringify([...collapsed]));
}
