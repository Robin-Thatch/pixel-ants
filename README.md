# Pixel Ants

A cozy-casual **reverse coloring** puzzle: a complete pixel-art mandala sits on the mat, and a team of hungry ants dismantles it one block at a time. Every ant removes exactly one block of its own color — but only blocks that can be reached from the outside. Open a corridor to a buried color and that's a **breakthrough**.

Endless procedurally generated levels, deterministic seeds, no fail state, and a guarantee that every level can always be solved. Pure HTML, CSS and vanilla JavaScript — no frameworks, no build step, no external assets, no audio, no network requests. Works offline as a Progressive Web App (PWA).

## Play

- **Directly:** open `index.html` in any browser (works from `file://`).
- **Install as app:** use the browser's "Add to Home Screen" / install button for a full-screen, offline-capable experience.

## How to Play

At the start of each level the mat shows a finished pixel mandala made of chunky colored blocks, arranged in concentric layers. Outer bands seal the colors inside them. Ants arrive in colored batches shown as round pucks in the tray.

1. **Tap a first-row tray circle** to send its ants into a free **slot**. The tray has **4 independent columns**: only the top circle of each column is playable, and the rows below are planning rows. Removing the top circle pushes the rest of that column up on its own.
2. The slot releases one ant at a time. Each ant walks out of its slot circle, follows the dotted **ant road** around the mat, steps onto the board at the border cell closest to its target, walks the open corridor to the nearest reachable block of its color, takes the block, and carries it along the same road up to the **hole at the top of the board**. There is no fixed spawn gate — the entry point is wherever the ant fits best on the way to its block.
3. **Blocks are only reachable from the outside.** A block is accessible when an open path through the mat (empty cells) connects it to the grid edge. Enclosed inner colors are sealed until you remove outer blocks to open a corridor — a **breakthrough**.
4. **Stalls:** if a slot's color has no accessible block, that slot stalls (its ant perches on the slot circle and bobs, the puck pulses, a small pip appears). It resumes automatically as soon as a breakthrough exposes a block of its color. **Loaded circles stay on the board — there are no take-backs.** Tapping a loaded slot only reminds you of that; the circle cannot be returned to the tray.
5. **Linked circles:** discs joined by thin rods form a group of 2–3 circles across different columns (links happen occasionally, not on every circle or level). A group can only be played when **every member is in the first row** and there is one free slot per member. Dispatching first slides all occupied slots to the left (preserving their order) so the group always lands in **consecutive slots** — e.g. `x1 o x1 o` compacts to `x1 x1 o o` before the group fills `x1 x1 x2 x2`. Dispatching keeps the connection alive through the slot circles: the group only resolves when **all its circles are empty** (a finished circle waits in its slot while the others finish). If there are not enough free slots nothing is released — the group shakes and a hint says how many slots it needs. Tray rods route around non-member circles and non-members keep a neutral dashed ring, so a circle sitting between linked members never reads as part of the group.
6. **Clear every block** to complete the level. A level is only ever **solved or not solved** — there is no timer, no par time, no stars and no score, so playing at your own pace or at 2×/3× never changes your record.
7. **You have to look at the board.** Buried colours stall their slot, and the tray opens with a few buried-colour pucks, so blindly loading the next puck clogs every slot. Read the mandala and pick a colour that touches the outside — a clogged slot never comes back.

### Dead ends and losing

A level is only ever **solved or lost** — there is no timer, no par time and no score.

If **no legal move can clear another pixel** — every loaded circle is stalled and no first-row circle or dispatchable linked group can reach an accessible block — the game detects the dead end and asks **“Use a booster?”**:

- Pick any booster you still have charges for (Bonus Ants, Ant Blast and Extra Slot usually break the deadlock; Auto-Load or Quick Finish are offered too, and are no-ops with a toast if nothing can be done).
- If the booster unsticks the board, play continues.
- If the board is still stuck, the prompt returns with the remaining charges.
- Choose **Accept loss** to end the run: the level shows a *Level Lost* overlay with **Retry Level** and **Levels**. Nothing is marked solved and your unlocked levels are untouched; the resume snapshot for that run is dropped.

