# Scenarios and cost

Each scenario is a place with something to carry, something to avoid, and a price for every solution.

## Stated

- **Anchors** are permanent special members that come with the scenario. Each has its own support conditions and material, such as soil, rock or a footing.
- **Loads** are test vehicles that apply loads through their axles. (v wrote "axial loads". We read this as axle loads.)
- **The main goal** depends on the scenario, and a [test](testing.md) decides it. Only a test that meets it counts. The aim is a balance between realistic and fun.
  - In a transport scenario, the last vehicle has to make it across. Nothing else is needed.
  - A stationary load may have a limit on how far it moves. For example, is the observation deck still in about the same position at a given time? (v wrote "make it across while stationary. The load might have a displacement limit". We read this as two rules: vehicles make it across, and stationary loads may have a limit.)
- **Achievements** are optional, and each scenario has its own list. They add replayability, variety and a difficulty that players choose, because no single design meets all of them. ([#13](https://github.com/FaultySynapse/BridgeHorizons/issues/13))
  - Most scenarios start with a tighter cost target, and with nothing getting within about 10% of failure.
  - The others are sillier and fit the scenario, such as "use only wood", "no bolted joins" or a ludicrously low budget. (v wrote "boiled joins". We read this as bolted.)
- **Cost** is a price per volume for each material and a price for each joint. Cost should be predictable and should not penalise strange shapes. A road surface is free.

## Current direction

- A bridge that breaks still passes if every vehicle arrives.
- A vehicle fails the test once nothing has held it up for a second, which also rules out very long jumps. One that stands still for two seconds fails it too, and so does one that has not arrived when the scenario's time runs out.
- A stationary load is measured from where it stands when the test begins, so sagging under the structure's own weight does not count against the player. The exception for now is a structure with a part that can swing, which [starts before it has settled](https://github.com/FaultySynapse/BridgeHorizons/issues/66). Sideways counts as much as down. It may move further before the moment that counts.
- A main goal can have several parts. All have to be met, and the player learns which were not and why.
- Achievements only count in a test that meets the main goal. The player sees while building which ones the design already rules out, such as a cost target that it is over.
- We read "within 10% of failure" as going past 90% of what a material, glue or bolts can take. For a material that is the number the player sees. For steel that is where it starts to stretch for good, which comes well before it snaps. It counts up to the moment the goal is met. A bridge that has broken misses this one, even if it passes.
- "No bolted joins" counts every joint, also those with the ground, because the player sees those as bolted too. Different materials are bolted until the player chooses otherwise, so timber or steel on concrete banks needs circles or sliding joints there. The player reads it as "use no bolted joints".
- If the simulation has to give up, the test is neither passed nor failed.
- Loads that are not transport, such as a port crane or an observation deck, add variety.
- Space limits come from things that pass above or below: rivers, boats, trains, roads, buildings, planes.
- Some limits are soft, such as allowing building down to a river bed in some scenarios.
- Other properties could have a cost if tuning needs it.

Each joint has a price for its type, whatever its size. Joints with the ground count too, and members that ignore each other pay nothing for it. Material that merged members share is paid once. That follows from v's wish that merged members are one solid, and bolted members keep both.

## Open

- [Are earned achievements kept, and do they unlock anything?](https://github.com/FaultySynapse/BridgeHorizons/issues/83)

Code: [`crates/bh-model/src/cost.rs`](../../crates/bh-model/src/cost.rs) and [`material.rs`](../../crates/bh-model/src/material.rs), with placeholder prices. Anchors are in [`site.rs`](../../crates/bh-model/src/site.rs) as blocks held completely still underneath, which is a placeholder. The game starts with two, 20 m apart, set in [`placeholders.ts`](../../app/src/placeholders.ts). Vehicles and their routes are in [`vehicle.rs`](../../crates/bh-model/src/vehicle.rs). What a scenario asks for, and the judge of it, are in [`rules.rs`](../../crates/bh-model/src/rules.rs). Tests have no stationary loads yet ([#70](https://github.com/FaultySynapse/BridgeHorizons/issues/70)). Achievements are in [`achievements.rs`](../../crates/bh-model/src/achievements.rs), and [`score.rs`](../../crates/bh-model/src/score.rs) brings both together for one test. [`goal-panel.ts`](../../app/src/ui/goal-panel.ts) shows them, in the words of [`goal-text.ts`](../../app/src/ui/goal-text.ts). Until there are scenarios, one goal and five achievements stand in for them in [`placeholders.ts`](../../app/src/placeholders.ts): spend at most $7,000, keep all stress below 90%, use only timber, use no bolted joints, and spend at most $4,500. Timber and the lowest budget rule each other out. Every target, distance and time will come from the scenario and be a placeholder until tuned. Scenarios do not exist yet.
