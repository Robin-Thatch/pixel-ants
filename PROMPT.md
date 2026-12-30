# Build "Pixel Ants" — an endless procedural pixel-mandala ant-removal puzzle game

You are building a complete, polished, single-player browser game in `/Projects/pixel-ants` (the directory was renamed to match the title). It is inspired by the mobile casual game **"Your Happy Ant"** and similar ant-coloring games. A reference screenshot may be attached to your task; the description in §3 is authoritative if it is not. Do not copy any trademarked name, logo, or ripped assets — build everything from scratch in code and call the game **Pixel Ants**.

Work autonomously. Do not ask clarifying questions; where this brief leaves a detail open, choose the option that best matches this description, keeps the game polished and bug-free, and follows the conventions of `/Projects/spelling-bee` (read its `README.md`, `sw.js`, `manifest.json`, `index.html` head, and `.nojekyll` for house style).

---

## 1. Hard constraints

- **Tech:** Pure HTML + CSS + vanilla JavaScript only. No frameworks, no libraries, no TypeScript, no preprocessors, **no build step**, no runtime npm dependencies, no backend.
- **Hosting:** Must run as a static site on **GitHub Pages** from the repository root, and also when opening `index.html` directly via `file://`.
  - Classic `<script src="...">` tags only (no ES modules, no `fetch()` of local files).
  - Include `.nojekyll`, `manifest.json`, `sw.js` (register only on `http:`/`https:`), and icons.
  - Relative URLs only (`./...`) because Pages serves from a sub-path.
- **Single user:** No accounts, no networking, no leaderboards, no friends, no multiplayer/concurrency, no analytics, no ads, no payments, no external requests at all. 100% offline after first load. Persist everything in `localStorage` wrapped in try/catch.
- **No external assets:** No CDN fonts, no images, no audio files. All visuals are procedural/SVG/canvas/CSS. System font stack. **No audio at all** (do not add WebAudio, sound effects, music, or mute controls).
- **No currency/economy:** No coins, no shop, no purchases. Boosters are limited per level only (see §4.8).
- **Always solvable (non-negotiable):** Every generated level must be completable using normal legal moves only, for every level number and every seeded layout. There must be no dead-end state: cancelling a slot always works, all tray pucks remain available, every level is peelable, and the generator + test suite must prove solvability (see §4.10 and §9).
- **Mobile-first, portrait:** Fit 360×640 through 480×900 phones; centered phone-style column on desktop over the wood background. No page scrolling during play.

---

## 2. Game concept & feel

A tactile, cozy-casual **reverse coloring** puzzle with genuine light strategy.

- At the start of each level the board shows a **complete pixel-art picture** built from colored blocks (a "bead mosaic": chunky rounded square tiles, dark outlines, bright colors) on a pink/cream checkerboard mat.
- Ants do **not** paint blocks — they **remove** them. Each ant removes exactly one block of its own color. The picture is progressively dismantled until only the mat remains.
- Blocks are removed **only if accessible from the outside**. A block is accessible when there is a route from the edge of the board through empty space (the mat plus previously removed cells) to a cell touching the block. Ants can only walk through empty, reachable cells. Pictures are built from **layered concentric color bands**, so inner colors are sealed behind outer layers: the player must create **breakthroughs** — removing outer blocks to open corridors that expose the next layer.
- Ants are delivered in **batches** shown as chunky colored pucks labeled with a count. The player loads pucks into a small number of **slots**; each occupied slot releases those ants one at a time toward accessible blocks of that color. If a color currently has no accessible block, that slot **stalls** (ants idle at the entrance) until a breakthrough exposes one — or the player taps the slot to cancel it back to the tray.
- **Linked circles create release-order strategy:** some tray pucks (2–3 circles) are physically linked together by rods (as in the screenshot). Releasing any puck in a linked group dispatches **all circles of that group together**, consuming slots as a bundle. Because slots are limited and some colors are buried, the player must decide **when** to release each linked group (and free slots first) so they don't stall the queue.
- **Light strategy, no fail state, always solvable:** limited slots, linked groups, buried colors, stalled slots, and time-based 1–3 star ratings give the player meaningful ordering decisions, but the game never soft-locks: any slot can be cancelled, links break once dispatched, all tray pucks stay available, and every level is always completable with a legal move sequence. Boosters help optimize time.
- **Infinite levels:** levels are **procedurally generated mandalas/geometric pixel art**, seeded deterministically by level number, with no upper limit. Difficulty scales with level number (size, layers, colors, breakthroughs, batches, linked groups).
- Tone: warm wood, pastel checkerboard mat, chunky 3D tokens, cute marching ants, satisfying block-shatter pops.

