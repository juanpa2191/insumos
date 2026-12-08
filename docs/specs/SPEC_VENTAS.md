# Spec: ventas (venta = despacho)

> **Aprobada** (2026-12-02). Plantilla: [`WORKFLOW_TEMPLATE`](../../engineering/templates/WORKFLOW_TEMPLATE.md). Fuentes: [DEC-039](../../engineering/decisiones/DEC-039-areas-dominio-insumos.md), [`ANALISIS_CUENTA_COBRO.md`](../info/ANALISIS_CUENTA_COBRO.md), [`SPEC_CLIENTES.md`](SPEC_CLIENTES.md), [`SPEC_COMPRAS.md`](SPEC_COMPRAS.md) (inventario base) y las decisiones del usuario de esta fecha. El desglose en fichas se escribe al aprobarla.

## Propósito

Registrar lo que se le vende y entrega a cada cliente, sacando del inventario la mercancía **por lote**, para saber a quién se le despachó cada lote (trazabilidad ante un retiro del mercado) y dejar lista la base de la cuenta de cobro, que se emite en `billing/` en el módulo siguiente.

## Decisiones del usuario (2026-12-02)

| # | Decisión | Efecto |
| --- | --- | --- |
| 1 | **Venta = despacho** | Un solo documento: borrador → despachada (sale del inventario) → anulada con motivo. Cotizaciones y pedidos quedan para después, sin cambiar este modelo |
| 2 | **Una cuenta de cobro por venta** | La cuenta de cobro (consecutivo desde 6324, PDF) es otro módulo, `billing/` ([DEC-039](../../engineering/decisiones/DEC-039-areas-dominio-insumos.md), "Descartado"), que se construye justo después y referencia una venta despachada (1 a 1). Ventas no imprime cuenta de cobro |
| 3 | **Lote FEFO propuesto y editable** | Al agregar un producto, la línea propone el lote **con existencia que vence primero**. Se puede cambiar por otro lote con existencia, y el lector GS1 lo llena. Si la cantidad no alcanza en ese lote, la pantalla parte la línea y propone el siguiente lote |
| 4 | **Ventas antes de la carga inicial** | Hoy las existencias están en cero: solo se despacha lo que entró por compras confirmadas. La carga inicial sigue en la deuda técnica |
| 5 | **Sin IVA hoy** | El emisor es "no declarante de IVA". La línea guarda la tarifa (siempre 0 hoy) y el IVA calculado, para que la factura electrónica los use sin migrar. Total = precio × cantidad. Un parámetro futuro activará la tarifa del producto; no se crea ahora |
| 6 | **Lote vencido no se despacha** | Un lote con vencimiento anterior a la fecha de la venta se rechaza (400). "Por vencer" (umbral de 6 meses) solo avisa, como se decidió en el catálogo |
| 7 | **Precio editable en toda línea** | Se propone `prd_sale_price` y se puede cambiar en cualquier línea (domicilio en domingo, negociación). El catálogo no cambia |
| 8 | **Notas crédito y débito** (2026-12-02) | Corrigen la cuenta de cobro, no la venta: viven en `billing/` ([`SPEC_COBRO`](SPEC_COBRO.md)). La nota crédito **con devolución** regresa mercancía al inventario y cubre las devoluciones parciales; la venta despachada no cambia y su detalle muestra lo devuelto por línea |
| 9 | **Una opción por lote en el buscador (2026-12-07)** | El buscador "Agregar producto" muestra un renglón por cada lote con existencia y no vencido, con su lote, vencimiento, marca, laboratorio, registro sanitario y cantidad, del que vence primero al último; elegirlo deja la línea en ese lote. El precio sigue siendo uno por producto. La línea, el detalle y la cuenta de cobro muestran la marca, el laboratorio y el registro **del lote** ([`DESGLOSE_LOTE_MARCA_REGISTRO`](DESGLOSE_LOTE_MARCA_REGISTRO.md)) |

