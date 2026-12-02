# Spec: catálogo de productos y parámetros generales

> **Borrador para aprobación** (2026-12-01). Fuente: [`ANALISIS_PORTAFOLIO.md`](../info/ANALISIS_PORTAFOLIO.md), sección 0, y las decisiones del usuario de esta fecha. Cuando se apruebe, se desglosa en tareas con [`TASK_BREAKDOWN`](../../engineering/templates/TASK_BREAKDOWN.md).

## Propósito

Registrar todo lo que se compra y se vende (insumos médicos, medicamentos, equipos, instrumental, reactivos y químicos, de uso humano o veterinario) con los datos que piden el inventario por lote, la venta y el cobro. Además, guardar los parámetros generales del sistema, empezando por el umbral del aviso de vencimiento.

## Clasificación

| Pieza | Nivel ([`MODULE_STANDARD`](../../engineering/standards/MODULE_STANDARD.md)) | Área |
| --- | --- | --- |
| Tipos de producto | Catálogo de semilla, versionado con el código (como `tbl_status`) | `admin/` (solo lectura) |
| Categorías, marcas, laboratorios, presentaciones, formas farmacéuticas, vías de administración | CRUD simple, patrón maestro ([DEC-020](../../engineering/decisiones/DEC-020-patron-maestro-servidor.md), [DEC-021](../../engineering/decisiones/DEC-021-vista-maestro-cliente.md)) | `admin/` |
| Productos | CRUD complejo: tiene hijos (principios activos, vías) y reglas que dependen del tipo | `admin/` |
| Parámetros generales | Clave sembrada por migración, valor editable | `app/` |

Este es el **primer módulo del dominio**: construye el patrón de catálogos (`defineMaster` / `MasterPage`), que todavía no existe ([`PROJECT_STATE`](../../engineering/PROJECT_STATE.md), "No implementado").

## Decisiones que definen el modelo

| # | Decisión | Efecto |
| --- | --- | --- |
| 1 | **Un producto se vende en una sola unidad de venta** | La unidad es como se vende: la aguja 18G se vende **por caja** (caja = 1 unidad) y el suero por frasco. Existencias y precio van en esa unidad. El contenido ("x 100 unidades") es informativo. Si algo se vendiera de dos formas, serían dos productos |
| 2 | **El tipo de producto decide el formulario** | Medicamento → muestra principios activos, forma farmacéutica y vías. Equipo → al recibir mercancía, muestra el **número de serie, opcional** (un atril no lo tiene) |
| 3 | **IVA por producto** | Casilla "lleva IVA". Si se marca, aparece la tarifa, editable, con 19 % por defecto |
| 4 | **Registro sanitario como texto** | Sin tabla aparte |
| 5 | **Uso humano o veterinario, informativo** | No restringe la venta (todos los clientes son veterinarios) |
| 6 | **Aviso de vencimiento con umbral general** | Un parámetro único para todos los productos, 6 meses por defecto, editable. Se usa en inventario; no bloquea la venta |

### Dónde va el número de serie

El serial **no es del producto sino de cada aparato**: "tensiómetro Kardyo 500" es un producto, y cada tensiómetro que entra tiene su serial. Por eso:

- El **tipo de producto** dice si sus productos manejan serial (`EQUIPMENT` sí, los demás no).
- El serial se escribe al **recibir la mercancía** (`purchasing/`) y se elige al **despachar** (`sales/`). Así se sabe qué aparato se le vendió a cada cliente.
- Es **opcional**: un atril o un equipo sin serial se recibe con el campo vacío.

La tabla de seriales se diseña con el inventario. Este módulo solo deja el indicador listo en el tipo.

## Tipos de producto (`tbl_product_types`, prefijo `pty`)

Es un catálogo de semilla: sus indicadores cambian el comportamiento del código, así que un tipo nuevo exige una migración, no una pantalla.

| `pty_key` | Nombre | Serial | Datos de medicamento | Lote por defecto | Vencimiento por defecto |
| --- | --- | --- | --- | --- | --- |
| `MEDICAL_SUPPLY` | Insumo médico | No | No | Sí | Sí |
| `MEDICATION` | Medicamento | No | **Sí** | Sí | Sí |
| `EQUIPMENT` | Equipo médico | **Sí (opcional)** | No | No | No |
| `INSTRUMENT` | Instrumental | No | No | Sí | No |
| `LAB_REAGENT` | Reactivo e insumo de laboratorio | No | No | Sí | Sí |
| `CHEMICAL` | Químico | No | No | Sí | Sí |
| `SERVICE` | Servicio | No | No | No | No |

Columnas: `pty_id` (int, sin autoincremento), `pty_key` varchar(30) `UNIQUE`, `pty_name` varchar(60), `pty_uses_serial`, `pty_is_medication`, `pty_tracks_stock`, `pty_default_tracks_lot`, `pty_default_tracks_expiry` (tinyint(1)).

