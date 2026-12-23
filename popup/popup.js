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

  $("title").textContent = title || hostOf(url) || "No page";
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
    $("save").textContent = "Move to top";
    setHint(`Already set aside ${when(existing.savedAt)}.`);
    if (existing.note) $("note").value = existing.note;
  }

  await paintQuota();
}

$("form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = $("save");
  const label = button.textContent;

  button.disabled = true;
  button.textContent = "Saving…";
  setHint("");

  try {
    const result = await chrome.runtime.sendMessage({
      type: "SAVE_ACTIVE_TAB",
      note: $("note").value.trim()
    });

    if (!result || !result.ok) {
      throw new Error(result?.error || "Save failed.");
    }

    saved = result.item;
    $("form").hidden = true;
    $("target").hidden = true;
    $("panelRow").hidden = true;
    $("done").hidden = false;

    let text = result.duplicate
      ? "Already there: moved to the top."
      : `Set aside in ${result.item.site}.`;
    if (!result.duplicate && !result.thumb) {
      text += " Without preview: the browser didn't grant it.";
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
      throw new Error("no window");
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
    /* the counter is not essential */
  }
}

function setHint(text, isError = false) {
  const hint = $("hint");
  hint.textContent = text || "";
  hint.classList.toggle("err", Boolean(text) && isError);
}
