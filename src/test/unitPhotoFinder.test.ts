import { describe, expect, it } from "vitest";
import {
  appendNote,
  candidatePages,
  familyStem,
  isDueForCheck,
  pageNamesFamily,
  shouldReplacePhoto,
  classifyPhotoSource as edgeClassify,
  extractPagePhotos,
  isFetchablePublicUrl,
  isOwnPhotoUrl,
  pageNamesModel,
  photoStoragePath,
  sniffImage,
} from "../../supabase/functions/_shared/unitPhotoFinder";
import { isPhotoLookupDue } from "@/lib/unitPhotoSource";
import { classifyPhotoSource, isLinkedPhoto, isOwnPhoto, photoSourceLabel, summariseFindPhotos } from "@/lib/unitPhotoSource";

const SAMSUNG_PAGE = `<html><head><title>AR40 Wall-Mount Digital Inverter AC AR40F09C0AG/FA | Samsung South Africa</title></head><body>
<h1>AR40F09C0AG/FA</h1>
<img src="//images.samsung.com/is/image/samsung/p6pim/za/ar40f09c0ag-fa/gallery/za-wall-mount-ar5000h-ar40f09c0ag-ar40f09c0ag-fa-550728088?$624_468_PNG$">
<img src="//images.samsung.com/is/image/samsung/p6pim/za/ar40f09c0ag-fa/gallery/za-wall-mount-ar5000h-ar40f09c0ag-ar40f09c0ag-fa-thumb-550728089">
<img src="//images.samsung.com/is/image/samsung/p6pim/za/ar12bshcmwk-fa/gallery/za-other-model-1">
<img src="https://www.samsung.com/etc.clientlibs/samsung/clientlibs/consumer/global/clientlib-common/resources/images/logo-square-letter.png">
</body></html>`;

const SHOP_PAGE = `<html><head><title>Alliance Comfee 12000BTU Inverter - FCMI-12 | Aermart</title>
<meta property="og:image" content="https://shop.example.co.za/wp-content/uploads/2022/06/front-view.jpg" />
</head><body>FCMI-12 Comfee
<div data-large_image="https://shop.example.co.za/wp-content/uploads/2022/06/gallery-1.jpg"></div>
<div data-large_image="https://shop.example.co.za/wp-content/uploads/2022/06/Remote-4-scaled.png"></div></body></html>`;

describe("pageNamesModel", () => {
  it("accepts only a page that names the exact code", () => {
    expect(pageNamesModel(SAMSUNG_PAGE, "AR40F09C0AG/FA")).toBe(true);
    expect(pageNamesModel(SAMSUNG_PAGE, "ar40f09c0ag-fa")).toBe(true);
    expect(pageNamesModel(SAMSUNG_PAGE, "AR40F12C0AG/FA")).toBe(false);
    expect(pageNamesModel(SHOP_PAGE, "FCMI-18")).toBe(false);
  });
  it("ignores a model that only appears inside scripts", () => {
    expect(pageNamesModel("<title>Shop</title><script>var m='AC160BE4EH/AF'</script><p>hello</p>", "AC160BE4EH/AF")).toBe(false);
  });
});

describe("extractPagePhotos", () => {
  it("takes the Samsung gallery file for this model, as a PNG preset, and never a sibling's or a thumbnail", () => {
    const photos = extractPagePhotos(SAMSUNG_PAGE, "https://www.samsung.com/za/x/", "AR40F09C0AG/FA");
    expect(photos).toHaveLength(1);
    expect(photos[0].url).toBe("https://images.samsung.com/is/image/samsung/p6pim/za/ar40f09c0ag-fa/gallery/za-wall-mount-ar5000h-ar40f09c0ag-ar40f09c0ag-fa-550728088?$1164_776_PNG$");
    expect(photos[0].score).toBe(100);
  });
  it("uses the first shop gallery image, then the page image, and skips remotes and logos", () => {
    const photos = extractPagePhotos(SHOP_PAGE, "https://shop.example.co.za/p/fcmi-12", "FCMI-12");
    expect(photos.map((p) => p.url)).toEqual([
      "https://shop.example.co.za/wp-content/uploads/2022/06/gallery-1.jpg",
      "https://shop.example.co.za/wp-content/uploads/2022/06/front-view.jpg",
    ]);
  });
});

