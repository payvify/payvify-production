import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import sharp from "sharp";
import { whiteLabelSurchargePercent, readWhiteLabelSettings } from "../src/lib/whitelabel";
import { convertToWebp, imageAssetId, ImageUploadError } from "../src/lib/image-assets";
import { CheckoutBrandHeader, CheckoutBrandMark } from "../src/components/CheckoutBrandHeader";

test("white-label surcharge: 0.5% under the threshold, free from it, nothing when off", () => {
  const base = { enabled: true, thresholdUsd: 20000, surchargeBps: 50 };
  assert.equal(whiteLabelSurchargePercent({ ...base, settledVolumeUsd: 0 }), 0.5);
  assert.equal(whiteLabelSurchargePercent({ ...base, settledVolumeUsd: 19999.99 }), 0.5);
  assert.equal(whiteLabelSurchargePercent({ ...base, settledVolumeUsd: 20000 }), 0);
  assert.equal(whiteLabelSurchargePercent({ ...base, enabled: false, settledVolumeUsd: 0 }), 0);
  assert.equal(whiteLabelSurchargePercent({ ...base, surchargeBps: 0, settledVolumeUsd: 0 }), 0);
});

test("stored settings are read defensively", () => {
  const s = readWhiteLabelSettings({
    id: "mrc_1",
    user_id: "usr_1",
    name: "Store",
    is_whitelabel: 1,
    whitelabel_brand_name: "  Acme  ",
    whitelabel_logo_asset: "not-an-id",
    whitelabel_accent_color: "red",
    whitelabel_support_email: "help@acme.test",
  });
  assert.equal(s.enabled, true);
  assert.equal(s.brandName, "Acme");
  assert.equal(s.logoUrl, null, "only a real asset id becomes a URL");
  assert.equal(s.accentColor, null, "only #RRGGBB colours are used");
  const ok = readWhiteLabelSettings({ id: "m", user_id: "u", name: "S", whitelabel_logo_asset: `img_${"a".repeat(32)}`, whitelabel_accent_color: "#AABBCC" });
  assert.equal(ok.logoUrl, `/media/img_${"a".repeat(32)}`);
  assert.equal(ok.accentColor, "#AABBCC");
  assert.equal(ok.enabled, false);
});

test("a white-label checkout header shows the store, never Payvify", () => {
  const html = renderToStaticMarkup(
    createElement(CheckoutBrandHeader, {
      branding: { brandName: "Acme Shop", logoUrl: null, accentColor: "#123456", supportEmail: null },
    })
  );
  assert.ok(html.includes("Acme Shop"));
  assert.ok(!/payvify/i.test(html));
  assert.ok(html.includes("#123456"));
  const injected = renderToStaticMarkup(
    createElement(CheckoutBrandMark, {
      branding: { brandName: "X", logoUrl: null, accentColor: "red;background:url(x)", supportEmail: null },
    })
  );
  assert.ok(!injected.includes("url(x)"), "a colour that is not #RRGGBB is never put into a style");
});

test("uploads become stripped, resized WebP; anything else is refused", async () => {
  const png = await sharp({ create: { width: 2000, height: 1000, channels: 4, background: { r: 16, g: 185, b: 129, alpha: 1 } } })
    .png()
    .withMetadata({ exif: { IFD0: { Copyright: "secret-camera-data" } } })
    .toBuffer();
  const out = await convertToWebp(png, "whitelabel_logo");
  assert.equal(out.bytes.subarray(0, 4).toString(), "RIFF");
  assert.equal(out.bytes.subarray(8, 12).toString(), "WEBP");
  assert.ok(out.width <= 480 && out.height <= 160, `${out.width}x${out.height}`);
  assert.equal(out.sourceFormat, "png");
  assert.ok(!out.bytes.includes(Buffer.from("secret-camera-data")), "metadata is dropped");
  assert.equal(imageAssetId(out.bytes), imageAssetId(Buffer.from(out.bytes)), "the id depends only on the bytes");
  assert.match(imageAssetId(out.bytes), /^img_[0-9a-f]{32}$/);

  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><script>alert(1)</script></svg>');
  await assert.rejects(() => convertToWebp(svg, "whitelabel_logo"), ImageUploadError);
  await assert.rejects(() => convertToWebp(Buffer.from("just some text"), "admin_media"), ImageUploadError);
  await assert.rejects(() => convertToWebp(Buffer.alloc(0), "admin_media"), ImageUploadError);
});
