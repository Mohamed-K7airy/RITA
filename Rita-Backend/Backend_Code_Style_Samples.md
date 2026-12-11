# مرجع أسلوب كتابة الـ Backend

**المصدر:** مشروع Backend المرفوع في المحادثة.

**الغرض:** تجميع مقتطفات حقيقية من الملفات لتوضيح طريقة تنظيم وكتابة الكود. المقتطفات كما هي من المشروع، وقد تكون غير مكتملة لأنها عينات وليست ملفات قابلة للتشغيل بمفردها.

**تنبيه أمان:** تم استبعاد `.env` وأي ملفات اعتماديات أو ملفات ثنائية، ولم يتم تضمين `node_modules` أو `package-lock.json`.

## فهرس الأقسام
- Server و Config
- Controllers
- Models
- Routers
- Middleware
- Services
- Seed
- Utils

## Server و Config

### `server.js`
<text>بداية المقتطف: السطر 1 من الملف الأصلي.</text>

```javascript
import express from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import http from "http";
import httpStatusText from "./src/utils/httpStatusText.js";
import { connectDB } from "./src/config/db.js";

import routerUser from "./src/routers/RouterUser.js";
import routerCategories from "./src/routers/routerCategories.js";
import routerActivityLogs from "./src/routers/routerActivityLogs.js";
import routerMenuItems from "./src/routers/routerMenuItems.js";
import routerIngredients from "./src/routers/routerIngredients.js";
import routerSuppliers from "./src/routers/routerSuppliers.js";
import routerRecipes from "./src/routers/routerRecipes.js";
import routerOrders from "./src/routers/routerOrders.js";
import routerPayments from "./src/routers/routerPayments.js";
import routerInvoices from "./src/routers/routerInvoices.js";
import routerKitchen from "./src/routers/routerKitchen.js";
import routerExpenses from "./src/routers/routerExpenses.js";
import routerInventory from "./src/routers/routerInventory.js";
```

### `src/config/cloudinary.js`
<text>بداية المقتطف: السطر 1 من الملف الأصلي.</text>

```javascript

import {v2 as cloudinary} from 'cloudinary'

import dotenv from 'dotenv'
dotenv.config()

cloudinary.config({
    cloud_name:process.env.Cloud_name,
    api_key:process.env.API_key,
    api_secret:process.env.API_secret
})

export default cloudinary
```

### `src/config/db.js`
<text>بداية المقتطف: السطر 1 من الملف الأصلي.</text>

```javascript
import mongoose from 'mongoose'

import dotenv from 'dotenv'
dotenv.config()

export const connectDB=async()=>{

    await mongoose.connect(process.env.MONGO_URL).then(()=>{
        console.log('server connection DB')
    }).catch(err => console.log(err));
}
```

## Controllers

### `src/controllers/controllerActivityLogs.js`
<text>بداية المقتطف: السطر 7 من الملف الأصلي.</text>

```javascript
const getLogs = asyncWrapper(async (req, res) => {
  const { page, limit, skip } = getPagination(req.query, 30);
  const { user, action, entity, entityId } = req.query;
  const filter = {};

  if (user) { assertId(user, "user id"); filter.user = user; }
  if (action) filter.action = new RegExp(`^${escapeRegex(action)}`); 
  if (entity) filter.entity = entity;
  if (entityId) filter.entityId = entityId;
  if (req.query.from || req.query.to) {
    const { from, to } = parseDateRange(req.query);
    filter.createdAt = { $gte: from, $lte: to };
  }

  const [logs, total] = await Promise.all([
    ActivityLog.find(filter).populate("user", "firstName lastName role").sort({ createdAt: -1 }).skip(skip).limit(limit),
    ActivityLog.countDocuments(filter),
  ]);
  send(res, { logs, ...pageMeta(page, limit, total) });
});
```

### `src/controllers/controllerCategories.js`
<text>بداية المقتطف: السطر 13 من الملف الأصلي.</text>

```javascript
const getCategories = asyncWrapper(async (req, res) => {
  const filter = req.query.active === "true" ? { isActive: true } : {};
  const data = await Category.find(filter).sort({ sortOrder: 1, name: 1 });
  send(res, data);
});

const createCategory = asyncWrapper(async (req, res, next) => {
  const data = pick(req.body, FIELDS);
  if (await Category.exists({ name: data.name }))
    return next(fail("Category already exists", 409));

  const category = await Category.create(data);
  await logActivity({
    req,
    action: ACTIONS.CATEGORY_CHANGE,
    entity: "Category",
    entityId: category._id,
    details: { op: "create", name: category.name },
  });
  send(res, category, 201);
```

### `src/controllers/controllerDashboard.js`
<text>بداية المقتطف: السطر 1 من الملف الأصلي.</text>

```javascript
import asyncWrapper from "../middleware/asyncWrapper.js";
import { getSettings } from "../services/settingsService.js";
import { getOverview, getLowStock } from "../services/reportService.js";
import { fail } from "../utils/fail.js";
import { send } from "../utils/respond.js";
import { parseDateRange } from "../utils/queryHelpers.js";
import { zonedDayRange } from "../utils/timezone.js";


const getDashboard = asyncWrapper(async (req, res, next) => {
  const { timezone } = await getSettings();

  let range;
  if (req.query.date) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(req.query.date))
      return next(fail("date must be YYYY-MM-DD", 400));
    range = zonedDayRange(req.query.date, timezone);
  } else {
    range = parseDateRange(req.query, 30);
  }
  if (range.from > range.to)
    return next(fail("'from' must be before 'to'", 400));

  send(res, await getOverview({ ...range, timezone }));
});

const getNotifications = asyncWrapper(async (_req, res) => {
  send(res, { lowStock: await getLowStock() });
});

export default { getDashboard, getNotifications };
```

### `src/controllers/controllerExpenses.js`
<text>بداية المقتطف: السطر 21 من الملف الأصلي.</text>

```javascript
const reject = async (req, next, message, code) => {
  await destroyFiles(req.uploadedFiles);
  return next(fail(message, code));
};

const buildFilter = (query) => {
  const filter = {};
  if (query.category) filter.category = query.category;
  if (query.createdBy) {
    assertId(query.createdBy, "user id");
    filter.createdBy = query.createdBy;
  }
  if (query.search)
    filter.description = new RegExp(escapeRegex(query.search), "i");
  if (query.from || query.to) {
    const { from, to } = parseDateRange(query);
    filter.date = { $gte: from, $lte: to };
  }
  return filter;
};
```

### `src/controllers/controllerIngredients.js`
<text>بداية المقتطف: السطر 22 من الملف الأصلي.</text>

```javascript
const getIngredients = asyncWrapper(async (req, res) => {
  const filter = {};
  if (req.query.active === "true") filter.isActive = true;
  if (req.query.supplier) filter.supplier = req.query.supplier;
  if (req.query.search)
    filter.name = new RegExp(escapeRegex(req.query.search), "i");
  send(
    res,
    await Ingredient.find(filter)
      .populate("supplier", "name")
      .sort({ name: 1 }),
  );
});

const getIngredient = asyncWrapper(async (req, res, next) => {
  assertId(req.params.id);
  const ingredient = await Ingredient.findById(req.params.id).populate(
    "supplier",
    "name",
  );
```

