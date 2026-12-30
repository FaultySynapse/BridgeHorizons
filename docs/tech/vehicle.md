# Vehicles

Built for [#6](https://github.com/FaultySynapse/BridgeHorizons/issues/6). Code: [`vehicle.rs`](../../crates/bh-sim/src/vehicle.rs) for how it moves, [`surface.rs`](../../crates/bh-sim/src/surface.rs) for what it drives on, and [`crossing.rs`](../../crates/bh-sim/src/crossing.rs) for the whole test.

**A stiff body on a soft spring above each axle, driven over a structure that moves and breaks.** It is a `LoadCase` of the [simulated test](collapse.md#from-a-drawing-to-a-recording). A vehicle and its route are data in [`bh-model`](../../crates/bh-model/src/vehicle.rs), so a scenario can bring its own.

## Why

- **Tipping and falling need no rules of their own.** When the surface under a wheel goes, its spring lets go and the body turns and falls. A wheel lets go of a falling piece by itself, so it does not throw it down.
- **On a smooth road each axle presses with its own weight**, however many there are, because each spring is as stiff as its load is heavy.
- **Springs could shake a light bridge harder and harder**, because their force is always one step late. So a wheel reads where the surface will be at the end of the step. A truck four times as heavy as a thin timber deck comes to rest on it.

## What it drives on

Players cannot say yet which members are road, so this is a placeholder ([#67](https://github.com/FaultySynapse/BridgeHorizons/issues/67)). Before the test, `find_road` picks the way that gets furthest along the route, and of those the one that goes up and down least. It can pass through a post or an arch that comes up through the deck, since these can stand beside the road, but each metre of that counts as a metre up. A member set to [no interaction](../gameplay/building.md) with the road there costs nothing to pass and never stops the vehicle. [`overlaps.rs`](../../crates/bh-sim/src/overlaps.rs) decides this, for test loads too. Once the road has broken, wheels take it where it has gone, or anything else within reach.

Wheels roll over gaps in the road of up to 0.6 m, which members that meet at an angle leave between their square ends. Over a wider hole a wheel drops, and then gets back only onto an edge up to 0.3 m above it, which is about what a wheel can roll over. So on a level road away from the banks, the app's truck clears 1 m at 4 m/s but falls into it at 2 m/s, and falls into 2 m at up to 6 m/s. On a slope or right at a bank it can fall into 1 m at 4 m/s. The end of a member counts as a step, not as a slope.

Fixed, level road lies beyond both ends of the route.

## Use

`Crossing::new`, then `record` a few frames at a time. Each frame of the structure comes with a `VehicleState`:

| Field | Meaning |
| --- | --- |
| `position`, `angle`, `velocity` | Of its centre of mass |
| `wheels` | Where each one is, how hard it presses, and how far the surface there has moved |
| `support()` | `AllWheels`, `SomeWheels` or `Nothing`. `Nothing` can be a hop after a bump, so also look at its height |
| `driving` | `Arrived` once all wheels have stood on the road at the far end. It then brakes |

A `Crossing` never ends by itself, and a vehicle that falls keeps falling. [`Trial`](../../crates/bh-sim/src/trial.rs) ends the test two seconds after the [goal](../../crates/bh-model/src/rules.rs), which reads `progress()`, is decided. Leave room in the time limit: at 4 m/s, crossing a 20 m gap takes 10 to 15 seconds.

In the app, `TestFrame` can carry the vehicle, playback blends it, and [`vehicle-view.ts`](../../app/src/render/vehicle-view.ts) draws it. The truck and its route are in [`placeholders.ts`](../../app/src/placeholders.ts). Where movement is enlarged, it is lifted or lowered to stay on the surface.

## Accuracy

| Check | Allowed error |
| --- | --- |
| Beam on two supports, three axles: reactions against influence lines | 1% of the weight |
| The same, moment at midspan | 3% of the largest |
| Drawn deck built in at both banks, two axles: stress at midspan | 5% of the largest |
| Force on a slope: straight down, equal to the weight | 1% |

## Limits

- All its numbers, such as grip and springs, are placeholders at the top of `vehicle.rs`. It drives up steps of up to 1.1 m, which is enough for a deck 2 m high drawn level with the bank. It stops in front of anything higher. Right after a steep way down or up, it can also fail to get up a step of more than about 0.7 m, because a wheel in the air counts as over a hole there.
- A step from the bank onto the deck gives a jolt of up to about two and a half times its weight. A deck drawn level with the bank does not.
- It slows down for bends and steps in the road, but only as the road was before the test. The app's truck gets over a peak where straight members rise by 25°, or an arch that rises 4 m over 12 m. On steeper ones it tips over backwards ([#72](https://github.com/FaultySynapse/BridgeHorizons/issues/72)).
- A vehicle that has tipped too far falls through everything, even the ground.
- Only wheels touch anything. The body passes through the structure, and there is no check for headroom.
- One stiff body, so a train needs couplings first. It drives from left to right only.
