import { createMasterRouter } from "../../../common/utils/masterRouter.utils.js";
import { laboratoriesConfig, laboratoriesService } from "./laboratories.service.js";

export default createMasterRouter(laboratoriesConfig, laboratoriesService);
