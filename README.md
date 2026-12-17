# Matt Gilman Simulator

A lightweight 3D arcade open-world sandbox for mobile Safari (and desktop), inspired by *The Simpsons: Hit & Run*, GTA and Saints Row, with a sunset-and-neon look of its own.

It is 7:30 AM in Tallahassee. Matt has to sprint to his Black Camry in a Southwood apartment complex, tear through Cascades Park and downtown, park outside the EY Office at 210 E College Ave by 8:30 AM, then survive a full workday: Copilot approvals, a backup Scrum facilitator gig, mandatory ground beef and rice, and EY Christmas Connections. Clock out with a high score and earn an ice-cold **RPG** (Rum, Pineapple, and Ginger Ale).

**Play it:** https://colinstephens93.github.io/mattgilmansimulator/

Hosted on GitHub Pages (Settings > Pages > Deploy from branch > `main` / root). Every push to `main` republishes the game.

## Stack

Pure static client-side app. No build step, no backend.

- `index.html` - viewport setup, HUD layout, mini-game modals, script imports
- `style.css` - arcade UI, responsive touch controls, safe-area handling
- `game.js` - Three.js world, Camry physics, walkable EY office, clock, mini-games, Web Audio synth
- `content.js` - the editable joke content: Connections groups, standup rounds, Copilot diffs (see "Editing the content" below)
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
| Change radio station (in the car) | Radio button (right side) | R |
| Photo mode | Camera button (top-right) | C |
| Fast-forward | FAST-FORWARD button | F |
| Pause / mute | Pause and speaker buttons (top-right) | P or Esc / M |

While driving, the stick's horizontal axis steers and pushing it forward is an analog throttle, so you can drive one-thumbed (GAS still gives full throttle). Pulling down while nearly stopped reverses.

The game pauses itself and silences all audio when you switch apps or tabs, and stays paused until you tap RESUME. Mute is remembered between visits.

On a computer with a mouse and keyboard the on-screen stick and buttons are replaced by a controls legend (bottom-left) and an "E" prompt for the current action, and the HUD and mini-games scale up on larger screens. Touching the screen switches back to touch controls; typing switches to keyboard mode again.

### Finding your way

- A yellow readout under the mission shows the distance to the Camry, the office door, or (while driving) the EY office by road.
- While driving to the office, the minimap's dashed guide line follows the roads; if you leave the road to cut across Cascades Park it points straight at the office instead.
- When the objective is off-screen, a pulsing arrow at the edge of the screen points toward it.

### Daily Shift and Free Play

The title screen offers two ways to clock in:

- **Daily Shift** uses today's date to pick the Connections groups, the three standup rounds, the order of the Copilot diffs, where the pickups are scattered, and when Ashlyn calls. Everyone who plays on the same day gets the same shift, so scores are directly comparable. Your best score for each day is saved.
- **Free Play** picks all of that at random each run.

### Best score, achievements and sharing

Your all-time best, today's Daily Shift best and your commute record are saved on the device and shown on the title screen. The results screen calls out new bests and lists any achievements you unlocked.

