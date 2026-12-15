# Spec: compras e inventario base

> **Aprobada** (2026-12-01). Desglose: [`DESGLOSE_COMPRAS.md`](DESGLOSE_COMPRAS.md). Plantilla: [`WORKFLOW_TEMPLATE`](../../engineering/templates/WORKFLOW_TEMPLATE.md). Fuentes: [DEC-039](../../engineering/decisiones/DEC-039-areas-dominio-insumos.md), [`ANALISIS_PORTAFOLIO.md`](../info/ANALISIS_PORTAFOLIO.md), [`SPEC_PROVEEDORES.md`](SPEC_PROVEEDORES.md) y las decisiones del usuario de esta fecha.

## Propósito

Registrar lo que se le compra a cada proveedor, con sus costos, lotes y vencimientos, y que esa mercancía **entre al inventario**. Con eso se sabe qué hay en existencia, de qué lote y cuándo vence, y cuánto costó cada producto con cada proveedor.

## Decisiones del usuario

| # | Decisión | Efecto |
| --- | --- | --- |
| 1 | **Solo se registra lo recibido** | Sin orden de compra previa: la compra es la factura del proveedor con lo que llegó. DEC-039 prevé también órdenes de compra; quedan para después, sin cambiar este modelo |
| 2 | **Los pagos al proveedor no se controlan aquí** | Desde el 2026-12-15 van en un módulo aparte, "Pagos a proveedores" ([SPEC_PAGOS_PROVEEDORES](SPEC_PAGOS_PROVEEDORES.md)). Una compra con pagos no se anula ni se elimina |
| 3 | **Costo unitario + IVA por línea** | Cada línea: costo unitario sin IVA y tarifa de IVA (0 si no aplica). El servidor calcula subtotal, IVA y total por línea y los suma (DEC-024) |
| 4 | **El precio de compra por proveedor se actualiza solo** | Cada compra confirmada deja el último costo de ese producto con ese proveedor. Se propone al comprar y se ve en el producto |
| 5 | **Menú "Operación"** | Grupo nuevo para Compras y Existencias (y después Ventas) |
| 6 | **Códigos de barras, con pistola y con cámara** | Buscar un producto en una compra (y después en una venta) es lento. Se lee el código con una pistola USB o Bluetooth (escribe como un teclado) o con la cámara del celular |
| 7 | **Varios códigos por producto** | El mismo producto puede llegar de distintos fabricantes con códigos distintos. Un código pertenece a un solo producto |
| 8 | **El código GS1 llena el lote y el vencimiento** | Si el código trae lote y vencimiento (DataMatrix o GS1-128 de los medicamentos), se llenan solos en la línea |
| 9 | **Número de factura tal como viene** | Con su prefijo: `FV-001`, `FAV-452135` |
| 10 | **Lote propuesto (2026-12-02)** | El usuario pidió guardar el lote y el vencimiento en el producto para no digitarlos en cada compra. Se decidió no hacerlo: el lote es de la mercancía recibida y un producto tiene varios a la vez (aviso de vencimiento, kardex y trazabilidad hacia el cliente). En su lugar, al agregar el producto la línea propone el **último lote recibido** con su vencimiento, y el campo Lote ofrece los lotes ya recibidos. Prioridad: GS1 leído → último lote recibido → vacío. Un lote que creó una compra y cuyas entradas se anularon todas no se propone. Los lotes de los Word se cargaron sin existencia (`server/scripts/importLots.js`) y se proponen desde el primer día |
| 11 | **Marca, laboratorio y registro sanitario por lote (2026-12-07)** | El mismo producto llega con otra marca, otro laboratorio u otro registro (INVIMA, ICA, vital no disponible). La línea de compra los trae, propuestos del producto o del lote ya recibido que se elija, y el lote los guarda al confirmar. El mismo número de lote con otro dato se rechaza (409). Si el producto no maneja lote, se usan los del producto. Detalle: [`DESGLOSE_LOTE_MARCA_REGISTRO`](DESGLOSE_LOTE_MARCA_REGISTRO.md) |

## Clasificación y alcance

