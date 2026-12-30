# Building

The player should feel they are shaping material, not assembling sticks.

## Stated

- Overlapping members create a joining region that the player can select and configure.
- A member that crosses itself, or is too thick for its bends, becomes one solid shape. Nothing is counted twice where it meets itself. Some limits are fine.
- Helper tools, such as adding a joint plate or an end cap, simplify common operations.
- An arch applied to a member with two points gives it one in the middle.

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

One limit remains: a smooth member that turns straight back along its own line can be refused. The player is told near which point.

Some materials bring their own settings, such as preload or a road deck.

Joint types v imagines: a pin at a position the player picks, bolted or welded, sliding, and embedded, like steel in concrete.

What works now, as a placeholder:

- The player picks a curve type and a material, presses Draw, and places points on a 1 m grid. The shape and cost update before each point is placed.
- Pressing shows where a point will go, sliding adjusts it, and lifting places it. Done, or pressing the last point again, ends the member and selects it.
- Pressing a member selects it, and pressing one of its points selects that point. The player can drag its points, change its curve type or material, and delete a point or the member.
- The selected member shows small dots between its points and past each end. Dragging one adds a point there, so the player can bend a member further or make it longer. A press that does not drag means what is next to or under the dot.
- On an upright phone, the controls for the selected member leave a level bridge and its dots in view. They are in one row that scrolls sideways. On a phone held sideways they can still cover it ([#107](https://github.com/FaultySynapse/BridgeHorizons/issues/107)).
- A height profile fills in the heights of the selected member. It keeps the greatest height and makes the slender part half of that. It is a starting point to tune, not a setting that stays. A taper is deep where the member was started.
- Minus and plus change the height at the selected point, or of the whole member when no point is selected.
- Undo steps back one point at a time, even into a finished or cancelled member.
- A shape that is not possible disappears while the player draws or drags, leaving its points and the reason. A new member cannot be finished until it is fixed. A finished one goes back to how it was before the change.
- Two fingers, the mouse wheel or the right button move the view. When not drawing, one finger or the left button does too. Fit brings everything back into view.

Joints so far, as a placeholder:

- Every overlap is joined, between members and with the ground. It starts out **fixed**, as if the parts were cast in one piece.
- A **pinned** joint holds at one point and lets the parts turn. Members whose middle lines meet at one point turn about that point.
- Where three members meet there is a joint for each pair.
- Joints are marked on the front of the structure in Build and Check. Pressing one selects it, and the player picks its type. Pressing the same place again goes on to the next joint there, and then to the member.
- The player can drag the pin of a selected joint in steps of 0.25 m. It stops at the edge of the joint. A pin left outside by a later change goes back to its usual place, and so does one whose joint was made fixed in between.
- A choice stays with its two members when they move or gain and lose points. If they no longer overlap, it waits until they do. If they overlap in several places, a large move can carry it to another of them, which is still to be fixed ([#88](https://github.com/FaultySynapse/BridgeHorizons/issues/88)).

## Open

- [How precisely should players place points?](https://github.com/FaultySynapse/BridgeHorizons/issues/25)
- [What should the view be while building?](https://github.com/FaultySynapse/BridgeHorizons/issues/26)
- [How should drawing feel on a touch screen?](https://github.com/FaultySynapse/BridgeHorizons/issues/27)
- [How should players add points to a finished member?](https://github.com/FaultySynapse/BridgeHorizons/issues/93)
- [How should players set a member's height?](https://github.com/FaultySynapse/BridgeHorizons/issues/32)
- [What if an arched profile on three or more points has none near the middle?](https://github.com/FaultySynapse/BridgeHorizons/issues/29)
- [Should members that cross be joined automatically?](https://github.com/FaultySynapse/BridgeHorizons/issues/14)
- [How do welded, bolted and embedded joints differ for the player?](https://github.com/FaultySynapse/BridgeHorizons/issues/80)
- [Is it one joint or several where three or more members meet?](https://github.com/FaultySynapse/BridgeHorizons/issues/81)
- [Does the player control how wide the structure is?](https://github.com/FaultySynapse/BridgeHorizons/issues/15)

Code: [`app/src/editor/`](../../app/src/editor/index.ts) for drawing, adjusting, joints and undo, [`build-tools.ts`](../../app/src/build-tools.ts) for what pressing does, [`member.rs`](../../crates/bh-model/src/member.rs) for members, [`joint.rs`](../../crates/bh-model/src/joint.rs) for joints, [`curve.rs`](../../crates/bh-model/src/curve.rs) for curve types and [`height.rs`](../../crates/bh-model/src/height.rs) for profiles.
