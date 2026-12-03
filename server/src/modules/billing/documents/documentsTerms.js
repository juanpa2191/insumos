// Reglas puras de los documentos de cobro (docs/specs/SPEC_COBRO.md): la cuenta de cobro (etapa 1) y las
// notas crédito y débito (etapa 2, DESGLOSE_COBRO_ETAPA2): estados, transiciones, número visible, siguiente
// consecutivo, copias del cliente y de las líneas, importes de las notas, tope y devoluciones.
// Sin Prisma ni BD: las prueba documentsTerms.test.js sin mocks (WORKFLOW_STANDARD, STATE_MACHINE).
import { PERMISSIONS } from "../../../common/constants/permissions.constants.js";
import { SETTINGS } from "../../../common/constants/settings.constants.js";
import { REASON_SCOPES } from "../../../common/constants/transitionReasons.constants.js";
import { formatMoneyText } from "../../../common/services/export.service.js";
import { formatDocument } from "../../../common/utils/identityDocument.utils.js";
import { httpError } from "../../../common/utils/httpError.utils.js";
import { lineAmounts, moneyText, sumMoney, toMoney } from "../../../common/utils/money.utils.js";

const P = PERMISSIONS.billing.documents;

export const DOCUMENT_TYPES = Object.freeze({ CHARGE_ACCOUNT: "CHARGE_ACCOUNT", CREDIT_NOTE: "CREDIT_NOTE", DEBIT_NOTE: "DEBIT_NOTE" });

export const TYPE_PREFIXES = Object.freeze({ CHARGE_ACCOUNT: "CC", CREDIT_NOTE: "NC", DEBIT_NOTE: "ND" });

export const STATES = Object.freeze({ DRAFT: "DRAFT", ISSUED: "ISSUED", CANCELLED: "CANCELLED" });

export const STATE_NAMES = Object.freeze({ DRAFT: "Borrador", ISSUED: "Emitida", CANCELLED: "Anulada" });

/** Nombre del tipo dentro de una frase ("la cuenta de cobro", "la nota crédito"): los tres son femeninos. */
export const TYPE_NAMES = Object.freeze({ CHARGE_ACCOUNT: "cuenta de cobro", CREDIT_NOTE: "nota crédito", DEBIT_NOTE: "nota débito" });

export const NOTE_TYPES = Object.freeze([DOCUMENT_TYPES.CREDIT_NOTE, DOCUMENT_TYPES.DEBIT_NOTE]);

/** Clase de la nota crédito (decisión 3 de la spec): solo valor (conceptos) o con devolución (líneas de la cuenta). */
export const CREDIT_KINDS = Object.freeze({ VALUE: "VALUE", RETURN: "RETURN" });
export const CREDIT_KIND_NAMES = Object.freeze({ VALUE: "Solo valor", RETURN: "Con devolución" });

/** Motivo de la nota (N11) y de la anulación, por tipo. */
export const NOTE_REASON_SCOPES = Object.freeze({ CREDIT_NOTE: REASON_SCOPES.CREDIT_NOTE, DEBIT_NOTE: REASON_SCOPES.DEBIT_NOTE });
export const CANCEL_REASON_SCOPES = Object.freeze({
  CHARGE_ACCOUNT: REASON_SCOPES.CHARGE_ACCOUNT_CANCEL,
  CREDIT_NOTE: REASON_SCOPES.BILLING_NOTE_CANCEL,
  DEBIT_NOTE: REASON_SCOPES.BILLING_NOTE_CANCEL,
});

/** Parámetro con el primer número de cada tipo (P1 y U3). Su fila se bloquea al emitir: serializa el consecutivo. */
export const FIRST_NUMBER_SETTINGS = Object.freeze({
  CHARGE_ACCOUNT: SETTINGS.CHARGE_ACCOUNT_FIRST_NUMBER,
  CREDIT_NOTE: SETTINGS.CREDIT_NOTE_FIRST_NUMBER,
  DEBIT_NOTE: SETTINGS.DEBIT_NOTE_FIRST_NUMBER,
});

export const MAX_NOTE_LINES = 20;

// La cuenta de cobro se emite directamente desde la venta, sin borrador; la nota, desde su borrador
// (SPEC_COBRO, "Estados"; DESGLOSE_COBRO_ETAPA2, U2).
export const TRANSITIONS = Object.freeze({
  issue: Object.freeze({ from: [null, STATES.DRAFT], to: STATES.ISSUED, permission: P.issue, verb: "emitir" }),
  cancel: Object.freeze({ from: [STATES.ISSUED], to: STATES.CANCELLED, permission: P.cancel, requiresReason: true, verb: "anular" }),
});

