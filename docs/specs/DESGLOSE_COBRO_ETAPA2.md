# Desglose en tareas: cobro, etapa 2 (notas crédito y débito)

**Propuesta aprobada:** [`SPEC_COBRO.md`](SPEC_COBRO.md) (2026-12-02), etapa 2: "Notas crédito y débito: solo valor y con devolución al inventario".
**Pedido del usuario (2026-12-02):** "empecemos por la 2".
**Clasificación:** workflow con operación entre módulos (nivel 4): la nota crédito con devolución mueve inventario. Área `billing/` ya registrada ([DEC-039](../../engineering/decisiones/DEC-039-areas-dominio-insumos.md)); amplía `billing/documents`, toca inventario (`stockLedger`, kardex), ventas (detalle) y parámetros.
**Estado:** implementado (2026-12-02). Probado en vivo por API (todos los casos de "Verificación", más dos emisiones simultáneas que juntas superaban el tope: una emitida, la otra 400) y en el navegador a 360/390 px (pestañas por tipo, diálogo en los dos modos, emitir desde el diálogo, anular, tarjeta de la venta). Los datos de prueba se borraron.

## Decisiones del usuario (2026-12-02)

| # | Decisión |
| --- | --- |
| U1 | En la nota crédito con devolución, **cada línea elige** si lo devuelto **vuelve a existencias** o **no vuelve** (dañado, con defecto o vencido). Lo que no vuelve baja el cobro pero no suma inventario |
| U2 | Las notas pasan por **borrador** (como dice la spec): se guardan, se editan o eliminan, y se emiten |
| U3 | Las notas arrancan en **NC-1 y ND-1**, con dos parámetros editables ("Primer número de nota crédito / débito"), como la cuenta de cobro |
| U4 | **Una sola página** "Documentos de cobro" (antes "Cuentas de cobro") con pestañas por tipo: Cuentas de cobro · Notas crédito · Notas débito. Las notas se crean desde la cuenta |

## Decisiones del planificador

