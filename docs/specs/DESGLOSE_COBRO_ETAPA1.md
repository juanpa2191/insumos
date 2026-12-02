# Desglose en tareas: cobro, etapa 1 (cuenta de cobro y su PDF)

**Propuesta aprobada:** [`SPEC_COBRO.md`](SPEC_COBRO.md) (2026-12-02), etapa 1: "Cuenta de cobro: parámetros de la empresa, consecutivo, emitir desde la venta, PDF, anular. Bloqueo de anular venta con cuenta vigente".
**Pedido del usuario (2026-12-02):** "En el módulo de venta debo tener la opción de generar el PDF de la cuenta de cobro".
**Clasificación:** workflow (nivel 3) en el área `billing/` ya registrada ([DEC-039](../../engineering/decisiones/DEC-039-areas-dominio-insumos.md)); toca ventas (guarda al anular) y parámetros.
**Estado:** implementado (fichas 1–10, 2026-12-02). Probado en vivo por API; la pantalla, con lint y build: falta la prueba en el navegador a 360/390 px.

## Decisiones del usuario (2026-12-02)

| # | Decisión |
| --- | --- |
| U1 | Logo, firma y QR de pago se **suben en Parámetros** y se guardan en la BD |
| U2 | Los datos de la empresa se **precargan** con los de la cuenta de cobro de muestra (CC 6324) y se corrigen en Parámetros |
| U3 | La primera cuenta del sistema es la **6325**; el usuario confirmará después el número real (se cambia en Parámetros) |

## Decisiones del planificador (a confirmar en la aprobación)

| # | Decisión | Cambio frente a la spec | Por qué |
| --- | --- | --- | --- |
| P1 | El consecutivo sale del parámetro **"Primer número de cuenta de cobro"** (6325): siguiente = el mayor entre ese parámetro y el último emitido + 1. Se emite bajo el bloqueo de esa fila de parámetro | Sin `tbl_document_sequences` | Una tabla menos; permite saltar al número real si se emitieron cuentas a mano (subiendo el parámetro); el bloqueo serializa las emisiones; `UNIQUE (bdo_type, bdo_number)` respalda. Nunca baja ni reutiliza |
| P2 | La cuenta imprime la **dirección de entrega de la venta** (no la principal del cliente) | Antes: principal | La venta ya eligió a dónde se entregó; es la que corresponde a esa cuenta |
| P3 | Imágenes en `tbl_company_images`: PNG o JPG (lo que lee `pdfkit`), **hasta 500 KB** cada una, enviadas en base64 | — | Sin dependencia nueva (`multer`) y dentro del límite de 1 MB del cuerpo JSON |
| P4 | Las imágenes **no se copian** en cada cuenta (sí los textos de la empresa, el cliente y las líneas, INV-B3): un PDF viejo sale con el logo, la firma y el QR vigentes | Excepción a INV-B3 | Copiar ~1 MB por documento infla la BD; logo y QR casi no cambian. Queda en la deuda |
| P5 | La tabla `tbl_billing_documents` y sus líneas se crean **con todas las columnas** de la spec (notas incluidas, nulas), para que la etapa 2 no rehaga la tabla | — | Una migración en vez de dos |
| P6 | Etapa 1 siembra solo `billing.documents.view` (600), `issue` (601) y `cancel` (602); `export` y `deleteDraft` llegan con su uso | Menos permisos ahora | No se siembra un permiso sin pantalla |
| P7 | Anular la cuenta pide motivo del catálogo, ámbito nuevo `CHARGE_ACCOUNT_CANCEL`: "Error en los datos", "Venta anulada o rehecha", "Otro (explicar)" | — | Regla 11 de WORKFLOW_STANDARD |
| P8 | Una vez anulada, la venta puede emitir **otra** cuenta (número nuevo); la anulada conserva el suyo | — | INV-B1 (una vigente) |

## Modelo

**Migración `0031_create_billing_documents.sql`:**

- `tbl_settings.set_value` pasa a `VARCHAR(2000)` (el texto legal y la descripción no caben en 255).
- `tbl_billing_documents` (`bdo`), según la spec, sin `tbl_document_sequences`. Más: `cad_id` (FK, dirección de la venta), `trr_id` + `bdo_cancel_observation` + `bdo_cancelled_at` / `bdo_cancelled_by` (anulación), `bdo_active_sal_id` generada (`sal_id` si es `CHARGE_ACCOUNT` y no `CANCELLED`) con `UNIQUE` (INV-B1), `UNIQUE (bdo_type, bdo_number)` (INV-B2). `bdo_issuer_snapshot` y `bdo_customer_snapshot` JSON.
- `tbl_billing_document_lines` (`bdl`), según la spec.
- `tbl_company_images` (`cim`): `cim_key` PK (`LOGO`, `SIGNATURE`, `PAYMENT_QR`), `cim_mime` (`image/png` | `image/jpeg`, CHECK), `cim_data` MEDIUMBLOB, `cim_size` int (CHECK ≤ 512000), `cim_update_by`, `cim_update_at`.
- Motivos 10-12 del ámbito `CHARGE_ACCOUNT_CANCEL`.