### `src/controllers/controllerInventory.js`
<text>بداية المقتطف: السطر 27 من الملف الأصلي.</text>

```javascript
const getInventory = asyncWrapper(async (req, res) => {
  const filter = { isActive: true };
  if (req.query.search)
    filter.name = new RegExp(escapeRegex(req.query.search), "i");

  const [ingredients, balances] = await Promise.all([
    Ingredient.find(filter).populate("supplier", "name").sort({ name: 1 }),
    Inventory.find(),
  ]);
  const bal = new Map(balances.map((b) => [String(b.ingredient), b.quantity]));

  let items = ingredients.map((i) => {
    const quantity = round3(bal.get(String(i._id)) ?? 0);
    return {
      ...i.toJSON(),
      quantity,
      isLow: quantity <= i.minStock,
      stockValue: round2(Math.max(quantity, 0) * i.costPerUnit),
    };
  });
```

### `src/controllers/controllerInvoices.js`
<text>بداية المقتطف: السطر 17 من الملف الأصلي.</text>

```javascript
const getInvoices = asyncWrapper(async (req, res) => {
  const { page, limit, skip } = getPagination(req.query);
  const filter = { ...scope(req.currentUser) };
  if (req.query.status) filter.status = req.query.status;
  if (req.query.from || req.query.to) {
    const { from, to } = parseDateRange(req.query);
    filter.createdAt = { $gte: from, $lte: to };
  }
  if (req.query.search) {
    const rx = new RegExp(escapeRegex(req.query.search), "i");
    filter.$or = [{ invoiceNumber: rx }, { orderNumber: rx }];
  }

  const [invoices, total] = await Promise.all([
    Invoice.find(filter)
      .select("-lines")
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),
    Invoice.countDocuments(filter),
```

### `src/controllers/controllerKitchen.js`
<text>بداية المقتطف: السطر 10 من الملف الأصلي.</text>

```javascript
const getKitchenOrders = asyncWrapper(async (_req, res) => {
  const orders = await Order.find({
    status: { $in: ["new", "preparing", "ready"] },
  })
    .select(
      "orderNumber orderType status items.name items.quantity items.notes tableNumber notes createdAt preparingAt readyAt",
    )
    .sort({ createdAt: 1 });
  send(res, orders);
});

const updateKitchenStatus = asyncWrapper(async (req, res, next) => {
  const { status } = req.body;
  if (!KITCHEN_STATUSES.includes(status))
    return next(fail("Kitchen can only set: preparing or ready", 400));

  const order = await updateOrderStatus(
    req.params.id,
    status,
    req.currentUser,
```

### `src/controllers/controllerMenuItems.js`
<text>بداية المقتطف: السطر 24 من الملف الأصلي.</text>

```javascript
const reject = async (req, next, message, code) => {
  await destroyImage(req.uploadedImage);
  return next(fail(message, code));
};

const getMenuItems = asyncWrapper(async (req, res) => {
  const filter = { isArchived: false };
  if (req.query.category) filter.category = req.query.category;
  if (req.query.available === "true") filter.isAvailable = true;
  if (req.query.search)
    filter.name = new RegExp(escapeRegex(req.query.search), "i");

  const query = MenuItem.find(filter)
    .populate("category", "name")
    .sort({ sortOrder: 1, name: 1 });
  if (!canSeeCost(req)) query.select("-cost");
  send(res, await query);
});

const getMenuItem = asyncWrapper(async (req, res, next) => {
```

### `src/controllers/controllerOrders.js`
<text>بداية المقتطف: السطر 37 من الملف الأصلي.</text>

```javascript
const createOrder = asyncWrapper(async (req, res, next) => {
  const payload = pick(req.body, ORDER_FIELDS);
  if (
    payload.clientOperationId !== undefined &&
    (typeof payload.clientOperationId !== "string" ||
      payload.clientOperationId.length > 100)
  ) {
    return next(fail("Invalid clientOperationId", 400));
  }

  const { order, invoice, payment, duplicate } = await placeOrder(
    payload,
    req.currentUser,
  );

  if (!duplicate) {
    await logActivity({
      req,
      action: ACTIONS.ORDER_CREATE,
      entity: "Order",
```

### `src/controllers/controllerPayments.js`
<text>بداية المقتطف: السطر 22 من الملف الأصلي.</text>

```javascript
const pay = asyncWrapper(async (req, res) => {
  const body = pick(req.body, ["method", "amountTendered", "operationId"]);
  const { order, payment, invoice, duplicate } = await payExistingOrder(
    req.params.orderId,
    body,
    req.currentUser,
  );

  if (!duplicate) {
    await logActivity({
      req,
      action: ACTIONS.PAYMENT_CREATE,
      entity: "Order",
      entityId: order._id,
      details: {
        orderNumber: order.orderNumber,
        amount: payment.amount,
        method: payment.method,
      },
    });
```

### `src/controllers/controllerRecipes.js`
<text>بداية المقتطف: السطر 16 من الملف الأصلي.</text>

```javascript
const buildBreakdown = async (menuItem, recipe) => {
  const { lines, totalCost } = await calcRecipeLines(recipe.items);
  const profit = round2(menuItem.price - totalCost);
  return {
    menuItem: { _id: menuItem._id, name: menuItem.name, price: menuItem.price },
    notes: recipe.notes,
    items: lines,
    totalCost,
    profit,
    margin: menuItem.price ? round2((profit / menuItem.price) * 100) : 0,
  };
};

const getRecipes = asyncWrapper(async (_req, res) => {
  const [items, recipes] = await Promise.all([
    MenuItem.find({ isArchived: false })
      .populate("category", "name")
      .sort({ name: 1 }),
    Recipe.find().select("menuItem"),
  ]);
```

### `src/controllers/controllerSettings.js`
<text>بداية المقتطف: السطر 68 من الملف الأصلي.</text>

```javascript
const getSettingsHandler = asyncWrapper(async (_req, res) => {
  send(res, await getSettings());
});

const updateSettings = asyncWrapper(async (req, res, next) => {
  const body = { ...req.body };
  validate(body);

  const settings = await getSettings();
  const changed = [];

  for (const key of OBJECT_KEYS) {
    if (!body[key] || typeof body[key] !== "object") continue;
    for (const [k, v] of Object.entries(body[key])) {
      if (key === "restaurant" && k === "logo") continue;
      settings.set(`${key}.${k}`, v);
    }
    changed.push(key);
  }
  for (const key of VALUE_KEYS) {
```

### `src/controllers/controllerSuppliers.js`
<text>بداية المقتطف: السطر 10 من الملف الأصلي.</text>

