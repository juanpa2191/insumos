// Motivos de las transiciones manuales de los workflows (WORKFLOW_STANDARD, regla 11), por ámbito.
// Catálogo versionado con el código, como los tipos de producto: la migración 0024 los siembra,
// seed.js los repara y test/common/constants/catalogs.test.js verifica que coincidan. Un ámbito
// nuevo agrega sus motivos aquí y en una migración (los de venta, 0026).

export const REASON_SCOPES = Object.freeze({
  PURCHASE_CANCEL: "PURCHASE_CANCEL",
  SALE_CANCEL: "SALE_CANCEL",
  CHARGE_ACCOUNT_CANCEL: "CHARGE_ACCOUNT_CANCEL",
});

const reason = (id, scope, key, name, requiresObservation, order) => Object.freeze({ id, scope, key, name, requiresObservation, order });

export const TRANSITION_REASONS = Object.freeze({
  PURCHASE_TYPING_ERROR: reason(1, REASON_SCOPES.PURCHASE_CANCEL, "TYPING_ERROR", "Error al registrar", false, 1),
  PURCHASE_DUPLICATED: reason(2, REASON_SCOPES.PURCHASE_CANCEL, "DUPLICATED", "Compra registrada dos veces", false, 2),
  PURCHASE_SUPPLIER_RETURN: reason(3, REASON_SCOPES.PURCHASE_CANCEL, "SUPPLIER_RETURN", "Devolución total al proveedor", false, 3),
  PURCHASE_OTHER: reason(4, REASON_SCOPES.PURCHASE_CANCEL, "OTHER", "Otro (explicar)", true, 4),
  SALE_TYPING_ERROR: reason(5, REASON_SCOPES.SALE_CANCEL, "TYPING_ERROR", "Error al registrar", false, 1),
  SALE_DUPLICATED: reason(6, REASON_SCOPES.SALE_CANCEL, "DUPLICATED", "Venta registrada dos veces", false, 2),
  SALE_CUSTOMER_RETURN: reason(7, REASON_SCOPES.SALE_CANCEL, "CUSTOMER_RETURN", "Devolución total del cliente", false, 3),
  SALE_NOT_DELIVERED: reason(8, REASON_SCOPES.SALE_CANCEL, "NOT_DELIVERED", "No se entregó", false, 4),
  SALE_OTHER: reason(9, REASON_SCOPES.SALE_CANCEL, "OTHER", "Otro (explicar)", true, 5),
  // Cuenta de cobro (0031).
  CHARGE_ACCOUNT_DATA_ERROR: reason(10, REASON_SCOPES.CHARGE_ACCOUNT_CANCEL, "DATA_ERROR", "Error en los datos", false, 1),
  CHARGE_ACCOUNT_SALE_REDONE: reason(11, REASON_SCOPES.CHARGE_ACCOUNT_CANCEL, "SALE_REDONE", "Venta anulada o rehecha", false, 2),
  CHARGE_ACCOUNT_OTHER: reason(12, REASON_SCOPES.CHARGE_ACCOUNT_CANCEL, "OTHER", "Otro (explicar)", true, 3),
});

const BY_ID = new Map(Object.values(TRANSITION_REASONS).map((r) => [r.id, r]));

/** El motivo por id, o undefined. */
export const transitionReasonById = (id) => BY_ID.get(Number(id));

/** Motivos de un ámbito, en su orden. */
export const reasonsOfScope = (scope) => Object.values(TRANSITION_REASONS).filter((r) => r.scope === scope).sort((a, b) => a.order - b.order);

/** Fila de tbl_transition_reasons para el seed (y para comparar con la migración). */
export const transitionReasonRow = (r) => ({
  trr_id: r.id,
  trr_scope: r.scope,
  trr_key: r.key,
  trr_name: r.name,
  trr_requires_observation: r.requiresObservation,
  trr_order: r.order,
});
