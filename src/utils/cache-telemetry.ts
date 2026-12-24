/**
 * Cache outcome of one tool call, for the worker telemetry.
 *
 * A call can make several lookups (`ckan_package_show` reads the dataset, then the
 * portal's schema) and one isolate serves several calls at a time, so a module-level
 * "last lookup" reported the wrong one. The lookups are collected per async context.
 */

import { AsyncLocalStorage } from "node:async_hooks";

const lookups = new AsyncLocalStorage<boolean[]>();

/** Note one cache lookup of the current call. Does nothing outside `collectCacheLookups`. */
export function recordCacheLookup(hit: boolean): void {
  lookups.getStore()?.push(hit);
}

/**
 * Runs a tool call. `cacheHit` is true when every lookup was answered from the cache,
 * false when at least one went to the network, null when the call made none.
 */
export async function collectCacheLookups<T>(call: () => Promise<T>): Promise<{ result: T; cacheHit: boolean | null }> {
  const seen: boolean[] = [];
  const result = await lookups.run(seen, call);
  return { result, cacheHit: seen.length > 0 ? seen.every(Boolean) : null };
}
