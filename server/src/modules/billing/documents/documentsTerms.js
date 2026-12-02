// Reglas puras de los documentos de cobro (docs/specs/SPEC_COBRO.md, etapa 1: la cuenta de cobro):
// estados, transiciones, número visible, siguiente consecutivo, copias del cliente y de las líneas.
// Sin Prisma ni BD: las prueba documentsTerms.test.js sin mocks (WORKFLOW_STANDARD, STATE_MACHINE).
import { PERMISSIONS } from "../../../common/constants/permissions.constants.js";
import { formatDocument } from "../../../common/utils/identityDocument.utils.js";
import { httpError } from "../../../common/utils/httpError.utils.js";

const P = PERMISSIONS.billing.documents;

export const DOCUMENT_TYPES = Object.freeze({ CHARGE_ACCOUNT: "CHARGE_ACCOUNT", CREDIT_NOTE: "CREDIT_NOTE", DEBIT_NOTE: "DEBIT_NOTE" });

export const TYPE_PREFIXES = Object.freeze({ CHARGE_ACCOUNT: "CC", CREDIT_NOTE: "NC", DEBIT_NOTE: "ND" });

export const STATES = Object.freeze({ DRAFT: "DRAFT", ISSUED: "ISSUED", CANCELLED: "CANCELLED" });

export const STATE_NAMES = Object.freeze({ DRAFT: "Borrador", ISSUED: "Emitida", CANCELLED: "Anulada" });

// La cuenta de cobro se emite directamente desde la venta, sin borrador (SPEC_COBRO, "Estados").
export const TRANSITIONS = Object.freeze({
  issue: Object.freeze({ from: [null], to: STATES.ISSUED, permission: P.issue, verb: "emitir" }),
  cancel: Object.freeze({ from: [STATES.ISSUED], to: STATES.CANCELLED, permission: P.cancel, requiresReason: true, verb: "anular" }),
});

export const ACTION_NAMES = Object.freeze({ issue: "Emitió", cancel: "Anuló" });

export const MESSAGES = Object.freeze({
  notFound: "No se encontró la cuenta de cobro.",
  saleNotFound: "No se encontró la venta.",
  saleNotDispatched: "Solo se emite la cuenta de cobro de una venta despachada.",
  saleWithoutLines: "La venta no tiene productos.",
  issued: "Cuenta de cobro emitida.",
  cancelled: "Cuenta de cobro anulada.",
  reasonRequired: "Elige el motivo de la anulación.",
  observationRequired: "Explica el motivo de la anulación.",
  missingSetting: (name) => `Falta "${name}" en Parámetros: complétalo antes de emitir.`,
});

const conflict = (message) => httpError(409, message);

/** Número visible: CC-6325, NC-1, ND-1. */
export const documentNumber = (type, number) => (number ? `${TYPE_PREFIXES[type]}-${number}` : null);

/** "CC-6325", "cc 6325" o "6325" → 6325. */
export const parseDocumentNumber = (text) => {
  const compact = String(text ?? "")
    .replaceAll(/[\s-]/g, "")
    .toUpperCase();
  const digits = /^(CC|NC|ND)?(\d{1,9})$/.exec(compact)?.[2];
  return digits ? Number.parseInt(digits, 10) || null : null;
};

/**
 * Siguiente consecutivo (DESGLOSE_COBRO_ETAPA1, P1): el mayor entre el primer número de Parámetros y el
 * último emitido + 1. Nunca baja ni reutiliza un número (los anulados conservan el suyo).
 */
export const nextNumber = (firstNumber, lastNumber) => Math.max(Number(firstNumber), (lastNumber ?? 0) + 1);

/** Verifica la transición y devuelve la regla. 409 con el estado actual si no se puede. */
export const assertTransition = (name, current) => {
  const rule = TRANSITIONS[name];
  if (!rule) throw conflict(`La acción ${name} no existe.`);
  if (rule.from.includes(current)) return rule;
  const stateName = STATE_NAMES[current]?.toLowerCase() ?? current;
  if (current === rule.to) throw conflict(`La cuenta de cobro ya está ${stateName}.`);
  throw conflict(`No se puede ${rule.verb} una cuenta de cobro ${stateName}.`);
};

