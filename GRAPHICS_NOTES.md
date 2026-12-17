# Graphics Enhancement Notes

Branch: `graphics-enhancement` (based on `main` @ `419231a`). No build step, no npm
dependencies, no CDN; static GitHub Pages deployment is unchanged.

## Phase 1 — Lighting, shading, shadows

### Renderer colour pipeline
- `renderer.outputEncoding = THREE.sRGBEncoding` and
  `renderer.toneMapping = THREE.ACESFilmicToneMapping`, exposure tuned to `1.32`.
- Authored sRGB hex colours are converted once to linear (`lin()`), including all
  materials, sky/zenith keys, sun/hemisphere light colours, dynamic neon/lamp/tail-light
  updates and garage paint/rim/tint/underglow colours. Canvas colour maps (road, facades,
  labels, boards, nameplates, signs, sky sprite tags, etc.) are marked `sRGBEncoding`.
- The sky dome shader now runs through the renderer's tone-mapping and sRGB output
  chunks. A small CPU copy of the ACES + sRGB transform computes the display-space
  horizon colour so `scene.background` and `scene.fog.color` match the sky dome exactly
  (Three r128 applies fog after encoding, and clear colour is written directly).
- Initial exposure `1.12` looked too dark after the linear conversion; raised to `1.32`.

### Real sun shadows
- `renderer.shadowMap.enabled = true`, `THREE.PCFSoftShadowMap`.
- Single directional sun shadow with a tight orthographic frustum (`±65`, ~130 units
  across, near 1 / far 360), bias `-0.0006`, normalBias `0.035`.
- The shadow focus follows the player on foot, the Camry while driving/title, and the
  player's world position inside the EY interior. Sun position follows the same clock
  curve as the sky dome, so shadows track the sun through morning/noon/dusk/night.
- Shadow resolution starts at 2048 on desktop (capped by GPU max texture size) and 1024
  on mobile UAs. It is hooked into the existing adaptive-resolution FPS stepper:
  dropping a DPR step (slow frames) also drops shadow res 2048 -> 1024; returning to max
  DPR restores it. The adaptive-resolution system itself is untouched.
- `markShadows()` decides cast/receive flags before merging. Opaque lit meshes cast and
  receive; flat ground/road planes receive only; transparent/additive/unlit decals and
  sprites are excluded. `mergeStatic()` now propagates per-bucket cast/receive flags to
  merged meshes. Apply flags to the static world before the main merge, and to dynamic
  groups (Camry, Matt, NPCs/peds, traffic cars, collectibles, cones, coolant) before
  their own merges. The ghost car is explicitly excluded from casting.
- Time-of-day: sun direction, colour and intensity plus hemisphere intensity follow the
  existing `SKY_KEYS`/`updateSky` clock; day/dusk/night samples were checked visually.

### Materials converted to lit materials
- `M()` (formerly `MeshToonMaterial` with a gradient map) is now
  `MeshLambertMaterial` by default, and automatically switches to
  `MeshPhongMaterial` when `specular`/`shininess` options are supplied.
- Camry paint, glass and rims became own-material Phong surfaces (garage repaint/tint
  still mutate the same materials through `applyLook`, now in linear colour).
- Building facades (`facadeMat`) became Phong with sRGB map + emissive map; the park
  amphitheatre shell, interior/conference glass and EY glass became Lambert/Phong.
- Road/intersection planes converted from `MeshBasicMaterial` to `MeshLambertMaterial`
  with sRGB canvas textures; ground and park became lit grass materials.

### Deliberately left unlit (`MeshBasicMaterial` / shader / sprites)
- Sky dome shader (emissive backdrop, tone-mapped/encoded in shader).
- Neon sign panels + additive halos, lamp heads (`NIGHT.head`) and additive light pools
  (`NIGHT.pool`).
- Headlights/taillights on the Camry and traffic cars, headlight beam, underglow decal.
- Warm/lit building windows (TAV, café kiosk), interior screens/whiteboard, dynamic
  interior office window plane (`winMat`).
- Zone/door/TAV/side-job/mission rings and arrow markers, collectible name tags,
  nameplates and all `SpriteMaterial` labels.
- Blob contact shadows under Matt/Camry (kept as soft grounding aid alongside real
  shadows), smoke puffs, rain lines, ghost car, coolant halo.
- All text/label planes (`labelPlane`) and facade/sign textures remain unlit artwork.

## Phase 2 — Blender palm GLB hero asset

