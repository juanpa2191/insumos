# Spec: cobro (cuenta de cobro, notas crédito y débito, pagos y cartera)

> **Aprobada** (2026-12-02). Depende de [`SPEC_VENTAS.md`](SPEC_VENTAS.md). Plantilla: [`WORKFLOW_TEMPLATE`](../../engineering/templates/WORKFLOW_TEMPLATE.md). Fuentes: [DEC-039](../../engineering/decisiones/DEC-039-areas-dominio-insumos.md), [`ANALISIS_CUENTA_COBRO.md`](../info/ANALISIS_CUENTA_COBRO.md) y las decisiones del usuario de esta fecha. Se construye **después** de ventas, en tres etapas (ver "Etapas"). El desglose en fichas se escribe al aprobarla.
>
> **Etapa 1** implementada ([desglose](DESGLOSE_COBRO_ETAPA1.md)). **Etapa 2** implementada el 2026-12-02 ([desglose](DESGLOSE_COBRO_ETAPA2.md)), con las decisiones U1-U4 y N1-N15 de su desglose; las que precisan esta spec: lo devuelto elige por línea si vuelve a existencias (U1), las notas empiezan en NC-1 y ND-1 (U3), la página se llama "Documentos de cobro" (U4), sin cartera todavía: la cuenta muestra su total neto (N1), y las notas no se envían por correo (N14).

## Propósito

Cobrarle al cliente lo que se le despachó y saber en todo momento cuánto debe: emitir la **cuenta de cobro** de cada venta, corregirla con **notas crédito** (bajan lo que debe: reclamo, descuento, devolución de mercancía) o **notas débito** (lo suben: un cobro que faltó), registrar los **pagos** y llevar la **cartera** por cliente, incluido el **saldo a favor**.

## Decisiones del usuario

| # | Decisión | Efecto |
| --- | --- | --- |
| 1 | **Una cuenta de cobro por venta** (2026-12-02) | Se emite desde una venta despachada. Consecutivo propio que sigue la numeración actual (la última conocida es la 6324) |
| 2 | **Nota crédito y nota débito** (2026-12-02) | Las dos corrigen una cuenta de cobro emitida. Crédito: baja el saldo (saldo a favor del cliente). Débito: lo sube (saldo en contra). Cada tipo con su consecutivo |
| 3 | **La nota crédito puede devolver mercancía** (2026-12-02) | Dos clases de nota crédito: **solo valor** (reclamo de precio, descuento) y **con devolución**, que elige líneas de la venta, el lote y la cantidad devuelta, y las regresa al inventario. Así se cubren las devoluciones parciales que ventas dejó fuera |
| 4 | **Cartera por cliente** (2026-12-02) | Cada cliente tiene su saldo. Un saldo a favor (por una nota crédito sobre una cuenta ya pagada, o por un pago de más) se **aplica a la siguiente cuenta de cobro** o se registra como **devuelto** al cliente |
| 5 | **Se registran los pagos** (2026-12-02) | Una cuenta queda pendiente, abonada o pagada; la cartera muestra lo vencido según el plazo |
| 6 | **Plazo siempre 7 días** (2026-12-01, ANALISIS_CUENTA_COBRO) | Parámetro general; vencimiento = fecha de emisión + plazo |
| 7 | **Sin IVA hoy** (SPEC_VENTAS, decisión 5) | Columnas de impuesto listas y en 0, para la factura electrónica |

## Clasificación y alcance

| Pieza | Nivel | Área |
| --- | --- | --- |
| Documentos de cobro (`billing/documents`): cuenta de cobro, nota crédito, nota débito | **Workflow con operación entre módulos** (nivel 4): la nota crédito con devolución mueve inventario; todos mueven la cartera | `billing/` (DEC-039) |
| Pagos (`billing/payments`) | Workflow (nivel 3): registrado → anulado; se aplica a cuentas | `billing/` |
| Cartera (`billing/receivables`) | Solo lectura: saldo por cliente y por documento, vencidos | `billing/` |
| Parámetros de la empresa | Claves nuevas en `tbl_settings` (ANALISIS_CUENTA_COBRO) | `app/settings` |

Primer módulo de `billing/`: crea sus carpetas (área ya registrada).

## Modelo

### Documento de cobro (`tbl_billing_documents`, prefijo `bdo`)

Una tabla para los tres tipos, porque comparten encabezado, líneas, numeración, PDF y cartera. El tipo deja espacio a la factura electrónica (DEC-039).

