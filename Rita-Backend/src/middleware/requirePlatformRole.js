import { fail } from "../utils/fail.js";

const requirePlatformRole =
  (...roles) =>
  (req, _res, next) => {
    const platformRole = req.currentUser?.platformRole;
    if (!platformRole || !roles.includes(platformRole)) {
      return next(
        fail("Platform role is not authorized for this action", 403),
      );
    }
    return next();
  };

export default requirePlatformRole;