You can never return a loaded circle to the tray, so a run's mistakes stick — the loss prompt is the only way out besides a booster.

### Boosters

Each level starts with **2 charges of each booster** (no purchases, no currency). Charges reset when a level is started fresh or restarted, and are preserved when resuming a saved snapshot.

| Booster | Icon | Effect |
| --- | --- | --- |
| **Bonus Ants** | stack with plus | Removes up to 12 random accessible blocks in a quick swarm. |
| **Auto-Load** | crossed arrows | Fills empty slots with random first-row unlinked circles whose colors have accessible blocks; leaves linked groups intact and shuffles the tray columns. |
| **Quick Finish** | funnel | For every loaded slot, removes up to its outstanding ants' worth of accessible blocks of its color, cancels its walking ants and frees the slot. Leftover counts stay if not enough accessible blocks exist. |
| **Ant Blast** | cannon | Removes up to 25 accessible blocks, biased toward the colors with the most accessible blocks. |
| **Extra Slot** | pocket with plus | Adds one extra active slot pocket for the current level (up to 6 total). |

Holding any booster button for a moment (touch or mouse) shows a small popover with that booster's description; on keyboard focus the same info appears. The same descriptions are listed inline in the **No moves left** prompt.

Removal boosters only ever remove currently accessible blocks, and all boosters preserve the ant-accounting invariant: for every color, `remaining blocks = tray puck ants + slot puck ants + walking ants`.

### Slots

Every level starts with **3 active slots** — there are no level-based slot unlocks. The slot row only shows the active pockets for the current level. The maximum linked group size is 3 and every level has at least 3 active slots, so a group can always be dispatched once enough slots are free — but early on that may mean having none loaded. Because every group starts across distinct columns on one planning row, its columns can always be advanced independently to bring all members into the first row together. If a level feels tight, use the **Extra Slot** booster (2 charges per level) to add an active pocket for that level; booster-added slots are preserved in the saved snapshot.

### Speed, pause and progress

- **Speed pill (`x1 »`)** cycles 1× → 2× → 3× → 1×. It scales ant movement, spawn rate and animations only — there is no timer to affect. The choice is persisted.
- **Pause button** opens Resume, Restart Level, How to Play, Levels and Reset All Progress.
- **Levels picker** shows levels 1…latest unlocked (plus a short preview of locked ones) with a tick for solved levels (solved / not solved) and a "Jump to Level N" shortcut.
- Progress auto-resumes: reopening the game restores the saved in-progress level snapshot, or starts the latest unlocked level (level 1 on a fresh save).

## Controls

| Input | Action |
| --- | --- |
| Tap / click a first-row tray circle | Load it into the first free slot (linked group: compact occupied slots left, then fill consecutive slots after them; requires all members in the first row and enough slots) |
| Drag a first-row tray circle onto a slot | Load into that specific slot (linked groups compact occupied slots left, then fill that slot plus consecutive slots; occupied slots, or a target that becomes occupied / lacks contiguous room after compaction, reject the drag without changing state) |
| Hover / focus / press a linked circle | Highlight the whole group and its rods (including planning rows); non-member circles stay neutral and rods detour around them |
| Tap / click a loaded slot | Reminder only — loaded circles stay on the board (no take-backs) |
| Tap speed pill | Cycle 1× / 2× / 3× |
| Tap booster buttons | Use a booster (shakes when out of charges or with nothing to do) |
| Hold a booster button (touch or mouse) | Show a short info popover describing what that booster does (keyboard focus shows it too; holding never uses a charge) |
| Tap pause button | Open the pause menu |
| `Esc` | Close a dismissible modal |
| `Tab` / `Shift+Tab` | Move focus inside a modal (visible focus ring) |

## Features

