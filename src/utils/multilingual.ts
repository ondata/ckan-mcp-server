/**
 * Portals such as opendata.swiss give one text per language where CKAN has a string:
 * `title: {de, en, fr, it}`. Every renderer expects a string, so the output had
 * `[object Object]`, and code calling string methods failed.
 */

const TEXT_KEYS = ["title", "name", "display_name", "notes", "description"];
const NESTED_KEYS = ["organization", "groups", "resources", "packages", "results"];
const LANGUAGE = /^[a-z]{2,3}([-_][a-z0-9]{1,8})*$/i;
/** Languages left out by `localize`, kept on its result: a symbol survives a spread and never reaches the JSON. */
const LANGUAGES = Symbol("languages");

function isLanguageMap(value: unknown): value is Record<string, string | null> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const entries = Object.entries(value);
  return entries.length > 0 && entries.every(([k, v]) => LANGUAGE.test(k) && (v === null || typeof v === "string"));
}

function reduce(value: unknown, pick: (texts: Record<string, string | null>) => string, languages: Set<string>): unknown {
  if (Array.isArray(value)) return value.map((item) => reduce(item, pick, languages));
  if (!value || typeof value !== "object") return value;

  const out = { ...value } as Record<string, unknown>;
  const isDataset = "num_resources" in out || Array.isArray(out.resources);
  for (const key of TEXT_KEYS) {
    const texts = out[key];
    // On a dataset these two are schema fields, which ckan_package_show gives in every language.
    if (isDataset && (key === "description" || key === "display_name")) continue;
    if (!isLanguageMap(texts)) continue;
    out[key] = pick(texts);
    const filled = Object.keys(texts).filter((language) => texts[language]);
    if (filled.some((language) => texts[language] !== out[key])) filled.forEach((language) => languages.add(language));
  }
  for (const key of NESTED_KEYS) if (out[key]) out[key] = reduce(out[key], pick, languages);
  if (out.search_facets && typeof out.search_facets === "object") {
    out.search_facets = Object.fromEntries(Object.entries(out.search_facets as Record<string, any>).map(
      ([name, facet]) => [name, Array.isArray(facet?.items) ? { ...facet, items: reduce(facet.items, pick, languages) } : facet]
    ));
  }
  return out;
}

/**
 * Copy of a CKAN result (dataset, organization, group, resource, or a list or search of them)
 * with each multilingual text reduced to one string: English, else the first language with a
 * value. Detected from the value, not from the portal. Copies, because results are cached.
 * Pass the output built from it through `noteLanguages`, which says what was left out.
 */
export function localize<T>(result: T): T {
  const languages = new Set<string>();
  const out = reduce(result, (texts) => texts.en || Object.values(texts).find(Boolean) || "", languages);
  if (languages.size > 0) (out as Record<symbol, unknown>)[LANGUAGES] = [...languages].sort();
  return out as T;
}

/** Copy with every language of each text in one string: for matching a query, not for display. */
export function joinLanguages<T>(result: T): T {
  return reduce(result, (texts) => [...new Set(Object.values(texts).filter(Boolean))].join(" "), new Set()) as T;
}

/**
 * Say in a tool output that `localized` had texts in more languages: `_note` in a JSON
 * payload, a line under the title in Markdown (the character limit cuts the end).
 */
export function noteLanguages<O extends string | object>(output: O, localized: unknown): O {
  const languages = (localized as Record<symbol, string[]> | null | undefined)?.[LANGUAGES];
  if (!languages) return output;
  const note = `Texts exist in several languages (${languages.join(", ")}) and one is shown, English when available. The portal's API has all of them.`;
  if (typeof output === "string") return output.replace("\n\n", () => `\n\n> **Note**: ${note}\n\n`) as O;
  const { _note } = output as { _note?: string };
  return { ...(output as object), _note: _note ? `${_note} ${note}` : note } as O;
}
