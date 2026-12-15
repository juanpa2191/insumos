// Buzón de facturas por IMAP (docs/specs/SPEC_FACTURAS_CORREO.md, "Lectura del buzón"). Único archivo que
// conoce imapflow. Abre INBOX en solo lectura: nunca marca, mueve ni borra un correo. Descarga solo los
// adjuntos .xml o .zip. El registrador de imapflow va apagado: escribiría la conversación con el servidor.
import { ImapFlow } from "imapflow";
import { ENV } from "../../../common/configs/env.config.js";
import { logger } from "../../../common/configs/logger.config.js";

const CONNECT_TIMEOUT_MS = 20_000;
const SOCKET_TIMEOUT_MS = 60_000;
export const MAX_ATTACHMENTS = 10;
/** Tope por adjunto, el mismo de "Cargar factura (XML)" (DESGLOSE_LECTURA_XML). */
const MAX_FILE_BYTES = 5 * 1024 * 1024;

const FILE_NAME = /\.(xml|zip)$/i;
const FILE_TYPES = new Set(["text/xml", "application/xml", "application/zip", "application/x-zip-compressed", "application/x-zip"]);

/** Partes del correo que pueden ser una factura, también dentro de un correo reenviado como adjunto. */
export const invoiceParts = (node, found = []) => {
  if (!node) return found;
  if (node.childNodes?.length) {
    for (const child of node.childNodes) invoiceParts(child, found);
    return found;
  }
  const name = node.dispositionParameters?.filename ?? node.parameters?.name ?? "";
  // Un correo con una sola parte no trae número: su contenido es la "1".
  if (FILE_NAME.test(name.trim()) || FILE_TYPES.has(String(node.type ?? "").toLowerCase())) found.push({ part: node.part ?? "1", name });
  return found;
};

const readStream = async (stream) => {
  const chunks = [];
  for await (const chunk of stream) chunks.push(chunk);
  return Buffer.concat(chunks);
};

const senderText = (sender) => (sender ? [sender.name, sender.address && `<${sender.address}>`].filter(Boolean).join(" ") : null);

const readMail = async (client, uid) => {
  const message = await client.fetchOne(String(uid), { uid: true, envelope: true, bodyStructure: true, internalDate: true }, { uid: true });
  if (!message) return null;
  const files = [];
  for (const { part, name } of invoiceParts(message.bodyStructure).slice(0, MAX_ATTACHMENTS)) {
    const { content } = await client.download(String(uid), part, { uid: true, maxBytes: MAX_FILE_BYTES + 1 });
    const buffer = content ? await readStream(content) : null;
    files.push({ name, buffer: buffer && buffer.length <= MAX_FILE_BYTES ? buffer : null });
  }
  return {
    from: senderText(message.envelope?.from?.[0]),
    subject: message.envelope?.subject ?? null,
    receivedAt: message.internalDate ? new Date(message.internalDate) : null,
    files,
  };
};

/**
 * Conecta, abre el buzón y entrega a `work` lo necesario para leerlo; siempre cierra la conexión.
 * - uidValidity: BigInt que identifica la versión del buzón.
 * - search(since): uid de los correos recibidos desde ese día, del más antiguo al más nuevo.
 * - read(uid): { from, subject, receivedAt, files: [{ name, buffer }] }, o null si el correo ya no está. Un
 *   adjunto que pasa del tope llega con `buffer: null`.
 * - usable(): si la conexión sigue viva.
 */
export const withInvoiceMailbox = async (work) => {
  const { host, port, user, password } = ENV.invoiceMail;
  const client = new ImapFlow({
    host,
    port,
    secure: true,
    auth: { user, pass: password },
    logger: false,
    disableAutoIdle: true,
    connectionTimeout: CONNECT_TIMEOUT_MS,
    greetingTimeout: CONNECT_TIMEOUT_MS,
    socketTimeout: SOCKET_TIMEOUT_MS,
  });
  // Sin oyente, un corte de la conexión tumbaría el proceso; la operación en curso falla por su cuenta.
  client.on("error", (err) => logger.warn(`[facturas por correo] Conexión con el buzón: ${err.message}`));
  await client.connect();
  try {
    const lock = await client.getMailboxLock("INBOX", { readOnly: true });
    try {
      return await work({
        uidValidity: BigInt(client.mailbox.uidValidity),
        usable: () => Boolean(client.usable),
        search: async (since) => [...((await client.search({ since }, { uid: true })) || [])].sort((a, b) => a - b),
        read: (uid) => readMail(client, uid),
      });
    } finally {
      lock.release();
    }
  } finally {
    await client.logout().catch(() => client.close());
  }
};
