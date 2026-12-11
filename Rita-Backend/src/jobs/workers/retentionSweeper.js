import FileRecord from "../../models/modelFile.js";
import storageService from "../../services/integrations/storageService.js";
import logger from "../../utils/logger.js";

/**
 * R-06 & Q10 Retention Sweeper:
 * Deletes expired physical files from storage FIRST, then marks DB metadata as 'deleted'.
 * Never leaves orphaned raw sales or export files in external storage.
 */
export const runRetentionSweep = async ({
  now = new Date(),
  batchSize = 100,
  storage = storageService,
} = {}) => {
  const expiredFiles = await FileRecord.unscoped("retention_sweeper")
    .find({
      status: { $ne: "deleted" },
      retentionUntil: { $ne: null, $lte: now },
    })
    .sort({ retentionUntil: 1 })
    .limit(batchSize);

  let swept = 0;
  let failed = 0;

  for (const file of expiredFiles) {
    try {
      // 1) Delete physical object FIRST
      await storage.deleteFile(file.storage);

      // 2) Only mark metadata deleted after physical deletion succeeds
      await FileRecord.forTenant(file.organizationId).updateOne(
        { _id: file._id },
        { $set: { status: "deleted", deletedAt: now } },
      );
      swept += 1;
    } catch (err) {
      failed += 1;
      logger.error(
        { err, fileId: String(file._id), publicId: file.storage?.publicId },
        "Retention sweep failed to delete file from storage; will retry on next sweep",
      );
    }
  }

  return {
    scanned: expiredFiles.length,
    swept,
    failed,
  };
};

export default runRetentionSweep;
