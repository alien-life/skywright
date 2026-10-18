/**
 * Offline end-to-end check of the stitching math (no API, no DB).
 *
 * Every pipeline mode runs through the mock provider, which renders an analytic panorama through
 * each canvas camera. Three checks, with tint off:
 *   context  - reprojected context pixels in each canvas vs. what that canvas camera really sees
 *              (this is what the image model is conditioned on, so it must be exact)
 *   oracle   - stitched equirect vs. one stitched from six margin-free faces; differences can only
 *              come from misaligned cross-fade bands
 *   analytic - stitched equirect vs. the pattern itself (informational: thin lines alias)
 * A tinted run is written next to it for eyeballing the blend bands.
 *
 *   npx tsx scripts/verify-geometry.ts [outDir]
 */
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { Sphere, viewAlpha, type ViewImage } from "../src/lib/sphere/composite";
import { harmonizeView } from "../src/lib/sphere/harmonize";
import { FACE_IDS, equirectDirection } from "../src/lib/sphere/geometry";
import { buildPlan, stageCount, type PipelineMode, type ViewPlan } from "../src/lib/sphere/plans";
import { decodeRgb, encodeJpeg, encodePng } from "../src/lib/sphere/raster";
import { renderCanvas, renderCubeNet, renderEquirect } from "../src/lib/sphere/render";
import { MockProvider, testPattern } from "../src/lib/providers/mock";

const outDir = process.argv[2] ?? "verify-out";
const FACE_PX = 512;
const MARGIN = 0.5;
const BAND = 0.25;
const EQ_W = 2048;
const MODES = ["ring", "parallel", "staged"] as const;

interface Stats { mean: number; p999: number; max: number }

function stats(errs: Float32Array): Stats {
  const sorted = Float32Array.from(errs).sort();
  let sum = 0;
  for (const e of sorted) sum += e;
  return { mean: sum / sorted.length, p999: sorted[Math.floor(sorted.length * 0.999)], max: sorted[sorted.length - 1] };
}

const fmt = (s: Stats) => `mean ${s.mean.toFixed(3)}  p99.9 ${s.p999.toFixed(1)}  max ${s.max.toFixed(1)}`;

async function mockView(provider: MockProvider, plan: ViewPlan): Promise<ViewImage> {
  const res = await provider.generate({ plan, prompt: "", quality: "low", moderation: "auto" });
  return { plan, rgb: (await decodeRgb(res.image, plan.width, plan.height)).rgb };
}

async function stitch(mode: PipelineMode, tint: boolean) {
  const provider = new MockProvider(0, tint);
  const apiPlans = buildPlan(mode, { facePx: FACE_PX * 2, margin: MARGIN }); // API size rules at real scale
  const plans = buildPlan(mode, { facePx: FACE_PX, margin: MARGIN, validate: false }); // rendered small
  const done: ViewImage[] = [];
  const contextErrs: number[] = [];

  for (let s = 0; s < stageCount(plans); s++) {
    const sphere = new Sphere(done, { blendBand: BAND });
    const results = await Promise.all(
      plans.filter((p) => p.stage === s).map(async (plan) => ({ plan, canvas: await renderCanvas(sphere, plan), view: await mockView(provider, plan) })),
    );
    for (const { plan, canvas, view } of results) {
      // the mock output *is* ground truth for this camera; compare it with the context we built
      for (let i = 0, j = 0; i < canvas.rgba.length; i += 4, j += 3) {
        if (canvas.rgba[i + 3] === 0) continue;
        contextErrs.push((Math.abs(canvas.rgba[i] - view.rgb[j]) + Math.abs(canvas.rgba[i + 1] - view.rgb[j + 1]) + Math.abs(canvas.rgba[i + 2] - view.rgb[j + 2])) / 3);
      }
      if (tint) await writeFile(path.join(outDir, `${mode}-${plan.face}-input.png`), await encodePng(canvas.rgba, plan.width, plan.height, 4));
      done.push(view);
      const api = apiPlans.find((p) => p.face === plan.face)!;
      if (!tint) console.log(`  s${s} ${plan.face.padEnd(5)} api ${api.width}x${api.height}  context=[${canvas.context.join(",")}] ${(canvas.contextFraction * 100).toFixed(1)}%`);
    }
  }
  return { sphere: new Sphere(done, { blendBand: BAND }), contextErrs: Float32Array.from(contextErrs) };
}

/** Margins must fade to zero before every canvas edge, or the composite shows a hard cut there. */
function checkCanvasEdges(): boolean {
  let worst = 0;
  for (const mode of MODES) {
    for (const p of buildPlan(mode, { facePx: 1024, margin: MARGIN })) {
      const { a0, a1, b0, b1 } = p.bounds;
      for (let i = 0; i <= 200; i++) {
        const t = i / 200;
        const a = a0 + t * (a1 - a0), b = b0 + t * (b1 - b0);
        for (const [x, y] of [[a, b0], [a, b1], [a0, b], [a1, b]]) {
          if (Math.abs(x) <= 1 && Math.abs(y) <= 1) continue; // own face edge: owned, alpha 1 by design
          worst = Math.max(worst, viewAlpha(x, y, p.bounds, BAND));
        }
      }
    }
  }
  console.log(`canvas-edge alpha: max ${worst.toFixed(4)} -> ${worst < 1e-6 ? "PASS" : "FAIL"}`);
  return worst < 1e-6;
}

