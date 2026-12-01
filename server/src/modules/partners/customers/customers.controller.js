import * as service from "./customers.service.js";
import { auditContext } from "../../../common/services/audit.service.js";
import { IDEMPOTENCY_HEADER } from "../../../common/services/idempotency.service.js";
import { sendExport } from "../../../common/services/export.service.js";

// El controller solo lee req, arma el contexto desde req.user y delega errores con next(err).
// El autor nunca sale del body (DEC-005).

const INPUT_FIELDS = [
  "idtId",
  "documentNumber",
  "personType",
  "businessName",
  "tradeName",
  "phone",
  "email",
  "contactName",
  "contactPhone",
  "notes",
  "addresses",
];

const ADDRESS_FIELDS = ["cadId", "name", "address", "munId", "phone", "deliveryNotes", "isMain"];

const pick = (source, fields) => Object.fromEntries(fields.map((field) => [field, source?.[field]]));

export const paginationCustomersController = async (req, res, next) => {
  try {
    return res.status(200).json(await service.paginationCustomers(req.body));
  } catch (err) {
    return next(err);
  }
};

export const exportCustomersController = async (req, res, next) => {
  try {
    return sendExport(res, await service.exportCustomers(req.body));
  } catch (err) {
    return next(err);
  }
};

export const getCustomerController = async (req, res, next) => {
  try {
    return res.status(200).json(await service.getCustomer(req.query.cusId));
  } catch (err) {
    return next(err);
  }
};

export const getCustomersSelectController = async (req, res, next) => {
  try {
    return res.status(200).json(await service.getCustomersSelect({ includeId: req.query.includeId }));
  } catch (err) {
    return next(err);
  }
};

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

export const saveCustomerController = async (req, res, next) => {
  try {
    const cusId = req.body.cusId || 0;
    const input = pick(req.body, INPUT_FIELDS);
    input.addresses = (req.body.addresses ?? []).map((address) => pick(address, ADDRESS_FIELDS));
    const result = await service.saveCustomer({
      cusId,
      input,
      ctx: auditContext(req),
      idempotencyKey: req.get(IDEMPOTENCY_HEADER) || null,
    });
    return res.status(cusId ? 200 : 201).json(result);
  } catch (err) {
    return next(err);
  }
};

export const changeStatusCustomerController = async (req, res, next) => {
  try {
    const { cusId, staId } = req.body;
    return res.status(200).json(await service.changeStatusCustomer({ cusId, staId, ctx: auditContext(req) }));
  } catch (err) {
    return next(err);
  }
};

export const deleteCustomerController = async (req, res, next) => {
  try {
    return res.status(200).json(await service.deleteCustomer({ cusId: req.body.cusId, ctx: auditContext(req) }));
  } catch (err) {
    return next(err);
  }
};
