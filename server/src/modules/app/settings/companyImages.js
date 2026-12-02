// Imágenes de la empresa para los documentos (docs/specs/DESGLOSE_COBRO_ETAPA1.md, U1 y P3): logo, firma y
// QR de pago. PNG o JPG (lo que lee pdfkit), hasta 500 KB, llegan como data URL en base64 y se guardan en
// tbl_company_images. El tipo se verifica por la firma del archivo, no por lo que dice el data URL.
import { prisma } from "../../../common/configs/prismaClient.js";
import { withTransaction } from "../../../common/services/transaction.service.js";
import { AUDIT_ENTITIES, AUDIT_OPERATIONS, writeAudit } from "../../../common/services/audit.service.js";
import { USER_NAME_SELECT, userFullName } from "../../../common/utils/user.utils.js";
import { httpError, notFound } from "../../../common/utils/httpError.utils.js";

export const COMPANY_IMAGES = Object.freeze({
  LOGO: Object.freeze({ key: "LOGO", name: "Logo" }),
  SIGNATURE: Object.freeze({ key: "SIGNATURE", name: "Firma" }),
  PAYMENT_QR: Object.freeze({ key: "PAYMENT_QR", name: "Código QR de pago" }),
});

export const MAX_IMAGE_BYTES = 512_000;

const MESSAGES = Object.freeze({
  invalid: "La imagen debe ser PNG o JPG.",
  tooLarge: "La imagen debe pesar máximo 500 KB.",
  notFound: "No hay imagen cargada.",
  saved: "Imagen guardada.",
  deleted: "Imagen quitada.",
});

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPEG = [0xff, 0xd8, 0xff];
const startsWith = (buffer, bytes) => buffer.length >= bytes.length && bytes.every((b, i) => buffer[i] === b);

/** Tipo real de la imagen por su firma, o null si no es PNG ni JPG. */
export const imageMime = (buffer) => {
  if (startsWith(buffer, PNG)) return "image/png";
  if (startsWith(buffer, JPEG)) return "image/jpeg";
  return null;
};

/** Convierte el data URL (o base64 suelto) en bytes y valida tipo y tamaño. */
export const decodeImage = (dataUrl) => {
  const text = typeof dataUrl === "string" ? dataUrl.trim() : "";
  const base64 = text.startsWith("data:") ? text.slice(text.indexOf(",") + 1) : text;
  if (!base64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) throw httpError(400, MESSAGES.invalid);
  const buffer = Buffer.from(base64, "base64");
  if (buffer.length > MAX_IMAGE_BYTES) throw httpError(400, MESSAGES.tooLarge);
  const mime = imageMime(buffer);
  if (!mime) throw httpError(400, MESSAGES.invalid);
  return { buffer, mime };
};

const definitionOf = (key) => {
  const definition = COMPANY_IMAGES[key];
  if (!definition) throw notFound("Imagen inválida.");
  return definition;
};

/** Las tres imágenes con su estado (cargada o no), sin los bytes. */
export const listCompanyImages = async () => {
  const rows = await prisma.tbl_company_images.findMany({
    select: { cim_key: true, cim_mime: true, cim_size: true, cim_update_at: true, tbl_users: USER_NAME_SELECT },
  });
  const byKey = new Map(rows.map((r) => [r.cim_key, r]));
  return Object.values(COMPANY_IMAGES).map(({ key, name }) => {
    const row = byKey.get(key);
    return {
      key,
      name,
      loaded: Boolean(row),
      mime: row?.cim_mime ?? null,
      size: row?.cim_size ?? null,
      updatedAt: row?.cim_update_at ?? null,
      updatedByName: row ? userFullName(row.tbl_users) : null,
    };
  });
};

/** Bytes de una imagen; null si no está cargada (para el PDF). */
export const findCompanyImage = async (key) => {
  const row = await prisma.tbl_company_images.findUnique({ where: { cim_key: key }, select: { cim_mime: true, cim_data: true } });
  return row ? { mime: row.cim_mime, data: Buffer.from(row.cim_data) } : null;
};

/** Las imágenes de los documentos, por clave (las que falten, null). */
export const findDocumentImages = async () => {
  const rows = await prisma.tbl_company_images.findMany({ select: { cim_key: true, cim_data: true } });
  const byKey = new Map(rows.map((r) => [r.cim_key, Buffer.from(r.cim_data)]));
  return { logo: byKey.get("LOGO") ?? null, signature: byKey.get("SIGNATURE") ?? null, paymentQr: byKey.get("PAYMENT_QR") ?? null };
};

export const getCompanyImage = async (key) => {
  definitionOf(key);
  const image = await findCompanyImage(key);
  if (!image) throw notFound(MESSAGES.notFound);
  return image;
};

export const saveCompanyImage = async ({ key, dataUrl, ctx }) => {
  const definition = definitionOf(key);
  const { buffer, mime } = decodeImage(dataUrl);
  return withTransaction(async (tx) => {
    const before = await tx.tbl_company_images.findUnique({ where: { cim_key: key }, select: { cim_size: true } });
    const data = { cim_mime: mime, cim_data: buffer, cim_size: buffer.length, cim_update_by: ctx.useId };
    await tx.tbl_company_images.upsert({ where: { cim_key: key }, create: { cim_key: key, ...data }, update: data });
    await writeAudit(tx, {
      entity: AUDIT_ENTITIES.COMPANY_IMAGE,
      recordId: key,
      operation: before ? AUDIT_OPERATIONS.UPDATE : AUDIT_OPERATIONS.CREATE,
      ctx,
      changes: [{ field: definition.name, oldValue: before ? `${before.cim_size} bytes` : null, newValue: `${mime}, ${buffer.length} bytes` }],
    });
    return { message: MESSAGES.saved };
  });
};

export const deleteCompanyImage = async ({ key, ctx }) => {
  const definition = definitionOf(key);
  return withTransaction(async (tx) => {
    const before = await tx.tbl_company_images.findUnique({ where: { cim_key: key }, select: { cim_size: true } });
    if (!before) throw notFound(MESSAGES.notFound);
    await tx.tbl_company_images.deleteMany({ where: { cim_key: key } });
    await writeAudit(tx, {
      entity: AUDIT_ENTITIES.COMPANY_IMAGE,
      recordId: key,
      operation: AUDIT_OPERATIONS.DELETE,
      ctx,
      changes: [{ field: definition.name, oldValue: `${before.cim_size} bytes`, newValue: null }],
    });
    return { message: MESSAGES.deleted };
  });
};