export const ACTION_NAMES = Object.freeze({ create: "Creó", issue: "Emitió", cancel: "Anuló" });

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
  // Envío por correo (SPEC_NOTIFICACIONES, etapa B).
  onlyIssuedEmail: "Solo se envía por correo una cuenta de cobro emitida.",
  mailNotConfigured: "El envío de correo no está configurado. Pide al administrador que configure la cuenta de correo del sistema.",
  emailQueued: (numberText, to) => `La cuenta de cobro ${numberText} se está enviando a ${to}.`,
  // Notas crédito y débito (DESGLOSE_COBRO_ETAPA2).
  documentNotFound: "No se encontró el documento de cobro.",
  noteNotFound: "No se encontró la nota.",
  parentNotFound: "No se encontró la cuenta de cobro que corrige la nota.",
  parentNotIssued: "Solo se hace una nota sobre una cuenta de cobro emitida.",
  parentChanged: "La nota corrige otra cuenta de cobro: crea una nota nueva.",
  noteSaved: (type) => `${capitalize(TYPE_NAMES[type])} guardada en borrador.`,
  noteDeleted: "Borrador eliminado.",
  issuedOf: (type) => `${capitalize(TYPE_NAMES[type])} emitida.`,
  cancelledOf: (type) => `${capitalize(TYPE_NAMES[type])} anulada.`,
  noteReasonRequired: "Elige el motivo de la nota.",
  noteObservationRequired: "Explica el motivo de la nota.",
  creditKindRequired: "Elige si la nota crédito es de solo valor o con devolución.",
  conceptsRequired: "Agrega al menos un concepto con su valor.",
  returnLinesRequired: "Elige al menos una línea a devolver.",
  tooManyLines: `Una nota admite hasta ${MAX_NOTE_LINES} líneas.`,
  conceptAmount: "El valor de cada concepto debe ser mayor que 0.",
  repeatedLine: "Una línea de la cuenta está repetida en la devolución.",
  lineNotInAccount: "La línea a devolver no es de la cuenta de cobro.",
  overCredit: (accountText, available) => `La nota supera lo facturado en la cuenta ${accountText} ($ ${formatMoneyText(available)}).`,
  overReturn: (code, lotNumber, dispatched, returned) => {
    const lot = lotNumber ? ", lote " + lotNumber + "," : "";
    return `De ${code}${lot} se despacharon ${dispatched} y ya se devolvieron ${returned}.`;
  },
  serialCount: (code, quantity) => `Elige ${quantity} ${quantity === 1 ? "serial" : "seriales"} de ${code} para devolver.`,
  serialNotReturnable: (code) => `Un serial elegido de ${code} no salió en esa línea o ya se devolvió.`,
  accountHasNotes: (list) => `Primero anula o elimina las notas de la cuenta: ${list}.`,
  draftWithoutPdf: "Un borrador no tiene PDF: emite la nota primero.",
  onlyDraft: (type, verb) => `Solo se ${verb} una ${TYPE_NAMES[type]} en borrador.`,
  serialNotSold: (serial) => `El serial ${serial} ya no está vendido: no se puede devolver.`,
  serialResold: (serial) => `No se puede anular: el serial ${serial} devuelto ya salió otra vez del inventario.`,
  changedWhileLocking: "La nota cambió mientras se procesaba. Intenta de nuevo.",
});

// — Correo (SPEC_NOTIFICACIONES, etapa B; DESGLOSE_CORREO_ETAPA_B) —

export const MAX_EMAIL_RECIPIENTS = 3;

/** Nombre de los estados de la bandeja de salida, para el historial de envíos. */
export const EMAIL_STATE_NAMES = Object.freeze({ PENDING: "En cola", SENDING: "Enviando", SENT: "Enviado", FAILED: "Falló" });

/** Asunto: "Cuenta de cobro CC-6325 — <nombre comercial>" (sin nombre comercial, el del emisor; sin ninguno, solo el número). */
export const chargeAccountSubject = (numberText, issuer) => {
  const company = issuer?.[SETTINGS.COMPANY_TRADE_NAME.key] || issuer?.[SETTINGS.COMPANY_ISSUER_NAME.key] || "";
  const base = `Cuenta de cobro ${numberText}`;
  return company ? `${base} — ${company}` : base;
};

/**
 * Para y copia del envío: Para sin repetidos (sin distinguir mayúsculas); copia a la empresa solo si se
 * pidió, hay correo de la empresa y no está ya en Para.
 */
