# DEC-039 — Áreas del dominio: socios, compras, inventario, ventas y cobro

**Fecha:** 2026-12-01 · **Tipo:** Obligatoria · **ADR:** —

## Contexto

Insumos Médicos compra insumos médicos y medicamentos (de uso humano y veterinario) a proveedores, los almacena y los vende y entrega a clientes que son empresas (B2B, no consumidores finales). [DEC-017](DEC-017-areas-idioma-nombres.md) exige registrar cada área del dominio antes de escribir código. Decisiones de negocio tomadas con el usuario el 2026-12-01:

- Inventario **con lote y fecha de vencimiento** por producto.
- **Una sola bodega**.
- El cobro se hace hoy con **cuenta de cobro**. La **facturación electrónica** se agregará más adelante y debe poder convivir con ella.

## Decisión

Áreas nuevas, registradas en [`MODULE_STANDARD`](../standards/MODULE_STANDARD.md), "Dónde vive un módulo":

| Área | URL | Qué contiene |
| --- | --- | --- |
| `admin/` (base) | `/api/admin/…` | Catálogos: productos (insumos, medicamentos, equipos, instrumental, reactivos; uso humano y veterinario), categorías, presentaciones, marcas, laboratorios, registros sanitarios |
| `partners/` | `/api/partners/…` | Proveedores y clientes empresa: datos tributarios, contactos, direcciones de entrega, condiciones de pago |
| `purchasing/` | `/api/purchasing/…` | Órdenes de compra y recepción de mercancía (la recepción registra lote y vencimiento) |
| `inventory/` | `/api/inventory/…` | Existencias por producto y lote, movimientos (kardex), ajustes; salida por vencimiento más próximo (FEFO) |
| `sales/` | `/api/sales/…` | Cotizaciones, pedidos, despachos y entregas a clientes |
| `billing/` | `/api/billing/…` | Documentos de cobro (cuenta de cobro hoy; factura electrónica después) y cartera por cliente |

- **Una bodega:** no hay catálogo de bodegas ni traslados. Agregarlos después requiere una ficha nueva.
- **Cobro preparado para crecer:** el documento de cobro lleva un tipo (cuenta de cobro, factura electrónica). La facturación electrónica entra como integración con un proveedor tecnológico, sin rehacer `billing/`.

## Descartado

- **Proveedores y clientes como catálogos de `admin/`:** tienen contactos, direcciones y condiciones propias, y los usan compras, ventas y cobro. Son más que un maestro.
- **Un área única `operations/` para compras y ventas:** crecería sin límite y mezclaría dos flujos con estados distintos.
- **Cobro dentro de `sales/`:** la facturación electrónica futura trae su propia integración, numeración y estados; conviene aislarla desde el inicio.
- **Inventario solo por cantidad:** sin lote ni vencimiento no hay trazabilidad para retiros del mercado ni control de vencidos.

## Qué implica

- Todo módulo de negocio vive en una de estas áreas o en las base (`auth`, `security`, `app`, `admin`). Otra área requiere ficha nueva.
- Compras, ventas, inventario y cobro son **workflows o operaciones entre módulos** (niveles 3 y 4 de `MODULE_STANDARD`), no CRUD: cada uno se especifica con `WORKFLOW_TEMPLATE` antes de construirse.
- Cada módulo fija su nombre, tabla, prefijo y entidad de bloqueo en su spec antes de construir (DEC-017).

## Dónde

[`MODULE_STANDARD`](../standards/MODULE_STANDARD.md), "Dónde vive un módulo". Aún sin código.
