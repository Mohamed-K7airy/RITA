import { Readable } from "stream";
import { parse as parseCsv } from "csv-parse";
import ExcelJS from "exceljs";
import Decimal from "decimal.js";
import { filterPii } from "../pii/piiFilter.js";

const D = (v) => new Decimal(String(v));

const HEADER_ALIASES = {
  orderId: ["order_id", "orderid", "order", "id", "رقم الطلب", "رقم_الطلب"],
  date: ["date", "order_date", "created_at", "timestamp", "التاريخ", "تاريخ الطلب"],
  amount: [
    "amount",
    "total",
    "revenue",
    "order_total",
    "net_amount",
    "price",
    "الإجمالي",
    "المبلغ",
  ],
  status: ["status", "order_status", "state", "الحالة"],
  sku: ["sku", "product_sku", "product", "item", "المنتج", "كود المنتج"],
  quantity: ["quantity", "qty", "units", "الكمية"],
};

const PII_COLUMN_PATTERNS = [
  /email/i,
  /phone/i,
  /mobile/i,
  /customer.?name/i,
  /full.?name/i,
  /address/i,
  /national.?id/i,
  /العميل/,
  /هاتف/,
  /موبايل/,
  /عنوان/,
  /بريد/,
];

const RETURNED_STATUSES = new Set([
  "returned",
  "return",
  "refunded",
  "rto",
  "rejected",
  "cancelled",
  "canceled",
  "مرتجع",
  "ملغي",
  "مرفوض",
]);

const normalizeHeader = (h) =>
  String(h || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "_");

const resolveColumnMap = (rawHeaders) => {
  const map = {};
  let piiColumnDetected = false;

  for (const raw of rawHeaders) {
    const str = String(raw || "").trim();
    if (PII_COLUMN_PATTERNS.some((rx) => rx.test(str))) {
      piiColumnDetected = true;
    }
    const norm = normalizeHeader(str);
    for (const [canonical, aliases] of Object.entries(HEADER_ALIASES)) {
      if (!map[canonical] && aliases.includes(norm)) {
        map[canonical] = str;
      }
    }
  }

  return { map, piiColumnDetected };
};

const parseAmount = (raw) => {
  if (raw === null || raw === undefined || raw === "") return null;
  const cleaned = String(raw)
    .trim()
    .replace(/,/g, "")
    .replace(/[^\d.-]/g, "");
  if (!cleaned || !/^-?\d+(?:\.\d+)?$/.test(cleaned)) return null;
  try {
    return D(cleaned);
  } catch {
    return null;
  }
};

const parseDate = (raw) => {
  if (!raw) return null;
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) return raw;
  const d = new Date(String(raw).trim());
  return Number.isNaN(d.getTime()) ? null : d;
};

/**
 * Stateful streaming accumulator: never retains raw sales rows or PII in memory.
 */
