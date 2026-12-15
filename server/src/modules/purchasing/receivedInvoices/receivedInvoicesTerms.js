// Reglas puras de las facturas que llegan por correo (docs/specs/SPEC_FACTURAS_CORREO.md): estados,
// transiciones, resultado de cada correo y de quién es una factura. Sin Prisma ni red: las prueba
// receivedInvoicesTerms.test.js sin mocks (WORKFLOW_STANDARD, STATE_MACHINE).
import { PERMISSIONS } from "../../../common/constants/permissions.constants.js";
import { checkDigit } from "../../../common/utils/identityDocument.utils.js";
import { httpError } from "../../../common/utils/httpError.utils.js";

const P = PERMISSIONS.purchasing;

export const STATES = Object.freeze({ PENDING: "PENDING", REGISTERED: "REGISTERED", DISCARDED: "DISCARDED" });
export const STATE_NAMES = Object.freeze({ PENDING: "Por verificar", REGISTERED: "Registrada", DISCARDED: "Descartada" });

/** register ocurre al guardar la compra (save_purchase): no tiene endpoint propio. */
export const TRANSITIONS = Object.freeze({
  register: Object.freeze({ from: [STATES.PENDING], to: STATES.REGISTERED, permission: P.purchases.create }),
  discard: Object.freeze({ from: [STATES.PENDING], to: STATES.DISCARDED, permission: P.receivedInvoices.discard, requiresReason: true }),
  reopen: Object.freeze({ from: [STATES.REGISTERED, STATES.DISCARDED], to: STATES.PENDING, permission: P.receivedInvoices.reopen }),
});

/** Qué escrituras admite cada estado. Reabrir una registrada exige además que su compra ya no esté viva. */
export const STATE_ALLOWS = Object.freeze({
  [STATES.PENDING]: Object.freeze(["register", "discard"]),
  [STATES.REGISTERED]: Object.freeze(["reopen"]),
  [STATES.DISCARDED]: Object.freeze(["reopen"]),
});

// En orden de utilidad: con varios adjuntos, el correo toma el primero que tenga.
export const MAIL_RESULTS = Object.freeze({
  RECEIVED: "RECEIVED",
  DUPLICATED: "DUPLICATED",
  BEFORE_CUTOFF: "BEFORE_CUTOFF",
  OTHER_BUYER: "OTHER_BUYER",
  UNREADABLE: "UNREADABLE",
  NOT_INVOICE: "NOT_INVOICE",
});

export const MAIL_RESULT_NAMES = Object.freeze({
  RECEIVED: "Factura recibida",
  DUPLICATED: "Factura repetida",
  BEFORE_CUTOFF: "Anterior a la fecha de corte",
  OTHER_BUYER: "A nombre de otro NIT",
  UNREADABLE: "No se pudo leer",
  NOT_INVOICE: "No trae factura electrónica",
});

export const mainResult = (results) => Object.values(MAIL_RESULTS).find((result) => results.includes(result)) ?? MAIL_RESULTS.NOT_INVOICE;

export const MESSAGES = Object.freeze({
  notFound: "No se encontró la factura recibida.",
  discarded: "Factura descartada.",
  reopened: "La factura volvió a Por verificar.",
  reasonRequired: "Elige el motivo para descartar la factura.",
  observationRequired: "Explica por qué descartas la factura.",
  changedWhileLocking: "La factura cambió mientras se procesaba. Intenta de nuevo.",
  running: "Ya se está revisando el correo.",
  notConfigured: "El correo de facturas no está configurado.",
  mailFailed: "No se pudo revisar el correo. Intenta de nuevo en unos minutos.",
  badCredentials: "El correo rechazó el usuario o la clave de aplicación.",
});

export const purchaseAlive = (number) => `La factura ya es la compra ${number}: elimínala o anúlala primero.`;

/** Regla de la transición, o 409 con el nombre del estado actual. */
export const assertTransition = (name, current) => {
  const rule = TRANSITIONS[name];
  if (!rule) throw httpError(409, `La acción ${name} no existe.`);
  if (rule.from.includes(current)) return rule;
  throw httpError(409, `La factura ya está ${STATE_NAMES[current]?.toLowerCase() ?? current}.`);
};

/** Fila del historial, verificada contra la tabla de transiciones. */
export const historyRow = ({ rinId, action, from, ctx, trrId = null, observation = null }) => ({
  rin_id: rinId,
  rsh_action: action,
  rsh_from_state: from,
  rsh_to_state: assertTransition(action, from).to,
  trr_id: trrId,
  rsh_observation: observation || null,
  rsh_create_by: ctx.useId,
});

/**
 * ¿El NIT de la factura es el de la empresa? El parámetro viene como se imprime ("85.469.217-4") y el XML
 * puede traer o no el dígito de verificación.
 */
export const isCompanyNit = (companyNit, buyerNit) => {
  if (!buyerNit) return false;
  const [base, digit] = String(companyNit ?? "")
    .split("-")
    .map((part) => part.replace(/\D/g, ""));
  if (!base || base.length > 15) return false;
  return buyerNit === base || buyerNit === `${base}${digit || checkDigit(base)}`;
};

const DAY = 24 * 60 * 60 * 1000;
/** Primer día que se busca: el anterior al corte, porque los días del buzón son de otra zona horaria. */
export const searchSince = (cutoff) => new Date(Date.parse(`${cutoff}T00:00:00.000Z`) - DAY);
