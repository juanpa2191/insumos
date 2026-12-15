// Parámetros generales (tbl_settings). Cada clave la crea una migración y se declara aquí con su
// validación: desde la aplicación solo se edita el valor (docs/specs/SPEC_CATALOGO_PRODUCTOS.md).
// seed.js crea las claves que falten con su valor inicial, sin pisar lo que el usuario cambió.
//
// type "integer": entero entre min y max. type "text": texto de hasta maxLength caracteres (multiline
// para los largos), obligatorio salvo required: false. type "date": "AAAA-MM-DD", un día real. Un tipo nuevo se agrega en parseSettingValue.
// group: sección de la pantalla de parámetros.

export const SETTING_GROUPS = Object.freeze({ GENERAL: "General", PURCHASING: "Compras", COMPANY: "Empresa: cuenta de cobro" });

const integer = (id, key, name, defaultValue, min, max, invalidMessage, group = SETTING_GROUPS.GENERAL) =>
  Object.freeze({ id, key, name, defaultValue, type: "integer", min, max, invalidMessage, group });

const date = (id, key, name, defaultValue, invalidMessage, group) => Object.freeze({ id, key, name, defaultValue, type: "date", invalidMessage, group });

const text = (id, key, name, defaultValue, maxLength, { multiline = false, required = true } = {}) =>
  Object.freeze({
    id,
    key,
    name,
    defaultValue,
    type: "text",
    maxLength,
    multiline,
    required,
    group: SETTING_GROUPS.COMPANY,
    invalidMessage: required ? `${name}: escribe de 1 a ${maxLength} caracteres.` : `${name}: máximo ${maxLength} caracteres.`,
  });

// Valores iniciales: los de la cuenta de cobro de muestra N. 6324 (DESGLOSE_COBRO_ETAPA1, U2), como en 0032.
export const SETTINGS = Object.freeze({
  EXPIRY_WARNING_MONTHS: integer(1, "EXPIRY_WARNING_MONTHS", "Meses de aviso antes del vencimiento", "6", 1, 36, "Los meses de aviso deben ser un entero entre 1 y 36."),
  COMPANY_ISSUER_NAME: text(2, "COMPANY_ISSUER_NAME", "Nombre del emisor", "LUIS FERNANDO SOLANO A.", 120),
  COMPANY_NIT: text(3, "COMPANY_NIT", "NIT del emisor", "85.469.217-4", 30),
  COMPANY_PERSON_TYPE: text(4, "COMPANY_PERSON_TYPE", "Tipo de persona", "PERSONA NATURAL", 60),
  COMPANY_REGIME: text(5, "COMPANY_REGIME", "Régimen", "RÉGIMEN SIMPLIFICADO", 60),
  COMPANY_VAT_CONDITION: text(6, "COMPANY_VAT_CONDITION", "Condición frente al IVA", "NO DECLARANTE DE IVA", 60),
  COMPANY_TRADE_NAME: text(7, "COMPANY_TRADE_NAME", "Nombre comercial", "INSUMO MÉDICO-HOSPITALARIO", 120),
  COMPANY_DESCRIPTION: text(
    8,
    "COMPANY_DESCRIPTION",
    "Descripción de la empresa (encabezado)",
    "DISTRIBUIDORA INDEPENDIENTE DEDICADA AL SUMINISTRO DE MEDICAMENTOS E INSUMOS INTRA-HOSPITALARIO CONFIABLES Y SEGUROS PARA LAS INSTITUCIONES DEDICADAS A LA ATENCIÓN EN SALUD HUMANA Y VETERINARIA. PROVEEMOS EQUIPOS Y/O ACCESORIOS BIO-MÉDICOS DE CALIDAD. SE OFRECE ASISTENCIA TÉCNICA EN EL MANTENIMIENTO PREVENTIVO, CORRECTIVO, CALIBRACIÓN Y VALIDACIÓN DE EQUIPOS MÉDICOS",
    1000,
    { multiline: true, required: false }
  ),
  COMPANY_ADDRESS: text(9, "COMPANY_ADDRESS", "Dirección", "DIAGONAL 79 N. 9-133. MEDELLÍN", 200),
  COMPANY_MOBILE: text(10, "COMPANY_MOBILE", "Celular", "304 387 7788", 30, { required: false }),
  COMPANY_PHONE: text(11, "COMPANY_PHONE", "Teléfono", "(604) 5814964", 30, { required: false }),
  COMPANY_EMAIL: text(12, "COMPANY_EMAIL", "Correo electrónico", "solano74.andrade@gmail.com", 120, { required: false }),
  COMPANY_BANK_ACCOUNT: text(13, "COMPANY_BANK_ACCOUNT", "Cuenta para pagos por transferencia", "CUENTA DE AHORRO N. 268-707-405-99 BANCOLOMBIA", 200, { required: false }),
  CHARGE_ACCOUNT_FORMAT: text(14, "CHARGE_ACCOUNT_FORMAT", "Formato de la cuenta de cobro", "FORMATO N.04.", 60, { required: false }),
  PAYMENT_TERM_DAYS: integer(15, "PAYMENT_TERM_DAYS", "Plazo máximo de pago (días)", "7", 1, 120, "El plazo de pago debe ser un entero entre 1 y 120 días.", SETTING_GROUPS.COMPANY),
  CHARGE_ACCOUNT_LEGAL_TEXT: text(
    16,
    "CHARGE_ACCOUNT_LEGAL_TEXT",
    "Observación de la cuenta de cobro",
    "INSUMOS, ACCESORIOS Y/O CONSUMIBLES NO TIENEN GARANTÍA O DEVOLUCIÓN DE DINERO. GARANTÍA SOLO SE ACEPTA DEVOLUCIONES SI ES POR DEFECTO DE FÁBRICA. NO SE ACEPTAN RECLAMOS 24 HORAS DESPUÉS DE LA VENTA. UNA VEZ PASADO ESE TIEMPO SE CONSIDERA QUE EL INSUMO Y/O ACCESORIOS SON ACEPTADOS PLENAMENTE POR EL COMPRADOR. PARA EFECTOS DE LA GARANTÍA NO SE ACEPTAN DEVOLUCIONES PAQUETES ABIERTOS O DESTAPADOS O INCOMPLETOS. ASPECTOS LEGALES: ESTA CUENTA DE COBRO SE ASIMILA EN TODOS SUS EFECTOS LEGALES A UNA LETRA DE CAMBIO SEGÚN EL ARTÍCULO 774 DEL CÓDIGO DE COMERCIO. LA DEMORA EN EL PAGO OCASIONARÁ UN INTERÉS MENSUAL DE ACUERDO A LA TASA MÁXIMA LEGAL AUTORIZADA. ESTA CUENTA DE COBRO TIENE EFECTOS LEGALES",
    2000,
    { multiline: true, required: false }
  ),
  // Primer número del sistema (U3, P1): la siguiente cuenta es el mayor entre este y la última emitida + 1.
  CHARGE_ACCOUNT_FIRST_NUMBER: integer(
    17,
    "CHARGE_ACCOUNT_FIRST_NUMBER",
    "Primer número de cuenta de cobro",
    "6325",
    1,
    999_999_999,
    "El número de cuenta de cobro debe ser un entero entre 1 y 999.999.999.",
    SETTING_GROUPS.COMPANY
  ),
  // Primer número de las notas (DESGLOSE_COBRO_ETAPA2, U3): mismo cálculo que la cuenta de cobro.
  CREDIT_NOTE_FIRST_NUMBER: integer(
    18,
    "CREDIT_NOTE_FIRST_NUMBER",
    "Primer número de nota crédito",
    "1",
    1,
    999_999_999,
    "El número de nota crédito debe ser un entero entre 1 y 999.999.999.",
    SETTING_GROUPS.COMPANY
  ),
  DEBIT_NOTE_FIRST_NUMBER: integer(
    19,
    "DEBIT_NOTE_FIRST_NUMBER",
    "Primer número de nota débito",
    "1",
    1,
    999_999_999,
    "El número de nota débito debe ser un entero entre 1 y 999.999.999.",
    SETTING_GROUPS.COMPANY
  ),
  // Solo entran las facturas electrónicas emitidas desde este día (SPEC_FACTURAS_CORREO, P5).
  INVOICE_MAIL_CUTOFF_DATE: date(20, "INVOICE_MAIL_CUTOFF_DATE", "Fecha de corte de facturas por correo", "2027-01-01", "La fecha de corte no es válida.", SETTING_GROUPS.PURCHASING),
});

