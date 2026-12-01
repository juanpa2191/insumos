// Catálogos de semilla que comparten clientes y proveedores (docs/specs/SPEC_PROVEEDORES.md, "Piezas
// compartidas"): tipos de documento de identidad y la DIVIPOLA (departamentos y municipios). Solo
// lectura: cambian con una migración.
import { prisma } from "../../../common/configs/prismaClient.js";
import { IDENTITY_DOCUMENT_TYPES } from "../../../common/constants/identityDocumentTypes.constants.js";
import { httpError } from "../../../common/utils/httpError.utils.js";

export const UNKNOWN_MUNICIPALITY = "El municipio no existe.";

/** Tipos de documento con sus indicadores: los formularios los usan para el dígito y el tipo de persona. */
export const getDocumentTypes = () =>
  Object.values(IDENTITY_DOCUMENT_TYPES).map((t) => ({
    idtId: t.id,
    key: t.key,
    name: t.name,
    usesCheckDigit: t.usesCheckDigit,
    allowsLegalPerson: t.allowsLegalPerson,
    numericOnly: t.numericOnly,
  }));

export const getDepartments = async () => {
  const rows = await prisma.tbl_departments.findMany({ select: { dep_id: true, dep_name: true }, orderBy: { dep_name: "asc" } });
  return rows.map((row) => ({ value: row.dep_id, label: row.dep_name }));
};

export const getMunicipalities = async ({ depId }) => {
  const rows = await prisma.tbl_municipalities.findMany({
    where: { dep_id: depId },
    select: { mun_id: true, mun_name: true },
    orderBy: { mun_name: "asc" },
  });
  return rows.map((row) => ({ value: row.mun_id, label: row.mun_name }));
};

/** Todos los municipios existen; si no, 400. Se llama dentro de la transacción del guardado. */
export const assertMunicipalitiesExist = async (tx, munIds) => {
  const ids = [...new Set(munIds.map(Number))];
  const found = await tx.tbl_municipalities.findMany({ where: { mun_id: { in: ids } }, select: { mun_id: true } });
  if (found.length !== ids.length) throw httpError(400, UNKNOWN_MUNICIPALITY);
};
