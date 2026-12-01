import { createMasterRouter } from "../../../common/utils/masterRouter.utils.js";
import { presentationsConfig, presentationsService } from "./presentations.service.js";

export default createMasterRouter(presentationsConfig, presentationsService);