| Pieza | Nivel | Área |
| --- | --- | --- |
| Compra (`purchasing/purchases`) | **Workflow con operación entre módulos** (nivel 4): al confirmarse crea lotes y movimientos de inventario y actualiza el costo por proveedor | `purchasing/` (DEC-039) |
| Inventario base (`inventory/stock`) | Lotes, movimientos (kardex) y existencias; solo lectura en pantalla | `inventory/` (DEC-039) |
| Motivos de anulación | Catálogo de semilla | `purchasing/` (solo lectura) |

Primer módulo de `purchasing/` y de `inventory/`: crea sus carpetas (las áreas ya están registradas).

## Modelo

### Compra (`tbl_purchases`, prefijo `pur`)

| Columna | Tipo | Regla |
| --- | --- | --- |
| `pur_id` | int AI | Se muestra como número de compra: `C-000123` |
| `sup_id` | FK → `tbl_suppliers` | Proveedor activo (uno inactivo solo si la compra ya lo tenía) |
| `pur_invoice_number` | varchar(40) | Número de la factura del proveedor **con su prefijo, tal como viene** (`FV-001`, `FAV-452135`): en mayúsculas, sin espacios a los lados; solo letras, dígitos, `-`, `/` y `.`. No se rellenan ceros: `FV-001` y `FV-0001` son facturas distintas |
| `pur_invoice_date` | date | **Fecha de pago** (así se muestra desde la migración 0043; la columna conserva el nombre). Obligatoria, empieza vacía y no puede ser futura ([DESGLOSE_DESCUENTO_FECHA_PAGO](DESGLOSE_DESCUENTO_FECHA_PAGO.md)) |
| `pur_state` | varchar(12), CHECK | `DRAFT` · `CONFIRMED` · `CANCELLED` |
| `pur_subtotal`, `pur_vat`, `pur_total` | decimal(18,2) | Suma de las líneas; los calcula el servidor |
| `pur_discount_percent`, `pur_discount` | decimal(5,2) y decimal(18,2) | Descuento de toda la compra, manual, de 0 a menos de 100 %; se aplica a cada producto (subtotal × %), redondeado a pesos enteros por producto, y **no baja el IVA**; el de la compra es la suma ([DESGLOSE_DESCUENTO_FECHA_PAGO](DESGLOSE_DESCUENTO_FECHA_PAGO.md)) |
| `pur_notes` | varchar(500), nulo | |
| `pur_confirmed_at` | datetime, nulo | CHECK: no nulo ⇔ estado `CONFIRMED` o `CANCELLED` |
| autoría, idempotencia, `sta_id` | estándar | `sta_id` solo para eliminar un borrador (DAT-02) |
| `pur_invoice_active` | generada | `IF(sta_id <> 3 AND pur_state <> 'CANCELLED', CONCAT(sup_id,'-',pur_invoice_number), NULL)` con `UNIQUE`: **una factura de un proveedor se registra una sola vez** |

Mensaje del `UNIQUE`: "Esa factura de ese proveedor ya está registrada."

### Líneas (`tbl_purchase_lines`, prefijo `pul`)

