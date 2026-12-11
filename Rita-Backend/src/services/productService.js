import Product from "../models/modelProduct.js";
import { toDecimal128 } from "../utils/money.js";
import { escapeRegex, getPagination, pageMeta } from "../utils/queryHelpers.js";
import { fail } from "../utils/fail.js";

const mapInventoryInput = (inv) => {
  if (inv === undefined) return undefined;
  if (inv === null) return null;
  const mapped = { ...inv, updatedAt: new Date() };
  if (
    inv.unitsPerStorageSlot !== undefined &&
    inv.unitsPerStorageSlot !== null
  ) {
    mapped.unitsPerStorageSlot = toDecimal128(inv.unitsPerStorageSlot);
  }
  return mapped;
};

export const createProduct = async (organizationId, businessId, payload) => {
  const normalizedSku = payload.sku.trim().toUpperCase();
  const exists = await Product.forTenant(organizationId).exists({
    businessId,
    sku: normalizedSku,
    isDeleted: false,
  });
  if (exists) {
    throw fail("A product with this SKU already exists in this business", 409);
  }

  const product = await Product.forTenant(organizationId).create({
    businessId,
    sku: normalizedSku,
    name: payload.name,
    category: payload.category ?? "",
    price: toDecimal128(payload.price),
    unitCost: toDecimal128(payload.unitCost),
    currency: payload.currency,
    expectedReturnRate:
      payload.expectedReturnRate !== undefined &&
      payload.expectedReturnRate !== null
        ? toDecimal128(payload.expectedReturnRate)
        : null,
    isActive: payload.isActive ?? true,
    inventory: mapInventoryInput(payload.inventory) ?? null,
    supplier: payload.supplier ?? null,
  });

  return product.toJSON();
};

export const listProducts = async (organizationId, businessId, query = {}) => {
  const { page, limit, skip } = getPagination(query, 20, 100);
  const filter = { businessId, isDeleted: false };

  if (query.active === "true") filter.isActive = true;
  if (query.active === "false") filter.isActive = false;
  if (query.category) filter.category = String(query.category).trim();
  if (query.search) {
    const rx = new RegExp(escapeRegex(query.search), "i");
    filter.$or = [{ "name.en": rx }, { "name.ar": rx }, { sku: rx }];
  }

  const [products, total] = await Promise.all([
    Product.forTenant(organizationId)
      .find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),
    Product.forTenant(organizationId).countDocuments(filter),
  ]);

  return {
    products: products.map((p) => p.toJSON()),
    ...pageMeta(page, limit, total),
  };
};

export const getProduct = async (organizationId, businessId, productId) => {
  const product = await Product.forTenant(organizationId).findOne({
    _id: productId,
    businessId,
    isDeleted: false,
  });
  if (!product) {
    throw fail("Product not found", 404);
  }
  return product.toJSON();
};

export const updateProduct = async (
  organizationId,
  businessId,
  productId,
  updates,
) => {
  const product = await Product.forTenant(organizationId).findOne({
    _id: productId,
    businessId,
    isDeleted: false,
  });
  if (!product) {
    throw fail("Product not found", 404);
  }

  if (updates.sku !== undefined) {
    const nextSku = updates.sku.trim().toUpperCase();
    if (nextSku !== product.sku) {
      const exists = await Product.forTenant(organizationId).exists({
        businessId,
        sku: nextSku,
        isDeleted: false,
        _id: { $ne: product._id },
      });
      if (exists) {
        throw fail(
          "A product with this SKU already exists in this business",
          409,
        );
      }
      product.sku = nextSku;
    }
  }

  if (updates.name !== undefined) product.name = updates.name;
  if (updates.category !== undefined) product.category = updates.category;
  if (updates.price !== undefined) product.price = toDecimal128(updates.price);
  if (updates.unitCost !== undefined) {
    product.unitCost = toDecimal128(updates.unitCost);
  }
  if (updates.currency !== undefined) product.currency = updates.currency;
  if (updates.expectedReturnRate !== undefined) {
    product.expectedReturnRate =
      updates.expectedReturnRate === null
        ? null
        : toDecimal128(updates.expectedReturnRate);
  }
  if (updates.isActive !== undefined) product.isActive = updates.isActive;
  if (updates.inventory !== undefined) {
    product.inventory = mapInventoryInput(updates.inventory);
  }
  if (updates.supplier !== undefined) product.supplier = updates.supplier;

  await product.save();
  return product.toJSON();
};

export const softDeleteProduct = async (
  organizationId,
  businessId,
  productId,
) => {
  const product = await Product.forTenant(organizationId).findOne({
    _id: productId,
    businessId,
    isDeleted: false,
  });
  if (!product) {
    throw fail("Product not found", 404);
  }

  product.isDeleted = true;
  product.deletedAt = new Date();
  product.isActive = false;
  await product.save();

  return {
    deletedProductId: String(product._id),
    deletedAt: product.deletedAt,
  };
};
