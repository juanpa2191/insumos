// Soportes de un pago a proveedor: la foto o el PDF de la consignación (docs/specs/SPEC_PAGOS_PROVEEDORES.md,
// DEC-046). El tipo sale de la firma del archivo; una imagen se reescribe en JPEG de hasta 2.000 px, lo que
// además quita los metadatos (ubicación del teléfono). Es el único archivo que lee o escribe los bytes.
import { createHash } from "node:crypto";
import sharp from "sharp";
import { prisma } from "../../../common/configs/prismaClient.js";
import { ACTIVE_STATUS, DELETED_STATUS } from "../../../common/constants/status.constants.js";
import { AUDIT_ENTITIES, AUDIT_OPERATIONS, writeAudit } from "../../../common/services/audit.service.js";
import { runIdempotent } from "../../../common/services/idempotency.service.js";
import { withLockedTransaction } from "../../../common/services/transaction.service.js";
import { httpError, notFound } from "../../../common/utils/httpError.utils.js";
import { assertCanAttach, attachmentKind, attachmentName, MAX_ATTACHMENT_BYTES, MAX_ATTACHMENTS, MESSAGES } from "./supplierPaymentsTerms.js";

const MAX_SIDE = 2000;
const MAX_PIXELS = 80_000_000;

const toJpeg = async (buffer) => {
  try {
    return await sharp(buffer, { limitInputPixels: MAX_PIXELS })
      .rotate()
      .resize({ width: MAX_SIDE, height: MAX_SIDE, fit: "inside", withoutEnlargement: true })
      .flatten({ background: "#ffffff" })
      .jpeg({ quality: 80 })
      .toBuffer();
  } catch {
    // La firma era de imagen, pero el contenido no se puede leer: lo corrige quien sube el archivo.
    throw httpError(400, MESSAGES.attachmentInvalid);
  }
};

/** Lo que se guarda: bytes, tipo y nombre. 400 si no es foto ni PDF, o si pesa de más. */
export const prepareAttachment = async ({ buffer, name }) => {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) throw httpError(400, MESSAGES.attachmentInvalid);
  if (buffer.length > MAX_ATTACHMENT_BYTES) throw httpError(400, MESSAGES.attachmentTooLarge);
  const kind = attachmentKind(buffer);
  if (!kind) throw httpError(400, MESSAGES.attachmentInvalid);
  const data = kind === "pdf" ? buffer : await toJpeg(buffer);
  if (data.length > MAX_ATTACHMENT_BYTES) throw httpError(400, MESSAGES.attachmentTooLarge);
  return { spf_name: attachmentName(name, kind), spf_mime: kind === "pdf" ? "application/pdf" : "image/jpeg", spf_size: data.length, spf_data: data };
};

const idempotencyTarget = {
  model: "tbl_supplier_payment_attachments",
  keyField: "spf_idempotency_key",
  hashField: "spf_idempotency_hash",
  ownerField: "spf_create_by",
  replay: (row) => ({ message: MESSAGES.attached, spfId: row.spf_id, name: row.spf_name }),
};

/** Verifica, bajo bloqueo, que el pago exista y admita cambiar sus soportes. */
const assertPaymentOpen = async (tx, spmId) => {
  const payment = await tx.tbl_supplier_payments.findUnique({ where: { spm_id: spmId }, select: { spm_state: true, sta_id: true } });
  if (!payment || payment.sta_id === DELETED_STATUS) throw notFound(MESSAGES.notFound);
  assertCanAttach(payment.spm_state);
};

export const uploadPaymentAttachment = async ({ spmId, name, buffer, ctx, idempotencyKey }) => {
  const file = await prepareAttachment({ buffer, name });
  return runIdempotent({
    target: idempotencyTarget,
    key: idempotencyKey,
    ownerId: ctx.useId,
    payload: { spmId, name, content: createHash("sha256").update(buffer).digest("hex") },
    execute: (idempotencyData) =>
      withLockedTransaction({ PAGO_PROVEEDOR: spmId }, async (tx) => {
        await assertPaymentOpen(tx, spmId);
        const count = await tx.tbl_supplier_payment_attachments.count({ where: { spm_id: spmId, sta_id: ACTIVE_STATUS } });
        if (count >= MAX_ATTACHMENTS) throw httpError(409, MESSAGES.tooManyAttachments);
        const created = await tx.tbl_supplier_payment_attachments.create({
          data: { ...file, ...idempotencyData, spm_id: spmId, sta_id: ACTIVE_STATUS, spf_create_by: ctx.useId, spf_update_by: ctx.useId },
          select: { spf_id: true },
        });
        await writeAudit(tx, {
          entity: AUDIT_ENTITIES.SUPPLIER_PAYMENT,
          recordId: spmId,
          operation: AUDIT_OPERATIONS.UPDATE,
          ctx,
          changes: [{ field: "attachment", oldValue: null, newValue: `${file.spf_name} (${file.spf_size} bytes)` }],
        });
        return { message: MESSAGES.attached, spfId: created.spf_id, name: file.spf_name };
      }),
  });
};

/** Los bytes de un soporte, también de un pago anulado; los quitados ya no se ven. */
export const getPaymentAttachment = async ({ spfId }) => {
  const row = await prisma.tbl_supplier_payment_attachments.findFirst({
    where: { spf_id: spfId, sta_id: ACTIVE_STATUS },
    select: { spf_name: true, spf_mime: true, spf_data: true },
  });
  if (!row) throw notFound(MESSAGES.attachmentNotFound);
  return { fileName: row.spf_name, mime: row.spf_mime, buffer: Buffer.from(row.spf_data) };
};

export const deletePaymentAttachment = async ({ spfId, ctx }) => {
  // El pago de un soporte no cambia: se lee antes solo para saber qué bloquear.
  const target = await prisma.tbl_supplier_payment_attachments.findUnique({ where: { spf_id: spfId }, select: { spm_id: true } });
  if (!target) throw notFound(MESSAGES.attachmentNotFound);
  return withLockedTransaction({ PAGO_PROVEEDOR: target.spm_id }, async (tx) => {
    await assertPaymentOpen(tx, target.spm_id);
    const before = await tx.tbl_supplier_payment_attachments.findUnique({ where: { spf_id: spfId }, select: { spf_name: true, sta_id: true } });
    if (before.sta_id === DELETED_STATUS) throw notFound(MESSAGES.attachmentNotFound);
    await tx.tbl_supplier_payment_attachments.update({
      where: { spf_id: spfId },
      data: { sta_id: DELETED_STATUS, spf_delete_by: ctx.useId, spf_delete_at: new Date(), spf_update_by: ctx.useId },
    });
    await writeAudit(tx, {
      entity: AUDIT_ENTITIES.SUPPLIER_PAYMENT,
      recordId: target.spm_id,
      operation: AUDIT_OPERATIONS.UPDATE,
      ctx,
      changes: [{ field: "attachment", oldValue: before.spf_name, newValue: null }],
    });
    return { message: MESSAGES.detached };
  });
};
