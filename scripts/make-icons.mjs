// Genera le icone PNG dell'estensione senza dipendenze.
// Segno: quadrato arrotondato inchiostro con un segnalibro color carta.
// Uso: node scripts/make-icons.mjs

import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, "..", "assets", "icons");

const INK = [0x11, 0x11, 0x10];
const PAPER = [0xfa, 0xfa, 0xf9];
const SIZES = [16, 32, 48, 128];
const SS = 4; // supersampling

/* ------------------------------ Geometria -------------------------------- */

function inRoundedRect(x, y, x0, y0, x1, y1, r) {
  if (x < x0 || x > x1 || y < y0 || y > y1) return false;
  const dx = Math.max(x0 + r - x, 0, x - (x1 - r));
  const dy = Math.max(y0 + r - y, 0, y - (y1 - r));
  return dx * dx + dy * dy <= r * r;
}

function inPolygon(x, y, points) {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [xi, yi] = points[i];
    const [xj, yj] = points[j];
    const hit = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;
    if (hit) inside = !inside;
  }
  return inside;
}

/* Segnalibro: rettangolo con tacca a V in fondo. */
const BOOKMARK = [
  [0.335, 0.195],
  [0.665, 0.195],
  [0.665, 0.755],
  [0.5, 0.615],
  [0.335, 0.755]
];

/* -------------------------------- Raster --------------------------------- */

function rasterize(size) {
  const n = size * SS;
  const px = new Uint8ClampedArray(size * size * 4);
  const inset = 0.015;
  const radius = 0.225;

  for (let oy = 0; oy < size; oy++) {
    for (let ox = 0; ox < size; ox++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;

      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const x = (ox * SS + sx + 0.5) / n;
          const y = (oy * SS + sy + 0.5) / n;

          if (!inRoundedRect(x, y, inset, inset, 1 - inset, 1 - inset, radius)) continue;

          if (inPolygon(x, y, BOOKMARK)) {
            r += PAPER[0];
            g += PAPER[1];
            b += PAPER[2];
          } else {
            r += INK[0];
            g += INK[1];
            b += INK[2];
          }
          a += 255;
        }
      }

      const total = SS * SS;
      const alpha = a / total;
      const i = (oy * size + ox) * 4;
      // media pesata su alfa per non sporcare i bordi
      px[i] = alpha ? r / (a / 255) : 0;
      px[i + 1] = alpha ? g / (a / 255) : 0;
      px[i + 2] = alpha ? b / (a / 255) : 0;
      px[i + 3] = alpha;
    }
  }
  return px;
}

/* --------------------------------- PNG ----------------------------------- */

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[i] = c;
  }
  return table;
})();

function crc32(buffer) {
  let c = 0xffffffff;
  for (let i = 0; i < buffer.length; i++) c = CRC_TABLE[(c ^ buffer[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

function encodePng(size, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = size * 4;
  const raw = Buffer.alloc((stride + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (stride + 1)] = 0; // filtro: nessuno
    Buffer.from(rgba.buffer, y * stride, stride).copy(raw, y * (stride + 1) + 1);
  }

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0))
  ]);
}

/* --------------------------------- Main ---------------------------------- */

mkdirSync(OUT, { recursive: true });

for (const size of SIZES) {
  const rgba = rasterize(size);
  const file = join(OUT, `icon${size}.png`);
  writeFileSync(file, encodePng(size, rgba));
  console.log(`icon${size}.png`);
}