- Authored with Blender 4.0.2 headless via `tools/make_palm.py`:
  `blender --background --python tools/make_palm.py` (the bundled glTF exporter needs
  `numpy`; on this VM it was supplied from a temporary workspace path, not added to the
  project).
- Output: `assets/palm.glb` — 52,124 bytes, 582 vertices / 690 faces / **744 triangles**
  (< 3,000), one mesh with 2 primitives/materials (`PalmTrunk`, `PalmFrond`):
  8-segment 6-sided tapered curved trunk, 10 drooping fronds with top and underside
  geometry, and 4 low-poly coconuts. Origin is at the trunk base.
- Vendored `vendor/GLTFLoader.js` from Three r128 examples/js; loaded from `index.html`
  before `content.js`/`game.js`. No CDN.
- `addPalm()` now records the 23 palm spots and their collision circles. After the
  world's synchronous merge, `loadPalmAsset()` loads `assets/palm.glb` asynchronously.
  On success the model is cloned to every spot with deterministic scale/rotation
  variation, its materials are swapped to the game's shared Lambert trunk/frond
  materials, and the grove is merged by material/map-cell into `ext` so it costs only a
  handful of draw calls.
- Silent fallback: missing loader, load error, or empty model calls `buildCodePalms()`,
  which recreates the original code-built cone palms at the same 23 spots (same
  collisions) and merges them the same way. On the required `file://` test Chromium's
  XHR to the local GLB is blocked, and the fallback ran with `source:"code"` and zero
  page errors; over local HTTP `assets/palm.glb` returned 200 and rendered with
  `source:"gltf"`.
- The code-built Camry was not touched, so the garage feature set is unchanged.

## Phase 3 — Polish

- Added a small deterministic 256x256 procedural grass canvas texture (soft colour
  mottling + fine blade speckles) applied to the ground and park planes as repeating
  Lambert maps with anisotropy, replacing the flat single-colour lawns. No new draw
  calls; slightly more texture sampling on two large surfaces only.
- Removed the now-unused toon gradient `DataTexture` left over from Phase 1.

## Testing and performance

- `node --check game.js` passes on the final branch.
- Headless Chromium test on a fresh `git archive HEAD` copy (Playwright-free, local
  Chromium 159 with SwiftShader): game boots (`MGS_BOOTED` true), `MGS.startGame()` runs,
  `G.mode === "play"`, `G.loc === "ext"`, zero page errors/unhandled rejections, and the
  screenshot shows the in-game world (not title/error screen).
- Draw calls measured on the live page:
  - `renderer.info.render.calls` (main pass) is **~77–91** in the tested gameplay views
    (required on-foot start screenshot reports 91; downtown car/palm view 49–77), well
    below the ~260 target. The title/menu orbit measured ~182 due to its wider view.
  - Note: Three r128 resets `renderer.info` *after* the shadow-map pass, so
    `info.render.calls` excludes shadow draws. Manual instrumentation of a full frame
    showed **~179–193 total GPU draw calls including the shadow pass** (shadow pass adds
    roughly 65–102 calls depending on view, with ~30–34k triangles including shadows).
- Merged static world: `ext` now merges 1,444 meshes into 232 buckets before the merged
  palm grove is added (baseline was 1,628 meshes / 243 buckets including the old
  23×8-mesh code palms); `int` unchanged at 83 meshes / 34 buckets.
- Mobile safeguards retained: adaptive DPR system untouched; mobile initialises shadow
  maps at 1024 and the FPS stepper drops 2048 -> 1024 if frames stay slow. No gameplay,
  controls, HUD layout, `content.js`, garage feature set, `mergeStatic` or
  adaptive-resolution logic was removed.
- Things tried/adjusted and not kept: nothing of the final implementation was reverted;
  the only iterative retune was exposure/sky matching (1.12 -> 1.32) after linearising
  the palette. Replacing the Camry with a model and embedding the GLB as base64 were
  considered and rejected (garage/materials preservation and the required independent
  asset + silent fallback).

## Phase 4 — GTA push: reflections, wet roads, bloom, surface detail

### 4A — Environment reflections + PBR hero materials
- Built a 512x256 equirectangular environment canvas from the same linear sky palette
  `updateSky` uses (`skyCol`/`zenCol`/`sun.color`/`_sunDir`, sun glow, rain-greyed sky, plus
  a subtle night horizon city/neon band so night paint and wet roads pick up the strip).
  It is baked through r128 `PMREMGenerator.compileEquirectangularShader()` /
  `fromEquirectangular()` and stored on `scene.environment`. The equirect texture uses
  linear radiance (`LinearEncoding`), and the PMREM output is regenerated only when the
  key `floor(gameMinute / 20) | round(WX.rain * 6)` changes — never per frame.
