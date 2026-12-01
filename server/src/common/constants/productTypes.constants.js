// Tipos de producto (docs/specs/SPEC_CATALOGO_PRODUCTOS.md). Catálogo versionado con el código, como
// los estados (DEC-025): la migración 0004 los siembra, seed.js los repara, y
// test/common/constants/catalogs.test.js verifica que coincidan. Las reglas del producto leen estos
// indicadores, nunca el id ni el nombre.
//
// - usesSerial:          sus productos registran número de serie (opcional) al recibir mercancía.
// - isMedication:        pide forma farmacéutica, principios activos y vías de administración.
// - tracksStock:         maneja inventario. false = servicio (domicilio): sin lote ni vencimiento.
// - defaultTracksLot / defaultTracksExpiry: valor inicial de las casillas del producto.

const type = (id, key, name, usesSerial, isMedication, tracksStock, defaultTracksLot, defaultTracksExpiry) =>
  Object.freeze({ id, key, name, usesSerial, isMedication, tracksStock, defaultTracksLot, defaultTracksExpiry });

export const PRODUCT_TYPES = Object.freeze({
  MEDICAL_SUPPLY: type(1, "MEDICAL_SUPPLY", "Insumo médico", false, false, true, true, true),
  MEDICATION: type(2, "MEDICATION", "Medicamento", false, true, true, true, true),
  EQUIPMENT: type(3, "EQUIPMENT", "Equipo médico", true, false, true, false, false),
  INSTRUMENT: type(4, "INSTRUMENT", "Instrumental", false, false, true, true, false),
  LAB_REAGENT: type(5, "LAB_REAGENT", "Reactivo e insumo de laboratorio", false, false, true, true, true),
  CHEMICAL: type(6, "CHEMICAL", "Químico", false, false, true, true, true),
  SERVICE: type(7, "SERVICE", "Servicio", false, false, false, false, false),
});

const BY_ID = new Map(Object.values(PRODUCT_TYPES).map((t) => [t.id, t]));

/** El tipo por id, o undefined si no existe. */
export const productTypeById = (id) => BY_ID.get(Number(id));

/** Fila de tbl_product_types para el seed (y para comparar con la migración). */
export const productTypeRow = (t) => ({
  pty_id: t.id,
  pty_key: t.key,
  pty_name: t.name,
  pty_uses_serial: t.usesSerial,
  pty_is_medication: t.isMedication,
  pty_tracks_stock: t.tracksStock,
  pty_default_tracks_lot: t.defaultTracksLot,
  pty_default_tracks_expiry: t.defaultTracksExpiry,
});
