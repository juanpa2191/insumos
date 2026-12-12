// Lector de texto de la foto de la factura, dentro del servidor y sin servicios externos (DEC-044;
// SPEC_LECTURA_FACTURAS, etapa 0). Dos modelos PaddleOCR en ONNX: uno encuentra los textos (detección) y
// otro los lee (reconocimiento, alfabeto latino). Gira la hoja sola (de lado o de cabeza). Corre solo
// dentro del hilo del lector (ocrWorker.js): el cálculo es pesado y no debe frenar el resto del servidor.
import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import ort from "onnxruntime-node";
import sharp from "sharp";

const MODELS = fileURLToPath(new URL("./models/", import.meta.url));
// Lado mayor al que se reduce la foto: el que se midió en la etapa 0.
const SIDE = 1920;
const LINE_HEIGHT = 48;
const BATCH = 6;

const dictionary = ["", ...readFileSync(`${MODELS}dict.txt`, "utf8").replace(/\r?\n$/, "").split(/\r?\n/), " "];

let detector;
let recognizer;

/** Carga los modelos una sola vez por hilo. */
export const init = async (threads = 4) => {
  const options = { intraOpNumThreads: threads, enableCpuMemArena: false, enableMemPattern: false };
  detector ??= await ort.InferenceSession.create(`${MODELS}det.onnx`, options);
  recognizer ??= await ort.InferenceSession.create(`${MODELS}rec.onnx`, options);
};

/** La foto reducida, ya derecha según su EXIF, en RGB. */
const loadImage = async (buffer) => {
  const r = await sharp(buffer, { limitInputPixels: 80_000_000 })
    .rotate()
    .resize({ width: SIDE, height: SIDE, fit: "inside" })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { d: r.data, w: r.info.width, h: r.info.height };
};

/** Gira la imagen q cuartos de vuelta (1: 90° a la derecha; 2: 180°). */
const rotate = (im, q) => {
  if (!q) return im;
  const { d, w, h } = im;
  const W = q === 2 ? w : h;
  const H = q === 2 ? h : w;
  const o = Buffer.allocUnsafe(d.length);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let X;
      let Y;
      if (q === 1) [X, Y] = [h - 1 - y, x];
      else if (q === 2) [X, Y] = [w - 1 - x, h - 1 - y];
      else [X, Y] = [y, w - 1 - x];
      const a = (y * w + x) * 3;
      const b = (Y * W + X) * 3;
      o[b] = d[a];
      o[b + 1] = d[a + 1];
      o[b + 2] = d[a + 2];
    }
  }
  return { d: o, w: W, h: H };
};

const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);

/** Envolvente convexa (cadena monótona). */
const hull = (points) => {
  points.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list) => {
    const r = [];
    for (const p of list) {
      while (r.length > 1 && cross(r[r.length - 2], r[r.length - 1], p) <= 0) r.pop();
      r.push(p);
    }
    r.pop();
    return r;
  };
  return [...half(points), ...half([...points].reverse())];
};

/** Rectángulo girado de menor área que contiene los puntos: centro, lados y ángulo. */
const minRect = (points) => {
  const h = hull(points);
  let best = null;
  for (let i = 0; i < h.length; i++) {
    const a = h[i];
    const b = h[(i + 1) % h.length];
    const t = Math.atan2(b[1] - a[1], b[0] - a[0]);
    const c = Math.cos(t);
    const s = Math.sin(t);
    let x0 = 1e9;
    let x1 = -1e9;
    let y0 = 1e9;
    let y1 = -1e9;
    for (const [x, y] of h) {
      const u = x * c + y * s;
      const v = -x * s + y * c;
      x0 = Math.min(x0, u);
      x1 = Math.max(x1, u);
      y0 = Math.min(y0, v);
      y1 = Math.max(y1, v);
    }
    const w = x1 - x0;
    const H = y1 - y0;
    if (!best || w * H < best.A) {
      const u = (x0 + x1) / 2;
      const v = (y0 + y1) / 2;
      best = { A: w * H, w, h: H, t, cx: u * c - v * s, cy: u * s + v * c };
    }
  }
  return best;
};

