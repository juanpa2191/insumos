# DEC-040 — Los desplegables de filtro ofrecen solo los valores que hay en los datos, y dependen entre sí

**Fecha:** 2026-12-01 · **Tipo:** Obligatoria · **ADR:** —

## Contexto

Los desplegables de filtro de los listados ([DEC-022](DEC-022-filtros-listados.md)) se llenaban con el catálogo completo: los 33 departamentos aunque el único proveedor fuera de Bogotá, o todas las categorías aunque el tipo elegido solo tuviera productos en dos. El usuario pidió (2026-12-01) que los filtros fueran coherentes con la información y dinámicos entre sí.

## Decisión

- Cada listado con desplegables expone `POST /get_<plural>_filter_options`, con el **mismo cuerpo y permiso** que `pagination_<plural>`. Responde `{ <key>: [{ value, label, count }] }` por cada desplegable.
- **Cada desplegable se calcula con todos los filtros menos el suyo** (y la pestaña de estado): el tipo limita las categorías y la categoría limita los tipos. `count` es la cantidad de registros, no de filas hijas.
- El valor elegido se conserva en su lista aunque quede con 0, para que el desplegable lo siga mostrando.
- **Dependientes:** el municipio afina el departamento. El departamento se calcula sin departamento ni municipio, y los municipios se limitan al departamento elegido. En el cliente, cambiar el departamento limpia el municipio (`resets`).
- Los filtros de texto no cambian.
- **Cliente:** un campo de filtro con `facet: true` toma sus opciones de la respuesta y las muestra con su conteo ("Medicamento (98)"). `MasterPage` pide las opciones con `filterOptionsRequest` cada vez que el listado se recarga.

## Descartado

- **Opciones calculadas en el cliente con las filas cargadas:** solo verían la página visible.
- **Las opciones dentro de la respuesta del listado:** acopla cada página del listado a varios conteos más; con una ruta aparte el reporte y el listado no cambian.

## Qué implica

- Un listado nuevo con desplegables implementa `get<X>FilterOptions` con `countBy`, `facetOptions`, `withoutFilters` y, para ubicación, `locationFacets`, reusando su `<x>ListQuery`: no hay un segundo camino de filtrado.

## Dónde

`server/src/common/utils/facets.utils.js` (y su test) · `get<X>FilterOptions` en `admin/products`, `partners/customers`, `partners/suppliers` · `client/src/ui-component/extended/MasterPage.jsx`, `FilterPopper.jsx`
