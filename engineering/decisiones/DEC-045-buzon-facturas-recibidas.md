# DEC-045 — Las facturas que llegan por correo se leen de un buzón exclusivo y quedan por verificar

**Fecha:** 2026-12-15 · **Tipo:** Obligatoria · **ADR:** [0004](../adr/0004-integridad-transaccional.md)

## Contexto

Los proveedores mandan la factura electrónica por correo. La app las lee sola y las deja en Compras para que una persona las revise ([SPEC_FACTURAS_CORREO](../../docs/specs/SPEC_FACTURAS_CORREO.md)).

## Decisión

- **Buzón exclusivo de facturas**, por IMAP con TLS (`imapflow`, solo en `invoiceMailbox.js`). El correo personal o comercial reenvía; la app nunca entra en él.
- **La credencial vive solo en las variables de entorno** (`INVOICE_MAIL_USER`, `INVOICE_MAIL_PASSWORD`, una contraseña de aplicación). Nunca en la BD, la bitácora, los registros ni una respuesta. Sin ellas la función queda apagada.
- **El buzón se abre en solo lectura:** la app no borra, mueve ni marca correos. Lo leído se anota en `tbl_invoice_mails`.
- **Manda el contenido, no el remitente ni el asunto:** entra un `Invoice` UBL a nombre del NIT de la empresa, emitido desde la fecha de corte (`INVOICE_MAIL_CUTOFF_DATE`) y con un CUFE que no se haya recibido.
- **Recibir no compra.** La factura queda `PENDING` y no toca el inventario. Solo una persona la registra, con `save_purchase` y `rinId`, y solo `confirm_purchase` hace entrar la mercancía.
- **La red va fuera de la transacción**; cada correo se guarda en la suya. Un correo que falla queda sin anotar y se intenta en la corrida siguiente.

## Descartado

- **Entrar al correo personal:** la credencial daría acceso a todo.
- **API de Gmail con OAuth:** exige registrar y verificar una aplicación en Google para un solo buzón.
- **Crear el borrador de compra al recibir:** exige proveedor, productos y fecha de pago que todavía no se conocen.

## Qué implica

- La app no valida la firma digital ni consulta a la DIAN: cualquiera puede mandar un XML al buzón. Por eso ninguna factura se confirma sola.
- Cambiar la contraseña de la cuenta de Google revoca la de aplicación. Tras 3 fallos seguidos se avisa con `INVOICE_MAIL_FAILED`, como máximo una vez al día.
- El estado de la última revisión vive en la memoria del proceso: al reiniciar empieza de cero.

## Dónde

`server/src/modules/purchasing/receivedInvoices/`, job `invoiceMail` en `server/src/cron/index.js`, `ENV.invoiceMail` en `env.config.js`, migración `0045`.