```javascript
const getSuppliers = asyncWrapper(async (req, res) => {
  const filter = {};
  if (req.query.active === "true") filter.isActive = true;
  if (req.query.search)
    filter.name = new RegExp(escapeRegex(req.query.search), "i");
  send(res, await Supplier.find(filter).sort({ name: 1 }));
});

const getSupplier = asyncWrapper(async (req, res, next) => {
  assertId(req.params.id);
  const supplier = await Supplier.findById(req.params.id);
  if (!supplier) return next(fail("Supplier not found", 404));
  send(res, supplier);
});

const createSupplier = asyncWrapper(async (req, res, next) => {
  const data = pick(req.body, FIELDS);
  if (await Supplier.exists({ name: data.name }))
    return next(fail("Supplier already exists", 409));
  const supplier = await Supplier.create(data);
```

### `src/controllers/controllerSync.js`
<text>بداية المقتطف: السطر 31 من الملف الأصلي.</text>

```javascript
const runOperation = async (op, user) => {
  const p = op.payload || {};

  if (op.type === "create_order") {
    const { order, invoice, duplicate } = await placeOrder(
      {
        ...pick(p, ORDER_FIELDS),
        clientOperationId: op.operationId,
        origin: "offline_sync",
      },
      user,
    );
    return {
      orderId: order._id,
      orderNumber: order.orderNumber,
      invoiceId: invoice?._id,
      duplicate,
    };
  }
```

### `src/controllers/controllerUsers.js`
<text>بداية المقتطف: السطر 30 من الملف الأصلي.</text>

```javascript
const removeAvatar = async (avatar) => {
  if (!avatar?.public_id) return;
  try {
    await cloudinary.uploader.destroy(avatar.public_id);
  } catch (_) {}
};

const reject = async (req, next, message, code) => {
  await removeAvatar(req.uploadedImage);
  return next(fail(message, code));
};

const validPassword = (password) =>
  typeof password === "string" && password.length >= MIN_PASSWORD;

const pick = (obj, fields) =>
  fields.reduce((acc, f) => {
    if (obj[f] !== undefined) acc[f] = obj[f];
    return acc;
  }, {});
```

## Models

### `src/models/modelActivityLog.js`
<text>بداية المقتطف: السطر 1 من الملف الأصلي.</text>

```javascript
import mongoose from "mongoose";

const logSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    userRole: String,
    action: { type: String, required: true },
    entity: String,
    entityId: String,
    details: mongoose.Schema.Types.Mixed,
    ip: String,
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

logSchema.index({ createdAt: -1 });
logSchema.index({ user: 1, createdAt: -1 });
logSchema.index({ action: 1, createdAt: -1 });
logSchema.index({ entity: 1, entityId: 1 });
```

### `src/models/modelBlackList.js`
<text>بداية المقتطف: السطر 1 من الملف الأصلي.</text>

```javascript
import mongoose from "mongoose";

const tokenBlacklistSchema = new mongoose.Schema({
  token: {
    type: String,
    required: true,
    unique: true,
  },
  expiresAt: {
    type: Date,
    required: true,
  },
});

tokenBlacklistSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const TokenBlacklist = mongoose.model("TokenBlacklist", tokenBlacklistSchema);

```

### `src/models/modelCategory.js`
<text>بداية المقتطف: السطر 1 من الملف الأصلي.</text>

```javascript
import mongoose from "mongoose";


const categorySchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, "Name is required"],
      unique: true,
      trim: true,
      maxlength: 60,
    },
    description: { type: String, trim: true, maxlength: 200 },
    sortOrder: { type: Number, default: 0 },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true },
);

const Category=mongoose.model("Category", categorySchema);
export default Category
```

### `src/models/modelCounter.js`
<text>بداية المقتطف: السطر 1 من الملف الأصلي.</text>

```javascript
import mongoose from "mongoose";


const counterSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true },
  seq: { type: Number, default: 0 },
});

export default mongoose.model("Counter", counterSchema);
```

### `src/models/modelExpense.js`
<text>بداية المقتطف: السطر 1 من الملف الأصلي.</text>

```javascript
import mongoose from "mongoose";

const expenseSchema = new mongoose.Schema(
  {
    amount: { type: Number, required: [true, "Amount is required"], min: 0.01 },
    category: {
      type: String,
      required: [true, "Category is required"],
      trim: true,
    },
    description: { type: String, trim: true, maxlength: 500 },
    date: { type: Date, default: Date.now },
    receipts: [
      new mongoose.Schema(
        { url: String, public_id: String, resourceType: String },
        { _id: false },
      ),
    ],
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
  },
  { timestamps: true },
);

expenseSchema.index({ date: -1 });
expenseSchema.index({ category: 1, date: -1 });

export default mongoose.model("Expense", expenseSchema);
```

### `src/models/modelIngredient.js`
<text>بداية المقتطف: السطر 3 من الملف الأصلي.</text>

```javascript
export const UNITS = ["g", "kg", "ml", "l", "piece"];

const ingredientSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, "Name is required"],
      trim: true,
      unique: true,
      maxlength: 100,
    },

    unit: {
      type: String,
      enum: UNITS,
      required: [true, "Unit is required"],
    },
    costPerUnit: {
      type: Number,
      default: 0,
```

### `src/models/modelInventory.js`
<text>بداية المقتطف: السطر 1 من الملف الأصلي.</text>

```javascript
import mongoose from "mongoose";

const inventorySchema = new mongoose.Schema(
  {
    ingredient: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Ingredient",
      required: true,
      unique: true,
    },
    quantity: { type: Number, default: 0 },
  },
  { timestamps: true },
);

export default mongoose.model("Inventory", inventorySchema);
```

### `src/models/modelInventoryTransaction.js`
<text>بداية المقتطف: السطر 1 من الملف الأصلي.</text>

```javascript
import mongoose from "mongoose";

export const TX_TYPES = [
  "purchase",
  "consumption",
  "waste",
  "adjustment",
  "return",
];

const txSchema = new mongoose.Schema(
  {
    ingredient: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Ingredient",
      required: true,
    },
    type: { type: String, enum: TX_TYPES, required: true },
    quantity: { type: Number, required: true },
    balanceAfter: { type: Number, required: true },
    unitCost: Number,
    order: { type: mongoose.Schema.Types.ObjectId, ref: "Order" },
    supplier: { type: mongoose.Schema.Types.ObjectId, ref: "Supplier" },
    reason: { type: String, trim: true },
    note: { type: String, trim: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

txSchema.index({ ingredient: 1, createdAt: -1 });
txSchema.index({ type: 1, createdAt: -1 });
txSchema.index({ order: 1 });

export default mongoose.model("InventoryTransaction", txSchema);
```

### `src/models/modelInvoice.js`
<text>بداية المقتطف: السطر 1 من الملف الأصلي.</text>

```javascript
import mongoose from "mongoose";

const lineSchema = new mongoose.Schema(
  { name: String, price: Number, quantity: Number, total: Number },
  { _id: false },
);

const invoiceSchema = new mongoose.Schema(
  {
    invoiceNumber: { type: String, required: true, unique: true },
    order: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Order",
      required: true,
      unique: true,
    },
    orderNumber: String,
    orderType: String,
    lines: [lineSchema],
    subtotal: Number,
```

### `src/models/modelMenuItem.js`
<text>بداية المقتطف: السطر 1 من الملف الأصلي.</text>

