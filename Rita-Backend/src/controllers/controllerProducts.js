import asyncWrapper from "../middleware/asyncWrapper.js";
import * as productService from "../services/productService.js";
import { ACTIONS, logActivity } from "../utils/logActivity.js";
import { send } from "../utils/respond.js";

// ─── Product Catalog Handlers ───

const listProducts = asyncWrapper(async (req, res) => {
  const data = await productService.listProducts(
    req.tenant.organizationId,
    req.business._id,
    req.query,
  );
  send(res, data);
});

const createProduct = asyncWrapper(async (req, res) => {
  const product = await productService.createProduct(
    req.tenant.organizationId,
    req.business._id,
    req.body,
  );

  await logActivity({
    req,
    action: ACTIONS.PRODUCT_CREATE,
    resource: { kind: "Product", id: product._id },
    changes: { after: { sku: product.sku, price: product.price } },
  });

  send(res, product, 201);
});

const getProduct = asyncWrapper(async (req, res) => {
  const product = await productService.getProduct(
    req.tenant.organizationId,
    req.business._id,
    req.params.id,
  );
  send(res, product);
});

const updateProduct = asyncWrapper(async (req, res) => {
  const product = await productService.updateProduct(
    req.tenant.organizationId,
    req.business._id,
    req.params.id,
    req.body,
  );

  await logActivity({
    req,
    action: ACTIONS.PRODUCT_UPDATE,
    resource: { kind: "Product", id: product._id },
    changes: { after: { sku: product.sku, price: product.price } },
  });

  send(res, product);
});

const deleteProduct = asyncWrapper(async (req, res) => {
  const result = await productService.softDeleteProduct(
    req.tenant.organizationId,
    req.business._id,
    req.params.id,
  );

  await logActivity({
    req,
    action: ACTIONS.PRODUCT_DELETE,
    resource: { kind: "Product", id: result.deletedProductId },
  });

  send(res, result);
});

export default {
  listProducts,
  createProduct,
  getProduct,
  updateProduct,
  deleteProduct,
};
