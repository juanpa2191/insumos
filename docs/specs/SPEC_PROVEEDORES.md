# Spec: proveedores

> **Aprobada** (2026-12-01). Desglose: [`DESGLOSE_PROVEEDORES.md`](DESGLOSE_PROVEEDORES.md). Fuente: decisiones del usuario de esta fecha y el módulo de clientes ([`SPEC_CLIENTES.md`](SPEC_CLIENTES.md)), del que copia la forma.

## Propósito

Registrar las empresas y personas a las que se les compra, con sus datos de identificación y de contacto, para que compras los use después.

## Clasificación

CRUD complejo (nivel 2, [`MODULE_STANDARD`](../../engineering/standards/MODULE_STANDARD.md)) del área `partners/` ([DEC-039](../../engineering/decisiones/DEC-039-areas-dominio-insumos.md)). No tiene tablas hijas, pero sí reglas propias: el dígito de verificación y el tipo de persona. Sigue la forma de `partners/customers`.

## Decisiones que definen el modelo

| # | Decisión | Efecto |
| --- | --- | --- |
| 1 | **Mismos datos base que el cliente, ninguno más** | Tipo de documento, número, dígito de verificación calculado por el servidor, tipo de persona, razón social, nombre comercial, teléfono y correo. Sin plazo de pago, cuenta bancaria, asesor comercial ni observaciones |
| 2 | **Una sola dirección** | Dirección y municipio (DIVIPOLA) en la misma tabla del proveedor, sin tabla de direcciones |
| 3 | **Producto ↔ proveedor ↔ precio de compra, con compras** | Este módulo no relaciona productos. El análisis del portafolio ya lo registra: un producto puede tener varios proveedores, cada uno con su precio |
| 4 | **Se crean a mano por ahora** | La carga masiva llega después, desde varios documentos del usuario, con un script como `importPortfolio.js` |
| 5 | **Proveedor y laboratorio son cosas distintas** | El laboratorio (o fabricante) es un dato del producto; el proveedor es a quien se le compra. No se relacionan |

## Proveedores (`tbl_suppliers`, prefijo `sup`)

| Columna | Tipo | Nulo | Regla |
| --- | --- | --- | --- |
| `sup_id` | int AI | No | |
| `idt_id` | int FK → `tbl_identity_document_types` | No | Mismos tipos que clientes |
| `sup_document_number` | varchar(20) | No | Limpio, con las mismas reglas que el cliente |
| `sup_check_digit` | char(1) | Sí | Lo calcula el servidor cuando el tipo usa dígito |
| `sup_person_type` | varchar(10), CHECK `NATURAL`/`LEGAL` | No | `NATURAL` forzado si el tipo no admite persona jurídica |
| `sup_business_name` | varchar(150) | No | En mayúsculas |
| `sup_trade_name` | varchar(150) | Sí | |
| `sup_phone` | varchar(30) | Sí | |
| `sup_email` | varchar(120) | Sí | |
| `sup_address` | varchar(200) | No | En mayúsculas |
| `mun_id` | int FK → `tbl_municipalities` | No | |
| autoría, idempotencia y `sta_id` | estándar | | Como `tbl_customers` |
| `sup_document_active` | generada | | `IF(sta_id <> 3, CONCAT(idt_id, '-', sup_document_number), NULL)` con `UNIQUE` |

Mensaje de `uq_suppliers_document_active` ([DEC-036](../../engineering/decisiones/DEC-036-mensajes-duplicado-unique.md)): "Ya existe un proveedor con ese tipo y número de documento."

Un mismo documento puede existir como cliente y como proveedor: son tablas separadas (SPEC_CLIENTES, decisión 1).

## Piezas compartidas con clientes (se mueven, no se duplican)

Lo anota la deuda técnica desde clientes: "con proveedores pasan a un lugar compartido".

| Pieza | Hoy | Pasa a |
| --- | --- | --- |
| `checkDigit`, `cleanDocument`, `formatDocument` y sus mensajes | `partners/customers/customersTerms.js` | `server/src/common/utils/identityDocument.utils.js`, con su test. `customersTerms.js` los importa |
| Tipos de documento, departamentos y municipios | `GET /api/partners/customers/get_document_types`, `get_departments`, `get_municipalities` | Módulo nuevo `partners/references`: `GET /api/partners/references/get_document_types`, `/get_departments`, `/get_municipalities?depId=`. Solo sesión (DEC-018). Se quitan de clientes y el cliente web cambia sus llamadas |
| Vista previa del dígito y opciones de tipo de persona | `client/src/views/partners/customers/customerOptions.js` | `client/src/views/partners/partnerOptions.js`, para las dos pantallas |
| Selector de departamento y municipio | Dentro de `CustomerDialog.jsx` | `client/src/views/partners/components/MunicipalityFields.jsx`, que usan los dos diálogos |

