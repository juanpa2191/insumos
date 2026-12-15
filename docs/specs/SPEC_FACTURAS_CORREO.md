# Spec: facturas de compra recibidas por correo

> **Aprobada el 2026-12-14 e implementada el 2026-12-15.** Falta probarla con el buzón real y con XML reales. Plantilla: [`WORKFLOW_TEMPLATE`](../../engineering/templates/WORKFLOW_TEMPLATE.md). Desglose: [`DESGLOSE_FACTURAS_CORREO`](DESGLOSE_FACTURAS_CORREO.md). Amplía [`SPEC_COMPRAS`](SPEC_COMPRAS.md) y [`SPEC_LECTURA_FACTURAS`](SPEC_LECTURA_FACTURAS.md), que dejaba fuera "descargar las facturas del correo".

## Propósito

Que las facturas electrónicas de los proveedores lleguen solas a Compras. La app lee un buzón de Gmail, reconoce las facturas por su XML y las deja **por verificar**. La persona encargada las revisa y confirma, y solo entonces la mercancía entra al inventario.

## Qué existe y qué falta

| Pieza | Estado |
| --- | --- |
| Leer el XML o el .zip DIAN, reconocer proveedor y productos, aprender de cada revisión | Existe (`invoiceReader/`, DEC-044) |
| Revisión renglón por renglón y "Guardar y confirmar" | Existe (`InvoiceReview.jsx`, `PurchaseDialog.jsx`) |
| Entrada al inventario al confirmar | Existe (`confirm_purchase`) |
| Procesos programados, campana y push | Existen (`src/cron`, `notification.service.js`) |
| Leer el buzón, bandeja de facturas recibidas, fecha de corte | Construido con esta spec |

## Decisiones del usuario (2026-12-14)

| # | Decisión | Efecto |
| --- | --- | --- |
| U1 | El correo es Gmail | IMAP con contraseña de aplicación |
| U2 | Buzón exclusivo para facturas | El correo personal solo reenvía; la app nunca entra en él |
| U3 | La misma persona verifica y confirma | Sin aprobación de un segundo usuario |
| U4 | Fecha de corte: 1 de enero de 2027, editable en Parámetros | Parámetro `INVOICE_MAIL_CUTOFF_DATE` |
| U5 | Son productos de **proveedores** | Facturas de compra; las de venta no se tocan |

## Decisiones aprobadas con esta spec

| # | Tema | Decisión |
| --- | --- | --- |
| P1 | Credencial | En las variables de entorno del servidor (`INVOICE_MAIL_USER`, `INVOICE_MAIL_PASSWORD`), como la del SMTP. No se escribe en la pantalla ni se guarda en la BD, así que no hace falta cifrado propio. Sin las variables, la función queda apagada |
| P2 | Dependencia nueva | `imapflow` (MIT, cliente IMAP). Descarga solo los adjuntos que interesan; no hace falta un segundo paquete para interpretar el correo |
| P3 | Qué es una factura | Lo decide el **contenido** del adjunto: un `Invoice` UBL 2.1, suelto, en `AttachedDocument` o en .zip. Nunca el asunto ni el remitente |
| P4 | A nombre de quién | El NIT del comprador en el XML debe ser el del parámetro `COMPANY_NIT`, con o sin dígito de verificación. Las demás no entran, pero quedan en el registro de correos leídos |
| P5 | Fecha de corte | Se compara con la **fecha de emisión** de la factura, no con la del correo. Una emitida el 30 de diciembre y recibida el 2 de enero no entra: se carga a mano con "Cargar factura (XML)" |
| P6 | Repetidas | Una factura es única por su CUFE. El mismo correo dos veces no la duplica |
| P7 | Bandeja aparte | Una factura recibida **no** es un borrador de compra: puede no tener proveedor registrado, productos reconocidos ni fecha de pago, que el borrador exige. Se convierte en compra al verificarla |
| P8 | Se guarda el XML | La propuesta se arma al abrir la factura, no al recibirla. Así aprovecha lo aprendido y los proveedores creados después |
| P9 | Todo o nada | La compra se guarda cuando todos los renglones están resueltos. Cerrar la revisión a medias no guarda el avance |
| P10 | El buzón no se modifica | La app no borra, mueve ni marca correos |

