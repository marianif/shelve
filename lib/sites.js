// Normalizzazione del dominio: un sito = un dominio registrabile.
// "docs.github.com" e "github.com" finiscono entrambi sotto "github.com".
// La lista qui sotto copre i suffissi a due livelli più comuni; il resto
// ricade sulla regola "ultime due etichette".

const TWO_LEVEL = new Set([
  // Regno Unito
  "ac.uk", "co.uk", "gov.uk", "ltd.uk", "me.uk", "net.uk", "nhs.uk",
  "org.uk", "plc.uk", "police.uk", "sch.uk",
  // Oceania
  "com.au", "net.au", "org.au", "edu.au", "gov.au", "id.au", "asn.au",
  "co.nz", "net.nz", "org.nz", "govt.nz", "ac.nz", "school.nz",
  // Asia orientale
  "co.jp", "or.jp", "ne.jp", "ac.jp", "go.jp",
  "co.kr", "or.kr", "ne.kr",
  "com.cn", "net.cn", "org.cn", "gov.cn", "edu.cn",
  "com.hk", "org.hk", "edu.hk", "gov.hk",
  "com.tw", "org.tw", "edu.tw", "gov.tw",
  "com.sg", "org.sg", "edu.sg", "gov.sg",
  "com.my", "org.my", "edu.my", "gov.my",
  "com.ph", "org.ph", "gov.ph",
  "com.vn", "edu.vn", "gov.vn",
  // Asia meridionale e Golfo
  "co.in", "net.in", "org.in", "gen.in", "firm.in", "ac.in", "gov.in",
  "com.pk", "org.pk", "gov.pk",
  "com.bd", "org.bd", "gov.bd",
  "com.np", "org.np", "gov.np",
  "com.lk", "org.lk", "gov.lk",
  "co.ae", "ac.ae", "gov.ae",
  "com.qa", "com.kw", "com.bh", "com.om", "com.jo", "com.lb",
  "com.sa", "org.sa", "gov.sa",
  "co.il", "org.il", "ac.il", "gov.il",
  "com.tr", "org.tr", "edu.tr", "gov.tr",
  // Europa continentale
  "com.de", "com.es", "com.it", "gov.it", "edu.it", "org.it",
  "com.pl", "net.pl", "org.pl", "gov.pl",
  "com.fr", "asso.fr", "gouv.fr", "com.pt", "com.gr", "com.ro",
  "com.ua", "org.ua", "gov.ua", "co.at", "or.at", "co.hu",
  // Africa
  "co.za", "org.za", "net.za", "gov.za",
  "co.ke", "or.ke", "go.ke",
  "com.ng", "org.ng", "gov.ng",
  "com.eg", "org.eg", "gov.eg",
  // America Latina
  "com.br", "net.br", "org.br", "gov.br", "edu.br",
  "com.mx", "org.mx", "gob.mx", "edu.mx",
  "com.ar", "org.ar", "gov.ar", "gob.ar", "edu.ar",
  "com.co", "org.co", "gov.co", "edu.co",
  "com.pe", "org.pe", "gob.pe", "edu.pe",
  "com.cl", "org.cl", "gob.cl", "edu.cl",
  "com.ve", "org.ve", "gob.ve",
  "com.ec", "org.ec", "gob.ec",
  "com.uy", "org.uy", "gub.uy",
  "com.bo", "org.bo", "gob.bo",
  "com.py", "org.py", "gov.py",
  "com.do", "org.do", "gob.do",
  "com.gt", "org.gt", "gob.gt",
  "com.pa", "org.pa", "gob.pa",
  "com.sv", "org.sv", "gob.sv",
  "com.hn", "org.hn", "gob.hn",
  "com.ni", "org.ni", "gob.ni",
  "co.cr", "or.cr", "go.cr",
  "com.pr", "org.pr", "gov.pr"
]);

/** Dominio registrabile a partire da un hostname. */
export function registrableDomain(hostname) {
  const host = String(hostname || "").replace(/\.$/, "").toLowerCase();
  if (!host) return "";

  // localhost, indirizzi IP, IPv6
  if (host === "localhost" || /^\d+(\.\d+){3}$/.test(host) || host.includes(":")) return host;

  const parts = host.split(".");
  if (parts.length <= 2) return host;

  const lastTwo = parts.slice(-2).join(".");
  if (TWO_LEVEL.has(lastTwo)) return parts.slice(-3).join(".");
  return lastTwo;
}

/** Il sito a cui appartiene un URL: la chiave di raggruppamento della libreria. */
export function siteOf(rawUrl) {
  let u;
  try {
    u = new URL(rawUrl);
  } catch {
    return "senza dominio";
  }

  if (u.protocol === "file:") return "file locali";
  if (u.protocol === "http:" || u.protocol === "https:") {
    return registrableDomain(u.hostname) || u.hostname || "senza dominio";
  }
  if (u.protocol === "chrome:" || u.protocol === "chrome-extension:" || u.protocol === "edge:" || u.protocol === "about:") {
    return "browser";
  }
  return u.protocol.replace(":", "") || "altro";
}

/** Hostname ripulito dal "www.", per mostrarlo sotto il titolo. */
export function hostOf(rawUrl) {
  try {
    return new URL(rawUrl).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

/** Si può mettere da parte solo una pagina vera, non l'interfaccia del browser. */
export function isSavable(rawUrl) {
  if (!rawUrl) return false;
  return /^(https?|file):/i.test(rawUrl);
}

/**
 * Chiave di confronto per i duplicati: stesso documento anche con
 * un'ancora diversa. Il resto dell'URL resta intatto.
 */
export function dedupeKey(rawUrl) {
  try {
    const u = new URL(rawUrl);
    u.hash = "";
    return u.toString();
  } catch {
    return String(rawUrl || "");
  }
}
