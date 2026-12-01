# Spec: clientes

> **Aprobada** (2026-12-01). Desglose: [`DESGLOSE_CLIENTES.md`](DESGLOSE_CLIENTES.md). Fuente: encabezado de la cuenta de cobro ([`CUENTA DE COBRO N.6324- xxxx.pdf`](../info/CUENTA%20DE%20COBRO%20N.6324-%20xxxx.pdf), sección "2. Empresa y/o persona solicitante"), [`ANALISIS_CUENTA_COBRO.md`](../info/ANALISIS_CUENTA_COBRO.md) y las decisiones del usuario de esta fecha. 

## Propósito

Registrar las empresas (y personas) a las que se les vende, con los datos que imprime la cuenta de cobro hoy y los que pedirá la factura electrónica mañana, y las direcciones a las que se les entrega.

## Clasificación

| Pieza | Nivel ([`MODULE_STANDARD`](../../engineering/standards/MODULE_STANDARD.md)) | Área |
| --- | --- | --- |
| Tipos de documento de identidad | Catálogo de semilla, versionado con el código (como `tbl_product_types`) | `partners/` (solo lectura) |
| Departamentos y municipios (DIVIPOLA) | Catálogo de semilla, datos oficiales del DANE | `partners/` (solo lectura) |
| Clientes | CRUD complejo: tiene hijos (direcciones de entrega) y reglas propias (dígito de verificación, tipo de persona) | `partners/` ([DEC-039](../../engineering/decisiones/DEC-039-areas-dominio-insumos.md)) |

Es el **primer módulo del área `partners/`**: crea la carpeta `server/src/modules/partners/` y `client/src/views/partners/`. El área ya está registrada en DEC-039, así que no es un área nueva.

## Decisiones que definen el modelo

| # | Decisión | Efecto |
| --- | --- | --- |
| 1 | **Clientes y proveedores en tablas separadas** | `tbl_customers` ahora; `tbl_suppliers` con su propio módulo después. Si una empresa es las dos cosas, se registra en las dos |
| 2 | **Datos base + listos para la factura electrónica** | Tipo de documento con su código DIAN, número, dígito de verificación, tipo de persona, razón social, nombre comercial, teléfono, correo. La responsabilidad fiscal y el régimen se agregan cuando llegue la factura electrónica |
| 3 | **El solicitante es siempre la misma persona** | Un campo "Solicitante" en el cliente (nombre y celular), sin tabla de contactos. La cuenta de cobro lo imprime tal cual |
| 4 | **Varias direcciones de entrega** | Tabla hija de direcciones. Una es la **principal**: es la que imprime la cuenta de cobro y la que se propone al vender |
| 5 | **Ciudad por departamento y municipio** | Cada dirección apunta a un municipio de la DIVIPOLA (código DANE de 5 dígitos, el que pide la factura electrónica). En el formulario se elige el departamento y luego el municipio |
| 6 | **Correo opcional** | Se usará para enviar la cuenta de cobro con una plantilla de correo. La plantilla y el envío pertenecen al módulo de cuentas de cobro (ver "Fuera de alcance") |
| 7 | **Menú dentro de "Maestros"** | Clientes cuelga del grupo existente de administración (`pag_id` 100), junto a Productos. El usuario reorganiza el menú si lo necesita |

## Tipos de documento (`tbl_identity_document_types`, prefijo `idt`)

Catálogo de semilla: el indicador de dígito de verificación cambia el comportamiento del código, así que un tipo nuevo exige una migración, no una pantalla. Sin columnas de autoría (tabla exenta, [`DATABASE_STANDARD`](../../engineering/standards/DATABASE_STANDARD.md), "Tablas exentas").

| `idt_id` | `idt_key` | Nombre | Código DIAN | Dígito de verificación | Tipo de persona |
| --- | --- | --- | --- | --- | --- |
| 1 | `NIT` | NIT | `31` | **Sí** | Natural o jurídica (se elige) |
| 2 | `CC` | Cédula de ciudadanía | `13` | No | Natural (forzado) |
| 3 | `CE` | Cédula de extranjería | `22` | No | Natural (forzado) |
| 4 | `PA` | Pasaporte | `41` | No | Natural (forzado) |

Columnas: `idt_id` (int, sin autoincremento), `idt_key` varchar(10) `UNIQUE`, `idt_name` varchar(60), `idt_dian_code` char(2), `idt_uses_check_digit` tinyint(1), `idt_allows_legal_person` tinyint(1).