/** With the per-face tint standing in for model drift, tone matching must remove most of the overlap residual. */
async function checkToneMatching(): Promise<boolean> {
  const provider = new MockProvider(0, true);
  const plans = buildPlan("ring", { facePx: FACE_PX, margin: MARGIN, validate: false });
  const views: ViewImage[] = [];
  let pass = true;
  const parts: string[] = [];
  for (const plan of plans) {
    const view = await mockView(provider, plan);
    if (views.length) {
      const prefix = new Sphere(views, { blendBand: BAND });
      const sampler = (x: number, y: number, z: number, o: Float32Array) => prefix.sample(x, y, z, o);
      const context = new Set(views.filter((v) => v.plan.stage < plan.stage).map((v) => v.plan.face));
      const before = harmonizeView(plan, view.rgb, sampler, context);
      const after = harmonizeView(plan, before.rgb, sampler, context);
      parts.push(`${plan.face} ${before.meanResidual.toFixed(1)}→${after.meanResidual.toFixed(1)}`);
      if (before.meanResidual > 2 && after.meanResidual > before.meanResidual * 0.35) pass = false;
    }
    views.push(view);
  }
  console.log(`tone matching (residual before→after): ${parts.join("  ")} -> ${pass ? "PASS" : "FAIL"}`);
  return pass;
}

async function main() {
  await mkdir(outDir, { recursive: true });
  let ok = checkCanvasEdges();

  const oraclePlans = buildPlan("parallel", { facePx: FACE_PX, margin: MARGIN, validate: false }).map((p) => ({
    ...p, width: FACE_PX, height: FACE_PX, bounds: { a0: -1, a1: 1, b0: -1, b1: 1 }, margins: { left: 0, right: 0, bottom: 0, top: 0 },
  }));
  const oracleProvider = new MockProvider(0, false);
  const oracle = new Sphere(await Promise.all(oraclePlans.map((p) => mockView(oracleProvider, p))), { blendBand: BAND });
  const oracleEq = await renderEquirect(oracle, EQ_W);

  ok = (await checkToneMatching()) && ok;

  for (const mode of MODES) {
    console.log(`${mode}:`);
    const { sphere, contextErrs } = await stitch(mode, false);
    const eq = await renderEquirect(sphere, EQ_W);
    const n = eq.width * eq.height;
    const vsOracle = new Float32Array(n);
    const vsAnalytic = new Float32Array(n);
    const d = new Float64Array(3);
    const c = new Float32Array(3);
    for (let py = 0, k = 0; py < eq.height; py++) {
      for (let px = 0; px < eq.width; px++, k++) {
        const i = k * 3;
        vsOracle[k] = (Math.abs(eq.rgb[i] - oracleEq.rgb[i]) + Math.abs(eq.rgb[i + 1] - oracleEq.rgb[i + 1]) + Math.abs(eq.rgb[i + 2] - oracleEq.rgb[i + 2])) / 3;
        equirectDirection(px, py, eq.width, eq.height, d);
        testPattern(d[0], d[1], d[2], c);
        vsAnalytic[k] = (Math.abs(eq.rgb[i] - c[0]) + Math.abs(eq.rgb[i + 1] - c[1]) + Math.abs(eq.rgb[i + 2] - c[2])) / 3;
      }
    }
    const ctx = stats(contextErrs);
    const orc = stats(vsOracle);
    // The pattern is band-limited, so honest resampling error is small; a half-pixel misregistration
    // of the reprojection or of a blend band pushes these well past the limits.
    const pass = ctx.mean < 0.5 && ctx.p999 < 6 && orc.mean < 0.1 && orc.p999 < 3;
    ok &&= pass;
    console.log(`  context  ${fmt(ctx)}  (${contextErrs.length} px)`);
    console.log(`  oracle   ${fmt(orc)}`);
    console.log(`  analytic ${fmt(stats(vsAnalytic))}`);
    console.log(`  -> ${pass ? "PASS" : "FAIL"}`);

    const tinted = (await stitch(mode, true)).sphere;
    const teq = await renderEquirect(tinted, EQ_W);
    await writeFile(path.join(outDir, `${mode}-tint-equirect.jpg`), await encodeJpeg(teq.rgb, teq.width, teq.height, 90));
    const net = await renderCubeNet(tinted, 256);
    await writeFile(path.join(outDir, `${mode}-tint-net.jpg`), await encodeJpeg(net.rgb, net.width, net.height, 90));
  }
  console.log(`faces: ${FACE_IDS.join(" ")}  ->  ${ok ? "geometry OK" : "geometry FAILED"}`);
  process.exit(ok ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