| Columna | Tipo | Regla |
| --- | --- | --- |
| `pul_id`, `pur_id` (FK), `pul_order` | | |
| `prd_id` | FK → `tbl_products` | Producto activo y que maneja inventario (un **servicio** no se compra) |
| `pul_quantity` | int | ≥ 1, en la unidad de venta del producto |
| `pul_unit_cost` | decimal(18,2) | ≥ 0, sin IVA |
| `pul_vat_rate` | decimal(5,2) | 0 a 100. Por defecto: la última tarifa con ese proveedor; si no hay, la del producto; si no, 0 |
| `pul_discount_percent`, `pul_discount` | decimal(5,2) y decimal(18,2) | Descuento del producto, de 0 a menos de 100 %, sobre `cantidad × costo`; **baja la base del IVA**. Se propone el último con el proveedor ([DESGLOSE_DESCUENTO_FECHA_PAGO](DESGLOSE_DESCUENTO_FECHA_PAGO.md)) |
| `pul_subtotal`, `pul_vat`, `pul_total` | decimal(18,2) | `cantidad × costo − pul_discount`, `percentOf(subtotal, tarifa)`, `subtotal − pul_purchase_discount + IVA`. Las calcula el servidor |
| `pul_purchase_discount`, `pul_net_unit_cost` | decimal(18,2) | Parte de la línea en el descuento de la compra; costo unitario con los dos descuentos y sin IVA, que es el que entra al kardex y al historial de precios |
| `pul_lot_number` | varchar(40), nulo | **Obligatorio si el producto maneja lote**; nulo si no |
| `pul_expiry_date` | date, nulo | **Obligatoria si maneja vencimiento**; nula si no. Puede estar vencida (se avisa, no se bloquea) |
| `pul_new_sale_price`, `pul_new_profit_percent` | decimal(18,2) y decimal(5,2), nulos | Precio de venta y porcentaje de ganancia que pasan al producto **al confirmar**; nulos = el producto no cambia. Exigen `admin.products.editPrice` ([SPEC_PRECIO_GANANCIA](SPEC_PRECIO_GANANCIA.md)) |

Un mismo producto puede ir en varias líneas (lotes distintos). Las líneas no tienen autoría propia: se guardan enteras con la compra mientras es borrador.

### Seriales de equipos (`tbl_purchase_line_serials`, prefijo `pls`)

Opcionales, solo para productos de tipo con serial (equipo médico), como se decidió en el catálogo: `pls_serial` varchar(60). Como máximo tantos como la cantidad de la línea, sin repetir en la compra. Al confirmar pasan al inventario (`tbl_inventory_serials`) y no se pueden repetir para el mismo producto.

### Historial (`tbl_purchase_status_history`, prefijo `psh`)

Estado anterior, nuevo, acción, motivo (`trr_id`), observación, autor, fecha y columnas de idempotencia (WORKFLOW_STANDARD, regla 4).

### Motivos de anulación (`tbl_transition_reasons`, prefijo `trr`, semilla)

Ámbito `PURCHASE_CANCEL`: `TYPING_ERROR` "Error al registrar", `DUPLICATED` "Compra registrada dos veces", `SUPPLIER_RETURN` "Devolución total al proveedor", `OTHER` "Otro (explicar)" (exige observación). La tabla queda lista para otros ámbitos (ventas).

### Inventario

| Tabla | Qué es | Columnas clave |
| --- | --- | --- |
| `tbl_inventory_lots` (`lot`) | Un lote de un producto. Para un producto sin lote, un único "lote" con número nulo | `prd_id`, `lot_number` (nulo), `lot_expiry_date` (nula), `lot_created_by_pur_id`. `UNIQUE` (`prd_id`, número o `''`) |
| `tbl_inventory_movements` (`mov`) | Kardex: cada entrada o salida | `lot_id`, `mov_type` (`PURCHASE`, `PURCHASE_CANCEL`, `SALE`, `SALE_CANCEL` desde [SPEC_VENTAS](SPEC_VENTAS.md); ajustes después), `mov_quantity` (con signo), `mov_unit_cost`, `pur_id`/`pul_id`, fecha, autor |
| `tbl_inventory_serials` (`ser`) | Una unidad de un equipo | `prd_id`, `lot_id`, `ser_serial`, `ser_state` (`IN_STOCK`, `CANCELLED`, `SOLD` al despachar una venta), `pul_id`. `UNIQUE` (`prd_id`, serial) entre no anulados |

**La existencia no se guarda: se calcula** sumando los movimientos del lote (CROSS_MODULE_OPERATION, regla 3). Un lote del mismo número con otro vencimiento se rechaza: "El lote {n} de {producto} ya existe con vencimiento {fecha}." Lo mismo con otra marca, otro laboratorio u otro registro sanitario (decisión 11): "El lote {n} de {producto} ya existe con marca {m}, laboratorio {l} y registro {r}. Corrige la línea o usa otro número de lote."

### Costo por proveedor (`tbl_supplier_products`, prefijo `spr`)