Decisiones ya tomadas antes y que esta spec respeta: un solo precio por producto y sin cupo de crédito ([SPEC_CLIENTES](SPEC_CLIENTES.md), fuera de alcance); el domicilio es un **producto de tipo servicio**, sin inventario ni lote ([ANALISIS_CUENTA_COBRO](../info/ANALISIS_CUENTA_COBRO.md)); la venta propone la **dirección principal** del cliente; una sola bodega (DEC-039).

## Clasificación y alcance

| Pieza | Nivel | Área |
| --- | --- | --- |
| Venta (`sales/sales`) | **Workflow con operación entre módulos** (nivel 4): al despacharse crea salidas de inventario por lote y marca seriales como vendidos; al anularse las devuelve | `sales/` (DEC-039) |
| Movimientos de venta | Extensión de `inventory/stock` (`stockLedger.js`): tipos `SALE` y `SALE_CANCEL` | `inventory/` |
| Motivos de anulación de venta | Semilla en `tbl_transition_reasons`, ámbito `SALE_CANCEL` | (tabla existente) |

Primer módulo de `sales/`: crea `server/src/modules/sales/` y `client/src/views/sales/` (el área ya está registrada en MODULE_STANDARD por DEC-039).

## Modelo

### Venta (`tbl_sales`, prefijo `sal`)

| Columna | Tipo | Regla |
| --- | --- | --- |
| `sal_id` | int AI | Se muestra como número de venta: `V-000123` (no es el consecutivo de la cuenta de cobro) |
| `cus_id` | FK → `tbl_customers` | Cliente activo (uno inactivo solo si la venta ya lo tenía) |
| `cad_id` | FK → `tbl_customer_addresses` | Dirección de entrega **del mismo cliente** y activa; se propone la principal |
| `sal_date` | date | Fecha de la venta. No futura. Contra ella se juzga el vencimiento del lote |
| `sal_state` | varchar(12), CHECK | `DRAFT` · `DISPATCHED` · `CANCELLED` |
| `sal_subtotal`, `sal_vat`, `sal_total` | decimal(18,2) | Suma de las líneas; los calcula el servidor (DEC-024) |
| `sal_notes` | varchar(500), nulo | |
| `sal_dispatched_at` | datetime, nulo | CHECK: no nulo ⇔ estado `DISPATCHED` o `CANCELLED` |
| autoría, idempotencia, `sta_id` | estándar | `sta_id` solo para eliminar un borrador (DAT-02) |

### Líneas (`tbl_sale_lines`, prefijo `sll`)

| Columna | Tipo | Regla |
| --- | --- | --- |
| `sll_id`, `sal_id` (FK), `sll_order` | | |
| `prd_id` | FK → `tbl_products` | Producto activo. Puede ser un **servicio** (domicilio) |
| `lot_id` | FK → `tbl_inventory_lots`, nulo | **Obligatorio si el producto maneja inventario** (`pty_tracks_stock`), del mismo producto; nulo en un servicio. Un producto sin lote usa su único "lote" sin número (INV-I2) |
| `sll_quantity` | int | ≥ 1, en la unidad de venta |
| `sll_unit_price` | decimal(18,2) | ≥ 0. Propuesto: `prd_sale_price`; editable (decisión 7) |
| `sll_vat_rate` | decimal(5,2) | Hoy siempre 0 (decisión 5); el servidor la fija, no la recibe |
| `sll_subtotal`, `sll_vat`, `sll_total` | decimal(18,2) | `cantidad × precio`, `percentOf(subtotal, tarifa)`, suma |
| `sll_unit_cost` | decimal(18,2), nulo | **Costo del lote** al despachar: promedio ponderado de las entradas `PURCHASE` vigentes del lote. Nulo en servicios y en borrador. Deja lista la utilidad sin calcularla aquí |
| `sll_update_product_price`, `sll_profit_percent` | tinyint(1) y decimal(5,2), nulo | Casilla "Actualizar el precio del producto" y porcentaje de ganancia de la línea: al **despachar**, el precio de la línea y el porcentaje (o el que sale del costo del lote) pasan al producto. Exigen `admin.products.editPrice` ([SPEC_PRECIO_GANANCIA](SPEC_PRECIO_GANANCIA.md)) |