**Servicio** (`pty_tracks_stock = 0`): no maneja inventario, lote, vencimiento ni serial. Se vende como una línea más. Ejemplo: **domicilio**, que se cobra a algunos clientes y a otros no. El service fuerza `prd_tracks_lot = prd_tracks_expiry = 0` en los productos de este tipo. El resto de los tipos tienen `pty_tracks_stock = 1`. Sin columnas de autoría (tabla exenta, [`DATABASE_STANDARD`](../../engineering/standards/DATABASE_STANDARD.md), "Tablas exentas").

Los valores "por defecto" **llenan** las casillas de lote y vencimiento al crear el producto. Se pueden cambiar en cada producto: una riñonera es un insumo y no maneja lote.

## Catálogos simples (patrón maestro)

Todos llevan nombre único entre no eliminados, estado, autoría e idempotencia, igual que `tbl_profiles`.

| Tabla | Prefijo | Qué guarda | Ejemplos del portafolio |
| --- | --- | --- | --- |
| `tbl_categories` | `cat` | Línea de producto | Hospitalario, laboratorio, suturas, administración de líquidos, uso intrahospitalario |
| `tbl_brands` | `bra` | Marca o nombre comercial | ZIBOJECT, DISPOCOL, JANAMED, DELTKACINA, GENÉRICA |
| `tbl_laboratories` | `lab` | Laboratorio o fabricante | DELTA, BIOSANO, FRESENIUS KABI, BAXTER |
| `tbl_presentations` | `prs` | Unidades y empaques | Unidad, ampolla, vial, frasco, par, caja, paquete, bolsa, pote, gradilla |
| `tbl_pharmaceutical_forms` | `phf` | Forma farmacéutica | Solución inyectable, polvo para reconstituir, cápsula, tableta, suspensión oral |
| `tbl_administration_routes` | `adr` | Vía de administración | I.V, I.M, S.C, oral, tópica, inhalada, epidural |

## Productos (`tbl_products`, prefijo `prd`)

| Columna | Tipo | Obligatorio | Regla |
| --- | --- | --- | --- |
| `prd_id` | int AI | — | — |
| `prd_code` | varchar(30) | Sí | **Lo escribe quien crea el producto.** En mayúsculas, **único entre no eliminados**. La carga inicial usa los códigos actuales (`2-A`, `16-D-VET`); los repetidos se corrigen en el archivo de revisión antes de cargar. Los **códigos de barras** van aparte, varios por producto, en `tbl_product_barcodes` ([SPEC_COMPRAS](SPEC_COMPRAS.md), "Códigos de barras del producto") |
| `prd_name` | varchar(200) | Sí | Lo que se muestra en cotizaciones y pedidos |
| `prd_description` | varchar(1000) | No | Talla, calibre, color, medidas, material, accesorios |
| `pty_id` | int FK | Sí | Tipo. **No se puede cambiar** después de crear el producto |
| `cat_id` | int FK | Sí | Categoría |
| `bra_id` | int FK | No | Marca |
| `lab_id` | int FK | No | Laboratorio o fabricante |
| `prd_reference` | varchar(100) | No | Referencia o modelo del fabricante |
| `prd_sanitary_registration` | varchar(100) | No | Texto libre: INVIMA, ICA, vital no disponible, "no requiere" |
| `prd_usage` | varchar(10) | Sí | `HUMAN` o `VETERINARY` (`CHECK`) |
| `prd_sale_unit_prs_id` | int FK | Sí | Unidad de venta, en la que se cuentan las existencias (caja, frasco, ampolla, vial, par) |
| `prd_content_quantity` | int | No | Contenido de la unidad de venta: 100 en "caja x 100 unidades". ≥ 1 |
| `prd_content_prs_id` | int FK | No | Qué contiene: unidades, ampollas, pares. Va junto con la cantidad: los dos o ninguno (`CHECK`) |
| `prd_sale_price` | DECIMAL(18,2) | Sí | **Precio por unidad de venta** (la caja de agujas a $14.500), ≥ 0 (`CHECK`) |
| `prd_has_vat` | tinyint(1) | Sí | Lleva IVA |
| `prd_vat_rate` | DECIMAL(5,2) | Si lleva IVA | Mayor que 0 y hasta 100, **solo si** `prd_has_vat = 1`; si no, `NULL` (`CHECK`). El formulario propone 19 |
| `prd_tracks_lot` | tinyint(1) | Sí | Toma el valor del tipo; editable |
| `prd_tracks_expiry` | tinyint(1) | Sí | Toma el valor del tipo; editable. Solo puede ser 1 si `prd_tracks_lot = 1` (`CHECK`) |
| `prd_is_sterile` | tinyint(1) | Sí | Estéril |
| `prd_cold_chain` | tinyint(1) | Sí | Requiere cadena de frío |
| `phf_id` | int FK | Solo medicamento | Forma farmacéutica. La exige el service si `pty_is_medication = 1`, y la rechaza si no |
| `sta_id`, autoría, idempotencia | — | — | Como `tbl_profiles` |

