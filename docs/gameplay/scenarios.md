# Scenarios and cost

Each scenario is a place with something to carry, something to avoid, and a price for every solution.

## Stated

- **Anchors** are permanent special members that come with the scenario. Each has its own support conditions and material, such as soil, rock or a footing.
- **Loads** are test vehicles that apply loads through their axles. (v wrote "axial loads". We read this as axle loads.)
- **Passing** is decided by a [test](testing.md), against criteria that suit the scenario. For example, did the train make it across, or is the observation deck still in about the same position at a given time? ([#46](https://github.com/FaultySynapse/BridgeHorizons/issues/46))
- **Cost** is a price per volume for each material and a price for each joint. It should be predictable and should not penalise strange shapes.

## Current direction

- Loads that are not transport, such as a port crane or an observation deck, add variety.
- Space limits come from things that pass above or below: rivers, boats, trains, roads, buildings, planes.
- Some limits are soft, such as allowing building down to a river bed in some scenarios.
- Other properties could have a cost if tuning needs it.

## Open

- [How should overlapping material be priced?](https://github.com/FaultySynapse/BridgeHorizons/issues/16)
- [What makes a player want to improve a bridge that already works?](https://github.com/FaultySynapse/BridgeHorizons/issues/13)

Code: [`crates/bh-model/src/cost.rs`](../../crates/bh-model/src/cost.rs) and [`material.rs`](../../crates/bh-model/src/material.rs), with placeholder prices. Anchors are in [`site.rs`](../../crates/bh-model/src/site.rs) as blocks held completely still underneath, which is a placeholder. The game starts with two, 20 m apart, set in [`placeholders.ts`](../../app/src/placeholders.ts). Vehicles and their routes are in [`vehicle.rs`](../../crates/bh-model/src/vehicle.rs). Scenarios and joint choices do not exist yet.
