/**
 * Portals such as opendata.swiss give one text per language where CKAN has a string:
 * `title: {de, en, fr, it}`. Every renderer expects a string, so the output had
 * `[object Object]`, and code calling string methods failed.
 */

const TEXT_KEYS = ["title", "name", "display_name", "notes", "description"];
const NESTED_KEYS = ["organization", "groups", "resources", "packages", "results"];
const LANGUAGE = /^[a-z]{2,3}([-_][a-z0-9]{1,8})*$/i;

function isLanguageMap(value: unknown): value is Record<string, string | null> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const entries = Object.entries(value);
  return entries.length > 0 && entries.every(([k, v]) => LANGUAGE.test(k) && (v === null || typeof v === "string"));
}

/**
 * Copy of a CKAN result (dataset, organization, group, resource, or a list or search of them)
 * with each multilingual text reduced to one string: English, else the first language with a
 * value. Detected from the value, not from the portal. Copies, because results are cached.
 */
export function localize<T>(result: T): T {
  if (Array.isArray(result)) return result.map((item) => localize(item)) as T;
  if (!result || typeof result !== "object") return result;

  const out = { ...result } as Record<string, unknown>;
  const isDataset = "num_resources" in out || Array.isArray(out.resources);
  for (const key of TEXT_KEYS) {
    const value = out[key];
    // On a dataset these two are schema fields, which ckan_package_show gives in every language.
    if (isDataset && (key === "description" || key === "display_name")) continue;
    if (isLanguageMap(value)) out[key] = value.en || Object.values(value).find(Boolean) || "";
  }
  for (const key of NESTED_KEYS) if (out[key]) out[key] = localize(out[key]);
  if (out.search_facets && typeof out.search_facets === "object") {
    out.search_facets = Object.fromEntries(Object.entries(out.search_facets as Record<string, any>).map(
      ([name, facet]) => [name, Array.isArray(facet?.items) ? { ...facet, items: localize(facet.items) } : facet]
    ));
  }
  return out as T;
}