## Clasificación

Workflow (nivel 3) en el área existente `purchasing/`, módulo `receivedInvoices`. Al registrarse escribe en el agregado compra dentro de la misma transacción. Entidad única: el proyecto no es multi-tenant.

## Modelo

### Correos leídos (`tbl_invoice_mails`, prefijo `ima`)

Uno por correo procesado. Evita releer y permite responder "¿por qué no llegó la factura?".

| Columna | Tipo | Regla |
| --- | --- | --- |
| `ima_id` | int AI | |
| `ima_uid_validity`, `ima_uid` | bigint unsigned | Identidad del correo en el buzón. `UNIQUE` juntas |
| `ima_from`, `ima_subject` | varchar(200), nulos | Recortados |
| `ima_received_at` | datetime | UTC |
| `ima_result` | varchar(20), CHECK | `RECEIVED` · `DUPLICATED` · `BEFORE_CUTOFF` · `OTHER_BUYER` · `NOT_INVOICE` · `UNREADABLE` |
| `ima_detail` | varchar(300), nulo | Mensaje para el usuario |
| `ima_skipped_issue_date` | date, nula | Emisión más reciente entre las que quedaron antes del corte |
| `ima_create_at` | timestamp | |

Con varios adjuntos se guarda el resultado más útil: `RECEIVED`, `DUPLICATED`, `BEFORE_CUTOFF`, `OTHER_BUYER`, `UNREADABLE`, `NOT_INVOICE`, en ese orden. Si la fecha de corte se adelanta, los `BEFORE_CUTOFF` con una factura que ahora cumple se vuelven a leer.

### Facturas recibidas (`tbl_received_invoices`, prefijo `rin`)

| Columna | Tipo | Regla |
| --- | --- | --- |
| `rin_id` | int AI | |
| `ima_id` | FK → `tbl_invoice_mails` | Correo del que salió |
| `rin_cufe` | varchar(96) | `UNIQUE`. `cbc:UUID` del `Invoice`. Sin CUFE el archivo es `UNREADABLE` |
| `rin_supplier_nit`, `rin_supplier_name` | varchar(20), varchar(200) | Tal como vienen en el XML |
| `rin_invoice_number` | varchar(40), nulo | Con su prefijo |
| `rin_issue_date` | date | |
| `rin_total` | decimal(18,2), nulo | `LegalMonetaryTotal/PayableAmount`, solo para mostrar |
| `rin_line_count` | int | |
| `rin_xml` | mediumtext | XML del `Invoice`, hasta 5 MB. No sale en listados ni en la bitácora |
| `rin_state` | varchar(12), CHECK | `PENDING` · `REGISTERED` · `DISCARDED` |
| `pur_id` | FK → `tbl_purchases`, nula | CHECK: no nula ⇔ `REGISTERED` |
| autoría | estándar | Creación con autor de sistema (nulo) |

El proveedor no se guarda como FK: se busca por NIT al mostrar, para que crear el proveedor baste.

### Historial (`tbl_received_invoice_status_history`, prefijo `rsh`)

Estado anterior, nuevo, acción, `trr_id`, observación, autor, fecha e idempotencia, como `tbl_purchase_status_history`.

### Motivos para descartar (`tbl_transition_reasons`, ámbito `INVOICE_DISCARD`)

| id | Clave | Nombre | Exige observación |
| --- | --- | --- | --- |
| 24 | `NOT_MERCHANDISE` | No es mercancía (servicio o gasto) | No |
| 25 | `ALREADY_REGISTERED` | La compra ya estaba registrada | No |
| 26 | `NOT_RECEIVED` | La mercancía no llegó | No |
| 27 | `OTHER` | Otro (explicar) | Sí |

### Parámetro

`INVOICE_MAIL_CUTOFF_DATE` (id 20), "Fecha de corte de facturas por correo", tipo nuevo `date` (`AAAA-MM-DD`), valor inicial `2027-01-01`, grupo nuevo "Compras". Ayuda: "Solo entran las facturas electrónicas emitidas desde este día."

## Estados y transiciones

