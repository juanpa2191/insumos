// Opciones de los filtros desplegables según los datos (DEC-040). Cada desplegable lista solo los
// valores que existen entre los registros que dejan pasar los DEMÁS filtros, con su conteo: así el
// tipo limita las categorías y la categoría limita los tipos. El valor elegido se conserva aunque
// quede sin registros, para que el desplegable lo siga mostrando.

/** Conteo de registros por valor de una columna: Map valor → cantidad (sin nulos). */
export const countBy = async (model, where, column) => {
  const groups = await model.groupBy({ by: [column], where, _count: { _all: true } });
  return new Map(groups.filter((g) => g[column] !== null).map((g) => [g[column], g._count._all]));
};

/** Los filtros sin las claves indicadas (el desplegable que se calcula y los que dependen de él). */
export const withoutFilters = (filters, keys) => Object.fromEntries(Object.entries(filters).filter(([key]) => !keys.includes(key)));

const isSet = (value) => value !== undefined && value !== null && value !== "";

/**
 * Opciones de un desplegable: [{ value, label, count }] ordenadas por nombre.
 * @param {Map} counts      valor → cantidad de registros.
 * @param {Function} labelOf valor → nombre visible.
 * @param {*} selected      valor elegido hoy en ese filtro (se conserva con 0).
 */
export const facetOptions = (counts, labelOf, selected) => {
  const entries = new Map(counts);
  if (isSet(selected) && !entries.has(selected)) entries.set(selected, 0);
  return [...entries]
    .map(([value, count]) => ({ value, label: labelOf(value) ?? String(value), count }))
    .sort((a, b) => a.label.localeCompare(b.label, "es"));
};

/**
 * Departamentos y municipios a partir de filas { ownerId, munId, munName, depId, depName } (un
 * registro puede tener varias direcciones): cuenta registros distintos, no direcciones. Los
 * municipios se limitan al departamento elegido.
 */
export const locationFacets = ({ departmentRows, municipalityRows, depId, munId }) => {
  /** Registros distintos y nombre por clave. */
  const distinct = (rows, keyOf, labelOf) => {
    const owners = new Map();
    const labels = new Map();
    for (const row of rows) {
      const key = keyOf(row);
      if (!owners.has(key)) owners.set(key, new Set());
      owners.get(key).add(row.ownerId);
      labels.set(key, labelOf(row));
    }
    return { counts: new Map([...owners].map(([key, set]) => [key, set.size])), labels };
  };
  const departments = distinct(departmentRows, (row) => row.depId, (row) => row.depName);
  const municipalities = distinct(
    municipalityRows.filter((row) => !depId || row.depId === depId),
    (row) => row.munId,
    (row) => row.munName
  );
  return {
    depId: facetOptions(departments.counts, (id) => departments.labels.get(id), depId),
    munId: facetOptions(municipalities.counts, (id) => municipalities.labels.get(id), munId),
  };
};