```javascript
import mongoose from "mongoose";

const menuItemSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, "Name is required"],
      trim: true,
      maxlength: 100,
    },
    description: {
      type: String,
      trim: true,
      maxlength: 500,
    },
    category: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Category",
      required: [true, "Category is required"],
    },
```

### `src/models/modelOrder.js`
<text>بداية المقتطف: السطر 12 من الملف الأصلي.</text>

```javascript
export const PAYMENT_STATUSES = ["unpaid", "paid", "refunded"];

const orderItemSchema = new mongoose.Schema({
  menuItem: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "MenuItem",
    required: true,
  },
  name: { type: String, required: true },
  price: { type: Number, required: true, min: 0 },
  cost: { type: Number, default: 0, min: 0 },
  quantity: { type: Number, required: true, min: 1 },
  notes: { type: String, trim: true, maxlength: 200 },
});

const orderSchema = new mongoose.Schema(
  {
    orderNumber: { type: String, required: true, unique: true },
    orderType: { type: String, enum: ORDER_TYPES, required: true },
    status: { type: String, enum: ORDER_STATUSES, default: "new" },
```

### `src/models/modelOrderStatusHistory.js`
<text>بداية المقتطف: السطر 1 من الملف الأصلي.</text>

```javascript
import mongoose from "mongoose";
import { ORDER_STATUSES } from "./modelOrder.js";

const historySchema = new mongoose.Schema(
  {
    order: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Order",
      required: true,
    },
    from: { type: String, enum: [...ORDER_STATUSES, null], default: null },
    to: { type: String, enum: ORDER_STATUSES, required: true },
    changedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    note: { type: String, trim: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

historySchema.index({ order: 1, createdAt: 1 });

export default mongoose.model("OrderStatusHistory", historySchema);
```

### `src/models/modelPayment.js`
<text>بداية المقتطف: السطر 1 من الملف الأصلي.</text>

```javascript
import mongoose from "mongoose";

const paymentSchema = new mongoose.Schema(
  {
    order: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Order",
      required: true,
    },
    amount: { type: Number, required: true, min: 0 },
    method: { type: String, required: true },
    amountTendered: Number,
    change: { type: Number, default: 0 },
    status: {
      type: String,
      enum: ["completed", "refunded"],
      default: "completed",
    },
    operationId: { type: String, unique: true, sparse: true }, // idempotency
    receivedBy: {
```

### `src/models/modelRecipe.js`
<text>بداية المقتطف: السطر 1 من الملف الأصلي.</text>

```javascript
import mongoose from "mongoose";

const recipeItemSchema = new mongoose.Schema(
  {
    ingredient: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Ingredient",
      required: true,
    },
    quantity: { type: Number, required: true, min: 0.001 }, 
  },
  { _id: false },
);

const recipeSchema = new mongoose.Schema(
  {
    menuItem: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "MenuItem",
      required: true,
```

### `src/models/modelSettings.js`
<text>بداية المقتطف: السطر 2 من الملف الأصلي.</text>

```javascript
import { ORDER_TYPES } from "./modelOrder.js";

const orderTypeSchema = new mongoose.Schema(
  {
    key: { type: String, enum: ORDER_TYPES, required: true },
    label: String,
    enabled: { type: Boolean, default: true },

    requiredFields: { type: [String], default: [] },
  },
  { _id: false },
);

const paymentMethodSchema = new mongoose.Schema(
  {
    key: { type: String, required: true },
    label: String,
    enabled: { type: Boolean, default: true },
  },
  { _id: false },
```

### `src/models/modelSupplier.js`
<text>بداية المقتطف: السطر 1 من الملف الأصلي.</text>

```javascript
import mongoose from "mongoose";

const supplierSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, "Name is required"],
      trim: true,
      unique: true,
      maxlength: 100,
    },
    phone: { type: String, trim: true },
    email: { type: String, trim: true, lowercase: true },
    address: { type: String, trim: true },
    notes: { type: String, trim: true, maxlength: 500 },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true },
);

export default mongoose.model("Supplier", supplierSchema);
```

### `src/models/modelSyncOperation.js`
<text>بداية المقتطف: السطر 1 من الملف الأصلي.</text>

```javascript
import mongoose from "mongoose";

export const SYNC_STATUSES = [
  "pending",
  "done",
  "failed",
  "conflict",
  "dismissed",
];

const syncSchema = new mongoose.Schema(
  {
    operationId: { type: String, required: true, unique: true },
    type: { type: String, required: true }, 
    payload: mongoose.Schema.Types.Mixed,
    status: { type: String, enum: SYNC_STATUSES, default: "pending" },
    result: mongoose.Schema.Types.Mixed,
    error: String,
    attempts: { type: Number, default: 0 },
    clientCreatedAt: Date,
    processedAt: Date,

    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    resolvedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    resolutionNote: String,
  },
  { timestamps: true },
);

syncSchema.index({ status: 1, createdAt: -1 });
syncSchema.index({ user: 1, status: 1 });

export default mongoose.model("SyncOperation", syncSchema);
```

### `src/models/ModelUser.js`
<text>بداية المقتطف: السطر 2 من الملف الأصلي.</text>

```javascript
import userRole, { ROLE_VALUES } from "../utils/userRoles.js";

const userSchema = new mongoose.Schema(
  {
    firstName: {
      type: String,
      required: [true, "First name is required"],
      trim: true,
      maxlength: 50,
    },
    lastName: {
      type: String,
      required: [true, "Last name is required"],
      trim: true,
      maxlength: 50,
    },
    email: {
      type: String,
      required: [true, "Email is required"],
      unique: true,
```

## Routers

### `src/routers/routerActivityLogs.js`
<text>بداية المقتطف: السطر 1 من الملف الأصلي.</text>

```javascript
import express from "express";
import verifyToken from "../middleware/verifyToken.js";
import requirePermission from "../middleware/requirePermission.js";
import { PERMISSIONS as P } from "../utils/userRoles.js";

import controller from "../controllers/controllerActivityLogs.js";



const router = express.Router();
router.use(verifyToken, requirePermission(P.LOGS_VIEW));

router.get("/", controller.getLogs);
router.get("/actions", controller.getActionTypes); 
router.get("/:id", controller.getLog);

export default router;
```

### `src/routers/routerCategories.js`
<text>بداية المقتطف: السطر 1 من الملف الأصلي.</text>

```javascript
import express from "express";
import verifyToken from "../middleware/verifyToken.js";
import requirePermission from "../middleware/requirePermission.js";
import { PERMISSIONS as P } from "../utils/userRoles.js";
import controller from "../controllers/controllerCategories.js";

const router = express.Router();
router.use(verifyToken);

router.route("/")
  .get(controller.getCategories) 
  .post(requirePermission(P.MENU_MANAGE), controller.createCategory);

router.route("/:id")
  .patch(requirePermission(P.MENU_MANAGE), controller.updateCategory)
  .delete(requirePermission(P.MENU_MANAGE), controller.deleteCategory);

export default router;
```

### `src/routers/routerDashboard.js`
<text>بداية المقتطف: السطر 1 من الملف الأصلي.</text>