export const historyRow = ({ bdoId, action, from, ctx, trrId = null, observation = null }) => {
  const rule = assertTransition(action, from);
  return {
    bdo_id: bdoId,
    bdh_action: action,
    bdh_from_state: from,
    bdh_to_state: rule.to,
    trr_id: trrId,
    bdh_observation: observation || null,
    bdh_create_by: ctx.useId,
  };
};

/** "AAAA-MM-DD" + días → "AAAA-MM-DD" (fechas DATE en UTC, DEC-009). */
export const addDaysText = (text, days) => {
  const date = new Date(`${text}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + Number(days));
  return date.toISOString().slice(0, 10);
};

/** "2026-05-30" → "30.05.2026", como se escribe el vencimiento en la cuenta de cobro de muestra. */
const MONTHS = Object.freeze(["ENE", "FEB", "MAR", "ABR", "MAY", "JUN", "JUL", "AGO", "SEP", "OCT", "NOV", "DIC"]);

/** Vencimiento del lote como lo escribe el usuario: "30.OCT.2028". */
export const expiryText = (date) => {
  if (!date) return null;
  const [year, month, day] = (date instanceof Date ? date.toISOString() : String(date)).slice(0, 10).split("-");
  return `${day}.${MONTHS[Number(month) - 1]}.${year}`;
};

/**
 * Un solo registro sanitario, el que tenga el producto (INVIMA o ICA). El catálogo ya lo guarda con su
 * tipo ("INVIMA 2018DM-…", "REG ICA 2495-DB", "REGISTRO ICA N.…"): se respeta y solo se antepone "REG"
 * a "INVIMA …" / "ICA …". Un número sin tipo toma ICA si el producto es veterinario, si no INVIMA.
 * "NO REQUIERE" no se imprime.
 */
export const registrationText = (registration, usage) => {
  const value = registration ? String(registration).trim().toUpperCase() : "";
  if (!value || value === "NO REQUIERE") return null;
  if (value.startsWith("REG")) return value;
  if (value.startsWith("INVIMA") || value.startsWith("ICA")) return `REG ${value}`;
  if (/^[A-Z]/.test(value)) return value;
  return `REG ${usage === "VETERINARY" ? "ICA" : "INVIMA"} ${value}`;
};

/** Quita los puntos y espacios finales (sin expresión regular: cadena larga del catálogo). */
const withoutEndPeriod = (text) => {
  const value = String(text).trim();
  let end = value.length;
  while (end > 0 && (value[end - 1] === "." || value[end - 1] === " ")) end -= 1;
  return value.slice(0, end);
};

/**
 * Descripción impresa de la línea, debajo del nombre en negrilla (pedido del usuario, 2026-12-02):
 * vencimiento + lote + marca + laboratorio + un solo registro sanitario. La descripción libre del producto
 * no se imprime: la del portafolio ya repite lote, vencimiento y registro, y salían dos veces.
 */
export const lineDescription = ({ laboratory, brand, lotNumber, expiryDate, tracksExpiry, sanitaryRegistration, usage }) => {
  const parts = [
    expiryDate ? `VENCIMIENTO ${expiryText(expiryDate)}` : lotNumber && tracksExpiry === false && "VENCIMIENTO NO APLICA",
    lotNumber && `LOTE ${lotNumber}`,
    brand && `MARCA ${brand}`,
    laboratory && `LABORATORIO ${laboratory}`,
    registrationText(sanitaryRegistration, usage),
  ]
    .filter((p) => p && String(p).trim())
    .map(withoutEndPeriod);
  return parts.length ? `${parts.join(". ")}.` : null;
};

/** Copia del cliente para imprimir (INV-B3): documento con DV, razón social, dirección de la venta, teléfono y solicitante. */
export const customerSnapshot = (customer, address) => ({
  documentType: customer.tbl_identity_document_types?.idt_key ?? null,
  document: formatDocument(customer.cus_document_number, customer.cus_check_digit),
  businessName: customer.cus_business_name,
  tradeName: customer.cus_trade_name ?? null,
  phone: customer.cus_phone || address?.cad_phone || null,
  email: customer.cus_email ?? null,
  contactName: customer.cus_contact_name ?? null,
  contactPhone: customer.cus_contact_phone ?? null,
  address: address
    ? [address.cad_address, address.tbl_municipalities?.mun_name, address.tbl_municipalities?.tbl_departments?.dep_name].filter(Boolean).join(", ")
    : null,
});
