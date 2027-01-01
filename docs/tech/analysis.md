# Stress analysis

Chosen in December 2026 for [#1](https://github.com/FaultySynapse/BridgeHorizons/issues/1). Code: [`crates/bh-fea`](../../crates/bh-fea/src/lib.rs).

**Each member gets its own mesh, swept along its curve. Where members overlap, springs tie the meshes together.** Elements are 8-node quadrilaterals. The stiffness is factorised once, then reused for every load position.

## Why

- **No general meshing.** A member is already a curve with a height, so its mesh is a mapped grid that follows both edges exactly.
- **An overlap becomes a joint, not a new shape.** Types differ in where the ties are, which way they hold, and whose material stays. The player can change a joint without anything being remeshed.
- **It is accurate with few unknowns.** Below, a sloping cantilever ten times longer than deep, against its exact solution. "Edge" is the worst error in edge stress as a share of the peak.

| Method | Elements through depth | Unknowns | Tip error | Edge error |
| --- | --- | --- | --- | --- |
| **Swept 8-node quads** | 1 | 100 | 0.02% | under 0.01% |
| Fitted 6-node triangles | 1 | 120 | 0.08% | 1.7% |
| | 2 | 400 | 0.01% | 0.4% |
| Cut cells on a fixed grid, quadratic | 1 | 266 | 0.35% | 2.3% |
| | 2 | 654 | under 0.01% | 0.6% |

Each was loaded with the exact end stresses and held by the exact movement at the root. Elements were square. The triangles and cut cells were throwaway prototypes and are not in the repository. The triangles were cut from the same regular grid, which flatters them. The cut cells are the worst of five grid positions with ghost-penalty stabilisation.

Both alternatives work, but cost more here. Triangles need a merged outline and a robust mesher for every overlap, and the merge loses which member is which. A fixed grid has to be fine enough for the thinnest member everywhere.

## Accuracy

[`benchmarks.rs`](../../crates/bh-fea/tests/benchmarks.rs) runs in CI and states each tolerance.

| Check | Mesh through depth | Error |
| --- | --- | --- |
| Patch test, bar in tension | any | rounding |
| Cantilever, against Timoshenko | 2 | 0.2% slender |
| Self-weight on a simple span: deflection, peak stress | 2 | 0.2%, 0.03% |
| Moving load: midspan moment, reactions | 2 | 0.04%, rounding |
| Curved beam, radius 3.5 × depth: edge stress | 2, then 4 | 3.4%, 0.9% |
| Small hole: peak stress | 4, 8, then 16 outwards | 0.7% low, 0.07% high, 0.06% high |
| Post tied to a beam, against one solid mesh | 1, 2, 4 | 5%, 1%, 1% |
| Beam lying over an edge: load that tips it | 2, 4 | within 1% |

Stiffness uses 3×3 integration. The cheaper 2×2 rule made short pieces one element wide many times too soft at a point support. Stress is still sampled at the 2×2 points, where it is most accurate.

Use **two elements through the depth**, roughly square, and more at tight bends.

## Bonds

A [bond](../../crates/bh-fea/src/bond.rs) is glue or bolts: ties that let go for good once their ends are too far apart, each on its own. That distance is the strength over the stiffness. In a still picture they only report how much of it is used. In [movement](collapse.md#letting-go) they let go. Where two parts lie against each other, only a pull or a shear counts.

[`bond.rs`](../../crates/bh-fea/tests/bond.rs) checks how a lap joint shares its load against Volkersen's theory, within 1%.

## Contacts

[Contacts](../../crates/bh-fea/src/contact.rs) let parts push each other, slide without friction and come apart. Points on one part press on a line of element edges on the other, as springs that only push.

- For a still picture, everything is solved once as if the contacts were soft springs that also pull. A [small system](../../crates/bh-fea/src/release.rs) then finds the points that lift off and what the others need to be stiff, with one unknown for each. So a load still costs little. If the parts cannot balance without a pull, one of them tips or falls, and it is reported as loose.
- In [movement](collapse.md) a point follows the line as it slides, and drops off its ends. It only meets the line it was given, so parts that fall onto others still pass through. Falling onto the ground is [another matter](collapse.md#landing).

[`contact.rs`](../../crates/bh-fea/tests/contact.rs) checks a block that slides, falls and bounces, and a bar that swings on a peg, against rigid bodies.

## Cables

A [cable](../../crates/bh-fea/src/fibres.rs) is strong fibres along the member in a body with 0.5% of their stiffness. The fibres of an element share one stress, and there is one element through the depth, so a cable hardly resists bending. It can have any curve and thickness.

For a still picture, the solver settles two things that a linear one leaves out:

- **Which cables are slack.** Each stretch between joints is solved as if it could be pushed. The [small system](../../crates/bh-fea/src/release.rs) that lifts contacts off then takes the push out of those that would have one. A part that would be free to move without them is reported as not held, unless it is small and hardly moves, such as a pin where two of them cross. So is anything that moves by more than a tenth of the size of the whole, because then little more than the slight stiffness of cables holds it.
- **How a pull keeps a cable in line.** A tight cable resists being moved sideways. That depends on its pull, so `Solver::under` solves for the weight a few times, until the pulls change by less than 1%. Loads that are added later keep that stiffness.

[Movement](collapse.md#going-slack) needs neither. [`cables.rs`](../../crates/bh-fea/tests/cables.rs) states each tolerance:

| Check | Still | Moving |
| --- | --- | --- |
| Two cables sharing a load | 0.2% | 0.3% |
| Frame with crossed diagonals, one slack: pull in the other | 0.2% | 2% |
| Tight cable pushed sideways | | 2% |
| Level cable under its own weight: sag | | 3% |

## Speed

Two 40 m beams joined by posts, in WebAssembly in desktop Chromium on a cloud machine. Run it with [`solve_time.rs`](../../crates/bh-fea/examples/solve_time.rs).

| Members | Through depth | Unknowns | Prepare | Each load position, with stress |
| --- | --- | --- | --- | --- |
| 5 | 2 | 3,279 | 6 ms | 0.3 ms |
| 13 | 2 | 5,151 | 13 ms | 0.3 ms |
| 30 | 2 | 9,129 | 30 ms | 0.6 ms |
| 30 | 4 | 31,449 | 155–230 ms | 3–7 ms |

Phones are not measured yet ([#8](https://github.com/FaultySynapse/BridgeHorizons/issues/8)).

## What the game asks of it

- **[The load tool](../gameplay/testing.md)** needs this solver and a strength per material. A placed load that moves reuses the preparation, so it can follow the finger.
- **[Test](../gameplay/testing.md)** needs large movement, inertia and breaking, which [Movement and collapse](collapse.md) covers on the same meshes.

## From a drawing to a model

[`bh-sim`](../../crates/bh-sim/src/build.rs) does this for every member and anchor.

1. [Sweep](../../crates/bh-sim/src/sweep.rs) it into elements about half as long as the member is deep there. Lines across the member are square to it, and fan out towards a corner to meet the next stretch.
   - What the player [trimmed](../../crates/bh-model/src/trim.rs) is then taken out in the same way as [a cut](../../crates/bh-sim/src/carve.rs) below. The rest is treated as if it had been drawn like that, and pieces of it stay however short they are.
2. [Tie](../../crates/bh-sim/src/join.rs) it to others at each of its [joints](../../crates/bh-model/src/joint.rs). Edges that only touch are not joined, and neither are overlaps thinner than 2% of the member.
   - A merged joint has stiff ties all over. A bolted one has softer ones that are a bond, with the [strength](../../crates/bh-model/src/bond.rs) of the softer material. One with the ground meets along the edge of the member, as a glued one below, with [anchor bolts](../../crates/bh-model/src/bond.rs) in place of glue. The ground bears it by itself. It is not cut, so vehicles still find its surface, and ground that can break is as strong there as if it were whole. One that reaches the underside of the ground has nothing below it, and only its bolts keep it from being pushed out there.
   - Where members merge, only the first of them keeps its material. Each later one makes room: its elements there keep a thousandth of their thickness, and one partly inside keeps the part that is outside. Its stress there is still that of the solid, because it stretches along.
   - Members that ignore each other have no ties.
   - Where parts slide or are glued, one is [cut back](../../crates/bh-sim/src/carve.rs) to the edge of the other. Its nodes near the edge move onto it, and each element is then kept or left out whole. So the edge is smooth, though a corner in it is cut off by up to half an element, and a layer thinner than about a third of an element can be lost. The two [push](../../crates/bh-sim/src/contact.rs), as if a thin layer of the softer one lay between them, and glue is a bond at the same places. Where the mesh misses a corner, the glue beside it holds up to three times as much instead.
   - A circle gets its own round mesh, and [finer elements](../../crates/bh-sim/src/round.rs) in rings around it in what it goes through, because stress there changes over a distance that goes with its size. They share the nodes of the coarser ones further out. A circle without room for them, at an edge or end or close to another one, only cuts the coarse mesh as any other part would.
   - A [preset shape](../../crates/bh-model/src/shape.rs) more than twice as long as it is wide, or as wide as it is long, is swept like other members, with its points made a little blunt. Others get [their own mesh](../../crates/bh-sim/src/shapes.rs): an oval that of a stretched circle, and a polygon a small grid at each corner.
   - A circle that nothing else holds is free to spin where it lies, which would count as loose. A slight resistance to turning holds it while everything is at rest.
   - Where a member lies over itself, by crossing or by bending with no room on the inside, its layers share one thickness and are tied together. They weigh and carry as one solid.
   - Where a member closes into a ring, its ends are joined along the depth they share. An angle of up to 0.1 radians between them is closed. A wider one stays a notch, as drawn.
   - A [cable](../../crates/bh-sim/src/cables.rs) is split where it is joined to anything, because its pull changes there. Its elements are four times longer than it is deep, and square where it is cut back to the edge of another part. The line between two of them lies along that edge, also at an angle. A circle or a preset shape of cable material is solid, and so is the part of a cable around a circle, like the eye at the end of a real one.
3. Hold the underside of each anchor, and the ends where [more ground follows](../../crates/bh-model/src/site.rs) from moving along.
   - An anchor of concrete [can break](collapse.md#breaking), so it has elements of up to a metre, and at least four each way. Cracks run between them. Smaller ones would find such high stress at the corners of a seat that the concrete chips under any bridge.
   - An anchor of soil or silt has elements of half a metre at its top, because it slides along bands there, and each layer is half as deep again as the one above it. Nothing makes it thicker. A member in it takes its place. The soil pushes on the member and clings to it with all of its [strength](../../crates/bh-model/src/bond.rs) until it has shifted by 5 mm. In a still picture it only gives, and never slides, so the share of its strength that it uses can go past 1. That share is its greatest shear stress against its strength. A bank with a free side should be less than about 8 m deep, because this soil cannot stand higher under its own weight.
   - Ground that goes on for long is a row of anchors with [`CurveType::Layer`](../../crates/bh-model/src/layer.rs): their heights are measured straight up, so they fit beside and on top of each other on any slope. Anchors are not joined to each other. Each is held along its underside by itself, and soft ones also at both ends. Elements of a layer are 2.5 m long, and small only within 3 m of what is joined to it. Hard ones still have at least four through their depth. So 80 m of ground with two piles costs little more than 20 m.
4. Load it with its own weight, and that of the [road surface](vehicle.md#what-it-drives-on). [Test loads](../../crates/bh-sim/src/loads.rs) each press on a metre of the nearest top surface that is not inside something else. Members that ignore each other do not cover each other. For the still picture, the weight of a cable that hangs free is put where it is held. Otherwise it would seem to sag like a very soft beam.
5. [Report](../../crates/bh-sim/src/results.rs) movement, and stress as a share of the material's strength. In a material that snaps, the strongest pull and the strongest push at a point are each judged alone. Both are reported, and the worse one counts. Steel gives way first, so the worse one is its von Mises stress.
6. Report strain in the directions where the material becomes longest and shortest. It is measured against the shape as built, with what has given way.
7. Report the [forces from outside](../../crates/bh-sim/src/forces.rs): the weight of each piece at its centre of mass, and the sum of the ties between each member and the ground, bonds included. A merged or bolted joint also twists the member, which is not reported.

[`cables.rs`](../../crates/bh-sim/tests/cables.rs) checks designs with cables: a hung deck carries within 2% of its weight, and a small suspension bridge sags within 15% of what it does in a test.

[`drawn_designs.rs`](../../crates/bh-sim/tests/drawn_designs.rs) checks whole designs, resting on steel blocks. The first three are of steel too, so most of their error is that the blocks give a little:

| Check | Error |
| --- | --- |
| Beam built in at both ends: midspan stress, deflection | 5%, 7% |
| Cantilever: tip deflection | 4% |
| Beam on two circles with a load near one: what each holds | 0.1% |
| Test load on the first beam at midspan: added stress, deflection | 2%, 5% |
| Test loads on the cantilever: added stress | 1% |
| Beam on two posts: push in the posts | 1% |
| Beam on two circles, 0.1 to 0.35 m in radius: midspan stress | 2% |
| Two bars leaning on each other, with circles at three points: push along them | 0.1% |
| Bar hanging from a circle: greatest push, against 0.85 × 4P/(πDt) | 5% |
| Slender circular arch: push at the crown, against a parabola | 3% |
| Beam that slides on two banks: midspan stress | 3% |
| Beam on two circles, 0.1 m in radius: midspan stress, deflection | 1%, 1% |
| Two merged beams, against one as deep: weight, sag, edge stress | 0.1%, 2%, 2% |
| Beam on two circles: midspan strain, along and across | 1%, 2% |
| Two legs of one member, half over each other: tip deflection, against one deep beam | 1% |

[`soil.rs`](../../crates/bh-sim/tests/soil.rs) checks soil. The app draws its mesh with [`soil-view.ts`](../../app/src/render/soil-view.ts), in place of the still block. A block 2 m wide on it holds at 90% of Prandtl's load and sinks at 130%. Near the free side of a bank, soil takes less: a fifth less at 5 m from it.

[`shapes.rs`](../../crates/bh-sim/tests/shapes.rs) checks preset shapes. Ovals, hexagons and octagons on two circles, 4 to 16 times as long as they are deep, have the midspan stress of theory within 3%. A slender triangle out of a wall sinks within 9% of a wedge, because the bolts in the wall give. Hexagons and triangles on two posts sag as almost the same ones drawn point by point, within 15%. The slender ends of those differ a little.

[`trimming.rs`](../../crates/bh-sim/tests/trimming.rs) compares trimmed designs with others. A cantilever trimmed where a post crosses it sinks within 1% of one drawn that long.

## How it extends

| Need | This approach | Fitted triangles | Cut cells |
| --- | --- | --- | --- |
| Joints | Choose the ties | Cut the mesh along the joint | Cut the grid along the joint |
| Preload | A starting strain in the member's elements | Same | Same |
| Large movement | Measure strain against the shape as built, and [keep the preparation while it helps](collapse.md) | Same | Harder: material leaves its cells |
| Failure | [Break ties](#bonds), or separate elements | Same, but cracks follow the mesh | Cracks can cross cells |

## Limits

- **Cuts finer than the mesh are lost.** An element is kept or left out whole, so a trimmed tip or a cut at a shallow angle can still be there in part, though it has no price ([#177](https://github.com/FaultySynapse/BridgeHorizons/issues/177)).
- **Bolted overlaps count twice.** Both members are there, like lapped plates, so the joint has the stiffness and weight of both.
- **Merging ends at an element, not exactly at an edge.** An element partly inside another member is thinner all over instead of cut. A strip a tenth as deep as the beam it merges with sags 8% less or more depending on which came first.
- **Stress inside a joint is per member**, and at the sharp corner of a joint it grows as the mesh is refined. Do not judge failure on that single point.
- **Tie stiffness is a compromise.** For merged parts, use 3×3 points per element, with 1000 × Young's modulus ÷ depth² per unit area. Ten times softer adds visible give. Many more points, or far stiffer ones, lock the elements.
- **On a curve tighter than the depth on its inside**, which is half of it for a centred member, the inner edge stops just short of the centre of the curve, so elements there are thin wedges. Do not judge failure on their stress alone. Lines across the member are shortened where they would run into each other, and a few such curves are still refused.
- **Parts that can move freely are an error**, with a node on the loose part, so the game can show it. The check treats each member as rigid.
- **Around a circle without room for fine elements**, the coarse mesh hides much of the stress. This is so for one at the very edge or end of a member, or one that almost touches another circle. Circles through a preset shape that is not swept never get them, and a small one can be lost there ([#184](https://github.com/FaultySynapse/BridgeHorizons/issues/184)).
- **Extremely slender members are refused**, with a node on the member. Rounding grows with slenderness and with finer meshes. At 0.05 m deep and two elements through the depth, a 100 m cantilever is within 0.5% and a 110 m one is refused.
- **Sharp corners can fail** when the height changes near them, because the fan folds ([#40](https://github.com/FaultySynapse/BridgeHorizons/issues/40)). It is common beyond 150° and happens now and then from about 100°. The player is told which member. About 1 in 40 random members that lie over themselves are refused, for this or for a tight curve. A member with all of its depth on one side also fails where it turns straight back along its own line.
- **Many members on top of each other are refused**, to limit memory.
- **Cables that change shape a lot under a load** are only roughly right in a still picture. A load added to a level or curved cable moves it too far, and one that is bent up into an arch or a ring, or sticks out into the air, can seem to stand, though it falls in a test.
- **A thin curved cable that is glued at a shallow angle**, below about 25°, can be left without glue. Bolts hold there.
- Small movements and linear materials only, so no buckling, and stress past 100% is only a sign of how far a part is overloaded. [`Motion`](collapse.md) handles large movement, buckling and giving way.
