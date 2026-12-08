# Desglose en tareas: marca, laboratorio y registro sanitario por lote

**Propuesta aprobada:** el usuario la aprobó el 2026-12-07. Desde la compra, cada lote guarda su marca, su laboratorio y su registro sanitario (INVIMA o ICA). En la venta, el buscador muestra una opción por lote con existencia. Decisiones del usuario: se incluye el laboratorio; un lote repetido con datos distintos se bloquea; el producto sigue con un solo precio de venta.
**Clasificación:** operación entre módulos (nivel 4). Toca la BD, compras (que crea los lotes), inventario, ventas y la cuenta de cobro.

## Motivo

Hoy la marca, el laboratorio y el registro sanitario son de la ficha del producto. En las compras de 2026, 64 de los 165 productos con registro llegaron con más de un registro: otro fabricante, una renovación (-R1, -R2) o un vital no disponible. La venta y la cuenta de cobro imprimían el registro actual del producto para todos los lotes.

## Decisiones fijadas (ninguna tarea las cambia)

| Tema | Decisión |
| --- | --- |
| Migración | `0041_add_lot_identity.sql`. `tbl_purchase_lines`: `bra_id` int NULL (FK `tbl_purchase_lines_bra_id` → `tbl_brands`), `lab_id` int NULL (FK `tbl_purchase_lines_lab_id` → `tbl_laboratories`), `pul_sanitary_registration` varchar(100) NULL, después de `pul_expiry_date`. `tbl_inventory_lots`: `bra_id`, `lab_id` (FK `tbl_inventory_lots_bra_id`, `tbl_inventory_lots_lab_id`) y `lot_sanitary_registration` varchar(100), después de `lot_expiry_date`. Sin índices propios: ninguna consulta filtra por ellas, y bastan los implícitos de las FK |
| Datos existentes | La migración copia la marca, el laboratorio y el registro del producto a todos los lotes y a todas las líneas de compra que ya existen. En compras confirmadas es una aproximación: antes no se guardaba el dato |
| Productos sin lote | Si el producto no maneja lote (`prd_tracks_lot = 0`), la línea de compra guarda los tres datos en NULL y el lote sin número no los usa: se muestran los del producto. Es la misma regla que ya sigue `pul_lot_number` |
| De dónde se leen | Una sola función, `lotIdentity(lot, product)` en `server/src/modules/inventory/stock/lotIdentity.js`. Si el lote tiene número, devuelve `{ brandName, laboratoryName, sanitaryRegistration }` del lote. Si no lo tiene, los del producto. Un lote con número y marca NULL **no** cae a la del producto: significa "sin marca" |
| Valor propuesto en la compra | Si la línea del body **no trae** `braId`, `labId` o `sanitaryRegistration` (`undefined`), el servidor toma el del producto. Si lo trae en `null` o vacío, queda vacío. Así los scripts de carga siguen funcionando. El cliente los llena con los del producto al agregar la línea, y con los del lote al elegir un lote ya recibido |
| Validación | `lines.*.braId` y `lines.*.labId` son ids opcionales que aceptan nulo. `lines.*.sanitaryRegistration` es texto opcional de hasta 100 caracteres, en mayúsculas y sin espacios en los extremos (igual que el producto). Una marca o un laboratorio eliminados (`sta_id` eliminado) o inexistentes dan 400 `"La marca de {código} no está disponible."` o `"El laboratorio de {código} no está disponible."` |
| Lote repetido | `obtainLot` (al confirmar), con el producto bloqueado. Si el lote ya existe y difiere en vencimiento (regla vigente), marca, laboratorio o registro (comparación sin espacios en los extremos, sin distinguir mayúsculas, vacío = NULL), da 409 `"El lote {lote} de {código} ya existe con marca {marca}, laboratorio {laboratorio} y registro {registro}. Corrige la línea o usa otro número de lote."`. Un dato vacío se escribe "sin dato" |
| Lote nuevo | `obtainLot` lo crea con los tres datos de la línea |
| Buscador de la venta | `GET /api/sales/sales/search_sale_products` devuelve **una opción por lote vendible**: con existencia, no vencido a la fecha, ordenadas por nombre del producto y luego FEFO. Los servicios siguen con una opción. Campos de cada opción: `value` (`"{prdId}-{lotId}"`, o `"{prdId}"` en un servicio), `prdId`, `lotId` (nulo en un servicio), `label`, `code`, `name`, `salePrice`, `tracksStock`, `usesSerial`, `available` (existencia **del lote**), `lotNumber`, `expiryDate`, `brandName`, `laboratoryName`, `sanitaryRegistration`. El tope de 30 sigue siendo por **producto** |
| Precio | Sin cambios: un precio por producto en la venta (`assertSinglePricePerProduct`) |
| Venta | `getAvailableLots` y la línea del detalle de la venta suman `brandName`, `laboratoryName` y `sanitaryRegistration` vía `lotIdentity` |
| Cuenta de cobro | `linesFromSale` arma la descripción con `lotIdentity`. Las cuentas ya emitidas no cambian: guardan su texto |
| Existencias | El detalle de lotes de `inventory/stock` suma los tres datos |
| Exportación de compras | Detalle: columnas "Marca", "Laboratorio", "Registro sanitario" después de "Vencimiento" |

## Orden y dependencias

| # | Tarea | Depende de | Capa |
| --- | --- | --- | --- |
| 1 | Migración 0041; arrancar el servidor (aplica la migración); `npx prisma db pull`; renombrar relaciones si `db pull` genera nombres ilegibles | — | BD |
| 2 | `lotIdentity.js` con tests; `obtainLot` con los tres datos y el 409; tests de `stockLedger` | 1 | Servidor |
| 3 | Compras: validación, `resolveLines` (valor propuesto, solo con lote), verificación de marca y laboratorio en `savePurchase`, `confirmPurchase` pasa los datos a `obtainLot`, DTO de la línea, `getProductLots`, exportación y bitácora (`linesText`); tests | 2 | Servidor |
| 4 | Ventas: `searchSaleProducts` por lote, `getAvailableLots`, línea del detalle; tests | 2 | Servidor |
| 5 | Cobro (`linesFromSale`) e inventario (lotes de existencias); tests | 2 | Servidor |
| 6 | Cliente, compra: marca, laboratorio y registro en la línea (propuestos del producto o del lote elegido), detalle y vista previa | 3 | Cliente |
| 7 | Cliente, venta: buscador con una opción por lote (agrega en ese lote), lote de la línea, detalle y vista previa con marca y registro; existencias | 4, 5 | Cliente |
| 8 | Documentación: `SPEC_COMPRAS`, `SPEC_VENTAS`, `PROJECT_STATE` | 7 | Docs |

**Verificación de cada tarea:** `cd server && npm run lint && npm test`; en la 6 y la 7, además, `cd client && npm run lint && npm run build`. Al final, prueba en vivo:
- Comprar dos lotes del mismo producto con registros distintos y confirmar.
- Confirmar una compra con un lote ya existente y otro registro: 409.
- Ver las dos opciones en el buscador de la venta, despachar y emitir la cuenta de cobro con el registro de cada lote.
- Revisar en el navegador a 360 y 390 px.

**Si una ficha no alcanza:** parar y reportar qué falta.
