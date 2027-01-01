# Vehicles

Built for [#6](https://github.com/FaultySynapse/BridgeHorizons/issues/6). Code: [`vehicle.rs`](../../crates/bh-sim/src/vehicle.rs) for how it moves, [`surface.rs`](../../crates/bh-sim/src/surface.rs) for what it drives on, and [`crossing.rs`](../../crates/bh-sim/src/crossing.rs) for the whole test.

**A stiff body on a soft spring above each axle, driven over a structure that moves and breaks.** It is a `LoadCase` of the [simulated test](collapse.md#from-a-drawing-to-a-recording). A vehicle and its route are data in [`bh-model`](../../crates/bh-model/src/vehicle.rs), so a scenario can bring its own.

## Why

- **Tipping and falling need no rules of their own.** When the surface under a wheel goes, its spring lets go and the body turns and falls. A wheel lets go of a falling piece by itself, so it does not throw it down.
- **On a smooth road each axle presses with its own weight**, however many there are, because each spring is as stiff as its load is heavy.
- **Springs could shake a light bridge harder and harder**, because their force is always one step late. So a wheel reads where the surface will be at the end of the step. A truck four times as heavy as a thin timber deck comes to rest on it.

## What it drives on

Members marked as road (`Member::road`), and the ground. It takes no notice of anything else, so other members stand beside the road and never carry or stop it. A piece of road stays road wherever it falls.

If no member is marked, [`with_road`](../../crates/bh-sim/src/road.rs) marks some before anything is simulated. It takes the way that gets furthest along the route, then the one that goes up and down least, and leaves out members that hardly make it flatter. If something too high stands in the way, that is marked too, so that the vehicle stops at it. The pick depends only on what is drawn, not on the order, so Design and Test both show and weigh the same road.

A road surface weighs `ROAD_MASS` for each square metre of top. Where a member lies over itself, only the outside counts. Two road members in the same place each carry their own. It makes the elements under it denser, so it moves and falls with them. `AnalysisMesh::road` has the nodes along it for drawing, also after a break.

Steps of up to 1.1 m get a ramp ([`ramps.rs`](../../crates/bh-sim/src/ramps.rs)). It is no part of the mesh, so it has no weight and no strength: it only raises the surface that wheels find on the lower side of the step, and what presses on it presses on what is below. A surface that rises less than 1.9 m for each metre is a slope and gets none. Ramps are found in the structure as built, so they fit less well where it sags a lot at rest. `ramps()` gives the same ones for drawing, and the app moves each piece with the road below it. There are none after a hole that is too wide to roll over, because the way ends there.

Among several road members, `find_road` picks the way by the same rule. It can pass through a road member that comes up through another, but each metre of that counts as 0.25 m up, as it also does while picking. So it can still go over a low arch that lies along a deck. A member set to [no interaction](../gameplay/building.md) with the one it is on costs nothing to pass. [`overlaps.rs`](../../crates/bh-sim/src/overlaps.rs) decides this, for test loads too.

Wheels roll over gaps in the road of up to 0.6 m, which members that meet at an angle leave between their square ends. Over a wider hole a wheel drops, and then gets back only onto an edge up to 0.3 m above it, which is about what a wheel can roll over. So on a level road away from the banks, the app's truck clears 1 m at 4 m/s but falls into it at 2 m/s, and falls into 2 m at up to 6 m/s. On a slope or right at a bank it can fall into 1 m at 4 m/s. The end of a member counts as a step, not as a slope.

Fixed, level road lies beyond both ends of the route. Members that lie on it there can be road too, up to 10 m out.

## Use

`Crossing::new`, then `record` a few frames at a time. Each frame of the structure comes with a `VehicleState`:

| Field | Meaning |
| --- | --- |
| `position`, `angle`, `velocity` | Of its centre of mass |
| `wheels` | Where each one is, how hard it presses, and how far the surface there has moved |
| `support()` | `AllWheels`, `SomeWheels` or `Nothing`. `Nothing` can be a hop after a bump, so also look at its height |
| `driving` | `Arrived` once all wheels have stood on the road at the far end. It then brakes. `Fallen` once it lies on the ground, or stands on a piece that [does](collapse.md#landing) |

A `Crossing` never ends by itself. [`Trial`](../../crates/bh-sim/src/trial.rs) ends the test two seconds after the [goal](../../crates/bh-model/src/rules.rs), which reads `progress()`, is decided. Leave room in the time limit: at 4 m/s, crossing a 20 m gap takes 10 to 15 seconds.

In the app, `TestFrame` can carry the vehicle, playback blends it, and [`vehicle-view.ts`](../../app/src/render/vehicle-view.ts) draws it as a car or a truck, which only the [scenario](../../app/src/scenarios/scenario.ts) knows. The vehicle and its route come from the [scenario](../../app/src/scenarios/vehicles.ts). Where movement is enlarged, it is lifted or lowered to stay on the surface.

## Accuracy

| Check | Allowed error |
| --- | --- |
| Beam on two supports, three axles: reactions against influence lines | 1% of the weight |
| The same, moment at midspan | 3% of the largest |
| Drawn deck built in at both banks, two axles: stress at midspan | 5% of the largest |
| Force on a slope: straight down, equal to the weight | 1% |

## Limits

- All its numbers, such as grip and springs, are placeholders at the top of `vehicle.rs`. It drives up steps of up to 1.1 m, which is enough for a deck 2 m high drawn level with the bank, or about 1 m if all of it [lies above its line](../gameplay/building.md). It stops in front of anything higher. But it counts the slanted end of a tilted deck as a slope, and tips over there ([#114](https://github.com/FaultySynapse/BridgeHorizons/issues/114)). Right after a steep way down or up, it can also fail to get up a step of more than about 0.7 m, because a wheel in the air counts as over a hole there.
- On a ramp from the bank onto a deck, a wheel can press up to about 2.7 times what it carries on level road, because the body is stiff and turns. A deck drawn level with the bank has none of this.
- It slows down for bends in the road, but only as the road was before the test. The app's truck gets over a peak where straight members rise by 25°, or an arch that rises 4 m over 12 m. On steeper ones it tips over backwards ([#72](https://github.com/FaultySynapse/BridgeHorizons/issues/72)).
- A vehicle that has tipped too far falls through the structure, down to the ground.
- The body only meets the ground, at six corners ([`body.rs`](../../crates/bh-sim/src/body.rs)), and only once the wheel near a corner has pressed on nothing for 0.3 s. So it has no part in driving. A corner of a bank can reach into it between two of them. It passes through the structure, and there is no check for headroom. Without `Site.floor` it falls for ever.
- It starts about 4 m before the route, at the height of the fixed road. If a deck or ramp already lies there, it begins with a jolt.
- One stiff body, so a train needs couplings first. It drives from left to right only.
