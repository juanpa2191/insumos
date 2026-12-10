# Spec: inventario inicial (conteo físico)

> **Aprobada** (2026-12-09). Plantilla: [`WORKFLOW_TEMPLATE`](../../engineering/templates/WORKFLOW_TEMPLATE.md). Fuentes: [`SPEC_COMPRAS`](SPEC_COMPRAS.md) (inventario base, lotes, lector de códigos), [`SPEC_VENTAS`](SPEC_VENTAS.md) (costo del lote, FEFO), [`SPEC_TABLERO`](SPEC_TABLERO.md), la deuda "Carga inicial de existencias" de [`TECHNICAL_DEBT`](../../engineering/debt/TECHNICAL_DEBT.md) y el pedido del usuario de esta fecha. Desglose: [`DESGLOSE_INVENTARIO_INICIAL`](DESGLOSE_INVENTARIO_INICIAL.md).

## Propósito

Cargar **las existencias que hay hoy en la bodega**, contadas a mano producto por producto, sin compra de origen. Desde la confirmación:

- la venta propone esos lotes, con su cantidad, marca, laboratorio y registro sanitario, igual que los que entran por compras;
- el tablero muestra el valor del inventario y el margen de las ventas con el costo contado;
- las compras y ventas posteriores a la **fecha de corte** se ven limpias, porque el conteo no es una compra.

Hoy no hay otra forma de hacerlo: la existencia es la suma de los movimientos del lote (INV-I1), y solo la compra crea entradas. Los 231 lotes del portafolio ya están cargados con su vencimiento y existencia 0 (`importLots.js`). Les faltan la cantidad y el costo.

## Pedido del usuario (2026-12-09)

> "Vamos a ir a la sala de inventario y vamos a coger cada uno de los productos y vamos a inventariarlos… no vamos a saber quién lo compró, en qué momento lo compró, sino que va a ser el inicial… solamente necesito saber agregar la existencia… para que a partir de esa fecha de corte en adelante el dashboard se vea visualmente bien."

## Decisiones (aprobadas por el usuario el 2026-12-09)

| # | Decisión | Efecto |
| --- | --- | --- |
| 1 | **Documento propio, no una compra disfrazada** | "Inventario inicial" es un documento de `inventory/`, con su workflow, no una compra con un proveedor ficticio. No infla "Compras por proveedor" del tablero ni el historial de costos por proveedor |
| 2 | **Movimiento nuevo `OPENING`** | Cada línea confirmada entra al kardex como `OPENING` ("Inventario inicial", cantidad positiva). Anular escribe `OPENING_CANCEL` (negativa) |
| 3 | **Solo lotes en cero** | El conteo carga lotes cuya existencia es 0 al confirmar. Un lote que ya tiene existencia (de una compra o de otro conteo) se rechaza: sumarle el conteo contaría dos veces la mercancía. Corregir una existencia que no cuadra es un **ajuste**, otro módulo (fuera de alcance) |
| 4 | **Varios documentos, varios días** | Se puede abrir un documento por zona, estante o persona. Cada uno queda en borrador hasta confirmarlo; no hace falta contar todo de una vez |
| 5 | **Se guarda línea por línea** | Cada lectura o cambio se guarda en el momento, no al final: en el teléfono, perder un borrador de 200 líneas por una pestaña cerrada o sin señal no es aceptable. Es la diferencia con compras, que guarda el borrador entero |
| 6 | **Costo obligatorio para confirmar, no para contar** | En la bodega se registra la cantidad; el costo se puede llenar después, en el computador. Sin costo en todas las líneas no se confirma. El sistema propone uno (ver "Costo propuesto") |
| 7 | **Proveedor opcional por línea, solo informativo** | Si se sabe a quién se compró, se anota en la línea y se ve en el detalle del conteo. No toca el costo por proveedor (`tbl_supplier_products`) ni el tablero de compras. Mostrar el proveedor en el buscador de la venta es otro cambio (ver "Fuera de alcance") |
| 8 | **Las compras de 2026 no se cargan** | El conteo es la existencia real. Cargar además las compras históricas contaría dos veces lo que sigue en la bodega (la decisión 3 lo impediría lote por lote, pero con errores difíciles de entender) |
| 9 | **Fecha de corte** | Cada documento tiene la fecha del conteo (no futura). Se muestra en el kardex y en el detalle. El movimiento lleva la fecha y hora de la confirmación, como todos |
| 10 | **Lote vencido sí se carga** | Si está en la bodega, existe: entra, aparece en "Dinero en riesgo" del tablero y en el aviso de vencidos, y la venta no lo ofrece (SPEC_VENTAS, decisión 6). La línea lo marca en rojo |