- **Endless procedural mandalas** — deterministic seeded generator (`core.js`) builds layered pixel mandalas from polar silhouettes with dihedral symmetry, 8 motifs, 8 curated palette families, concentric depth bands, accents and negative-space silhouettes. No stored level grids.
- **Strategic, still cozy** — 5 colours and 3 layers from level 1 (up to 9 colours / 6 layers), only two colours reachable at the start of every board, buried accents that echo two layers deeper (a colour clears its exposed blocks, then waits for the next breakthrough), 3 base slots, and occasional linked groups from level 2. The 4-column tray only plays the first row and opens with buried-colour circles so mindless tapping clogs all slots; reading the board and choosing accessible colours is required. No timer, no stars — solved, or lost when every circle is stuck.
- **No take-backs, real dead ends** — loaded circles stay on the board. When no legal move can clear another pixel the game detects it, offers a booster prompt (“Use a booster?” / “Accept loss”), and only declares a loss if you decline or the boosters can't rescue you. Every level does have a completion path (proven by the core auto-solver + fuzz suite over levels 1–300 and stress levels 1000/2000/5000).
- **Tactile canvas board** — cached mat and block layers, chunky matte flat-coloured bead tiles (no gloss), block pop + crumb particles, marching three-segment ants with animated legs and color-tinted abdomens that fly out of their own slot circle and carry crumbs back to it, ambient perimeter ants and a dark ant hole on the wooden frame.
- **Linked-circle strategy** — occasional 2–3 circle groups joined by redrawn SVG rods across columns, first-row alignment requirement, whole-group dispatch with active-slot compaction into consecutive slots, persistent slot rods until every circle empties, insufficient-slot hints, and group shrinking when booster removals exhaust a member. Tray rods detour around intervening non-member circles (which also keep a neutral dashed ring), so membership stays unambiguous.
- **5 boosters with charges** (including Extra Slot), speed control, pause/restart/reset, level picker with solved ticks, how-to-play card, and a simple "Level Solved" overlay.
- **Snapshot persistence** — mid-level state (removed blocks bitset, column tray pucks with link labels, active slot group links including empty waiting circles, counts, charges, speed) is saved to `localStorage`; walking ants are folded back into slot pucks on save.
- **PWA/offline** — service worker precaches everything; manifest + icons; installable in portrait.
- **Accessibility** — aria-labels on all controls, dialog semantics and focus handling, visible focus rings, high-contrast outlined numerals, `prefers-reduced-motion` support.
- **No dependencies, no external requests, no audio, no currency** — visuals are procedural canvas/CSS/SVG and system fonts only.

## Project Structure

```
pixel-ants/
├── index.html            # markup, toolbar SVG icons, script tags, PWA/meta head
├── style.css             # wood/mat theme, matte pucks, slots, rods, modals, tokens
├── core.js               # pure logic: PRNG, palette, level generator, flood-fill,
│                         #   pucks, linked groups, ant/target logic, boosters,
│                         #   invariant helpers, snapshots
├── app.js                # canvas rendering, rAF loop, input, DOM UI, rods,
│                         #   persistence, modals, service worker registration
├── sw.js                 # cache-first service worker (bump CACHE_VERSION on changes)
├── manifest.json         # PWA manifest (Pixel Ants, portrait, wood theme)
├── icons/                # icon.svg + icon-192.png + icon-512.png
├── tools/
│   ├── test.js           # zero-dependency Node test suite (not loaded at runtime)
│   └── generate-icons.js # zero-dependency PNG icon generator (not loaded at runtime)
├── .nojekyll
├── .gitignore
└── README.md
```

`core.js` contains no DOM or canvas code and is fully unit-testable in Node (it exports `module.exports` and attaches `window.PixelAntsCore` in the browser).

## Deploy

### GitHub Pages

1. Push this folder to a GitHub repo
2. Go to **Settings → Pages**
3. Select **Deploy from a branch** and choose `main` / `/ (root)`
4. Your game will be at `https://YOUR_USERNAME.github.io/YOUR_REPO/`

All URLs are relative (`./...`), so the game works from a repository sub-path.

### Any Static Host

No build step required. Upload the files as-is to Netlify, Vercel, Cloudflare Pages, or any static hosting.

### Local preview

**Desktop (no server):** open `index.html` directly (`file://`). The whole game works, including localStorage saves; the service worker is skipped on `file://`.

