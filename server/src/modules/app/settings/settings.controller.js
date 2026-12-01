import * as service from "./settings.service.js";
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
