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
