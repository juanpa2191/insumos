# Spec: pagos a proveedores con sus soportes

> Aprobada por el usuario el 2026-12-15. Workflow (nivel 3) que lee y protege las compras (nivel 4 en el registro). Área `purchasing/`, módulo `supplierPayments`.

## Objetivo

Saber qué facturas de compra están pagadas, cuáles no y cuánto se debe a cada proveedor, con el comprobante de cada pago guardado junto a la factura.

## Decisiones

| # | Tema | Decisión | Quién |
| --- | --- | --- | --- |
| 1 | Módulo | **Aparte de Compras**, con su opción en el menú. La pantalla de Compras no cambia | Usuario, 2026-12-15 |
| 2 | Un pago, varias facturas | **Sí**, del mismo proveedor; y una factura, varios pagos | Usuario, 2026-12-15 |
| 3 | "Fecha de pago" de la compra | **No se cambia.** La fecha de cada pago es propia del pago | Usuario, 2026-12-15 |
| 4 | Valor del pago | Es la suma de lo aplicado a sus facturas: no hay anticipos ni saldo a favor | Planificación |
| 5 | Qué facturas reciben pagos | Compras en borrador o confirmadas (se puede pagar antes de recibir la mercancía), no las anuladas ni eliminadas | Planificación |
| 6 | Estado de pago | Se calcula, no se guarda: `PENDING` (sin pagos), `PARTIAL` (abonada), `PAID` (saldo 0) | Planificación |
| 7 | Soporte | Uno o varios (foto o PDF, hasta 5 MB, hasta 10 por pago). No es obligatorio: sin soporte, el pago se marca "Sin soporte" | Planificación |
| 8 | Corregir un pago | Se anula con motivo y se registra otro; no se edita. Los soportes sí se agregan o quitan mientras el pago no esté anulado | Planificación |
| 9 | Dónde viven los archivos | En la base de datos | [DEC-046](../../engineering/decisiones/DEC-046-soportes-en-base-de-datos.md) |
| 10 | Compras anteriores | Quedan pendientes: no hay información de sus pagos | Planificación |

Fuera de esta etapa: plazos y avisos de vencimiento del pago, anticipos, conciliación bancaria.

## Datos (migración 0046)

`tbl_supplier_payments` (`spm`), `tbl_supplier_payment_invoices` (`spi`: pago, compra, valor), `tbl_supplier_payment_attachments` (`spf`) y `tbl_supplier_payment_status_history` (`sph`). Número visible: `PP-000001`. Medios: efectivo (`CASH`), consignación (`DEPOSIT`), transferencia (`TRANSFER`).

## Estados y transiciones

| Acción | Desde → hacia | Permiso | Guardas (bajo bloqueo) |
| --- | --- | --- | --- |
| `save_supplier_payment` | → `REGISTERED` | `create` (321) | Fecha no futura; todas las compras son del proveedor, vivas y no anuladas; ningún valor supera el saldo de su factura |
| `cancel_supplier_payment` | `REGISTERED` → `CANCELLED` | `cancel` (322) | Motivo del catálogo; "Otro" exige explicación. Las facturas recuperan su saldo |

`CANCELLED` es terminal.

## Protección de la compra

Con pagos vigentes, una compra:

- no se anula ni se elimina (409 que nombra los pagos);
- si es borrador, no cambia de proveedor ni baja su total por debajo de lo pagado (409).

## Bloqueos, concurrencia e idempotencia

- Registrar bloquea las `COMPRA`s: dos pagos a la vez sobre la misma factura se ponen en fila y el segundo ve el saldo nuevo.
- Anular y agregar o quitar soportes bloquean `PAGO_PROVEEDOR`. Ningún flujo bloquea las dos entidades. Anular solo libera saldo: un registro simultáneo a lo sumo ve menos saldo del que hay.
- Registrar, anular y agregar un soporte exigen `Idempotency-Key`.

## API (`/api/purchasing/supplierPayments`)

| Ruta | Permiso | Qué hace |
| --- | --- | --- |
| `POST pagination_payable_invoices` | 320 | Facturas con total, pagado, saldo y estado; conteos por estado y totales del filtro |
| `GET get_invoice_payments?purId=` | 320 | Pagos vigentes y anulados de una factura, con sus soportes |
| `POST pagination_supplier_balances` | 320 | Un renglón por proveedor con saldo: facturas por pagar y cuánto se debe |
| `GET get_payable_suppliers` | 320 | Proveedores con compras y su saldo (filtro y formulario) |
| `GET get_open_invoices?supId=` | 321 | Facturas con saldo del proveedor, la más antigua primero |
| `POST calculate_supplier_payment` | 321 | Total de lo que se está repartiendo (el cliente no suma, DEC-024) |
| `POST save_supplier_payment` | 321 | Registra el pago |
| `POST pagination_supplier_payments`, `POST export_supplier_payments` | 320, 323 | Pagos; Excel y PDF |
| `GET get_supplier_payment?spmId=` | 320 | Detalle |
| `POST cancel_supplier_payment`, `GET get_cancel_reasons` | 322, sesión | Anular |
| `POST upload_payment_attachment?spmId=&name=` | 321 | Un archivo en binario |
| `GET get_payment_attachment?spfId=` | 320 | Los bytes del soporte |
| `PUT delete_payment_attachment` | 321 | Quita el soporte (eliminación lógica, con bitácora) |

Las fotos se validan por la firma del archivo, se reescriben en JPEG de hasta 2.000 px (sin metadatos) y los PDF se entregan como descarga.

## Pantalla (menú Operación → Pagos a proveedores)

Tres pestañas, en la URL (`?tab=`): **Facturas** (estado de pago, saldo y "Registrar pago" desde la factura), **Por proveedor** (cuánto se debe; abre sus facturas) y **Pagos** (todos, con sus soportes). Pensada primero para el teléfono: "Tomar foto" abre la cámara.

## Escenarios de fallo

| Escenario | Resultado |
| --- | --- |
| Pagar más que el saldo | 400 con la factura y su saldo |
| Dos pagos simultáneos que suman más que el saldo | Uno se registra; el otro, 400 |
| Factura de otro proveedor, anulada o eliminada | 400 |
| Reintento con la misma clave | La misma respuesta, sin otro pago |
| Pago guardado pero un archivo no subió | El pago queda "Sin soporte" o con los que subieron; se agrega desde el detalle |
| Archivo que no es imagen ni PDF, o de más de 5 MB | 400 |

## Desglose

| # | Tarea | Capa |
| --- | --- | --- |
| 1 | Migración 0046, `db pull`, constantes (permisos, motivos, bitácora, `LOCK_ORDER`) y seed | BD |
| 2 | `supplierPaymentsTerms.js` con su test | Servidor |
| 3 | `purchasePayments.js` y las guardas en `purchases.service.js` | Servidor |
| 4 | Consultas de facturas y saldos (`payableInvoices.service.js`) | Servidor |
| 5 | Registrar, anular, listar y exportar (`supplierPayments.service.js`) | Servidor |
| 6 | Soportes (`paymentAttachments.service.js`) | Servidor |
| 7 | API y pantalla `views/purchasing/supplierPayments/` | Cliente |
| 8 | Pruebas en vivo y documentación | Docs |