## Clasificación y alcance

| Pieza | Nivel | Área |
| --- | --- | --- |
| Inventario inicial (`inventory/openingStocks`) | **Workflow con operación entre módulos** (nivel 4): al confirmarse crea lotes y entradas de inventario; al anularse las retira | `inventory/` (ya registrada, DEC-039) |
| Movimientos `OPENING` y `OPENING_CANCEL` | Extensión de `inventory/stock` (`stockLedger.js`) | `inventory/` |
| Costo del lote | `lotUnitCosts` y `lastCostByLot` cuentan también las entradas `OPENING` | `inventory/` |
| Motivos de anulación | Semilla en `tbl_transition_reasons`, ámbito `OPENING_STOCK_CANCEL` | (tabla existente) |

No crea área, carpeta de primer nivel ni prefijo de URL nuevos: `/api/inventory/opening_stocks` y `client/src/views/inventory/openingStocks/`.

## Modelo

### Documento (`tbl_opening_stocks`, prefijo `ops`)

| Columna | Tipo | Regla |
| --- | --- | --- |
| `ops_id` | int AI | Se muestra como `II-000012` |
| `ops_cut_date` | date | Fecha del conteo. No futura |
| `ops_description` | varchar(100) | Zona o nombre del conteo ("Estante A", "Nevera"). Obligatorio |
| `ops_state` | varchar(12), CHECK | `DRAFT` · `CONFIRMED` · `CANCELLED` |
| `ops_total_units`, `ops_total_value` | int y decimal(18,2) | Suma de las líneas; las calcula el servidor (DEC-024). El valor cuenta solo las líneas con costo |
| `ops_notes` | varchar(500), nulo | |
| `ops_confirmed_at` | datetime, nulo | CHECK: no nulo ⇔ estado `CONFIRMED` o `CANCELLED` |
| autoría, idempotencia, `sta_id` | estándar | `sta_id` solo para eliminar un borrador (DAT-02) |

### Líneas (`tbl_opening_stock_lines`, prefijo `osl`)

| Columna | Tipo | Regla |
| --- | --- | --- |
| `osl_id`, `ops_id` (FK) | | |
| `prd_id` | FK → `tbl_products` | Producto activo que maneja inventario (no un servicio) |
| `osl_lot_number`, `osl_expiry_date` | varchar(40) y date, nulos | Según el producto, como en compras: obligatorios si maneja lote o vencimiento. Se proponen los lotes ya registrados del producto (los del portafolio) |
| `bra_id`, `lab_id`, `osl_sanitary_registration` | FK y varchar(100), nulos | Identidad del lote (migración 0041). Se proponen del lote existente o del producto |
| `osl_lot_number_key` | columna generada | Número normalizado (`''` si no maneja lote). `UNIQUE` (`ops_id`, `prd_id`, `osl_lot_number_key`): el mismo lote una vez por documento. Leerlo de nuevo suma a esa línea |
| `osl_quantity` | int | ≥ 1, en la unidad de venta |
| `osl_unit_cost` | decimal(18,2), nulo | ≥ 0, sin IVA. Nulo mientras se cuenta; obligatorio para confirmar (decisión 6) |
| `osl_value` | decimal(18,2), nulo | `cantidad × costo`, redondeado una vez (DEC-024) |
| `sup_id` | FK → `tbl_suppliers`, nulo | Proveedor conocido (decisión 7) |
| `lot_id` | FK → `tbl_inventory_lots`, nulo | El lote obtenido o creado al confirmar |
| `osl_create_by`, `osl_create_at`, `osl_update_by`, `osl_update_at` | estándar | `osl_update_at` sirve para el control de concurrencia de la línea |

Tope: 500 líneas por documento. Más que eso, otro documento (decisión 4).

