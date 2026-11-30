import assert from "node:assert/strict";
import test from "node:test";
import { packageImageAccept, packageImageIssue } from "../app/package-image-validation.ts";

test("package images accept square JPEG and PNG, and reject WebP content", async () => {
  const png = new Uint8Array(33);
  png.set([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82]);
  new DataView(png.buffer).setUint32(16, 1);
  new DataView(png.buffer).setUint32(20, 1);
  const jpeg = Uint8Array.from([255, 216, 255, 192, 0, 11, 8, 0, 1, 0, 1, 1, 1, 17, 0]);
  const webp = Uint8Array.from([82, 73, 70, 70, 18, 0, 0, 0, 87, 69, 66, 80, 86, 80, 56, 76, 5, 0, 0, 0, 47, 0, 0, 0, 0, 0]);

  assert.equal(packageImageAccept, "image/jpeg,image/png");
  assert.equal(await packageImageIssue(new Blob([jpeg], {type:"image/jpeg"})), undefined);
  assert.equal(await packageImageIssue(new Blob([png], {type:"image/png"})), undefined);
  assert.equal(await packageImageIssue(new Blob([webp], {type:"image/webp"})), "Choose a JPG or PNG image.");
  for (const type of ["image/jpeg","image/png"]) {
    assert.equal(await packageImageIssue(new Blob([webp], {type})), "The image dimensions could not be read.");
  }
});