**Migración `0032_seed_billing_settings_pages_permissions.sql`:** grupo "Cobro" (`pag_id` 600, orden 30), página "Cuentas de cobro" (601, `/billing/documents`, ícono `ReceiptLong`), permisos 600-602 al Administrador (y 600 a los demás perfiles, como ventas), y los parámetros 2-17 con los valores de la muestra:

| id | Clave | Valor inicial | Tipo |
| --- | --- | --- | --- |
| 2 | `COMPANY_ISSUER_NAME` | LUIS FERNANDO SOLANO A. | texto 120 |
| 3 | `COMPANY_NIT` | 85.469.217-4 | texto 30 |
| 4 | `COMPANY_PERSON_TYPE` | PERSONA NATURAL | texto 60 |
| 5 | `COMPANY_REGIME` | RÉGIMEN SIMPLIFICADO | texto 60 |
| 6 | `COMPANY_VAT_CONDITION` | NO DECLARANTE DE IVA | texto 60 |
| 7 | `COMPANY_TRADE_NAME` | INSUMO MÉDICO-HOSPITALARIO | texto 120 |
| 8 | `COMPANY_DESCRIPTION` | Distribuidora independiente dedicada… (texto de la muestra) | texto largo 1000 |
| 9 | `COMPANY_ADDRESS` | DIAGONAL 79 N. 9-133. MEDELLÍN | texto 200 |
| 10 | `COMPANY_MOBILE` | 304 387 7788 | texto 30 |
| 11 | `COMPANY_PHONE` | (604) 5814964 | texto 30 |
| 12 | `COMPANY_EMAIL` | el correo de la muestra | texto 120 |
| 13 | `COMPANY_BANK_ACCOUNT` | CUENTA DE AHORRO N. 268-707-405-99 BANCOLOMBIA | texto 200 |
| 14 | `CHARGE_ACCOUNT_FORMAT` | FORMATO N.04. | texto 60 |
| 15 | `PAYMENT_TERM_DAYS` | 7 | entero 1-120 |
| 16 | `CHARGE_ACCOUNT_LEGAL_TEXT` | Observación de la muestra | texto largo 2000 |
| 17 | `CHARGE_ACCOUNT_FIRST_NUMBER` | 6325 | entero 1-999999999 |

`settings.constants.js` agrega el tipo `text` (`maxLength`, `multiline`, `required`) y el campo `group` ("General" / "Empresa: cuenta de cobro") para la pantalla.

## API (`/api/billing/documents`)

| Endpoint | Permiso | Qué hace |
| --- | --- | --- |
| `POST /pagination_documents` | `view` | Listado (estado, cliente, número, fechas) con conteos por estado |
| `GET /get_document?bdoId=` | `view` | Encabezado, líneas y copias |
| `POST /issue_charge_account` | `issue` | `{ salId }` + `Idempotency-Key`. Bloqueo `VENTA → DOCUMENTO_COBRO`(—) `→ PARAMETRO` (fila 17). Guardas: venta `DISPATCHED`; sin cuenta vigente (409 "La venta V-{n} ya tiene la cuenta de cobro CC-{m}."); parámetros de la empresa completos (400 que dice cuál). Copia la venta tal cual; vence = fecha + plazo. Bitácora |
| `POST /cancel_document` | `cancel` | `{ bdoId, trrId, observation }` + clave. Bloqueo `DOCUMENTO_COBRO`. Solo `ISSUED`. Bitácora |
| `GET /get_document_pdf?bdoId=` | `view` | El PDF (`application/pdf`), con el diseño de la muestra |
| `GET /get_cancel_reasons` | `cancel` | Motivos del ámbito |

**Parámetros (`/api/app/settings`):** `GET /get_company_image?key=` (sirve la imagen), `POST /save_company_image` (`{ key, dataUrl }`), `POST /delete_company_image`; con el permiso de editar parámetros que ya existe.

**Ventas:** `getSale` devuelve `chargeAccount: { bdoId, number, state } | null`; `cancelSale` responde 409 "Primero anula la cuenta de cobro CC-{n}." si hay una vigente.

