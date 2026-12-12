# Desglose en tareas: cargar la factura por foto (etapa 2)

**Propuesta aprobada:** etapa 2 de [`SPEC_LECTURA_FACTURAS`](SPEC_LECTURA_FACTURAS.md). El usuario la aprobó el 2026-12-11: pidió avanzar por las etapas sin volver a preguntar y probar todo antes de cerrar.
**Estado:** implementado y probado el 2026-12-11 (resultado en `SPEC_LECTURA_FACTURAS`, "Resultado de la etapa 2").
**Clasificación:** amplía un workflow existente (compras, nivel 3). Toca BD, dependencias, servidor y cliente. No crea permisos: leer la factura usa `purchasing.purchases.create` (301).

## Decisiones (las toma quien planifica)

| Tema | Decisión |
| --- | --- |
| Dependencias nuevas (servidor) | `onnxruntime-node` y `sharp`, con versión exacta, las mismas del prototipo: 1.31.1 y 0.35.6 |
| Modelos | `det.onnx` (PP-OCRv4 det, 4,7 MB), `rec.onnx` (PP-OCRv5 latino, 7,8 MB) y `dict.txt` en `server/src/modules/purchasing/purchases/invoiceReader/models/`. Licencia Apache 2.0 (PaddleOCR). Van en el repositorio, así la imagen de Railway los trae sin descargarlos |
| Dónde corre | Un hilo aparte (`worker_threads`), uno solo, creado al primer uso. Los modelos se cargan una vez. Se cierra tras 10 minutos sin uso, para liberar memoria |
| Concurrencia | Una foto a la vez. Si el lector está ocupado: 503 `El lector está leyendo otra factura. Intenta de nuevo en un momento.` |
| Tiempo máximo | 120 s. Al pasarlo, se termina el hilo y se responde 503 `La lectura tardó demasiado. Intenta con una foto más nítida o más cerca.` |
| Límite por usuario | 30 lecturas cada 15 minutos por usuario (`express-rate-limit` con la clave `use_id`). Mensaje 429 `Demasiadas lecturas de facturas. Espera unos minutos.` |
| Envío de la foto | Cuerpo binario (`Content-Type: image/jpeg` o `image/png`) con `express.raw` solo en esa ruta, hasta 5 MB. El tipo se valida por la firma del archivo (como `companyImages.js`). La foto no se guarda. El cliente la reduce antes a 2400 px por el lado mayor, en JPEG |
| Proveedor | `supId` opcional en la consulta. Si no llega, se busca un NIT de un proveedor activo en el texto leído. Sin proveedor, no hay memoria |
| Número de factura | Se busca en el texto ("FACTURA ... No."). Es una propuesta: el usuario lo revisa |
| Fecha impresa | Se devuelve como referencia y **no se guarda** (SPEC, "Fecha de pago") |
| Reconocer el producto | **Cambiado el 2026-12-11, todo por el nombre:** (1) memoria del proveedor por la misma descripción → `RECOGNIZED`, (2) código de barras estándar del XML → `RECOGNIZED`, (3) descripción aprendida casi igual (≥ 0,8 en los dos sentidos) → `SUGGESTED` con ese producto, (4) nombre del catálogo más parecido (≥ 0,5, sin el código) → `SUGGESTED`. El código impreso por el proveedor no se usa |
| Clave de la memoria | `spa_key` = la descripción en mayúsculas, sin tildes, con espacios simples, recortada a 150, con el prefijo `D:` (la validación de `save_purchase` solo acepta `D:`). Antes del 2026-12-11 se usaba el código con `C:`; no quedó ninguna guardada |
| Unidades | Con la memoria: cantidad = cantidad leída × `spa_product_units` / `spa_invoice_units`, y debe dar un número entero. Costo = costo leído × `spa_invoice_units` / `spa_product_units`, redondeado a centavos (lo calcula el servidor, DEC-024). Si no da entero, no se convierte y queda el aviso `La cantidad no da entera con la equivalencia: revísala.` |
| Convertir tras elegir el producto a mano | Ruta pura `POST /convert_invoice_units` (permiso 301). No escribe |
| Lote | Se busca entre los lotes del producto sin guiones, espacios, barras ni puntos. Si existe, se propone **como está guardado**, con su vencimiento y sus datos de marca. Si el vencimiento leído es otro, aparece un aviso |
| Avisos (no bloquean) | `El renglón no cuadra con la factura.` (marca `alerta`); `La cantidad se dedujo del total: revísala.` (marca `deducido`); `La suma de los renglones no coincide con el total impreso.`; `La factura dice N renglones y se leyeron M.`; `No se reconoció el proveedor: elígelo.`; `No se encontró la tabla de productos en la foto.` |
| Memoria al guardar | `save_purchase` recibe por línea `source: { key, description, invoiceUnits, productUnits }`, opcional. Dentro de la transacción, ya con PROVEEDOR y PRODUCTO bloqueados, se hace un upsert por (`sup_id`, `spa_key`): la última corrección gana. Sin bitácora propia: forma parte de guardar la compra |
| Pantalla | En "Registrar compra", el botón **Cargar factura (foto)** acepta una o varias fotos (`accept="image/jpeg,image/png"`; en el teléfono ofrece la cámara). Si ya hay líneas, pregunta "Agregar" o "Reemplazar". Lo `RECOGNIZED` entra como línea, con la etiqueta "Reconocido" y el texto de la factura. Lo `SUGGESTED` y lo `NONE` quedan en el panel **Renglones por revisar**, que propone el producto sugerido, permite buscar otro, poner la equivalencia o descartar (con opción de recuperar). Mientras queden renglones por revisar no se guarda: `Revisa los renglones de la factura antes de guardar.` |

