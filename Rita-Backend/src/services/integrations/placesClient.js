import env from "../../config/env.js";

/**
 * Google Places Text Search HTTP adapter (Node.js native fetch).
 * Falls back cleanly when GOOGLE_PLACES_API_KEY is not configured.
 */
export const searchPlacesCompetitors = async ({
  query,
  fetchFn = globalThis.fetch,
}) => {
  if (!env.GOOGLE_PLACES_API_KEY) {
    throw new Error("GOOGLE_PLACES_API_KEY is not configured");
  }

  const res = await fetchFn(
    "https://places.googleapis.com/v1/places:searchText",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": env.GOOGLE_PLACES_API_KEY,
        "X-Goog-FieldMask":
          "places.id,places.displayName,places.rating,places.userRatingCount,places.priceLevel",
      },
      body: JSON.stringify({ textQuery: query, maxResultCount: 20 }),
      signal: AbortSignal.timeout(15000),
    },
  );

  if (!res.ok) {
    throw new Error(`Google Places API responded with HTTP ${res.status}`);
  }

  const json = await res.json();
  return (json.places || []).map((p) => ({
    name: p.displayName?.text || "Unknown",
    placeId: p.id || null,
    rating: typeof p.rating === "number" ? p.rating : null,
    reviewCount: typeof p.userRatingCount === "number" ? p.userRatingCount : 0,
    priceLevel: null,
  }));
};

export default searchPlacesCompetitors;
