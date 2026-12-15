# Desglose en tareas: facturas de compra recibidas por correo

**Propuesta:** [`SPEC_FACTURAS_CORREO`](SPEC_FACTURAS_CORREO.md), aprobada. **Tareas 1 a 6 terminadas el 2026-12-15.** La 7 se hizo con un servidor IMAP simulado y una base temporal; faltan sus pasos con el buzón y los XML reales, y Railway. La spec recoge lo que cambió al construir.
**Clasificación:** workflow (nivel 3). BD, servidor y cliente. Una dependencia nueva: `imapflow`.

Los nombres de tablas, columnas, estados, permisos y rutas están en la spec y no se cambian. **Si una ficha no alcanza, parar y reportar qué falta.**

## Orden y dependencias

| # | Tarea | Depende de | Capa |
| --- | --- | --- | --- |
| 1 | Migración, constantes y seed | — | BD |
| 2 | Parámetro de fecha | 1 | Servidor y cliente |
| 3 | Datos nuevos del lector XML | XML reales | Servidor |
| 4 | Lectura del buzón y job | 1, 2, 3 | Servidor |
| 5 | Módulo `receivedInvoices` y registro de la compra | 1, 3 | Servidor |
| 6 | Pantallas | 4, 5 | Cliente |
| 7 | Prueba completa y documentación | 6 | Todas |

Verificación común: `cd server && npm run lint && npm test` · `cd client && npm run lint && npm run build`.

---

## Tarea 1 — Crear la migración, las constantes y el seed

| | |
| --- | --- |
| **Objetivo** | Las tres tablas, los motivos, los permisos y el parámetro existen |
| **Archivos** | `database/migrations/0045_create_received_invoices.sql`, `database/migrations/README.md`, `server/prisma/schema.prisma` (con `npx prisma db pull`), `server/prisma/seed.js`, y en `server/src/common/`: `constants/permissions.constants.js`, `constants/transitionReasons.constants.js`, `constants/settings.constants.js`, `constants/uniqueConstraints.constants.js`, `services/notification.service.js`, `services/audit.service.js`, `services/transaction.service.js` |
| **Copiar la forma de** | `0024_create_purchasing_inventory.sql` (tablas e historial), `0042_seed_dashboard_sales_permission.sql` (permisos), `0036_create_notifications.sql` (CHECK de tipos) |
| **Reglas** | [`DATABASE_STANDARD`](../../engineering/standards/DATABASE_STANDARD.md), [`WORKFLOW_STANDARD`](../../engineering/standards/WORKFLOW_STANDARD.md) reglas 2 y 4, ADR-0004 |
| **Datos** | Permisos en la página de Compras: 310 `purchasing.receivedInvoices.discard` "Descartar facturas recibidas", 311 `purchasing.receivedInvoices.reopen` "Reabrir facturas recibidas"; ambos al perfil 1. Motivos 24 a 27. Parámetro 20. `ck_notifications_type` admite además `INVOICE_RECEIVED` e `INVOICE_MAIL_FAILED`. `LOCK_ORDER`: `FACTURA_RECIBIDA` antes de `COMPRA`. Entidad de bitácora `RECEIVED_INVOICE` |

**Criterios**

- [ ] La migración se aplica sobre la BD de desarrollo y sobre una vacía.
- [ ] Los tests guardianes de catálogos contra migraciones pasan.
- [ ] La BD rechaza un estado desconocido, `REGISTERED` sin compra y un CUFE repetido.

## Tarea 2 — Agregar el tipo fecha a los parámetros

| | |
| --- | --- |
| **Objetivo** | "Fecha de corte de facturas por correo" se edita en Parámetros |
| **Archivos** | `server/src/common/constants/settings.constants.js` y su test, `client/src/views/app/settings/SettingsPage.jsx` |
| **Copiar la forma de** | `integer(...)` y `parseInteger` en el mismo archivo; `DateField` de `client/src/ui-component/forms` |
| **Datos** | `SETTING_GROUPS.PURCHASING = "Compras"`. Tipo `date`: `AAAA-MM-DD` y día real del calendario. Error: "La fecha de corte no es válida." Ayuda: la de la spec |

**Cuidado:** hoy `SettingsPage.jsx` muestra las imágenes de la cuenta de cobro en todo grupo distinto de "General". Deben salir solo en "Empresa: cuenta de cobro".

**Criterios**

- [ ] `2027-01-01` se guarda y queda en la bitácora; `2027-02-30` y vacío responden 400.
- [ ] Las imágenes aparecen una sola vez. Sin permiso de edición, el campo es de solo lectura.

## Tarea 3 — Sacar del XML el CUFE, el comprador y el total

| | |
| --- | --- |
| **Objetivo** | `readInvoiceXml` devuelve además `cufe`, `buyerNit`, `payableTotal` e `invoiceXml` |
| **Archivos** | `server/src/modules/purchasing/purchases/invoiceReader/invoiceXml.js`, `invoiceReading.service.js` y sus tests |
| **Datos** | CUFE: `cbc:UUID` hijo directo del `Invoice`. Comprador: `AccountingCustomerParty/Party`, como `supplierOf`. Total: `LegalMonetaryTotal/PayableAmount`. `invoiceXml`: el texto del `Invoice` interno. Comparar NIT con o sin dígito de verificación, como `supplierByNit`. Un .zip con varias facturas devuelve todas en una función nueva `readInvoiceXmlAll`; `readInvoiceXml` sigue usando la primera |
| **No tocar** | La respuesta de `read_invoice_xml` |

