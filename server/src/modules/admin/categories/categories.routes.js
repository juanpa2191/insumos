import { createMasterRouter } from "../../../common/utils/masterRouter.utils.js";
import { categoriesConfig, categoriesService } from "./categories.service.js";

export default createMasterRouter(categoriesConfig, categoriesService);