Constantes en `server/src/common/constants/identityDocumentTypes.constants.js` (`IDENTITY_DOCUMENT_TYPES`, `identityDocumentTypeById`), con test guardián contra la migración, como `productTypes.constants.js`.

## Departamentos y municipios (`tbl_departments` prefijo `dep`, `tbl_municipalities` prefijo `mun`)

Fuente: DIVIPOLA del DANE publicada en datos.gov.co (conjunto `gdxc-w37w`), descargada el 2026-12-01 a [`docs/info/carga/divipola.csv`](../info/carga/divipola.csv): **33 departamentos** (incluye Bogotá D.C.) y **1.122 municipios** (1.101 municipios, Bogotá D.C., San Andrés, Providencia y 18 áreas no municipalizadas). Se siembran en una migración generada desde ese archivo; un cambio de la DIVIPOLA es una migración nueva. Tablas exentas de autoría, solo lectura.

| Tabla | Columnas |
| --- | --- |
| `tbl_departments` | `dep_id` int (el código DANE como número: 5, 11, 76; sin autoincremento), `dep_code` char(2) `UNIQUE` (`05`), `dep_name` varchar(60) |
| `tbl_municipalities` | `mun_id` int (código DANE como número: 5001; sin autoincremento), `dep_id` int FK → `tbl_departments`, `mun_code` char(5) `UNIQUE` (`05001`), `mun_name` varchar(80) |

Los nombres se guardan como los publica el DANE (mayúsculas con tildes). El listado y el PDF muestran "MEDELLÍN (ANTIOQUIA)".

## Clientes (`tbl_customers`, prefijo `cus`)

| Columna | Tipo | Nulo | Regla |
| --- | --- | --- | --- |
| `cus_id` | int AI | No | |
| `idt_id` | int FK → `tbl_identity_document_types` | No | |
| `cus_document_number` | varchar(20) | No | Solo dígitos para NIT y CC; dígitos y letras para CE y PA. Se guarda sin puntos, guiones ni espacios |
| `cus_check_digit` | char(1) | Sí | **Lo calcula el servidor** (módulo 11 de la DIAN) cuando el tipo usa dígito; `NULL` en los demás. No se escribe en el formulario |
| `cus_person_type` | enum(`NATURAL`, `LEGAL`) | No | `NATURAL` forzado si el tipo no admite persona jurídica |
| `cus_business_name` | varchar(150) | No | Razón social o nombre completo. Es lo que imprime "Empresa" en la cuenta de cobro. Se guarda en mayúsculas |
| `cus_trade_name` | varchar(150) | Sí | Nombre comercial (la clínica o el almacén) |
| `cus_phone` | varchar(30) | Sí | Teléfono de la empresa. Imprime "Teléfono" |
| `cus_email` | varchar(120) | Sí | Correo. Será obligatorio para la factura electrónica |
| `cus_contact_name` | varchar(120) | Sí | **Solicitante del servicio**. Imprime "Solicitante del servicio y/o equipo" |
| `cus_contact_phone` | varchar(30) | Sí | Celular del solicitante |
| `cus_notes` | varchar(500) | Sí | Observaciones internas |
| autoría + `sta_id` | estándar | | Seis columnas de autoría con FK ([ADR-0002](../../engineering/adr/0002-auditoria-trazabilidad.md)); eliminación lógica `sta_id = 3` |
| `cus_document_active` | generada | | `IF(sta_id <> 3, CONCAT(idt_id, '-', cus_document_number), NULL)` con `UNIQUE`: un documento existe una vez entre no eliminados |

`CHECK`: `(idt_id = 1) = (cus_check_digit IS NOT NULL)` no se pone en BD porque ata el id de la semilla; lo garantiza el service y el test.

Mensaje del `UNIQUE` (`customers.uniques.js`, [DEC-036](../../engineering/decisiones/DEC-036-mensajes-duplicado-unique.md)): "Ya existe un cliente con ese tipo y número de documento."

## Direcciones de entrega (`tbl_customer_addresses`, prefijo `cad`)

