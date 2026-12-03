# Desglose en tareas: correo, etapa B (cuenta de cobro por correo)

**Propuesta aprobada:** [`SPEC_NOTIFICACIONES.md`](SPEC_NOTIFICACIONES.md) (2026-12-02), "Cuenta de cobro por correo (etapa B)". Depende de la etapa A ([desglose](DESGLOSE_CORREO_ETAPA_A.md), DEC-041).
**Pedido del usuario (2026-12-02):** "sí, sigue con la etapa B". Envío solo con el botón (sin envío automático al emitir).
**Clasificación:** acción nueva sobre un documento del workflow de cobro (no es una transición: el estado no cambia). Toca BD (permiso), servidor (endpoints, constructor del correo) y cliente (diálogo).
**Estado:** implementado (fichas B1–B5, 2026-12-02). Tests unitarios, lint, build, prueba en vivo por API en modo vista previa y en el navegador a 360/390 px (2026-12-02: desde la venta y desde Cuentas de cobro; ahí apareció y se corrigió que el envío inmediato podía quedar "En cola" por el redondeo de `emo_next_attempt_at` a segundos). Pendiente: envío real por SMTP y el 403 en vivo (solo hay un usuario, administrador; cubierto por `requirePermission`). Sin pantalla de detalle de la cuenta (P1): el historial va en el diálogo.

## Decisiones del planificador

| # | Decisión | Por qué |
| --- | --- | --- |
| P1 | **No hay pantalla de detalle** de la cuenta de cobro: el botón va como acción de la fila en "Cuentas de cobro" y en la tarjeta de la cuenta del detalle de la venta (`SaleChargeAccount`). El **historial de envíos** se muestra dentro del mismo diálogo | La spec suponía un detalle que no existe; no se crea una pantalla para esto |
| P2 | Destinatario por defecto: el correo **actual** del cliente (`tbl_customers.cus_email`); si no tiene, el de la copia del documento; si tampoco, vacío y obligatorio | El cliente pudo registrar su correo después de emitir |
| P3 | De 1 a 3 destinatarios en **Para**; casilla "Copia a la empresa" (marcada) que pone `COMPANY_EMAIL` en **Cc**. Si `COMPANY_EMAIL` está vacío, la casilla no aparece; si ya está en Para, no se repite | Spec |
| P4 | Endpoints, con el estilo del módulo: `GET /api/billing/documents/get_email_info?bdoId=` (datos del diálogo e historial) y `POST /api/billing/documents/send_document_email` `{ bdoId, to: [..], copyCompany }` con `Idempotency-Key`. Responden **200** como el resto del módulo | Reusa `handle` del controller |
| P5 | Permiso `billing.documents.sendEmail` (**603**), página 601, solo al Administrador. Lo exigen los dos endpoints | Spec |
| P6 | Enviar bloquea `DOCUMENTO_COBRO` y exige `ISSUED` (409 "Solo se envía una cuenta de cobro emitida."): así no se cruza con una anulación | WORKFLOW_STANDARD, guardas bajo bloqueo |
| P7 | Idempotencia con `runIdempotent` sobre la fila de la bandeja (`emo_idempotency_key/hash`, dueño `emo_create_by`). `dispatchEmail` se llama después de `runIdempotent` (tras el commit), también en el reintento: la reserva atómica evita el doble envío | DEC-016, DEC-041 |
| P8 | Bitácora: operación nueva `ENVIAR_CORREO` sobre `DOCUMENTO_COBRO`, con los destinatarios. No va al historial de estados (no es transición) | ADR-0002 |
| P9 | En **producción sin SMTP** el envío responde 503 "El envío de correo no está configurado." y el diálogo lo avisa sin botón de enviar. En desarrollo (vista previa) se permite, con un aviso de que el correo no sale | Spec |
| P10 | Los constructores de correo se registran en `src/modules/main.emails.js`, importado por `server.js` y por `src/cron/index.js` (el job corre también en `npm run job`, sin la app) | DEC-041: el constructor tiene que estar registrado en todo proceso que envía |
| P11 | Correo: asunto `Cuenta de cobro CC-6325 — <nombre comercial>`; HTML con estilos en línea y texto plano; logo como imagen incrustada (`cid:logo`) si está cargado; adjunto el PDF de `getDocumentPdf` con su nombre ("CUENTA DE COBRO N.6325 - CLIENTE.pdf") | Spec |