export const emailRecipients = ({ to, copyCompany, companyEmail }) => {
  const seen = new Set();
  const list = [];
  for (const address of to ?? []) {
    const clean = String(address ?? "").trim();
    if (clean && !seen.has(clean.toLowerCase())) {
      seen.add(clean.toLowerCase());
      list.push(clean);
    }
  }
  const company = String(companyEmail ?? "").trim();
  const cc = copyCompany && company && !seen.has(company.toLowerCase()) ? company : null;
  return { to: list.join(", "), cc, count: list.length };
};

const conflict = (message) => httpError(409, message);
const badRequest = (message) => httpError(400, message);
const capitalize = (text) => `${text[0].toUpperCase()}${text.slice(1)}`;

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
export const assertTransition = (name, current, type = DOCUMENT_TYPES.CHARGE_ACCOUNT) => {
  const rule = TRANSITIONS[name];
  if (!rule) throw conflict(`La acción ${name} no existe.`);
  if (rule.from.includes(current)) return rule;
  const stateName = STATE_NAMES[current]?.toLowerCase() ?? current;
  if (current === rule.to) throw conflict(`La ${TYPE_NAMES[type]} ya está ${stateName}.`);
  throw conflict(`No se puede ${rule.verb} una ${TYPE_NAMES[type]} ${stateName}.`);
};

/** Editar o eliminar: solo un borrador. `verb`: "edita" | "elimina". */
export const assertDraft = (state, type, verb) => {
  if (state !== STATES.DRAFT) throw conflict(MESSAGES.onlyDraft(type, verb));
};

export const historyRow = ({ bdoId, action, from, ctx, trrId = null, observation = null, type = DOCUMENT_TYPES.CHARGE_ACCOUNT }) => {
  const rule = assertTransition(action, from, type);
  return { bdo_id: bdoId, bdh_action: action, bdh_from_state: from, bdh_to_state: rule.to, trr_id: trrId, bdh_observation: observation || null, bdh_create_by: ctx.useId };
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
  address: address ? [address.cad_address, address.tbl_municipalities?.mun_name, address.tbl_municipalities?.tbl_departments?.dep_name].filter(Boolean).join(", ") : null,
});

// — Notas crédito y débito (DESGLOSE_COBRO_ETAPA2) —

/** Importes de una línea, de la fila guardada o recién calculada. */
const totalsOf = (rows) => ({
  subtotal: toMoney(sumMoney(rows.map((r) => r.bdl_subtotal))),
  vat: toMoney(sumMoney(rows.map((r) => r.bdl_vat))),
  total: toMoney(sumMoney(rows.map((r) => r.bdl_total))),
});

export const noteTotals = totalsOf;

/**
 * Conceptos de una nota crédito de solo valor o de una nota débito (N7): cantidad 1, precio = valor, sin
 * IVA. `lines`: [{ concept, amount }] ya validados de forma por la validación.
 */
export const conceptLines = (lines) => {
  const list = lines ?? [];
  if (!list.length) throw badRequest(MESSAGES.conceptsRequired);
  if (list.length > MAX_NOTE_LINES) throw badRequest(MESSAGES.tooManyLines);
  return list.map((line, index) => {
    const amount = toMoney(line.amount);
    if (amount.lte(0)) throw badRequest(MESSAGES.conceptAmount);
    const concept = String(line.concept).trim();
    const { subtotal, vat, total } = lineAmounts(1, amount, 0);
    return {
      serIds: [],
      data: {
        bdl_order: index + 1,
        sll_id: null,
        prd_id: null,
        lot_id: null,
        bdl_item_code: null,
        bdl_name: concept,
        bdl_description: null,
        bdl_concept: concept,
        bdl_restock: null,
        bdl_quantity: 1,
        bdl_unit_price: amount,
        bdl_vat_rate: toMoney(0),
        bdl_subtotal: subtotal,
        bdl_vat: vat,
        bdl_total: total,
      },
    };
  });
};

/**
 * Lo que se puede devolver de cada línea de la cuenta (N3, N4): despachado − devuelto en notas crédito
 * emitidas, y los seriales vendidos en esa línea que no se han devuelto.
 * @param {object[]} accountLines   Líneas de la cuenta (bdl_* con sll_id).
 * @param {object[]} returnedLines  Líneas de notas crédito EMITIDAS de la cuenta: [{ sll_id, bdl_quantity, serIds }].
 * @param {Map} saleSerials         sll_id → [{ serId, serial }] vendidos en la línea de la venta.
 * @returns {Map} sll_id → { sllId, prdId, lotId, itemCode, name, description, dispatched, returned, available, unitPrice, vatRate, serials }
 */