```javascript
import express from "express";
import verifyToken from "../middleware/verifyToken.js";
import requirePermission from "../middleware/requirePermission.js";
import { PERMISSIONS as P } from "../utils/userRoles.js";
import controller from "../controllers/controllerDashboard.js";

const router = express.Router();
router.use(verifyToken, requirePermission(P.DASHBOARD_VIEW));

router.get("/", controller.getDashboard);
router.get("/notifications", controller.getNotifications);

export default router;
```

### `src/routers/routerExpenses.js`
<text>بداية المقتطف: السطر 1 من الملف الأصلي.</text>

```javascript
import express from "express";
import verifyToken from "../middleware/verifyToken.js";
import requirePermission from "../middleware/requirePermission.js";
import { PERMISSIONS as P } from "../utils/userRoles.js";
import controller from "../controllers/controllerExpenses.js";
import receiptUpload, { uploadReceipts } from "../middleware/uploadReceipt.js";

const router = express.Router();
router.use(verifyToken, requirePermission(P.EXPENSES_MANAGE));

const receipts = [receiptUpload.array("receipts", 5), uploadReceipts];

router.route("/")
  .post(...receipts, controller.createExpense)
  .get(controller.getExpenses);

router.get("/summary", controller.getSummary); 

router.route("/:id")
  .get(controller.getExpense)
  .patch(...receipts, controller.updateExpense)
  .delete(controller.deleteExpense);

router.delete("/:id/receipts", controller.removeReceipt);

export default router;
```

### `src/routers/routerIngredients.js`
<text>بداية المقتطف: السطر 1 من الملف الأصلي.</text>

```javascript
import express from "express";
import verifyToken from "../middleware/verifyToken.js";
import requirePermission from "../middleware/requirePermission.js";
import { PERMISSIONS as P } from "../utils/userRoles.js";
import controller from "../controllers/controllerIngredients.js";

const router = express.Router();
router.use(verifyToken);

router
  .route("/")
  .get(
    requirePermission(P.INVENTORY_VIEW, P.MENU_MANAGE),
    controller.getIngredients,
  )
  .post(requirePermission(P.INVENTORY_MANAGE), controller.createIngredient);

router
  .route("/:id")
  .get(
    requirePermission(P.INVENTORY_VIEW, P.MENU_MANAGE),
    controller.getIngredient,
  )
  .patch(requirePermission(P.INVENTORY_MANAGE), controller.updateIngredient)
  .delete(requirePermission(P.INVENTORY_MANAGE), controller.deleteIngredient);

export default router;
```

### `src/routers/routerInventory.js`
<text>بداية المقتطف: السطر 1 من الملف الأصلي.</text>

```javascript
import express from "express";
import verifyToken from "../middleware/verifyToken.js";
import requirePermission from "../middleware/requirePermission.js";
import { PERMISSIONS as P } from "../utils/userRoles.js";
import controller from "../controllers/controllerInventory.js";

const router = express.Router();
router.use(verifyToken);

router.get("/", requirePermission(P.INVENTORY_VIEW), controller.getInventory);
router.get(
  "/transactions",
  requirePermission(P.INVENTORY_VIEW),
  controller.getTransactions,
);

router.post(
  "/purchases",
  requirePermission(P.INVENTORY_MANAGE),
  controller.addPurchase,
);
router.post(
  "/waste",
  requirePermission(P.INVENTORY_MANAGE),
  controller.recordWaste,
);
router.post(
  "/stocktake",
  requirePermission(P.INVENTORY_MANAGE),
  controller.stocktake,
);

export default router;
```

### `src/routers/routerInvoices.js`
<text>بداية المقتطف: السطر 1 من الملف الأصلي.</text>

```javascript
import express from "express";
import verifyToken from "../middleware/verifyToken.js";
import requirePermission from "../middleware/requirePermission.js";
import { PERMISSIONS as P } from "../utils/userRoles.js";
import controller from "../controllers/controllerInvoices.js";

const router = express.Router();
router.use(verifyToken, requirePermission(P.ORDERS_VIEW));

router.get("/", controller.getInvoices);
router.get("/order/:orderId", controller.getInvoiceByOrder); 
router.get("/:id", controller.getInvoice);

export default router;
```

### `src/routers/routerKitchen.js`
<text>بداية المقتطف: السطر 1 من الملف الأصلي.</text>

```javascript
import express from "express";
import verifyToken from "../middleware/verifyToken.js";
import requirePermission from "../middleware/requirePermission.js";
import { PERMISSIONS as P } from "../utils/userRoles.js";
import controller from "../controllers/controllerKitchen.js";

const router = express.Router();
router.use(verifyToken);

router.get(
  "/orders",
  requirePermission(P.KITCHEN_VIEW),
  controller.getKitchenOrders,
);
router.patch(
  "/orders/:id/status",
  requirePermission(P.KITCHEN_UPDATE),
  controller.updateKitchenStatus,
);

export default router;
```

### `src/routers/routerMenuItems.js`
<text>بداية المقتطف: السطر 1 من الملف الأصلي.</text>

```javascript
import express from "express";
import verifyToken from "../middleware/verifyToken.js";
import requirePermission from "../middleware/requirePermission.js";
import { PERMISSIONS as P } from "../utils/userRoles.js";
import controller from "../controllers/controllerMenuItems.js";
import upload, { uploadImage } from "../middleware/uploadCloudinary.js";

const router = express.Router();
router.use(verifyToken);

router.route("/")
  .get(controller.getMenuItems) 
  .post(requirePermission(P.MENU_MANAGE), upload.single("image"), uploadImage, controller.createMenuItem);


router.patch("/:id/availability", requirePermission(P.MENU_MANAGE, P.KITCHEN_UPDATE), controller.setAvailability);

router.route("/:id")
  .get(controller.getMenuItem)
  .patch(requirePermission(P.MENU_MANAGE), upload.single("image"), uploadImage, controller.updateMenuItem)
  .delete(requirePermission(P.MENU_MANAGE), controller.deleteMenuItem);

export default router;
```

### `src/routers/routerOrders.js`
<text>بداية المقتطف: السطر 1 من الملف الأصلي.</text>

```javascript
import express from "express";
import verifyToken from "../middleware/verifyToken.js";
import requirePermission from "../middleware/requirePermission.js";
import { PERMISSIONS as P } from "../utils/userRoles.js";
import controller from "../controllers/controllerOrders.js";

const router = express.Router();
router.use(verifyToken);

router
  .route("/")
  .post(requirePermission(P.POS_USE), controller.createOrder) 
  .get(requirePermission(P.ORDERS_VIEW), controller.getOrders);

router.get("/:id", requirePermission(P.ORDERS_VIEW), controller.getOrderById);
router.patch(
  "/:id/status",
  requirePermission(P.ORDERS_UPDATE_STATUS),
  controller.updateStatus,
);
router.post(
  "/:id/cancel",
  requirePermission(P.ORDERS_CANCEL),
  controller.cancel,
);

export default router;
```

### `src/routers/routerPayments.js`
<text>بداية المقتطف: السطر 1 من الملف الأصلي.</text>

