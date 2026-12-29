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

What works now, as a placeholder:

- The player picks a material, presses Draw, and places points on a 1 m grid. The shape and cost update before each point is placed.
- Pressing shows where a point will go, sliding adjusts it, and lifting places it. Done, or pressing the last point again, ends the member.
- Undo steps back one point at a time, even into a finished or cancelled member.
- Two fingers, the mouse wheel or the right button move the view. When not drawing, one finger or the left button does too. Fit brings everything back into view.

## Open

- [How precisely should players place points?](https://github.com/FaultySynapse/BridgeHorizons/issues/25)
- [What should the view be while building?](https://github.com/FaultySynapse/BridgeHorizons/issues/26)
- [How should drawing feel on a touch screen?](https://github.com/FaultySynapse/BridgeHorizons/issues/27)
- [Should members that cross be joined automatically?](https://github.com/FaultySynapse/BridgeHorizons/issues/14)
- [Does the player control how wide the structure is?](https://github.com/FaultySynapse/BridgeHorizons/issues/15)

Code: [`app/src/editor/`](../../app/src/editor/design.ts) for drawing and undo, [`gestures.ts`](../../app/src/ui/gestures.ts) for touch and mouse, and [`crates/bh-model/src/member.rs`](../../crates/bh-model/src/member.rs) for members. Only straight segments of one height can be drawn so far. Selecting and adjusting a member comes next ([#4](https://github.com/FaultySynapse/BridgeHorizons/issues/4)).
