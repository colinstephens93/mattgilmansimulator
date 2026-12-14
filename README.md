# Matt Gilman Simulator

A lightweight 3D arcade open-world sandbox for mobile Safari (and desktop), inspired by *The Simpsons: Hit & Run*, GTA and Saints Row.

It is 7:30 AM in Tallahassee. Matt has to sprint to his Black Camry in a Southwood apartment complex, tear through Cascades Park and downtown, park outside the EY Office at 210 E College Ave by 8:30 AM, then survive a full workday: Copilot approvals, a backup Scrum facilitator gig, mandatory ground beef and rice, and EY Christmas Connections. Clock out with a high score and earn an ice-cold **RPG** (Rum, Pineapple, and Ginger Ale).

**Play it:** https://colinstephens93.github.io/mattgilmansimulator/

Hosted on GitHub Pages (Settings > Pages > Deploy from branch > `main` / root). Every push to `main` republishes the game.

## Stack

Pure static client-side app. No build step, no backend.

- `index.html` - viewport setup, HUD layout, mini-game modals, script imports
- `style.css` - arcade UI, responsive touch controls, safe-area handling
- `game.js` - Three.js world, Camry physics, walkable EY office, clock, mini-games, Web Audio synth
- `vendor/three.r128.min.js` - Three.js r128, bundled (byte-identical to the cdnjs copy, MIT licence header inside) so the game never depends on a third-party CDN
- `manifest.webmanifest`, `icons/` - Home Screen / install icons and full-screen launch settings
- `matt.png` - Matt's headshot (HUD reaction portrait, 3D nameplate billboard, title and victory screens). If it is missing or renamed, a canvas cartoon avatar is used instead.

### Performance notes

The world is built from about 2,000 small meshes. Right after building, `mergeStatic()` bakes every static mesh into one mesh per material per map cell, and the traffic cones are drawn as two instanced meshes, which takes the commute from roughly 1,050-1,250 draw calls per frame to about 200-220 with the same look. Anything that moves, animates or changes material is excluded from merging; if you add a new animated object to the world, add it to the `skip` set passed to `mergeStatic()` (or add it after the merge runs).

Rendering resolution starts at up to 2x and steps down (to no lower than 1.25x) if the frame rate stays under 40 fps, then climbs back when there is headroom.

If the game can't start (files didn't load, no WebGL, or an error during setup), a reload screen explains what happened instead of leaving a blank page.

## Controls

| | Touch | Desktop |
|---|---|---|
| Move / steer | Dynamic joystick (bottom-left) | WASD / arrows |
| Drive | Push the stick forward or hold GAS (green), BRAKE / DRIFT (red), EXIT CAR | W gas, Space brake/drift, E exit |
| On foot | SPRINT (yellow), INTERACT (green, label changes by ring) | Shift sprint, E interact |
| Copilot review | REJECT / APPROVE | Left arrow or A / Right arrow or D |
| Standup | Tap an answer | 1 / 2 / 3 |
| Microwave and eating | Mash the button | Space |
| Leave the laptop or breakroom | STEP AWAY / BACK | Esc |
| Phone call | Buttons on the call card | Y answer or accept, N decline |
| Fast-forward | FAST-FORWARD button | F |
| Pause / mute | Pause and speaker buttons (top-right) | P or Esc / M |

While driving, the stick's horizontal axis steers and pushing it forward is an analog throttle, so you can drive one-thumbed (GAS still gives full throttle). Pulling down while nearly stopped reverses.

The game pauses itself and silences all audio when you switch apps or tabs, and stays paused until you tap RESUME. Mute is remembered between visits.

On a computer with a mouse and keyboard the on-screen stick and buttons are replaced by a controls legend (bottom-left) and an "E" prompt for the current action, and the HUD and mini-games scale up on larger screens. Touching the screen switches back to touch controls; typing switches to keyboard mode again.

### Finding your way

- A yellow readout under the mission shows the distance to the Camry, the office door, or (while driving) the EY office by road.
- While driving to the office, the minimap's dashed guide line follows the roads; if you leave the road to cut across Cascades Park it points straight at the office instead.
- When the objective is off-screen, a pulsing arrow at the edge of the screen points toward it.

### Best score and sharing

Your best score and rank are saved on the device and shown on the title screen. The results screen calls out a new personal best and has a **Share score** button (the share sheet on iPhone, copy to clipboard elsewhere).

There are no fail states: nothing in the game busts Matt or ends the run early. Missing a window only costs bonus points, and the game ends when all five objectives are done.

## Random event

Sometime between roughly 9:20 AM and 3:10 PM (once Matt has badged in) Ashlyn from RailHouse Tavern calls and asks him out. He can answer and accept (+300) or politely decline (+150). Declining the ringing call, or letting it ring for 20 seconds, sends it to voicemail (no points). None of it affects whether you can finish the day.

## Workday timeline

1 real second = 1 in-game minute, except the morning commute (7:30 - 8:30 AM) which runs at one-third speed (hunger drains slower too), so you get about 3 real minutes to reach the office.

| Time | Event |
|---|---|
| 7:30 AM | Start in Southwood |
| 8:30 AM | Target arrival: park in the yellow zone, walk in, badge in at the turnstile (arriving later just forfeits the arrival bonus) |
| 8:30 - 1:30 PM | Approve 10 Copilot completions (approve the good diffs, reject the hallucinated ones) |
| 10:15 - 11:00 AM | Backup Scrum Facilitator standup (3 rounds, 4 seconds each) |
| 11:00 AM - 1:30 PM | Microwave and eat the mandatory ground beef and rice |
| 1:30 - 5:00 PM | EY Christmas Connections |

When nothing is available until the next event, a **Fast-Forward** button appears and pays out bonus points for each minute saved.

### Meters

- **Copilot Tokens:** +8% per approved diff, +35% for approving a hallucinated one, cools at 4% per second when you pause. At 100% the laptop locks for 12 seconds, unless you sprint to the floating **Credit Request from Amy Jones**, which replenishes your tokens and awards credits (bonus points). The lock lifts on its own either way.
- **Hunger:** drains 0.4% per second (faster while sprinting) until lunch is eaten. Under 30% you slow down and your stomach growls. At 0% Matt stays slowed until he eats. Eating lunch grants the golden "Clean Bulk" speed buff.

### Scoring and ranks

Objectives, arrival time, cones launched, Capitol drifts, collectibles (Golden Tupperware, Copilot Credits, Cold Brew, Golden EY Badges) and time remaining all count.

| Rank | Score | Result |
|---|---|---|
| S | 5,000+ | THE RPG unlocked, confetti and fanfare |
| A | 3,000 - 4,999 | Promoted, but no RPG |
| Clocked Out | under 3,000 | All five objectives done, no promotion |

## Running locally

Any static file server works (the page needs to be served over `http://` so the portrait loads cleanly into WebGL):

```
python3 -m http.server 8000
```

then open `http://localhost:8000`.

## Notes for iPhone Safari

The viewport is locked, `touch-action: none` / `user-select: none` suppress zoom and selection, the pixel ratio is capped at 2, and audio unlocks on the first tap on the title screen.

On iPhone Safari the title screen suggests **Share > Add to Home Screen**; launched from the Home Screen the game runs full-screen with its own icon. The first time you play in portrait, a tip suggests turning the phone sideways for a wider view (portrait is fully supported). If the system **Reduce Motion** setting is on, looping animations, camera shake and confetti are turned off.
