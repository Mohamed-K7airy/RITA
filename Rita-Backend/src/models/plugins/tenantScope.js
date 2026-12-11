import mongoose from "mongoose";

const SCOPED_QUERY_HOOKS = [
  "find",
  "findOne",
  "findOneAndUpdate",
  "findOneAndDelete",
  "findOneAndReplace",
  "updateOne",
  "updateMany",
  "deleteOne",
  "deleteMany",
  "countDocuments",
  "exists",
  "distinct",
];

const hasTenantKey = (filter) => {
  if (!filter || typeof filter !== "object") return false;
  if (filter.organizationId !== undefined && filter.organizationId !== null) {
    return true;
  }
  if (Array.isArray(filter.$and)) {
    return filter.$and.some((clause) => hasTenantKey(clause));
  }
  return false;
};

const stripImmutableTenantFromUpdate = (update) => {
  if (!update || typeof update !== "object" || Array.isArray(update)) return;
  if (update.organizationId !== undefined) {
    throw new Error("TenantScopeViolation: cannot mutate organizationId");
  }
  if (update.$set && update.$set.organizationId !== undefined) {
    throw new Error("TenantScopeViolation: cannot mutate organizationId");
  }
  if (update.$unset && update.$unset.organizationId !== undefined) {
    throw new Error("TenantScopeViolation: cannot unset organizationId");
  }
};

export const tenantScopePlugin = (schema, options = {}) => {
  const { allowGlobalScope = false } = options;

  if (!schema.path("organizationId")) {
    schema.add({
      organizationId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Organization",
        required: !allowGlobalScope,
        immutable: true,
        index: true,
      },
    });
  }

  for (const hook of SCOPED_QUERY_HOOKS) {
    schema.pre(hook, function enforceTenantScope() {
      const opts = this.getOptions() || {};
      if (opts.unscopedReason) {
        if (typeof opts.unscopedReason !== "string" || !opts.unscopedReason.trim()) {
          throw new Error("TenantScopeViolation: unscopedReason must be a non-empty string");
        }
        return;
      }

      const filter = this.getFilter();
      if (!hasTenantKey(filter)) {
        throw new Error(
          `TenantScopeViolation: ${this.model.modelName}.${hook}() requires organizationId in query filter`,
        );
      }

      if (
        hook === "updateOne" ||
        hook === "updateMany" ||
        hook === "findOneAndUpdate" ||
        hook === "findOneAndReplace"
      ) {
        stripImmutableTenantFromUpdate(this.getUpdate());
      }
    });
  }

  schema.pre("aggregate", function enforceAggregateTenantScope() {
    const opts = this.options || {};
    if (opts.unscopedReason) {
      if (typeof opts.unscopedReason !== "string" || !opts.unscopedReason.trim()) {
        throw new Error("TenantScopeViolation: unscopedReason must be a non-empty string");
      }
      return;
    }

    const pipeline = this.pipeline();
    const firstStage = pipeline[0];
    if (!firstStage || !firstStage.$match || !hasTenantKey(firstStage.$match)) {
      throw new Error(
        `TenantScopeViolation: ${this.model().modelName}.aggregate() must start with $match containing organizationId`,
      );
    }
  });

  // Explicit opt-out for pre-tenant / cross-tenant authorized flows (R-01)
  schema.statics.unscoped = function unscoped(reason) {
    if (typeof reason !== "string" || !reason.trim()) {
      throw new Error("TenantScopeViolation: Model.unscoped(reason) requires a reason");
    }
    const Model = this;
    const opts = { unscopedReason: reason.trim() };

    return {
      find: (filter = {}, projection, queryOpts = {}) =>
        Model.find(filter, projection, { ...queryOpts, ...opts }),
      findOne: (filter = {}, projection, queryOpts = {}) =>
        Model.findOne(filter, projection, { ...queryOpts, ...opts }),
      findById: (id, projection, queryOpts = {}) =>
        Model.findOne({ _id: id }, projection, { ...queryOpts, ...opts }),
      countDocuments: (filter = {}, queryOpts = {}) =>
        Model.countDocuments(filter, { ...queryOpts, ...opts }),
      exists: (filter = {}) => Model.exists(filter).setOptions(opts),
      findOneAndUpdate: (filter, update, queryOpts = {}) =>
        Model.findOneAndUpdate(filter, update, { ...queryOpts, ...opts }),
      updateOne: (filter, update, queryOpts = {}) =>
        Model.updateOne(filter, update, { ...queryOpts, ...opts }),
      updateMany: (filter, update, queryOpts = {}) =>
        Model.updateMany(filter, update, { ...queryOpts, ...opts }),
      deleteOne: (filter, queryOpts = {}) =>
        Model.deleteOne(filter, { ...queryOpts, ...opts }),
      aggregate: (pipeline = []) => Model.aggregate(pipeline).option(opts),
    };
  };

  // Tenant-bound helper ensuring organizationId is always injected
  schema.statics.forTenant = function forTenant(organizationId) {
    if (!organizationId) {
      throw new Error("TenantScopeViolation: forTenant() requires organizationId");
    }
    const Model = this;
    const orgId =
      organizationId instanceof mongoose.Types.ObjectId
        ? organizationId
        : new mongoose.Types.ObjectId(String(organizationId));

    const scoped = (filter = {}) => ({ ...filter, organizationId: orgId });

    return {
      find: (filter = {}, projection, queryOpts) =>
        Model.find(scoped(filter), projection, queryOpts),
      findOne: (filter = {}, projection, queryOpts) =>
        Model.findOne(scoped(filter), projection, queryOpts),
      findById: (id, projection, queryOpts) =>
        Model.findOne(scoped({ _id: id }), projection, queryOpts),
      countDocuments: (filter = {}, queryOpts) =>
        Model.countDocuments(scoped(filter), queryOpts),
      exists: (filter = {}) => Model.exists(scoped(filter)),
      create: (docs, createOpts) => {
        if (Array.isArray(docs)) {
          return Model.create(
            docs.map((d) => ({ ...d, organizationId: orgId })),
            createOpts,
          );
        }
        return Model.create({ ...docs, organizationId: orgId });
      },
      findOneAndUpdate: (filter, update, queryOpts) =>
        Model.findOneAndUpdate(scoped(filter), update, queryOpts),
      updateOne: (filter, update, queryOpts) =>
        Model.updateOne(scoped(filter), update, queryOpts),
      updateMany: (filter, update, queryOpts) =>
        Model.updateMany(scoped(filter), update, queryOpts),
      deleteOne: (filter, queryOpts) =>
        Model.deleteOne(scoped(filter), queryOpts),
      deleteMany: (filter, queryOpts) =>
        Model.deleteMany(scoped(filter), queryOpts),
      aggregate: (pipeline = []) =>
        Model.aggregate([{ $match: { organizationId: orgId } }, ...pipeline]),
    };
  };
};

export default tenantScopePlugin;