`sup_id`, `prd_id` (`UNIQUE` juntos), `spr_last_unit_cost` (antes de descuentos), `spr_last_discount_percent`, `spr_last_vat_rate`, `spr_last_invoice_date`, `pur_id`. Lo escribe solo la confirmación (y la anulación lo recalcula). No tiene pantalla propia de edición.

### Códigos de barras del producto (`tbl_product_barcodes`, prefijo `pbc`)

Pertenece al catálogo de productos (`admin/products`), pero nace con compras porque es donde se usa primero; ventas lo reutiliza.

| Columna | Tipo | Regla |
| --- | --- | --- |
| `pbc_id`, `prd_id` (FK) | | Se guardan con el producto, como las direcciones del cliente |
| `pbc_code` | varchar(60) | **Normalizado**: un GTIN (solo dígitos, largo 8, 12, 13 o 14) se guarda como GTIN-14, con ceros a la izquierda, y debe tener bien el dígito de control (módulo 10). Cualquier otro código (interno, Code 128) se guarda en mayúsculas, tal como se leyó. `UNIQUE`: **un código es de un solo producto** |
| `pbc_created_at`, `pbc_created_by` | | Autoría de quien lo asoció |

Normalizar a GTIN-14 hace que el mismo producto se encuentre igual si se lee el EAN-13 de la caja (`7701234567890`) o el GTIN del DataMatrix (`07701234567890`).

Al eliminar un producto (lógico) se borran sus códigos para liberarlos; la bitácora guarda cuáles tenía.

Mensajes: "El código de barras {código} ya es del producto {código del producto}.", "El código de barras no es válido: revisa el dígito de control.".

### Lectura del código (`common/utils/barcode.utils.js`)

Función pura, con test, que recibe el texto leído y devuelve `{ code, lotNumber, expiryDate, serial }`:

| Lo leído | Resultado |
| --- | --- |
| EAN-13, EAN-8, UPC-A o GTIN-14 | `code` = GTIN-14; sin lote ni vencimiento |
| GS1 (DataMatrix o GS1-128), con el separador GS (`\x1D`) o con paréntesis `(01)…(17)…(10)…` | `code` = GTIN del `(01)`; `lotNumber` del `(10)`; `expiryDate` del `(17)` `AAMMDD` (día `00` = último día del mes); `(21)` serial, que se devuelve para los equipos; los demás identificadores se ignoran |
| Otro texto | `code` = el texto en mayúsculas |

## Estados

| Estado | Significado | Inicial / terminal | Qué admite |
| --- | --- | --- | --- |
| `DRAFT` (Borrador) | Se está digitando la factura. No afecta el inventario | Inicial | editar, eliminar, confirmar |
| `CONFIRMED` (Confirmada) | La mercancía entró al inventario | — | anular |
| `CANCELLED` (Anulada) | Se revirtió la entrada | Terminal | — |

## Transiciones

| Acción | Desde | Hacia | Permiso | Guardas (bajo bloqueo) | Motivo |
| --- | --- | --- | --- | --- | --- |
| `confirm` | `DRAFT` | `CONFIRMED` | `purchasing.purchases.confirm` | Al menos una línea; proveedor y productos disponibles; lote y vencimiento según cada producto; lote existente con el mismo vencimiento; seriales no repetidos | No |
| `cancel` | `CONFIRMED` | `CANCELLED` | `purchasing.purchases.cancel` | **La existencia de cada lote alcanza para retirar lo que entró** (si ya se vendió, no se anula); sus seriales siguen en existencia | Sí (catálogo; observación si es "Otro") |

```mermaid
stateDiagram-v2
    [*] --> DRAFT
    DRAFT --> CONFIRMED: confirm
    CONFIRMED --> CANCELLED: cancel
```

**Prohibidas:** `CONFIRMED → DRAFT` (para corregir se anula y se registra de nuevo); `CANCELLED → *` (terminal); editar o eliminar una confirmada. Eliminar un borrador es eliminación lógica (no es transición).

## Efectos