describe("source rules", () => {
  it("classifies manufacturer and dealer pages, and the src copy agrees with the edge copy", () => {
    const urls = [
      "https://www.samsung.com/za/air-conditioners/x/",
      "https://images.samsung.com/is/image/a.png",
      "https://samsung-climatesolutions.com/cz/b2c/p.html",
      "https://www.midea.com/za/x",
      "https://www.aermart.co.za/product/x",
      "https://www.velocityair.co.za/product/y",
      "not a url",
    ];
    for (const u of urls) expect(classifyPhotoSource(u)).toBe(edgeClassify(u));
    expect(classifyPhotoSource(urls[0])).toBe("manufacturer");
    expect(classifyPhotoSource(urls[4])).toBe("dealer");
  });
  it("labels the source for the review screen", () => {
    expect(photoSourceLabel("https://www.samsung.com/za/a/")).toBe("Manufacturer · samsung.com");
    expect(photoSourceLabel("https://www.aermart.co.za/product/x")).toBe("Dealer · aermart.co.za");
    expect(photoSourceLabel(null)).toBe("");
  });
  it("only fetches public https pages", () => {
    expect(isFetchablePublicUrl("https://www.samsung.com/za/")).toBe(true);
    expect(isFetchablePublicUrl("http://www.samsung.com/za/")).toBe(false);
    expect(isFetchablePublicUrl("https://localhost/x")).toBe(false);
    expect(isFetchablePublicUrl("https://10.0.0.5/x")).toBe(false);
    expect(isFetchablePublicUrl("https://www.pinterest.com/pin/1")).toBe(false);
  });
  it("candidate pages: saved product page first, no PDFs or duplicates", () => {
    expect(candidatePages({ product_url: "https://a.co.za/p" }, ["https://a.co.za/p", "https://b.co.za/x.pdf", "https://c.co.za/q"]))
      .toEqual(["https://a.co.za/p", "https://c.co.za/q"]);
  });
});

describe("storage rules", () => {
  const url = "https://abc.supabase.co";
  it("knows our own bucket from a linked photo", () => {
    const own = `${url}/storage/v1/object/public/product-media/photos/fcmi-12.jpg`;
    expect(isOwnPhotoUrl(own, url)).toBe(true);
    expect(isOwnPhoto(own)).toBe(true);
    expect(isLinkedPhoto(own)).toBe(false);
    expect(isOwnPhotoUrl("https://images.samsung.com/is/image/x.png", url)).toBe(false);
    expect(isLinkedPhoto("https://images.samsung.com/is/image/x.png")).toBe(true);
    expect(isLinkedPhoto("")).toBe(false);
    expect(isLinkedPhoto(null)).toBe(false);
  });
  it("sniffs real pictures only and picks the same folders as Re-fetch", () => {
    const png = new Uint8Array(6000); png.set([137, 80, 78, 71, 13, 10, 26, 10]); png[25] = 6;
    expect(sniffImage(png)).toEqual({ mime: "image/png", alpha: true });
    const jpg = new Uint8Array(6000); jpg.set([0xff, 0xd8, 0xff]);
    expect(sniffImage(jpg)).toEqual({ mime: "image/jpeg", alpha: false });
    expect(sniffImage(new Uint8Array(6000).fill(60))).toBeNull();
    expect(sniffImage(new Uint8Array(100))).toBeNull();
    expect(photoStoragePath("AC100NN4DEH/AF", "image/png", true)).toBe("cutouts/ac100nn4deh-af.png");
    expect(photoStoragePath("FCMI-12", "image/jpeg", false)).toBe("photos/fcmi-12.jpg");
  });
  it("keeps existing notes when it adds the source line", () => {
    expect(appendNote("Unconfirmed: wifi", "[Photo auto-found]")).toBe("Unconfirmed: wifi\n[Photo auto-found]");
    expect(appendNote(null, "[Photo auto-found]")).toBe("[Photo auto-found]");
  });
});

describe("Find photos summary", () => {
  it("says what landed, what was skipped and what will be tried again", () => {
    expect(summariseFindPhotos([])).toBe("No units need a photo.");
    const msg = summariseFindPhotos([
      { model_key: "A", status: "found" }, { model_key: "B", status: "found" }, { model_key: "C", status: "not_found" },
      { model_key: "D", status: "error" }, { model_key: "E", status: "cutout_failed" },
    ]);
    expect(msg).toContain("Found 2 photos, cut out and added to the quote cards");
    expect(msg).toContain("1 had no page to take a photo from");
    expect(msg).toContain("1 had a photo that could not be cut out cleanly");
    expect(msg).toContain("1 failed");
  });
});

const NOW = new Date("2026-12-06T12:00:00Z");
const daysAgo = (d: number) => new Date(NOW.getTime() - d * 86_400_000).toISOString();
const ready = { image_url: "https://x/cutouts/a.png", image_status: "ready" };