export const returnableLines = (accountLines, returnedLines, saleSerials = new Map()) => {
  const returned = new Map();
  const returnedSerials = new Set();
  for (const line of returnedLines) {
    returned.set(line.sll_id, (returned.get(line.sll_id) ?? 0) + line.bdl_quantity);
    for (const serId of line.serIds ?? []) returnedSerials.add(serId);
  }
  const result = new Map();
  for (const line of accountLines) {
    if (!line.sll_id) continue;
    const done = returned.get(line.sll_id) ?? 0;
    const sold = saleSerials.get(line.sll_id) ?? [];
    result.set(line.sll_id, {
      sllId: line.sll_id,
      prdId: line.prd_id,
      lotId: line.lot_id,
      itemCode: line.bdl_item_code,
      name: line.bdl_name,
      description: line.bdl_description,
      dispatched: line.bdl_quantity,
      returned: done,
      available: Math.max(line.bdl_quantity - done, 0),
      unitPrice: line.bdl_unit_price,
      vatRate: line.bdl_vat_rate,
      tracksSerial: sold.length > 0,
      serials: sold.filter((s) => !returnedSerials.has(s.serId)),
    });
  }
  return result;
};

/**
 * Líneas de una nota crédito con devolución (N3-N5): cada una de una línea de la cuenta, sin repetir,
 * con cantidad ≤ lo disponible, valorada al precio de la venta; con serial, exactamente `quantity`
 * seriales devolvibles. `lines`: [{ sllId, quantity, restock, serIds }].
 */
export const returnLines = (lines, returnable, lotNumbers = new Map()) => {
  const list = lines ?? [];
  if (!list.length) throw badRequest(MESSAGES.returnLinesRequired);
  if (list.length > MAX_NOTE_LINES) throw badRequest(MESSAGES.tooManyLines);
  if (new Set(list.map((l) => l.sllId)).size !== list.length) throw badRequest(MESSAGES.repeatedLine);
  return list.map((line, index) => {
    const source = returnable.get(line.sllId);
    if (!source) throw badRequest(MESSAGES.lineNotInAccount);
    if (line.quantity > source.available) {
      throw badRequest(MESSAGES.overReturn(source.itemCode, lotNumbers.get(source.lotId), source.dispatched, source.returned));
    }
    const serIds = [...new Set(line.serIds ?? [])];
    if (source.tracksSerial) {
      if (serIds.length !== line.quantity) throw badRequest(MESSAGES.serialCount(source.itemCode, line.quantity));
      const allowed = new Set(source.serials.map((s) => s.serId));
      if (serIds.some((id) => !allowed.has(id))) throw badRequest(MESSAGES.serialNotReturnable(source.itemCode));
    } else if (serIds.length) {
      throw badRequest(MESSAGES.serialNotReturnable(source.itemCode));
    }
    const { subtotal, vat, total } = lineAmounts(line.quantity, source.unitPrice, source.vatRate);
    return {
      serIds,
      data: {
        bdl_order: index + 1,
        sll_id: source.sllId,
        prd_id: source.prdId,
        lot_id: source.lotId,
        bdl_item_code: source.itemCode,
        bdl_name: source.name,
        bdl_description: source.description,
        bdl_concept: null,
        // Sin lote (un servicio) no hay existencia a la que volver.
        bdl_restock: source.lotId ? line.restock !== false : false,
        bdl_quantity: line.quantity,
        bdl_unit_price: toMoney(source.unitPrice),
        bdl_vat_rate: source.vatRate,
        bdl_subtotal: subtotal,
        bdl_vat: vat,
        bdl_total: total,
      },
    };
  });
};

/** Total neto de una cuenta (N1): su total + notas débito emitidas − notas crédito emitidas. */
export const netTotal = (accountTotal, notes) =>
  toMoney(
    notes
      .filter((n) => n.bdo_state === STATES.ISSUED)
      .reduce((acc, n) => (n.bdo_type === DOCUMENT_TYPES.DEBIT_NOTE ? acc.plus(n.bdo_total) : acc.minus(n.bdo_total)), toMoney(accountTotal))
  );

/** Tope de la nota crédito (N2, INV-B5): su total no supera el neto de la cuenta sin contarla a ella. */
export const assertCreditLimit = ({ total, accountTotal, notes, accountText }) => {
  const available = netTotal(accountTotal, notes);
  if (toMoney(total).gt(available)) throw badRequest(MESSAGES.overCredit(accountText, moneyText(available.lt(0) ? 0 : available)));
  return available;
};