| Columna | Tipo | Regla |
| --- | --- | --- |
| `bdo_id` | int AI | |
| `bdo_type` | varchar(20), CHECK | `CHARGE_ACCOUNT` (cuenta de cobro) · `CREDIT_NOTE` · `DEBIT_NOTE`. Después: `E_INVOICE` |
| `bdo_number` | int | Consecutivo **por tipo**, asignado al emitir (nulo en borrador). `UNIQUE` (`bdo_type`, `bdo_number`). Se muestra `CC-6325`, `NC-1`, `ND-1` |
| `cus_id` | FK | Cliente; en una nota, el de la cuenta que corrige |
| `sal_id` | FK → `tbl_sales`, nulo | Solo en la cuenta de cobro. **Una cuenta vigente por venta**: `UNIQUE` sobre columna generada (`sal_id` si es cuenta y no está anulada) |
| `bdo_parent_id` | FK → `bdo`, nulo | Solo en notas: la cuenta de cobro que corrige (obligatoria). CHECK por tipo |
| `bdo_credit_kind` | varchar(10), nulo | Solo nota crédito: `VALUE` (solo valor) o `RETURN` (con devolución) |
| `bdo_reason` | `trr_id` + observación | Motivo obligatorio en notas (catálogo, ámbitos `CREDIT_NOTE` y `DEBIT_NOTE`) |
| `bdo_state` | varchar(12), CHECK | `DRAFT` · `ISSUED` · `CANCELLED` |
| `bdo_issue_date`, `bdo_due_date` | date | Vencimiento = emisión + plazo (solo cuenta y nota débito) |
| `bdo_subtotal`, `bdo_vat`, `bdo_total` | decimal(18,2) | Positivos; el signo lo da el tipo. Los calcula el servidor |
| `bdo_customer_snapshot` | JSON | Copia de lo que imprime: documento con DV, razón social, dirección, teléfono, solicitante. **Lo emitido no cambia** si cambia el cliente |
| `bdo_issuer_snapshot` | JSON | Copia de los parámetros de la empresa al emitir (nombre, NIT, régimen, formato, texto legal, cuenta bancaria) |
| `bdo_issued_at` | datetime, nulo | CHECK: no nulo ⇔ `ISSUED` o `CANCELLED` |
| autoría, idempotencia, `sta_id` | estándar | |

### Líneas (`tbl_billing_document_lines`, prefijo `bdl`)

| Columna | Regla |
| --- | --- |
| `bdl_id`, `bdo_id`, `bdl_order` | |
| `sll_id` | Línea de venta de la que sale (cuenta de cobro: todas; nota crédito con devolución: obligatoria). Nulo en notas de solo valor y débito |
| `prd_id`, `lot_id` | De la línea de venta |
| **Copia para imprimir** | `bdl_item_code`, `bdl_name` (en negrilla) y `bdl_description`: vencimiento (30.OCT.2028) + lote + marca + laboratorio + un solo registro sanitario (INVIMA o ICA). La descripción libre del producto no se imprime (decisión del usuario, 2026-12-02: repetía lote, vencimiento y registro), `bdl_quantity`, `bdl_unit_price`, `bdl_vat_rate`, `bdl_subtotal`, `bdl_vat`, `bdl_total` |
| `bdl_concept` | Notas de solo valor y débito: texto libre del concepto ("Descuento por pronto pago", "Domicilio no cobrado"), con su valor |

**La cuenta de cobro copia la venta tal cual**: sus líneas no se editan (para cambiar valores, nota crédito o débito; para cambiar productos, se anula y se rehace la venta). Una línea de venta con dos lotes ya viene partida (SPEC_VENTAS).

### Consecutivos (`tbl_document_sequences`, prefijo `dsq`)

> **Etapa 1 (2026-12-02, decisión P1 del [desglose](DESGLOSE_COBRO_ETAPA1.md)):** no se creó la tabla. El siguiente número es el mayor entre el parámetro `CHARGE_ACCOUNT_FIRST_NUMBER` (6325 por ahora) y el último emitido + 1, calculado bajo el bloqueo de esa fila de parámetros. Subir el parámetro salta números; bajarlo no reutiliza ninguno. **Decisión P2:** la cuenta imprime la dirección de entrega de la venta (`cad_id`), no la principal del cliente.