### Historial (`tbl_opening_stock_status_history`, prefijo `osh`)

Igual que `tbl_purchase_status_history`: estado anterior, nuevo, acción, motivo (`trr_id`), observación, autor, fecha e idempotencia (WORKFLOW_STANDARD, regla 4).

### Motivos de anulación (`tbl_transition_reasons`, ámbito `OPENING_STOCK_CANCEL`)

`TYPING_ERROR` "Error al registrar", `DUPLICATED` "Conteo registrado dos veces", `RECOUNT` "Se repite el conteo", `OTHER` "Otro (explicar)" (exige observación). Ids a continuación de los existentes.

### Inventario (cambios en tablas existentes)

- `tbl_inventory_movements`: columnas `ops_id` y `osl_id` (FK, nulas, con índice). Los CHECK de tipo y de signo agregan `OPENING` (> 0) y `OPENING_CANCEL` (< 0). Un CHECK nuevo exige `ops_id` no nulo en esos dos tipos.
- `tbl_inventory_lots`: sin cambios. Un lote creado por el conteo queda con `pur_id` nulo, como los del portafolio.

## Costo propuesto

Al agregar una línea, el servidor propone el costo en este orden y la pantalla dice de dónde salió:

1. **Último costo de compra del producto**: el de la compra confirmada más reciente en `tbl_supplier_products`, de cualquier proveedor ("Última compra").
2. **Calculado del precio de venta**: `prd_sale_price ÷ (1 + prd_profit_percent / 100)`, redondeado a peso, si el producto tiene porcentaje de ganancia ("Según el precio y la ganancia").
3. **Sin propuesta**: queda vacío y se escribe a mano.

En producción no hay compras cargadas (decisión 8), así que casi siempre aplica el 2 o el 3. Cargar una lista de costos como propuesta queda fuera de alcance; se agrega si el usuario la trae.

## Estados

| Estado | Significado | Inicial / terminal | Qué admite |
| --- | --- | --- | --- |
| `DRAFT` (Borrador) | Se está contando. No afecta el inventario | Inicial | agregar, cambiar y quitar líneas; editar el encabezado; eliminar; confirmar |
| `CONFIRMED` (Confirmado) | La mercancía entró al inventario | — | anular |
| `CANCELLED` (Anulado) | Se retiró la entrada | Terminal | — |

## Transiciones

| Acción | Desde | Hacia | Permiso | Guardas (bajo bloqueo) | Motivo |
| --- | --- | --- | --- | --- | --- |
| `confirm` | `DRAFT` | `CONFIRMED` | `inventory.openingStocks.confirm` | Al menos una línea; todas con costo; productos activos y que manejan inventario; lote y vencimiento según el producto; identidad del lote igual a la del lote existente (`obtainLot`, 409); **cada lote con existencia 0** (decisión 3) | No |
| `cancel` | `CONFIRMED` | `CANCELLED` | `inventory.openingStocks.cancel` | La existencia de cada lote alcanza para retirar lo que entró (si ya se vendió, no se anula: INV-I1) | Sí (catálogo; observación si es "Otro") |

```mermaid
stateDiagram-v2
    [*] --> DRAFT
    DRAFT --> CONFIRMED: confirm
    CONFIRMED --> CANCELLED: cancel
```

**Prohibidas:** `CONFIRMED → DRAFT` (para corregir se anula y se cuenta de nuevo); `CANCELLED → *` (terminal); cambiar líneas de un documento confirmado. Eliminar un borrador es eliminación lógica, no una transición.

## Efectos

| Acción | En la misma transacción |
| --- | --- |
| Crear documento | Encabezado; bitácora |
| Guardar una línea | Línea (crear, sumar o reemplazar), totales del documento recalculados; sin bitácora por línea (el borrador no afecta nada; la instantánea va al confirmar) |
| `confirm` | Por línea: obtener o crear el lote (`obtainLot`, con la identidad de la línea y `purId` nulo) → verificar existencia 0 → movimiento `OPENING` (+cantidad, costo, `ops_id`, `osl_id`) → `lot_id` en la línea. Estado, `ops_confirmed_at`, historial, bitácora con la instantánea de las líneas y los totales |
| `cancel` | `reverseEntries` con tipo `OPENING_CANCEL` (verifica existencia bajo bloqueo). Estado, historial con motivo, bitácora |

