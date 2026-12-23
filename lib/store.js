// Magazzino della libreria.
//
// Metadati  -> chrome.storage.sync (una voce per link, così si resta sotto
//              il limite di 8 KB per elemento e i link viaggiano tra i computer)
// Miniature -> IndexedDB locale (non entrano nei 100 KB della sincronizzazione)

import { dedupeKey } from "./sites.js";

const PREFIX = "item:";
const DB_NAME = "da-parte";
const STORE = "thumbs";

export const SYNC_LIMIT = 102400; // chrome.storage.sync.QUOTA_BYTES

/* ------------------------------- IndexedDB ------------------------------- */

let dbPromise = null;

function db() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const d = req.result;
        if (!d.objectStoreNames.contains(STORE)) d.createObjectStore(STORE);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

async function one(mode, run) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const t = d.transaction(STORE, mode);
    const req = run(t.objectStore(STORE));
    t.oncomplete = () => resolve(req ? req.result : undefined);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

export function putThumb(id, blob) {
  return one("readwrite", (s) => s.put(blob, id));
}

export function getThumb(id) {
  return one("readonly", (s) => s.get(id));
}

/** Miniature di più voci in una sola transazione. */
export async function getThumbs(ids) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const out = new Map();
    const t = d.transaction(STORE, "readonly");
    const s = t.objectStore(STORE);
    for (const id of ids) {
      const req = s.get(id);
      req.onsuccess = () => {
        if (req.result) out.set(id, req.result);
      };
    }
    t.oncomplete = () => resolve(out);
    t.onerror = () => reject(t.error);
  });
}

export function deleteThumb(id) {
  return one("readwrite", (s) => s.delete(id));
}

async function clearThumbs() {
  return one("readwrite", (s) => s.clear());
}

/* -------------------------------- Link ---------------------------------- */

export function isItemKey(key) {
  return typeof key === "string" && key.startsWith(PREFIX);
}

/** Tutta la libreria, dalla più recente. */
export async function listItems() {
  const all = await chrome.storage.sync.get(null);
  const items = [];
  for (const [key, value] of Object.entries(all || {})) {
    if (isItemKey(key) && value && value.url && value.id) items.push(value);
  }
  items.sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
  return items;
}

export function putItem(item) {
  return chrome.storage.sync.set({ [PREFIX + item.id]: item });
}

export async function removeItem(id) {
  await chrome.storage.sync.remove(PREFIX + id);
  await deleteThumb(id);
}

export async function findByUrl(url) {
  const key = dedupeKey(url);
  const items = await listItems();
  return items.find((it) => dedupeKey(it.url) === key) || null;
}

export async function usage() {
  const bytes = await chrome.storage.sync.getBytesInUse(null);
  const items = await listItems();
  return { bytes, limit: SYNC_LIMIT, count: items.length };
}

/* --------------------------- Esporta / importa --------------------------- */

export async function blobToDataURL(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return `data:${blob.type || "image/jpeg"};base64,${btoa(binary)}`;
}

export function dataURLToBlob(dataUrl) {
  const [meta, data] = String(dataUrl).split(",");
  const mime = /data:([^;]+)/.exec(meta || "")?.[1] || "image/jpeg";
  const binary = atob(data || "");
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

export async function exportLibrary() {
  const items = await listItems();
  const thumbs = {};
  const found = await getThumbs(items.map((it) => it.id));
  for (const [id, blob] of found) {
    thumbs[id] = await blobToDataURL(blob);
  }
  return {
    app: "shelve",
    version: 1,
    exportedAt: new Date().toISOString(),
    items,
    thumbs
  };
}

/**
 * Importa una libreria esportata.
 * merge = true salta i link già presenti (confronto per URL senza ancora).
 */
export async function importLibrary(payload, { merge = true } = {}) {
  if (!payload || !Array.isArray(payload.items)) {
    throw new Error("Il file non sembra un export di Shelve.");
  }

  const existing = merge ? await listItems() : [];
  const seen = new Set(existing.map((it) => dedupeKey(it.url)));

  let added = 0;
  for (const raw of payload.items) {
    if (!raw || typeof raw.url !== "string" || !raw.url) continue;
    const key = dedupeKey(raw.url);
    if (merge && seen.has(key)) continue;
    seen.add(key);

    const item = {
      id: typeof raw.id === "string" && raw.id ? raw.id : crypto.randomUUID(),
      url: raw.url,
      title: String(raw.title || raw.url),
      site: String(raw.site || ""),
      host: String(raw.host || ""),
      note: String(raw.note || ""),
      savedAt: Number(raw.savedAt) || Date.now()
    };
    await putItem(item);

    const thumb = payload.thumbs && payload.thumbs[item.id];
    if (typeof thumb === "string" && thumb.startsWith("data:")) {
      try {
        await putThumb(item.id, dataURLToBlob(thumb));
      } catch {
        /* miniatura illeggibile: il link vale comunque */
      }
    }
    added++;
  }

  return { added };
}

/** Svuota tutto: link, miniature. */
export async function clearLibrary() {
  const all = await chrome.storage.sync.get(null);
  const keys = Object.keys(all || {}).filter(isItemKey);
  if (keys.length) await chrome.storage.sync.remove(keys);
  await clearThumbs();
}