---

## 3. Reference screenshot breakdown (match layout and vibe closely)

The screenshot is a portrait phone screen, top to bottom:

1. **Header on wood:** left `Level 26` in dark-brown bold rounded text; right a dark pill showing a value and a light pill button `x1 »` for game speed. *(We have no coins: keep the same header composition, replacing the coin pill with a compact progress pill, e.g. a tiny colored-block icon and "blocks left: 128" or a percentage.)*
2. **Wooden board frame** with a round dark **ant hole** centered above the play mat, with ants crawling out of and around it.
3. **Play mat:** rounded rectangle with pink/cream checkerboard, soft shadow, holding a ~40×40 bead-style pixel picture with dark outlines. In our game the picture starts complete and erodes as ants carry blocks away. Tiny black ants crawl around the mat perimeter as ambient decoration; a few colored ants work near the picture's edge.
4. **Slot row on wood:** 4 recessed rounded-square pockets, each able to hold a chunky 3D cylindrical puck (stacked-disc look) with a big outlined number (`25`, `35`, `7`, `29`) and a tiny ant perched on top when active; then an extra pocket/`+` pocket. *(We use non-currency progression: slots 5 and 6 unlock at levels 8 and 16; show a locked pocket with a small lock and "Level 8" label until then.)*
5. **Tray:** 4 visible rows × 5 columns of round 3D discs (beveled, top-lit, concentric ring detail) with big outlined numbers; the selected disc has a white ring. Tray scrolls vertically when there are more pucks. **Linked circles are drawn with the thin rods/sticks connecting 2–3 discs** (as visible in the screenshot) — groups are highlighted together when one is selected.
6. **Toolbar:** 4 round wooden buttons with green charge badges (`2`): add-ant stack icon, shuffle/swap arrows, funnel, ant cannon; a smaller separate pause button on the far right.

Recreate this structure faithfully with original art/icons. Match the material feel: bevels, drop shadows, warm wood grain (CSS gradients), pastel checkerboard, playful heavy numerals.

---

## 4. Core mechanics (implement exactly this model)

### 4.1 Grid, blocks, and accessibility (the central rule)

- Each level is a `W × H` grid of cells, either **EMPTY** (mat) or holding a **block** of a palette color (up to ~8 colors from a curated palette: charcoal/black, white, pink, yellow, orange, green, blue, purple, red, cyan, brown, magenta).
- The generator always leaves at least a **2-cell EMPTY mat border** around the art, so no block touches the grid edge.
- **Reachable empty space:** flood-fill (4-neighbour) from all EMPTY cells on the grid boundary through EMPTY cells. Enclosed cavities entirely surrounded by blocks are NOT reachable until a corridor is opened.
- **Accessible block:** any block orthogonally adjacent to reachable empty space. Ants reach an accessible block from an adjacent reachable empty cell. Ants never walk through or over blocks.
- **Removal:** removing an accessible block turns its cell EMPTY. Because that cell is adjacent to reachable space, it becomes reachable, which can make its block neighbours accessible — that is a **breakthrough**.
- Recompute reachability/accessibility only when the board changes (not every frame). Include a fast cached accessible-set data structure.

### 4.2 Visualizing the picture

- **Blocks (present):** chunky rounded-square bead tiles, slightly separated, with base color, lighter top-left highlight, darker bottom-right shade, crisp 1px gap, integer pixel scale so it looks sharp.
- **Removed cells:** show the mat checkerboard underneath. Optional: a brief 150ms fade/pop before the mat is revealed.
- **Removal animation:** the block pops (scale 1 → 1.18 → 0 fading into 6–8 tiny colored crumb particles). The ant picks up a tiny colored crumb and scurries back toward the edge / despawns. Keep particle count pooled (≤200).
- The complete picture is visible from the start (no ghost guide needed), so the player can study layers and plan breakthroughs.

### 4.3 Pucks (ant batches), the tray, and linked circles

