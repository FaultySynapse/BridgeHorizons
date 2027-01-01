# Scenarios and cost

Each scenario is a place with something to carry, something to avoid, and a price for every solution.

## Stated

- **Anchors** are permanent special members that come with the scenario. Each has its own support conditions and material, such as soil, rock or a footing.
- **Loads** are test vehicles that apply loads through their axles. (v wrote "axial loads". We read this as axle loads.)
- **The main goal** depends on the scenario, and a [test](testing.md) decides it. Only a test that meets it counts. The aim is a balance between realistic and fun.
  - In a transport scenario, the last vehicle has to make it across. Nothing else is needed, apart from keeping to the budget.
  - A stationary load may have a limit on how far it moves. For example, is the observation deck still in about the same position at a given time? (v wrote "make it across while stationary. The load might have a displacement limit". We read this as two rules: vehicles make it across, and stationary loads may have a limit.)
- **It should be possible to fail.** Later levels need much higher loads, weaker materials or longer gaps. The first ones can be easy, perhaps with a car.
- **Budget.** Every level has a budget that a bridge must keep to. ([#238](https://github.com/FaultySynapse/BridgeHorizons/issues/238))
- **Ships and planes explain build limits.** ([#248](https://github.com/FaultySynapse/BridgeHorizons/issues/248))
- **Achievements** are optional, and each scenario has its own list. They add replayability, variety and a difficulty that players choose, because no single design meets all of them. ([#13](https://github.com/FaultySynapse/BridgeHorizons/issues/13))
  - Earned achievements are kept.
  - Most scenarios start with a tighter cost target, and with nothing getting within about 10% of failure.
  - The others are sillier and fit the scenario, such as "use only wood", "no bolted joins" or a ludicrously low budget. (v wrote "boiled joins". We read this as bolted.)
- **Cost** is a price per volume for each material, and a price for the area that each joint covers. Cost should be predictable and should not penalise strange shapes. A road surface is free.
- **Cost breakdown.** Pressing the cost shows what it is made up of: amounts, rates and a total for each line.
- **Prices and choice differ by level.** A level can change what some joints and materials cost, or leave them out, so that levels call for different bridges.
  - Early on, this keeps things simple, so that the player learns slowly.
  - Later, it adds challenge, and disrupts a player who keeps building the same way.
- **Progress** is a tree. Passing the main goals opens most scenarios. Some checkpoints and some branches also cost achievement points, which are used up. The player chooses what to open first.
- **The scenario screen** fills the view, shows the achievements of each scenario as tokens, and has a styled tree. (v wrote "changeling tokens". We read this as challenge tokens. [#163](https://github.com/FaultySynapse/BridgeHorizons/issues/163))
- **Dev mode**, with a button that unlocks all scenarios, makes it easier to test the others. It also has an option to clear progress, and example solutions for each level.

## Current direction

- A bridge that breaks still passes if every vehicle arrives.
- A vehicle fails the test once nothing has held it up for a second, which also rules out very long jumps. One that stands still for two seconds fails it too, and so does one that has not arrived when the scenario's time runs out.
- A stationary load is measured from where it stands when the test begins, so sagging under the structure's own weight does not count against the player. The exception for now is a structure with a part that can swing, which [starts before it has settled](https://github.com/FaultySynapse/BridgeHorizons/issues/66). Sideways counts as much as down. It may move further before the moment that counts.
- The budget is beside the cost at all times, and turns red with a cross once the design is over it. A design over budget can still be tested, to learn whether it holds. The test then says by how much it is over instead of passing it, and earns nothing.
- The breakdown has a line for each material, by volume, and one for all joints together, by the area they cover. Where a level changes the price of a type of joint, each type has its own line. It has no grand total, because the cost it opens from shows that. It follows the design while it is open, and the player can open it during a test too. It opens where the scenario list does, and only one of the two is open at a time. On low screens, such as a phone held sideways, the controls for what is selected wait until it closes, and on any phone the menu at a point does.
- In First crossing, Soft banks, Heavy load, Middle pier and Step up the budget rules out just making a plain beam thicker, so that a clever shape is the way through. The cost targets among the achievements are below the budget.
- What a player passed before there were budgets stays passed.
- What is not as usual in a level is listed with its goals, such as "Steel: 50% off" or "No glued joints". What is left out is not offered, and a joint that would start out as a missing type starts out as the next one that is there. Sliding is always there, so that anything can rest on the ground. How a level should tell the player is open.
- The rules so far only try this out, and do not yet follow that order: Step up comes early but leaves out all but timber, and First crossing leaves out nothing. Every tool is there from the start. The [tutorial](tutorial.md) teaches them.
- A bridge from before a level lost a material comes back in the first material that the level has, as thick as suits that. A joint of a type that the level lost is again as if the player had not chosen.
- **Areas to keep clear** are where something else gets past: ships, boats, traffic or planes. Stripes mark each while building, with the ship, boat or plane just behind it. Building there is not refused, so that nothing blocks a drag. The area turns orange at once and a line says what the bridge is in the way of. As with the budget, such a design can be tested but does not pass. Only the bridge as drawn counts, not how it bends or breaks. Nothing hits it.
- A main goal can have several parts. All have to be met, and the player learns which were not and why.
- Achievements only count in a test that meets the main goal. The player sees while building which ones the design already rules out, such as a cost target that it is over. Over budget none can be earned, which the cross at the budget says for all of them.
- An achievement stays earned once any design has met it, so the player can collect them with several designs. The Scenario list shows the same medals as the scenario screen for what they already have, and **Passed** beside its heading for the main goal. A mark beside each says how the present design is doing. It is saved on the device, at the moment playback shows it. There are no accounts, so it does not follow the player to another device.
- We read "within 10% of failure" as going past 90% of what a material, glue or bolts can take. Soil that slides under a bridge or along its piles does not count, as long as the bridge itself holds. For a material that is the number the player sees. For steel that is where it starts to stretch for good, which comes well before it snaps. It counts up to the moment the goal is met. A bridge that has broken misses this one, even if it passes.
- "No bolted joins" counts every joint, also those with the ground, because the player sees those as bolted too. Different materials are bolted until the player chooses otherwise, so timber or steel on concrete banks needs circles or sliding joints there. The player reads it as "use no bolted joints".
- If the simulation has to give up, the test is neither passed nor failed.
- **Soil** is ground that slides when it is pressed too hard, and a structure on it then sinks and tilts. It should reward spreading the load: resting on more of the bank, wide footings, or piles that reach deep. No rule says so. It comes from how soil gives way. It holds nothing by bolts, but clings to what is in it. In a test the player sees it move, and it gets darker where it slides. Arches push it aside, so they are hard to stand on it. Before a test, the [colours of stress](testing.md) show where soil is close to sliding. How else the player should learn about it is open ([#221](https://github.com/FaultySynapse/BridgeHorizons/issues/221)).
- Loads that are not transport, such as a port crane or an observation deck, add variety.
- Space limits come from things that pass above or below: rivers, boats, trains, roads, buildings, planes.
- Some limits are soft, such as allowing building down to a river bed in some scenarios.
- Other properties could have a cost if tuning needs it.

What works now, as a placeholder. The scenarios, their order and their numbers only serve to try out the tree:

The ten lessons of the [tutorial](tutorial.md) come before these. They are optional, offer few tools and have no achievements. The levels below offer every tool, and the materials that each has. From the town one way goes along the waterways, and another up into the highlands.

| Scenario | Branch | What is special | [Place](vision.md#places) | Keep clear | Budget | Opens after | Points |
| --- | --- | --- | --- | --- | --- | --- | --- |
| First crossing | Town | A van of 4.5 tonnes over 20 m | City river | | $1,300 | The start | |
| Heavy load | Town | A truck of 60 tonnes over 30 m | City over a road | The traffic, from 1.6 m below the banks | $6,000 | First crossing | |
| Soft banks | Town | The gap of First crossing and its van again, between banks of soil, without concrete. Steel is 40% off | Airport | Planes, from 6 m above the banks | $1,750 | Heavy load | |
| Middle pier, a checkpoint | Waterways | The heavy truck over 60 m, with a block 6 m wide to stand on halfway. Steel is at half price | Shipping channel | Boats on the right, from 2 m below the banks | $9,900 | Heavy load | 3 |
| Mud flats | Waterways | A truck of 24 tonnes over 70 m of shallow water and mud, with rock deep below. Concrete on one side, soil on the other | Estuary | | $16,000 | Middle pier | |
| Shipping lanes | Waterways | The same truck over 88 m of water, up to 29 m deep, between banks of clay. In the middle there is room for supports, 39 m below the road | Sound | Ships in two lanes of 25 m, down to the bed | $24,000 | Mud flats | |
| Deep strait | Waterways | A truck of 24 tonnes, fast, over 92 m of deep water, between banks of clay. Supports only stand on a ledge at each side | Strait | Ships in the middle 50 m, down to the bed | $25,700 | Middle pier | |
| Step up | Highlands | A truck of 24 tonnes over 24 m. The far bank is 2 m higher, there is only timber, and bolted joints cost 60 times as much | Canyon | | $2,800 | Heavy load | 2 |
| Rolling valley | Highlands | The truck, faster, over 60 m of slopes from bare rock to a bank of soil, with a knoll of rock to stand on | Valley | | $12,000 | Step up | |
| Rocky gorge | Highlands | The same truck over 90 m, 34 m deep, all of rock. Cable is at half price, and there are no glued joints | Gorge | | $28,000 | Rolling valley | |

- In First crossing a thin beam that rises in the middle holds too. It is a second way through, open to everyone now that bending is there from the start.
- The first idea of most players is a beam from bank to bank, as thick as it starts out. In First crossing it holds but costs too much. With the trucks it breaks, in any material. A thicker one can do it, but in Heavy load, Middle pier and Step up it is over the budget in our tries. An arch or props do it for less.
- v asked for rolling ground of different materials instead of piles with a sharp drop: long spans from good ground, and weight that is spread or carried deeper on soft ground. Not every level should offer clean concrete at both ends.
  - **Rock** holds anything, and takes bolts. **Soil** needs some care. **Mud** (silt in the code) is far weaker: narrow posts sink into it.
  - In Mud flats, both wide concrete slabs on the mud and piles down to the rock pass within the budget. Nothing tells the player so, and there are no tools for it. That is a placeholder for how to reinforce soft ground ([#221](https://github.com/FaultySynapse/BridgeHorizons/issues/221)).
  - Water does not push on the bridge.
- v asked for deep water, and for levels where building down to the bed is blocked, such as the Golden Gate Bridge beside the Bay Bridge. Two levels try this, each with one idea. Whether these are the right ones is open.
  - **Shipping lanes: tall supports buckle, so make them stiff or brace them.** Two thin legs buckle. With two braces between them they hold, for less than thicker legs cost.
  - **Deep strait: where nothing can stand below, hold the deck from above.** A frame or an arch above the deck passes. An arch from bank to bank pushes the clay aside, and the beams that we found to be thick enough are over the budget.
- A bridge also fails where it is held. A thin plate that hangs between the banks tears its bolts out of them.
- Every achievement is worth one point, wherever it was earned. A scenario that costs points can be opened once the one before it is passed, and stays open. The prices are low enough that no choice leaves the player stuck.
- **All scenarios**, at the top of the Scenario list, opens the scenario screen: a map that fills the view, with a road from each scenario to those it leads to. A road is only a dashed line until the scenario at its end is open. The waterways lie on blue ground and the highlands on brown, each with its name where it starts. The town is the rest of the map. The map goes from left to right on wide screens and downwards on others, and starts at the scenario that the player is in. Dragging with the right mouse button moves it, as v expected from the levels. It also scrolls with a finger, the wheel and the arrow keys.
- Each scenario shows a picture of its gap and its vehicle to scale, with a hint of the place around it, its name on a road sign, and what a locked one still takes. The sign is green when passed, blue when open, yellow when only points are missing, and grey when locked, each with its own icon.
- Each achievement is a token with a word or two on what it asks. It is an empty place until earned, and a brass medal after. Locked scenarios show theirs too, so the player can see what is coming.
- The points left to spend are at the top. They are spent with one press on a button that names the price.
- v likes this screen's layout, theme and style. The other menus use the same road signs, in green, white and black, so that the blue and red of stress stand out ([#162](https://github.com/FaultySynapse/BridgeHorizons/issues/162)).
- After a pass, a button beside the verdict leads to the next scenario, if one is open and not passed yet. When a test opens any other scenario, or earns enough points for one, a line says so as soon as playback shows the pass.
- Where a browser blocks saving, as in some private windows, passing a scenario does not get the player any further, and the map says so. Designs and dev mode are not kept there either.
- **Dev mode**, at the bottom of the scenario screen, brings up **Unlock all**, which opens every scenario until the player presses **Lock again** or leaves dev mode. It gives no passes, medals or points and spends none. What the player then passes or earns in a test counts as usual and is kept for now, so that scenario stays open without its price. Anyone can switch it on for now ([#212](https://github.com/FaultySynapse/BridgeHorizons/issues/212)).
- **Example solutions**, in dev mode, are at the end of the Scenario list: one to three bridges for every scenario and lesson, with what each earns. Between them they earn every achievement. A press builds one in place of the player's own bridge, which **Undo** brings back until the player leaves. The example is then the latest design, and is kept like any other. A pass with one counts as usual.
- **Clear progress**, also in dev mode, makes the game start as for a new player: no passes, medals, points or bought scenarios, and what dev mode unlocked is locked again. It asks first, because it cannot be undone. A test on screen ends, and the player stays where they are until they leave, even if that scenario is locked again. We read "progress" as not including the player's bridges, which stay.
- The game starts in the first lesson, and later in the scenario played last. Each scenario keeps the player's latest design on the device, and brings it back. Undo then goes back to an empty site. Lessons keep none. A member that was still being drawn is not kept.
- Each scenario has three to five achievements, mostly a cost target, a safety margin, one material or no bolted joints, and a much lower cost target. Except from Rolling valley on and in Deep strait, budgets and cost targets follow from the cheapest bridges that the [optimizer](../tech/optimizer.md#budgets) found. A budget leaves room for bridges that cost about 1.7 times as much, or less where that is what it takes to rule out an easy way. The first cost target takes more than a plain beam, and the lower one takes a bridge within about a fifth of the cheapest known. First crossing and Soft banks leave up to 1.9 times, just too little for a straight beam of one thickness. All can be earned. Whether one design can earn them all depends on prices, which are not tuned.

Unless a level says otherwise, joints of every type cost the same for the area that the two share, also where only one of them keeps it. Joints with the ground count too, and members that ignore each other pay nothing for it. So a deeper seat holds more and costs more. Where three members overlap, each pair of them pays for the area it shares. That is our reading of v's wish that joints cost by the total area they cover. Material that merged members share is paid once. That follows from v's wish that merged members are one solid, and bolted members keep both.

## Open

- [Which materials, joints and prices should each level have?](https://github.com/FaultySynapse/BridgeHorizons/issues/250)
- [Where should ships, boats, traffic and planes limit the bridge, and how strictly?](https://github.com/FaultySynapse/BridgeHorizons/issues/248)
- [How should players see that soil is weak, and what can they do about it?](https://github.com/FaultySynapse/BridgeHorizons/issues/221)
- [Which scenarios should there be, and how do they branch?](https://github.com/FaultySynapse/BridgeHorizons/issues/132)
- [Who should be able to reach dev mode once the game is released, and should passes in scenarios that only it opened count?](https://github.com/FaultySynapse/BridgeHorizons/issues/212)

Code: [`crates/bh-model/src/cost.rs`](../../crates/bh-model/src/cost.rs) and [`material.rs`](../../crates/bh-model/src/material.rs), with placeholder prices, and [`supply.rs`](../../crates/bh-model/src/supply.rs) for what a level changes. Anchors are in [`site.rs`](../../crates/bh-model/src/site.rs) as blocks held completely still underneath, as if on rock. Their material is concrete, rock, soil or silt. [`terrain.ts`](../../app/src/scenarios/terrain.ts) makes them from the outline of the land. Vehicles and their routes are in [`vehicle.rs`](../../crates/bh-model/src/vehicle.rs). What a scenario asks for, and the judge of it, are in [`rules.rs`](../../crates/bh-model/src/rules.rs), with the areas to keep clear in [`clearance.rs`](../../crates/bh-model/src/clearance.rs). Tests have no stationary loads yet ([#70](https://github.com/FaultySynapse/BridgeHorizons/issues/70)). Achievements are in [`achievements.rs`](../../crates/bh-model/src/achievements.rs), and [`score.rs`](../../crates/bh-model/src/score.rs) brings both together for one test. [`goal-panel.ts`](../../app/src/ui/goal-panel.ts) shows them, and [`cost-panel.ts`](../../app/src/ui/cost-panel.ts) the breakdown of the cost. The goals are in the words of [`goal-text.ts`](../../app/src/ui/goal-text.ts). What the player has passed and earned is kept by [`app/src/progress/`](../../app/src/progress/index.ts), and their designs by [`saved-designs.ts`](../../app/src/saved-designs.ts). Every target, distance and time comes from the scenario and is a placeholder until tuned.

The scenarios and their tree are in [`app/src/scenarios/`](../../app/src/scenarios/tree.ts), what opens them in [`unlock.ts`](../../app/src/progress/unlock.ts), and the map in [`scenario-map.ts`](../../app/src/ui/scenario-map.ts), with dev mode from [`dev-mode.ts`](../../app/src/dev-mode.ts) and pictures from [`site-sketch.ts`](../../app/src/ui/site-sketch.ts). [`examples.ts`](../../app/src/scenarios/examples.ts) has designs that pass each of them and earn every achievement, which [`tree.test.ts`](../../app/src/scenarios/tree.test.ts) tries. Those that take long have a test of their own beside it. Both use [`try-designs.ts`](../../app/src/scenarios/try-designs.ts).
