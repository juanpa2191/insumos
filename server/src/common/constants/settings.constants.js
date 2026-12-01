// Parámetros generales (tbl_settings). Cada clave la crea una migración y se declara aquí con su
// validación: desde la aplicación solo se edita el valor (docs/specs/SPEC_CATALOGO_PRODUCTOS.md).
// seed.js crea las claves que falten con su valor inicial, sin pisar lo que el usuario cambió.
//
// type "integer": entero entre min y max. Un tipo nuevo se agrega en parseSettingValue.

export const SETTINGS = Object.freeze({
  EXPIRY_WARNING_MONTHS: Object.freeze({
    id: 1,
    key: "EXPIRY_WARNING_MONTHS",
    name: "Meses de aviso antes del vencimiento",
    defaultValue: "6",
    type: "integer",
    min: 1,
    max: 36,
    invalidMessage: "Los meses de aviso deben ser un entero entre 1 y 36.",
  }),
});

const BY_KEY = new Map(Object.values(SETTINGS).map((s) => [s.key, s]));

export const settingByKey = (key) => BY_KEY.get(key);

/**
 * Valida y normaliza el valor de un parámetro. Devuelve el texto a guardar o null si no es válido.
 * Recibe texto (como llega del cliente y como se guarda).
 */
export const parseSettingValue = (definition, raw) => {
  const text = typeof raw === "string" || typeof raw === "number" ? String(raw).trim() : "";
  if (definition.type === "integer") {
    if (!/^\d{1,9}$/.test(text)) return null;
    const value = Number.parseInt(text, 10);
    return value >= definition.min && value <= definition.max ? String(value) : null;
  }
  return null;
};