| Acción | En la misma transacción |
| --- | --- |
| Guardar borrador | Compra + líneas (reemplazadas) + seriales; totales recalculados; bitácora |
| `confirm` | Por línea: obtener o crear el lote → movimiento `PURCHASE` (+cantidad, costo) → seriales al inventario. Actualizar `tbl_supplier_products` si la fecha de factura es igual o posterior a la guardada. Estado, `pur_confirmed_at`, historial, bitácora con la instantánea de las líneas y totales |
| `cancel` | Por línea: movimiento `PURCHASE_CANCEL` (−cantidad); seriales a `CANCELLED`; recalcular el costo por proveedor desde la última compra confirmada restante. Estado, historial con motivo, bitácora |

Sin efectos después del commit (no hay notificaciones).

## Transacción y bloqueos

`LOCK_ORDER` nuevo: `COMPRA` (documentos) antes de `PERFIL`; `LOTE` después de `PRODUCTO`. Queda: `COMPRA → PERFIL → USUARIO → CLIENTE → PROVEEDOR → PRODUCTO → LOTE → catálogos → PARAMETRO` (se actualiza ADR-0004).

| Acción | Bloquea | Ids sin leer antes del bloqueo |
| --- | --- | --- |
| Guardar borrador (editar) | `COMPRA` | El id viene en la petición |
| `confirm` | `COMPRA → PROVEEDOR → PRODUCTO` (los de las líneas) | Proveedor y productos se leen del borrador, que solo cambia con `COMPRA` bloqueada: se releen bajo bloqueo y, si cambiaron, se reintenta |
| `cancel` | `COMPRA → PROVEEDOR → PRODUCTO → LOTE` | Lotes y productos salen de los movimientos de la compra confirmada, que no cambian |

Bloquear el producto serializa la creación de un lote nuevo del mismo producto. Las ventas futuras bloquearán `PRODUCTO → LOTE` en el mismo orden.

## Idempotencia

Crear el borrador: `Idempotency-Key` en la compra. `confirm` y `cancel`: clave en el historial; repetir con la misma clave devuelve el mismo resultado, y repetir con otra clave sobre una compra ya confirmada responde **409** "La compra ya está confirmada." (precondición de estado).

## Concurrencia

- Dos confirmaciones de la misma compra: la segunda espera el bloqueo, ve `CONFIRMED` y recibe 409 (o el resultado previo, si trae la misma clave).
- Dos compras con el mismo lote nuevo del mismo producto: el bloqueo de `PRODUCTO` hace que la segunda encuentre el lote creado por la primera.
- Anular mientras una venta consume el lote (cuando exista ventas): ambas bloquean `PRODUCTO → LOTE`; la que llegue segunda ve la existencia ya actualizada.

## Invariantes nuevas

| ID | Invariante | Mecanismo |
| --- | --- | --- |
| INV-I1 | La existencia de un lote nunca es negativa | Anular verifica bajo bloqueo; las ventas lo harán igual |
| INV-I2 | Un lote es único por producto y número | `UNIQUE` |
| INV-I3 | Una compra confirmada o anulada tiene fecha de confirmación; un borrador no | `CHECK` |
| INV-I4 | Una factura de un proveedor se registra una vez entre compras vigentes | `UNIQUE` generada |
| INV-I5 | Los totales de la compra son la suma de sus líneas redondeadas por línea | Service + test (DEC-024) |
| INV-I6 | Un serial es único por producto entre no anulados | `UNIQUE` generada |
| INV-I7 | Un código de barras pertenece a un solo producto, y un GTIN se guarda siempre como GTIN-14 con dígito de control válido | `UNIQUE` + normalización en el service, con test |

## API

`/api/purchasing/purchases` (convención de rutas de productos):

