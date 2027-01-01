# Architecture

A Rust core holds everything that decides the outcome of a test. A TypeScript app draws it and takes input.

```
app/src/main.ts          wires the parts together
  modes.ts               which mode the player is in, and what it allows
  tools/                 which tool is active, and what pressing on the view does with each
  own-weight.ts          asks for the results under own weight and test loads
  design-test.ts         runs the test of the design
  test-loads.ts          the test loads that stand on the structure
  stillness.ts           tells whether the player asked for less motion
  glide.ts               moves a number over a moment, for movement that is switched on
  load-footings.ts       where to draw them, also while results are missing
  test-player.ts         plays a recorded test in the view
  highlight.ts           what to light up for what the player points at
  journey.ts             what the player has passed, opened and can use, as they go
  campaign.ts            the rules behind that: what is open, what a scenario offers, and the map
  skill.ts               everything that a player learns to use
  dev-mode.ts            whether every scenario is open and has examples for testing, saved on the device
  saved-designs.ts       the latest design of each scenario, saved on the device
  score.ts               what is known of the goal at the moment on screen
  scenarios/             the places to build in, as data
  vehicle-look.ts        the kinds of vehicle that can be drawn
  backdrop.ts            the kinds of place that a bridge can stand in
  grid-steps.ts          how fine the grid is, from the zoom or as the player picked, saved on the device
  graphics.ts            whether to draw what is around the bridge
  progress/              what the player has passed and earned, saved on the device
  editor/                the design being edited, with undo
  playback/              saved frames of a test, and where the player is in it
  ui/                    panels and input
    controls/            what each tool and selection offers
  theme.css              the look that menus share: colours, lettering, signs and buttons
  render/                3D view (three.js)
  engine/                the only door to WebAssembly
    crates/bh-wasm       conversion only
      crates/bh-sim      a design as an analysis, and its results
        crates/bh-model  what the player builds, and its rules
        crates/bh-fea    meshes and mechanics
```

