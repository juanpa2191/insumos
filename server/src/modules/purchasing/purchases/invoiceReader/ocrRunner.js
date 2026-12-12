// Maneja el proceso del lector de facturas (DESGLOSE_LECTURA_FOTO, tarea 2): uno solo, creado al primer
// uso y cerrado tras 10 minutos sin uso para liberar memoria. Una foto a la vez: si está ocupado, 503.
// Si la lectura pasa del tiempo máximo, se termina el proceso y se responde 503. El servidor no se cae
// si el lector falla.
import { fork } from "child_process";
import { availableParallelism } from "os";
import { fileURLToPath } from "url";
import { httpError } from "../../../../common/utils/httpError.utils.js";
import { logger } from "../../../../common/configs/logger.config.js";

const WORKER = fileURLToPath(new URL("./ocrWorker.js", import.meta.url));
const TIMEOUT_MS = 120_000;
const IDLE_MS = 10 * 60_000;
const THREADS = Math.min(4, availableParallelism());

export const OCR_MESSAGES = Object.freeze({
  busy: "El lector está leyendo otra factura. Intenta de nuevo en un momento.",
  timeout: "La lectura tardó demasiado. Intenta con una foto más nítida o más cerca.",
  image: "No se pudo abrir la foto. Toma otra en JPG o PNG.",
  failed: "No se pudo leer la factura. Intenta de nuevo.",
});

let child = null;
let busy = false;
let idleTimer = null;
let sequence = 0;

const start = () => {
  child = fork(WORKER, [], {
    serialization: "advanced",
    env: { ...process.env, OCR_THREADS: String(THREADS) },
    stdio: ["ignore", "inherit", "inherit", "ipc"],
  });
  const current = child;
  current.on("exit", () => {
    if (child === current) child = null;
  });
  current.on("error", (err) => logger.error("Lector de facturas: el proceso falló.", { message: err.message }));
  return current;
};

const stop = () => {
  if (child) child.kill();
  child = null;
};

const scheduleIdleStop = () => {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(stop, IDLE_MS);
  idleTimer.unref();
};

/**
 * Lee una foto en el proceso del lector.
 * @param {Buffer} buffer  JPG o PNG ya validado.
 * @param {object[]|null} [previousColumns]  Columnas de la página anterior.
 * @returns {Promise<{ rows: object[], columns: object[], sum: boolean, items: number|null, found: boolean, lines: string[], rotation: number }>}
 */
export const readInvoicePhoto = (buffer, previousColumns = null) => {
  if (busy) return Promise.reject(httpError(503, OCR_MESSAGES.busy));
  busy = true;
  clearTimeout(idleTimer);
  const current = child ?? start();
  sequence += 1;
  const id = sequence;
  return new Promise((resolve, reject) => {
    let timer = null;
    const finish = () => {
      clearTimeout(timer);
      current.off("message", onMessage);
      current.off("exit", onExit);
      busy = false;
      scheduleIdleStop();
    };
    const onMessage = (message) => {
      if (message?.id !== id) return;
      finish();
      if (message.ok) return resolve(message.result);
      if (message.kind === "image") return reject(httpError(400, OCR_MESSAGES.image));
      logger.error("Lector de facturas: error al leer.", { message: message.message });
      return reject(httpError(503, OCR_MESSAGES.failed));
    };
    const onExit = (code) => {
      finish();
      logger.error("Lector de facturas: el proceso terminó durante una lectura.", { code });
      reject(httpError(503, OCR_MESSAGES.failed));
    };
    timer = setTimeout(() => {
      finish();
      if (child === current) child = null;
      current.kill();
      reject(httpError(503, OCR_MESSAGES.timeout));
    }, TIMEOUT_MS);
    current.on("message", onMessage);
    current.on("exit", onExit);
    current.send({ id, buffer, previousColumns });
  });
};