| Columna | Tipo | Nulo | Regla |
| --- | --- | --- | --- |
| `cad_id` | int AI | No | |
| `cus_id` | int FK → `tbl_customers` | No | `ON DELETE RESTRICT` |
| `cad_name` | varchar(80) | No | Nombre de la sede: "Principal", "Sede Envigado" |
| `cad_address` | varchar(200) | No | Imprime "Dirección" |
| `mun_id` | int FK → `tbl_municipalities` | No | Municipio. El departamento sale del municipio; no se guarda aparte |
| `cad_phone` | varchar(30) | Sí | Teléfono de la sede |
| `cad_delivery_notes` | varchar(300) | Sí | Indicaciones de entrega (horario, a quién preguntar) |
| `cad_is_main` | tinyint(1) | No | Exactamente una por cliente |
| `cad_order` | int | No | Orden en pantalla |

Sin columnas de autoría propias: las cambia siempre el guardado del cliente, que deja la autoría y la bitácora en el padre (mismo criterio que `tbl_product_ingredients`).

Reglas, en el service:

- Al menos **una** dirección por cliente y **exactamente una** principal. Si el formulario manda una sola, queda principal.
- El guardado **sincroniza por `cad_id`**: actualiza las que vienen con id, crea las nuevas y borra las que ya no vienen. Hoy nada las referencia; cuando `sales/` guarde la dirección de un despacho, la FK con `RESTRICT` impedirá borrar una usada y el service pasará a desactivarla (anotado en la deuda).
- La bitácora del cliente registra las direcciones antes y después en un solo evento.

## Dígito de verificación

Algoritmo de la DIAN, en `server/src/modules/partners/customers/customersTerms.js` (función pura, con tests):

```text
pesos (de derecha a izquierda): 3, 7, 13, 17, 19, 23, 29, 37, 41, 43, 47, 53, 59, 67, 71
r = suma(dígito × peso) mod 11
DV = r si r ∈ {0, 1}; si no, 11 − r
```

Se muestra como `900.123.456-7`. Casos de prueba: `800197268` → `4` (DIAN), `890900608` → `9`, `85469217` → `4` (el NIT del emisor en la cuenta de cobro).

## API (`/api/partners/customers`)

Sigue [`ENDPOINT_STANDARD`](../../engineering/standards/ENDPOINT_STANDARD.md) y la convención de rutas de `admin/products` (verbo en el nombre, ids en el body o la query). El cliente usa `createMasterApi('partners/customers', { entity: 'customer', plural: 'customers', idField: 'cusId' })`.

| Método y ruta | Permiso | Qué hace |
| --- | --- | --- |
| `POST /pagination_customers` | `partners.customers.view` | Lista paginada. Filtros: `document`, `name` (razón social o comercial), `depId` y `munId` (de cualquier dirección), `personType`; pestañas por estado |
| `POST /export_customers` | `partners.customers.export` | Mismo cuerpo que el listado más `format` (`xlsx`/`pdf`), con `export.service.js` ([DEC-027](../../engineering/decisiones/DEC-027-reportes-listados.md)). Columnas: tipo, documento con DV, razón social, nombre comercial, persona, teléfono, correo, solicitante, dirección, municipio y departamento principales, estado |
| `GET /get_customer?cusId=` | `partners.customers.view` | Cliente con sus direcciones (cada una con municipio y departamento) |
| `GET /get_customers_select?includeId=` | solo sesión (DEC-018) | Activos para selectores: `value`, `label` = "documento · razón social", `staId` |
| `GET /get_document_types` | solo sesión | Los cuatro tipos de documento con sus indicadores |
| `GET /get_departments` | solo sesión | Los 33 departamentos por nombre: `{ value, label }` |
| `GET /get_municipalities?depId=` | solo sesión | Municipios del departamento por nombre: `{ value, label }`. `depId` obligatorio |
| `POST /save_customer` | `create` si `cusId` es 0, `edit` si no | Crea (idempotente, `Idempotency-Key`) o edita y sincroniza direcciones. Bloqueo `CLIENTE` |
| `PUT /change_status_customer` | `partners.customers.changeStatus` | Activar o desactivar |
| `PUT /delete_customer` | `partners.customers.delete` | Eliminación lógica. Cuando exista `sales/` o `billing/`, se bloqueará si tiene documentos |

`LOCK_ORDER`: se agrega `CLIENTE` justo antes de `PRODUCTO` (una venta bloqueará el cliente y después los productos; [ADR-0004](../../engineering/adr/0004-integridad-transaccional.md)). Bitácora: entidad `AUDIT_ENTITIES.CUSTOMER = "CLIENTE"`.

