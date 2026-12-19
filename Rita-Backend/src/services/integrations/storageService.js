import { v2 as cloudinary } from "cloudinary";
import env from "../../config/env.js";
import { generateRandomToken, sha256 } from "../../utils/hash.js";

let cloudinaryConfigured = false;
const memoryStore = new Map(); // publicId -> { buffer, mimeType, originalName }

const ensureCloudinary = () => {
  if (cloudinaryConfigured) return;
  if (
    !env.CLOUDINARY_CLOUD_NAME ||
    !env.CLOUDINARY_API_KEY ||
    !env.CLOUDINARY_API_SECRET
  ) {
    throw new Error(
      "Cloudinary credentials are required when STORAGE_PROVIDER=cloudinary",
    );
  }
  cloudinary.config({
    cloud_name: env.CLOUDINARY_CLOUD_NAME,
    api_key: env.CLOUDINARY_API_KEY,
    api_secret: env.CLOUDINARY_API_SECRET,
    secure: true,
  });
  cloudinaryConfigured = true;
};

const extractExtension = (nameOrFormat = "") => {
  const s = String(nameOrFormat || "").trim().toLowerCase();
  if (!s) return "";
  const dot = s.lastIndexOf(".");
  if (dot >= 0 && dot < s.length - 1) return s.slice(dot + 1).replace(/[^a-z0-9]/g, "");
  return s.replace(/[^a-z0-9]/g, "");
};

export const storageService = {
  async uploadBuffer({
    buffer,
    folder = "rita/uploads",
    resourceType = "raw",
    mimeType = "application/octet-stream",
    originalName = "file",
  }) {
    const provider = env.STORAGE_PROVIDER;

    if (provider === "cloudinary") {
      ensureCloudinary();
      const ext = extractExtension(originalName);
      const baseSlug = String(originalName || "file")
        .replace(/\.[^/.]+$/, "")
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 40) || "file";
      const publicId = `${baseSlug}-${Date.now()}${ext ? `.${ext}` : ""}`;
      const uploaded = await new Promise((resolve, reject) => {
        const stream = cloudinary.uploader.upload_stream(
          {
            folder,
            public_id: publicId,
            resource_type: resourceType,
            type: "authenticated",
          },
          (err, res) => (err ? reject(err) : resolve(res)),
        );
        stream.end(buffer);
      });

      return {
        provider: "cloudinary",
        publicId: uploaded.public_id,
        secureUrl: uploaded.secure_url || "",
        resourceType: uploaded.resource_type || resourceType,
        accessType: "authenticated",
      };
    }

    const publicId = `${folder}/${Date.now()}-${generateRandomToken(8)}`;
    memoryStore.set(publicId, {
      buffer: Buffer.from(buffer),
      mimeType,
      originalName,
    });

    return {
      provider: "memory",
      publicId,
      secureUrl: "",
      resourceType,
      accessType: "authenticated",
    };
  },

  async downloadBuffer(storage) {
    if (storage.provider === "memory") {
      const entry = memoryStore.get(storage.publicId);
      if (!entry) throw new Error("Stored object not found");
      return entry.buffer;
    }

    if (storage.provider === "cloudinary") {
      const url = this.getSignedUrl(storage, 120);
      const res = await fetch(url);
      if (!res.ok) {
        throw new Error(`Failed to fetch stored file (${res.status})`);
      }
      return Buffer.from(await res.arrayBuffer());
    }

    throw new Error(`Unsupported storage provider: ${storage.provider}`);
  },

  getSignedUrl(storage, ttlSeconds = 300, { originalName = "", format = "" } = {}) {
    const expiresAt = Math.floor(Date.now() / 1000) + ttlSeconds;

    if (storage.provider === "cloudinary") {
      ensureCloudinary();
      const resourceType = storage.resourceType || "raw";
      const ext = extractExtension(format || originalName);
      const alreadyHasExt =
        ext && String(storage.publicId || "").toLowerCase().endsWith(`.${ext}`);
      return cloudinary.utils.private_download_url(
        storage.publicId,
        resourceType === "raw" || alreadyHasExt ? "" : ext,
        {
          resource_type: resourceType,
          type: "authenticated",
          expires_at: expiresAt,
          attachment: true,
        },
      );
    }

    // Signed short-lived local/memory download reference (never a permanent public URL)
    const sig = sha256(`${storage.publicId}:${expiresAt}:${env.JWT_ACCESS_SECRET}`);
    return `${env.APP_BASE_URL}/internal/storage/${encodeURIComponent(storage.publicId)}?exp=${expiresAt}&sig=${sig.slice(0, 24)}`;
  },

  async deleteFile(storage) {
    if (!storage?.publicId) return { deleted: true };

    if (storage.provider === "cloudinary") {
      ensureCloudinary();
      await cloudinary.uploader.destroy(storage.publicId, {
        resource_type: storage.resourceType || "raw",
        type: "authenticated",
      });
      return { deleted: true };
    }

    memoryStore.delete(storage.publicId);
    return { deleted: true };
  },

  // Test helpers
  hasMemoryObject: (publicId) => memoryStore.has(publicId),
  clearMemoryStore: () => memoryStore.clear(),
};

export default storageService;
