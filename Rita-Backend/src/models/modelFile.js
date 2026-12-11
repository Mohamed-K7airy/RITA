import mongoose from "mongoose";
import decimalTransformPlugin from "./plugins/decimalTransform.js";
import tenantScopePlugin from "./plugins/tenantScope.js";

export const FILE_PURPOSES = Object.freeze([
  "sales_upload",
  "report",
  "export",
  "avatar",
  "attachment",
]);

export const FILE_STATUSES = Object.freeze([
  "uploaded",
  "ready",
  "rejected",
  "deleted",
]);

export const ALLOWED_MIME_TYPES = Object.freeze([
  "text/csv",
  "application/csv",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "image/png",
  "image/jpeg",
  "application/json",
]);

const storageSchema = new mongoose.Schema(
  {
    provider: {
      type: String,
      enum: ["cloudinary", "local", "memory"],
      required: true,
    },
    publicId: { type: String, required: true, trim: true },
    secureUrl: { type: String, default: "", trim: true },
    resourceType: { type: String, default: "raw", trim: true },
    accessType: {
      type: String,
      enum: ["authenticated"],
      default: "authenticated",
      required: true,
    },
  },
  { _id: false },
);

const fileSchema = new mongoose.Schema({
  businessId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Business",
    default: null,
  },
  uploadedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    required: true,
  },
  purpose: {
    type: String,
    enum: FILE_PURPOSES,
    required: true,
  },
  originalName: {
    type: String,
    required: true,
    trim: true,
    maxlength: 255,
  },
  mimeType: {
    type: String,
    enum: ALLOWED_MIME_TYPES,
    required: true,
  },
  sizeBytes: {
    type: Number,
    required: true,
    min: 0,
    validate: { validator: Number.isInteger, message: "sizeBytes must be integer" },
  },
  storage: {
    type: storageSchema,
    required: true,
  },
  checksumSha256: {
    type: String,
    required: true,
    trim: true,
  },
  status: {
    type: String,
    enum: FILE_STATUSES,
    default: "uploaded",
    required: true,
  },
  // R-06: NO TTL index on retentionUntil! retentionSweeper deletes physical object FIRST, then marks status:'deleted'.
  retentionUntil: {
    type: Date,
    default: null,
  },
  deletedAt: {
    type: Date,
    default: null,
  },
});

fileSchema.plugin(decimalTransformPlugin);
fileSchema.plugin(tenantScopePlugin);

fileSchema.index({ organizationId: 1, purpose: 1, createdAt: -1 });
fileSchema.index({ organizationId: 1, businessId: 1, createdAt: -1 });
fileSchema.index({ status: 1, retentionUntil: 1 });

const FileRecord = mongoose.model("File", fileSchema);
export default FileRecord;
