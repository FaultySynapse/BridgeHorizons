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

Some materials bring their own settings, such as preload or a road deck.

Joint types v imagines: a pin at a position the player picks, bolted or welded, sliding, and embedded, like steel in concrete.

## Open

- [Should members that cross be joined automatically?](https://github.com/FaultySynapse/BridgeHorizons/issues/14)
- [Does the player control how wide the structure is?](https://github.com/FaultySynapse/BridgeHorizons/issues/15)

Code: [`crates/bh-model/src/member.rs`](../../crates/bh-model/src/member.rs) for members. Only straight segments with a height at each point exist so far.