- Converted the hero surfaces from Phong/Lambert to `MeshStandardMaterial` (same material
  instances so the garage still mutates them in `applyLook`, now via a cached `stdMat()`
  helper):
  - Camry paint: `roughness .34`, `metalness .18`, `envMapIntensity 1.2`
  - Camry glass: dark `0x24344a`, transparent `opacity .55`, `roughness .08`,
    `metalness .85`, `envMapIntensity 1.4`
  - Camry rims: `roughness .24`, `metalness .9`, `envMapIntensity 1.3`
  - Camry chrome bumper strip: `roughness .18`, `metalness .92`, `envMapIntensity 1.35`
  - Traffic/parked sedans: paint `roughness .4`, `metalness .2`, `envMapIntensity 1.05`;
    glass `0x2a3a52`, `roughness .08`, `metalness .85`, `envMapIntensity 1.35`
  - Delivery van paint/glass: same glossy treatment (`roughness .42/.08`); golf cart
    white/green body `roughness .36/.38`, `metalness .1`, `envMapIntensity 1.0`, posts
    `roughness .42`, `metalness .35`.
- Matte world geometry stays `MeshLambertMaterial` (`M()` unchanged); only reflective
  hero surfaces and roads use Standard.
- Garage test: every paint (black/white/silver/red/teal/orange/pink/violet/gold), rim
  (silver/black/gold/pink/teal), tint (stock/limo/sunset/ice) and underglow slot
  (none/pink/teal/gold/lime/violet) was applied through `applyLook`; colours/opacity/
  underglow visibility all still update correctly on the Standard materials.

### 4B — Wet roads
- Road strips and intersections now use `MeshStandardMaterial` instead of Lambert and
  respond to the existing `WX`/`NIGHT` state (no new weather system).
- Added `updateRoadSurface()`, keyed by quantised wetness and night/rain glow; it runs
  from `updateWeather()` and `updateNight()` and only mutates when the key changes.
  Dry daytime: `roughness .95`, `metalness 0`, `envMapIntensity .2` (matte). Gloss factor
  is `max(wet, nightGlow * .45)`, ramping to `roughness .13`, `metalness .28`,
  `envMapIntensity 1.55` at full wet/night. The existing wet asphalt darkening colour
  lerp is preserved. Dry night gets a partial gloss (.45), wet day/night gets full gloss.

### 4C — Post-processing with quality tiers
- Vendored the r128 `examples/js` post chain under `vendor/`: `EffectComposer.js`,
  `RenderPass.js`, `ShaderPass.js`, `UnrealBloomPass.js`, `CopyShader.js`,
  `LuminosityHighPassShader.js` (loaded from `index.html`; no CDN, no build step).
- Chain: `RenderPass` -> `UnrealBloomPass` -> final `ShaderPass` copy. Composer render
  targets use `sRGBEncoding`, so the scene goes through the Phase 1 ACES + sRGB pipeline
  once into the target and the final CopyShader writes those display values raw. No double
  tone mapping or double gamma. Screenshot comparison at the same deterministic day scene:
  composer ON (bloom threshold disabled) vs OFF gave mean absolute difference 0.64/255
  (mean RGB within ~0.3/255; remaining 1.2% >16 pixels are AA edge differences because the
  composer target is not MSAA). With bloom active, day ON vs OFF mean abs diff was
  0.73/255; night ON vs OFF 1.36/255 mean abs with visible window/neon/lamp halos.
- Bloom parameters: `strength .42`, `radius .48`, `threshold .89` (display-space luma
  high-pass). Started at `.88`, but the sunlit white golf cart peaked at ~.883 and bloomed;
  `.89` excludes white bodywork while still passing lit windows (~.92 luma), white neon
  highlights, headlights and lamp heads (~.90). HUD is DOM and stays crisp.
