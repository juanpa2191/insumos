import * as service from "./settings.service.js";
import * as images from "./companyImages.js";
import { auditContext } from "../../../common/services/audit.service.js";

export const getSettingsController = async (_req, res, next) => {
  try {
    return res.status(200).json(await service.getSettings());
  } catch (err) {
    return next(err);
  }
};

export const saveSettingController = async (req, res, next) => {
  try {
    const { key, value } = req.body;
    return res.status(200).json(await service.saveSetting({ key, value, ctx: auditContext(req) }));
  } catch (err) {
    return next(err);
  }
};

export const listCompanyImagesController = async (_req, res, next) => {
  try {
    return res.status(200).json(await images.listCompanyImages());
  } catch (err) {
    return next(err);
  }
};

export const getCompanyImageController = async (req, res, next) => {
  try {
    const image = await images.getCompanyImage(req.query.key);
    res.set("Cache-Control", "no-store");
    return res.type(image.mime).send(image.data);
  } catch (err) {
    return next(err);
  }
};

export const saveCompanyImageController = async (req, res, next) => {
  try {
    const { key, dataUrl } = req.body;
    return res.status(200).json(await images.saveCompanyImage({ key, dataUrl, ctx: auditContext(req) }));
  } catch (err) {
    return next(err);
  }
};

export const deleteCompanyImageController = async (req, res, next) => {
  try {
    return res.status(200).json(await images.deleteCompanyImage({ key: req.body.key, ctx: auditContext(req) }));
  } catch (err) {
    return next(err);
  }
};