`LOCK_ORDER`: `COMPRA → VENTA → DOCUMENTO_COBRO → …` (ADR-0004).

## PDF (`billing/documents/chargeAccountPdf.js`, solo presenta)

Carta vertical, como la muestra: encabezado en cada página (logo a la izquierda, descripción a la derecha); recuadro "CUENTA DE COBRO N. 6325" con NIT / persona / régimen, la fecha en casillas día-mes-año, formato y condición de IVA; "1. Debe a"; "2. Empresa y/o persona solicitante" (NIT/CC con DV, empresa, dirección de la venta con municipio, teléfono, solicitante); "3. Descripción" con ítem (código), concepto (**nombre en negrilla** + descripción + laboratorio o marca + lote + vencimiento + registro sanitario), valor, unidad (cantidad) y subtotal; total grande; total **en letras** ("… PESOS M/CTE", utilidad nueva `numberToWords` con tests); "Plazo máximo de pago 7 días"; observación; firma con nombre, celular, teléfono, correo y dirección; cuenta bancaria; pie con el QR, "Para mayor información escanea este código QR" y "Página X | Y". Bordes naranja y celdas azul claro. Una cuenta **anulada** sale con la marca "ANULADA".

## Pantallas

- **Venta despachada** (diálogo y acciones de la fila del listado): "Emitir cuenta de cobro" (con `issue`, confirmación) y, si ya tiene, "Cuenta de cobro CC-6325" con **Descargar PDF**. En el teléfono, botones a todo el ancho.
- **Cuentas de cobro** (`client/src/views/billing/documents/`, `MasterPage`): tarjetas/tabla con número, cliente, venta, fecha, vence, total y estado; acciones "PDF" y "Anular" (motivo).
- **Parámetros:** sección "Empresa: cuenta de cobro" con los textos (los largos, multilínea) y las tres imágenes con vista previa, "Cambiar" y "Quitar".

## Fichas

| # | Tarea | Capa | Archivos |
| --- | --- | --- | --- |
| 1 | Migraciones 0031 y 0032; `db:setup`, `db pull`, `generate` | BD | `database/migrations/`, `schema.prisma` |
| 2 | Constantes: permisos 600-602, motivos 10-12, parámetros 2-17 con el tipo `text`, `LOCK_ORDER`/`LOCKABLE`, entidad de bitácora `DOCUMENTO_COBRO`; `seed.js`; tests de catálogos | Servidor | `common/constants/*`, `transaction.service.js`, `audit.service.js`, `seed.js` |
| 3 | `numberToWords` (pesos, hasta 999.999.999.999) + tests | Servidor | `common/utils/numberToWords.js` |
| 4 | Parámetros: tipo `text`, imágenes de la empresa (guardar, servir, quitar; validar firma PNG/JPG y tamaño) + tests | Servidor | `app/settings/*` |
| 5 | `billing/documents`: service (emitir, anular, listar, detalle), validación, controller, rutas, registro en `main.routes.js` + tests (guardas, consecutivo con el parámetro, idempotencia, 409 por cuenta vigente) | Servidor | `server/src/modules/billing/documents/` |
| 6 | PDF de la cuenta de cobro + test (genera un PDF de 1 y de 2 páginas) | Servidor | `billing/documents/chargeAccountPdf.js` |
| 7 | Ventas: `chargeAccount` en el detalle; guarda al anular + test | Servidor | `sales/sales/sales.service.js` |
| 8 | Cliente: API, botones en la venta, página de cuentas de cobro, ruta y menú | Cliente | `api/requests/billingDocumentsApi.js`, `views/sales/sales/`, `views/billing/documents/`, `MainRoutes.jsx`, `menuIcons.js` |
| 9 | Cliente: parámetros con textos e imágenes | Cliente | `views/app/settings/SettingsPage.jsx` |
| 10 | Docs: `PROJECT_STATE`, ADR-0004, `DOMAIN_INVARIANTS` (INV-B1, B2, B3 con la excepción P4), `migrations/README`, `SPEC_VENTAS` (anulación), `SPEC_COBRO` (P1, P2), `TECHNICAL_DEBT` (P4) | Docs | — |

**Verificación:** `cd server && npm run lint && npm test`; `cd client && npm run lint && npm run build`; en vivo: emitir la cuenta de una venta despachada (CC-6325), emitir dos veces (409), descargar el PDF y compararlo con la muestra, anular la venta con cuenta vigente (409), anular la cuenta y emitir otra (CC-6326), subir una imagen de más de 500 KB (400).
