import { createMasterRouter } from "../../../common/utils/masterRouter.utils.js";
import { pharmaceuticalFormsConfig, pharmaceuticalFormsService } from "./pharmaceuticalForms.service.js";

export default createMasterRouter(pharmaceuticalFormsConfig, pharmaceuticalFormsService);
