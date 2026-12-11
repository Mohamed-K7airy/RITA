import path from "path";
import { fileURLToPath } from "url";
import { connectDB, disconnectDB } from "../src/config/db.js";
import { syncPlaybooksFromDir } from "../src/services/playbookService.js";
import logger from "../src/utils/logger.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PLAYBOOKS_DIR = path.resolve(__dirname, "../content/playbooks");

const run = async () => {
  try {
    await connectDB();
    const summary = await syncPlaybooksFromDir(PLAYBOOKS_DIR);
    logger.info(summary, "Playbooks synced successfully");
    await disconnectDB();
    process.exit(0);
  } catch (err) {
    logger.fatal({ err }, "Failed to sync playbooks");
    await disconnectDB().catch(() => {});
    process.exit(1);
  }
};

run();