**Desktop (local HTTP):**

```bash
python3 -m http.server 8511 --bind 127.0.0.1 --directory /Projects/pixel-ants
# open http://127.0.0.1:8511/
```

**Phone on the same Tailscale tailnet (dedicated preview service):** a user systemd
unit `pixel-ants-preview` runs the server bound to the Tailscale IP only (never
`0.0.0.0`), with `Restart=always` and `RestartSec=3` (a user unit cannot order
after the system `tailscaled` unit, so restart covers the boot race). Its
`ExecStart` is:

```bash
/usr/bin/python3 -m http.server 8511 --bind 100.114.246.110 --directory /Projects/pixel-ants
# phone opens http://100.114.246.110:8511/
```

The unit file lives at `/Projects/pixel-ants/.pi/services/pixel-ants-preview.service`
(symlinked into `~/.config/systemd/user/`).

| Action | Command |
| --- | --- |
| Start | `systemctl --user start pixel-ants-preview` |
| Stop | `systemctl --user stop pixel-ants-preview` |
| Restart | `systemctl --user restart pixel-ants-preview` |
| Status | `systemctl --user status pixel-ants-preview` |
| Check listener | `ss -ltnp \| grep 8511` (must show `100.114.246.110:8511`, never `0.0.0.0`) |
| Check HTTP | `curl -sI http://100.114.246.110:8511/` (expect `200` `text/html`) |
| Disable at boot | `systemctl --user disable --now pixel-ants-preview` |

### Firewall (nftables) for TCP 8511

The nftables input chain has `policy drop`, so TCP **8511** must be allowed on
`tailscale0` or the phone times out even though the server is listening. Port 8511
is **not** allowed by default; it must be added explicitly. Persist
`iifname "tailscale0" tcp dport 8511 ct state new accept` in `/etc/nftables.conf`
(and the canonical copy in `/home/dev/nftables.conf.fixed`) and add only that
single rule live:

```bash
sudo /usr/sbin/nft add rule inet filter input iifname "tailscale0" tcp dport 8511 ct state new accept
sudo /usr/sbin/nft list chain inet filter input   # expect dport 22/8504/8080/8511 on tailscale0
```

Do **not** run `nft -f /etc/nftables.conf` or reload nftables: its `flush ruleset`
wipes tailscaled's iptables-nft tables and can disrupt pi-web. The wrapper
`sudo bash /home/dev/fix-pi-web-firewall.sh` installs the persistent file and adds
any missing live 8504/8080/8511 rules without flushing.

**Quick share through an already-allowed port (no sudo):** if a tailnet-only static
server is already running on port 8080 (the Backtest Results server serving
`results/`), symlink this project into its served directory and open it from the phone:

```bash
ln -sfn /Projects/pixel-ants /Projects/RavenQuantEngine/results/pixel-ants
# phone opens http://100.114.246.110:8080/pixel-ants/
```

All asset URLs are relative, so the game works from that sub-path (the service worker
scope becomes `/pixel-ants/`). Remove the symlink once the dedicated 8511 service is
reachable from the phone:

```bash
rm /Projects/RavenQuantEngine/results/pixel-ants
```

## Install as App

### Android (Chrome)
1. Open the game in Chrome
2. Tap the menu (⋮)
3. Select **Add to Home screen**

### iOS (Safari)
1. Open the game in Safari
2. Tap the Share button (□↑)
3. Select **Add to Home Screen**

### Desktop (Chrome/Edge)
1. Open the game
2. Click the install icon (⊕) in the address bar

## Level generation

Every level is regenerated on demand from its number alone — no grids are stored. `generateLevel(n)` seeds a mulberry32 PRNG with a hash of `n` and derives everything deterministically:

