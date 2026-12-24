/**
 * License of a dataset and of its resources.
 *
 * DCAT puts the license on the distribution (mandatory in DCAT-AP_IT and DCAT-AP.de), while
 * `license_id`/`license_title` on the dataset is a CKAN field that many portals leave empty.
 * Others (data.gov.ie) fill only that one, so both levels are read.
 */

import type { CkanPackage, CkanResource } from "../types.js";

/** Values that fill the field to say that the license is not known, as found on live portals. */
const UNDECLARED = /not[\s_-]?specified|no se especific|unknown|sconosciut|onbekend|unbekannt|inconnu/i;

function declared(value: unknown): string | null {
  const text = typeof value === "string" ? value.trim() : "";
  return text && !UNDECLARED.test(text) ? text : null;
}

/**
 * License declared on a resource. Portals use different fields: `license_id` (dati.gov.it,
 * data.overheid.nl), `license` (govdata.de, opendata.swiss), `license_type` (dcatapit).
 * `license_url` is the `license` field when it adds to the name: on dati.gov.it the two can
 * contradict each other, and the caller must see both.
 */
export function readResourceLicense(resource: CkanResource): { license: string | null; license_url?: string } {
  const uri = declared(resource.license);
  const license = declared(resource.license_id) ?? uri ?? declared(resource.license_type);
  return { license, ...(uri && uri !== license ? { license_url: uri } : {}) };
}

/**
 * Whether a license covers every resource, and the warning to show when it does not.
 */
export function licenseStatus(dataset: CkanPackage): { license_declared: boolean; warning: string | null } {
  const values = [dataset.license_title, dataset.license_id].filter((v) => typeof v === "string" && v.trim());
  // "notspecified" as id comes with a translated title: one of the two is enough to know.
  if (values.length > 0 && values.every((v) => declared(v))) return { license_declared: true, warning: null };

  const resources = Array.isArray(dataset.resources) ? dataset.resources : [];
  const uncovered = resources.filter((r) => !readResourceLicense(r).license).length;
  if (resources.length > 0 && uncovered === 0) return { license_declared: true, warning: null };

  const subject = uncovered < resources.length
    ? `${uncovered} of ${resources.length} resources declare no license, and neither does the dataset.`
    : "The portal declares no license for this dataset or its resources.";
  return { license_declared: false, warning: `${subject} No license is assumed: check the publisher's terms before reuse.` };
}