## Fichas

### B1. Permiso 603 (BD y constantes)

- `database/migrations/0034_seed_billing_email_permission.sql`: `tbl_permissions` (603, 601, `billing.documents.sendEmail`, `Enviar cuentas de cobro por correo`) y `tbl_profile_permissions` (1, 603). Forma: copiar `0030_seed_price_history_permission.sql`.
- `permissions.constants.js`: `billing.documents.sendEmail: 603`. `prisma/seed.js`: la fila del permiso junto a 600–602.
- `audit.service.js`: `AUDIT_OPERATIONS.SEND_EMAIL = "ENVIAR_CORREO"`.
- **Verificación:** migración aplicada (`npm run db:setup`), `npm test` (el test de catálogos compara constantes, seed y migraciones).

### B2. Constructor del correo

- `src/modules/billing/documents/chargeAccountEmail.js`:
  - `renderChargeAccountEmail({ document, hasLogo })` → `{ subject, html, text }` (pura, escapa HTML). Usa `document.numberText`, `customer.businessName`, `issueDate`, `dueDate`, `total` y del `issuer`: nombre comercial, emisor, NIT, cuenta bancaria, teléfonos y correo.
  - `buildChargeAccountEmail(bdoId)` → `{ html, text, attachments }`: PDF (`getDocumentPdf`) + logo (`findCompanyImage("LOGO")`, `cid: "logo"`).
- `src/modules/main.emails.js`: `registerEmailKind(EMAIL_KINDS.CHARGE_ACCOUNT, buildChargeAccountEmail)`. Importado en `server.js` (antes de `createApp`) y en `src/cron/index.js`.
- **Test:** `test/modules/billing/chargeAccountEmail.test.js`: asunto, escape de HTML, logo solo si existe, texto plano con el total.

### B3. Service, validación, controller y rutas

- `documents.service.js`:
  - `getEmailInfo(bdoId)` → `{ bdoId, numberText, state, canSend, defaultTo: [..], companyEmail, mailConfigured, mailPreview, history: [...] }`. Historial: filas de la bandeja (`emo_kind` `CHARGE_ACCOUNT`, `emo_ref_id`), más recientes primero, máx. 20, con el nombre de quien envió (segunda consulta a `tbl_users` + `Map`, sin FK inventada).
  - `sendDocumentEmail({ bdoId, to, copyCompany, ctx, idempotencyKey })` según P5–P9; devuelve `{ message: "Cuenta de cobro CC-6325 enviada a …" | "…en cola…", emoId, state }`.
- `documents.validation.js`: `to` arreglo de 1 a 3 correos válidos (≤ 120 cada uno, sin repetir), `copyCompany` booleano, `idempotencyKeyRule`.
- Controller y rutas con `requirePermission(P.sendEmail)`.
- **Test** en `test/modules/billing/documents.service.test.js`: anulada → 409; sin permiso cubierto por la ruta; producción sin SMTP → 503; Cc sin repetir; encola y llama a `dispatchEmail` después; bitácora `ENVIAR_CORREO`.

### B4. Cliente

- `billingDocumentsApi.js`: `getDocumentEmailInfoAPI(bdoId)`, `sendDocumentEmailAPI({ bdoId, to, copyCompany }, key)`.
- `views/billing/documents/components/SendDocumentEmailDialog.jsx`: pantalla completa en el teléfono; chips de destinatarios (escribir + Enter o coma, máx. 3); casilla de copia; aviso de vista previa o de "no configurado"; historial de envíos (fecha, para, estado con color, quién, error si falló).
- Acción "Enviar por correo" (ícono `Email`) en `ChargeAccountPage` (estado `ISSUED`, permiso 603) y botón en `SaleChargeAccount`.
- **Verificación:** `npm run lint`, `npm run build`, prueba en el navegador a 360/390 px.

### B5. Prueba en vivo y documentación

- En vivo por API: envío, reintento con la misma clave (un solo correo), cuenta anulada 409, sin permiso 403, `.eml` con el PDF adjunto en `server/logs/mail/`.
- `PROJECT_STATE`, deuda (la fila del correo de la cuenta de cobro se cierra), spec (estado de la etapa).
