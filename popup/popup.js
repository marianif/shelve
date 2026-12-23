import { hostOf, siteOf, isSavable } from "../lib/sites.js";
import { findByUrl, removeItem, usage } from "../lib/store.js";
import { faviconUrl, quotaLine, when } from "../lib/ui.js";

const $ = (id) => document.getElementById(id);

let tab = null;
let saved = null;

boot().catch((error) => {
  setHint(String(error?.message || error), true);
});

async function boot() {
  [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const url = tab?.url || "";
  const title = (tab?.title || "").trim();

  $("title").textContent = title || hostOf(url) || "Nessuna pagina";
  $("host").textContent = hostOf(url);

  if (url) {
    $("fav").src = faviconUrl(url, 32);
  } else {
    $("fav").hidden = true;
  }

  if (!isSavable(url)) {
    $("form").hidden = true;
    $("target").hidden = true;
    $("blocked").hidden = false;
    await paintQuota();
    return;
  }

  $("site").textContent = siteOf(url);

  const existing = await findByUrl(url);
  if (existing) {
    $("save").textContent = "Sposta in cima";
    setHint(`Già messo da parte ${when(existing.savedAt)}.`);
    if (existing.note) $("note").value = existing.note;
  }

  await paintQuota();
}

$("form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = $("save");
  const label = button.textContent;

  button.disabled = true;
  button.textContent = "Salvo…";
  setHint("");

  try {
    const result = await chrome.runtime.sendMessage({
      type: "SAVE_ACTIVE_TAB",
      note: $("note").value.trim()
    });

    if (!result || !result.ok) {
      throw new Error(result?.error || "Salvataggio non riuscito.");
    }

    saved = result.item;
    $("form").hidden = true;
    $("target").hidden = true;
    $("panelRow").hidden = true;
    $("done").hidden = false;

    let text = result.duplicate
      ? "Già c'era: spostato in cima."
      : `Messo da parte in ${result.item.site}.`;
    if (!result.duplicate && !result.thumb) {
      text += " Senza anteprima: il browser non l'ha concessa.";
    }
    $("doneText").textContent = text;

    await paintQuota();
  } catch (error) {
    button.disabled = false;
    button.textContent = label;
    setHint(String(error?.message || error), true);
  }
});

$("undo").addEventListener("click", async () => {
  if (!saved) return;
  await removeItem(saved.id);
  saved = null;
  window.close();
});

$("openPanel").addEventListener("click", openPanel);
$("panelRow").addEventListener("click", openPanel);

async function openPanel() {
  try {
    if (tab?.windowId !== undefined) {
      await chrome.sidePanel.open({ windowId: tab.windowId });
    } else {
      throw new Error("nessuna finestra");
    }
  } catch {
    await chrome.tabs.create({ url: chrome.runtime.getURL("panel/panel.html") });
  }
  window.close();
}

async function paintQuota() {
  try {
    const state = await usage();
    $("quota").textContent = quotaLine(state);
    $("panelCount").textContent = state.count ? String(state.count) : "";
  } catch {
    /* il contatore non è essenziale */
  }
}

function setHint(text, isError = false) {
  const hint = $("hint");
  hint.textContent = text || "";
  hint.classList.toggle("err", Boolean(text) && isError);
}
