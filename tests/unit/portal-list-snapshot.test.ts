import { describe, it, expect } from "vitest";
import { buildSnapshot, serializeSnapshot } from "../../scripts/portal_list_snapshot.mjs";

const portal = (Href: string, extra: Record<string, unknown> = {}) => ({
  Href, status: "active", Version: "2.10", DatasetsNumber: 1, OrgNumber: 1, Plugins: ["datastore", "harvest"],
  SiteInfo: { site_title: "T", locale_default: "it", about: "long" }, Coordinates: { country_name: "Italy", lat: 1 }, Tags: ["x"], ...extra
});

describe("daily portal list", () => {
  it("keeps the active portals, sorted, with only the fields the tool reads", () => {
    const { portals, fetched_at } = buildSnapshot({ portals: [
      portal("https://b.org"), portal("https://a.org", { Plugins: null, SiteInfo: null }), portal("https://c.org", { status: "inactive" }), portal(""), null
    ] }, "2026-12-24");
    expect(fetched_at).toBe("2026-12-24");
    expect(portals.map((p: { Href: string }) => p.Href)).toEqual(["https://a.org", "https://b.org"]);
    expect(portals[0].Plugins).toEqual([]);
    expect(portals[1]).toEqual({
      Href: "https://b.org", SiteInfo: { site_title: "T", locale_default: "it" }, Coordinates: { country_name: "Italy" },
      Version: "2.10", Plugins: ["datastore"], DatasetsNumber: 1, OrgNumber: 1, status: "active"
    });
  });

  it.each([
    ["no list", { error: "maintenance" }, 0],
    ["no active portals", { portals: [] }, 0],
    ["fewer than half of the current list", { portals: [portal("https://a.org")] }, 3]
  ])("refuses %s", (_label, registry, previous) => {
    expect(() => buildSnapshot(registry, "2026-12-24", previous)).toThrow();
  });

  it("writes one portal per line, as valid JSON", () => {
    const snapshot = buildSnapshot({ portals: [portal("https://a.org"), portal("https://b.org")] }, "2026-12-24");
    const text = serializeSnapshot(snapshot);
    expect(text.trim().split("\n")).toHaveLength(4);
    expect(JSON.parse(text)).toEqual(JSON.parse(JSON.stringify(snapshot)));
  });
});