```javascript
import express from "express";
import verifyToken from "../middleware/verifyToken.js";
import requirePermission from "../middleware/requirePermission.js";
import { PERMISSIONS as P } from "../utils/userRoles.js";
import controller from "../controllers/controllerPayments.js";

const router = express.Router();
router.use(verifyToken);

router.get("/", requirePermission(P.ORDERS_VIEW), controller.getPayments);
router.post("/orders/:orderId", requirePermission(P.POS_USE), controller.pay);
router.post(
  "/orders/:orderId/refund",
  requirePermission(P.ORDERS_CANCEL),
  controller.refund,
);

export default router;
```

### `src/routers/routerRecipes.js`
<text>بداية المقتطف: السطر 1 من الملف الأصلي.</text>

```javascript
import express from "express";
import verifyToken from "../middleware/verifyToken.js";
import requirePermission from "../middleware/requirePermission.js";
import { PERMISSIONS as P } from "../utils/userRoles.js";
import controller from "../controllers/controllerRecipes.js";

const router = express.Router();
router.use(verifyToken, requirePermission(P.MENU_MANAGE));

router.get("/", controller.getRecipes);

router
  .route("/:menuItemId")
  .get(controller.getRecipe)
  .put(controller.upsertRecipe)
  .delete(controller.deleteRecipe);

export default router;
```

### `src/routers/routerSettings.js`
<text>بداية المقتطف: السطر 1 من الملف الأصلي.</text>

```javascript
import express from "express";
import verifyToken from "../middleware/verifyToken.js";
import requirePermission from "../middleware/requirePermission.js";
import { PERMISSIONS as P } from "../utils/userRoles.js";
import controller from "../controllers/controllerSettings.js";
import upload, { uploadImage } from "../middleware/uploadCloudinary.js";

const router = express.Router();
router.use(verifyToken);

router.route("/")
  .get(controller.getSettings) 
  .patch(requirePermission(P.SETTINGS_MANAGE), controller.updateSettings);

router.get("/roles", requirePermission(P.SETTINGS_MANAGE), controller.getRoles);
router.patch("/logo", requirePermission(P.SETTINGS_MANAGE), upload.single("logo"), uploadImage, controller.updateLogo);

export default router;
```

### `src/routers/routerSuppliers.js`
<text>بداية المقتطف: السطر 1 من الملف الأصلي.</text>

```javascript
import express from "express";
import verifyToken from "../middleware/verifyToken.js";
import requirePermission from "../middleware/requirePermission.js";
import { PERMISSIONS as P } from "../utils/userRoles.js";
import controller from "../controllers/controllerSuppliers.js";

const router = express.Router();
router.use(verifyToken);

router
  .route("/")
  .get(requirePermission(P.INVENTORY_VIEW), controller.getSuppliers)
  .post(requirePermission(P.INVENTORY_MANAGE), controller.createSupplier);

router
  .route("/:id")
  .get(requirePermission(P.INVENTORY_VIEW), controller.getSupplier)
  .patch(requirePermission(P.INVENTORY_MANAGE), controller.updateSupplier)
  .delete(requirePermission(P.INVENTORY_MANAGE), controller.deactivateSupplier);

export default router;
```

### `src/routers/routerSync.js`
<text>بداية المقتطف: السطر 1 من الملف الأصلي.</text>

```javascript
import express from "express";
import verifyToken from "../middleware/verifyToken.js";
import requirePermission from "../middleware/requirePermission.js";
import { PERMISSIONS as P } from "../utils/userRoles.js";
import controller from "../controllers/controllerSync.js";

const router = express.Router();
router.use(verifyToken);


router.post("/push", requirePermission(P.POS_USE), controller.push);
router.get("/status", requirePermission(P.POS_USE), controller.getStatus);
router.get("/operations", requirePermission(P.POS_USE), controller.getOperations);
router.post("/operations/:operationId/retry", requirePermission(P.POS_USE), controller.retry);
router.post("/operations/:operationId/dismiss", requirePermission(P.ORDERS_CANCEL), controller.dismiss);

export default router;
```

### `src/routers/RouterUser.js`
<text>بداية المقتطف: السطر 1 من الملف الأصلي.</text>

```javascript
import rateLimit from "express-rate-limit";
import express from "express";
import verifyToken from "../middleware/verifyToken.js";
import allowedToken from "../middleware/allowedToken.js";
import userRole from "../utils/userRoles.js";

import upload, { uploadImage } from "../middleware/uploadCloudinary.js";
import controllerUsers from "../controllers/controllerUsers.js";

const router = express.Router();

const loginLimit = rateLimit({
  windowMs: 5 * 60 * 1000,
  max: 10,
  message: {
    status: "error",
    message: "too many login attempts, try again later",
  },
});
```

## Middleware

### `src/middleware/allowedToken.js`
<text>بداية المقتطف: السطر 1 من الملف الأصلي.</text>

```javascript
import AppError from "../utils/AppError.js"
import httpStatusText from "../utils/httpStatusText.js"

export default (...role)=>{
    return (req,res,next)=>{
        if(!role.includes(req.currentUser.role)){
                return next(AppError.create('this role is not authorized',401,httpStatusText.FAIL))
            }
            next()
    }
}
```

### `src/middleware/asyncWrapper.js`
<text>بداية المقتطف: السطر 1 من الملف الأصلي.</text>

```javascript

export default (asyncFn)=>{
    return (req,res,next)=>{
        asyncFn(req,res,next).catch((err)=>{
            next(err)
        })
    }
}
```

### `src/middleware/dbGuard.js`
<text>بداية المقتطف: السطر 1 من الملف الأصلي.</text>

```javascript
import mongoose from "mongoose";

export default function dbGuard(_req, res, next) {
  if (mongoose.connection.readyState !== 1) {
    return res.status(503).json({
      status: "error",
      message: "Database unavailable. Please try again shortly.",
    });
  }

  next();
}
```

### `src/middleware/requirePermission.js`
<text>بداية المقتطف: السطر 1 من الملف الأصلي.</text>

```javascript
import { hasPermission } from "../utils/userRoles.js";
import { fail } from "../utils/fail.js";


const requirePermission =
  (...permissions) =>
  (req, _res, next) => {
    const role = req.currentUser?.role;
    if (!permissions.some((p) => hasPermission(role, p))) {
      return next(fail("You do not have permission to perform this action", 403));
    }
    next();
  };

export default requirePermission;
```

### `src/middleware/uploadCloudinary.js`
<text>بداية المقتطف: السطر 4 من الملف الأصلي.</text>

```javascript
const storage = multer.memoryStorage();

const upload = multer({
  storage,
  limits: {
    fileSize: 4 * 1024 * 1024,
  },
});

export const uploadImage = async (req, res, next) => {
  try {
    if (!req.file) return next();

    const result = await new Promise((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        {
          folder: "matjari",
          resource_type: "image",
          transformation: [
            { width: 500, height: 500, crop: "limit" },
```

### `src/middleware/uploadReceipt.js`
<text>بداية المقتطف: السطر 5 من الملف الأصلي.</text>