describe("when a lookup is due (30 days for not sure, never over hand-set or exact photos)", () => {
  it("never looks again for a hand-set photo, an older row without an origin, or an exact photo", () => {
    expect(isDueForCheck({ ...ready, photo_origin: "manual", photo_confidence: "not_sure" }, NOW, true)).toBe(false);
    expect(isDueForCheck({ ...ready }, NOW, true)).toBe(false);
    expect(isDueForCheck({ ...ready, photo_origin: "auto", photo_confidence: "exact" }, NOW, true)).toBe(false);
  });
  it("looks again for a not-sure auto photo at most once every 30 days", () => {
    const base = { ...ready, photo_origin: "auto", photo_confidence: "not_sure" };
    expect(isDueForCheck({ ...base, last_checked_at: daysAgo(10) }, NOW)).toBe(false);
    expect(isDueForCheck({ ...base, last_checked_at: daysAgo(29) }, NOW)).toBe(false);
    expect(isDueForCheck({ ...base, last_checked_at: daysAgo(31) }, NOW)).toBe(true);
    expect(isDueForCheck({ ...base, last_checked_at: null }, NOW)).toBe(true);
    expect(isDueForCheck({ ...base, last_checked_at: daysAgo(1) }, NOW, true)).toBe(true); // admin Find photos
  });
  it("tries a unit with no usable photo straight away, then at most daily", () => {
    expect(isDueForCheck({ image_url: null, image_status: "none" }, NOW)).toBe(true);
    expect(isDueForCheck({ image_url: null, image_status: "none", last_checked_at: daysAgo(0.2) }, NOW)).toBe(false);
    expect(isDueForCheck({ image_url: null, image_status: "none", last_checked_at: daysAgo(2) }, NOW)).toBe(true);
    expect(isDueForCheck({ image_url: "https://x/y.jpg", image_status: "needs_cutout" }, NOW)).toBe(true);
    expect(isDueForCheck({ image_url: "https://x/y.jpg", image_status: "needs_cutout", photo_origin: "manual" }, NOW)).toBe(false);
  });
  it("the app's check agrees with the server's", () => {
    const rows = [
      { ...ready, photo_origin: "manual", photo_confidence: "not_sure" }, { ...ready }, { ...ready, photo_origin: "auto", photo_confidence: "exact" },
      { ...ready, photo_origin: "auto", photo_confidence: "not_sure", last_checked_at: daysAgo(10) },
      { ...ready, photo_origin: "auto", photo_confidence: "not_sure", last_checked_at: daysAgo(40) },
      { image_url: null, image_status: "none" }, { image_url: null, image_status: "none", last_checked_at: daysAgo(0.3) },
      { image_url: "https://x/y.jpg", image_status: "needs_cutout", photo_origin: "manual" },
    ];
    for (const r of rows) for (const force of [false, true]) expect(isPhotoLookupDue(r, NOW, force)).toBe(isDueForCheck(r, NOW, force));
    expect(isPhotoLookupDue(null, NOW)).toBe(true);
  });
});

describe("what may replace a photo", () => {
  const auto = (kind: string, conf = "not_sure") => ({ ...ready, photo_origin: "auto", photo_confidence: conf, photo_source_kind: kind });
  it("fills a unit with no usable photo, but never replaces a hand-set or exact one", () => {
    expect(shouldReplacePhoto({ image_url: null, image_status: "none" }, { confidence: "not_sure", kind: "dealer" })).toBe(true);
    expect(shouldReplacePhoto({ ...ready, photo_origin: "manual" }, { confidence: "exact", kind: "manufacturer" })).toBe(false);
    expect(shouldReplacePhoto({ ...ready }, { confidence: "exact", kind: "manufacturer" })).toBe(false);
    expect(shouldReplacePhoto(auto("dealer", "exact"), { confidence: "exact", kind: "manufacturer" })).toBe(false);
  });
  it("swaps a not-sure photo for an exact one, or a dealer photo for a manufacturer one, and nothing else", () => {
    expect(shouldReplacePhoto(auto("dealer"), { confidence: "exact", kind: "dealer" })).toBe(true);
    expect(shouldReplacePhoto(auto("dealer"), { confidence: "not_sure", kind: "manufacturer" })).toBe(true);
    expect(shouldReplacePhoto(auto("manufacturer"), { confidence: "not_sure", kind: "manufacturer" })).toBe(false);
    expect(shouldReplacePhoto(auto("manufacturer"), { confidence: "not_sure", kind: "dealer" })).toBe(false);
  });
});

describe("near matches", () => {
  it("finds the series stem of a code", () => {
    expect(familyStem("AC160BE4EH/AF")).toBe("AC160");
    expect(familyStem("AJ040TXJ2KH/EA")).toBe("AJ040");
    expect(familyStem("INVEXT-09-R32")).toBe("INVEX");
    expect(familyStem("X1")).toBeNull();
  });
  it("a near page names the series but not the exact code", () => {
    const html = "<title>Samsung AC160BN4DEH/AF 4-way cassette</title><body>AC160BN4DEH/AF</body>";
    expect(pageNamesModel(html, "AC160BE4EH/AF")).toBe(false);
    expect(pageNamesFamily(html, "AC160BE4EH/AF")).toBe(true);
    expect(pageNamesFamily("<title>Samsung AJ026 duct</title>", "AC160BE4EH/AF")).toBe(false);
  });
});
