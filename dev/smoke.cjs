// Prova end-to-end in un Chromium vero: carica l'estensione, apre il popup
// come farebbe il pulsante in barra (via chrome.action.openPopup), salva due
// pagine, controlla la sincronizzazione, la miniatura e il pannello.
//
// Il popup è un target CDP che Playwright non espone, quindi viene pilotato
// via DevTools Protocol; il resto usa Playwright.
//
// Uso: node dev/smoke.cjs
// Cerca playwright in node_modules o in PLAYWRIGHT_MODULE.

const http = require("node:http");
const net = require("node:net");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const EXT = path.resolve(__dirname, "..");
const SHOTS = path.join(__dirname, "shots");

/**
 * Copia di prova: identica all'estensione vera, con il solo permesso "tabs"
 * in più. Serve perché in headless non esiste il clic sul pulsante in barra,
 * e senza gesto Chrome non concede activeTab: il popup non vedrebbe l'URL.
 * La build che si installa davvero resta quella con activeTab.
 */
function buildTestCopy() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "da-parte-build-"));
  fs.cpSync(EXT, dir, {
    recursive: true,
    filter: (src) => !/(node_modules|\.git|dev)(\/|$)/.test(path.relative(EXT, src))
  });
  const manifestPath = path.join(dir, "manifest.json");
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  if (!manifest.permissions.includes("tabs")) manifest.permissions.push("tabs");
  // captureVisibleTab richiede activeTab (che nasce dal clic reale) oppure un
  // permesso sui siti: nel test diamo il secondo, equivalente ai fini della prova.
  manifest.host_permissions = ["<all_urls>"];
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
  return dir;
}

function loadPlaywright() {
  const candidates = [
    "playwright",
    process.env.PLAYWRIGHT_MODULE,
    "/Users/marianif/Developer/submission-mcp/node_modules/playwright"
  ].filter(Boolean);
  for (const candidate of candidates) {
    try {
      return require(candidate);
    } catch {
      /* prova il prossimo */
    }
  }
  throw new Error("playwright non trovato: imposta PLAYWRIGHT_MODULE");
}

const { chromium } = loadPlaywright();

let failures = 0;

function check(label, condition, detail = "") {
  if (!condition) failures++;
  console.log(`${condition ? "ok  " : "FAIL"} ${label}${detail ? ` — ${detail}` : ""}`);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function freePort() {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

/* ------------------------------- CDP minimale ------------------------------ */

async function connectCdp(port) {
  const version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
  const ws = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve, { once: true });
    ws.addEventListener("error", reject, { once: true });
  });

  let nextId = 0;
  const pending = new Map();

  ws.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    if (!message.id || !pending.has(message.id)) return;
    const { resolve, reject } = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) reject(new Error(message.error.message));
    else resolve(message.result);
  });

  const send = (method, params = {}, sessionId) => {
    const id = ++nextId;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params, sessionId }));
    });
  };

  return {
    send,
    targets: async () => (await send("Target.getTargets")).targetInfos,
    close: () => ws.close()
  };
}

/** Una scheda CDP: valuta espressioni, aspetta selettori, fa screenshot. */
function sheet(cdp, sessionId) {
  const evaluate = async (expression) => {
    const result = await cdp.send(
      "Runtime.evaluate",
      { expression, returnByValue: true, awaitPromise: true },
      sessionId
    );
    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    }
    return result.result.value;
  };

  const waitFor = async (expression, timeout = 8000) => {
    const until = Date.now() + timeout;
    while (Date.now() < until) {
      if (await evaluate(`Boolean(${expression})`)) return true;
      await sleep(100);
    }
    return false;
  };

  return {
    evaluate,
    waitFor,
    waitForElement: (selector, timeout) => waitFor(`document.querySelector(${JSON.stringify(selector)})`, timeout),
    text: (selector) =>
      evaluate(`(document.querySelector(${JSON.stringify(selector)})?.textContent || "").trim()`),
    async setScheme(scheme) {
      await cdp.send(
        "Emulation.setEmulatedMedia",
        { features: [{ name: "prefers-color-scheme", value: scheme }] },
        sessionId
      );
    },
    async clickSelector(selector) {
      const point = await evaluate(`
        (() => {
          const el = document.querySelector(${JSON.stringify(selector)});
          if (!el) return null;
          const r = el.getBoundingClientRect();
          return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
        })()
      `);
      if (!point) throw new Error(`elemento non trovato: ${selector}`);
      // evento di input vero: serve a Chrome per concedere l'attivazione utente
      for (const type of ["mousePressed", "mouseReleased"]) {
        await cdp.send(
          "Input.dispatchMouseEvent",
          { type, x: point.x, y: point.y, button: "left", clickCount: 1 },
          sessionId
        );
      }
    },
    async screenshot(file) {
      await cdp.send("Page.enable", {}, sessionId).catch(() => {});
      const { data } = await cdp.send("Page.captureScreenshot", { format: "png" }, sessionId);
      fs.writeFileSync(file, Buffer.from(data, "base64"));
    }
  };
}