Un mismo producto puede ir en varias líneas (lotes distintos). No se repite el par producto–lote en la misma venta (el servidor las une al guardar). Las líneas se guardan enteras con la venta mientras es borrador.

### Seriales vendidos (`tbl_sale_line_serials`, prefijo `sls`)

Solo para productos con serial (equipos): `sll_id`, `ser_id` (FK → `tbl_inventory_serials`). **Opcionales**, como en compras: como máximo tantos como la cantidad, del mismo lote de la línea y en estado `IN_STOCK`. Al despachar pasan a `SOLD`; al anular, vuelven a `IN_STOCK`.

### Historial (`tbl_sale_status_history`, prefijo `ssh`)

Igual que `tbl_purchase_status_history`: estado anterior, nuevo, acción, motivo (`trr_id`), observación, autor, fecha e idempotencia (WORKFLOW_STANDARD, regla 4).

### Motivos de anulación (`tbl_transition_reasons`, ámbito `SALE_CANCEL`)

`TYPING_ERROR` "Error al registrar", `DUPLICATED` "Venta registrada dos veces", `CUSTOMER_RETURN` "Devolución total del cliente", `NOT_DELIVERED` "No se entregó", `OTHER` "Otro (explicar)" (exige observación). Ids nuevos a continuación de los de compras.

### Inventario (cambios en tablas existentes)

| Tabla | Cambio |
| --- | --- |
| `tbl_inventory_movements` | Columnas `sal_id`, `sll_id` (FK, nulas, con índice). `ck_inventory_movements_type` admite `SALE` (cantidad < 0) y `SALE_CANCEL` (cantidad > 0). `mov_unit_cost` del movimiento = `sll_unit_cost` |
| `tbl_inventory_serials` | `ser_state` ya admite `SOLD`. Sin cambio de columnas |

### Dirección de entrega: deuda que se cierra

Hoy `partners/customers` **borra físicamente** las direcciones que se quitan del cliente ([TECHNICAL_DEBT](../../engineering/debt/TECHNICAL_DEBT.md)). Con la FK desde `tbl_sales`, eso fallaría. Se agrega `cad_active` (boolean, por defecto 1) a `tbl_customer_addresses`: el service del cliente **desactiva** la dirección que ya usa una venta y borra la que nadie usa. Las inactivas no se muestran en el cliente ni se ofrecen en una venta nueva; la venta que ya la tiene la sigue mostrando.

## Estados

| Estado | Significado | Inicial / terminal | Qué admite |
| --- | --- | --- | --- |
| `DRAFT` (Borrador) | Se está armando el despacho. No afecta el inventario | Inicial | editar, eliminar, despachar |
| `DISPATCHED` (Despachada) | La mercancía salió del inventario hacia el cliente | — | anular |
| `CANCELLED` (Anulada) | Se devolvió la mercancía al inventario | Terminal | — |

## Transiciones

| Acción | Desde | Hacia | Permiso | Guardas (bajo bloqueo) | Motivo |
| --- | --- | --- | --- | --- | --- |
| `dispatch` | `DRAFT` | `DISPATCHED` | `sales.sales.dispatch` | Al menos una línea; cliente y dirección disponibles; productos activos; cada línea de inventario con lote del producto, **no vencido** a `sal_date`, y **existencia del lote ≥ suma de lo que la venta saca de ese lote** (INV-I1); seriales `IN_STOCK` del lote | No |
| `cancel` | `DISPATCHED` | `CANCELLED` | `sales.sales.cancel` | Ninguna de existencia (devolver suma). **No se anula una venta con cuenta de cobro vigente** (409 "Primero anula la cuenta de cobro CC-n.", verificado dentro de la transacción; implementado el 2026-12-02) (primero se anula la cuenta, que a su vez exige anular sus notas y desaplicar sus pagos; [`SPEC_COBRO`](SPEC_COBRO.md)) | Sí (catálogo; observación si es "Otro") |