```javascript
const ALLOWED = ["image/jpeg", "image/png", "image/webp", "application/pdf"];


const receiptUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024, files: 5 },
  fileFilter: (_req, file, cb) =>
    ALLOWED.includes(file.mimetype)
      ? cb(null, true)
      : cb(fail("Only JPG, PNG, WEBP or PDF files are allowed", 400)),
});

const uploadOne = (file) =>
  new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      { folder: "matjari/receipts", resource_type: "auto" },
      (error, result) => (error ? reject(error) : resolve(result)),
    );
    stream.end(file.buffer);
  });
```

### `src/middleware/verifyToken.js`
<text>بداية المقتطف: السطر 6 من الملف الأصلي.</text>

```javascript
const verifyToken = async (req, res, next) => {
  const token = req.cookies?.token;

  if (!token) {
    return next(
      AppError.create("Authentication required", 401, httpStatusText.ERROR),
    );
  }
  const tokenBlackList = await TokenBlacklist.findOne({ token });
  if (tokenBlackList) {
    return next(
      AppError.create(
        "token has been revoked, please login again",
        401,
        httpStatusText.ERROR,
      ),
    );
  }

  try {
```

## Services

### `src/services/costService.js`
<text>بداية المقتطف: السطر 7 من الملف الأصلي.</text>

```javascript
export const calcRecipeLines = async (items, session) => {
  const ids = items.map((i) => i.ingredient);
  const ingredients = await Ingredient.find({ _id: { $in: ids } }).session(
    session || null,
  );
  const map = new Map(ingredients.map((i) => [String(i._id), i]));

  const lines = items.map((i) => {
    const ing = map.get(String(i.ingredient));
    if (!ing) throw fail("Ingredient not found in recipe", 404);
    return {
      ingredient: ing._id,
      name: ing.name,
      unit: ing.unit,
      quantity: i.quantity,
      unitCost: ing.costPerUnit,
      lineCost: round4(i.quantity * ing.costPerUnit),
    };
  });
```

### `src/services/inventoryService.js`
<text>بداية المقتطف: السطر 10 من الملف الأصلي.</text>

```javascript
export const applyStockChange = async ({
  ingredient,
  type,
  quantity,
  unitCost,
  order,
  supplier,
  reason,
  note,
  user,
  session,
}) => {
  const qty = round3(quantity);
  const inv = await Inventory.findOneAndUpdate(
    { ingredient },
    { $inc: { quantity: qty } },
    { new: true, upsert: true, setDefaultsOnInsert: true, session },
  );
  const [tx] = await InventoryTransaction.create(
    [
```

### `src/services/orderService.js`
<text>بداية المقتطف: السطر 43 من الملف الأصلي.</text>

```javascript
export const broadcastOrder = (order, event = "order:updated") =>
  emit(["kitchen", "orders", "dashboard"], event, order.toJSON());

export const ownOnly = (user) =>
  user.role === userRole.CASHIER ? { createdBy: user.id } : {};

const nextSequence = async (key, session) =>
  (
    await Counter.findOneAndUpdate(
      { key },
      { $inc: { seq: 1 } },
      { new: true, upsert: true, session },
    )
  ).seq;

const generateOrderNumber = async (settings, session) => {
  const day = new Date()
    .toLocaleDateString("en-CA", { timeZone: settings.timezone })
    .replaceAll("-", "")
    .slice(2);
```

### `src/services/reportService.js`
<text>بداية المقتطف: السطر 70 من الملف الأصلي.</text>

```javascript
export const getLowStock = async () => {
  const [ingredients, balances] = await Promise.all([
    Ingredient.find({ isActive: true }),
    Inventory.find(),
  ]);
  const bal = new Map(balances.map((b) => [String(b.ingredient), b.quantity]));
  return ingredients
    .map((i) => ({
      _id: i._id,
      name: i.name,
      unit: i.unit,
      minStock: i.minStock,
      quantity: bal.get(String(i._id)) ?? 0,
    }))
    .filter((i) => i.quantity <= i.minStock);
};

export const getOverview = async ({ from, to, timezone }) => {
  const span = to.getTime() - from.getTime();
  const prevFrom = new Date(from.getTime() - span);
```

### `src/services/settingsService.js`
<text>بداية المقتطف: السطر 1 من الملف الأصلي.</text>

```javascript
import Settings from "../models/modelSettings.js";

export const getSettings = (session) =>
  Settings.findOneAndUpdate(
    { key: "main" },
    { $setOnInsert: { key: "main" } },
    { new: true, upsert: true, setDefaultsOnInsert: true, session },
  );
```

## Seed

### `src/seed/seedCategories.js`
<text>بداية المقتطف: السطر 5 من الملف الأصلي.</text>

```javascript
const categories = [
  {
    name: "Burgers",
    description: "Delicious burgers and sandwiches",
    sortOrder: 1,
    isActive: true,
  },
  {
    name: "Pizza",
    description: "Freshly baked pizzas",
    sortOrder: 2,
    isActive: true,
  },
  {
    name: "Drinks",
    description: "Cold and refreshing drinks",
    sortOrder: 3,
    isActive: true,
  },
  {
```

### `src/seed/seedIngredients.js`
<text>بداية المقتطف: السطر 6 من الملف الأصلي.</text>

```javascript
const ingredients = [
    { name: "Eggs", unit: "piece", costPerUnit: 6, minStock: 30 },
  // Meat & Chicken
  { name: "Beef", unit: "g", costPerUnit: 0.45, minStock: 5000 },
  { name: "Chicken Breast", unit: "g", costPerUnit: 0.25, minStock: 4000 },
  { name: "Chicken Fillet", unit: "g", costPerUnit: 0.28, minStock: 3000 },

  // Bakery
  { name: "Burger Bun", unit: "piece", costPerUnit: 8, minStock: 30 },
  { name: "Pizza Dough", unit: "g", costPerUnit: 0.08, minStock: 5000 },
  { name: "Brownie Base", unit: "g", costPerUnit: 0.12, minStock: 1000 },

  // Dairy
  { name: "Mozzarella Cheese", unit: "g", costPerUnit: 0.35, minStock: 2000 },
  { name: "Cheddar Cheese", unit: "g", costPerUnit: 0.4, minStock: 1000 },
  { name: "Milk", unit: "ml", costPerUnit: 0.06, minStock: 3000 },
  { name: "Cream Cheese", unit: "g", costPerUnit: 0.3, minStock: 1000 },
  { name: "Butter", unit: "g", costPerUnit: 0.25, minStock: 1000 },
  { name: "Ice Cream Mix", unit: "ml", costPerUnit: 0.12, minStock: 2000 },
```

### `src/seed/seedMenuItems.js`
<text>بداية المقتطف: السطر 6 من الملف الأصلي.</text>

```javascript
const menuItems = [
  // Burgers (5)
  {
    name: "Classic Burger",
    description: "Beef patty with lettuce, tomato and cheese",
    categoryName: "Burgers",
    price: 150,
    cost: 85,
    sortOrder: 1,
  },
  {
    name: "Double Cheeseburger",
    description: "Double beef patty with extra cheese",
    categoryName: "Burgers",
    price: 220,
    cost: 125,
    sortOrder: 2,
  },
  {
    name: "Chicken Burger",
```

