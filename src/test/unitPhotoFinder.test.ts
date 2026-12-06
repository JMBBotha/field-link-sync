import { describe, expect, it } from "vitest";
import {
  appendNote,
  candidatePages,
  classifyPhotoSource as edgeClassify,
  extractPagePhotos,
  isFetchablePublicUrl,
  isOwnPhotoUrl,
  pageNamesModel,
  photoStoragePath,
  sniffImage,
} from "../../supabase/functions/_shared/unitPhotoFinder";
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
  it("says what landed, what was skipped and that it is under To approve", () => {
    expect(summariseFindPhotos([])).toBe("No units need a photo.");
    const msg = summariseFindPhotos([
      { model_key: "A", status: "found" }, { model_key: "B", status: "found" }, { model_key: "C", status: "not_found" }, { model_key: "D", status: "error" },
    ]);
    expect(msg).toContain("Found 2 photos");
    expect(msg).toContain("To approve");
    expect(msg).toContain("1 had no page naming the exact model");
    expect(msg).toContain("1 failed");
  });
});