Sin efectos después del commit. Una entrada no puede cruzar hacia abajo el mínimo del producto. La anulación sí: usa el mismo aviso de existencia baja que la anulación de compras (`lowStockCrossings`).

## Transacción y bloqueos

`LOCK_ORDER` nuevo: `INVENTARIO_INICIAL` en los documentos, después de `VENTA` y antes de `DOCUMENTO_COBRO`. Ningún flujo bloquea a la vez una compra o una venta y un inventario inicial. Se actualiza ADR-0004.

| Acción | Bloquea | Ids sin leer antes del bloqueo |
| --- | --- | --- |
| Guardar o quitar una línea, editar el encabezado | `INVENTARIO_INICIAL` | El id viene en la petición |
| `confirm` | `INVENTARIO_INICIAL → PRODUCTO` (los de las líneas) `→ LOTE` (los existentes) | Productos y lotes se leen del borrador, que solo cambia con el documento bloqueado. Se releen bajo bloqueo |
| `cancel` | `INVENTARIO_INICIAL → PRODUCTO → LOTE` | Salen de los movimientos `OPENING` del documento, que no cambian |

Bloquear el producto serializa la creación del mismo lote nuevo con una compra o con otro conteo, igual que en compras.

## Idempotencia

- **Crear el documento:** `Idempotency-Key` en el documento.
- **Guardar una línea:**
  - Si es nueva, se identifica por documento, producto y lote (`UNIQUE`): repetir con la misma clave devuelve la misma línea.
  - Si ya existe, se manda la **cantidad final**, no "sumar 1". El cliente suma lo leído y envía el total con el `osl_update_at` que conoce: reintentar la misma petición deja el mismo resultado.
- **`confirm` y `cancel`:** clave en el historial. Repetir con la misma clave devuelve el mismo resultado. Repetir con otra clave sobre un documento ya confirmado responde **409** "El inventario inicial ya está confirmado."

## Concurrencia

- **Dos personas en el mismo documento cambian líneas distintas:** las dos quedan. El bloqueo del documento las ordena.
- **Dos personas cambian la misma línea:** la segunda trae un `osl_update_at` viejo y recibe **409** "Otra persona cambió esta línea: revisa la cantidad." La pantalla recarga la línea. Lo recomendado igual es un documento por persona o zona (decisión 4).
- **Dos documentos con el mismo lote confirmados a la vez:** los dos bloquean el producto; el segundo ve la existencia que dejó el primero y recibe 409 por la decisión 3.
- **Una compra y un conteo del mismo lote:** ambos bloquean `PRODUCTO`. Si la compra confirma primero, el conteo recibe 409 y se quita esa línea: las unidades ya entraron por la compra.
- **Confirmar mientras alguien guarda una línea:** quien llegue segundo espera el bloqueo. Si llegó tarde, la línea recibe 409 "El inventario inicial ya está confirmado."

## Invariantes

| ID | Invariante | Mecanismo |
| --- | --- | --- |
| INV-I1 | La existencia de un lote nunca es negativa | `cancel` verifica bajo bloqueo (`reverseEntries`) |
| INV-I2 | Un lote es único por producto y número | `UNIQUE` existente + `obtainLot` bajo bloqueo de `PRODUCTO` |
| INV-I8 (nueva) | Un inventario inicial solo carga lotes con existencia 0 al confirmar | Verificación en el service bajo bloqueo + test |
| INV-I9 (nueva) | Un inventario inicial confirmado o anulado tiene fecha de confirmación; un borrador no | `CHECK` |
| INV-I10 (nueva) | Un movimiento `OPENING` u `OPENING_CANCEL` pertenece a un inventario inicial | `CHECK` sobre `ops_id` |

## API

`/api/inventory/opening_stocks`, con la convención de rutas de compras:

