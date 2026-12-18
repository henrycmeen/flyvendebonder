import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { build } from "esbuild";

const srcDir = path.join(process.cwd(), "src");

const bundle = await build({
  stdin: {
    contents: `
      export { cellSize, greenBreaks, greenColors, paintGreen } from "./src/lib/green-share.ts";
      export { matchesLibrary, sampleGround } from "./src/lib/library-analysis.ts";
      export {
        analyzeOrthophotoColorPixels,
        ORTHOPHOTO_SAMPLE_SIZE_PX,
      } from "./src/lib/orthophoto-color-analysis.ts";
      export {
        orthophotoBackendSampleToOutcome,
        projectLayerPointToImagePixel,
      } from "./src/lib/browser-orthophoto-sampler.ts";
    `,
    resolveDir: process.cwd(),
    sourcefile: "orthophoto-color-analysis-test-entry.ts",
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "browser",
  write: false,
  treeShaking: false,
  alias: {
    "@": srcDir,
  },
});

const moduleUrl = `data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString("base64")}`;
const {
  cellSize, greenBreaks, greenColors, paintGreen,
  matchesLibrary,
  sampleGround,
  analyzeOrthophotoColorPixels,
  ORTHOPHOTO_SAMPLE_SIZE_PX,
  orthophotoBackendSampleToOutcome,
  projectLayerPointToImagePixel,
} = await import(moduleUrl);

// A dark green pixel and a bright red one contribute equally. Preserve holes within
// a valid cell and don't sample the preceding cell at the partial bottom/right edge.
{
  const side = cellSize + 1;
  const data = new Uint8ClampedArray(side * side * 4);
  data.set([0, 10, 0, 255, 250, 0, 0, 255, 0, 0, 0, 255, 0, 255, 0, 15]);
  data.set([68, 32, 0, 255], (side - 1) * 4);
  data.set([1, 0, 0, 16], data.length - 4);
  const painter = paintGreen({ data, width: side, height: side });
  let next = painter.next();
  while (!next.done) next = painter.next();
  const { at } = next.value;
  assert.equal(at({ x: 0, y: 0 }), 50);
  assert.deepEqual([data[11], data[15]], [0, 0]);
  assert.equal(at({ x: 2 / side, y: 0 }), null);
  assert.equal(at({ x: 3 / side, y: 0 }), null);
  assert.equal(at({ x: 0, y: 1 }), null);
  assert.equal(at({ x: 1, y: 1 }), 0);
  assert.equal(at({ x: -0.01, y: 1 }), null);
  assert.equal(at({ x: 1, y: 0 }), greenBreaks[0]);
  const rgb = offset => (data[offset] << 16) | (data[offset + 1] << 8) | data[offset + 2];
  assert.equal(rgb(0), greenColors.at(-1));
  assert.equal(rgb((side - 1) * 4), greenColors[1]);
  assert.equal(rgb(data.length - 4), greenColors[0]);
}

// Check a cropped grid with a missing cell, signed heights, and a base64 group boundary.
const samples = {
  width: 2, height: 2, span_x: 4, span_y: 4, offset_x: 1, offset_y: 1,
  data: Buffer.from([2, 208, 6, 19, 128, 0, 0, 0, 255, 246, 1, 68, 0, 0, 0, 0]).toString("base64"),
};
assert.deepEqual(sampleGround(samples, { x: 0.3, y: 0.3 }), {
  height: 72, slope: 3, land: "Fulldyrka jord", drainage: "Delvis selvdrenert",
});
assert.equal(sampleGround(samples, { x: 0.7, y: 0.3 }), null);
assert.equal(sampleGround(samples, { x: 0.75, y: 0.5 }), null);
assert.equal(sampleGround(samples, { x: 0.3, y: 0.7 }).height, -1);
assert.equal(sampleGround(samples, { x: 0.5, y: 0.5 }).height, 0);
const slots = ["first", "second", "terrain", "land", "drainage"];
const images = Object.fromEntries(slots.map((slot) => [slot, "data:image/webp;base64," + btoa(slot)]));
const pair = { first: { day: "2025-02-01" }, second: { day: "2025-09-01" }, samples };
const library = { property_id: 8, report: { pair, photos: [] }, images };
assert.equal(matchesLibrary(library, 8), true);
assert.equal(matchesLibrary(library, 7), false);
assert.equal(matchesLibrary({ ...library, images: { ...images, first: images.second } }, 8), false);
assert.equal(matchesLibrary({ ...library, images: { ...images, terrain: "https://example.test" } }, 8), false);

function rgbaFixture(pixels) {
  return new Uint8ClampedArray(pixels.flat());
}

const analysis = analyzeOrthophotoColorPixels(
  rgbaFixture([
    [20, 90, 30, 255],
    [30, 120, 45, 255],
    [180, 185, 170, 255],
    [0, 0, 0, 0],
  ]),
  2,
  2,
  { requestedSizePx: ORTHOPHOTO_SAMPLE_SIZE_PX, clipped: true },
);

assert.equal(analysis.validPixels, 3);
assert.equal(analysis.sampledPixels, 4);
assert.equal(analysis.clipped, true);
assert.deepEqual(analysis.meanRgb, { r: 76.7, g: 131.7, b: 81.7 });
assert.deepEqual(analysis.medianRgb, { r: 30, g: 120, b: 45 });
assert.equal(Number.isFinite(analysis.indices.exg), true);
assert.equal(Number.isFinite(analysis.indices.vari), true);
assert.equal(Number.isFinite(analysis.indices.ngrdi), true);
assert.equal(Number.isFinite(analysis.indices.gli), true);
assert.equal(Number.isFinite(analysis.indices.ndyi), true);
assert.equal(analysis.qualityFlags.includes("edge_clipped"), true);
assert.equal(analysis.qualityFlags.includes("low_valid_pixels"), true);
assert.equal(analysis.qualityFlags.includes("transparent_or_nodata"), true);

const projected = projectLayerPointToImagePixel({
  point: { x: 350, y: 500 },
  northWest: { x: 100, y: 100 },
  southEast: { x: 600, y: 900 },
  imageWidth: 1000,
  imageHeight: 1600,
});

assert.deepEqual(projected, { x: 500, y: 800, ratioX: 0.5, ratioY: 0.5 });

const zeroDenominator = analyzeOrthophotoColorPixels(
  rgbaFixture([
    [0, 0, 0, 255],
  ]),
  1,
  1,
);
assert.equal(zeroDenominator.indices.vari, 0);
assert.equal(zeroDenominator.indices.ngrdi, 0);

const backendOutcome = orthophotoBackendSampleToOutcome(
  {
    id: "jorde-9-orthophoto",
    label: "Jorde 9 ortofoto",
    propertyReference: "4003-70/17/0",
    imageUrl: "/dev-overlays/jorde-9-orthophoto.webp",
    capturedDate: "2026-04-01",
    bounds: { south: 59.13, west: 9.67, north: 59.14, east: 9.68 },
    tileLayer: {
      urlTemplate: "/tiles/{z}/{x}/{y}.webp",
      minZoom: 14,
      maxZoom: 19,
      maxNativeZoom: 19,
      tileSize: 256,
      sourceKind: "preview",
      sourceWidthPx: 2400,
      sourceHeightPx: 4426,
      canonicalWidthPx: 14324,
      canonicalHeightPx: 26416,
      tileCount: 300,
      qualityScale: 5.97,
    },
  },
  {
    overlay: {
      id: "jorde-9-orthophoto",
      label: "Jorde 9 ortofoto",
      captured_date: "2026-04-01",
      property_reference: "4003-70/17/0",
    },
    source: {
      kind: "preview",
      path_basename: "jorde-9-orthophoto.webp",
      width_px: 2400,
      height_px: 4426,
      canonical_width_px: 14324,
      canonical_height_px: 26416,
      gsd_m_per_px: { x: 0.16, y: 0.16 },
    },
    point: { lat: 59.135, lng: 9.675 },
    image_pixel: { x: 500, y: 800, ratio_x: 0.5, ratio_y: 0.5 },
    analysis: {
      requested_size_px: 21,
      sampled_width_px: 21,
      sampled_height_px: 21,
      requested_pixels: 441,
      sampled_pixels: 441,
      valid_pixels: 441,
      clipped: false,
      mean_rgb: { r: 40, g: 120, b: 50 },
      median_rgb: { r: 40, g: 120, b: 50 },
      brightness: 0.36,
      light_assessment: "Balansert lys",
      indices: { exg: 0.58, vari: 0.36, ngrdi: 0.5, gli: 0.31, ndyi: 0.41 },
      quality_flags: [],
    },
  },
);
assert.equal(backendOutcome.status, "analysis");
assert.equal(backendOutcome.source.kind, "backend_orthophoto");
assert.equal(backendOutcome.source.sourceKind, "preview");
assert.deepEqual(backendOutcome.source.gsdMPerPx, { x: 0.16, y: 0.16 });
assert.deepEqual(backendOutcome.imagePixel, { x: 500, y: 800, ratioX: 0.5, ratioY: 0.5 });
assert.equal(backendOutcome.analysis.requestedSizePx, 21);

console.log(`orthophoto color analysis tests passed from ${pathToFileURL(process.cwd()).href}`);