## Menú y permisos

| `pag_id` | Padre | Nombre | URL | Ícono | Orden | Tipo |
| --- | --- | --- | --- | --- | --- | --- |
| 200 | 100 (Maestros) | Clientes | `/partners/customers` | `Storefront` | 8 | `item` |

La URL sigue el área del módulo (`partners/`); el grupo del menú es independiente de ella.

| `per_id` | `per_key` | Nombre |
| --- | --- | --- |
| 200 | `partners.customers.view` | Ver clientes |
| 201 | `partners.customers.create` | Crear clientes |
| 202 | `partners.customers.edit` | Editar clientes |
| 203 | `partners.customers.delete` | Eliminar clientes |
| 204 | `partners.customers.changeStatus` | Activar o desactivar clientes |
| 205 | `partners.customers.export` | Exportar clientes |

Rango del área `partners`: 200-299 (proveedores tomará 210-215). Todos al Administrador; `view` a los demás perfiles, como en 0015.

## Pantalla (`client/src/views/partners/customers/`)

- `CustomerPage.jsx`: `MasterPage` con diálogo propio, como `ProductPage`. Columnas: documento con DV, razón social (y nombre comercial debajo), municipio principal con su departamento, teléfono, solicitante, última modificación. Botón de exportar.
- `components/CustomerDialog.jsx`, en tres secciones:
  1. **Identificación**: tipo de documento, número (el DV se muestra en vivo al lado, calculado en el cliente solo para mostrar; el que se guarda es el del servidor), tipo de persona (bloqueado en "Natural" si el tipo no admite jurídica), razón social, nombre comercial.
  2. **Contacto**: teléfono, correo, solicitante, celular del solicitante, observaciones.
  3. **Direcciones de entrega**: lista editable (agregar, quitar, marcar principal con un radio). Arranca con una fila "Principal". Cada fila: nombre de la sede, dirección, departamento → municipio (el municipio se carga al elegir el departamento, con búsqueda por texto), teléfono, indicaciones.

## Casos de prueba (servidor)

- DV: los tres casos de arriba; número con puntos o guiones se limpia antes de calcular.
- CC con tipo de persona jurídica → se guarda `NATURAL`.
- Documento repetido entre activos → 409 con el mensaje declarado; repetido contra uno eliminado → se permite.
- Sin direcciones → 400 "El cliente necesita al menos una dirección de entrega."; dos principales → 400 "Solo una dirección puede ser la principal."
- Editar: dirección que no es del cliente (`cad_id` ajeno) → 400; las omitidas se borran.
- Correo con formato inválido → 400.
- Dirección con `mun_id` inexistente → 400 "El municipio no existe."
- Guardián: las constantes de departamentos y municipios no hacen falta; un test verifica que la migración tenga 33 departamentos y 1.122 municipios y que todo `mun_code` empiece por el `dep_code` de su departamento.
- Reintento con la misma `Idempotency-Key` → un solo cliente.

## Fuera de alcance

- Proveedores (módulo propio, mismo patrón).
- Responsabilidades fiscales y régimen: con la factura electrónica.
- **Plantilla de correo de la cuenta de cobro y su envío**: van en el módulo de cuentas de cobro (`billing/`), porque el correo lleva el PDF de una cuenta de cobro que todavía no existe en el sistema. Necesita además un servicio de envío (`nodemailer` y una cuenta SMTP), que es una dependencia nueva con su propia aprobación. Queda anotado como deuda técnica en [`TECHNICAL_DEBT.md`](../../engineering/debt/TECHNICAL_DEBT.md): el correo del cliente es el destinatario.
- Departamentos y municipios para proveedores: cuando llegue proveedores, los dos endpoints pasan a un lugar compartido.
- Lista de precios por cliente y cupo de crédito: el plazo es siempre 7 días y hay un solo precio por producto.
- Carga masiva de clientes: si hay una lista en Excel, se hace con un script como `importPortfolio.js`.

## Documentación a actualizar

`PROJECT_STATE.md`, `migrations/README.md` (invariantes nuevas), `ANALISIS_CUENTA_COBRO.md` (el solicitante es un campo del cliente), `debt/TECHNICAL_DEBT.md` (direcciones referenciadas por ventas; endpoints de municipios dentro de clientes), plantilla de correo de la cuenta de cobro).
