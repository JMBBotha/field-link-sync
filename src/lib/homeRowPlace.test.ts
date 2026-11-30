import { describe, expect, it } from "vitest";
import {
  buildHomeRowDetail,
  enrichQuoteDisplay,
  firstLineNames,
  homeRowSubtitle,
  houseWord,
  projectHouseLabel,
  quotePlaceTitle,
  shortSiteAddress,
  usefulJobTitle,
} from "@/lib/homeRowPlace";

const cape = "CAPE ESTATES PAARL (Pty) Ltd";

describe("home row subtitle", () => {
  it("prefers project and house over a title and an address", () => {
    expect(homeRowSubtitle({
      client: cape,
      projectName: "Paarl Estate",
      houseNo: "18",
      title: "Lounge and bedrooms",
      siteAddress: "18 Estate Road, Paarl, 7646",
    })).toBe("Paarl Estate · House 18");
  });

  it("names a house on its own, and an erf the same way expected money does", () => {
    expect(projectHouseLabel(null, "32")).toBe("House 32");
    expect(projectHouseLabel("Paarl Estate", "House 32")).toBe("Paarl Estate · House 32");
    expect(houseWord("17528")).toBe("ERF 17528");
    expect(projectHouseLabel("Paarl Estate", "17528")).toBe("Paarl Estate · ERF 17528");
    expect(homeRowSubtitle({ client: cape, houseNo: "18" })).toBe("House 18");
  });

  it("does not treat a project with no house as the house line", () => {
    expect(homeRowSubtitle({
      client: cape,
      projectName: "Paarl Estate",
      title: "Lounge and bedrooms",
      siteAddress: "18 Estate Road, Paarl",
    })).toBe("Lounge and bedrooms");
  });

  it("uses the quote title when there is no house, then a short site address", () => {
    expect(homeRowSubtitle({
      client: cape,
      title: "New office split\nSecond line stays off the row",
      siteAddress: "14 Main Road, Stellenbosch",
    })).toBe("New office split");
    expect(homeRowSubtitle({
      client: cape,
      siteAddress: "14 Main Road, Stellenbosch, 7600",
    })).toBe("14 Main Road");
    expect(shortSiteAddress("Paarl")).toBe("Paarl");
  });

  it("skips a title or address that only repeats the client", () => {
    expect(homeRowSubtitle({
      client: cape,
      title: cape,
      siteAddress: "18 Estate Road, Paarl",
    })).toBe("18 Estate Road");
    expect(homeRowSubtitle({ client: cape, title: "  ", siteAddress: `  ${cape}  ` })).toBeNull();
    expect(homeRowSubtitle({})).toBeNull();
  });

  it("reads the quote title from the summary, then the reference, notes, or area names", () => {
    expect(quotePlaceTitle({
      clientSummary: "Lounge",
      reference: "House 18",
      notes: "Internal",
      areaNames: ["Bedroom"],
      quoteNumber: "0000086",
    })).toBe("Lounge");
    expect(quotePlaceTitle({ reference: "0000086", quoteNumber: "0000086", notes: "Piping only" })).toBe("Piping only");
    expect(quotePlaceTitle({ areaNames: ["Lounge", "Bedroom", "Study"] })).toBe("Lounge, Bedroom");
    expect(quotePlaceTitle({})).toBeNull();
  });

  it("ignores a job title that is only the job type", () => {
    expect(usefulJobTitle("Installation", "installation")).toBeNull();
    expect(usefulJobTitle("Install", "installation")).toBeNull();
    expect(usefulJobTitle("Installation — Paarl Estate House 18", "installation")).toBe("Installation — Paarl Estate House 18");
  });
});

describe("home row detail", () => {
  it("keeps sent and viewed dates and the first line items", () => {
    const detail = buildHomeRowDetail({
      client: cape,
      projectName: "Paarl Estate",
      houseNo: "18",
      siteAddress: "18 Estate Road, Paarl",
      ref: "0000086",
      amount: "R76 427",
      status: "Quoting",
      sentAt: "2026-11-02T08:00:00+02:00",
      viewedAt: "2026-11-03T08:00:00+02:00",
      createdAt: "2026-08-01T08:00:00+02:00",
      title: "Lounge",
      lineNames: ["Labour: 2 hours", "12 000 BTU midwall", "18 000 BTU cassette", "Piping kit", "Trunking"],
    });
    expect(detail.projectHouse).toBe("Paarl Estate · House 18");
    expect(detail.sentOn).toBe("2 Nov");
    expect(detail.viewedOn).toBe("3 Nov");
    expect(detail.createdOn).toBe("1 Aug");
    expect(detail.lines).toEqual(["12 000 BTU midwall", "18 000 BTU cassette", "Piping kit"]);
    expect(detail.linesLabel).toBe("Lines");
    expect(detail.amount).toBe("R76 427");
  });

  it("falls back to the quote title when there are no line items", () => {
    const detail = buildHomeRowDetail({ client: "Built", title: "New office split", status: "Quoting" });
    expect(detail.lines).toEqual(["New office split"]);
    expect(detail.linesLabel).toBe("Quote");
    expect(detail.projectHouse).toBeNull();
    expect(detail.sentOn).toBeNull();
  });

  it("drops labour lines and keeps the first three names", () => {
    expect(firstLineNames([
      { name: "Labour: install", kind: "labour" },
      { name: "Indoor", kind: "product" },
      { name: "Indoor", kind: "product" },
      { name: "Outdoor" },
    ])).toEqual(["Indoor", "Outdoor"]);
  });
});

describe("quote display join", () => {
  it("attaches the house, the site, area names, and the first lines without inventing a house", () => {
    const [linked, plain] = enrichQuoteDisplay(
      [
        { id: "q18", project_house_id: "h18", location_id: "loc-18" },
        { id: "q-plain", project_house_id: null, location_id: null },
      ],
      [{ id: "h18", house_no: "18", project: { name: "Paarl Estate" } }],
      [{ id: "loc-18", address: "18 Estate Road, Paarl", label: "Site" }],
      [
        { quote_id: "q18", name: "Bedroom", sort_order: 2 },
        { quote_id: "q18", name: "Lounge", sort_order: 1 },
      ],
      [
        { quote_id: "q18", item_name: "Labour: 2 hours", item_type: "labour", sort_order: 0 },
        { quote_id: "q18", item_name: "Piping kit", item_type: "product", sort_order: 2 },
        { quote_id: "q18", item_name: "12 000 BTU midwall", item_type: "product", sort_order: 1 },
      ],
    );
    expect(linked.project_name).toBe("Paarl Estate");
    expect(linked.house_no).toBe("18");
    expect(linked.site_address).toBe("18 Estate Road, Paarl");
    expect(linked.area_names).toEqual(["Lounge", "Bedroom"]);
    expect(linked.line_names).toEqual(["12 000 BTU midwall", "Piping kit"]);
    expect(plain.project_name).toBeNull();
    expect(plain.house_no).toBeNull();
    expect(plain.site_address).toBeNull();
    expect(homeRowSubtitle({
      client: cape,
      projectName: linked.project_name,
      houseNo: linked.house_no,
      title: quotePlaceTitle({ areaNames: linked.area_names }),
      siteAddress: linked.site_address,
    })).toBe("Paarl Estate · House 18");
  });
});