```mermaid
stateDiagram-v2
    [*] --> DRAFT
    DRAFT --> DISPATCHED: dispatch
    DISPATCHED --> CANCELLED: cancel
```

**Prohibidas:** `DISPATCHED → DRAFT` (para corregir se anula y se registra de nuevo); `CANCELLED → *`; editar o eliminar una despachada. Eliminar un borrador es eliminación lógica.

## Efectos

| Acción | En la misma transacción |
| --- | --- |
| Guardar borrador | Venta + líneas (reemplazadas) + seriales elegidos; totales recalculados; bitácora. **No reserva existencia** |
| `dispatch` | Por línea de inventario: calcular `sll_unit_cost` → movimiento `SALE` (−cantidad, costo) → seriales a `SOLD`. Estado, `sal_dispatched_at`, historial, bitácora con la instantánea de líneas (producto, lote, vencimiento, cantidad, precio, costo) y totales |
| `cancel` | Por línea: movimiento `SALE_CANCEL` (+cantidad, mismo costo) al mismo lote; seriales a `IN_STOCK`. Estado, historial con motivo, bitácora |

Sin efectos después del commit.

## Transacción y bloqueos

`LOCK_ORDER`: se agrega `VENTA` en documentos, después de `COMPRA` (ningún flujo bloquea los dos). Queda: `COMPRA → VENTA → PERFIL → USUARIO → CLIENTE → PROVEEDOR → PRODUCTO → LOTE → catálogos → PARAMETRO` (se actualiza ADR-0004 y `LOCKABLE`).

| Acción | Bloquea | Ids sin leer antes del bloqueo |
| --- | --- | --- |
| Guardar borrador (editar) | `VENTA` | El id viene en la petición |
| `dispatch` | `VENTA → CLIENTE → PRODUCTO → LOTE` | Cliente, productos y lotes salen del borrador, que solo cambia con `VENTA` bloqueada: se releen bajo bloqueo; si cambiaron, se reintenta |
| `cancel` | `VENTA → CLIENTE → PRODUCTO → LOTE` | Salen de los movimientos de la venta despachada, que no cambian |

Mismo orden `PRODUCTO → LOTE` que la anulación de compras: una venta y una anulación de compra sobre el mismo lote se serializan y la segunda ve la existencia actualizada.

## Idempotencia

Crear el borrador: `Idempotency-Key` en la venta. `dispatch` y `cancel`: clave en el historial; repetir con la misma clave devuelve el mismo resultado; con otra clave sobre una venta ya despachada, **409** "La venta ya está despachada.".

## Concurrencia

- Dos despachos que sacan del mismo lote más de lo que hay: el segundo espera el bloqueo del lote, ve la existencia ya descontada y recibe 409 con el lote y la existencia disponible.
- Despacho mientras se anula la compra que trajo el lote: ambos bloquean `PRODUCTO → LOTE`; el segundo ve la existencia real (la anulación de compra falla si ya salieron unidades, como está hoy).
- Dos despachos de la misma venta: el segundo ve `DISPATCHED` → 409 (o el resultado previo con la misma clave).
- El mismo serial elegido en dos borradores: el segundo despacho lo ve `SOLD` → 409 "El serial {s} ya se vendió.".

## Invariantes

| ID | Invariante | Mecanismo |
| --- | --- | --- |
| INV-I1 (existente) | La existencia de un lote nunca es negativa | El despacho verifica bajo bloqueo de `LOTE`. Pasa a cubrir ventas |
| INV-V1 | Una venta despachada o anulada tiene fecha de despacho; un borrador no | `ck_sales_dispatched_at` |
| INV-V2 | Los totales de la venta son la suma de sus líneas redondeadas por línea | Service + test (DEC-024) |
| INV-V3 | Una línea de un producto con inventario tiene lote del mismo producto; un servicio no tiene lote | Service + test (el tipo no se puede verificar en un `CHECK`) |
| INV-V4 | Toda venta despachada tiene exactamente un movimiento `SALE` por línea de inventario; una anulada, además, su `SALE_CANCEL` | Service + test |
| INV-V5 | No se despacha un lote vencido a la fecha de la venta | Guarda del despacho + test |
| INV-D (BD) | `SALE` resta y `SALE_CANCEL` suma (nunca 0) | `ck_inventory_movements_quantity` ampliado |

