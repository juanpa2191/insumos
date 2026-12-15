# DEC-046: Los soportes de pago se guardan en la base de datos

**Fecha:** 2026-12-15 · **Tipo:** Obligatoria · **ADR:** — · **Sale de:** [SPEC_PAGOS_PROVEEDORES](../../docs/specs/SPEC_PAGOS_PROVEEDORES.md)

## Regla

- Los bytes de un soporte (foto o PDF) viven en `tbl_supplier_payment_attachments`, junto a su autor y su pago. Hasta 5 MB por archivo y 10 por pago.
- El tipo se reconoce por la firma del archivo, nunca por la extensión ni por el encabezado.
- Una imagen se reescribe siempre en JPEG de hasta 2.000 px: pesa menos y pierde los metadatos (ubicación del teléfono). Un PDF se guarda como llegó y se entrega como descarga.
- Ningún listado selecciona la columna de los bytes.

## Por qué

El disco de Railway no persiste entre despliegues (DEC-043) y no hay almacenamiento externo contratado. En la base entran en la misma copia de seguridad y en la misma transacción que la bitácora, como el logo y la firma.

## Descartado

- **Almacenamiento externo (S3 o similar):** otra cuenta, otro costo y otro permiso que cuidar. Conviene cuando el tamaño de la base sea un problema: está anotado en la deuda.
- **Disco del servidor:** se pierde en cada despliegue.
