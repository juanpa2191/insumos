// Proceso aparte del lector de facturas (DESGLOSE_LECTURA_FOTO, tarea 2). Lo arranca ocrRunner.js con
// fork: recibe una foto, la lee, arma los renglones, vuelve a leer las cantidades que faltaron y
// devuelve el resultado. Los modelos se cargan una vez y quedan en memoria mientras el proceso vive.
import { init, readCells, readPhoto } from "./ocrEngine.js";
import { parseInvoice, readNumber } from "./invoiceParse.js";

const threads = Number.parseInt(process.env.OCR_THREADS ?? "4", 10) || 4;

/** Vuelve a leer la cantidad de los renglones que no la trajeron: dos recortes por celda, el de mejor puntaje. */
const rereadQuantities = async (reading, need) => {
  const cells = need.flatMap((c) => [c, { ...c, h: c.h * 0.7 }]);
  const texts = await readCells(reading.image, cells);
  const fix = {};
  need.forEach((c, i) => {
    const best = [texts[2 * i], texts[2 * i + 1]].filter((x) => readNumber(x.text) > 0).sort((a, b) => b.score - a.score)[0];
    if (best && best.score > 0.6) fix[c.y] = best.text;
  });
  return fix;
};

const read = async ({ buffer, previousColumns }) => {
  await init(threads);
  let reading;
  try {
    reading = await readPhoto(Buffer.from(buffer));
  } catch {
    return { ok: false, kind: "image" };
  }
  let parsed = parseInvoice(reading, {}, previousColumns);
  if (parsed.need.length) parsed = parseInvoice(reading, await rereadQuantities(reading, parsed.need), previousColumns);
  return { ok: true, result: { ...parsed, need: undefined, rotation: reading.q } };
};

process.on("message", async (message) => {
  try {
    process.send({ id: message.id, ...(await read(message)) });
  } catch (err) {
    process.send({ id: message.id, ok: false, kind: "error", message: err?.message ?? String(err) });
  }
});

// Si el servidor se cierra, este proceso también.
process.on("disconnect", () => process.exit(0));
