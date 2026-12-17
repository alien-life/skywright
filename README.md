# Skywright

**Generate a Skybox. Drop it into your game.**

![The Skywright home page: a prompt box floating over a field of red roses under a burning sky, a dark tower on the horizon](docs/hero.jpg)

Skywright turns one sentence into a seamless 360° skybox. Describe a world, watch it paint around
you, and take it into Roblox as a single file, or into Unity, Unreal, Godot or Blender.

It runs on your own computer with your own OpenAI or Google key. No sign-up, no subscription, no
credits to buy from us.

## Quick start

You need [Node.js](https://nodejs.org) 20 or newer.

```bash
npx skywright
```

That starts Skywright and opens it in your browser. Then:

1. Click **API keys** and paste an [OpenAI key](https://platform.openai.com/api-keys) or a
   [Google key](https://aistudio.google.com/apikey). One is enough.
2. Describe a place and press **Generate skybox**.
3. Look around while it paints. A skybox takes roughly two to six minutes.
4. Press **Export** and pick where it's going.

Rather install it once than run it through `npx`? `npm install -g skywright`, then `skywright`.

On Windows, if PowerShell says "running scripts is disabled on this system", use Command Prompt
instead, or add `.cmd` to the command (`npx.cmd skywright`).

## Made with Skywright

![Six views from inside generated skyboxes: a dark tower over a rose field, a spiral galaxy, an aurora over a frozen lake, a red-rock canyon, a sunken Art Deco city, and a dandelion seen from the grass](docs/showcase.jpg)

One prompt each. All six come with the app: open **Showcase** to stand inside them, copy their
prompts, or export them straight into your game.

## Into Roblox in one file

![The export menu over a sunken city skybox: Roblox, Blender and Unreal, Unity and Godot, Cube map](docs/export.jpg)

1. **Connect Roblox once.** In [Creator Hub](https://create.roblox.com/dashboard/credentials),
   create an API key with the **assets** permission, both **Read** and **Write**. Paste it under
   **API keys** with a link to your profile (or your group's page, to upload there).
2. **Export › Roblox.** Skywright uploads the six images to your account and hands you `Sky.rbxmx`.
3. **In Studio**, right-click **Lighting**, choose **Insert from File…**, and pick `Sky.rbxmx`.

Good to know:

- It has to go into Lighting. A Sky dropped into the Workspace does nothing.
- Roblox reviews new images, so the sky can take a little while to show up.
- Creator Hub lists audio and package permissions next to the one you need. If the key has the
  wrong one, Skywright tells you which permission it actually has.
- No API key? Export gives you the six images instead, already turned and named `SkyboxFt.png`,
  `SkyboxBk.png` and so on, to drop into the Sky's properties by hand.

## Every other engine

| Going to | You get |
|---|---|
| Blender, Unreal | `.hdr` environment map for HDRI slots |
| Unity, Godot | 360° panorama, 4096×2048 PNG |
| Anything else | Cube map: six face images in a zip |

## What you can do

- **Pick a look.** Photoreal, Anime, Cartoon, Painterly or Low-poly, held all the way around the
  sphere.
- **Pick a model.** OpenAI's GPT Image 2.6 or Google's Nano Banana 3.
- **Place the sun.** Leave it automatic, or drag it to where you want the light coming from.
- **Look around while it paints.** You stand in the skybox as its walls fill in.
- **Pick up where it stopped.** If a run fails or you stop it, finished views are kept and only
  the missing ones are painted.
- **Make the home page yours.** Mark your best skyboxes to turn behind the prompt box.

## What it costs

Skywright is free. The images are painted by OpenAI or Google on your key, and they bill you
directly at their own rates. One skybox is six images plus a few small text requests, and a view
that fails its check is repainted at most once.

The **Test pattern** model is free and works offline. It paints a labelled grid, which is useful
for checking how a skybox lands in your engine before you spend anything.

## Your keys stay with you

- Keys are saved on your computer, in `~/.skywright`, in plain text. They are sent only to the
  provider they belong to.
- Skywright listens on your own machine only, unless you start it with `--host`.
- Skyboxes are kept in the same folder. `--data <dir>` moves it; `--port <n>`, `--no-open` and
  `--help` are the other options.

## Docker

```bash
docker compose up -d --build
```

Then open http://127.0.0.1:3000.

## License

Skywright is source-available under the [Sustainable Use License](LICENSE.md), the same license
n8n uses. In short:

- Use it for free, at home or at work, including to make skyboxes for a game you sell.
- Read the code and change it for your own use.
- Don't sell Skywright or offer it to others as a paid or commercial service.

The skyboxes you make are not covered by the license, and the sample skies in the Showcase are
free to use in your own projects. `LICENSE.md` is the actual wording.

---

# Under the hood

Everything from here down is for the curious and for contributors: how the six views are made to
agree, how they are stitched, and how to work on the code.

Next.js 16 (App Router, Turbopack) · Tailwind CSS 4 · SQLite. One process and one data folder: no
database server.

## The interface

- **Home** is for describing a sky. One prompt box, example prompts, and four choices: look, model,
  quality (hidden for models that have no such setting) and where the sun is (automatic, or drag it
  on a strip of the panorama). Behind the headline a finished skybox turns slowly, a different one
  on each visit, taking turns: one of your own if you have marked any *Show on home page*, otherwise one of the six
  that ship with the app (`public/showcase`, listed with their prompts in `src/lib/showcase.ts`),
  so a first launch opens onto a world. Everything else has a default and sits behind *Advanced*.
  Earlier skyboxes are listed underneath.
- **Showcase** (in the header) is those six bundled skies as a grid. Each opens to a page like a
  skybox's own: stand in it, copy or reuse its prompt, and export it in every format a painted
  skybox has. The cube faces and lossless panorama for an export are cut from the bundled image
  the first time they are asked for and kept in `<data>/showcase`.
- **A skybox's page** is that skybox, filling the window, with nothing at the sides. One bar at
  the bottom middle says what it is and how far along, and carries the one next step on its right:
  *Stop* while it paints, *Export* once it is ready (the destinations open above it), *Try again*
  if it didn't finish. While it paints you stand in a room of six gridded walls that fill in with
  their pictures as each view finishes, and you can look around the whole time. *How this was
  made*, further down, opens the engineering detail: settings, scene plan, every view's canvas,
  mask, prompt and checks, and the log.

The page is a skybox, edge to edge, and the interface is glass laid over it: dark-tinted, blurred
panels with hairline borders and square corners, white type in one geometric typeface (Jost,
self-hosted from `src/app/fonts`), no accent colour. On the home page the world behind is a
finished skybox turning slowly (a mouse drag looks around); on a skybox's page it is that skybox,
filling the window, with the panels floating on it. Tokens and the two glass classes are in
`src/app/globals.css`, primitives in `src/components/ui.tsx`.

## API keys

Keys can come from the environment or be entered in the app under **API keys**; a key entered in
the app wins, and takes effect immediately without a restart.

- A key is checked with its provider (a free "list models" call) before it is saved. A key the
  provider rejects is refused on the spot instead of failing a job minutes later. If the provider
  can't be reached, the key is saved unverified and the dialog says so.
- Saved keys live in the `settings` table of `skybox.db`, in plain text, which is the
  same level of protection as `.env`. They are never sent back to the browser: the API reports only
  where a key comes from and its last four characters.
- `GET`/`PUT /api/settings` has no login in front of it. That is fine while the app is bound to
  `127.0.0.1` (the default); put authentication in front before exposing it to a network.
- The Roblox key is different: it is saved as given, then Roblox is asked what the key may do
  (`POST /api-keys/v1/introspect`). If it can't upload images (wrong permission, switched off,
  expired, or belonging to a different user than the connected profile), the dialog says so and
  says what to change. Roblox's own answer to such an upload is a bare 403 "User not authenticated".

## Models

The picker lists what `src/lib/providers/catalog.ts` lists, and nothing else:

| model | provider | needs |
|---|---|---|
| `gpt-image-2.6-sunburst` (default), `gpt-image-2.6-flare` | OpenAI Images API | an OpenAI key |
| `gpt-image-2.5-sunburst` | OpenAI Images API | an OpenAI key |
| `gemini-nano-banana-3` | Gemini Interactions API | a Google key |
| `mock-test-pattern` | offline | – |

- "Astra" (`gpt-6.3-astra`, the model in ChatGPT) is a text model: it makes images by calling a GPT
  Image model as a tool, and the Images API does not accept it. Picking GPT Image 2.6 here uses the
  same image models directly, with this pipeline's own per-view prompts and masks.
- The default is 2.6 Sunburst. The seam and horizon handling was developed on 2.5 Sunburst; 2.6
  takes the same requests and has produced clean skyboxes, but has far fewer runs behind it.
- Nano Banana 3 paints conditioned views with its mask editing (base image + black/white mask,
  white = paint). It returns canvases at exactly the requested size and keeps the content outside
  the mask pixel for pixel, which has a consequence for seams (see *Known limits*).
- Scene planning and per-view checks are text/vision calls, separate from whichever model paints.
  They run on the painter's own provider when its key works: Gemini (`gemini-4-hydrogen`) for a
  Nano Banana skybox, OpenAI (`gpt-6.1-sol` / `gpt-6-luna`) for a GPT Image one. If that provider
  can't, the other stands in, so one working key of either kind gets a planned scene; the job's
  log names the planner that ran. With no working key they are skipped and views get the generic
  layout clause. If a planning call fails while a non-OpenAI model paints, the job carries on
  unplanned and says so in its log.

What the planner is and isn't allowed to do, learned from a planned ocean scene whose waterline
sagged while the same prompt, unplanned, came out level:

- It places what the prompt asks for and does not invent subjects to fill empty directions.
- It is held to short fields, because every word is repeated to the painter in all six views.
- It never describes the horizon or camera tilt; rough water and hills are foreground shapes.
- In a planned prompt the geometry block comes last and says it overrides the rest.
- The checker measures the horizon in the four side views (percent from the top, and whether it
  is level). More than 8% off the centre line, or tilted, is a violation and the view is repainted
  once, like a duplicated landmark.

### Looks

A look is a style directive (`src/lib/looks.ts`): As described, Photoreal, Anime, Cartoon,
Painterly, Low-poly. It goes to the planner, which writes the one style line all six views share
and describes every subject in that style, so the look holds around the whole sphere; it wins over
any style the prompt implies. Without a plan the directive is appended to each view's prompt
instead. Adding a look is one entry in that file.

## Roblox export

A Roblox file cannot contain images. A Sky's six textures must be image assets on Roblox, and a
model file can only name them, so "one file with the sky inside" does not exist. The closest thing
is what the app does once a Roblox account is connected under **API keys** (an Open Cloud key
with the Assets API, Read and Write, plus your profile or group address):

1. It uploads the six faces to that account as Image assets (`expectedPrice: 0`, so an upload
   fails rather than ever charging), once per skybox, and remembers their ids.
2. It hands back `Sky.rbxmx`, a model holding one Sky that points at them.
3. In Studio: right-click **Lighting** › **Insert from File…** and pick it. It has to go into
   Lighting; a Sky dropped into the Workspace does nothing.

The upload and the Studio import have been run for real (Roblox Studio on Windows); the code is
in `src/lib/roblox.ts`. Roblox reviews new images, so a sky can take a little while to appear.
Without a connected account the export is a zip of the six images, already turned and named
`SkyboxFt.png`, `SkyboxBk.png` and so on after the Sky property each one goes in.

Roblox's `Sky` takes six textures, and its conventions differ from the usual cube map in two ways,
both handled by the export (`src/lib/export/roblox.ts`):

- The ring runs the other way: facing `SkyboxFt`, the image on your right is `SkyboxLf`. Our right
  face is exported as `SkyboxLf`, our left as `SkyboxRt`.
- `SkyboxUp` and `SkyboxDn` are turned a quarter turn (counter-clockwise and clockwise from ours).

This follows Roblox's own recipe (devforum "Custom Skyboxes 101": pz→Bk, nz→Ft, nx→Lf, px→Rt,
py→Up turned 90° CW, ny→Dn turned 90° CCW), with our forward view on `SkyboxFt`.
`npm run verify:export` checks the export against that recipe and checks that the folded cube is
seamless on all 12 edges. To see it for yourself in Studio, export a *Test pattern* skybox: its grid lines must run unbroken across every
edge of the sky, and the red marker is on the forward face.

Faces are exported at the job's face size (1024 px by default). The Sky file hides Roblox's own
sun, moon and stars, since the painted sky has its own; turn the sky with `Sky.SkyboxOrientation`.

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
exist, a planner on the painter's own provider (`gpt-6.1-sol` or `gemini-4-hydrogen` by default) composes the panorama in angular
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

After each view is painted, a vision model (`gpt-6-luna` or `gemini-4-hydrogen` by default) checks the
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
The mock provider is the *Test pattern* model in the picker, which exercises the whole stack for free.

## Viewer and inspector

- 360° WebGL viewer: drag (or arrow keys) to look, named jumps to each face, zoom buttons, full
  screen. On a skybox's page the wheel zooms. *Guides* draws the
  cube seams, the requested light position and the planned subjects.
- *Panorama* and *Unfolded* show the flat outputs. The preview updates after every stage.
- *How this was made*: per-stage view cards; select one to see the exact canvas, mask and prompt
  sent, plus the raw model output with the face region outlined. Timings, attempts, token usage,
  check results and the event log.
- Stop, and **resume**: finished faces are kept, so a failed or stopped job only re-runs what's missing.

## Configuration

| env | default | |
|---|---|---|
| `OPENAI_API_KEY` | – | OpenAI models, and their scene planning and checks; optional, a key saved in the app overrides it |
| `OPENAI_IMAGE_MODEL` | `gpt-image-2.6-sunburst` | the OpenAI model the picker starts on; must be the gpt-image-2 family (custom sizes) |
| `GEMINI_API_KEY` | – | Google models, and their scene planning and checks (`GOOGLE_API_KEY` also works); optional, same override |
| `GOOGLE_IMAGE_MODEL` | `gemini-nano-banana-3` | must support mask editing |
| `IMAGE_PROVIDER` | `auto` | whose model the picker starts on: `openai` if its key is set, else `google`, else `mock` |
| `MAX_CONCURRENT_JOBS` | 2 | jobs run in-process; each job makes up to 4 concurrent API calls |
| `OPENAI_TIMEOUT_MS` / `OPENAI_MAX_RETRIES` | 600000 / 3 | the SDK retries 429/5xx with backoff |
| `APP_BIND` / `APP_PORT` | `127.0.0.1` / 3000 | published port; localhost-only by default |
| `DATA_DIR` | `./data` (`/data` in Docker, `~/.skywright` from the `skywright` command) | everything the app keeps: `skybox.db` and the images |
| `OPENAI_PLANNER_MODEL` / `OPENAI_PLANNER_EFFORT` | `gpt-6.1-sol` / `low` | scene planner (Responses API, structured output) |
| `GOOGLE_PLANNER_MODEL` / `GOOGLE_VERIFY_MODEL` | `gemini-4-hydrogen` | planner and checker for Nano Banana skyboxes, or when OpenAI has no working key (`GOOGLE_PLANNER_EFFORT` / `GOOGLE_VERIFY_EFFORT`, default `low`) |
| `OPENAI_VERIFY_MODEL` / `OPENAI_VERIFY_EFFORT` | `gpt-6-luna` / `low` | per-view vision check |
| `MOCK_DELAY_MS`, `MOCK_TINT` | 1500, on | mock latency; set `MOCK_TINT=0` for untinted output |

Per-job parameters:
- In the form: model, quality (Draft/Standard/High = `low`/`medium`/`high`) and sun (automatic, or placed = `light: "lock"`).
- Under *Advanced*: face size (1024/1280/1536), panorama width (2048–8192), paint order, overlap (context margin), blend width, safety filter, plan scene, check views.

## API

| | |
|---|---|
| `GET /api/info` | models (with availability), defaults |
| `GET /api/jobs` · `POST /api/jobs` | list · create `{prompt, model, mode, quality, params}`; only `prompt` is required, and `provider` alone picks that provider's configured model |
| `GET /api/jobs/:id` · `DELETE /api/jobs/:id` | detail (steps, events) · delete (not while active) |
| `PATCH /api/jobs/:id` | `{featured: boolean}`: in or out of the home page backdrop set |
| `POST /api/jobs/:id/cancel` · `POST /api/jobs/:id/resume` | |
| `GET /api/jobs/:id/files/<path>[?download]` | `equirect.{png,jpg}`, `faces/<face>.png`, `preview.jpg`, `net.jpg`, `steps/<face>.{input,mask,output}.png` |
| `GET /api/jobs/:id/export/<roblox\|cube\|hdr\|panorama\|rbxmx>` | download for a finished job: Roblox zip, cube-face zip, HDR panorama, PNG panorama, Sky model (after the upload) |
| `POST /api/jobs/:id/roblox` | upload the six faces to the connected Roblox account (once) |
| `GET /api/showcase` | the bundled skies and whether each is already on Roblox |
| `GET /api/showcase/:id/export/<target>` · `POST /api/showcase/:id/roblox` | the same exports and upload, for a bundled sky |
| `GET /api/settings` · `PUT /api/settings` | key status (source, last four characters) · save `{provider, key}` after checking it; `key: null` forgets the saved key. `provider: "roblox"` takes `{key, creator}` |

## Layout

```
src/lib/sphere/      geometry, view plans, compositor, renderers (pure TS) + sharp I/O
src/lib/providers/   model catalog, openai (images.generate / images.edit), google (interactions), offline mock
src/lib/export/      Roblox face mapping, HDR and zip writers, export sources (a job or a bundled sky)
src/lib/roblox.ts    Roblox account, key check, image upload, Sky model file
src/lib/scene/       scene planner, per-view checklists and checks
src/lib/looks.ts     the looks; showcase.ts lists the bundled skies (images in public/showcase)
src/lib/keys.ts      API keys in effect (saved or environment); settings.ts persists and checks them
src/lib/jobs/        SQLite repo, queue/runner, validation/service
src/lib/prompts.ts   per-view prompt templates
src/app/api/         route handlers
src/components/      client UI (composer, gallery, skybox page, showcase, viewer, inspector)
bin/                 the `skywright` command
scripts/             verify-geometry.ts, verify-export.ts, prepack.mjs
```

## Development

```bash
npm install
npm run dev                 # data goes to ./data
npm run typecheck && npm run lint && npm run verify && npm run verify:export
```

Open the dev server as `http://localhost:<port>`: Next blocks its dev scripts for `127.0.0.1`
unless that host is added to `allowedDevOrigins`, and the page then renders but never becomes interactive.

## Known limits / next steps

- The front face's horizon height and its ~90° FOV are requested in the prompt, not enforced. A tilted
  front view propagates around the sphere. Horizon detection with a re-roll or rectification would harden this.
- An object cut off at a context boundary is sometimes not completed on the new side (seen once: a
  tower sliced along the left|back seam). The edit prompt asks for completion, but that's prompt-level
  only. A per-face re-roll would be the practical fix.
- If a model re-composes the context region heavily, it shows as ghosting inside the blend band. The
  inspector puts the input and output side by side to diagnose it. Narrow the band or increase the margin.
- The zenith and nadir are single faces generated from their borders. Poles are where models struggle most.
- Nothing yet compares models side by side. *Generate again* repeats a prompt on the same model;
  *Edit prompt* reopens it with the model picker.
- An image service's safety filter sometimes refuses a harmless view (seen with OpenAI on a
  painted village: one view refused, its neighbours accepted). A refused view is sent again,
  unchanged, up to three times before the skybox stops; *Try again* then keeps the finished views.
  The *Safety filter* setting under *Advanced* reaches only the first view: OpenAI's edit endpoint,
  which paints the other five, has no such option in the SDK this uses.
- The horizon check only measures a flat horizon (sea, plain). Before 0.1.1 it also judged hilly
  skylines, and most views of such scenes were painted twice. The narrower instruction has not yet
  been confirmed on real generations.
- Nano Banana keeps the content outside its mask exactly, so the cross-fade and tone matching,
  which work on the model's re-render of that content, have nothing to blend. When its new paint
  doesn't quite continue from the neighbour, the mismatch stays as a hard line on the face
  boundary (seen clearly in one of six inspected joins). Letting it repaint a thin strip of the
  neighbour would give the stitcher an overlap; not built yet.