const createAccumulator = ({ currency = "USD" } = {}) => {
  let colMap = null;
  let piiDetected = false;
  let rowsRead = 0;
  let rowsRejected = 0;
  const warnings = new Set();

  let totalOrders = 0;
  let deliveredOrders = 0;
  let returnedOrders = 0;
  let totalGrossRevenue = D(0);
  let deliveredRevenue = D(0);
  let minDate = null;
  let maxDate = null;

  const monthlyMap = new Map(); // YYYY-MM -> { orders, returned, revenue }
  const skuMap = new Map(); // sku -> { orders, units, revenue }

  const initHeaders = (headers) => {
    const resolved = resolveColumnMap(headers);
    colMap = resolved.map;
    if (resolved.piiColumnDetected) {
      piiDetected = true;
      warnings.add(
        "PII columns detected in source file and excluded from aggregation",
      );
    }
    if (!colMap.amount) {
      warnings.add("Amount/total column not automatically detected");
    }
  };

  const ingestRow = (rowObj) => {
    if (!colMap) {
      initHeaders(Object.keys(rowObj));
    }
    rowsRead += 1;

    // Spot-check non-numeric fields for unexpected PII (first 50 rows)
    if (!piiDetected && rowsRead <= 50) {
      for (const val of Object.values(rowObj)) {
        if (typeof val === "string" && val.length >= 6) {
          if (filterPii(val).piiDetected) {
            piiDetected = true;
            warnings.add("PII pattern detected in row content and excluded");
            break;
          }
        }
      }
    }

    const amount = colMap.amount ? parseAmount(rowObj[colMap.amount]) : null;
    if (amount === null || amount.lt(0)) {
      rowsRejected += 1;
      return;
    }

    const rawStatus = colMap.status
      ? String(rowObj[colMap.status] || "").trim().toLowerCase()
      : "delivered";
    const isReturned = RETURNED_STATUSES.has(rawStatus);

    const rowDate = colMap.date ? parseDate(rowObj[colMap.date]) : null;
    if (rowDate) {
      if (!minDate || rowDate < minDate) minDate = rowDate;
      if (!maxDate || rowDate > maxDate) maxDate = rowDate;
    }

    totalOrders += 1;
    totalGrossRevenue = totalGrossRevenue.plus(amount);
    if (isReturned) {
      returnedOrders += 1;
    } else {
      deliveredOrders += 1;
      deliveredRevenue = deliveredRevenue.plus(amount);
    }

    if (rowDate) {
      const ym = rowDate.toISOString().slice(0, 7);
      const bucket = monthlyMap.get(ym) || {
        month: ym,
        orders: 0,
        returned: 0,
        revenue: D(0),
      };
      bucket.orders += 1;
      if (isReturned) bucket.returned += 1;
      else bucket.revenue = bucket.revenue.plus(amount);
      monthlyMap.set(ym, bucket);
    }

    if (colMap.sku && rowObj[colMap.sku]) {
      const sku = String(rowObj[colMap.sku]).trim().toUpperCase().slice(0, 64);
      const qtyRaw = colMap.quantity ? Number(rowObj[colMap.quantity]) : 1;
      const qty = Number.isFinite(qtyRaw) && qtyRaw > 0 ? Math.round(qtyRaw) : 1;
      const sBucket = skuMap.get(sku) || {
        sku,
        orders: 0,
        units: 0,
        revenue: D(0),
      };
      sBucket.orders += 1;
      sBucket.units += qty;
      if (!isReturned) sBucket.revenue = sBucket.revenue.plus(amount);
      skuMap.set(sku, sBucket);
    }
  };

  const finalize = () => {
    const aov =
      totalOrders > 0 ? totalGrossRevenue.div(totalOrders).toFixed(2) : "0.00";
    const returnRate =
      totalOrders > 0
        ? D(returnedOrders).div(totalOrders).toFixed(4)
        : "0.0000";

    const monthlySeries = Array.from(monthlyMap.values())
      .sort((a, b) => a.month.localeCompare(b.month))
      .map((m) => ({
        month: m.month,
        orders: m.orders,
        returned: m.returned,
        deliveredRevenue: m.revenue.toFixed(2),
      }));

    const topSkus = Array.from(skuMap.values())
      .sort((a, b) => b.revenue.comparedTo(a.revenue))
      .slice(0, 20)
      .map((s) => ({
        sku: s.sku,
        orders: s.orders,
        units: s.units,
        deliveredRevenue: s.revenue.toFixed(2),
      }));

    const derivedFacts = [];
    if (totalOrders > 0) {
      derivedFacts.push(
        {
          key: "avg_order_value",
          valueNumber: aov,
          unit: "currency",
          currency,
        },
        {
          key: "return_rate",
          valueNumber: returnRate,
          unit: "ratio",
        },
        {
          key: "analyzed_total_orders",
          valueNumber: String(totalOrders),
          unit: "count",
        },
      );
    }

    return {
      period: { from: minDate, to: maxDate },
      aggregates: {
        schemaVersion: "1.0",
        currency,
        totalOrders,
        deliveredOrders,
        returnedOrders,
        totalGrossRevenue: totalGrossRevenue.toFixed(2),
        deliveredRevenue: deliveredRevenue.toFixed(2),
        aov,
        returnRate,
        monthlySeries,
        topSkus,
      },
      qualityReport: {
        rowsRead,
        rowsRejected,
        warnings: Array.from(warnings),
      },
      piiDetected,
      derivedFacts,
    };
  };

  return { initHeaders, ingestRow, finalize };
};

export const analyzeCsvBuffer = async (buffer, options = {}) => {
  const acc = createAccumulator(options);

  await new Promise((resolve, reject) => {
    const parser = parseCsv({
      columns: true,
      bom: true,
      skip_empty_lines: true,
      trim: true,
      relax_column_count: true,
    });

    parser.on("data", (row) => acc.ingestRow(row));
    parser.on("error", reject);
    parser.on("end", resolve);

    Readable.from(buffer).pipe(parser);
  });

  return acc.finalize();
};

export const analyzeXlsxBuffer = async (buffer, options = {}) => {
  const acc = createAccumulator(options);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);

  const sheet = workbook.worksheets[0];
  if (!sheet) {
    throw new Error("Excel workbook contains no worksheets");
  }

  let headers = null;
  sheet.eachRow((row, rowNumber) => {
    const values = row.values.slice(1); // ExcelJS row.values is 1-indexed
    if (rowNumber === 1) {
      headers = values.map((v) => String(v ?? "").trim());
      acc.initHeaders(headers);
      return;
    }
    if (!headers) return;
    const obj = {};
    headers.forEach((h, idx) => {
      if (h) {
        const cellVal = values[idx];
        obj[h] =
          cellVal && typeof cellVal === "object" && "result" in cellVal
            ? cellVal.result
            : cellVal;
      }
    });
    acc.ingestRow(obj);
  });

  return acc.finalize();
};

export const analyzeSalesDataset = async ({ buffer, mimeType, currency = "USD" }) => {
  if (mimeType === "text/csv" || mimeType === "application/csv") {
    return analyzeCsvBuffer(buffer, { currency });
  }
  if (
    mimeType ===
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
  ) {
    return analyzeXlsxBuffer(buffer, { currency });
  }
  throw new Error(`Unsupported sales dataset mimeType: ${mimeType}`);
};
