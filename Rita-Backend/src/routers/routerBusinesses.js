import express from "express";
import verifyToken from "../middleware/verifyToken.js";
import resolveTenant from "../middleware/resolveTenant.js";
import resolveBusiness from "../middleware/resolveBusiness.js";
import requirePermission from "../middleware/requirePermission.js";
import validate from "../middleware/validate.js";
import { PERMISSIONS as P } from "../utils/userRoles.js";
import {
  createBusinessSchema,
  updateBusinessSchema,
} from "../validators/businessValidator.js";
import controller from "../controllers/controllerBusinesses.js";
import controllerPlaybooks from "../controllers/controllerPlaybooks.js";
import routerFacts from "./routerFacts.js";
import routerProducts from "./routerProducts.js";
import routerMarketingChannels from "./routerMarketingChannels.js";
import routerCostItems from "./routerCostItems.js";
import routerComputations from "./routerComputations.js";
import routerConversations from "./routerConversations.js";
import routerUploads from "./routerUploads.js";
import routerJobs from "./routerJobs.js";
import routerActionPlans from "./routerActionPlans.js";
import routerCheckIns from "./routerCheckIns.js";
import routerDecisionLogs from "./routerDecisionLogs.js";
import routerReports from "./routerReports.js";
import routerMarketResearch from "./routerMarketResearch.js";

const router = express.Router();
router.use(verifyToken, resolveTenant);

router
  .route("/")
  .get(requirePermission(P.BUSINESS_READ), controller.listBusinesses)
  .post(
    requirePermission(P.BUSINESS_CREATE),
    validate({ body: createBusinessSchema }),
    controller.createBusiness,
  );

router
  .route("/:businessId")
  .get(
    resolveBusiness,
    requirePermission(P.BUSINESS_READ),
    controller.getBusiness,
  )
  .patch(
    resolveBusiness,
    requirePermission(P.BUSINESS_UPDATE),
    validate({ body: updateBusinessSchema }),
    controller.updateBusiness,
  )
  .delete(
    resolveBusiness,
    requirePermission(P.BUSINESS_DELETE),
    controller.deleteBusiness,
  );

// Business-scoped nested resources
router.use("/:businessId/facts", resolveBusiness, routerFacts);
router.use("/:businessId/products", resolveBusiness, routerProducts);
router.use("/:businessId/channels", resolveBusiness, routerMarketingChannels);
router.use("/:businessId/cost-items", resolveBusiness, routerCostItems);
router.use("/:businessId/computations", resolveBusiness, routerComputations);
router.use("/:businessId/conversations", resolveBusiness, routerConversations);
router.use("/:businessId/uploads", resolveBusiness, routerUploads);
router.use("/:businessId/jobs", resolveBusiness, routerJobs);
router.use("/:businessId/plans", resolveBusiness, routerActionPlans);
router.use("/:businessId/check-ins", resolveBusiness, routerCheckIns);
router.use("/:businessId/decisions", resolveBusiness, routerDecisionLogs);
router.use("/:businessId/reports", resolveBusiness, routerReports);
router.use("/:businessId/research", resolveBusiness, routerMarketResearch);
router.get(
  "/:businessId/playbooks/recommended",
  resolveBusiness,
  requirePermission(P.PROFILE_READ),
  controllerPlaybooks.getRecommended,
);

export default router;
