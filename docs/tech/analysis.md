# Stress analysis

Chosen in December 2026 for [#1](https://github.com/FaultySynapse/BridgeHorizons/issues/1). Code: [`crates/bh-fea`](../../crates/bh-fea/src/lib.rs).

**Each member gets its own mesh, swept along its curve. Where members overlap, springs tie the meshes together.** Elements are 8-node quadrilaterals with 2×2 integration. The stiffness is factorised once, then reused for every load position.

## Why

- **No general meshing.** A member is already a curve with a height, so its mesh is a mapped grid that follows both edges exactly.
- **An overlap becomes a joint, not a merged shape.** Weld, pin, slide and embed differ only in where the ties are and which way they hold. The player can change a joint without anything being remeshed.
- **It is accurate with few unknowns.** Below, a sloping cantilever ten times longer than deep, against its exact solution. "Edge" is the worst error in edge stress as a share of the peak.

| Method | Elements through depth | Unknowns | Tip error | Edge error |
| --- | --- | --- | --- | --- |
| **Swept 8-node quads, 2×2** | 1 | 50 | under 0.01% | under 0.01% |
| Fitted 6-node triangles | 1 | 120 | 0.08% | 1.7% |
| | 2 | 400 | 0.01% | 0.4% |
| Cut cells on a fixed grid, quadratic | 1 | 266 | 0.35% | 2.3% |
| | 2 | 654 | under 0.01% | 0.6% |

Each was loaded with the exact end stresses and held by the exact movement at the root. The quads were twice as long as deep, the others square. The triangles and cut cells were throwaway prototypes and are not in the repository. The triangles were cut from the same regular grid, which flatters them. The cut cells are the worst of five grid positions with ghost-penalty stabilisation.

Both alternatives work, but cost more here. Triangles need a merged outline and a robust mesher for every overlap, and the merge loses which member is which. A fixed grid has to be fine enough for the thinnest member everywhere.

## Accuracy

[`benchmarks.rs`](../../crates/bh-fea/tests/benchmarks.rs) runs in CI and states each tolerance.

| Check | Mesh through depth | Error |
| --- | --- | --- |
| Patch test, bar in tension | any | rounding |
| Cantilever, against Timoshenko | 2 | 0.15% slender |
| Self-weight on a simple span: deflection, peak stress | 2 | 0.2%, 0.02% |
| Moving load: midspan moment, reactions | 2 | rounding |
| Curved beam, radius 3.5 × depth: edge stress | 2, then 4 | 3.3%, 0.9% |
| Small hole: peak stress | 4, 8, then 16 outwards | 0.9% low, 0.04% high, 0.06% high |
| Post tied to a beam, against one solid mesh | 1, 2, 4 | 4%, 1%, 1% |

Use **two elements through the depth**, roughly square, and more at tight bends.

## Speed

Two 40 m beams joined by posts, in WebAssembly in desktop Chromium on a cloud machine. Run it with [`solve_time.rs`](../../crates/bh-fea/examples/solve_time.rs).

| Members | Through depth | Unknowns | Prepare | Each load position, with stress |
| --- | --- | --- | --- | --- |
| 5 | 2 | 3,279 | 5 ms | 0.2–0.5 ms |
| 13 | 2 | 5,151 | 11 ms | 0.3–0.7 ms |
| 30 | 2 | 9,129 | 25–30 ms | 0.6–1.5 ms |
| 30 | 4 | 31,449 | 140–200 ms | 3–9 ms |

Phones are not measured yet ([#8](https://github.com/FaultySynapse/BridgeHorizons/issues/8)).

## What the open questions would cost

- **When stress shows ([#12](https://github.com/FaultySynapse/BridgeHorizons/issues/12)).** Either answer works. Live stress means preparing again on each edit, which the times above allow on a desktop. On a slow phone it would lag the finger slightly, or use one element through the depth while dragging.
- **What overload does ([#11](https://github.com/FaultySynapse/BridgeHorizons/issues/11)).** Highlighting needs only a strength per material. A moving collapse needs large movement, inertia and breaking, below. That is a separate, larger piece of work on the same meshes.

## How it extends

| Need | This approach | Fitted triangles | Cut cells |
| --- | --- | --- | --- |
| Joints | Choose the ties | Cut the mesh along the joint | Cut the grid along the joint |
| Preload | A starting strain in the member's elements | Same | Same |
| Large movement | Rotate each element with the material (corotational), and prepare every step | Same | Harder: material leaves its cells |
| Failure | Break ties, or remove elements | Same, but cracks follow the mesh | Cracks can cross cells |

## Limits

- **Overlaps count twice.** Two tied members are both there, like lapped plates, so the joint has the stiffness and weight of both. [#16](https://github.com/FaultySynapse/BridgeHorizons/issues/16) asks how that should be priced.
- **Stress inside a joint is per member**, and at the sharp corner of a joint it grows as the mesh is refined. Do not judge failure on that single point.
- **Tie stiffness is a compromise.** Use 3×3 points per element, with 1000 × Young's modulus ÷ depth² per unit area. Ten times softer adds visible give. Many more points, or far stiffer ones, lock the elements.
- **Bends tighter than half the depth fold the inner edge.** The solver reports an inverted element. Outlines must avoid this ([#2](https://github.com/FaultySynapse/BridgeHorizons/issues/2)).
- **Parts that can move freely are an error**, with a node on the loose part, so the game can show it. The check treats each member as rigid.
- **Extremely slender members are refused.** Rounding grows with slenderness and with finer meshes. A trial load must reach the supports to within 1%, or the solver reports the model as too flexible. In review, a cantilever of 100 × 0.05 m still came out within 0.3%, and 200 × 0.05 m did not.
- Small movements and linear materials only. No buckling yet.