Número de migración: **0044**. El stash "Inventario inicial + pagos y cartera" usa 0043–0046: al recuperarlo se renumera desde 0045.

## Orden y dependencias

| # | Tarea | Depende de | Capa |
| --- | --- | --- | --- |
| 1 | Migración 0044 (`tbl_supplier_product_aliases`) y `db pull` | — | BD |
| 2 | Dependencias, modelos y lector (motor + hilo) | — | Servidor |
| 3 | Armado de renglones (reglas puras) con tests | — | Servidor |
| 4 | Servicio de lectura: proveedor, productos, memoria, lotes, unidades, avisos; ruta, validación y tests | 1, 2, 3 | Servidor |
| 5 | Guardar la memoria en `save_purchase` | 1 | Servidor |
| 6 | Pantalla: cargar, revisar y guardar | 4, 5 | Cliente |
| 7 | Imagen de Railway, documentación y prueba con las fotos | 6 | Infra y docs |

---

## Tarea 1 — Migración 0044

**Archivos:** `database/migrations/0044_create_supplier_product_aliases.sql`, `database/migrations/README.md` (INV-D41) y `server/prisma/schema.prisma` (con `db pull`).

`tbl_supplier_product_aliases`:

- `spa_id` int AI PK;
- `sup_id` y `prd_id`, int NOT NULL, con FK;
- `spa_key` varchar(160) NOT NULL;
- `spa_description` varchar(300) NOT NULL;
- `spa_invoice_units` y `spa_product_units`, int NOT NULL DEFAULT 1;
- las cuatro columnas de autoría `spa_create_by/at` y `spa_update_by/at`, con FK a `tbl_users`;
- `UNIQUE uq_supplier_product_aliases_key (sup_id, spa_key)` e índice en `prd_id`;
- `CHECK ck_supplier_product_aliases_units`: las dos unidades entre 1 y 100000.

**Aceptación:** se aplica al arrancar y `db pull` trae el modelo.

## Tarea 2 — Lector

**Archivos:**

- `server/src/modules/purchasing/purchases/invoiceReader/ocrEngine.js`: el motor del prototipo `docs/info/lectura_facturas/engine.cjs`, en ESM, con las rutas de los modelos relativas al archivo.
- `ocrWorker.js`: el hilo. Recibe `{ buffer }` y devuelve las cajas y la relectura de cantidades.
- `ocrRunner.js`: un solo hilo, ocupado → 503, tiempo máximo, cierre por inactividad.