| Ruta | Permiso | Qué hace |
| --- | --- | --- |
| `POST /pagination_purchases`, `/get_purchases_filter_options` | `view` | Filtros: número, factura, proveedor, estado (pestañas Borrador · Confirmadas · Anuladas), rango de fechas, producto. Desplegables según los datos (DEC-040) |
| `POST /export_purchases` | `export` | Excel o PDF del listado, con el detalle: una fila por producto comprado (código, producto, cantidad, costo, IVA, importes, lote, vencimiento y seriales) con los datos de su compra; en Excel, la hoja "Detalle de compras" |
| `GET /get_purchase?purId=` | `view` | Encabezado, líneas, seriales, historial y `allowedActions` |
| `GET /get_supplier_invoice_prefixes?supId=` | `view` | Siglas del número de factura (FEVM, FEM, FAC…) de las últimas 50 compras del proveedor, la más reciente primero, hasta 4. Al elegir el proveedor, si el número está vacío o es solo una sigla, la pantalla escribe la más reciente ("FEVM-"); con varias, botones para cambiarla sin perder el número. Lo leído de una foto o un XML la reemplaza. Guardar exige al menos un dígito: "Escribe el número de la factura, no solo la sigla." (2026-12-11) |
| `GET /get_supplier_product_cost?supId=&prdId=` | `view` | Último costo y tarifa de ese producto con ese proveedor, para proponerlos |
| `GET /get_product_lots?prdId=` | `view` | Lotes ya recibidos del producto (lote, vencimiento, existencia), el último recibido primero, hasta 20; sin los anulados por completo (decisión 10) |
| `POST /save_purchase` | `create` | Crear o editar un **borrador** (idempotente al crear). 409 si no es borrador. Una línea leída de la factura trae `source` (clave, descripción y equivalencia de unidades) y el proveedor la aprende en `tbl_supplier_product_aliases` |
| `POST /read_invoice_photo?supId=` | `create` | Lee la foto de la factura (cuerpo binario JPG/PNG, hasta 5 MB; 30 lecturas cada 15 min por usuario; 503 si el lector está ocupado). Devuelve proveedor, número, fecha impresa y renglones marcados Reconocido / Sugerido / Sin producto ([`SPEC_LECTURA_FACTURAS`](SPEC_LECTURA_FACTURAS.md), DEC-044) |
| `POST /read_invoice_xml?supId=` | `create` | El XML o el .zip de la factura electrónica DIAN (cuerpo binario, hasta 5 MB, mismo límite de lecturas). La misma respuesta que la foto ([`DESGLOSE_LECTURA_XML`](DESGLOSE_LECTURA_XML.md)) |
| `POST /convert_invoice_units` | `create` | Pasa cantidad y costo de la unidad de la factura a la del producto ("N de la factura = M del producto"); 400 si la cantidad no da entera |
| `PUT /delete_purchase` | `delete` | Eliminar un borrador |
| `POST /confirm_purchase` | `confirm` | `Idempotency-Key` |
| `POST /cancel_purchase` | `cancel` | `trrId`, `observation`; `Idempotency-Key` |
| `GET /get_cancel_reasons` | sesión | Motivos de anulación |

En `/api/admin/products` (catálogo):

| Ruta | Permiso | Qué hace |
| --- | --- | --- |
| `GET /get_product_by_barcode?code=` | sesión (selector, DEC-018) | Interpreta lo leído y devuelve el producto activo (código, nombre, si maneja lote, vencimiento y serial) más el lote, el vencimiento y el serial del GS1. 404 "Ningún producto tiene el código {código}." |
| `POST /add_product_barcode` | `admin.products.edit` | Asocia un código leído a un producto desde la compra, sin abrir el producto. Bloqueo `PRODUCTO`; bitácora |
| `POST /save_product` (existe) | `create` / `edit` | Recibe además `barcodes: string[]`; se reemplazan enteros |
| `POST /pagination_products` (existe) | `view` | La búsqueda por código o nombre también encuentra por código de barras |

`/api/inventory/stock`:

| Ruta | Permiso | Qué hace |
| --- | --- | --- |
| `POST /pagination_stock`, `/get_stock_filter_options` | `inventory.stock.view` | Una fila por lote con existencia: producto, lote, vencimiento, cantidad, último costo, aviso. Filtros: producto, tipo, categoría, vencimiento (`EXPIRED`, `EXPIRING` según el parámetro de meses, `OK`, `NO_EXPIRY`), "con existencia" (por defecto) |
| `POST /export_stock` | `inventory.stock.export` | Excel o PDF |
| `GET /get_lot_movements?lotId=` | `inventory.stock.view` | Kardex del lote |