1. **Size curve:** odd square grids 21 → 25 → 29 → 33 → 37 → 41 → 45 → 49 (reached by level 31, capped from there), always with a ≥2-cell empty mat border.
2. **Palette & motif:** one of 8 curated harmonious palette families and one of 8 mandala motifs (`lotus`, `star`, `scallop`, `rosette`, `diamond`, `sunburst`, `clover`, `pinwheel`) with 4/6/8/12-fold symmetry, cycling so consecutive levels look distinct. Colors grow from 5 to 9 (5 at level 1, then +1 every two levels, full palette by level 8); layers from 3 to 6 (level 1 starts at 3, +1 every two levels).
3. **Silhouette:** a polar radial boundary function with symmetries, holes filled and specks removed, leaving negative-space mat around the shape.
4. **Depth bands & breakthroughs:** multi-source BFS from empty cells gives each block its distance to the outside. Distance bands define concentric layers, so every inner layer is physically sealed by outer blocks. The outer layer always carries exactly 2 colors (one primary + one accent) so both must be cleared to reach the next band; each accent also echoes two layers deeper, so its exposed blocks clear first and its remaining ants then wait for a later breakthrough. At least 3 colours are sealed at the start of every level. Tests verify `accessibleColorsAtStart < totalColors`, exactly 2 accessible colours at start and ≥3 sealed colours for every generated level.
5. **Batches & linked groups:** each color's block count is split into deterministic batches averaging 8–20 ants (summing exactly, 4–28 per puck), so trays get wider and more planning-heavy as levels rise. From level 2 links appear occasionally (not on every level; on average ~8–25 % of circles), in same-row groups of 2–3 distinct colours placed across distinct columns, with triples less common and depth mixing (outer + buried colors in one group) from level 3. Link frequency and group share rise gently with level.
6. **Tray presentation:** pucks are laid out into 4 independent columns; the first row leads with buried-colour single circles (up to the base slot count) while keeping at least two exposed colours when possible, and linked groups sit on planning rows below. Combined with 3 base slots and ≥3 sealed colours, a mindless click-through clears 0 % of any level.
7. **Naming:** each level gets a deterministic poetic name. There is no par time and no star rating.

### Solvability and dead ends

- All art is surrounded by empty mat, so every non-empty board has at least one accessible outer block.
- Every remaining block's color has outstanding ants somewhere (tray, slot or walking) by the accounting invariant.
- Every generated level has a completion path: the test suite runs a deterministic auto-solver over levels 1–300 plus stress levels 1000/2000/5000, asserts the accounting invariant after every tick, then fuzzes random actions (loads, group releases, cancels, boosters) and verifies every state remains recoverable and completable when circles can be returned.
- **Player rules are stricter than the solver's tooling:** loaded circles cannot be returned to the tray, so a careless run *can* deadlock. `Core.hasProgressMove(state)` / `Core.isStuck(state)` decide this from the player's legal moves only (walking ants, loaded circles whose colour still has an unreserved accessible block, first-row circles or dispatchable linked groups whose colour does, and free slots to load them). A stuck state is offered boosters; declining ends the run as a loss.

## Persistence

- **Storage key:** `pixel-ants-state-v1` (`localStorage`, wrapped in `try/catch`).
- **Saved data:** `highestUnlocked`, `solved` map `{ [level]: true }` (solved / not solved only — no stars, no times), `speed`, `seenHowTo`, and `snapshot`. Older saves with `best: { [level]: { stars, time } }` are migrated to solved marks and the star/time data is dropped.
- **Snapshot contents:** level number, removed-block bitset (base64), slot count and extra booster-added slot count, tray pucks (including column positions and linked-group labels), occupied slots with counts and active group links/source columns, booster charges, speed and RNG state. No elapsed time is stored anywhere. The level layout is never stored — it is regenerated from the level number. Walking ants are folded back into their slot puck when saving so resume is at rest. Corrupt or missing data resets cleanly; legacy snapshots only keep the base 3 slots.
- Saves are debounced during play and flushed on `visibilitychange` / `pagehide`.

## Testing

Zero dependencies; exits non-zero on failure:

```bash
node tools/test.js
```

It verifies:

