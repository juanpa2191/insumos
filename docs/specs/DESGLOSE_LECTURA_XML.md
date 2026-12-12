# Desglose en tareas: cargar la factura desde el XML (etapa 3)

**Propuesta aprobada:** etapa 3 de [`SPEC_LECTURA_FACTURAS`](SPEC_LECTURA_FACTURAS.md). El usuario pidió el 2026-12-11 avanzar por las etapas sin volver a preguntar y probar todo antes de cerrar.
**Clasificación:** amplía un workflow existente (compras, nivel 3). Toca servidor y cliente. Sin BD (usa `tbl_supplier_product_aliases` de la etapa 2), sin permisos nuevos (`purchasing.purchases.create`, 301) y **sin dependencias nuevas**.
**Estado:** implementado el 2026-12-11. **Sin archivos reales:** en el proyecto no hay XML de proveedores; se probó con facturas armadas según el anexo técnico de la DIAN (UBL 2.1). Falta probar con archivos reales de varios proveedores (criterio de la etapa en la spec).

## Decisiones (las toma quien planifica)

| Tema | Decisión |
| --- | --- |
| Formato | Factura electrónica DIAN, UBL 2.1: `Invoice`, o el `AttachedDocument` que la envuelve (la factura va en `cac:Attachment/cac:ExternalReference/cbc:Description`, como CDATA). Una nota crédito o débito se rechaza |
| Archivo | El `.xml` o el `.zip` que manda el proveedor, hasta 5 MB. Se reconoce por su contenido (firma `PK` o `<`), no por el nombre ni el tipo de la petición |
| Lector XML | Propio (`invoiceReader/xmlRead.js`), sin dependencia: **rechaza `<!DOCTYPE` y `<!ENTITY`** (sin entidades externas ni expansión), solo las 5 entidades predefinidas y las numéricas, profundidad máxima 64 y 200.000 nodos |
| .zip | Propio (`invoiceReader/zipRead.js`) con `zlib.inflateRawSync` y `maxOutputLength`: solo métodos 0 y 8, sin cifrado ni ZIP64, máximo 20 entradas `.xml`, 5 MB descomprimidos por entrada. Se usa el primer `.xml` que sea una factura |
| Proveedor | Por el NIT de `AccountingSupplierParty` (sin el DV) contra los proveedores activos. Si no está: aviso con el nombre y el NIT del XML ("créalo o elígelo"). El proveedor elegido en pantalla manda |
| Número | `cbc:ID` con el prefijo de `sts:Prefix`: `FE` + `12345` → `FE-12345` |
| Fecha | `cbc:IssueDate`, como referencia (la fecha de pago la pone el usuario) |
| Renglón | Cantidad `InvoicedQuantity` (si no es entera, aviso y queda vacía); valor unitario `PriceAmount / BaseQuantity` a centavos; descuento `AllowanceCharge` con `ChargeIndicator=false` (`MultiplierFactorNumeric`, o `Amount / BaseAmount × 100`); IVA el `Percent` del impuesto `01`; código `SellersItemIdentification` o `StandardItemIdentification`, solo para mostrar; `StandardItemIdentification` (GTIN) es el único que se usa para reconocer, como código de barras |
| Lote y vencimiento | `ItemInstance/LotIdentification` (`LotNumberID`, `ExpiryDate`); si no, `AdditionalItemProperty` con nombre "lote" / "venc…"; si no, "LOTE …" y "VENCE …" en la descripción |
| Controles | Cantidad × valor − descuento contra `LineExtensionAmount` del renglón (tolerancia 1 peso): si no cuadra, "El renglón no cuadra con la factura."; la suma de renglones contra `LegalMonetaryTotal/LineExtensionAmount` |
| Producto y unidades | Igual que la foto, por el nombre: memoria del proveedor por la descripción → código de barras estándar → descripción aprendida parecida → nombre del catálogo; equivalencias guardadas; lote existente como está guardado |
| Ruta | `POST /api/purchasing/purchases/read_invoice_xml?supId=`, cuerpo binario (`express.raw`, 6 MB), `create`, mismo límite de 30 lecturas cada 15 min. Responde lo mismo que `read_invoice_photo` |
| Pantalla | Botón "Cargar factura (XML)" junto al de la foto; la misma revisión |

## Mensajes

| Caso | Texto |
| --- | --- |
| Sin archivo | Elige el XML o el .zip de la factura. |
| Más de 5 MB | El archivo debe pesar máximo 5 MB. |
| No es XML ni .zip | El archivo debe ser el XML o el .zip de la factura electrónica. |
| XML mal formado o con DTD | El XML de la factura no se pudo leer. |
| No es factura | El archivo no es una factura electrónica de venta. |
| .zip sin factura | El .zip no trae el XML de la factura. |
| .zip dañado, cifrado o demasiado grande | El .zip no se pudo abrir. |
| Proveedor no registrado | El proveedor {nombre} (NIT {nit}) no está registrado: créalo o elígelo. |
| Cantidad no entera | La cantidad de la factura es {q}: no es entera, revísala. |

## Tareas

1. **Lectores** — `xmlRead.js` y `zipRead.js`, con tests: entidades y DTD rechazadas, CDATA, entidades numéricas, etiquetas cruzadas, .zip guardado y comprimido, cifrado, entrada que excede el tope.
2. **Factura UBL** — `invoiceXml.js`: del XML al mismo renglón que arma la foto (`qty, unit, total, disc, iva, lot, exp, desc, code, barcode, flag, text`) más el encabezado. Tests con una factura y un `AttachedDocument` armados.
3. **Servicio y ruta** — `readInvoiceFile` en `invoiceReading.service.js`, reutilizando el armado de la propuesta; schema, controller y ruta. Test del servicio.
4. **Pantalla** — `readInvoiceXmlAPI` y el botón en `InvoiceReader.jsx`.
5. **Verificación** — tests, lint, build, prueba por API y en el navegador a 360/390 px; documentación.