| # | Decisión | Por qué |
| --- | --- | --- |
| N1 | La etapa 2 **no mueve cartera**: no hay aplicaciones ni saldos. La cuenta muestra su **total neto** = total + notas débito emitidas − notas crédito emitidas. La etapa 3 crea `tbl_receivable_applications` y su migración aplica cada nota crédito emitida a su cuenta (como haría al emitirla) | Sin pagos no hay saldo que mover; la etapa 2 queda usable sola |
| N2 | **Tope de la nota crédito** (INV-B5): su total ≤ total neto de la cuenta sin contarla a ella. Se verifica al guardar el borrador (aviso temprano) y otra vez al emitir, bajo bloqueo | Los borradores no reservan; dos notas emitidas a la vez se serializan por el bloqueo de la cuenta |
| N3 | **Devolución** (INV-B6): por línea de la cuenta, cantidad ≤ despachada − devuelta en notas crédito **emitidas** (no anuladas). Mismo lote de la venta. Valor = cantidad × precio unitario de la venta; IVA con la tasa de la línea de la venta (0 hoy) | La cuenta copia la venta; lo devuelto se valora igual |
| N4 | **Seriales:** un producto con serial devuelve exactamente `cantidad` seriales, elegidos entre los vendidos en esa línea que no estén ya devueltos en una nota emitida. Tabla `tbl_billing_line_serials`. Si la línea vuelve a existencias, al emitir el serial pasa de `SOLD` a `IN_STOCK` (debe seguir `SOLD`); al anular, vuelve a `SOLD` (debe seguir `IN_STOCK`) | La existencia y los seriales no se descuadran |
| N5 | **Inventario:** emitir crea `RETURN` (+cantidad, costo de la salida original `sll_unit_cost`) solo para las líneas que vuelven a existencias; anular crea `RETURN_CANCEL` (−) verificando existencia (INV-I1). Volver a un lote vencido se permite (la existencia queda como vencida y no se vende) | Spec, "Inventario" |
| N6 | **Aviso de existencia baja** al anular una nota con devolución (sale mercancía): `notifyLowStockCrossings`, como la venta | SPEC_NOTIFICACIONES, etapa E |
| N7 | **Conceptos** (nota crédito de solo valor y nota débito): de 1 a 20 líneas, concepto de 3 a 300 caracteres y valor > 0; IVA 0. En la línea: `bdl_name` = `bdl_concept` = el concepto, cantidad 1, precio = valor | Sin IVA hoy (decisión 7 de la spec) |
| N8 | **Copias al emitir** (INV-B3): el cliente se copia de la cuenta (mismo cliente y dirección); el emisor, de los parámetros vigentes. La nota débito vence a la fecha de emisión + plazo; la nota crédito no vence. El borrador guarda la fecha de creación y toma la de emisión al emitirse | |
| N9 | **Bloqueos:** guardar, eliminar, emitir y anular una nota bloquean `DOCUMENTO_COBRO` (la cuenta y la nota); emitir y anular con devolución, además `PRODUCTO → LOTE` de las líneas que vuelven a existencias; emitir, el `PARAMETRO` del primer número del tipo (serializa el consecutivo, INV-B2). Las ids se leen antes y se verifican bajo bloqueo (409 "cambió mientras se procesaba"), como el despacho de la venta | ADR-0004 |
| N10 | **Anular la cuenta** exige que no tenga notas en borrador ni emitidas: 409 "Primero anula o elimina las notas de la cuenta: NC-1, ND (borrador)." | Spec, `cancel_document` |
| N11 | **Motivos:** de la nota crédito (ámbito `CREDIT_NOTE`, 13-17): Producto con defecto de fábrica · Error en el despacho · Descuento comercial · Error en el precio · Otro (explicar). De la nota débito (`DEBIT_NOTE`, 18-20): Cobro no incluido (flete, domicilio) · Error en el precio · Otro (explicar). Anulación de una nota (`BILLING_NOTE_CANCEL`, 21-23): Error en los datos · Nota duplicada · Otro (explicar) | Regla 11 de WORKFLOW_STANDARD |
| N12 | **Permiso nuevo 604** `billing.documents.saveNote` ("Preparar notas crédito y débito": crear, editar y eliminar borradores), solo al Administrador. Emitir usa `issue` (601) y anular `cancel` (602). La página 601 pasa a llamarse "Documentos de cobro" | Una acción, un permiso; quien prepara no siempre emite |
| N13 | **PDF de la nota:** el diseño de la cuenta, con título "NOTA CRÉDITO N. 1" / "NOTA DÉBITO N. 1", una fila "CORRIGE LA CUENTA DE COBRO N. 6325 DEL 02/12/2026 · MOTIVO: …"; la nota débito conserva "1. Debe a", forma de pago, observación legal y cuenta bancaria; la nota crédito cambia "Debe a" por "Emite" y no lleva forma de pago ni observación legal. Un borrador no tiene PDF (409) | Mismo formato que el cliente ya conoce |
| N14 | **Correo:** solo la cuenta de cobro, como hoy. Enviar notas queda en la deuda | Alcance |
| N15 | **Kardex:** `RETURN` "Devolución (nota crédito)" y `RETURN_CANCEL` "Anulación de devolución", con el número de la nota y el cliente. **Venta:** cada línea muestra lo devuelto en notas emitidas | Spec, "Efectos de la venta" |

## Modelo

**Migración `0038_create_billing_notes.sql`:**

- `tbl_billing_document_lines`: `bdl_restock` tinyint(1) NULL (solo líneas de devolución: 1 vuelve a existencias, 0 no), CHECK `bdl_restock IS NULL OR sll_id IS NOT NULL`.
- `tbl_billing_line_serials` (`bls`): `bls_id`, `bdl_id` FK, `ser_id` FK, `UNIQUE (bdl_id, ser_id)`, índice por `ser_id`.
- `tbl_inventory_movements`: `bdo_id`, `bdl_id` (FK), índice por `bdo_id`; tipos `RETURN` (+) y `RETURN_CANCEL` (−) en los CHECK.
- Motivos 13-23 (N11).
- Página 601 → "Documentos de cobro"; permiso 604 (N12) al Administrador.
- Parámetros 18 `CREDIT_NOTE_FIRST_NUMBER` = 1 y 19 `DEBIT_NOTE_FIRST_NUMBER` = 1 ("Primer número de nota crédito / débito", entero 1-999999999, grupo Empresa).

