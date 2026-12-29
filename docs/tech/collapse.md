# Movement and collapse

Chosen in December 2026 for [#44](https://github.com/FaultySynapse/BridgeHorizons/issues/44). Code: [`motion.rs`](../../crates/bh-fea/src/motion.rs) and [`large_movement.rs`](../../crates/bh-fea/src/large_movement.rs).

**The same mesh as the [stress analysis](analysis.md), stepped through time with an implicit method.** Strain is measured against the shape as built, so parts can turn and fall any distance. The factorised stiffness is kept for as long as it still helps.

## Why

A bridge is stiff, so waves cross an element in microseconds, but it sways and falls over seconds. The method has to step over the first to show the second. Computing one second of movement in WebAssembly, for the frames in [`analysis.md`](analysis.md#speed):

| Method | 5 members | 13 members | 30 members |
| --- | --- | --- | --- |
| **Implicit, factorisation kept** | 0.08–0.18 s | 0.14–0.32 s | 0.25–0.56 s |
| Explicit, at its longest stable step of 5 µs | 47 s | 51 s | 157 s |

- **Explicit** steps are simple but tiny. The joints are the stiffest part. Without them it is still 14–48 s.
- **Correcting one node at a time**, as fast game physics does (position-based and vertex-descent methods), hardly moves a structure this stiff. After 1,000 passes over the mesh in a step of 1/240 s, it was still 89–97% away from the answer. It would look like rubber and show the wrong stress. A plain Gauss–Seidel solve of the same equations stood in for these methods.
- **Implicit** steps can be as long as the movement allows. While a structure stands its stiffness barely changes, so one factorisation can last the whole test. A large part swinging slowly needs a new one about every ten steps, and a small piece spinning fast needs one every step.

The explicit and node-by-node trials were throwaway prototypes. The explicit times are its force calculation alone.

Steps use the second-order backward difference formula. It takes almost nothing from slow swings and quickly calms the sudden shake of a break. At 3 Hz and 120 steps per second it takes 0.6% off each swing, where the simpler backward Euler method would take 39%.

## Use

1. `Motion::new` with a model, densities and an internal friction time.
2. `rest` moves straight to where it hangs still under its own weight. It fails if a part is loose, free to turn on one pin, buckles, or is too slender to follow. `step` works regardless.
3. `step` with the loads for each moment. Loads act at points of the material, so they follow it. **Use 120 steps per second.** A step much longer than the last is taken in parts.
4. Read movement, speed and stress at any time. Movement is true to scale.

It knows nothing about vehicles, pass criteria or playback. A vehicle reads the position and speed of the surface and gives back loads.

## Breaking, next

Tried and working in a prototype, to be added in its own pull request.

- **Cracks run between elements.** A side shared by two elements is separated by copying its nodes. The lines between elements already run square across each member, which is how a beam snaps.
- **Nothing is ever removed**, so mass is kept, and joints and loads stay attached to the same material.
- **Frames for playback list every element's corners separately from the start**, so the mesh never changes shape in the view, and blending between two frames works across a break.
- Pieces pass through each other. v has said that is fine.

## Accuracy

[`motion.rs`](../../crates/bh-fea/tests/motion.rs) runs in CI and states each tolerance.

| Check | Allowed error |
| --- | --- |
| Rest, against the stress solver | 0.1% |
| Cantilever bent until its tip drops 81% of its length | 0.2% down, 0.4% back |
| Column, buckling load | 1% |
| Cantilever, natural frequency, and size of swing after four swings | 1% |
| Load put on suddenly moves twice as far | 3% |
| Loss from internal friction | 5% |
| Bar swinging down from level | 1% |
| Loose piece: momentum, spin | 0.2%, 2% |
| Piece turning about once a second for ten seconds: spin | loses up to 3%, never gains |

## Speed

[`motion_time.rs`](../../crates/bh-fea/examples/motion_time.rs), in WebAssembly in desktop Chromium on a cloud machine, at 120 steps per second. "Swinging" is the worst case, with one support gone and everything turning.

| Members | Unknowns | Standing | Swinging |
| --- | --- | --- | --- |
| 5 | 3,279 | 78 ms per second | 176 ms per second |
| 13 | 5,151 | 135 ms | 317 ms |
| 30 | 9,129 | 254 ms | 555 ms |

So a test can play while it is still being computed, and pause, reverse and slow motion come from saved frames. Phones are not measured yet ([#8](https://github.com/FaultySynapse/BridgeHorizons/issues/8)).

## Limits

- Pieces that spin very fast slow down. At two turns a second they lose about 5% in ten seconds, and the loss climbs steeply above that.
- Pushed far beyond any real strength, an element can turn inside out and stay so. Breaking has to come first.
- Materials spring back fully until they break. Steel does not bend permanently yet.
- Ties that hold in one direction only do not turn with the parts they join. Pins and welds are fine, sliding joints are not ([#14](https://github.com/FaultySynapse/BridgeHorizons/issues/14)).
- Friction time damps fast vibrations more than slow ones. 0.002 s suits a bridge and has not been tuned.