## API

`/api/sales/sales` (convención de rutas de compras):

| Ruta | Permiso | Qué hace |
| --- | --- | --- |
| `POST /pagination_sales`, `/get_sales_filter_options` | `view` | Filtros: número, cliente, estado (pestañas Borrador · Despachadas · Anuladas), rango de fechas, producto, lote. Desplegables según los datos (DEC-040) |
| `POST /export_sales` | `export` | Excel o PDF; hoja "Detalle de ventas" con una fila por línea (código, producto, lote, vencimiento, cantidad, precio, total, seriales) |
| `GET /get_sale?salId=` | `view` | Encabezado, cliente y dirección, líneas, seriales, historial y `allowedActions` |
| `GET /get_available_lots?prdId=&date=` | `view` | Lotes del producto **con existencia**, en orden FEFO (vencimiento ascendente, sin vencimiento al final), con existencia, estado de vencimiento (`EXPIRED`, `EXPIRING`, `OK`, `NO_EXPIRY`) y si se puede vender. El primero vendible es la propuesta |
| `GET /get_lot_serials?lotId=` | `view` | Seriales `IN_STOCK` del lote |
| `POST /calculate_sale` | `create` | Totales calculados por el servidor para la vista previa (como `calculate_purchase`) |
| `POST /save_sale` | `create` | Crear o editar un **borrador** (idempotente al crear). 409 si no es borrador |
| `PUT /delete_sale` | `delete` | Eliminar un borrador |
| `POST /dispatch_sale` | `dispatch` | `Idempotency-Key` |
| `POST /cancel_sale` | `cancel` | `trrId`, `observation`; `Idempotency-Key` |
| `GET /get_cancel_reasons` | sesión | Motivos del ámbito `SALE_CANCEL` |

Se reutilizan: `GET /api/partners/customers/get_customers_select` y `get_customer` (direcciones), `GET /api/admin/products/get_product_by_barcode`, el buscador de productos. `GET /api/inventory/stock/get_lot_movements` muestra los nuevos tipos ("Venta", "Anulación de venta").

## Permisos y menú

**Ventas** (`pag_id` 303, padre 300 "Operación", orden 3, `/sales/sales`, ícono `PointOfSale`).

| `per_id` | `per_key` | Nombre |
| --- | --- | --- |
| 500–505 | `sales.sales.view` · `create` · `delete` · `dispatch` · `cancel` · `export` | Ver / Registrar / Eliminar borradores de / Despachar / Anular / Exportar ventas |

Rango `sales` 500-599 (`billing` tomará 600-699). Todos al Administrador; `view` a los demás perfiles.

## Auditoría

Entidad `AUDIT_ENTITIES.SALE = "VENTA"`. Guardar borrador, eliminar, despachar (instantánea de líneas con lote y costo, y totales) y anular (motivo y observación).

## Pantallas (móvil primero, DESIGN_SYSTEM)

Copian la forma de compras y reutilizan sus componentes (`EditableList`, `BarcodeInput`, `CameraScanDialog`, `DateField`, `MoneyField`, `SearchSelect`).

