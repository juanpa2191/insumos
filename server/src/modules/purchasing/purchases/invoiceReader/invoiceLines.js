// Del texto leído en la foto a líneas de la factura (DESGLOSE_LECTURA_FOTO, tarea 3). Corrige la
// inclinación y la perspectiva de la hoja con las cajas anchas (que casi siempre son texto horizontal) y
// agrupa las cajas que quedan a la misma altura. Funciones puras: no leen la foto.

/** Resuelve A·x = b por eliminación gaussiana con pivoteo parcial (sistemas de 4×4). */
const solve = (A, b) => {
  const n = b.length;
  for (let i = 0; i < n; i++) {
    let pivot = i;
    for (let j = i; j < n; j++) if (Math.abs(A[j][i]) > Math.abs(A[pivot][i])) pivot = j;
    [A[i], A[pivot]] = [A[pivot], A[i]];
    [b[i], b[pivot]] = [b[pivot], b[i]];
    for (let j = i + 1; j < n; j++) {
      const f = A[j][i] / A[i][i];
      for (let k = i; k < n; k++) A[j][k] -= f * A[i][k];
      b[j] -= f * b[i];
    }
  }
  for (let i = n - 1; i >= 0; i--) {
    for (let k = i + 1; k < n; k++) b[i] -= A[i][k] * b[k];
    b[i] /= A[i][i];
  }
  return b;
};

/** Ángulo de la hoja en (x, y): modelo cuadrático ajustado con las cajas anchas. */
const fitSlope = (wide, W, H) => {
  const sorted = wide.map((b) => b.t).sort((a, b) => a - b);
  const median = sorted[wide.length >> 1] || 0;
  let sample = wide.filter((b) => Math.abs(b.t - median) < 0.06);
  let k = [median, 0, 0, 0];
  for (let it = 0; it < 3 && sample.length > 8; it++) {
    const A = [0, 1, 2, 3].map(() => [0, 0, 0, 0]);
    const v = [0, 0, 0, 0];
    for (const b of sample) {
      const X = b.cx / W - 0.5;
      const f = [1, X, b.cy / H - 0.5, X * X];
      for (let i = 0; i < 4; i++) {
        v[i] += b.w * f[i] * b.t;
        for (let j = 0; j < 4; j++) A[i][j] += b.w * f[i] * f[j];
      }
    }
    for (let i = 1; i < 4; i++) A[i][i] += 2e-3 * A[0][0];
    k = solve(A, v);
    const coef = k;
    sample = sample.filter((b) => {
      const X = b.cx / W - 0.5;
      return Math.abs(b.t - (coef[0] + coef[1] * X + coef[2] * (b.cy / H - 0.5) + coef[3] * X * X)) < 0.02;
    });
  }
  return k;
};

/**
 * Cajas del lector → piezas de texto con su altura corregida (`y`), sus bordes (`x0`, `x1`) y la posición
 * de cada carácter (`ch`), ordenadas de arriba abajo. `inv` devuelve, para una posición corregida, la
 * posición y el ángulo en la foto (para volver a leer una celda).
 * @param {{ w: number, h: number, boxes: object[] }} reading
 */
export const prepare = (reading) => {
  const W = reading.w;
  const H = reading.h;
  const wide = reading.boxes.filter((b) => b.w > b.h * 3 && Math.abs(b.t) < 0.35);
  const k = fitSlope(wide, W, H);
  const corrected = (x, y) => {
    let z = y;
    for (let i = 0; i < 2; i++) {
      const u = x / W - 0.5;
      z = y - W * (k[0] * u + (k[1] * u * u) / 2 + k[2] * (z / H - 0.5) * u + (k[3] * u * u * u) / 3);
    }
    return z;
  };
  const pieces = reading.boxes.map((b) => {
    const c = Math.cos(b.t);
    const x0 = b.cx - (b.w / 2) * c;
    return {
      t: b.text.trim(),
      x0,
      x1: x0 + b.w * c,
      cx: b.cx,
      y: corrected(b.cx, b.cy),
      h: b.h,
      s: b.score,
      ch: b.ch.map(([q, f]) => [q, x0 + b.w * c * f]),
    };
  });
  const sorted = pieces.sort((a, b) => a.y - b.y);
  sorted.inv = (x, y) => {
    let z = y;
    for (let i = 0; i < 6; i++) z += y - corrected(x, z);
    const u = x / W - 0.5;
    return { cy: z, t: k[0] + k[1] * u + k[2] * (z / H - 0.5) + k[3] * u * u };
  };
  return sorted;
};

/** Agrupa las piezas en líneas por altura; cada línea, de izquierda a derecha. */
export const group = (pieces) => {
  const lines = [];
  for (const t of pieces) {
    const line = lines.find((l) => Math.abs(l.y - t.y) < Math.min(l.h, t.h) * 0.42);
    if (line) {
      line.t.push(t);
      line.y = line.t.reduce((a, x) => a + x.y, 0) / line.t.length;
    } else {
      lines.push({ y: t.y, h: t.h, t: [t] });
    }
  }
  for (const l of lines) l.t.sort((a, b) => a.x0 - b.x0);
  return lines.sort((a, b) => a.y - b.y);
};
