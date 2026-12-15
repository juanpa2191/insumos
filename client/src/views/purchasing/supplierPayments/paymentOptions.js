// Nombres, colores y pestañas de los pagos a proveedores (docs/specs/SPEC_PAGOS_PROVEEDORES.md). El estado y
// las acciones de cada pago los decide el servidor.
export const PAYMENT_STATE_COLORS = Object.freeze({ PENDING: 'error', PARTIAL: 'warning', PAID: 'success' });

export const PAYMENT_STATE_TABS = [
  { value: null, label: 'Todas' },
  { value: 'PENDING', label: 'Pendientes' },
  { value: 'PARTIAL', label: 'Abonadas' },
  { value: 'PAID', label: 'Pagadas' }
];

export const STATE_TABS = [
  { value: null, label: 'Todos' },
  { value: 'REGISTERED', label: 'Registrados' },
  { value: 'CANCELLED', label: 'Anulados' }
];

export const METHOD_OPTIONS = [
  { value: 'TRANSFER', label: 'Transferencia' },
  { value: 'DEPOSIT', label: 'Consignación' },
  { value: 'CASH', label: 'Efectivo' }
];

export const SUPPORT_OPTIONS = [
  { value: 'WITHOUT', label: 'Sin soporte' },
  { value: 'WITH', label: 'Con soporte' }
];

export const MAX_ATTACHMENTS = 10;
export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;

/** Importe completo con hasta 2 decimales: lo que acepta el servidor. */
export const MONEY = /^\d{1,16}(\.\d{1,2})?$/;

/** "1,2 MB" o "340 KB". */
export const fileSizeText = (bytes) =>
  bytes >= 1024 * 1024
    ? `${(bytes / (1024 * 1024)).toLocaleString('es-CO', { maximumFractionDigits: 1 })} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;