/* --------------------------------- Avvio --------------------------------- */

(async () => {
  const watchdog = setTimeout(() => {
    console.error("timeout: la prova non è finita in 120 secondi");
    process.exit(2);
  }, 120000);

  fs.mkdirSync(SHOTS, { recursive: true });

  const server = http.createServer((req, res) => {
    const second = req.url === "/b";
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(`<!doctype html><html lang="it"><title>${second ? "Seconda pagina di prova" : "Prima pagina di prova"}</title>
      <body style="font:18px/1.5 system-ui;padding:40px;max-width:40rem">
      <h1>${second ? "Seconda" : "Prima"} pagina</h1>
      <p>Contenuto di prova per l'estensione Da parte. ${"Riga di testo. ".repeat(24)}</p>
      </body></html>`);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const port = server.address().port;

  const debugPort = await freePort();
  const buildDir = buildTestCopy();
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "da-parte-"));
  const context = await chromium.launchPersistentContext(profile, {
    channel: "chromium", // il chromium headless "shell" non carica estensioni
    headless: true,
    viewport: { width: 1280, height: 800 },
    args: [
      `--disable-extensions-except=${buildDir}`,
      `--load-extension=${buildDir}`,
      `--remote-debugging-port=${debugPort}`
    ]
  });

  const pageErrors = [];
  context.on("page", (p) =>
    p.on("pageerror", (e) => {
      // le pagine interne del browser (chrome://settings e simili) hanno errori propri
      if (/^(chrome|about|devtools|edge):/.test(p.url())) return;
      pageErrors.push(`${p.url()} :: ${e.stack || e}`);
    })
  );

  let worker = context.serviceWorkers()[0];
  if (!worker) worker = await context.waitForEvent("serviceworker", { timeout: 15000 });
  const extensionId = new URL(worker.url()).host;
  check("service worker avviato", Boolean(extensionId), extensionId);

  const cdp = await connectCdp(debugPort);

  /** Apre il popup come fa il pulsante in barra e si aggancia al target. */
  async function openPopup() {
    const opened = await worker.evaluate(async () => {
      try {
        await chrome.action.openPopup();
        return "ok";
      } catch (error) {
        return `err: ${error.message}`;
      }
    });
    if (opened !== "ok") {
      console.log(`     openPopup: ${opened}`);
      return null;
    }

    let target = null;
    for (let i = 0; i < 40 && !target; i++) {
      await sleep(100);
      const targets = await cdp.targets();
      target = targets.find((t) => t.url.includes("/popup/popup.html"));
    }
    if (!target) return null;

    const { sessionId } = await cdp.send("Target.attachToTarget", {
      targetId: target.targetId,
      flatten: true
    });
    const popup = sheet(cdp, sessionId);
    popup.targetId = target.targetId;
    popup.close = async () => {
      await cdp.send("Target.closeTarget", { targetId: target.targetId }).catch(() => {});
    };
    await popup.waitForElement("#save", 5000);
    await sleep(250); // boot asincrono del popup
    return popup;
  }

  const pageA = await context.newPage();
  await pageA.goto(`http://127.0.0.1:${port}/a`, { waitUntil: "domcontentloaded" });
  await pageA.bringToFront();

  /* ---------------------------- Primo salvataggio --------------------------- */

  let popup = await openPopup();
  check("il popup si apre dal pulsante dell'estensione", Boolean(popup));
  if (!popup) throw new Error("senza popup la prova non ha senso");

  const popupTitle = await popup.text("#title");
  check("il popup legge la tab attiva", /Prima pagina/.test(popupTitle), popupTitle);
  check("il sito di destinazione è mostrato", (await popup.text("#site")) === "127.0.0.1");
  check("il pulsante è pronto", /Metti da parte/.test(await popup.text("#save")));
  check("la secondaria mostra quanti link ci sono", (await popup.text("#panelCount")) === "");

  await popup.setScheme("light");
  await sleep(150);
  await popup.screenshot(path.join(SHOTS, "popup-chiaro.png"));
  await popup.setScheme("dark");

  await popup.evaluate(`
    (() => {
      const note = document.getElementById("note");
      note.value = "nota di prova";
      note.dispatchEvent(new Event("input", { bubbles: true }));
      document.getElementById("save").click();
      return true;
    })()
  `);

  const savedShown = await popup.waitFor("!document.getElementById('done').hidden", 10000);
  check("la conferma compare dopo il salvataggio", savedShown, await popup.text("#doneText"));
  check(
    "il modulo sparisce dopo il salvataggio",
    await popup.evaluate(`getComputedStyle(document.getElementById("form")).display === "none"`)
  );
  check(
    "la nota non resta a schermo",
    await popup.evaluate(`getComputedStyle(document.getElementById("target")).display === "none"`)
  );
  await popup.screenshot(path.join(SHOTS, "popup-salvato.png"));

  let stored = await worker.evaluate(async () => chrome.storage.sync.get(null));
  let entries = Object.entries(stored).filter(([k]) => k.startsWith("item:"));
  check("un link salvato in chrome.storage.sync", entries.length === 1, `${entries.length} voci`);

  let saved = entries[0]?.[1];
  check("URL corretto", saved?.url === `http://127.0.0.1:${port}/a`, saved?.url);
  check("titolo letto dalla pagina", /Prima pagina/.test(saved?.title || ""), saved?.title);
  check("sito registrabile", saved?.site === "127.0.0.1", saved?.site);
  check("nota conservata", saved?.note === "nota di prova", saved?.note);

  const thumbCount = await worker.evaluate(
    () =>
      new Promise((resolve) => {
        const req = indexedDB.open("da-parte", 1);
        req.onupgradeneeded = () => {
          if (!req.result.objectStoreNames.contains("thumbs")) req.result.createObjectStore("thumbs");
        };
        req.onsuccess = () => {
          const count = req.result.transaction("thumbs", "readonly").objectStore("thumbs").count();
          count.onsuccess = () => resolve(count.result);
          count.onerror = () => resolve(-1);
        };
        req.onerror = () => resolve(-1);
      })
  );
  check("miniatura salvata in IndexedDB", thumbCount >= 1, `${thumbCount} miniature`);
  await popup.close();

  /* --------------------- Secondo sito e doppio salvataggio ------------------ */

  const pageB = await context.newPage();
  await pageB.goto(`http://localhost:${port}/b`, { waitUntil: "domcontentloaded" });
  await pageB.bringToFront();

  popup = await openPopup();
  if (popup) {
    await popup.evaluate(`document.getElementById("save").click(); true`);
    const done = await popup.waitFor("!document.getElementById('done').hidden", 10000);
    check("secondo salvataggio confermato", done, await popup.text("#doneText"));
    await popup.close();
  }

  stored = await worker.evaluate(async () => chrome.storage.sync.get(null));
  entries = Object.entries(stored).filter(([k]) => k.startsWith("item:"));
  check("due siti, due link", entries.length === 2, `${entries.length} voci`);
  check(
    "i due siti restano separati",
    new Set(entries.map(([, v]) => v.site)).size === 2,
    entries.map(([, v]) => v.site).join(", ")
  );

  /* ------------------------------- Duplicato ------------------------------- */

  await pageA.bringToFront();
  const before = entries.find(([, v]) => v.site === "127.0.0.1")?.[1]?.savedAt;
  await sleep(20);

  popup = await openPopup();
  if (popup) {
    check("il popup riconosce un link già salvato", /Sposta in cima/.test(await popup.text("#save")));
    check("la secondaria conta i link salvati", (await popup.text("#panelCount")) === "2");
    await popup.evaluate(`document.getElementById("save").click(); true`);
    await popup.waitFor("!document.getElementById('done').hidden", 10000);
    await popup.close();
  }

  stored = await worker.evaluate(async () => chrome.storage.sync.get(null));
  entries = Object.entries(stored).filter(([k]) => k.startsWith("item:"));
  const again = entries.find(([, v]) => v.site === "127.0.0.1")?.[1];
  check("nessun duplicato creato", entries.length === 2, `${entries.length} voci`);
  check("il link esistente è tornato in cima", again?.savedAt > before, `${before} -> ${again?.savedAt}`);

  /* --------------------------- Pagina del browser -------------------------- */

  const settings = await context.newPage();
  await settings.goto("chrome://settings/");
  await settings.bringToFront();

  popup = await openPopup();
  if (popup) {
    check(
      "pagina del browser: il blocco è spiegato",
      await popup.waitFor("!document.getElementById('blocked').hidden", 5000)
    );
    check(
      "pagina del browser: nessun pulsante di salvataggio",
      await popup.evaluate(`getComputedStyle(document.getElementById("form")).display === "none"`)
    );
    await popup.screenshot(path.join(SHOTS, "popup-pagina-browser.png"));
    await popup.close();
  }
  await settings.close();

  /* --------------------------------- Pannello ------------------------------ */

  const panel = await context.newPage();
  await panel.setViewportSize({ width: 400, height: 820 });
  const panelErrors = [];
  panel.on("pageerror", (e) => panelErrors.push(String(e)));
  await panel.goto(`chrome-extension://${extensionId}/panel/panel.html`);
  await panel.waitForSelector(".group", { timeout: 8000 });
  await sleep(500);

  const summary = await panel.evaluate(() => ({
    groups: [...document.querySelectorAll(".gname")].map((el) => el.textContent),
    items: document.querySelectorAll(".item").length,
    thumbs: document.querySelectorAll(".thumb.has img").length,
    loadedThumbs: [...document.querySelectorAll(".thumb img")].filter((img) => img.naturalWidth > 0).length,
    count: document.getElementById("count").textContent,
    quota: document.getElementById("quota").textContent,
    notes: [...document.querySelectorAll(".inote")].map((el) => el.textContent)
  }));

  check("pannello: due gruppi", summary.groups.length === 2, summary.groups.join(" | "));
  check("pannello: due righe", summary.items === 2, String(summary.items));
  check("pannello: miniature caricate", summary.loadedThumbs >= 1, `${summary.loadedThumbs}/${summary.items}`);
  check("pannello: conteggio", summary.count === "2", summary.count);
  check("pannello: nota visibile", summary.notes.includes("nota di prova"), summary.notes.join(" | "));
  check("pannello: quota leggibile", /\d+ link/.test(summary.quota), summary.quota);
  check("pannello: nessun errore JS", panelErrors.length === 0, panelErrors.join(" | "));
  check(
    "pannello: toast nascosto a riposo",
    await panel.evaluate(`getComputedStyle(document.getElementById("toast")).display === "none"`)
  );
  check(
    "pannello: la miniatura riempie il riquadro",
    await panel.evaluate(() => {
      const img = document.querySelector(".thumb.has img");
      if (!img) return false;
      const box = img.getBoundingClientRect();
      const frame = img.closest(".thumb").getBoundingClientRect();
      return Math.abs(box.width - (frame.width - 2)) < 2 && Math.abs(box.height - (frame.height - 2)) < 2;
    })
  );
  await panel.screenshot({ path: path.join(SHOTS, "pannello.png") });

  await panel.emulateMedia({ colorScheme: "dark" });
  await sleep(250);
  await panel.screenshot({ path: path.join(SHOTS, "pannello-scuro.png") });
  await panel.emulateMedia({ colorScheme: "light" });

  /* -------------------------------- Ricerca -------------------------------- */

  await panel.fill("#q", "seconda");
  await sleep(350);
  const filtered = await panel.evaluate(() => ({
    items: document.querySelectorAll(".item").length,
    count: document.getElementById("count").textContent
  }));
  check("la ricerca filtra", filtered.items === 1 && filtered.count === "1/2", `${filtered.items} · ${filtered.count}`);

  await panel.fill("#q", "zzz-niente");
  await sleep(350);
  check("stato vuoto della ricerca", await panel.evaluate(() => !document.getElementById("empty").hidden));

  await panel.click("#clearQ");
  await sleep(300);

  /* --------------------------- Gruppi e ordinamento ------------------------ */

  await panel.click(".group .gtoggle");
  await sleep(200);
  check("il gruppo si chiude", await panel.evaluate(() => document.querySelector(".group").classList.contains("collapsed")));
  await panel.click(".group .gtoggle");
  await sleep(150);

  await panel.click("#sort");
  await sleep(250);
  check("ordinamento alfabetico", (await panel.textContent("#sort")) === "A–Z");
  await panel.click("#sort");

  /* -------------------------------- Elimina -------------------------------- */

  await panel.hover(".item");
  await panel.click('.item [data-act="del"]');
  await sleep(600);
  check(
    "eliminazione dal pannello",
    (await panel.evaluate(() => document.querySelectorAll(".item").length)) === 1
  );
  check(
    "eliminazione propagata a sync",
    (await worker.evaluate(async () => Object.keys(await chrome.storage.sync.get(null)).filter((k) => k.startsWith("item:")).length)) === 1
  );

  await panel.click("#toastAct");
  await sleep(800);
  check(
    "annulla ripristina il link",
    (await panel.evaluate(() => document.querySelectorAll(".item").length)) === 2
  );

  /* --------------------------------- Export -------------------------------- */

  const download = panel.waitForEvent("download", { timeout: 5000 }).catch(() => null);
  await panel.click("#menuBtn");
  await panel.click("#exp");
  const file = await download;
  let exportedPath = null;
  if (file) {
    exportedPath = await file.path();
    const payload = JSON.parse(fs.readFileSync(exportedPath, "utf8"));
    check("export JSON con due link", payload.items?.length === 2, `${payload.items?.length} link`);
    check(
      "export con miniature incorporate",
      Object.values(payload.thumbs || {}).filter((v) => String(v).startsWith("data:image")).length >= 1
    );
  } else {
    check("export JSON", false, "download non intercettato");
  }

  /* -------------------------------- Import --------------------------------- */

  if (exportedPath) {
    await panel.hover(".item");
    await panel.click('.item [data-act="del"]');
    await sleep(600);
    check("un link eliminato prima dell'import", (await panel.evaluate(() => document.querySelectorAll(".item").length)) === 1);

    await panel.setInputFiles("#file", exportedPath);
    await sleep(1200);
    const afterImport = await panel.evaluate(() => ({
      items: document.querySelectorAll(".item").length,
      thumbs: document.querySelectorAll(".thumb.has img").length
    }));
    check("import riporta il link mancante", afterImport.items === 2, `${afterImport.items} righe`);
    check("import riporta anche la miniatura", afterImport.thumbs === 2, `${afterImport.thumbs} miniature`);
  }

  /* --------------------------- Il pannello si apre -------------------------- */

  await panel.close();
  await pageA.bringToFront();
  const panelTargets = async () =>
    (await cdp.targets()).filter((t) => t.url.includes("/panel/panel.html")).length;

  const beforePanel = await panelTargets();
  popup = await openPopup();
  let openedFromPopup = false;
  if (popup) {
    await popup.clickSelector("#panelRow");
    for (let i = 0; i < 50 && !openedFromPopup; i++) {
      await sleep(100);
      openedFromPopup = (await panelTargets()) > beforePanel;
    }
  }
  check("il pannello si apre dal pulsante del popup", openedFromPopup, `${beforePanel} -> ${await panelTargets()}`);

  check("nessun errore JS nelle pagine", pageErrors.length === 0, pageErrors.join(" | "));

  await cdp.close();
  await context.close();
  server.close();
  clearTimeout(watchdog);

  console.log(failures === 0 ? "\nTutto verde. Schermate in dev/shots/" : `\n${failures} controlli falliti.`);
  process.exitCode = failures === 0 ? 0 : 1;
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