/** Textos de la imagen: rectángulos girados (umbral 0,3; puntaje medio ≥ 0,45; agrandados como en PaddleOCR). */
const detect = async (im) => {
  const W = Math.ceil(im.w / 32) * 32;
  const H = Math.ceil(im.h / 32) * 32;
  const x = new Float32Array(3 * W * H).fill(-1);
  for (let y = 0; y < im.h; y++) {
    for (let c = 0, i = y * im.w * 3; c < im.w; c++, i += 3) {
      const j = y * W + c;
      x[j] = im.d[i + 2] / 127.5 - 1;
      x[j + W * H] = im.d[i + 1] / 127.5 - 1;
      x[j + 2 * W * H] = im.d[i] / 127.5 - 1;
    }
  }
  const p = Object.values(await detector.run({ x: new ort.Tensor("float32", x, [1, 3, H, W]) }))[0].data;
  const mask = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let c = 0; c < W; c++) {
      const j = y * W + c;
      if (p[j] > 0.3) {
        mask[j] = 1;
        if (c + 1 < W) mask[j + 1] = 1;
        if (y + 1 < H) {
          mask[j + W] = 1;
          if (c + 1 < W) mask[j + W + 1] = 1;
        }
      }
    }
  }
  const found = [];
  const stack = new Int32Array(W * H);
  for (let s = 0; s < mask.length; s++) {
    if (mask[s] !== 1) continue;
    let n = 0;
    stack[n++] = s;
    mask[s] = 2;
    let sum = 0;
    let k = 0;
    const rows = new Map();
    while (k < n) {
      const j = stack[k++];
      const X = j % W;
      const Y = (j / W) | 0;
      sum += p[j];
      const r = rows.get(Y);
      if (!r) rows.set(Y, [X, X]);
      else {
        if (X < r[0]) r[0] = X;
        if (X > r[1]) r[1] = X;
      }
      for (const q of [X ? j - 1 : -1, X + 1 < W ? j + 1 : -1, j - W, j + W]) {
        if (q >= 0 && q < mask.length && mask[q] === 1) {
          mask[q] = 2;
          stack[n++] = q;
        }
      }
    }
    if (n < 12 || sum / n < 0.45) continue;
    const points = [];
    for (const [Y, [a, z]] of rows) points.push([a, Y], [z + 1, Y], [a, Y + 1], [z + 1, Y + 1]);
    const r = minRect(points);
    if (!r) continue;
    const grow = (r.w * r.h * 1.6) / (2 * (r.w + r.h));
    r.w += 2 * grow;
    r.h += 2 * grow;
    if (Math.min(r.w, r.h) < 6) continue;
    found.push(r);
  }
  return found;
};

/** Rectángulo con el lado largo como horizontal y el ángulo en (−90°, 90°]. */
const normalize = (r) => {
  let { w, h, t } = r;
  if (h > w * 1.15) {
    [w, h] = [h, w];
    t += Math.PI / 2;
  }
  while (t > Math.PI / 2) t -= Math.PI;
  while (t <= -Math.PI / 2) t += Math.PI;
  if (r.h <= r.w * 1.15 && Math.abs(t) > Math.PI / 4) {
    [w, h] = [h, w];
    t -= Math.sign(t) * (Math.PI / 2);
  }
  return { ...r, w, h, t };
};

/** Recorte enderezado de un texto, a 48 px de alto, normalizado para el modelo (BGR, −1..1). */
const crop = (im, r) => {
  const H = LINE_HEIGHT;
  const W = Math.max(16, Math.round((H * r.w) / r.h));
  const o = new Float32Array(3 * H * W);
  const c = Math.cos(r.t);
  const s = Math.sin(r.t);
  for (let y = 0; y < H; y++) {
    const v = ((y + 0.5) / H - 0.5) * r.h;
    for (let x = 0; x < W; x++) {
      const u = ((x + 0.5) / W - 0.5) * r.w;
      let X = r.cx + u * c - v * s - 0.5;
      let Y = r.cy + u * s + v * c - 0.5;
      X = Math.min(Math.max(X, 0), im.w - 1.001);
      Y = Math.min(Math.max(Y, 0), im.h - 1.001);
      const a = X | 0;
      const b = Y | 0;
      const f = X - a;
      const g = Y - b;
      const i = (b * im.w + a) * 3;
      const k = i + im.w * 3;
      for (let q = 0; q < 3; q++) {
        const z = (im.d[i + q] * (1 - f) + im.d[i + 3 + q] * f) * (1 - g) + (im.d[k + q] * (1 - f) + im.d[k + 3 + q] * f) * g;
        o[(2 - q) * H * W + y * W + x] = z / 127.5 - 1;
      }
    }
  }
  return { o, W };
};