`dsq_type` (PK), `dsq_last_number`. Semilla: `CHARGE_ACCOUNT` = el último número que indique el usuario al arrancar (6324 conocido), `CREDIT_NOTE` = 0, `DEBIT_NOTE` = 0. Se incrementa **bajo bloqueo de la fila** en la misma transacción que emite: no hay huecos por concurrencia. Un documento anulado conserva su número (no se reutiliza).

### Pagos (`tbl_customer_payments`, prefijo `cpa`)

`cus_id`, `cpa_date`, `cpa_amount` (> 0), `cpa_method` (`TRANSFER`, `CASH`, `OTHER`), `cpa_reference` (número de la transferencia), `cpa_notes`, `cpa_state` (`REGISTERED`, `CANCELLED`), motivo de anulación, autoría, idempotencia.

### Aplicaciones (`tbl_receivable_applications`, prefijo `rap`)

Une lo que **resta** saldo (un pago o una nota crédito) con lo que **suma** (una cuenta de cobro o una nota débito), por un valor:

| Columna | Regla |
| --- | --- |
| `rap_id` | |
| origen | `cpa_id` **o** `bdo_id` de una nota crédito (CHECK: exactamente uno) |
| destino | `bdo_id` de una cuenta de cobro o nota débito |
| `rap_amount` | > 0 |
| `rap_state` | `ACTIVE` · `CANCELLED` (al anular el origen o el destino) |
| autoría | |

**Los saldos no se guardan: se calculan** (como la existencia):

- **Saldo de un documento que suma** = total − aplicaciones activas que recibe. Estado de pago derivado: `PENDING` (sin aplicaciones), `PARTIAL`, `PAID` (saldo 0); vencido si tiene saldo y pasó `bdo_due_date`.
- **Disponible de un pago o una nota crédito** = valor − aplicaciones activas que hace. Lo disponible es **saldo a favor** del cliente.
- **Saldo del cliente** = Σ saldos de documentos que suman − Σ disponibles. Positivo: debe; negativo: saldo a favor.

### Devolución del saldo a favor (`tbl_customer_refunds`, prefijo `crf`)

Cuando el saldo a favor se le devuelve en dinero al cliente: `cus_id`, fecha, valor, medio, referencia, y la aplicación desde el pago o la nota crédito que se devuelve (aplicación con destino "reembolso" en vez de un documento: `rap.crf_id`, CHECK de destino exactamente uno).

### Inventario

`tbl_inventory_movements`: columnas `bdo_id`, `bdl_id` y tipos `RETURN` (+cantidad, nota crédito con devolución emitida) y `RETURN_CANCEL` (−cantidad, al anularla; verifica existencia, INV-I1). El costo es el de la salida original (`sll_unit_cost`).

## Estados

**Documentos:**

| Estado | Significado | Qué admite |
| --- | --- | --- |
| `DRAFT` | Nota en preparación (la cuenta de cobro se emite directamente desde la venta, sin borrador) | editar, eliminar, emitir |
| `ISSUED` | Emitido: tiene número, mueve cartera (y en la devolución, inventario) | anular, aplicar, PDF |
| `CANCELLED` | Anulado, conserva su número | — |

**Pagos:** `REGISTERED` → `CANCELLED` (con motivo).

## Transiciones

| Acción | Desde → hacia | Permiso | Guardas (bajo bloqueo) |
| --- | --- | --- | --- |
| `issue_charge_account` | (venta) → `ISSUED` | `billing.documents.issue` | Venta `DISPATCHED`; sin otra cuenta vigente para la venta; parámetros de la empresa completos. Toma el consecutivo. **Aplica automáticamente el saldo a favor** del cliente, si lo hay, del más antiguo al más nuevo |
| `issue_note` | `DRAFT` → `ISSUED` | `billing.documents.issue` | Cuenta padre `ISSUED`. Crédito: total ≤ lo facturado neto de la cuenta (cuenta + débitos − créditos emitidos); con devolución, cantidad devuelta por línea ≤ despachada − ya devuelta, al **mismo lote**. Toma el consecutivo. Una nota crédito se aplica sola a la cuenta padre hasta su saldo; el resto queda como saldo a favor. Una nota débito queda pendiente de pago (y toma saldo a favor disponible, como la cuenta) |
| `cancel_document` | `ISSUED` → `CANCELLED` | `billing.documents.cancel` | Cuenta: sin notas vigentes ni pagos aplicados (se anulan o desaplican antes). Nota crédito: lo que se volvió saldo a favor no se ha aplicado a otra cuenta ni devuelto; con devolución, la existencia alcanza para retirarla. Nota débito: sin pagos aplicados. Motivo |
| `register_payment` | → `REGISTERED` | `billing.payments.create` | Valor > 0. Se aplica a las cuentas y notas débito que elija el usuario (por defecto, la más antigua primero); lo que sobre queda como saldo a favor |
| `apply` / `unapply` | — | `billing.payments.create` | Mover saldo a favor (pago o nota crédito) a un documento con saldo del **mismo cliente**, sin pasarse de ninguno de los dos |
| `cancel_payment` | `REGISTERED` → `CANCELLED` | `billing.payments.cancel` | Sus aplicaciones se anulan con él. Motivo |
| `refund` | — | `billing.payments.refund` | Valor ≤ saldo a favor del cliente |