## Permisos y menú

Grupo nuevo **"Operación"** (`pag_id` 300, orden 20), con **Compras** (301, `/purchasing/purchases`, ícono `ShoppingCart`) y **Existencias** (302, `/inventory/stock`, ícono `Warehouse`).

| `per_id` | `per_key` | Nombre |
| --- | --- | --- |
| 300–305 | `purchasing.purchases.view` · `create` · `delete` · `confirm` · `cancel` · `export` | Ver / Registrar / Eliminar borradores de / Confirmar / Anular / Exportar compras |
| 400–401 | `inventory.stock.view` · `export` | Ver / Exportar existencias |

Rangos: `purchasing` 300-399, `inventory` 400-499. Todos al Administrador; `view` a los demás perfiles.

## Pantallas (móvil primero, DESIGN_SYSTEM)

- **Compras:** listado en tarjetas (número y proveedor de título, estado arriba, fecha, factura y total). Pestañas por estado del workflow. Cada compra se despliega para ver sus productos (cantidad, costo, IVA, lote, vencimiento y total): en la tabla con la flecha al inicio de la fila, en la tarjeta con "Ver productos (n)". Se cargan al desplegar, con el mismo detalle de `get_purchase`.
- **Registrar/editar compra:** como una caja de punto de venta (2026-12-02). Desde `lg`, el diálogo se divide: a la izquierda la tabla editable de líneas (`EditableList`) y a la derecha, fijo mientras se recorren las líneas, el panel de la compra (encabezado, lector y buscador). En el teléfono, pantalla completa: el panel arriba y las líneas en tarjetas; entre `md` y `lg`, el panel arriba y las líneas en tabla.
  - **Encabezado:** proveedor (buscador), número y fecha de factura, observaciones. Si el proveedor no existe, la última opción del buscador, "Crear proveedor" (con `partners.suppliers.create`), abre el mismo formulario de proveedores sin salir de la compra, con lo escrito como razón social o, si son cifras, como número de documento; al guardarlo queda elegido.
  - **Lector:** en el panel, junto al buscador de productos, un campo "Leer código" siempre listo para la pistola (recibe el texto y el Enter), con un botón de cámara al lado. Al leer:
    - si ya hay una línea del mismo producto y el mismo lote, le suma 1 a la cantidad;
    - si no, agrega la línea con el producto, el lote y el vencimiento del GS1, y el costo y el IVA propuestos;
    - si el GS1 trae un serial y el producto es un equipo, lo agrega a la línea;
    - si ningún producto tiene ese código: "Asignar a un producto" (buscador), con `products.edit`; sin ese permiso, solo el aviso.
    - Sonido y vibración cortos de éxito o de error, para leer sin mirar la pantalla.
  - **Líneas:** una fila de la tabla (una tarjeta en el teléfono) por producto, la última agregada primero, con cantidad, costo unitario (propuesto), tarifa de IVA, y lote y vencimiento solo si el producto los maneja: se proponen los del último lote recibido, y el Lote despliega los ya recibidos con su vencimiento y existencia (decisión 10). Producto que no maneja lote o vencimiento: "—" en esa celda. En los equipos, los seriales opcionales, debajo de la fila. Muestra su total bajo el nombre del producto.
  - **Pie fijo:** subtotal, IVA y total, para comparar con la factura. "Guardar borrador" y "Confirmar".
- **Detalle de una compra confirmada:** solo lectura, con historial y "Anular" (motivo).
- **Existencias:** tarjetas por lote con producto, lote, vencimiento con aviso (vencido en rojo, por vencer en ámbar), cantidad. Al tocar un lote, su kardex.
- **Producto (edición):** sección "Códigos de barras" (agregar leyendo con la pistola o la cámara, o escribiéndolo; quitar) y sección de solo lectura "Proveedores" con el último costo de cada uno.
- **Productos (listado):** el buscador encuentra por código de barras, y acepta la pistola.

### Componentes nuevos del cliente (reutilizables en ventas)

