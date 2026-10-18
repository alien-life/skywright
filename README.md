# SkyboxGen

Prompt → six coherent cube faces (OpenAI `gpt-image-2.x`) → seamless equirectangular skybox.

Next.js 16 (App Router, Turbopack) · Tailwind CSS 4 · MySQL 8.4 · Docker Compose.

```bash
cp .env.example .env        # set OPENAI_API_KEY (leave empty to use the offline mock provider)
docker compose up -d --build
open http://127.0.0.1:3000
```

## Pipeline

A single prompt drives every call. The forward face is generated first. Every later face is an
**edit** of a canvas that contains the already-generated neighbouring content, reprojected into the new
view's camera, with the area still to be generated left transparent in the image and the mask.

```
ring (default, 4 round-trips)     parallel (3 round-trips)            staged (4 round-trips)
  s0  front      generate           s0  front              generate     s0  front      generate
  s1  right left edit               s1  up down right left edit         s1  right left edit
  s2  back       edit (2 borders)   s2  back               edit (4)     s2  up down    edit (3 borders)
  s3  up down    edit (4 borders)                                       s3  back       edit (4 borders)
```

**ring** builds the horizon ring first, then fills the zenith and nadir with context on all four sides.
Models handle poles worst. With only the front as context (parallel), the up view invents structures
on its unconstrained sides; with towers in the scene, they float in the sky. Ring mode leaves nothing
to invent overhead, and conditions all 12 seams. **parallel** is the original spec. Its up/down vs
left/right seams are unconditioned and get only a cross-fade.

### Scene plan → checklists → checks

Seams are a geometry problem; **duplication** is a semantic one. Each view gets the whole prompt, so
without coordination every view paints its own "single" seal, moon or Mount Fuji. Before any pixels
exist, a planner (`OPENAI_PLANNER_MODEL`, default `gpt-6.1-sol`) composes the panorama in angular
space with a strict JSON schema:

- **Elements:** distinctive subjects, each with an azimuth, elevation and angular extent. Each is
  placed exactly once, and explicit directions in the prompt are honoured.
- **Light:** one key light (sun, moon or none).
- **Shared description:** style, camera, sky, ground and ambient (things that are everywhere).

Each view's prompt is then built by projecting every element through that view's actual canvas
camera (`scene/checklist.ts`):

- **Draw:** the elements whose centres fall in the canvas, with x/y positions and size.
- **Partial:** the elements whose extent crosses an edge.
- **Do NOT draw:** everything else, labelled "already painted in the forward view" once that view
  is done.

After each view is painted, a vision model (`OPENAI_VERIFY_MODEL`, default `gpt-6-luna`) checks the
view's own 90° face against the same checklist. Margins are excluded, since they legitimately show
neighbours. It reports which planned subjects are visible, any forbidden ones, and how many sun/moon
discs appear. On a violation the view is regenerated once, with the violation named in the prompt.
The rejected attempt is kept (`steps/<face>.rejected.png`), and the UI shows the plan as a checklist
(seen / missing / possible duplicate) and puts the planned positions in the 360° viewer.

