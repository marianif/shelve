# Shelve

Estensione Chromium (Chrome, Brave, Edge) che mette da parte la tab che stai
guardando e la ritrova in un pannello laterale, raggruppata per sito.

*Set the current tab aside and find it again in a side panel, grouped by site — a Chromium MV3 extension for Chrome, Brave and Edge.*

Manifest V3, nessuna dipendenza, nessun bundler, nessun server.

## Installare

1. Apri `chrome://extensions` (su Brave: `brave://extensions`)
2. Attiva **Modalità sviluppatore** in alto a destra
3. **Carica estensione non pacchettizzata** e scegli questa cartella
4. Fissa l'icona nella barra degli strumenti (puzzle → spillo su *Shelve*)

Se avevi già la versione precedente caricata, basta ricaricare l'estensione:
il nome interno del magazzino resta `da-parte`, quindi i link salvati restano.

## Usare

| Azione | Come |
| --- | --- |
| Mettere da parte la tab corrente | Clic sull'icona, eventuale nota, **Metti da parte** |
| Salvare senza aprire niente | `Cmd+Shift+Y` (`Ctrl+Shift+Y` su Windows/Linux) |
| Salvare dal menu contestuale | Tasto destro sulla pagina → *Metti da parte questa pagina* |
| Aprire la libreria | **Apri il pannello** in fondo al popup |
| Cercare | Campo di ricerca nel pannello (titolo, URL, sito, nota) |
| Aprire tutte le tab di un sito | *Apri tutte* sull'intestazione del gruppo |
| Eliminare | Icona cestino sulla riga, con **Annulla** per 6 secondi |
| Esportare / importare | ⋯ in alto a destra nel pannello |

Il salvataggio è idempotente: se l'URL è già dentro, la voce torna in cima
invece di duplicarsi (il confronto ignora l'ancora `#...`).

## Dove stanno i dati

- **Link, titolo, sito, data, nota** → `chrome.storage.sync`, quindi seguono
  l'account del browser su tutti i computer dove la sincronizzazione è attiva.
- **Miniature** → IndexedDB locale, perché non entrano nei limiti della
  sincronizzazione.

Il limite vero di `chrome.storage.sync` è **100 KB totali e 8 KB per voce**:
con URL, titolo e data si arriva a **300–400 link**, e le note riducono il
margine. Il pannello mostra lo spazio usato in basso; quando si avvicina al
tetto, esporta e libera qualcosa. Le miniature non viaggiano: su un altro
computer i link ci sono, le anteprime no (si vede la favicon).

Su Brave la sincronizzazione delle estensioni non è collegata a Brave Sync:
`storage.sync` funziona come magazzino con gli stessi limiti, ma resta su quel
computer. In quel caso l'export JSON è il modo per spostare la libreria.

## Cosa non fa, per scelta

- Non legge il contenuto delle pagine e non chiede permessi sui siti: prende
  solo URL, titolo e uno screenshot del viewport. Se lo screenshot non è
  possibile (PDF, pagine del browser, finestra non a fuoco) resta la favicon.
- Niente raccolte manuali: il raggruppamento è per dominio registrabile, quindi
  `docs.github.com` e `github.com` stanno insieme. Lo schema lascia spazio per
  aggiungerle senza migrazioni.
- Niente lettore integrato: il pannello apre i link in una tab.

## Prossimi passi

- **Compatibilità con OpenAI e Claude** (requisito segnato il 23 dic 2026):
  Shelve dovrà essere compatibile anche con i modelli OpenAI e Anthropic Claude.
  Ambito e comportamento (quale funzione dell'estensione li usa) saranno definiti
  in una spec dedicata; al momento il codice non chiama nessun LLM.
- **Chrome Web Store**: pubblicazione rimandata in attesa dell'account
  sviluppatore.

## Prova automatica

```sh
node dev/smoke.cjs          # oppure: npm test
```

Apre un Chromium con l'estensione caricata, guida il popup vero via DevTools
Protocol, salva due pagine su due siti, verifica sync, miniature, duplicati,
ricerca, gruppi, eliminazione con annulla, export, import e l'apertura del
pannello da un clic vero. Le schermate finiscono in `dev/shots/`.

Il test carica una copia con `tabs` e `<all_urls>` in più: in headless non
esiste il clic che concede `activeTab`, quindi il popup non vedrebbe l'URL.
La build vera resta con i soli permessi `activeTab`, `storage`, `sidePanel`,
`favicon`, `contextMenus`.

## Struttura

```
manifest.json
background.js        service worker: salvataggio, screenshot, scorciatoia, menu
lib/store.js         link su storage.sync, miniature su IndexedDB, export/import
lib/sites.js         dominio registrabile (docs.github.com -> github.com)
lib/ui.js            favicon locale, date in italiano, quota
popup/               popup di salvataggio
panel/               pannello laterale: gruppi, ricerca, azioni
assets/icons/        icone generate da scripts/make-icons.mjs
dev/smoke.cjs        prova end-to-end in Chromium
```

Le icone si rigenerano con `node scripts/make-icons.mjs`.

## Interfaccia

Solo carta e inchiostro: nessun colore di marca. Il colore in pagina lo
portano le favicon e le miniature. L'azione primaria è un blocco pieno
(inchiostro su chiaro, carta su scuro), la secondaria è un fantasma con bordo.

## Licenza

MIT — Copyright (c) 2026 Federica Mariani. Vedi [LICENSE](LICENSE).