| Ruta | Permiso | Qué hace |
| --- | --- | --- |
| `POST /pagination_opening_stocks`, `/get_opening_stocks_filter_options` | `view` | Filtros: número, descripción, estado (pestañas Borrador · Confirmados · Anulados), rango de fechas de corte, producto |
| `GET /get_opening_stock?opsId=` | `view` | Encabezado, líneas, historial, totales, cuántas líneas faltan por costo y `allowedActions` |
| `POST /save_opening_stock` | `create` | Crear (idempotente) o editar el encabezado de un borrador |
| `POST /save_opening_stock_line` | `create` | Agregar o cambiar una línea (`oslId`, `updatedAt` para cambiar). Responde la línea y los totales del documento |
| `PUT /delete_opening_stock_line` | `create` | Quitar una línea de un borrador |
| `PUT /delete_opening_stock` | `create` | Eliminar un borrador |
| `GET /get_product_lots?prdId=` | `view` | Lotes registrados del producto con su vencimiento, identidad y existencia, marcando los que ya tienen existencia (no se pueden contar). Los del portafolio primero, por vencimiento |
| `GET /get_proposed_cost?prdId=` | `view` | Costo propuesto y su origen ("Costo propuesto") |
| `POST /confirm_opening_stock` | `confirm` | `Idempotency-Key` |
| `POST /cancel_opening_stock` | `cancel` | `trrId`, `observation`; `Idempotency-Key` |
| `POST /export_opening_stocks` | `export` | Excel o PDF: el listado y, en otra hoja, una fila por línea (producto, lote, vencimiento, marca, cantidad, costo, valor) |
| `GET /get_cancel_reasons` | sesión | Motivos de anulación |

El lector de códigos usa la ruta que ya existe, `GET /api/admin/products/get_product_by_barcode`.

Cambios en `inventory/stock`:

- `lotUnitCosts` y `lastCostByLot` cuentan `OPENING` y `OPENING_CANCEL`. Así el costo del conteo llega a la venta (`sll_unit_cost`), al margen del tablero y al valor de "Inventario hoy".
- `MOVEMENT_NAMES` agrega "Inventario inicial" y "Anulación de inventario inicial". El kardex muestra el número `II-…` y la fecha de corte.

## Permisos y menú

Ítem nuevo **"Inventario inicial"** en el grupo Operación (`pag_id` 304, `/inventory/opening-stocks`, ícono `Inventory`, orden 4).

| `per_id` | `per_key` | Nombre |
| --- | --- | --- |
| 410 | `inventory.openingStocks.view` | Ver inventarios iniciales |
| 411 | `inventory.openingStocks.create` | Registrar inventarios iniciales (contar, editar y eliminar borradores) |
| 412 | `inventory.openingStocks.confirm` | Confirmar inventarios iniciales |
| 413 | `inventory.openingStocks.cancel` | Anular inventarios iniciales |
| 414 | `inventory.openingStocks.export` | Exportar inventarios iniciales |

Todos al Administrador. Para contar, otro perfil necesita `view` y `create`; confirmar queda para quien responde por el costo.

## Pantallas (móvil primero, DESIGN_SYSTEM)

- **Listado:** tarjetas con número, descripción, estado, fecha de corte, unidades y valor. Pestañas por estado. "Nuevo conteo" pide la descripción y la fecha de corte (hoy por defecto).
- **Contar (borrador), en el teléfono a pantalla completa:**
  - **Arriba, fijo:** el lector de códigos (`BarcodeInput`, pistola y cámara) y el buscador de productos (por código, nombre o código de barras).
  - **Al leer o elegir un producto,** se abre una hoja inferior con:
    - el producto, con su marca y laboratorio;
    - **el lote**: los registrados del producto en una lista, que se toca para elegir. Si el GS1 trae lote y vencimiento, queda elegido. "Otro lote" permite escribir número, vencimiento, marca, laboratorio y registro. Los lotes que ya tienen existencia aparecen deshabilitados con el motivo;
    - **la cantidad**, con botones grandes − y + y el campo numérico;
    - el costo, con el propuesto y su origen, opcional en este momento;
    - el proveedor, opcional y plegado.

    "Guardar" la deja en la lista y vuelve al lector.
  - **Leer otra vez el mismo producto y lote** suma 1 a su línea, con sonido y vibración. Así se puede contar unidad por unidad con la pistola.
  - **Líneas:** tarjetas, la última primero, con producto, lote, vencimiento (rojo si está vencido, ámbar si está por vencer), cantidad y costo. "Sin costo" se marca en ámbar. Tocar una línea la edita.
  - **Pie fijo:** unidades, valor, "Faltan costos: n" y "Confirmar". Confirmar está deshabilitado mientras falten costos y muestra un resumen antes de aceptar.