## Efectos de la venta (cambios a SPEC_VENTAS)

- **Anular una venta** exige que no tenga cuenta de cobro vigente (409 "Primero anula la cuenta de cobro CC-{n}."). Las notas cuelgan de la cuenta, así que también quedan cubiertas.
- Las devoluciones parciales se hacen con la nota crédito con devolución, no en la venta. La venta despachada no cambia: lo devuelto se ve en su detalle (despachado / devuelto por línea) y en el kardex del lote.

## Transacción y bloqueos

`LOCK_ORDER`: `COMPRA → VENTA → DOCUMENTO_COBRO → PAGO → PERFIL → USUARIO → CLIENTE → PROVEEDOR → PRODUCTO → LOTE → SECUENCIA → catálogos → PARAMETRO`.

- **Toda operación que mueve la cartera bloquea el `CLIENTE`**: serializa el saldo del cliente (dos pagos o una nota y un pago a la vez no aplican el mismo saldo dos veces).
- Emitir: `VENTA` (si es cuenta) o `DOCUMENTO_COBRO` (padre y nota) → `CLIENTE` → `PRODUCTO → LOTE` (si devuelve) → `SECUENCIA` del tipo.
- Pagos: `PAGO` (al anular) → `CLIENTE`.

## Idempotencia

Emitir, anular, registrar pago, aplicar y devolver: `Idempotency-Key`. Emitir dos veces la cuenta de la misma venta con otra clave: 409 por el `UNIQUE`.

## Invariantes nuevas

| ID | Invariante | Mecanismo |
| --- | --- | --- |
| INV-B1 | Una venta tiene a lo sumo una cuenta de cobro vigente | `UNIQUE` generada |
| INV-B2 | El consecutivo es único por tipo y sin huecos entre emitidos (los anulados conservan el suyo) | `UNIQUE` + secuencia bajo bloqueo |
| INV-B3 | Lo emitido no cambia: copias del cliente, la empresa y las líneas | No hay ruta de edición de un emitido; test |
| INV-B4 | Ninguna aplicación deja un documento con saldo negativo ni un pago o nota con disponible negativo | Verificación bajo bloqueo del `CLIENTE` + test |
| INV-B5 | El total de las notas crédito de una cuenta no supera lo facturado (cuenta + débitos) | Guarda bajo bloqueo + test |
| INV-B6 | Lo devuelto de una línea de venta no supera lo despachado | Guarda bajo bloqueo + test |
| INV-B7 | Una nota siempre corrige una cuenta de cobro del mismo cliente | CHECK de tipo + FK + service |
| INV-I1 | La existencia de un lote nunca es negativa | Anular una nota con devolución lo verifica |

## API

| Base | Rutas principales |
| --- | --- |
| `/api/billing/documents` | `pagination_documents` (pestañas por tipo y estado; filtros cliente, número, fechas, estado de pago, vencidas), `get_document`, `issue_charge_account` (`salId`), `save_note` (borrador), `delete_note`, `issue_note`, `cancel_document`, `export_documents`, `get_document_pdf` (PDF del documento, DEC-027), `get_returnable_lines?bdoId=` (líneas de la cuenta con lo despachado y lo ya devuelto) |
| `/api/billing/payments` | `pagination_payments`, `get_payment`, `register_payment`, `cancel_payment`, `apply_balance`, `unapply_balance`, `refund_balance`, `export_payments` |
| `/api/billing/receivables` | `pagination_receivables` (un renglón por cliente: saldo, vencido, saldo a favor), `get_customer_statement?cusId=` (estado de cuenta: documentos, pagos y aplicaciones en orden, con saldo corrido), `export_receivables`, PDF del estado de cuenta |

## Permisos y menú