| Estado | Significado | Admite |
| --- | --- | --- |
| `PENDING` (Por verificar) | Llegó y nadie la ha revisado. No afecta el inventario | registrar, descartar |
| `REGISTERED` (Registrada) | Ya es una compra | reabrir, solo si su compra se eliminó o se anuló |
| `DISCARDED` (Descartada) | No se va a comprar | reabrir |

| Acción | Desde → hacia | Permiso | Guardas bajo bloqueo | Motivo |
| --- | --- | --- | --- | --- |
| `register` | `PENDING` → `REGISTERED` | `purchasing.purchases.create` (301) | Las de `save_purchase`; la factura sigue `PENDING` | No |
| `discard` | `PENDING` → `DISCARDED` | `purchasing.receivedInvoices.discard` (310) | — | Sí |
| `reopen` | `REGISTERED`, `DISCARDED` → `PENDING` | `purchasing.receivedInvoices.reopen` (311) | Si estaba registrada, su compra está eliminada o anulada | No; observación opcional |

```mermaid
stateDiagram-v2
    [*] --> PENDING: llega por correo
    PENDING --> REGISTERED: register (guardar la compra)
    PENDING --> DISCARDED: discard
    REGISTERED --> PENDING: reopen (compra eliminada o anulada)
    DISCARDED --> PENDING: reopen
```

**Prohibidas:** `REGISTERED` ↔ `DISCARDED` directo; reabrir con la compra viva; borrar una factura recibida.

La factura recibida termina en "Registrada". Si la mercancía ya entró al inventario lo dice el estado de la **compra** (borrador o confirmada), que se muestra junto a ella y no se copia.

## Lectura del buzón

Job `invoiceMail`, cada 10 minutos (`CRON_INVOICE_MAIL`), y botón "Revisar correo ahora". Nunca corren dos a la vez.

1. Sin credencial no hace nada. Conecta a `imap.gmail.com:993` con TLS, abre `INBOX` en **solo lectura**.
2. Busca los correos desde el día anterior a la fecha de corte y quita los ya leídos. Hasta 50 por corrida, del más antiguo al más nuevo.
3. Mira la estructura y descarga solo los adjuntos `.xml` o `.zip` (por extensión o tipo) de hasta 5 MB, máximo 10 por correo.
4. Cada adjunto pasa por el lector existente y por P3 a P6.
5. Cada correo se guarda en su propia transacción: correo leído, facturas y bitácora. El aviso es uno por corrida, después. La llegada no escribe historial: este empieza en la primera transición.
6. Un fallo de red no marca el correo como leído: se intenta en la corrida siguiente.

La red queda fuera de la transacción. El reenvío de Gmail conserva los adjuntos.

## API: `/api/purchasing/receivedInvoices`

| Ruta | Permiso | Qué hace |
| --- | --- | --- |
| `POST /pagination_received_invoices` | 300 | Filtros: factura, proveedor (nombre o NIT), emisión desde y hasta, estado. Cada fila indica si el proveedor está registrado y si ya hay una compra con esa factura |
| `GET /get_received_invoice_proposal?rinId=` | 301 | La misma respuesta que `read_invoice_xml`, desde el XML guardado |
| `POST /discard_received_invoice` | 310 | `rinId`, `trrId`, `observation`; `Idempotency-Key` |
| `POST /reopen_received_invoice` | 311 | `rinId`, `observation`; `Idempotency-Key` |
| `GET /get_discard_reasons` | sesión | Motivos |
| `GET /get_mail_status` | 300 | Si está configurado, última revisión correcta y último error, sin la credencial |
| `POST /check_mail` | 301 | Revisa ahora. 409 si ya hay una revisión en curso; 503 si no está configurado o Gmail no responde. Límite: 6 cada 15 minutos por usuario |
| `POST /pagination_invoice_mails` | 300 | Registro de correos leídos, con su resultado |

`POST /save_purchase` recibe además `rinId` opcional, solo al crear: en la misma transacción pasa la factura a `REGISTERED` con la compra creada. Si ya no está por verificar: 409.

## Pantallas (teléfono primero, 360 y 390 px)

