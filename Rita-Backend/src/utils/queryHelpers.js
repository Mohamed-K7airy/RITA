import mongoose from "mongoose";
import { fail } from "./fail.js";

export const getPagination = (query = {}, defaultLimit = 20, maxLimit = 100) => {
  const page = Math.max(Number.parseInt(query.page, 10) || 1, 1);
  const limit = Math.min(
    Math.max(Number.parseInt(query.limit, 10) || defaultLimit, 1),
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
  String(s)
    .trim()
    .replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export const assertId = (id, label = "id") => {
  if (!id || !mongoose.Types.ObjectId.isValid(String(id))) {
    throw fail(`Invalid ${label}`, 400);
  }
  return String(id);
};

export const pick = (obj, fields) =>
  fields.reduce((acc, field) => {
    if (obj && obj[field] !== undefined) {
      acc[field] = obj[field];
    }
    return acc;
  }, {});

export const parseDateRange = (query = {}, defaultDays = 30) => {
  const now = new Date();
  const to = query.to ? new Date(query.to) : now;
  const from = query.from
    ? new Date(query.from)
    : new Date(to.getTime() - defaultDays * 24 * 60 * 60 * 1000);

  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) {
    throw fail("Invalid date range", 400);
  }
  if (from > to) {
    throw fail("'from' must be before 'to'", 400);
  }
  return { from, to };
};