## API (`/api/partners/suppliers`)

Misma convención y forma que clientes ([`ENDPOINT_STANDARD`](../../engineering/standards/ENDPOINT_STANDARD.md)).

| Ruta | Permiso | Qué hace |
| --- | --- | --- |
| `POST /pagination_suppliers` | `partners.suppliers.view` | Filtros: `document`, `name` (razón social o comercial), `depId`, `munId`, `personType`; pestañas por estado |
| `POST /export_suppliers` | `partners.suppliers.export` | Excel o PDF. Columnas: tipo, documento con DV, razón social, nombre comercial, persona, teléfono, correo, dirección, municipio, departamento, estado |
| `GET /get_supplier?supId=` | `partners.suppliers.view` | Detalle con municipio y departamento |
| `GET /get_suppliers_select?includeId=` | solo sesión | "documento · razón social", para compras |
| `POST /save_supplier` | `create` si `supId` es 0, si no `edit` | Crear (idempotente) o editar. Bloqueo `PROVEEDOR` al editar |
| `PUT /change_status_supplier` | `partners.suppliers.changeStatus` | Activar o desactivar |
| `PUT /delete_supplier` | `partners.suppliers.delete` | Eliminación lógica. Cuando exista `purchases/`, se rechazará el proveedor con compras |

`LOCK_ORDER`: `PROVEEDOR` después de `CLIENTE` y antes de `PRODUCTO` (una compra bloqueará el proveedor y después los productos). Bitácora: `AUDIT_ENTITIES.SUPPLIER = "PROVEEDOR"`.

Mensajes: "No se encontró el proveedor.", "Proveedor creado.", "Proveedor actualizado.", "Proveedor eliminado.", "Proveedor activado." / "Proveedor desactivado." / "El proveedor ya tenía ese estado.", "El municipio no existe.".

## Menú y permisos

Página `(201, 100, 'Proveedores', '/partners/suppliers', 'LocalShipping', 9, 'item')`, dentro de "Maestros", visible con el permiso 210.

| `per_id` | `per_key` | Nombre |
| --- | --- | --- |
| 210 | `partners.suppliers.view` | Ver proveedores |
| 211 | `partners.suppliers.create` | Crear proveedores |
| 212 | `partners.suppliers.edit` | Editar proveedores |
| 213 | `partners.suppliers.delete` | Eliminar proveedores |
| 214 | `partners.suppliers.changeStatus` | Activar o desactivar proveedores |
| 215 | `partners.suppliers.export` | Exportar proveedores |

Todos al Administrador; `view` a los demás perfiles no eliminados.

## Pantalla (`client/src/views/partners/suppliers/`)

- `SupplierPage.jsx`: `MasterPage` con columnas documento (con tipo y persona debajo), razón social (con el nombre comercial debajo), municipio, teléfono y correo. Filtros como clientes. Exportar.
- `components/SupplierDialog.jsx`, en dos secciones:
  1. **Identificación**: igual que clientes.
  2. **Contacto y ubicación**: teléfono, correo, dirección, departamento → municipio.

## Casos de prueba (servidor)

- Crear un NIT guarda el DV; una cédula con persona jurídica queda natural.
- Documento repetido entre activos → 409; repetido contra uno eliminado → se permite.
- Municipio inexistente → 400.
- Editar bloquea el proveedor; guardar sin cambios no escribe la bitácora.
- Reintento con la misma `Idempotency-Key` → un solo proveedor.
- Los tests de clientes siguen en verde después de mover las piezas compartidas.

## Migraciones

`0021_create_suppliers.sql` y `0022_seed_supplier_pages_permissions.sql`.

## Fuera de alcance

- Productos que vende cada proveedor y su precio de compra: con compras.
- Plazo de pago, cuenta bancaria y asesor comercial: no se piden.
- Carga masiva desde los documentos del usuario: cuando los entregue.

## Documentación a actualizar

`PROJECT_STATE.md`, `migrations/README.md` (INV-D17, el documento único del proveedor), `debt/TECHNICAL_DEBT.md` (se cierra la entrada de los municipios dentro de clientes) y `SPEC_CLIENTES.md` (las rutas de tipos, departamentos y municipios cambian de lugar).
