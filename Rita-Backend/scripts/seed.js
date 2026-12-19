import env from "../src/config/env.js";
import { connectDB, disconnectDB } from "../src/config/db.js";
import { seedDemoData } from "../src/seed/seedDemoData.js";
import logger from "../src/utils/logger.js";

const run = async () => {
  if (env.NODE_ENV === "production") {
    console.error("Refusing to run demo seed script in NODE_ENV=production.");
    process.exit(1);
  }
  try {
    await connectDB();
    const summary = await seedDemoData();
    logger.info(
      { counts: summary.counts, playbooksSynced: summary.playbooksSynced },
      "Demo seed completed successfully",
    );
    console.log("\n=== Rita Backend Demo Seed Summary ===");
    console.log("Demo Password (all demo accounts):", summary.demoPassword);
    console.table(summary.accounts);
    console.table(summary.organizations);
    console.log("Collection counts:", summary.counts);
    await disconnectDB();
    process.exit(0);
  } catch (err) {
    logger.fatal({ err }, "Demo seed failed");
    await disconnectDB().catch(() => {});
    process.exit(1);
  }
};

run();