- **Compras:** la primera pestaña es "Por verificar", con su conteo. Cada tarjeta muestra proveedor, factura, emisión, total, número de productos y avisos: "Proveedor nuevo", "Ya registrada como C-000123".
- **Verificar:** abre la ventana de compra que ya existe, con la factura cargada. Ahí no se ofrece cargar foto ni XML. El usuario resuelve cada renglón, completa la fecha de pago, el lote y el vencimiento que falten, y usa **Guardar y confirmar**. "Guardar borrador" también sirve: la compra queda en Borrador.
- **Descartar:** ventana con el motivo.
- **Correos leídos:** ventana desde la pestaña, con el resultado de cada correo, la hora de la última revisión y "Revisar correo ahora".
- **Parámetros:** sección "Compras" con un campo de fecha.

## Transacción, bloqueos y concurrencia

`LOCK_ORDER` agrega `FACTURA_RECIBIDA` **antes** de `COMPRA` (se actualiza ADR-0004).

| Acción | Bloquea |
| --- | --- |
| `register` | `FACTURA_RECIBIDA → PROVEEDOR → PRODUCTO`; crea la compra |
| `discard` | `FACTURA_RECIBIDA` |
| `reopen` | `FACTURA_RECIBIDA → COMPRA` (el `pur_id` se relee y verifica bajo bloqueo) |

| Escenario | Resultado |
| --- | --- |
| Dos personas verifican la misma factura | La primera la registra; la segunda recibe 409 |
| Reintento con la misma clave | El mismo resultado, sin otra compra |
| La factura ya se había registrado a mano | 409 "Esa factura de ese proveedor ya está registrada."; se descarta con su motivo |
| Dos lecturas del mismo correo | El `UNIQUE` del correo y el del CUFE dejan una sola |
| Falla guardar la compra | Rollback: la factura sigue por verificar |
| Se guarda la compra y falla confirmar | Queda el borrador y la factura registrada, como hoy |

## Invariantes nuevas

| Invariante | Mecanismo |
| --- | --- |
| Una factura electrónica se recibe una sola vez | `UNIQUE` sobre `rin_cufe` |
| Una factura registrada tiene su compra, y solo ella | `CHECK` estado ⇔ `pur_id` |
| Recibir una factura no cambia el inventario | Solo `confirm_purchase` escribe en el kardex; test |

## Auditoría y avisos

Cada transición va a la bitácora (entidad nueva, sin el XML). `INVOICE_RECEIVED`: un resumen por corrida ("Llegaron 3 facturas por verificar") a quienes tienen el permiso 301. `INVOICE_MAIL_FAILED`: cuando la revisión falla 3 veces seguidas, como máximo una vez al día, a los mismos usuarios.

## Seguridad

- La contraseña de aplicación no se escribe en la BD, la bitácora, los registros ni las respuestas.
- Un adjunto es contenido no confiable: se aplican los topes y rechazos actuales del lector (DTD, entidades, .zip cifrado o que excede el tope).
- **Cualquiera puede mandar un XML a ese buzón.** La app no valida la firma digital ni consulta a la DIAN. El control es que solo entran facturas al NIT de la empresa, que un proveedor sin registrar se señala y que una persona verifica todo. Ninguna factura se confirma sola.

## Riesgos

- **No se ha probado con XML reales.** El usuario todavía no tiene (2026-12-14): se construyó con facturas armadas según el anexo DIAN. Antes de usarla se necesitan 5 a 10, de proveedores distintos.
- **El NIT de `COMPANY_NIT` (85.469.217-4) debe ser el mismo al que facturan los proveedores.** Si no, todas caerían en `OTHER_BUYER`. Se comprueba con esos XML.
- Muchos proveedores no ponen lote y vencimiento en el XML: se escriben al verificar.
- Cambiar la contraseña de la cuenta de Google revoca las de aplicación: se detecta con `INVOICE_MAIL_FAILED`.
- En desarrollo los jobs no corren solos: `npm run job -- invoiceMail` o el botón.

## Fuera de alcance

Notas crédito y débito, facturas solo en PDF, validar la firma o consultar la DIAN, eventos de acuse y aceptación (RADIAN), guardar el PDF, varios buzones y Outlook.

## Regla de ingeniería

[DEC-045](../../engineering/decisiones/DEC-045-buzon-facturas-recibidas.md).
