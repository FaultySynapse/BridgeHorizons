# Scenarios and cost

Each scenario is a place with something to carry, something to avoid, and a price for every solution.

## Stated

- **Anchors** are permanent special members that come with the scenario. Each has its own support conditions and material, such as soil, rock or a footing.
- **Loads** are test vehicles that apply loads through their axles. (v wrote "axial loads". We read this as axle loads.)
- **Passing** is decided by a [test](testing.md), and what counts depends on the scenario. The aim is a balance between realistic and fun.
  - In a transport scenario, every test vehicle has to make it across.
  - A stationary load, such as an observation deck, may have a limit on how far it moves. It should still be in about the same position at a given time.
- **Cost** is a price per volume for each material and a price for each joint. It should be predictable and should not penalise strange shapes.

## Current direction

- What happens to the structure does not decide a transport scenario by itself. If the bridge breaks but every vehicle still arrives, it is passed.
- A vehicle that falls fails the test about a second later. One that gets stuck fails it when the scenario's time runs out.
- A stationary load is measured from where it stands when the test begins, so sagging under the structure's own weight does not count against the player. Sideways counts as much as down. It may move further before the moment that counts.
- A scenario can ask for several things. All have to be met, and the player learns which were not and why.
- If the simulation has to give up, the test is neither passed nor failed.
- Loads that are not transport, such as a port crane or an observation deck, add variety.
- Space limits come from things that pass above or below: rivers, boats, trains, roads, buildings, planes.
- Some limits are soft, such as allowing building down to a river bed in some scenarios.
- Other properties could have a cost if tuning needs it.

## Open

- [Does a bridge pass if it breaks after everything is across?](https://github.com/FaultySynapse/BridgeHorizons/issues/69)
- [How should overlapping material be priced?](https://github.com/FaultySynapse/BridgeHorizons/issues/16)
- [What makes a player want to improve a bridge that already works?](https://github.com/FaultySynapse/BridgeHorizons/issues/13)

Code: [`crates/bh-model/src/cost.rs`](../../crates/bh-model/src/cost.rs) and [`material.rs`](../../crates/bh-model/src/material.rs), with placeholder prices. Anchors are in [`site.rs`](../../crates/bh-model/src/site.rs) as blocks held completely still underneath, which is a placeholder. Players cannot see them yet. Vehicles and their routes are in [`vehicle.rs`](../../crates/bh-model/src/vehicle.rs). What a scenario asks for, and the judge of it, are in [`rules.rs`](../../crates/bh-model/src/rules.rs). The app does not show the outcome yet ([#46](https://github.com/FaultySynapse/BridgeHorizons/issues/46)), and tests have no stationary loads yet ([#70](https://github.com/FaultySynapse/BridgeHorizons/issues/70)). Every distance and time will come from the scenario and be a placeholder until tuned. Scenarios and joint choices do not exist yet.