**Share result card** builds an image of the run (rank stamp, score, Matt's photo, the RPG for an S-rank, and a few stats). On iPhone it opens the share sheet with the image attached; on a laptop it shows the card with **Save image** and **Copy score text** buttons.

There are 21 **achievements** (Early Bird, Speed Commuter, Cone Zone, Threading the Needle, Team Player, Storm Chaser, Shutterbug, Fresh Paint, Perfect Connections, Date Night and more). Open the list from the title screen. Unlocking one mid-run shows a banner.

### Commute record and ghost car

The time from clocking in to parking in the yellow zone is your commute. A timer under the mission shows it while you drive, and your fastest commute is saved. On later runs a see-through **ghost Camry** replays that record drive so you can race it. You can turn the ghost off in Settings.

### Settings

Open **Settings** from the title screen or the pause menu: weather (follow the forecast, always clear, or always rain), volume, steering sensitivity (gentle, normal, sharp), joystick side (swap the stick and buttons for left-thumb play), button size (large buttons for bigger thumbs), ghost car on or off, and screen shake on or off. Settings are saved on the device.

There are no fail states: nothing in the game busts Matt or ends the run early. Missing a window only costs bonus points, and the game ends when all five objectives are done.

## Look and feel

The game has a sunset-and-neon open-world style. All of it is original to this game, with no borrowed logos, fonts, characters, maps or music:

- **Sky and colour:** a gradient sky dome with a sun glow follows the clock. The palette moves from a peach sunrise to a deep blue noon, then a pink-and-violet dusk for date night. Static vignette and warm-tint layers grade the picture, and the screen edges tighten as the Camry picks up speed.
- **HUD:** the clock, a cash-style score (it rolls up as points land) and five heat stars sit top-right. The radar is a rounded square, and the mission line is a glass strip across the top.
- **Cinematics:** each run opens with letterbox bars and a caption ("TALLAHASSEE, 7:30 AM"), and date night gets its own. Finishing an objective shows a big **OBJECTIVE COMPLETE** banner with a sting. Crossing into a new part of town shows the area name bottom-right.
- **Heat:** launching cones, crashing and flooring it off-road earn up to five stars, and at three or more the screen edges flash red and blue. Nothing chases Matt and nothing fails. Once the heat cools off you bank a bonus of 120 points per star you reached ("Heat cleared" on the results screen).
- **Car radio:** three made-up stations, NEON 88.3 (sunset synthwave), TRUNK 101.9 (Panhandle bass) and MAGNOLIA 94.1 (smooth yacht groove), plus RADIO OFF. Every song is generated live with Web Audio, so there are no recordings. It plays only while Matt is driving. Press R or tap the radio button to change station; your station is remembered.
- **Night lights:** windows glow warm, street lamps along the commute light up with pools of light on the road, and neon signs switch on (RailHouse's OPEN and COLD BEER, Magnolia Diner, Live Music, a downtown hotel, the Capital Brew drive-thru and a 24-hour gas sign). They are still on at 7:30 AM and fade out by about 7:50, then come back at dusk for date night.
- **Near misses:** pass close to a moving car (or a pedestrian) at speed without touching it for +75 (+60 for a pedestrian). Chain them within four seconds for a multiplier, up to x5. Each one adds a little heat.
- **Title screen:** sunset key art with a striped sun, palm silhouettes and a glass title card.

## Side jobs (optional, on the morning commute)

Two cyan rings on the way to work offer optional side jobs, marked C and P on the radar. Neither one is required, and both end when Matt badges in.

- **Coffee run:** roll slowly (under about 9) through the Capital Brew drive-thru on the corridor to pick up four cold brews. Every hard crash spills one. Parking in the EY zone delivers them for 75 points per cup, plus 150 if none spilled.
- **Carpool:** stop at the bus stop on the cross street past Cascades Park to pick up a coworker. Who it is changes each shift and is the same for everyone on a Daily Shift. Drop them at the EY zone for 300 points, minus 50 per crash (never under 100), plus 100 for a smooth ride. Riders react out loud to crashes and near misses.

A status line under the commute timer shows the job in progress. Finishing both in one shift unlocks **Team Player**.

## Garage

Every finished shift adds its score to your **garage wallet**, which is saved on the device and shown on the title and results screens. If you played before the garage existed, your wallet starts with your best score, up to $6,000.

Open **GARAGE** from the title screen to spend it on the Camry. Tap an item to preview it on the real car, which spins in the 3D world (drag to rotate it). Then buy it, equip something you already own, or see how much more you need. **PREVIEW: NIGHT** shows the car after dark, which is where underglow shines.

| Upgrade | Options | Price |
|---|---|---|
| Paint | Midnight Black (stock), Pearl White, Chrome Silver, Garnet Red, Gulf Teal, Sunset Orange, Flamingo Pink, Neon Violet, Capitol Gold | $800 - $5,000 |
| Rims | Stock Silver, Gloss Black, Gold, Hot Pink, Electric Teal | $600 - $1,500 |
| Underglow | None, Pink, Teal, Gold, Lime, Violet (pulses softly, much brighter at night) | $2,500 |
| Window tint | Stock, Limo, Sunset, Ice | $800 - $1,200 |

Your look is used for the whole shift, including photo mode. Your first purchase unlocks **Fresh Paint**.

## Weather

Every shift gets a Florida forecast. On a Daily Shift it's the same for everyone that day, and it shows as a toast a few seconds into the run.

- **Morning showers** (about 40% of shifts) on the commute, clearing up around 8:20.
- **Afternoon thunderstorms** (about half of shifts) start at 2:30, 3:00, 3:30 or 4:00 PM and are still going for date night.

Rain greys the sky and pulls the fog in. It turns on the street lamps, windows and Camry headlights, and shows as rain streaks around Matt. Wet roads look darker, throw spray behind the Camry, give about 40% less sideways grip and longer braking, and stay wet for a while after the rain stops. In storms, lightning flashes and thunder rolls (no flashes with Reduce Motion). Indoors at EY you hear the rain muffled through the windows. The HUD shows conditions and temperature under the heat stars. Parking at EY in the rain unlocks **Storm Chaser**. Settings can force always clear or always rain.

## Photo mode

Press **C** or tap the camera button to freeze the shift and get a free camera around Matt (or the Camry):

- **Camera:** drag to orbit, and pinch or scroll to zoom. On a keyboard, WASD orbits and Q/E zoom.
- **Filters:** None, Vivid, Golden Hour, Neon Nights and Noir. Tap one, or press 1-5.
- **Caption:** an optional caption frame adds the game title, the location, the time and the weather.
- **Nameplate:** you can hide Matt's nameplate.
- **Taking the picture:** the shutter (or Space) saves a full-resolution JPEG with the filter baked in. On iPhone you can share it straight from the preview; on a computer use Save image.
- **Leaving:** C, Esc or EXIT returns to the game. The clock doesn't move while you're in photo mode.

## Ashlyn's call and date night

Sometime between roughly 9:20 AM and 1:00 PM (once Matt has badged in) Ashlyn from RailHouse Tavern calls and asks him out. He can answer and accept (+300) or politely decline (+150). Declining the ringing call, or letting it ring for 20 seconds, sends it to voicemail (no points). The call always comes before the day can end; if Matt finishes everything first, it rings as he clocks out.

If he accepted, clocking out at 5:00 PM offers an optional **evening epilogue**: Matt walks out to the Camry and drives to RailHouse Tavern (on the road past Cascades Park) as the sun sets and the headlights come on. Park in the pink zone and meet Ashlyn at the door by 6:00 PM for an on-time bonus (arriving later still earns a little), then choose a drink. You can also skip straight to your results.

The sky follows the clock: a sunrise during the commute, full daylight by 8:30, and golden light through the office windows in the afternoon.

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
| 5:00 - 6:00 PM | Optional: date night at RailHouse Tavern (only if Matt accepted the date) |

When nothing is available until the next event, a **Fast-Forward** button appears and pays out bonus points for each minute saved.

### Meters

- **Copilot Tokens:** +8% per approved diff, +35% for approving a hallucinated one, cools at 4% per second when you pause. At 100% the laptop locks for 12 seconds, unless you sprint to **Amy Jones**, who appears somewhere in the office holding a floating Credit Request; grabbing it replenishes your tokens and awards credits (bonus points). The lock lifts on its own either way.
- **Hunger:** drains 0.4% per second (faster while sprinting) until lunch is eaten. Under 30% you slow down and your stomach growls. At 0% Matt stays slowed until he eats. Eating lunch grants the golden "Clean Bulk" speed buff.

### Scoring and ranks

Objectives, arrival time, cones launched, Capitol drifts, collectibles (Golden Tupperware, Copilot Credits, Cold Brew, Golden EY Badges) and time remaining all count.

| Rank | Score | Result |
|---|---|---|
| S | 5,000+ | THE RPG unlocked, confetti and fanfare |
| A | 3,000 - 4,999 | Promoted, but no RPG |
| Clocked Out | under 3,000 | All five objectives done, no promotion |

## The office

The EY office has coworkers: three heads-down at their desks, two already waiting in the conference room for standup, and one doing laps of the floor with a coffee. The back wall has windows onto College Ave that change colour with the time of day.

## Editing the content

`content.js` holds the jokes, so you can change them without touching the game code:

- `connections`: each group has a `name` and exactly 4 `items`. Each shift uses 4 groups. Keep items short (they sit on small tiles), and don't reuse an item in two groups (a group that repeats an item already chosen is skipped).
- `standup`: each round has `who`, `say`, the right reply `ok`, and exactly 2 wrong replies in `bad`. Each shift uses 3.
- `carpool`: riders for the carpool side job. Each has a `name`, a `team`, a pickup line `hi`, a list of `bump` reactions to crashes, a list of `near` reactions to near misses, and a drop-off line `bye`.
- `copilotValid` / `copilotTraps`: `[title, diff]` pairs. Start diff lines with `+` or `-` and separate lines with `\n`. About 1 in 5 cards is a trap.

Changing these lists changes which puzzles each Daily Shift date gets, so edit them before people compare scores for a day rather than during it.

## Running locally

Any static file server works (the page needs to be served over `http://` so the portrait loads cleanly into WebGL):

```
python3 -m http.server 8000
```

then open `http://localhost:8000`.

## Notes for iPhone Safari

The viewport is locked, `touch-action: none` / `user-select: none` suppress zoom and selection, the pixel ratio is capped at 2, and audio unlocks on the first tap on the title screen.

On iPhone Safari the title screen suggests **Share > Add to Home Screen**; launched from the Home Screen the game runs full-screen with its own icon. The first time you play in portrait, a tip suggests turning the phone sideways for a wider view (portrait is fully supported). If the system **Reduce Motion** setting is on, looping animations, camera shake and confetti are turned off.
