import express from "express";
import routerAuth from "./routerAuth.js";
import routerUsers from "./routerUsers.js";
import routerOrganizations from "./routerOrganizations.js";
import routerMemberships from "./routerMemberships.js";
import routerInvitations from "./routerInvitations.js";
import routerActivityLogs from "./routerActivityLogs.js";
import routerBusinesses from "./routerBusinesses.js";
import routerPlaybooks from "./routerPlaybooks.js";
import routerNotifications from "./routerNotifications.js";
import routerReviewQueue from "./routerReviewQueue.js";
import routerBilling from "./routerBilling.js";
import routerDataRequests from "./routerDataRequests.js";
import routerAdmin from "./routerAdmin.js";
import controllerReports from "../controllers/controllerReports.js";

const router = express.Router();

router.use("/auth", routerAuth);
router.use("/users", routerUsers);
router.use("/organizations", routerOrganizations);
router.use("/members", routerMemberships);
router.use("/invitations", routerInvitations);
router.use("/activity-logs", routerActivityLogs);
router.use("/businesses", routerBusinesses);
router.use("/playbooks", routerPlaybooks);
router.use("/notifications", routerNotifications);
router.use("/billing", routerBilling);
router.use("/data-requests", routerDataRequests);

// Public shared report access (token-gated, derives tenant from document — R-01)
router.get("/shared/reports/:token", controllerReports.accessShared);

// Platform-only routes
router.use("/admin/review-queue", routerReviewQueue);
router.use("/admin", routerAdmin);

export default router;