**Criterios**

- [ ] Factura suelta, `AttachedDocument` y .zip dan los cuatro datos.
- [ ] Los XML reales se leen bien. Los fixtures de test van con los datos anonimizados.

## Tarea 4 — Leer el buzón

| | |
| --- | --- |
| **Objetivo** | `npm run job -- invoiceMail` deja las facturas en `PENDING` |
| **Archivos** | Crea en `server/src/modules/purchasing/receivedInvoices/`: `invoiceMailbox.js` (IMAP) e `invoiceMail.service.js` (clasificar, guardar, avisar). Modifica `server/src/cron/index.js`, `server/src/common/configs/env.config.js`, `server/.env.template`, `server/package.json` y su lock. Tests |
| **Copiar la forma de** | `modules/inventory/stock/stockAlerts.js` (job con avisos), la configuración de SMTP en `env.config.js` |
| **Reglas** | DEC-041; red fuera de la transacción; "Lectura del buzón" y "Seguridad" de la spec |
| **Datos** | `INVOICE_MAIL_HOST` (`imap.gmail.com`), `INVOICE_MAIL_PORT` (993), `INVOICE_MAIL_USER`, `INVOICE_MAIL_PASSWORD`, `CRON_INVOICE_MAIL` (`*/10 * * * *`). Usuario sin contraseña, o al revés: error al arrancar. Registrador de `imapflow` apagado |

**Criterios** (tests con el buzón simulado)

- [ ] Cada resultado de `ima_result` tiene su caso; un correo con dos facturas crea dos.
- [ ] La segunda corrida no crea nada. Adelantar la fecha de corte recupera los `BEFORE_CUTOFF`.
- [ ] Un fallo de red no marca el correo. Tres fallos seguidos avisan una vez al día.
- [ ] Sin credencial no conecta ni falla. La contraseña no aparece en los registros.

## Tarea 5 — Crear el módulo y unirlo a guardar la compra

| | |
| --- | --- |
| **Objetivo** | La API de la spec responde, y guardar la compra registra la factura |
| **Archivos** | Crea en `server/src/modules/purchasing/receivedInvoices/`: `receivedInvoices.routes.js`, `.controller.js`, `.service.js`, `.validation.js`, `receivedInvoicesTerms.js`. Modifica `modules/main.routes.js`, `purchases.service.js`, `purchases.validation.js`, `purchases.controller.js`. Tests |
| **Copiar la forma de** | `purchasing/purchases` (`purchasesTerms.js`, transiciones, idempotencia) |
| **Reglas** | [`ENDPOINT_STANDARD`](../../engineering/standards/ENDPOINT_STANDARD.md), [`WORKFLOW_STANDARD`](../../engineering/standards/WORKFLOW_STANDARD.md), DEC-013 |
| **Mensajes** | 404 "No se encontró la factura recibida." · 409 "La factura ya está {estado}." · 409 al reabrir con compra viva: "La factura ya es la compra {número}: elimínala o anúlala primero." · 409 "Ya se está revisando el correo." · 503 "El correo de facturas no está configurado." · 503 "No se pudo revisar el correo. Intenta de nuevo en unos minutos." |

**Criterios**

- [ ] Transiciones válidas, prohibidas, sin permiso, reintento con la misma clave y dos a la vez.
- [ ] Si guardar la compra falla, la factura sigue `PENDING`.
- [ ] `save_purchase` sin `rinId` se comporta igual que hoy. El XML no sale en el listado.

## Tarea 6 — Construir las pantallas

| | |
| --- | --- |
| **Objetivo** | Verificar, descartar y reabrir desde Compras, en el teléfono y en el escritorio |
| **Archivos** | Crea `client/src/api/requests/receivedInvoicesApi.js` y, en `client/src/views/purchasing/purchases/components/`, `ReceivedInvoicesTab.jsx`, `DiscardInvoiceDialog.jsx`, `InvoiceMailsDialog.jsx`. Modifica `PurchasePage.jsx`, `PurchaseDialog.jsx`, `client/src/layout/MainLayout/Header/NotificationsMenu.jsx` |
| **Copiar la forma de** | `CancelPurchaseDialog.jsx`; la carga de `InvoiceReader` en `PurchaseDialog.jsx` |
| **Reglas** | [`FRONTEND_STANDARD`](../../engineering/standards/FRONTEND_STANDARD.md), [`DESIGN_SYSTEM`](../../engineering/standards/DESIGN_SYSTEM.md) |
| **Datos** | El aviso enlaza a `/purchasing/purchases?tab=received`. Textos: los de "Pantallas" de la spec |

**Criterios**

- [ ] "Verificar" abre la compra con la factura cargada; un renglón sin resolver impide guardar.
- [ ] Tras "Guardar y confirmar", la factura sale de "Por verificar" y la existencia sube.
- [ ] Usable con toques a 360 y 390 px, sin desplazamiento horizontal.

## Tarea 7 — Probar de punta a punta y documentar

1. En desarrollo, con el buzón real y la fecha de corte adelantada temporalmente: enviar una factura, un .zip con otra, un correo sin factura y la primera repetida.
2. Verificar y confirmar una; comprobar existencia y kardex. Descartar y reabrir otra. Anular la compra y reabrir su factura.
3. Probar con contraseña incorrecta y con dos usuarios a la vez.
4. Borrar los datos de prueba y devolver la fecha de corte a 2027-01-01.
5. Poner las variables en Railway y actualizar los documentos que lista la spec.