| Part | Owns | Must not know about |
| --- | --- | --- |
| [`bh-fea`](../../crates/bh-fea/src/lib.rs) | Meshes, ties between them, the [stress solver](analysis.md), [movement in time](collapse.md) | The game |
| [`bh-model`](../../crates/bh-model/src/lib.rs) | Members, joints, anchors, materials, cost, what a site changes about those, vehicles, goals and achievements | Analysis, rendering, UI |
| [`bh-sim`](../../crates/bh-sim/src/lib.rs) | Turning a design into a [model](analysis.md#from-a-drawing-to-a-model), running a [test](collapse.md#from-a-drawing-to-a-recording), and answers into something to draw | Rendering, UI |
| [`bh-optimize`](../../crates/bh-optimize/src/lib.rs) | Looking for [cheap designs](optimizer.md), for development only | Rendering, UI. Nothing depends on it |
| [`bh-wasm`](../../crates/bh-wasm/src/lib.rs) | Bindings | Any logic of its own |
| [`engine/`](../../app/src/engine/index.ts) | Running the core in a worker, its TypeScript types | Rendering, UI |
| [`scenarios/`](../../app/src/scenarios/index.ts) | Each scenario: its ground, materials, vehicle, main goal and achievements, and example bridges | The editor, rendering, UI, WebAssembly |
| [`progress/`](../../app/src/progress/index.ts) | What the player has passed and earned, saving it, and what that opens | The editor, rendering, UI, WebAssembly |
| [`editor/`](../../app/src/editor/index.ts) | Edits to the design, undo, snapping | Rendering, UI, WebAssembly |
| [`tools/`](../../app/src/tools/toolbox.ts) | The active tool, and what a press means to it | Rendering, WebAssembly |
| [`playback/`](../../app/src/playback/index.ts) | Key frames of a test, time, direction, speed, how long the timeline is | The editor, rendering, UI, WebAssembly |
| [`render/`](../../app/src/render/viewport.ts) | Drawing, camera, what is under a pixel | The editor, UI, WebAssembly |
| [`ui/`](../../app/src/ui/hud.ts) | Panels, input | Rendering, WebAssembly |

Cargo enforces the Rust boundaries, and lint rules in [`biome.json`](../../app/biome.json) enforce the app's.

- `bh-sim` is the only crate that knows both `bh-model` and `bh-fea`. A test with a vehicle is a [`Crossing`](vehicle.md), and [`Trial`](../../crates/bh-sim/src/trial.rs) adds the score.
- The core runs in a web worker, so the app only ever waits for it with `await`. Results come back as transferred typed arrays.
- Ask the engine again on every edit. [`LatestClient`](../../app/src/engine/latest-client.ts) drops requests that a newer one has overtaken.
- [`LiveShapes`](../../app/src/editor/live-shapes.ts) is the only one that asks for the shapes of the design being edited. Edits take effect at once, and one that the engine finds impossible is rolled back. It asks one question at a time.
- [`Modes`](../../app/src/modes.ts) is the only place that knows the current mode, and whether results show while building. Ask its rules what is allowed instead of comparing modes, and end what a mode must not leave behind in `modeChanged` in `main.ts`. `showAnalysis` there starts and stops results.
- Each tool is a [`Tool`](../../app/src/tools/tool.ts) in a file of its own, with its controls in [`ui/controls/`](../../app/src/ui/toolbar.ts). `Toolbox` passes presses to the active one, and follows the design: a member that has only a start needs the build tool, and one that is selected needs none. So undo also brings back the right tool. [`Shaping`](../../app/src/tools/shaping.ts) is how the selected member is dragged into shape. Its `hold`, `pull` and `release` are for the buttons that are dragged from, with the edits in [`whole.ts`](../../app/src/editor/whole.ts). The menu at a point is [`PointMenu`](../../app/src/ui/point-menu.ts), and `Toolbox.point` says when there is one. `Design.pattern` is a new [pattern](../../app/src/editor/pattern.ts) that the player is not done with, which is made again as a whole when it changes. `Design.copies` does the same for [copies](../../app/src/editor/copies.ts). [`PatternShaping`](../../app/src/tools/pattern-shaping.ts) changes both by their [points](../../app/src/editor/pattern-points.ts) or from a button. Add a tool there, and its button in `tool-bar.ts`. `Toolbar` puts the controls of all tools in that one bar. The way back is in the bar too, so a tool's own controls need none: `Toolbox.leave` ends any tool, and `Toolbox.hasInHand` tells whether it reads Done. A control is a `signButton` from `elements.ts` or a [`PickButton`](../../app/src/ui/pick-button.ts), and a `long` group of them gets the second row on phones. [`Stroke`](../../app/src/tools/stroke.ts) is a drag that takes in what it passes, for painting joints and for selecting members. Those are `Design.group`, so an undo brings them back selected. What it covered is `Tool.brush`, and [`painted`](../../app/src/render/dress/areas.ts) gives its outline for the viewport to show.
- [`Drawers`](../../app/src/ui/drawers.ts) opens the panels below the header, one at a time, each under its button. Anything that opens on top of the view gets its animation in [`theme.css`](../../app/src/theme.css). It clips and never scales, because code measures these.
- [`Targets`](../../app/src/tools/targets.ts) finds everything that a press could mean, as [`Choice`](../../app/src/tools/choices.ts)s. A tool hands them to the `Chooser`, which picks the only one or keeps a list open, shown by [`ChoiceList`](../../app/src/ui/choice-list.ts). [`highlight.ts`](../../app/src/highlight.ts) works out what to light up on the bridge.
- Analysis reaches the view as an `AnalysisMesh` once, then an `AnalysisResult` for each position of the loads. The view does not know which [mode](../gameplay/testing.md) asked for them. While new ones are on their way, `showOwnWeight` in `main.ts` decides whether the last ones stay, and `MovementScale` keeps them comparable.
- A test reaches the app as a [`TestRecording`](../../app/src/engine/types.ts), whole or in parts. `Recording` blends between its frames and thins them out to stay within its memory, so the simulation need not repeat exactly.
- Each test gets [a worker of its own](../../app/src/engine/run-test.ts), which sends it in parts and ends with it. Ending the worker is also how a test is cut short, and it frees all its memory.
- One worker answers one kind of question, so that shapes keep updating while the solver runs. [`analysis-worker.ts`](../../app/src/engine/analysis-worker.ts) starts only when first needed.
- What the player can use is an [`Offer`](../../app/src/skill.ts), from `offerIn` in [`campaign.ts`](../../app/src/campaign.ts). [`Journey`](../../app/src/journey.ts) holds it, with everything else about the player's way through the scenarios, and `main.ts` passes it to the controls, each of which hides what is not in it. Only the app knows about it: the core takes any design. A new tool or control needs a skill there, has to ask the offer itself, also for its keys, and needs a level that brings it. `tree.test.ts` only checks the last.
- Progress is the one set of rules outside the core, because nothing in the core needs it. Moving to another scenario loads the page again with its id in the address, so nothing of the last one can stay behind.
- [`run-in-place.ts`](../../app/src/engine/run-in-place.ts) runs the core in unit tests. They use the last build of it, so build first after a change in Rust.
- No shared-memory threads, because they need special server headers.
- A member's shape is computed in one place, `outline.rs`. It builds strips between corners, which may lie over each other where a member crosses itself or has no room to bend. Analysis meshes them, from `Member::strips`. Cost and drawing begin with `Member::outline`, which merges them into one boundary with holes. [`Member.placement`](../../crates/bh-model/src/placement.rs) says on which side of the line the height goes. `Member::axis` is the middle of the material, for whatever is centred on that. `Member::middles` and `Member::path` are on the line, for adding points.
- A [preset shape](../../crates/bh-model/src/shape.rs) that is about as wide as long has no strips, and neither has a circle. Each gets a mesh of its own.
- What the player [trimmed](../../crates/bh-model/src/trim.rs) is left out in one place too, before joints are found. `Structure.trims` names parts by what is around them. Where several are alike, it also keeps where and in which direction each crosses the others, to find the same one after a change. `member_parts` lists all of them, each with what the trims become when it is pressed, so that the app never has to name one itself. It takes long enough that the app only asks for it while the trim tool is active. `member_outlines` has the pieces that are left, for drawing, and `Member::outline` is always the whole member. Cost and joints use what is left, and analysis takes `trimmed` out of the mesh.
- The simulation and the cost use one fixed width, `STRUCTURE_WIDTH`. It is about what both sides of the bridge are thick together, and decides how much a vehicle matters beside the weight of the bridge. How a bridge is spread out across is made up in [`render/layout.ts`](../../app/src/render/layout.ts) from `DRAWN_ROOM`, and nothing else may depend on it.
- Pictures of surfaces are small and repeat. [`unrepeated`](../../app/src/render/unrepeated.ts) hides that in the shader, by blending parts of a picture from two places and by varying how light large areas are. Say for each material in which directions its picture may move: not across lines that have to line up. `solidMaterial` in [`materials.ts`](../../app/src/render/materials.ts) does this for what is built, except for cables, and `wide` in [`surfaces.ts`](../../app/src/render/scenery/surfaces.ts) for the scenery.
- Pictures can come from files. [`textures/`](../../app/textures/README.md) has a folder for each, with every prompt that was used to generate it, and [`pictures.ts`](../../app/src/render/pictures.ts) puts them on materials once they have loaded. Until then, and where there is no file, noise makes up the look. A material names its folder in `PICTURES` or in the call of `wide`. The game only loads what a place needs. A picture of 1024 pixels takes about 5.6 MB of graphics memory, and one of 512 a quarter of that, so keep a place below 100 MB.
- [`render/dress/`](../../app/src/render/dress/dress.ts) makes up the looks of joints and members. `meetingsOf` decides what kind of joint each is, and `dress` turns that into flat pieces with a thickness, and bolts. All members start as a [`Workpiece`](../../app/src/render/dress/workpiece.ts), which joints take material from: right through where one is cut to fit another, or a `Cut` between two depths for a pocket. `carve` then makes layers of what is left. [`plank`](../../app/src/render/dress/planks.ts) decides which wood is planks, and who lies where in the depth. Planks reach a little past the ends of their members, which only shows. [`groundwork`](../../app/src/render/dress/seats.ts) cuts hard ground in the same way, with what is fixed to it, and [`GroundView`](../../app/src/render/ground-view.ts) draws that where it is, and in Test wherever its pieces go once it has cracked. [`areas.ts`](../../app/src/render/dress/areas.ts) adds and subtracts the shapes. Design draws these as they are. While stress shows and in Test, `MovingDress` holds the same pieces to the mesh of the analysis, and cuts them where it is cracked. What is first drawn at a break has to be drawn out of sight before, as [`Readiness`](../../app/src/render/dress/readiness.ts) does, or the graphics card stutters while it gets ready. To try out a look, run `npm run dev` and open `/trials/look.html`, which is not part of the game.
- [`render/scenery/`](../../app/src/render/scenery/scenery.ts) draws the place around the bridge. A scenario names a [`Backdrop`](../../app/src/backdrop.ts), and each has a [`Template`](../../app/src/render/scenery/template.ts) in a file of its own in `templates/`. A template gets the banks and the floor as a `Place`, works them out from no scenario, and puts together parts that all share: `ground.ts`, `plants.ts`, `buildings.ts`, `traffic.ts` and so on. `section.ts` has the cut through the ground, `geology.ts` the layers in it, blended from patterns whose sizes do not line up, and `buried/` what lies in it: models put together with a `Sculpt`, which can open the ground and throw shadows on the cut. `water.ts` has rivers and seas with the bed below them. What moves is added to the [`Motion`](../../app/src/render/scenery/motion.ts) of the `Place`, as a function of the time alone. `Viewport.setMoving` runs it at the [`Pace`](../../app/src/render/pace.ts) that the device can keep. To add a place, name it in `backdrop.ts` and add its file. Where the ground goes on from bank to bank, [`relief.ts`](../../app/src/render/scenery/relief.ts) draws the land and the water from its outline instead, so that both match what the player builds on. Real shadows only reach a little way around the bridge, so what is further away brings flat ones, from `Batch.shadows`. What a scenario has to keep clear is part of its goal, as `keepClear` in [`scenario.ts`](../../app/src/scenarios/scenario.ts). `passing.ts` puts a ship, boat or plane into any such area, on any backdrop, and [`clearance-view.ts`](../../app/src/render/clearance-view.ts) marks it. Run `npm run dev` and open `/trials/backdrops.html?backdrop=canyon&scenario=middle-pier` to see any of them around the ground of any scenario.
- Browser tests run without the [surroundings, shadows and reflections](../../app/src/graphics.ts), and do not hide that pictures repeat. All of these take long to draw without a graphics card. `surroundings.spec.ts` turns them on.
- What a scenario changes about prices and joints is its site's [`Supply`](../../crates/bh-model/src/supply.rs), so whatever takes the site follows it. Ask it for a price instead of reading that of a material. The materials on offer are in the [`Scenario`](../../app/src/scenarios/scenario.ts), for the pickers.
- The [manual](../../app/src/ui/manual.ts) gets its numbers from [`Handbook`](../../crates/bh-model/src/handbook.rs), which gathers those that the core counts with. Its [words](../../app/src/ui/manual-text.ts) are written by hand, so change them along with a tool, a material or the rules for joints.
- `Structure.joints` holds only the player's choices. [`joints`](../../crates/bh-model/src/joint.rs) finds every overlap and applies them. It is the only place that decides what is joined, for cost, analysis and drawing alike.
- The types in [`engine/types.ts`](../../app/src/engine/types.ts) mirror `bh-model` by hand. Change both together.
