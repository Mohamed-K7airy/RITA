import multer from "multer";
import { fileTypeFromBuffer } from "file-type";
import { fail } from "../utils/fail.js";

const MAX_SALES_UPLOAD_BYTES = 10 * 1024 * 1024; // 10MB (Database design §3.11)

const SALES_ALLOWED_EXT = new Set([".csv", ".xlsx"]);

const isLikelyPlainUtf8Csv = (buffer) => {
  if (!buffer || buffer.length === 0) return false;
  // Reject NUL bytes (binary executable/archive masquerading as CSV)
  const sampleLen = Math.min(buffer.length, 4096);
  for (let i = 0; i < sampleLen; i++) {
    if (buffer[i] === 0x00) return false;
  }
  const sample = buffer.subarray(0, sampleLen).toString("utf8");
  return sample.includes(",") || sample.includes(";") || sample.includes("\n");
};

export const sanitizeFilename = (name = "upload") =>
  String(name)
    .replace(/[^A-Za-z0-9._\u0600-\u06FF-]/g, "_")
    .replace(/\.{2,}/g, ".")
    .slice(0, 200);

export const salesUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_SALES_UPLOAD_BYTES,
    files: 1,
  },
});

/**
 * Inspects true magic bytes via file-type rather than trusting client extension or Content-Type.
 */
export const verifySalesFileMagicBytes = async (req, _res, next) => {
  try {
    if (!req.file || !req.file.buffer) {
      return next(fail("A CSV or XLSX file is required in field 'file'", 400));
    }

    const original = sanitizeFilename(req.file.originalname);
    const ext = original.slice(original.lastIndexOf(".")).toLowerCase();
    if (!SALES_ALLOWED_EXT.has(ext)) {
      return next(fail("Only .csv and .xlsx files are supported", 400));
    }

    const detected = await fileTypeFromBuffer(req.file.buffer);

    // XLSX files are ZIP-based Office Open XML containers
    if (ext === ".xlsx") {
      const validXlsxMimes = new Set([
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "application/zip",
      ]);
      if (!detected || !validXlsxMimes.has(detected.mime)) {
        return next(
          fail(
            "File content does not match a valid Excel (.xlsx) archive",
            400,
          ),
        );
      }
      req.verifiedFile = {
        originalName: original,
        mimeType:
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        buffer: req.file.buffer,
        sizeBytes: req.file.size,
      };
      return next();
    }

    // CSV files must NOT carry a binary magic header (e.g. ELF/PE/PDF/PNG renamed to .csv)
    if (detected) {
      return next(
        fail(
          `Disallowed binary file content (${detected.mime}) uploaded as .csv`,
          400,
        ),
      );
    }

    if (!isLikelyPlainUtf8Csv(req.file.buffer)) {
      return next(fail("Invalid CSV file content", 400));
    }

    req.verifiedFile = {
      originalName: original,
      mimeType: "text/csv",
      buffer: req.file.buffer,
      sizeBytes: req.file.size,
    };
    return next();
  } catch (err) {
    return next(err);
  }
};