- Quality tiers: `QUALITY.tier` 2 = full post + bloom, 1 = plain renderer (bloom off /
  composer bypassed), 0 = plain renderer after the lowest DPR step. Desktop starts at
  tier 2. Hooked into the existing `trackFps`/DPR stepper: two slow (<40fps) 2s windows
  drop a tier (and still step DPR/shadow as before); four fast (>55fps) windows restore a
  tier once DPR is back at max. The stepper now also runs tier logic when `DPR_MAX <= 1`.
  `composer.setPixelRatio` follows every DPR step and `resize()` updates composer size.
  Mobile UAs (`MOBILE_GFX`) cap `QUALITY.max` at 1 and never construct the composer at all,
  so Mobile Safari can never get stuck with a post chain; a simulated iPhone Safari UA
  test reported `post().composer === false`, `tier 1`, `max 1`, dropping to 0 under low FPS.
  Tier stepping test on desktop: 2 -> 1 -> 0 on slow windows, 0 -> 1 -> 2 on fast windows.

### 4D — Surface detail via Blender
- `tools/make_pbr_maps.py` (run with `blender --background --python
  tools/make_pbr_maps.py`) generates seamless periodic value-noise height fields and
  writes 256x256 PNGs: `assets/asphalt_normal.png`, `assets/asphalt_rough.png`,
  `assets/concrete_normal.png`, `assets/concrete_rough.png`.
- Blender attempt / fallback: Cycles `NORMAL`/`ROUGHNESS` baking of a Bump node returned
  flat/zero maps in this Blender 4.0.2 headless build, so the script falls back to
  computing tangent-space normals directly from the periodic height field (central
  differences with wrap-around) and encoding normal/roughness PNGs through Blender's
  image API. This is the height-field fallback, not a Cycles bake.
- Applied to road materials (`normalScale .5`, repeat scaled to road geometry ~7 world
  units per tile) and shared concrete curb/sidewalk Standard materials (`roughness .92`,
  `metalness 0`, `envMapIntensity .25`, `normalScale .45`, repeat 24x1). The concrete
  materials are shared so draw-call buckets do not increase. Maps are attached only once
  both normal and roughness images have decoded (prevents black roughness-map flash on a
  slow/failed load). Over local HTTP all four PNGs returned 200 and 17 road/sidewalk
  meshes (12 shared materials) had both maps attached; in the headless file:// virtual-time test image decode
  did not complete before capture, so that run used the unmapped fallback look with no
  errors. No SSAO added.

### Phase 4 testing and performance
- `node --check game.js` passes; every subphase was tested on a fresh `git archive HEAD`
  copy with headless Chromium, `MGS.startGame()`, zero page errors/unhandled rejections
  and the in-game world visible. Final file:// test: booted, mode `play`, loc `ext`, errors
  `[]`. HTTP final screenshot runs also reported errors `[]` and loaded the GLB palms/maps.
- Main-pass draw calls on the final start view (on-foot Southwood start camera, measured
  by rendering the scene pass directly; composer RenderPass draws the same scene pass):
  **96 calls / 19,290 triangles**, well under the ~280 cap. Total GPU draw calls including
  the shadow pass: **198 calls / 34,438 triangles** (shadow pass ~102 calls / ~15,148 tris).
  The post chain adds only fullscreen quad draws (~14 for bloom + final copy), zero added
  scene draw calls. Note r128 resets `renderer.info` per `renderer.render` call, so with
  the composer active the public `renderer.info.render.calls` reads 1 (the last copy quad);
  the 96 figure is the actual scene-pass count.
- Required screenshots saved in repo root as untracked PNGs: `mgs-p4-garage.png`
  (garage day preview, black Camry showing sky/environment reflections),
  `mgs-p4-day.png` (in-game start view), `mgs-p4-night.png` (in-game TAV night view with
  wet roads, lit windows/neon bloom) — captured from a fresh archive copy served over
  local HTTP so GLB palms and PNG maps load.
- Things tried/adjusted: bloom threshold .88 -> .89 after day white cart bloom;
  Cycles Blender bake abandoned for the height-field fallback; lazy PBR map attachment
  added after observing file:// decode timing. No gameplay, controls, HUD, content.js,
  garage feature set, `mergeStatic` or adaptive-resolution logic was removed.

### 4E — Paint colour-fidelity fix
- Camry paint `envMapIntensity 1.2 -> 0.7` (`roughness .34`, `metalness .18` unchanged) plus a paint-only PMREM baked from the same sky equirect desaturated 85% toward luma and cooled (`r*0.92, g*0.98, b*1.08`); `scene.environment` for glass/chrome/rims and other vehicles is untouched.
- Verified with `applyLook` garage captures: Midnight Black reads black with cool sky highlights while Pearl White, Garnet Red and Capitol Gold still read correctly; `mgs-p4e-garage.png` captured from fresh `git archive HEAD` in headless Chromium with zero page errors.
