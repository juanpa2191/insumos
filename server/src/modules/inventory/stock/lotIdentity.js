// Marca, laboratorio y registro sanitario de la mercancía de un lote (DESGLOSE_LOTE_MARCA_REGISTRO).
// Un lote con número los guarda desde la compra que lo creó y no cambian; un lote sin número (producto
// que no maneja lote) no los guarda: se leen del producto. Un lote con número y un dato vacío significa
// "sin dato", nunca "el del producto".

/** Lo que se lee del lote y del producto para armar la identidad (selects de Prisma). */
export const LOT_IDENTITY_SELECT = Object.freeze({
  lot_number: true,
  lot_sanitary_registration: true,
  tbl_brands: { select: { bra_name: true } },
  tbl_laboratories: { select: { lab_name: true } },
});
export const PRODUCT_IDENTITY_SELECT = Object.freeze({
  prd_sanitary_registration: true,
  tbl_brands: { select: { bra_name: true } },
  tbl_laboratories: { select: { lab_name: true } },
});

/**
 * @param {object|null} lot      Con LOT_IDENTITY_SELECT (o nulo: servicio o línea sin lote).
 * @param {object} product       Con PRODUCT_IDENTITY_SELECT.
 * @returns {{ brandName: string|null, laboratoryName: string|null, sanitaryRegistration: string|null }}
 */
export const lotIdentity = (lot, product) => {
  const source = lot?.lot_number
    ? { brand: lot.tbl_brands, laboratory: lot.tbl_laboratories, registration: lot.lot_sanitary_registration }
    : { brand: product?.tbl_brands, laboratory: product?.tbl_laboratories, registration: product?.prd_sanitary_registration };
  return {
    brandName: source.brand?.bra_name ?? null,
    laboratoryName: source.laboratory?.lab_name ?? null,
    sanitaryRegistration: source.registration || null,
  };
};

/** Registro sanitario comparable: sin espacios en los extremos, en mayúsculas; vacío = null. */
export const registrationKey = (value) => (typeof value === "string" && value.trim() ? value.trim().toUpperCase() : null);