/** Lee cada rectángulo: texto, posición relativa de cada carácter y puntaje medio. */
const recognize = async (im, rects) => {
  const items = rects.map((r, i) => ({ i, r, ...crop(im, r) })).sort((a, b) => a.W - b.W);
  const result = [];
  for (let s = 0; s < items.length; s += BATCH) {
    const batch = items.slice(s, s + BATCH);
    const W = Math.ceil(Math.max(LINE_HEIGHT, ...batch.map((x) => x.W)) / 32) * 32;
    const x = new Float32Array(batch.length * 3 * LINE_HEIGHT * W);
    batch.forEach((it, n) => {
      for (let q = 0; q < 3; q++) {
        for (let y = 0; y < LINE_HEIGHT; y++) {
          x.set(it.o.subarray((q * LINE_HEIGHT + y) * it.W, (q * LINE_HEIGHT + y + 1) * it.W), ((n * 3 + q) * LINE_HEIGHT + y) * W);
        }
      }
    });
    const t = Object.values(await recognizer.run({ x: new ort.Tensor("float32", x, [batch.length, 3, LINE_HEIGHT, W]) }))[0];
    const [, L, C] = t.dims;
    if (C !== dictionary.length) throw new Error(`El alfabeto del lector no coincide con el modelo (${C} ≠ ${dictionary.length}).`);
    batch.forEach((it, n) => {
      let last = 0;
      let score = 0;
      const chars = [];
      for (let k = 0; k < L; k++) {
        const o = (n * L + k) * C;
        let best = 0;
        let value = -1;
        for (let c = 0; c < C; c++) {
          if (t.data[o + c] > value) {
            value = t.data[o + c];
            best = c;
          }
        }
        if (best && best !== last) {
          chars.push([dictionary[best], (((k + 0.5) / L) * W) / it.W]);
          score += value;
        }
        last = best;
      }
      result[it.i] = { text: chars.map((c) => c[0]).join(""), ch: chars, score: chars.length ? score / chars.length : 0 };
    });
  }
  return result;
};

/**
 * Lee la foto: detecta los textos, la endereza (de lado si la mayoría de las cajas largas están en
 * vertical; de cabeza si los textos se leen mejor al revés) y lee cada texto.
 * @param {Buffer} buffer  JPG o PNG.
 * @returns {Promise<{ w: number, h: number, q: number, boxes: object[], image: object }>}
 */
export const readPhoto = async (buffer) => {
  let im = await loadImage(buffer);
  let rects = (await detect(im)).map(normalize);
  const long = rects.filter((r) => r.w > r.h * 3);
  const sideways = long.filter((r) => Math.abs(r.t) > Math.PI / 4).length > long.length / 2;
  const turn = (q) => {
    const { w, h } = im;
    im = rotate(im, q);
    rects = rects.map((r) =>
      normalize({
        ...r,
        t: r.t + (q * Math.PI) / 2,
        cx: q === 1 ? h - r.cy : w - r.cx,
        cy: q === 1 ? r.cx : h - r.cy,
      })
    );
  };
  let q = 0;
  if (sideways) {
    turn(1);
    q = 1;
  }
  const sample = rects
    .filter((r) => r.w > r.h * 4 && r.w < r.h * 14)
    .sort((a, b) => b.w - a.w)
    .slice(0, 10);
  const scoreOf = async (flip) => (await recognize(im, sample.map((r) => ({ ...r, t: r.t + (flip ? Math.PI : 0) })))).reduce((a, x) => a + x.score, 0);
  if ((await scoreOf(true)) > (await scoreOf(false))) {
    turn(2);
    q += 2;
  }
  const texts = await recognize(im, rects);
  const boxes = rects.map((r, i) => ({ cx: r.cx, cy: r.cy, w: r.w, h: r.h, t: r.t, ...texts[i] })).filter((b) => b.text && b.score > 0.5);
  return { w: im.w, h: im.h, q, boxes, image: im };
};

/** Vuelve a leer recortes de la imagen ya enderezada (celdas de cantidad que no se leyeron). */
export const readCells = (image, cells) => recognize(image, cells.map((c) => ({ cx: c.cx, cy: c.cy, w: c.w, h: c.h, t: c.t })));