Hilos de ONNX: `min(4, os.availableParallelism())`.

**Aceptación:** una foto de prueba devuelve cajas con texto. Los errores del hilo llegan como 503, sin tumbar el proceso.

## Tarea 3 — Armado de renglones

**Archivos:** `invoiceReader/invoiceLines.js` (líneas e inclinación, de `lines.cjs`) y `invoiceReader/invoiceParse.js` (columnas, renglones y cuentas de control, de `parse.cjs`).

Son funciones puras con la misma lógica que el prototipo. Devuelven `{ rows, need, sum, items, found }`. Cada renglón trae: `qty`, `unit`, `total`, `disc`, `iva`, `lot`, `exp`, `desc`, `code`, `flag` y `text`.

**Tests** con cajas armadas a mano (sin datos de clientes):

- una tabla con encabezado CANT/DESCRIPCION/VALOR UNITARIO/TOTAL;
- un renglón que no cuadra;
- la cantidad deducida del total;
- fechas en los formatos vistos (`2027-05-31`, `31/05/2027`, `MAY 2027` → último día);
- importes con punto y coma de miles.

## Tarea 4 — Servicio y ruta de lectura

**Archivos:**

- `invoiceReader/invoiceReading.service.js`;
- `purchases.routes.js`, `purchases.controller.js` y `purchases.validation.js`;
- `server/src/modules/admin/products/products.service.js`: se exporta la forma de opción de producto, para no duplicarla.

**Rutas:**

- `POST /read_invoice_photo?supId=` → `{ supId, supplierName, invoiceNumber, printedDate, rows: [{ mark, text, code, description, product, quantity, unitCost, discountPercent, vatRate, lotNumber, expiryDate, lot, source, warnings }], warnings, summary: { rows, recognized, suggested, none } }`;
- `POST /convert_invoice_units` `{ quantity, unitCost, invoiceUnits, productUnits }` → `{ quantity, unitCost }` o 400 con el mensaje de unidades.

**Tests:** reconocer por memoria, barcode y nombre; conversión entera y no entera; lote sin separadores; foto que no es imagen (400) y lector ocupado (503).

## Tarea 5 — Memoria al guardar

`purchases.validation.js` admite `lines.*.source` opcional:

- `key`: texto de 1 a 160;
- `description`: texto de 1 a 300;
- `invoiceUnits` y `productUnits`: enteros de 1 a 100000.

`purchases.service.js` hace el upsert en las dos ramas de `savePurchase`.

**Test:** guardar con `source` crea o actualiza el alias.

## Tarea 6 — Pantalla

**Archivos:**

- `client/src/api/requests/purchasesApi.js`: `readInvoicePhotoAPI` y `convertInvoiceUnitsAPI`;
- `purchaseOptions.js`: `source`, `readMark` y `readText` en la línea, y `source` en el payload;
- `components/InvoiceReader.jsx` (nuevo): botón, reducción de la foto, progreso y pregunta de agregar o reemplazar;
- `components/InvoiceReview.jsx` (nuevo): resumen, avisos y renglones por revisar;
- `PurchaseDialog.jsx` y `PurchaseLines.jsx`: etiqueta "Reconocido" y texto de la factura en la línea.

Primero el teléfono: 360 y 390 px. Cada marca lleva texto e ícono, no solo color.

## Tarea 7 — Cierre

- `Dockerfile`: no necesita paquetes del sistema (bookworm trae glibc).
- Una ficha DEC del lector local (DEC-044).
- Actualizar `SPEC_LECTURA_FACTURAS`, `SPEC_COMPRAS`, `STACK`, `PROJECT_STATE` y `DOMAIN_INVARIANTS` si aplica.
- Prueba en vivo: las fotos de `docs/info/facturas clientes imagenes/` por la API, más el navegador a 360/390 px.