- **Ventas (listado):** tarjetas con número y cliente de título, estado arriba, fecha y total; pestañas por estado; "Ver productos (n)" despliega las líneas con lote y vencimiento.
- **Registrar/editar venta:** el mismo diálogo dividido de la compra (punto de venta). Panel: cliente (buscador; "Crear cliente" si no existe, con `partners.customers.create`), dirección de entrega (las activas del cliente, la principal elegida), fecha, observaciones, lector y buscador de productos.
  - **Al agregar un producto con inventario:** se pide `get_available_lots` y se propone el primer lote vendible con su precio. Si la cantidad supera la existencia del lote, la pantalla deja la línea con lo que hay y agrega otra con el siguiente lote, avisando ("Se partió en dos lotes"). Sin existencia vendible: aviso "Sin existencia de {producto}", no se agrega.
  - **Lector:** si el GS1 trae lote, se usa ese lote (si tiene existencia y no está vencido; si no, aviso). Leer el mismo producto y lote suma 1. Si trae serial y es equipo, lo marca.
  - **Línea:** producto, lote (desplegable con existencia y vencimiento; "por vencer" en ámbar, vencidos visibles pero deshabilitados), cantidad (con la existencia del lote como ayuda), precio, total. En servicios, sin lote. En equipos, los seriales del lote para marcar.
  - **Pie fijo:** total. "Guardar borrador" y "Despachar" (con confirmación: "Sale del inventario").
- **Detalle de una despachada:** solo lectura, con historial y "Anular" (motivo).
- **Kardex del lote:** los nuevos movimientos muestran el número de venta y el cliente (trazabilidad hacia el cliente).

## Escenarios de fallo

| Escenario | Resultado |
| --- | --- |
| Despachar una venta ya despachada | 409 "La venta ya está despachada." (o el resultado previo con la misma clave) |
| Editar o eliminar una despachada | 409 con el estado |
| Línea de inventario sin lote | 400 "Indica el lote de {código}." |
| Lote de otro producto | 400 |
| Lote vencido | 400 "El lote {n} de {producto} venció el {fecha}: no se puede despachar." |
| Existencia insuficiente al despachar | 409 "Del lote {n} de {producto} hay {x}; la venta saca {y}." |
| Dirección de otro cliente o inactiva | 400 |
| Serial no disponible | 409 "El serial {s} ya se vendió." |
| Sin permiso de despachar | 403 |
| Falla a mitad del despacho | Rollback completo: ni movimientos, ni seriales, ni estado |
| Anular una venta con cuenta de cobro vigente (cuando exista `billing/`) | 409 "Primero anula la cuenta de cobro {n}." |

## Riesgos

- **Existencias en cero hoy** (decisión 4): hasta la carga inicial solo se puede despachar lo comprado en el sistema. Los 231 lotes cargados aparecen sin existencia y no se proponen.
- **El borrador no reserva:** dos borradores pueden contar con la misma existencia; el segundo despacho falla con 409 y se corrige el lote. Aceptable con un solo punto de despacho; si crece, reservas con su propia spec.
- **Costo del lote:** si un lote recibió varias compras con costos distintos, el costo de la salida es el promedio ponderado de sus entradas vigentes. Se documenta así para la utilidad futura.

## Fuera de alcance

- La cuenta de cobro, las notas crédito y débito, los pagos y la cartera: [`SPEC_COBRO`](SPEC_COBRO.md), que se construye después de ventas.
- Cotizaciones, pedidos, despachos parciales, reservas de existencia.
- Devoluciones parciales del cliente: con la nota crédito con devolución de `billing/` ([`SPEC_COBRO`](SPEC_COBRO.md)), no en la venta.
- IVA en ventas y factura electrónica (columnas listas, en 0).
- Utilidad y reportes de ventas por período (el costo queda guardado).
- Carga inicial de existencias (sigue en la deuda).

## Documentación a actualizar

`PROJECT_STATE`, ADR-0004 (`LOCK_ORDER` con `VENTA`), `DOMAIN_INVARIANTS` (INV-I1 ampliada, INV-V1…V5), `migrations/README` (CHECK nuevos), `TECHNICAL_DEBT` (cerrar "direcciones borradas físicamente"; agregar reservas y devoluciones parciales), `SPEC_COMPRAS` (movimientos de venta), `MODULE_STANDARD` (primer módulo de `sales/`).
