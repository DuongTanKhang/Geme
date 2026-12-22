import test from "node:test";
import assert from "node:assert/strict";
import { googleMapsForAddress } from "../app/lib/google-maps.ts";

test("uses the configured address for both the embed and directions", () => {
  const map = googleMapsForAddress("  12 Nguyễn Huệ, TP.HCM  ");
  assert.equal(map.address, "12 Nguyễn Huệ, TP.HCM");
  assert.equal(new URL(map.embedUrl).searchParams.get("q"), map.address);
  assert.equal(new URL(map.embedUrl).searchParams.get("output"), "embed");
  assert.equal(new URL(map.directionsUrl).searchParams.get("query"), map.address);
});

test("does not render a map without a configured address", () => {
  for (const value of ["", "  ", "Đang cập nhật", "Đang cập nhật...", null, undefined, {}]) assert.equal(googleMapsForAddress(value), null);
});
