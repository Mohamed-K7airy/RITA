import express from "express";
import verifyToken from "../middleware/verifyToken.js";
import validate from "../middleware/validate.js";
import { authLimiter, loginLimiter } from "../middleware/rateLimiters.js";
import {
  changePasswordSchema,
  loginSchema,
  logoutSchema,
  registerSchema,
  switchOrgSchema,
} from "../validators/authValidator.js";
import controller from "../controllers/controllerAuth.js";

const router = express.Router();

// Public auth routes
router.post(
  "/register",
  authLimiter,
  validate({ body: registerSchema }),
  controller.register,
);
router.post(
  "/login",
  loginLimiter,
  validate({ body: loginSchema }),
  controller.login,
);
router.post("/refresh", authLimiter, controller.refresh);

// Authenticated session routes
router.use(verifyToken);

router.get("/me", controller.getMe);
router.post("/logout", validate({ body: logoutSchema }), controller.logout);
router.post(
  "/switch-organization",
  validate({ body: switchOrgSchema }),
  controller.switchOrganization,
);
router.post(
  "/change-password",
  validate({ body: changePasswordSchema }),
  controller.changePassword,
);

export default router;
