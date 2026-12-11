const normalize = (value) => {
  if (value === null || value === undefined) return value;
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(normalize);
  if (typeof value === "object") {
    if (typeof value.toJSON === "function") {
      return normalize(value.toJSON());
    }
    const sorted = {};
    for (const key of Object.keys(value).sort()) {
      const v = value[key];
      if (v !== undefined) {
        sorted[key] = normalize(v);
      }
    }
    return sorted;
  }
  return value;
};

export const canonicalJson = (value) => JSON.stringify(normalize(value));

export default canonicalJson;