| Componente | Qué hace |
| --- | --- |
| `ui-component/extended/BarcodeInput.jsx` | Campo que recibe la pistola (texto + Enter) y entrega lo leído; botón de cámara |
| `ui-component/extended/CameraScanDialog.jsx` | Abre la cámara trasera a pantalla completa y devuelve el primer código leído (EAN, UPC, Code 128, DataMatrix, QR). Usa **`@zxing/browser`** (dependencia nueva), cargada solo al abrir la cámara para no pesar en el resto de la app |

La cámara solo funciona en **HTTPS** (o en `localhost`): en producción el sitio debe tener certificado. En desarrollo, desde el celular por la IP de la red, la cámara no abre; la pistola sí funciona.

## Escenarios de fallo

| Escenario | Resultado |
| --- | --- |
| Confirmar una compra ya confirmada | 409 "La compra ya está confirmada." (o el resultado previo con la misma clave) |
| Editar o eliminar una confirmada | 409 con el estado |
| Línea de un producto que maneja lote, sin lote | 400 "Indica el lote de {código}." |
| Producto servicio | 400 "{nombre} es un servicio: no se compra para inventario." |
| Lote existente con otro vencimiento | 409 con el lote y la fecha |
| Factura repetida del mismo proveedor | 409 "Esa factura de ese proveedor ya está registrada." |
| Anular con existencia insuficiente | 409 "No se puede anular: del lote {n} de {producto} ya salieron unidades." |
| Sin permiso de confirmar | 403 |
| Falla a mitad de la confirmación | Rollback completo: ni lotes, ni movimientos, ni estado |
| Código de barras que ningún producto tiene | 404 con el código; la pantalla ofrece asignarlo |
| Código ya asociado a otro producto | 409 "El código de barras {código} ya es del producto {código del producto}." |
| EAN escrito a mano con un dígito equivocado | 400 por dígito de control |
| GS1 cuyo vencimiento no coincide con el lote ya existente | La línea se llena igual y avisa; al confirmar aplica la regla del lote (409) |
| Pistola que no envía el separador GS | El lote puede quedar pegado a otro dato: se lee bien si el lote es el último dato del código (lo usual); si no, se corrige a mano. La pistola se configura para enviar el GS (ver "Riesgos") |

## Riesgos

- **Configuración de la pistola:** debe terminar con Enter y, para GS1, transmitir el separador GS (en muchas se activa con un código de configuración del manual). Se verifica con la pistola real antes de cerrar la etapa.
- **Cámara:** necesita HTTPS en producción y permiso del navegador; con poca luz o códigos pequeños es más lenta que la pistola.

## Facturas recibidas por correo

`save_purchase` recibe `rinId` opcional, solo al crear: en la misma transacción la factura recibida pasa a "Registrada" con esta compra. Si ya no está por verificar responde 409. Detalle: [`SPEC_FACTURAS_CORREO`](SPEC_FACTURAS_CORREO.md).

## Fuera de alcance

- Órdenes de compra y recepciones parciales. Los pagos: [SPEC_PAGOS_PROVEEDORES](SPEC_PAGOS_PROVEEDORES.md).
- Ajustes de inventario, conteos y la carga inicial de existencias. Los 262 lotes del portafolio esperan el documento de cantidades y costos; cuando llegue, entran como una "compra" de inventario inicial o un ajuste, con su propia spec.
- Costo promedio y utilidad: llegan con ventas. Aquí queda el costo de cada entrada en el kardex.
- Devoluciones parciales al proveedor.
- Imprimir etiquetas con código de barras para productos que no lo traen.
- Leer códigos en ventas: el componente queda listo y se conecta con ese módulo.

## Documentación a actualizar

`PROJECT_STATE`, ADR-0004 (`LOCK_ORDER`), `DOMAIN_INVARIANTS` (INV-I1…I7), `SPEC_CATALOGO_PRODUCTOS` (códigos de barras), `STACK` (`@zxing/browser`), `FRONTEND_STANDARD` (`BarcodeInput`, `CameraScanDialog`), `migrations/README`, `MODULE_STANDARD` (módulos de referencia de workflow), `TECHNICAL_DEBT` (órdenes de compra, carga inicial).
