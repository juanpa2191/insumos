import { createMasterRouter } from "../../../common/utils/masterRouter.utils.js";
import { administrationRoutesConfig, administrationRoutesService } from "./administrationRoutes.service.js";

export default createMasterRouter(administrationRoutesConfig, administrationRoutesService);