Índices: `uq_products_code_active` (sobre la columna generada `prd_code_active`), `uq_products_idempotency_key`, `idx_products_status_name` (`sta_id`, `prd_name`), `idx_products_type`, `idx_products_category`.

### Hijos (solo medicamentos)

| Tabla | Prefijo | Columnas | Regla |
| --- | --- | --- | --- |
| `tbl_product_ingredients` | `pin` | `prd_id` FK, `pin_name` varchar(150), `pin_concentration` varchar(100), `pin_order` | Al menos uno si el tipo es medicamento. Ejemplo: Berodual tiene dos filas, fenoterol 0.50 mcg/ml e ipratropio 0.25 mg/ml |
| `tbl_product_routes` | `prr` | `prd_id` FK, `adr_id` FK, `UNIQUE (prd_id, adr_id)` | Tabla puente N:M. Al menos una vía si el tipo es medicamento |

Los hijos se guardan **completos junto con el producto**, en la misma transacción: se reemplaza la lista entera ([`COMPLEX_CRUD`](../../engineering/patterns/COMPLEX_CRUD.md)).

### Reglas

1. Un producto nace activo. Desactivar o eliminar tiene su propio permiso ([DEC-020](../../engineering/decisiones/DEC-020-patron-maestro-servidor.md)).
2. **No se elimina un producto que tenga lotes o movimientos** (dependientes, cuando exista el inventario).
3. El tipo no cambia después de crear el producto: cambiarlo dejaría datos de medicamento o seriales huérfanos.
4. Un producto no medicamento no puede tener forma farmacéutica, principios activos ni vías.
5. El precio del catálogo es el precio de lista. Cada línea de una venta **guarda su propio precio** (copia del de lista, editable en la venta), para que cambiar el catálogo no altere documentos ya emitidos.

## Exportar a Excel

Según [DEC-027](../../engineering/decisiones/DEC-027-reportes-listados.md): botón **Exportar** en el listado de productos, con permiso propio `export`. Sale lo que muestra la tabla **con sus filtros** (tipo, categoría, marca, uso, estado, búsqueda), sin paginar y con tope de 5.000 filas. Formato `xlsx`, y también `pdf`, que el patrón da sin costo extra.

Columnas: código · nombre · descripción · tipo · categoría · marca · laboratorio · referencia · registro sanitario · uso · unidad de venta · contenido · precio · lleva IVA · tarifa IVA · maneja lote · maneja vencimiento · estéril · cadena de frío · principios activos (medicamentos) · estado.

Sirve también como **portafolio para enviar a los clientes**, en lugar de las listas armadas a mano. Las existencias y los lotes se agregan al reporte cuando exista el inventario.

**Dependencias nuevas:** `exceljs` y `pdfkit`, que DEC-027 ya define pero no están instaladas. Agregarlas requiere aprobación.

## Parámetros generales (`tbl_settings`, prefijo `set`)

| Columna | Tipo | Regla |
| --- | --- | --- |
| `set_id` | int (sin AI) | Fijo por migración |
| `set_key` | varchar(60) `UNIQUE` | Clave simbólica, en el código |
| `set_name` | varchar(100) | Lo que ve el usuario |
| `set_value` | varchar(255) | Valor. **El tipo y el rango los valida el código por cada clave** |
| `set_update_by`, `set_update_at` | — | Quién y cuándo lo cambió |

Las claves se crean por migración: solo se edita el valor, no se crean ni se borran claves desde la pantalla. Cada cambio queda en la bitácora con el valor anterior y el nuevo.

| `set_key` | Nombre | Valor inicial | Validación |
| --- | --- | --- | --- |
| `EXPIRY_WARNING_MONTHS` | Meses de aviso antes del vencimiento | `6` | Entero de 1 a 36 |

Pantalla: `client/src/views/app/settings/`, con permiso propio para ver y para editar.

## Permisos y páginas

Cada catálogo, productos y parámetros tienen su página y sus permisos `view`, `create`, `edit`, `changeStatus` y `delete` (productos además `export`), según [DEC-020](../../engineering/decisiones/DEC-020-patron-maestro-servidor.md). Los `per_id` y `pag_id` exactos se fijan en el desglose, a partir del último número sembrado en `0002_seed_pages_permissions.sql`.

## Carga inicial del portafolio

Los ~265 productos de los dos documentos se cargan **después** de construir el módulo, con un script que:

1. Separa cada fila en producto, lote y precio.
2. Pasa las fechas a un formato único.
3. Genera un **archivo de revisión** (Excel o CSV) con lo que no pudo interpretar: códigos repetidos, precios vacíos o dudosos, registros mal escritos.

Los lotes y las cantidades se cargan con el inventario, cuando llegue el documento de existencias y costos.

## Fuera de alcance

- Proveedores por producto y su precio de compra: van en `partners/` y `purchasing/`.
- Lotes, seriales, existencias, kardex y el aviso de vencimiento en pantalla: van en `inventory/`.
- Stock mínimo y alertas de reposición.

## Preguntas abiertas

Ninguna. Unidad de venta y código resueltos por el usuario el 2026-12-01.