Grupo nuevo **"Cobro"** (`pag_id` 600, orden 30): **Documentos de cobro** (601), **Pagos** (602), **Cartera** (603).

| `per_id` | `per_key` |
| --- | --- |
| 600–604 | `billing.documents.view` · `issue` · `cancel` · `export` · `deleteDraft` |
| 610–614 | `billing.payments.view` · `create` · `cancel` · `refund` · `export` |
| 620–621 | `billing.receivables.view` · `export` |

## Pantallas (móvil primero)

- **Venta despachada:** botón "Emitir cuenta de cobro" (con `billing.documents.issue`); si ya tiene, su número y estado de pago.
- **Documentos:** tarjetas con número, cliente, total, saldo y estado de pago (pendiente, abonada, pagada, vencida). Detalle con líneas, notas que la corrigen, pagos aplicados y "Descargar PDF".
- **Nota crédito / débito:** desde una cuenta emitida. Crédito: elegir "Solo valor" (conceptos con valor) o "Devolución" (líneas de la cuenta con lo despachado y lo ya devuelto; cantidad a devolver). Motivo obligatorio.
- **Registrar pago:** cliente, fecha, valor, medio, referencia; lista de documentos con saldo para repartir (propuesta: el más antiguo primero); muestra lo que queda como saldo a favor.
- **Cartera:** por cliente, saldo, vencido y saldo a favor; al tocarlo, el estado de cuenta con "Aplicar saldo a favor" y "Devolver".
- **Parámetros de la empresa** en `app/settings`: los de ANALISIS_CUENTA_COBRO (logo, firma y QR como imagen) y el último consecutivo inicial.

## Etapas

Cada una es usable sola y se aprueba con su desglose:

1. **Cuenta de cobro:** parámetros de la empresa, consecutivo, emitir desde la venta, PDF, anular. Bloqueo de anular venta con cuenta vigente.
2. **Notas crédito y débito:** solo valor y con devolución al inventario.
3. **Pagos y cartera:** pagos, aplicaciones, saldo a favor, devolución, estado de cuenta, vencidos.

## Escenarios de fallo

| Escenario | Resultado |
| --- | --- |
| Emitir cuenta de una venta en borrador o anulada | 409 |
| Segunda cuenta para la misma venta | 409 "La venta V-{n} ya tiene la cuenta de cobro CC-{m}." |
| Nota crédito mayor a lo facturado | 400 "La nota supera lo facturado en la cuenta CC-{n} ({valor})." |
| Devolver más de lo despachado | 400 "De {producto}, lote {l}, se despacharon {x} y ya se devolvieron {y}." |
| Anular cuenta con notas o pagos | 409 que nombra los documentos |
| Anular nota crédito cuyo saldo a favor ya se usó | 409 "El saldo a favor de NC-{n} ya se aplicó a CC-{m}: desaplícalo primero." |
| Anular nota con devolución cuando la mercancía ya salió de nuevo | 409 por existencia (INV-I1) |
| Aplicar más que el saldo del documento o el disponible | 400 |
| Dos pagos a la vez sobre la misma cuenta | Se serializan por el bloqueo del cliente; el segundo aplica sobre el saldo actualizado |
| Falta un parámetro de la empresa al emitir | 400 que dice cuál |
| Falla a mitad de emitir | Rollback completo; el consecutivo no avanza |

## Riesgos

- **El consecutivo inicial** debe ser el real al arrancar: si se emiten cuentas a mano mientras tanto, se descuadra. Se fija en Parámetros justo antes de usar el sistema.
- **Nota crédito sobre cuenta de cobro:** en Colombia la nota crédito formal es de la factura electrónica. Sobre una cuenta de cobro es un documento interno de ajuste, válido entre las partes. Con la factura electrónica, las notas de facturas irán a la DIAN (otra integración).
- **Cartera calculada** a partir de las aplicaciones: con muchos documentos, pasar a una vista SQL (como la existencia).

## Fuera de alcance

- Factura electrónica y notas ante la DIAN.
- Envío por correo (deuda técnica: `nodemailer`).
- Intereses de mora.
- Conciliación bancaria y cuentas por pagar a proveedores.

## Documentación a actualizar

`PROJECT_STATE`, ADR-0004 (`LOCK_ORDER`), `DOMAIN_INVARIANTS` (INV-B1…B7), `migrations/README`, `SPEC_VENTAS` (anulación y devoluciones), `ANALISIS_CUENTA_COBRO` (decisiones cerradas), `TECHNICAL_DEBT`.