- For each color, partition its total block count into batches (pucks) sized roughly **4–28**, deterministic from the level's seed and scaled gently with difficulty. Batches must sum **exactly** to that color's block count.
- A puck is `{ id, color, count, groupId }` where `count` is the number of **unspawned** ants remaining. Display pucks as colored 3D discs with the remaining count; decrement on spawn; remove at 0.
- Tray is a 5-column grid, vertically scrollable, seeded-shuffled order. All tray pucks are available at any time.
- **Linked circles / groups:** deterministically link some tray pucks into groups of **2–3 circles**:
  - Visual: linked discs are joined by thin wooden/metal rods (like the screenshot's sticks), drawn between disc centers, with small end caps. Widths/lengths stay visually tidy even when the tray reflows (redraw rods based on current disc positions; groups stay contiguous in tray order so rods look clean).
  - Members of a group should preferably have **different colors** and should often mix an outer-layer color with a deeper-layer color, so releasing too early risks stalling.
  - Selection/hover of any member highlights the **entire group** (white rings on all members + emphasized rods).
  - Group membership changes only as members are dispatched/removed: if booster removal exhausts a color and deletes one of its pucks from the tray, the group shrinks and the rods redraw to the remaining members (a group of 1 behaves as an unlinked puck).
  - Early levels introduce groups gradually: levels 1–2 no links (teach removal/stalls), from level 3 occasional groups, increasing in frequency and mixing depth as levels rise (see §5).

### 4.4 Slots, loading, and linked-group dispatch

- Start with **4 slots**; slot 5 unlocks when the player reaches level 8, slot 6 at level 16 (persisted progress; no purchases).
- **Interaction:**
  - **Tap an unlinked tray puck** → flies into the first empty slot and becomes active. If no slot is free, shake the slot row with a small visual "full" hint.
  - **Tap a linked puck** → attempts to dispatch **the whole group at once**. This is legal only if there are **at least as many empty slots as remaining members of the group**. If enough slots are free, all group members fly into slots simultaneously (one per slot), rods detach, and the group **unlinks on release** (from then on each slot is independent). If there are not enough empty slots, nothing is released: shake the group and the slot row, highlight the required count (e.g., a small "needs 3 slots" hint).
  - **Drag a tray puck onto a specific slot** → same rules: unlinked puck goes to that slot; linked group requires enough empty slots overall and fills that slot plus the next free slots in order. Dragging into an occupied slot is rejected with a nudge.
  - **Tap a loaded slot** → **cancel** the batch: its unspawned count plus any walking ants for that slot return to the tray as an **unlinked** puck, its ants despawn and release target reservations. This is the universal anti-softlock control; make it reliable. (Links broken at dispatch are not restored.)
- A loaded slot is active until its count hits 0 (then it frees), or cancelled.
- Note: max group size is 3 and base slots are 4, so a group can always eventually be dispatched once enough slots are freed/cancelled.

### 4.5 Ant spawning, targeting, waiting, and pathing

- Each slot has a fixed border **entry point** (spread around the mat edges: left-lower, left-upper, right-lower, right-upper, top, bottom) from which spawned ants walk. Draw an ant trail/entry mark at each edge.
- While a slot's puck has `count > 0`, it attempts to spawn one ant every `max(90, 180 / speed)` ms.
  - **Spawn only if** at least one accessible, unreserved block of the puck's color exists. On spawn: `count--`, create a walking ant, reserve its target.
  - **Target selection:** BFS from the slot's entry point through reachable EMPTY cells; each accessible unreserved block of the ant's color can be entered from an adjacent reachable empty cell at cost +1; pick the nearest (deterministic tie-break by row/col). Reserve that block.
  - **Stalled slot:** if no accessible unreserved block of that color exists when a spawn tick fires, the slot stalls: show a subtle idle/waiting state (ant peeking/sitting at the entry point, puck gently pulsing, small "blocked" pip) and retry whenever the board changes (any block removed or booster applied). When a block becomes accessible, the slot resumes automatically.
  - If a walking ant's reserved block is removed by a booster, that ant despawns in a puff (its block was already accounted for).
- Walking speed ≈ 10–14 cells/second × speed multiplier, leg-wiggle/body-bob, rotated along its path. On arrival, if its target is still present: remove the block (one ant = one block), fill accounting, splinter particles.
- **Invariant (must always hold, assert in tests):** for every color, `remaining blocks of that color == sum of displayed puck counts of that color (tray + slots) + walking ants of that color`. Cancelling slots, group dispatch, and every booster must preserve it exactly.

### 4.6 Completion, stars, progression

- A level completes the instant all blocks are removed. Freeze input, let remaining effects finish, and show a win overlay: "Level Complete", level number, 1–3 stars, completion time, buttons **Next Level**, **Replay**, **Levels**.
- **Level timer** runs in simulated 1× time (so using 2×/3× speed doesn't inflate star rating); pause it while the pause menu is open.
- **Par formula:** `par = 10 + totalBlocks / 8 + layerCount * 2` seconds (tune slightly if needed so it's fair). Stars: 3★ if `time ≤ par`, 2★ if `time ≤ 2 * par`, else 1★. Persist best stars and best time per level.
- Completing level `N` unlocks `N+1` (infinite). Replaying a completed level keeps the best record.
- **Launch flow (auto-resume):** on load, restore the saved in-progress level snapshot if any; otherwise start the next unlocked level (fresh save → level 1). No home screen. The first launch shows a compact, dismissible "How to play" card explaining the removal/accessibility/breakthrough/stall/cancel/linked-group rules.
- **Level picker:** modal with a scrollable grid of levels `1..highestUnlocked` showing level number, best stars (dim/lock for locked). Also a "jump to latest unlocked" convenience.

### 4.7 Speed and pause

- **Speed button** (`x1 »`): cycles 1× → 2× → 3× → 1×, multiplying ant movement, spawn interval, and animations, but not UI timers or the star timer. Persist.
- **Pause button**: modal with Resume, Restart Level (confirm not needed; resets that level's state), How to Play, Levels, and Reset All Progress (with confirm). No sound controls.

### 4.8 Boosters (bottom toolbar, green charge badges)

Each level starts with **2 charges of each booster**. Charges reset to 2 when a level is started fresh or restarted; resuming a mid-level snapshot preserves remaining charges. No purchasing, no persistence of charges across levels. Using a booster with 0 charges shows a small "empty" shake.

All boosters may only remove **currently accessible** blocks, must maintain the invariant, and must work while ants are walking/waiting:

1. **Bonus Ants** (stack-with-plus icon): removes up to 12 random accessible blocks with a quick ant swarm + pop cascade. Accounting: combine with existing walking ant cancellations/retargeting and puck decrements so the invariant still holds and leftover pucks of exhausted colors are cleaned up.
2. **Auto-Load** (crossed-arrows/shuffle icon): for each empty slot, loads a random tray puck whose color currently has at least one accessible block; loaded pucks are unlinked (group partners left in tray shrink their group accordingly); reshuffles the remaining tray visually. If nothing can be loaded, shake.
3. **Quick Finish** (funnel icon): for every puck currently in a slot, instantly removes up to that batch's outstanding ants' worth of currently accessible blocks of its color (remaining puck count + its walking ants), cancels its walking ants, and frees the slot. Any leftover count stays if not enough accessible blocks exist.
4. **Ant Blast** (cannon icon): removes up to 25 accessible blocks in one volley, biased toward colors with the most accessible blocks, with a bigger burst animation.

### 4.9 Waiting/cancel ergonomics

- Cancelling returns an unlinked puck with its full outstanding count (unspawned + walking) to the tray; if a color has no remaining blocks, pucks of that color auto-dismiss.
- The tray order may shift after cancels/removals; animate changes so counts and positions remain comprehensible, and redraw link rods correctly.

### 4.10 Solvability guarantee

- **Never any dead ends:** Because any accessible block's color has at least one puck in tray or slots, loaded pucks can always be cancelled, and links break on dispatch, the following strategy always works and must be used by the auto-solver: cancel any stalled slot; if needed, free enough slots to fit a linked group; dispatch pucks whose colors are accessible; repeat until all blocks are removed.
- **Generator obligation:** every generated level must satisfy the accessibility-peeling property (art surrounded by empty mat) and the linked-group constraints (group size 2–3, never larger than the base slot count) so the guarantee holds by construction.
- **Test obligation:** assert solvability via the legal-move auto-solver for levels 1..300 (and additional stress levels, e.g. 1000, 2000, 5000) plus randomized partial states. No sequence of legal player actions (booster uses, cancels, group releases) may create an unrecoverable state; fuzz tests should confirm recovery via cancel/dispatch.

---

## 5. Procedural level generation (infinite mandalas)

Put the generator in `core.js` (pure, deterministic, testable in Node). `generateLevel(levelNumber)` must return the same level every time for the same number on any device, with **no stored level data**.

- **Seeded RNG:** implement a small PRNG (e.g. mulberry32 + string/number hash of the level number) and derive all randomness from it. Never use `Math.random()` for level structure.
- **Format:** return `{ number, w, h, grid, layerCount, palette, pucks, groups, par, name }` where `grid` is a `w*h` array/typed array of `0` (EMPTY) or palette index `1..n`; `pucks` is the deterministic batch split; `groups` is the deterministic linked-circle grouping (labels per puck); `name` is an optional auto-generated poetic name (e.g. "Lotus Bloom", "Starlight Ring").
- **Size & difficulty curve:**
  - Always **odd** dimensions with a ≥2-cell EMPTY mat border. Grow from ~21×21 at level 1 to a cap of ~49×49 around level 40+ (e.g., step up every few levels: 21, 25, 29, 33, 37, 41, 45, 49).
  - Colors per level: 3 at level 1 growing to at most ~8–9. Layers: 2 at level 1 growing to 5–6+. Total blocks: roughly 100–250 early, up to ~900–1400 at the cap. Keep generation + rendering fast (cap cells at ~49×49).
  - Batch sizes, par, and **linked groups** scale naturally with level: 0 groups on levels 1–2; 1 small group from level 3; growing so roughly 20–45% of pucks are in groups of 2–3 at mid/high levels (mix of pairs and triples). Higher levels bias groups toward mixing colors from different enclosure depths.
- **Mandala/artistic generator requirements:**
  - Compose art from the **outside in** in concentric bands/zones (outermost band → inner band → … → center rosette). Assign each band its own dominant color(s) from a curated harmonious palette family, so inner bands are enclosed by outer bands and their colors are buried at the start.
  - Apply symmetry: dihedral mirror/rotational symmetry (4-, 6-, 8-, or 12-fold, chosen per level) with pixel-art-friendly construction (e.g., draw in one sector/wedge or ring and mirror/rotate onto the grid, or evaluate polar/ring formulas per cell). Use motifs: petal/lotus arcs, scalloped/lobed silhouettes, star polygons, checker bands, outline/separation rings (dark charcoal ring as one of the layers makes great "shells"), dotted rings, pinwheel arms, central rosette, diamond rings. Vary motifs and palette families across levels so consecutive levels look distinctly different and genuinely pretty.
  - Leave negative space (EMPTY mat) around the silhouette so the mandala reads as a shape, not a rectangle of noise. Every block should look deliberate; no stray single-pixel noise.
  - **Enforce the layered breakthrough property:** at level start only the outer band's colors should be accessible; inner colors must be sealed behind outer bands. Enforce this at generation time and prove it in tests: for levels ≥ 2, `accessibleColorsAtStart < totalColors` and at least 2 enclosure layers; for higher levels deeper nesting. Also ensure at least a few different colors appear in the outer accessible region so the player has ordering choices early.
  - Solvability by construction (see §4.10); additionally run the linked-group-aware auto-solver in tests over hundreds of levels.
- **Palette curation:** define 5–8 harmonious palette families (inspired by the screenshot: charcoal, white, pink, yellow, orange, green, blue, purple, red, cyan, brown, magenta). Each level picks a family and subset deterministically so colors never clash. Adjacent bands should have contrasting colors (avoid merging visually).
- **Runtime check:** wrap generation in cheap sanity assertions in dev/test mode (dimensions odd, border empty, every color present in pucks and grid, pucks sum to block counts, group sizes 2–3). Generation should take a few milliseconds.

---

## 6. Visual & UI specification

- **Canvas** for the board/mat/blocks/ants/particles (never a DOM node per cell). **DOM/CSS** for header, slots, tray, toolbar, modals.
- **Header:** `Level N` left; compact progress pill (blocks remaining / %); speed pill `x1 »` right. Matches screenshot composition.
- **Wood desk:** layered CSS gradients (warm brown ~`#b6743f`, darker grain streaks, vignette). No image files.
- **Mat:** pink/cream checkerboard (~`#f6d7d9` / `#fbe9ea`), rounded ~14px, inset shadow; scales to fit canvas area with margin for ambient ant trails and the top ant hole.
- **Ant hole:** dark ellipse on the wooden frame centered above the mat; ambient ants emerge/circle near it.
- **Ants:** three body segments, 6 animated legs, antennae; charcoal body with abdomen tinted toward the color they're fetching; slight rotation along travel direction; tiny colored crumb carried after pickup. Ambient perimeter ants pure black and slower.
- **Pucks/discs:** CSS 3D bevels (linear/radial gradients, ring detail, drop shadow), big outlined numerals (white with dark stroke; dark text on light colors for contrast), active slot puck gets a small perched ant; selected has white ring; stalled slot has a gentle pulse/blocked pip.
- **Linked circles:** render rods as an SVG/DOM overlay between linked tray disc centers (dark rod, lighter highlight, small end rings; group accent when highlighted). Rods update on tray scroll/resize/reflow. During dispatch, animate the rod detaching/fading as pucks fly into slots.
- **Toolbar:** round wooden buttons, inline SVG icons, green charge badges; pause button separated at right.
- **Modals:** centered rounded card, dimmed backdrop, ≥44px touch targets, consistent styling (win, pause, levels, how-to-play, reset confirm).
- **Typography/Layout:** system font stack, heavy weights, tabular numerals; flex column at `100dvh`; responsive `clamp()` sizing; safe-area insets; no page scroll; `touch-action: none` on the game area; prevent canvas context menu/long-press selection.
- **Polish:** press states, puck fly-to-slot (~200ms), slot full shake, linked-group highlight and "needs N slots" hint, tray add/remove pops, win overlay with star pop animation, no layout shift.
- **Accessibility:** aria-labels on all controls, visible focus ring for keyboard, high contrast numerals, respect `prefers-reduced-motion` by shortening particle/ambient effects.

---

## 7. Architecture & files

Flat, readable, similar to `/Projects/spelling-bee`:

```
pixel-ants/
├── index.html            # markup, script tags, PWA/meta head
├── style.css             # all styling, wood/mat theme, modals, tokens, link rods
├── core.js               # pure logic (no DOM): PRNG, palette, level generator,
│                         #   accessibility flood-fill, pucks, linked groups,
│                         #   ant/target logic, boosters, invariant helpers,
│                         #   stars/par, snapshot encode/decode.
│                         #   window.PixelAntsCore + module.exports when in Node
├── app.js                # canvas rendering, rAF loop, input, UI, links, persistence
├── sw.js                 # cache-first service worker (bump CACHE_VERSION)
├── manifest.json         # PWA manifest (Pixel Ants, portrait, colors, icons)
├── icons/                # icon.svg + icon-192.png + icon-512.png (generate)
├── tools/test.js         # zero-dependency Node test suite (not loaded at runtime)
├── .nojekyll
├── .gitignore
└── README.md
```

- **Pure logic separation:** `core.js` holds no DOM/canvas code and is unit-testable in Node. `app.js` holds simulation glue (uses core), rendering, input, persistence, UI.
- **Simulation/render loop:** one `requestAnimationFrame` with capped delta (e.g., ≤50ms) scaled by speed; pause when hidden. Layers: cached offscreen "full picture" layer; cached mat layer; on removal redraw the affected cell (mat checker + particles) and mark accessibility dirty; dynamic pass draws pops/particles/ants/ambient ants. Recompute accessibility lazily after board changes. Cap devicePixelRatio at 2, resize via ResizeObserver.
- **Performance target:** solid ~60 fps on a mid-range phone at the largest grid with 4–6 active slots (≤~60 ants, ≤200 particles). Use typed arrays for the grid/visited where helpful.
- **Persistence (`localStorage`, key `pixel-ants-state-v1`):**
  - `highestUnlocked`, `best` map `{ [level]: { stars, time } }`, `speed`, `seenHowTo`.
  - `snapshot`: current level number, remaining blocks (encoded compactly, e.g. base64 bitset or list of removed indices), tray pucks (including group labels for still-linked groups), slot pucks with counts, booster charges, elapsed simulated time, speed. On save, cancel walking ants back into their slot pucks and release reservations so resume is exact and simple. Restore link state exactly.
  - Save on meaningful changes + `visibilitychange`/`pagehide`; tolerate corrupt/missing data by resetting cleanly.
  - Level layout itself is regenerated from the level number — never store grids.

---

## 8. PWA / offline / icons

- `manifest.json`: name "Pixel Ants", short_name, description, `start_url: "./"`, `display: "standalone"`, orientation portrait, theme/background colors matching the wood/header, 192/512 PNG icons.
- Icons: design a simple original ant-on-colored-pixel icon as SVG (`icons/icon.svg`), then generate and commit `icons/icon-192.png` and `icons/icon-512.png` with any available local rasterizer (ImageMagick, rsvg-convert, headless Chromium, or a small canvas script). Verify the PNGs exist, are valid, and are referenced correctly; include a favicon SVG and apple-touch-icon.
- `sw.js`: cache-first; precache `./`, `index.html`, `style.css`, `core.js`, `app.js`, `manifest.json`, icons; delete old caches on activate; bump `CACHE_VERSION` when assets change. Register only on `http:`/`https:`.

---

## 9. Verification (thorough — required before finishing)

1. **`node tools/test.js`** (zero dependencies, exits non-zero on failure) must verify:
   - **Generation:** for levels 1..300 (plus stress levels 1000, 2000, 5000): deterministic (same result twice / in separate calls), odd dimensions, ≥2-cell EMPTY border, palette indices valid, every color used has blocks and pucks, pucks sum exactly to block counts; breakthrough property (start accessible colors strictly fewer than total colors for levels ≥ 2; deeper layer counts at higher levels); linked-group properties (sizes 2–3 only, never exceed base slot count, none on levels 1–2, increasing presence with level, groups reference existing distinct-color pucks, tray order keeps groups contiguous); performance sanity.
   - **Accessibility:** unit tests for flood-fill/accessibility with enclosed cavities, corridors, breakthrough opening, border rules.
   - **Solvability (always solvable):** a deterministic legal-move auto-solver (no boosters, 4 slots, handles linked groups and cancels) completes levels 1..300 and stress levels; assert the invariant after every tick for every color. Fuzz random legal player actions (loads, group releases, cancels, boosters) and assert the level can always be recovered and completed.
   - **Linked groups:** dispatching a group with too few free slots is rejected (state unchanged); with enough slots all members load and unlink; cancelling returned pucks are unlinked; booster deletions shrink groups and redraw logic; group dispatch preserves the invariant.
   - **Boosters & cancel:** scripted scenarios for each booster (empty board, full board, mid-flight ants, reserved target removed, stalled slots, 0 charges) assert only accessible blocks are ever removed, the invariant holds, slots free correctly, and levels still complete.
   - **Stars/par & persistence helpers:** par/stars thresholds, snapshot encode/decode round-trip including linked-group state (pure serialization functions in core.js).
2. **Browser checks** (serve `python3 -m http.server 8511 --bind "$(tailscale ip -4)"` or open `index.html`):
   - Fresh start → level 1 with how-to overlay; tap tray puck → ants remove accessible blocks; stalls correctly on buried color; cancel works; complete → win overlay, stars, next level generated.
   - Linked circles appear from level 3: highlight on selection, dispatch-all behavior, reject when slots insufficient, rods redraw after scroll/cancel/removal.
   - Refresh mid-level resumes exact state (blocks, pucks, groups, slots, timer, booster charges); levels unlock; level picker works; slots unlock at levels 8/16.
   - All 4 boosters, speed cycle, pause/restart/reset, how-to-play modal.
   - No console errors/warnings, no network calls after load, offline reload works via service worker, `file://` opening works.
   - Crisp canvas on HiDPI; fits 360×640 without page scroll; PNG icons load.
3. **Review pass:** no external URLs, no frameworks, no modules/`fetch`, no audio code, no currency leftovers, no debug leftovers.

---

## 10. Deliverables

- Complete working static game in `/Projects/pixel-ants` with the file layout above.
- `README.md` in the style of `/Projects/spelling-bee/README.md`: description, How to Play (explain removal, accessibility/breakthroughs, stalls/cancel, linked circles/release order), Controls, Features, Project Structure, Deploy to GitHub Pages (`Settings → Pages → Deploy from a branch → main / (root)`), local preview, install-as-app notes, generation/level algorithm and solvability guarantee summary, persistence key, test instructions (`node tools/test.js`), technical notes, and a note that it is an original game inspired by casual ant-coloring games (not affiliated with "Your Happy Ant").
- Clean, runnable working tree; do not leave servers or background processes running.

## 11. Out of scope

Audio of any kind, coins/shop/IAP, hand-authored level lists, backend/accounts/cloud saves, leaderboards/social/multiplayer, analytics/ads, localization, level editor, external asset downloads.