### `src/seed/seedRecipes.js`
<text>بداية المقتطف: السطر 8 من الملف الأصلي.</text>

```javascript
const recipes = [
  // BURGERS
  {
    menuItemName: "Classic Burger",
    items: [
      ["Beef", 150],
      ["Burger Bun", 1],
      ["Lettuce", 20],
      ["Tomato", 30],
      ["Cheddar Cheese", 20],
      ["Mayonnaise", 15],
    ],
  },
  {
    menuItemName: "Double Cheeseburger",
    items: [
      ["Beef", 300],
      ["Burger Bun", 1],
      ["Cheddar Cheese", 40],
      ["Lettuce", 20],
```

## Utils

### `src/utils/AppError.js`
<text>بداية المقتطف: السطر 1 من الملف الأصلي.</text>

```javascript
class AppError extends Error{
    constructor(){
        super()
    }
    create(message,statusCode,statusText){
          this.message=message,
          this.statusCode=statusCode,
          this.statusText=statusText

          return this
    }
}

export default new AppError;
```

### `src/utils/cloudinaryHelpers.js`
<text>بداية المقتطف: السطر 1 من الملف الأصلي.</text>

```javascript
import cloudinary from "../config/cloudinary.js";


export const destroyImage = async (image) => {
  if (!image?.public_id) return;
  try {
    await cloudinary.uploader.destroy(image.public_id);
  } catch (_) {}
};
```

### `src/utils/fail.js`
<text>بداية المقتطف: السطر 1 من الملف الأصلي.</text>

```javascript

import AppError from "./AppError.js";
import httpStatusText from "./httpStatusText.js";

export const fail = (message, code = 400) =>
  AppError.create(message, code, httpStatusText.ERROR);

export default fail;
```

### `src/utils/generatJwt.js`
<text>بداية المقتطف: السطر 1 من الملف الأصلي.</text>

```javascript
import jwt from "jsonwebtoken";

export default async (payload) => {
  const token = await jwt.sign(payload, process.env.SECRET_KEY, {
    expiresIn: "7d",
  });
  return token;
};
```

### `src/utils/httpStatusText.js`
<text>بداية المقتطف: السطر 1 من الملف الأصلي.</text>

```javascript
const httpStatusText={
    SUCCESS:'success',
    FAIL:'fail',
    ERROR:'error'
}
export default httpStatusText;
```

### `src/utils/logActivity.js`
<text>بداية المقتطف: السطر 3 من الملف الأصلي.</text>

```javascript
export const ACTIONS = Object.freeze({
  ORDER_CREATE: "order.create",
  ORDER_STATUS: "order.status",
  ORDER_CANCEL: "order.cancel",
  PAYMENT_CREATE: "payment.create",
  PAYMENT_REFUND: "payment.refund",
  INVENTORY_PURCHASE: "inventory.purchase",
  INVENTORY_WASTE: "inventory.waste",
  INVENTORY_STOCKTAKE: "inventory.stocktake",
  EXPENSE_CREATE: "expense.create",
  EXPENSE_UPDATE: "expense.update",
  EXPENSE_DELETE: "expense.delete",
  MENU_CREATE: "menu.create",
  MENU_UPDATE: "menu.update",
  MENU_DELETE: "menu.delete",
  CATEGORY_CHANGE: "category.change",
  INGREDIENT_CHANGE: "ingredient.change",
  SUPPLIER_CHANGE: "supplier.change",
  RECIPE_CHANGE: "recipe.change",
  EMPLOYEE_CHANGE: "employee.change",
```

### `src/utils/money.js`
<text>بداية المقتطف: السطر 1 من الملف الأصلي.</text>

```javascript
const roundTo = (n, d) => {
  const f = 10 ** d;
  return Math.round((Number(n) + Number.EPSILON) * f) / f;
};

export const round2 = (n) => roundTo(n, 2);
export const round3 = (n) => roundTo(n, 3);
export const round4 = (n) => roundTo(n, 4);
```

### `src/utils/queryHelpers.js`
<text>بداية المقتطف: السطر 4 من الملف الأصلي.</text>

```javascript
export const getPagination = (query, defaultLimit = 20, maxLimit = 100) => {
  const page = Math.max(parseInt(query.page) || 1, 1);
  const limit = Math.min(
    Math.max(parseInt(query.limit) || defaultLimit, 1),
    maxLimit,
  );
  return { page, limit, skip: (page - 1) * limit };
};

export const pageMeta = (page, limit, total) => ({
  page,
  limit,
  total,
  pages: Math.ceil(total / limit),
});

export const escapeRegex = (s) =>
  String(s).trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export const assertId = (id, label = "id") => {
```

### `src/utils/respond.js`
<text>بداية المقتطف: السطر 1 من الملف الأصلي.</text>

```javascript

import httpStatusText from "./httpStatusText.js";

export const send = (res, data = null, code = 200) =>
  res.status(code).json({ status: httpStatusText.SUCCESS, data });
```

### `src/utils/socket.js`
<text>بداية المقتطف: السطر 62 من الملف الأصلي.</text>

```javascript
const parseCookies = (header = "") =>
  Object.fromEntries(
    header
      .split(";")
      .map((c) => c.trim().split("="))
      .filter(([k]) => k)
      .map(([k, ...v]) => [k, decodeURIComponent(v.join("="))]),
  );

export const initSocket = (httpServer) => {
  io = new Server(httpServer, {
    cors: { origin: process.env.CLIENT_URL, credentials: true },
  });

  
  io.use(async (socket, next) => {
    try {
      const token = parseCookies(socket.handshake.headers.cookie).token;
      if (!token) return next(new Error("unauthorized"));
      if (await TokenBlacklist.exists({ token })) {
```

### `src/utils/timezone.js`
<text>بداية المقتطف: السطر 2 من الملف الأصلي.</text>

```javascript
export const zonedDayRange = (ymd, timeZone) => {
  const guess = new Date(`${ymd}T00:00:00Z`);
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour12: false,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(guess);
  const get = (t) => Number(parts.find((p) => p.type === t).value);
  const asUTC = Date.UTC(
    get("year"),
    get("month") - 1,
    get("day"),
    get("hour") % 24,
    get("minute"),
    get("second"),
```

### `src/utils/userRoles.js`
<text>بداية المقتطف: السطر 2 من الملف الأصلي.</text>

```javascript
const userRole = Object.freeze({
  OWNER: "owner",
  MANAGER: "manager",
  CASHIER: "cashier",
  KITCHEN: "kitchen",
  INVENTORY: "inventory",
});

export const ROLE_VALUES = Object.values(userRole);


export const ROLE_LEVEL = Object.freeze({
  [userRole.OWNER]: 100,
  [userRole.MANAGER]: 50,
  [userRole.CASHIER]: 10,
  [userRole.KITCHEN]: 10,
  [userRole.INVENTORY]: 10,
});
```

### `src/utils/withTransaction.js`
<text>بداية المقتطف: السطر 1 من الملف الأصلي.</text>

```javascript
import mongoose from "mongoose";

export const runInTransaction = async (fn) => {
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await fn(session);
    });
    return result;
  } finally {
    await session.endSession();
  }
};
```