- **Generation** for levels 1–300 plus stress levels 1000/2000/5000: determinism, odd dimensions, ≥2-cell empty border, valid palette indices, every color used with matching puck sums, batch sizes, size/color/layer/block targets, breakthrough property (2 accessible / ≥3 sealed colours at start), 4-column tray layout, linked-group rules (sizes 2–3, occasional rather than every level, distinct colors, distinct columns, same planning row, depth mixing, fewer triples than pairs) and generation speed.
- **Accessibility** unit tests: boundary flood-fill, enclosed cavities, corridors, breakthroughs and cached accessible lists.
- **Solvability:** auto-solver over 1–300 + stress levels with invariant checks after every tick, plus randomized fuzz states recovered and completed.
- **Dead ends / loss:** fresh levels always have a legal move (and ≥2 playable first-row circles); stalled circles filling every slot are detected as stuck; no-op boosters spend no charge and leave the dead end intact; Extra Slot / Bonus Ants clear it; walking ants count as progress; completed levels are never reported stuck.
- **Tray columns & linked groups:** first-row-only loads, independent column advance, group alignment in the first row, active-slot compaction before group dispatch (relative order, entry cells, walking-ant slot refs, empty waiting group circles, exact `x1 o x1 o -> x1 x1 o o -> x1 x1 x2 x2` placement), rejection with insufficient/occupied slots or collapsed drag targets (state unchanged), persistent slot links until all members empty, whole-group cancels, Auto-Load leaving groups intact, group shrinking on booster removal, churn.
- **Boosters & cancel:** charges for all 5 boosters, no-ops, mid-flight ants, reserved targets removed, stalled-slot wake after breakthrough, accessible-only removals (verified in event order), Extra Slot additive cap/charge behavior, invariant preservation and completion.
- **Solved-only progression & snapshots:** no timer/par/star APIs or state fields, fixed 3 active slots at every level (no level-based unlocks), bitset round-trip, full snapshot round-trip including column positions, extra booster-added slots, active linked groups (mid-level, empty waiting member, walking ants folded, freed-slot fallback) and rejection of tampered snapshots.

Icon PNGs can be regenerated with `node tools/generate-icons.js`.

## Technical Notes

- **No build step, no modules:** classic `<script src="./core.js">` and `<script src="./app.js">` tags; works from `file://` and from a GitHub Pages sub-path.
- **Rendering:** one `requestAnimationFrame` loop with delta capped at 50 ms, scaled by speed for simulation/animations. Blocks are drawn as flat matte beads (solid colour, soft lower shade, crisp outline — no gradients or specular highlights); pucks and slot discs match in CSS. Ants live on a single continuous route: a DOM flyer in `#fx-layer` walks each ant from its slot circle over the dotted ant road around the mat (core keeps it "outside" for `leadIn` cells), then hands off seamlessly to the canvas-drawn ant at the border cell it enters through; after taking its block the ant carries the pixel back along the corridor and the road to the hole at the top. Entry cells are chosen per ant by a border-seeded BFS, so there is no fixed spawn point. Pacing is harmonised: the board walk runs at 6 cells/second at 1×, the ant road runs ~18 % quicker (±6 % per ant, and each ant's outside `leadIn` is scaled to its real route length so long detours don't sprint), and carrying ants walk back to the hole ~25 % quicker than board pace. Spawn cadence is 180 ms (floor 80 ms; 2×/3× scale everything). The mat and full picture are cached on offscreen canvases; block removals only clear one cell and spawn pooled pops/particles (≤200 particles). `devicePixelRatio` is capped at 2 and layout is recomputed via `ResizeObserver`.
- **Pure logic separation:** `core.js` holds generation, accessibility flood-fill, ant targeting BFS/pathing, simulation stepping, boosters, invariant helpers and snapshot encode/decode. `app.js` only reads core state and consumes events for effects.
- **Sound:** none. **Currency:** none. **External requests:** none.
- **Service worker:** cache-first; bump `CACHE_VERSION` in `sw.js` when assets change. Registered only on `http:` / `https:`.

## License & Attribution

Pixel Ants is an original game built from scratch in code — an original take on casual ant-coloring / mandala-removal puzzle games, not affiliated with or endorsed by "Your Happy Ant" or any other game. All art, icons and levels are generated procedurally.
