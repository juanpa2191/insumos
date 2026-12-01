import { createMasterRouter } from "../../../common/utils/masterRouter.utils.js";
import { brandsConfig, brandsService } from "./brands.service.js";

export default createMasterRouter(brandsConfig, brandsService);
