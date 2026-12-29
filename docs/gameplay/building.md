# Building

The player should feel they are shaping material, not assembling sticks.

## Stated

- Overlapping members create a joining region that the player can select and configure.
- Helper tools, such as adding a joint plate or an end cap, simplify common operations.

## Current direction

Drawing a member, v's first version of the loop:

1. Pick a curve type and a material.
2. Start at a point on the grid, then add points until done.
3. Pick a default height profile, then tune the height at each point if needed.
4. Select a member later to adjust any of this.

Curve types so far, one per member:

- **Straight** runs in straight lines with a clean corner at each point.
- **Smooth** passes through every point without corners. Three points make a circular arc, unless one stretch covers more than about half the circle.

Height profiles so far: constant, tapered, and arched, which is deep at the ends and slender in the middle. A profile sets the height at the points the player placed, so an arch is only fully slender if a point is near the middle. A member with two points gains a middle one. Height changes smoothly from point to point and never bulges beyond the heights the player set.

A member cannot cross or touch itself, or bend more tightly than its height allows. The player is told why, and near which point if it is a bend.

Some materials bring their own settings, such as preload or a road deck.

Joint types v imagines: a pin at a position the player picks, bolted or welded, sliding, and embedded, like steel in concrete.

## Open

- [What happens when a member shape is not possible?](https://github.com/FaultySynapse/BridgeHorizons/issues/22)
- [What if an arched profile has no point in the middle?](https://github.com/FaultySynapse/BridgeHorizons/issues/29)
- [Should members that cross be joined automatically?](https://github.com/FaultySynapse/BridgeHorizons/issues/14)
- [Does the player control how wide the structure is?](https://github.com/FaultySynapse/BridgeHorizons/issues/15)

Code: [`member.rs`](../../crates/bh-model/src/member.rs) for members, [`curve.rs`](../../crates/bh-model/src/curve.rs) for curve types and [`height.rs`](../../crates/bh-model/src/height.rs) for profiles. Players cannot draw yet ([#4](https://github.com/FaultySynapse/BridgeHorizons/issues/4)).
