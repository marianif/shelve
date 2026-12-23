import { putItem, putThumb, findByUrl } from "./lib/store.js";
import { siteOf, hostOf, isSavable } from "./lib/sites.js";

const THUMB_WIDTH = 560;
const THUMB_QUALITY = 0.6;

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create(
    {
      id: "save-tab",
      title: "Metti da parte questa pagina",
      contexts: ["page", "selection"]
    },
    () => void chrome.runtime.lastError
  );
  // Il pulsante in barra apre il popup, non il pannello.
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false }).catch(() => {});
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === "SAVE_ACTIVE_TAB") {
    saveActiveTab({ note: message.note || "" })
      .then(sendResponse)
      .catch((error) => sendResponse({ ok: false, error: readable(error) }));
    return true; // risposta asincrona
  }
  return false;
});

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== "save-current-tab") return;
  const result = await saveActiveTab({}).catch((error) => ({ ok: false, error: readable(error) }));
  if (result.ok) flashBadge("✓");
  else flashBadge("!", "#7b2f2a");
});

chrome.contextMenus.onClicked.addListener(async (info) => {
  if (info.menuItemId !== "save-tab" || !info.pageUrl) return;
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  const result = await saveActiveTab({ note: "" }).catch((error) => ({ ok: false, error: readable(error) }));
  if (result.ok) flashBadge("✓");
  else flashBadge("!", "#7b2f2a");
});

/* ------------------------------- Salvataggio ------------------------------ */

async function saveActiveTab({ note = "" } = {}) {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (!tab) return { ok: false, error: "Nessuna tab attiva." };

  const url = tab.url || "";
  if (!isSavable(url)) {
    return { ok: false, error: "Questa pagina non si può mettere da parte.", restricted: true };
  }

  const title = (tab.title || "").trim() || hostOf(url) || url;
  const cleanNote = String(note || "").trim().slice(0, 280);

  // La miniatura parte subito, in parallelo al salvataggio: se fallisce
  // (PDF, pagina del browser, finestra non a fuoco) il link resta valido.
  const thumbPromise = captureThumb(tab.windowId).catch(() => null);

  const existing = await findByUrl(url);
  const now = Date.now();

  if (existing) {
    const updated = {
      ...existing,
      title,
      site: siteOf(url),
      host: hostOf(url),
      note: cleanNote || existing.note || "",
      savedAt: now
    };
    await putItem(updated);
    const thumb = await thumbPromise;
    if (thumb) await putThumb(updated.id, thumb).catch(() => {});
    return { ok: true, duplicate: true, item: updated, thumb: Boolean(thumb) };
  }

  const item = {
    id: crypto.randomUUID(),
    url,
    title,
    site: siteOf(url),
    host: hostOf(url),
    note: cleanNote,
    savedAt: now
  };

  try {
    await putItem(item);
  } catch (error) {
    return { ok: false, error: readable(error) };
  }

  const thumb = await thumbPromise;
  if (thumb) await putThumb(item.id, thumb).catch(() => {});

  return { ok: true, duplicate: false, item, thumb: Boolean(thumb) };
}

/* -------------------------------- Miniatura ------------------------------- */

async function captureThumb(windowId) {
  const dataUrl = await chrome.tabs.captureVisibleTab(windowId, {
    format: "jpeg",
    quality: 60
  });
  if (!dataUrl) return null;

  const blob = dataUrlToBlob(dataUrl);
  const bitmap = await createImageBitmap(blob);
  const scale = Math.min(1, THUMB_WIDTH / bitmap.width);
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));

  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext("2d");
  ctx.drawImage(bitmap, 0, 0, width, height);
  if (typeof bitmap.close === "function") bitmap.close();

  return canvas.convertToBlob({ type: "image/jpeg", quality: THUMB_QUALITY });
}

function dataUrlToBlob(dataUrl) {
  const [meta, data] = String(dataUrl).split(",");
  const mime = /data:([^;]+)/.exec(meta || "")?.[1] || "image/jpeg";
  const binary = atob(data || "");
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

/* --------------------------------- Dettagli ------------------------------- */

function flashBadge(text, color = "#3a3a38") {
  chrome.action.setBadgeBackgroundColor({ color });
  chrome.action.setBadgeText({ text });
  setTimeout(() => chrome.action.setBadgeText({ text: "" }), 1600);
}

function readable(error) {
  const message = String(error?.message || error || "");
  if (/QUOTA_BYTES_PER_ITEM/i.test(message)) {
    return "Questa voce è troppo grande per la sincronizzazione.";
  }
  if (/QUOTA_BYTES/i.test(message)) {
    return "Spazio di sincronizzazione esaurito: esporta la libreria e libera qualche link.";
  }
  if (/MAX_ITEMS/i.test(message)) {
    return "Hai raggiunto il numero massimo di voci sincronizzabili.";
  }
  return message || "Non sono riuscito a salvare.";
}