## API (`/api/billing/documents`)

| Endpoint | Permiso | Qué hace |
| --- | --- | --- |
| `POST /pagination_documents` | `view` | + filtro `type` (por defecto `CHARGE_ACCOUNT`) y `parentId`; conteos por tipo (`typeCounts`) y por estado del tipo |
| `GET /get_document` | `view` | + `parent` (de una nota), `notes` (de una cuenta), `netTotal`, `creditKind`, motivo; líneas con `sllId`, `restock` y seriales |
| `GET /get_note_reasons?type=` | sesión | Motivos de la nota crédito o débito |
| `GET /get_returnable_lines?bdoId=` | `saveNote` | Líneas de la cuenta con despachado, devuelto, disponible, precio y seriales devolvibles |
| `POST /save_note` | `saveNote` | Crea (con `Idempotency-Key`) o edita un borrador: `{ bdoId?, parentId, type, creditKind, trrId, observation, lines }` |
| `POST /delete_note` | `saveNote` | Elimina un borrador (lógico) |
| `POST /issue_note` | `issue` | Emite un borrador (clave): número, copias, devolución al inventario |
| `POST /cancel_document` | `cancel` | La cuenta (N10) o una nota emitida (motivo del ámbito de notas; revierte la devolución) |
| `GET /get_document_pdf` | `view` | PDF de cualquier tipo (N13) |

## Fichas

| # | Tarea | Capa | Archivos |
| --- | --- | --- | --- |
| 1 | Migración 0038; `db:setup`, `db pull`, `generate` | BD | `database/migrations/`, `schema.prisma` |
| 2 | Constantes: permiso 604, motivos 13-23, parámetros 18-19, tipos de movimiento `RETURN`/`RETURN_CANCEL` y sus nombres; `seed.js`; tests de catálogos | Servidor | `common/constants/*`, `stockLedger.js`, `seed.js` |
| 3 | Reglas puras de las notas en `documentsTerms.js` (transiciones por tipo, mensajes, importes de conceptos y devoluciones, tope, devolvible) + tests | Servidor | `documentsTerms.js` |
| 4 | Inventario: `returnToStock` y `reverseReturn` en `stockLedger.js`; kardex con `RETURN` | Servidor | `stockLedger.js`, `stock.service.js` |
| 5 | Service de notas: guardar, eliminar, emitir, anular (y guarda de la cuenta), devolvibles, listado por tipo, detalle; validación, controller y rutas + tests | Servidor | `billing/documents/*` |
| 6 | PDF de las notas + test | Servidor | `chargeAccountPdf.js` |
| 7 | Ventas: devuelto por línea en el detalle + test | Servidor | `sales.service.js` |
| 8 | Cliente: API, página con pestañas por tipo, diálogo de la nota (conceptos o devolución), acciones, notas en la tarjeta de la venta, devuelto en la línea | Cliente | `billingDocumentsApi.js`, `views/billing/documents/`, `views/sales/sales/` |
| 9 | Docs: `PROJECT_STATE`, `SPEC_COBRO`, `DOMAIN_INVARIANTS` (B5, B6, B7), `migrations/README`, ADR-0004 si cambia, `TECHNICAL_DEBT` (N14) | Docs | — |

**Verificación:** `cd server && npm run lint && npm test`; `cd client && npm run lint && npm run build`; en vivo: nota crédito de solo valor (NC-1) y tope (400), nota crédito con devolución que vuelve y que no vuelve (kardex y existencia), devolver más de lo despachado (400), nota débito (ND-1), anular la cuenta con notas (409), anular la nota con devolución (la mercancía sale), reintento con la misma clave, PDF de cada tipo; en el navegador a 360/390 px.
