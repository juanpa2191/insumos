import * as service from "./references.service.js";

// El controller solo lee req y delega errores con next(err).

export const getDocumentTypesController = (_req, res, next) => {
  try {
    return res.status(200).json(service.getDocumentTypes());
  } catch (err) {
    return next(err);
  }
};

export const getDepartmentsController = async (_req, res, next) => {
  try {
    return res.status(200).json(await service.getDepartments());
  } catch (err) {
    return next(err);
  }
};

export const getMunicipalitiesController = async (req, res, next) => {
  try {
    return res.status(200).json(await service.getMunicipalities({ depId: req.query.depId }));
  } catch (err) {
    return next(err);
  }
};