- **En el computador** (desde `lg`): las líneas en tabla editable (`EditableList`), con el costo editable en la fila, para llenar los costos de corrido.
- **Detalle de un confirmado:** solo lectura, con historial, la fecha de corte y "Anular" (motivo).

Lo nuevo reutiliza `BarcodeInput`, `CameraScanDialog`, `EditableList`, `MoneyField`, `DateField` y `SearchSelect`. No hay dependencias nuevas.

## Escenarios de fallo

| Escenario | Resultado |
| --- | --- |
| Confirmar con líneas sin costo | 400 "Faltan los costos de {n} líneas." con sus códigos |
| Lote que ya tiene existencia | 409 "El lote {n} de {código} ya tiene {cantidad} en existencia: el inventario inicial solo carga lotes en cero. Quita la línea o usa un ajuste." |
| Lote existente con otro vencimiento, marca, laboratorio o registro | 409 con el mensaje de `obtainLot` |
| Producto servicio | 400 "{nombre} es un servicio: no tiene existencias." |
| Producto que maneja lote, sin lote | 400 "Indica el lote de {código}." |
| Fecha de corte futura | 400 "La fecha de corte no puede ser futura." |
| Cambiar una línea de un documento confirmado | 409 "El inventario inicial ya está confirmado." |
| La misma línea cambiada por dos personas | 409 "Otra persona cambió esta línea: revisa la cantidad." |
| Más de 500 líneas | 400 "Un inventario inicial tiene hasta 500 líneas: abre otro para seguir." |
| Anular cuando ya se vendieron unidades | 409 "No se puede anular: del lote {n} de {código} ya salieron unidades." |
| Reintento de confirmar con la misma clave | El resultado previo |
| Sin permiso | 403 |
| Falla a mitad de la confirmación | Rollback completo: ni lotes, ni movimientos, ni estado |

## Riesgos

- **Contar mientras se opera.** Si entra una compra de un lote antes de confirmar su conteo, el conteo de ese lote se rechaza (decisión 3), aunque en la bodega estén juntas las unidades contadas y las compradas. **Recomendación: contar y confirmar antes de registrar compras y ventas reales.** Si no se puede, contar ese lote sin las unidades de la compra.
- **Costos aproximados.** El costo calculado del precio de venta solo es tan bueno como el porcentaje de ganancia del producto. El margen del tablero de las primeras ventas dependerá de él.
- **Los 20 lotes "REVISAR" del portafolio** (`resultado_lotes.csv`) no están registrados. En el conteo se crean con "Otro lote", leyendo el número y el vencimiento de la caja.

## Fuera de alcance

- **Ajustes de inventario:** corregir una existencia que no cuadra, mermas, vencidos dados de baja. Es otro documento, con entradas y salidas y su propia spec. Queda en la deuda.
- **Proveedor en la venta:** mostrar en el buscador de la venta "a quién se le compró" el lote. Hoy muestra lote, vencimiento, marca, laboratorio y registro. Si se quiere, es otro cambio, que también aplica a los lotes de compras.
- **Seriales de equipos** en el conteo: los equipos se cuentan por cantidad. Sus seriales se registran después, si hace falta.
- **Importar el conteo o los costos desde un Excel:** se cuenta en el teléfono. Si después hace falta, una ficha aparte llena un borrador desde una hoja con código, lote, cantidad y costo.
- **Historial de precios:** el costo del conteo no aparece como "compra" en el historial de precios del producto.

## Documentación a actualizar

`PROJECT_STATE` (Implementado; sale de "No implementado"), ADR-0004 (`LOCK_ORDER`), `DOMAIN_INVARIANTS` (INV-I8…I10), `TECHNICAL_DEBT` (la carga inicial se cierra; queda "ajustes de inventario"), `SPEC_COMPRAS` (tipos de movimiento), `SPEC_TABLERO` (el costo del lote incluye el inventario inicial), `migrations/README`.