Without the planner, a generic layout clause ("this frame shows only what the description places
to the right…") is the fallback.

### Why the context is reprojected, not cropped

Each face is a 90° pinhole camera at the origin. A canvas is the same camera with a wider frustum
(tangent-plane bounds past ±1), so the strip of the front face that lands in the right view's margin is
an exact **homography** of the front pixels. Straight lines stay straight across the seam and the
model sees an ordinary wide-angle photo to outpaint. A raw edge crop pasted into the canvas would
duplicate directions and kink every line at the seam.

Canvas sizes at `facePx=1024` and margin 0.5 (≈11° of context, 256 px). They use gpt-image-2 custom
sizes, so every face keeps full resolution:

| view | ring | parallel | staged |
|---|---|---|---|
| front | 1024×1024 | 1024×1024 | 1024×1024 |
| right / left | 1280×1024 | 1280×1536 (free top/bottom) | 1280×1024 |
| back | 2048×1024 (left/right) | 1536×1536 (all sides) | 1536×1536 (all sides) |
| up / down | 1536×1536 (all sides) | 1024×1280 (front only) | 1536×1280 (front, left, right) |

### Stitching

`Sphere` (`src/lib/sphere/composite.ts`) composites the views in paint order:

- Each view paints its own face with alpha 1.
- In its margins it paints with `alpha = smoothstep(1 - d/band)`, where `d` is the distance past its face edge,
  and only over content already painted.

The seam is therefore owned by the view that was conditioned on its neighbour. The cross-fade happens
inside the earlier face, between the original pixels and the model's re-render of them, which absorbs
model drift (gpt-image regenerates the whole canvas, and its masks are guidance, not hard constraints).

In **parallel** mode, up/down and left/right are generated at the same time, so those four seams are
unconditioned. Left/right carry *free* margins over up/down and are painted last, so those seams get a
cross-fade instead of a hard cut. **Staged** mode conditions every one of the 12 seams at the cost of
one more round-trip.

Margins also fade to zero at every canvas edge. Otherwise a margin that runs out along a face-aligned
edge, such as right's top margin at right's own right edge, would end in a hard cut.

**Tone matching** (`harmonize.ts`): image models drift in brightness and colour, even inside the
context they were told to keep. In smooth skies, a narrow cross-fade turns that drift into a visible
band. Before a view is painted, its low-frequency residual against the content it was conditioned on
is measured in its margins. That residual is spread through the canvas (push-pull fill, fading with
distance) and subtracted, so low frequencies match over a wide region and only detail is cross-faded.
Same-stage overlaps are excluded: there the two views drew different things, and "correcting" toward
that difference tints the image.

The final equirect, the cube faces and the per-stage previews are all sampled straight from the views
(a single resampling). Raw model outputs are kept untouched on disk.

### Lighting

Every view is a separate call, so "golden hour" alone lets each call place its own sun. A job can lock
one key light (azimuth/elevation, default az 35° el 15°). Each prompt then states where that light is
relative to that view's own canvas camera: in frame at x%/y% (sometimes inside the context margin),
beyond a named edge, or behind the camera. It also states the matching shadow direction and the
brightest side of the sky. The 360° viewer draws a ring at the requested direction so you can check
the result.

### Conventions

Y up, front = +Z, right = +X. The equirect centre column is the front, and the image's right is a right turn.
Face images use "turn your head" orientation: the bottom edge of up touches the top edge of front, and
the horizontal cross `L F R B` is continuous. The exported cube faces use these orientations. Remap
them if your engine expects OpenGL cubemap orientation.

## Verifying the geometry

```bash
npm run verify -- /tmp/verify     # no API, no DB
```

This runs every pipeline mode through the mock provider, which renders an analytic panorama through
each canvas camera. It checks:

- **context**: reprojected context vs. what that camera really sees (exactly what the model is conditioned on)
- **oracle**: stitched result vs. one stitched from six margin-free faces (catches misaligned blend bands)
- **canvas-edge alpha**: every margin fades to zero before its canvas edge
- **tone matching**: with a per-face tint standing in for model drift, the overlap residual must drop by more than 65%

A half-pixel registration error fails the check. The tinted images it writes show the blend bands.
The mock provider is also selectable in the UI to exercise the whole stack for free.

## UI

- 360° WebGL viewer with a cube-seam overlay and F/R/B/L/U/D jumps. The equirect and cube-net tabs show the flat outputs.
- A live preview after every stage.
- Pipeline graph per stage. Click a view to see the exact canvas, mask and prompt sent, plus the raw model output with the face region outlined.
- Per-step timings, attempts, token usage and errors, and an event log.
- Cancel, and **resume**: finished faces are kept, so a failed or cancelled job only re-runs what's missing.
- Downloads: `equirect.png`/`.jpg`, and six cube-face PNGs.

## Configuration

| env | default | |
|---|---|---|
| `OPENAI_API_KEY` | – | needed for the `openai` provider |
| `OPENAI_IMAGE_MODEL` | `gpt-image-2.5-sunburst` | must be the gpt-image-2 family (custom sizes). `-flare` is the faster variant |
| `IMAGE_PROVIDER` | `auto` | default provider in the UI: `openai` if a key is set, otherwise `mock` |
| `MAX_CONCURRENT_JOBS` | 2 | jobs run in-process; each job makes up to 4 concurrent API calls |
| `OPENAI_TIMEOUT_MS` / `OPENAI_MAX_RETRIES` | 600000 / 3 | the SDK retries 429/5xx with backoff |
| `APP_BIND` / `APP_PORT` | `127.0.0.1` / 3000 | published port; localhost-only by default |
| `DATABASE_URL`, `DATA_DIR` | set by compose | MySQL URL; image volume (`/data`) |
| `OPENAI_PLANNER_MODEL` / `OPENAI_PLANNER_EFFORT` | `gpt-6.1-sol` / `low` | scene planner (Responses API, structured output) |
| `OPENAI_VERIFY_MODEL` / `OPENAI_VERIFY_EFFORT` | `gpt-6-luna` / `low` | per-view vision check |
| `MOCK_DELAY_MS`, `MOCK_TINT` | 1500, on | mock latency; set `MOCK_TINT=0` for untinted output |

Per-job parameters:
- In the form: plan scene, check views, and key light (`auto` from the plan / `lock` az/el / `off`).
- Under advanced: face px (1024/1280/1536), context margin, blend band, equirect width (2048–8192) and moderation.

## API

| | |
|---|---|
| `GET /api/info` | providers, models, defaults |
| `GET /api/jobs` · `POST /api/jobs` | list · create `{prompt, mode, provider, quality, params}` |
| `GET /api/jobs/:id` · `DELETE /api/jobs/:id` | detail (steps, events) · delete (not while active) |
| `POST /api/jobs/:id/cancel` · `POST /api/jobs/:id/resume` | |
| `GET /api/jobs/:id/files/<path>[?download]` | `equirect.{png,jpg}`, `faces/<face>.png`, `preview.jpg`, `net.jpg`, `steps/<face>.{input,mask,output}.png` |

## Layout

```
src/lib/sphere/      geometry, view plans, compositor, renderers (pure TS) + sharp I/O
src/lib/providers/   openai (images.generate / images.edit) and the offline mock
src/lib/jobs/        MySQL repo, queue/runner, validation/service
src/lib/prompts.ts   per-view prompt templates
src/app/api/         route handlers
src/components/      client UI (viewer, form, pipeline inspector)
scripts/             verify-geometry.ts
```

## Development

```bash
docker compose up -d db   # or point DATABASE_URL at any MySQL 8
DATABASE_URL=mysql://skybox:skybox@127.0.0.1:<port>/skybox npm run dev
npm run typecheck && npm run lint && npm run verify
```

The compose file doesn't publish MySQL's port. Add `ports: ["127.0.0.1:3307:3306"]` to `db` if you
want to run the app outside Docker.

## Known limits / next steps

- The front face's horizon height and its ~90° FOV are requested in the prompt, not enforced. A tilted
  front view propagates around the sphere. Horizon detection with a re-roll or rectification would harden this.
- An object cut off at a context boundary is sometimes not completed on the new side (seen once: a
  tower sliced along the left|back seam). The edit prompt asks for completion, but that's prompt-level
  only. A per-face re-roll would be the practical fix.
- If a model re-composes the context region heavily, it shows as ghosting inside the blend band. The
  inspector puts the input and output side by side to diagnose it. Narrow the band or increase the margin.
- The zenith and nadir are single faces generated from their borders. Poles are where models struggle most.