const BY_KEY = new Map(Object.values(SETTINGS).map((s) => [s.key, s]));

export const settingByKey = (key) => BY_KEY.get(key);

/** Claves de la empresa que se copian en la cuenta de cobro al emitirla (INV-B3). */
export const ISSUER_SETTING_KEYS = Object.freeze(Object.values(SETTINGS).filter((s) => s.group === SETTING_GROUPS.COMPANY && s.type === "text").map((s) => s.key));

/**
 * Valida y normaliza el valor de un parámetro. Devuelve el texto a guardar o null si no es válido.
 * Recibe texto (como llega del cliente y como se guarda).
 */
const parseInteger = (definition, value) => {
  if (!/^\d{1,9}$/.test(value)) return null;
  const number = Number.parseInt(value, 10);
  return number >= definition.min && number <= definition.max ? String(number) : null;
};

const parseText = (definition, raw, value) => {
  if (raw !== null && raw !== undefined && typeof raw !== "string") return null;
  if (value.length > definition.maxLength || (definition.required && !value)) return null;
  return value;
};

/** "AAAA-MM-DD" de un día que existe (2027-02-30 no) entre 2000 y 2099. */
const parseDate = (value) => {
  if (!/^20\d{2}-\d{2}-\d{2}$/.test(value)) return null;
  const day = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(day.getTime()) && day.toISOString().slice(0, 10) === value ? value : null;
};

export const parseSettingValue = (definition, raw) => {
  const value = typeof raw === "string" || typeof raw === "number" ? String(raw).trim() : "";
  if (definition.type === "integer") return parseInteger(definition, value);
  if (definition.type === "date") return parseDate(value);
  if (definition.type === "text") return parseText(definition, raw, value);
  return null;
};
