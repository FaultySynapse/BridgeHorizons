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
2. `rest` moves straight to where it hangs still under its own weight. It fails if a part is loose, free to turn on one circle, buckles, or is too slender to follow. `rest_except_loose` leaves parts that are joined to no support where they are instead. `step` works regardless.
3. `step` with the loads for each moment. Loads act at points of the material, so they follow it. **Use 120 steps per second.** A step much longer than the last is taken in parts.
4. Read movement, speed and stress at any time. Movement is true to scale.

Parts that rest on others with [contacts](analysis.md#contacts) slide and lift off as they move. Which points press is first taken from the last step, and the stiffness includes how a push turns as the parts do. The shape at rest is first looked for with all points pressing, and once that gets slow or seems done, with those that do. A part that swings on a small circle still needs a few factorisations for every step. Points that rest on ground that slides, or where a bond still holds, come and go all the time, and only change the factorisation that is there. Room is made ahead for the sides that a point may slide on to. Anything harder that lands gets a new one, because without it a thrown block can end up on the other side of what it hits.

It knows nothing about vehicles, pass criteria or playback.

## From a drawing to a recording

[`TestRun`](../../crates/bh-sim/src/test_run.rs) in `bh-sim` does this for a drawn structure on its site.

- **Start:** at rest under its own weight. Loose members start as built and fall, rather than being an error as they are for the stress analysis. If something can swing, buckles or would tear off, everything starts as built and the weight comes on over a second. That sways a long flexible structure, so one close to its limit may break where it would have stood.
- **Loads** implement `LoadCase`. Before every step they are given the structure, with the position and speed of its surface, and answer with forces at points on it. [Vehicles](vehicle.md) are one.
- **`record`** computes the next few frames, 30 for each second. Ask for a few at a time to play while computing. A break adds a new mesh and an extra frame, with the pieces still in place, so that playback can blend any two frames on one mesh.
- **Whether it is passed** is up to a `Judge` in [`rules.rs`](../../crates/bh-model/src/rules.rs), which knows nothing of the simulation. Show it every moment from the start, such as those of `CrossingRecording::moments`. Each outcome has the time it was decided, so that playback can reveal it then. [`Trial`](../../crates/bh-sim/src/trial.rs) does this for a whole test: it runs the crossing, keeps the `Score` of goal and achievements, and ends two seconds after the verdict. If `is_stuck` and the verdict is undecided, the test says nothing about the design.

[Its tests](../../crates/bh-sim/tests/test_run.rs) run whole designs: one that stands, one that snaps in the middle, one where the failure of a lower beam brings down the deck, and one with a loose member.

## Giving way

Code: [`yielding.rs`](../../crates/bh-fea/src/yielding.rs). `Motion::set_yielding` says which sections do it. In a test it is every material with a [ductility](../../crates/bh-model/src/material.rs), so far only steel.

- **Past its strength it stretches for good**, for little more stress, while the rest of the part takes over the load. The limit is on the von Mises stress, in any direction, so steel gives way in shear at 58% of its strength.
- **It breaks once it has stretched too far**, at 5% for steel. Real steel stretches several times further, but v asked for a bit, not for a wire. A 1 m deep beam over a 20 m gap sags about 0.65 m first.
- **Stress keeps rising a little**, by 1% of the stiffness. This spreads the stretching out. Without it, it would all gather in one element.
- **Shown stress goes past 100%** where it has given way, up to 140% at its limit of stretch.
- Springing back is 100 times stiffer than giving way. A solver step that takes one for the other goes much too far, and is shortened.

## Ground that slides

Code: [`shearing.rs`](../../crates/bh-fea/src/shearing.rs). `Motion::set_shearing` says which sections do it. In a test it is every anchor of soil or silt, each with its own [strength](../../crates/bh-model/src/material.rs), as [part of the model](analysis.md#from-a-drawing-to-a-model).

- **It is a solid that gives way in shear**, not a fluid or grains, so it is one more part of the same mesh. A slide shows as a band of elements that shear.
- **It is wet clay that is loaded quickly**: its shear stress has one limit, however hard it is squeezed (Tresca's rule, in plane strain). Dry sand, which holds more the harder it is squeezed, is not there.
- **A loaded area is all that counts**, so a wider footing holds more without any rule for it, and so does one near level ground compared with one at the edge of a bank.
- **Pressure acts on the ground in the shape it has now.** Under a footing it is five times the strength. Measured in the shape as built, as for other materials, a small shear would turn part of that pressure into more shear, and the footing would sink too early. The shear is measured from where sliding has left the ground, so the limit is as true after a slide as before.
- **It takes a little more as it slides**, which lets a slide find a balance.
- **A slide has a brake.** Past a shear of 0.5, ground takes much more. Its elements could not follow much further without turning inside out, which would end the test. So a footing 2 m wide under three times what it can carry sinks about a metre and then holds. This is for the simulation, not from soil mechanics.
- **It costs about four times as much as hard ground.** A truck crossing a 20 m gap between two banks of soil takes about 2 s for each 10 s of test, where concrete banks take half a second. Ground that slides needs more tries for each step, and more new factorisations.

## Going slack

Code: [`fibres.rs`](../../crates/bh-fea/src/fibres.rs). The elements of a [cable](analysis.md#cables) do it by themselves.

- **A cable that is pushed bows out and hangs**, and pulls again as soon as it is stretched. It can break, and then swings.
- **It hardly resists being pushed.** One too thick to bow out crumples instead, to three quarters of its length at most, where its elements would otherwise turn inside out. One up to a few times longer than it is thick still holds.
- **It turns from slack to tight over a strain of 0.003%**, not at once, which lets a test compute several times faster. As built it pulls with about 3 MPa, 0.3% of what steel rope can take.
- **Friction in it does not go by its stress.** If it did, it would come and go as elements turn slack and tight, and the shorter the step, the more so. Then no step is short enough to find a balance. It goes by how fast the cable is stretched, at 3% of the stiffness.

## Breaking

Code: [`crack.rs`](../../crates/bh-fea/src/crack.rs). Call `crack` after each step.

- **Cracks run between elements.** A side shared by two elements comes apart by copying its nodes. The lines between elements already run square across each member, which is how a beam snaps.
- **Each separate piece cracks at its most overloaded node**, along the side most square to the pull or push there, by one side per step. One at a time lets a break relieve the rest of its piece. Otherwise a member under an even pull would shatter everywhere at once.
- **For a material that snaps, the limit is the stress the player sees**: the strongest pull and push at a node, averaged over its elements, each against its own strength. One that gives way breaks at its limit of stretch instead, also averaged at a node, but only while it still carries that stress.
- **Hard ground breaks in the same way**, if it is of a material that snaps, so of concrete. Its mesh is not cut where a member sits in it, so it is as strong there as if it were whole. The recording has it as a mesh of its own, `pilings`, next to that of the members, and [`ground-view.ts`](../../app/src/render/ground-view.ts) draws the pieces.
- **Nothing is ever removed**, so mass is kept, and joints and loads stay attached to the same material. Loads must be made again after a break, because there are new nodes.
- Pieces pass through each other. v has said that is fine. They do not pass through the ground.

## Landing

Code: [`landing.rs`](../../crates/bh-sim/src/landing.rs), with [`hold.rs`](../../crates/bh-fea/src/hold.rs) for what the solver needs to know and [`land.rs`](../../crates/bh-sim/src/land.rs) for the line of the ground. [Vehicles](vehicle.md#limits) land on the same line.

- **A node that falls into the ground forms a joint with it there**, as v suggested. Each is a soft spring with a damper, so a piece sinks in by a few centimetres and stops without a bounce. It turns about the first node that lands until others do.
- **A joint slips** when it is pulled along the ground harder than it is pressed on, so pieces slide down steep banks. It lets go once it would hold a piece down.
- **Only what has come loose lands on the banks.** It has to have moved by more than 0.3 m, with nothing that holds it up for a tenth of a second. So landing has no part in how a deck rests on soft ground, which can sink by more than a metre with it, and leaves alone what is built into the ground. Something that starts just above the ground can end up about half a metre deep in it.
- **What was built deeper than 0.1 m into a bank falls out of it freely**, and lands on the ground after that. Otherwise the foot of a huge arch wedges itself in there, and crushes soft ground until the solver finds no way on.
- **What is still held up lands on the floor**, such as half a span that hangs on one bank. It goes into the side of a bank, or into anchor ground close below, until it has moved by 3 m, which is more than soft ground takes a deck. Then it stays as deep as it is.
- **Vehicles drive on a wreck as on any road.** Once one has stood on a piece that lies on the ground, or for one that still hangs on a bank on the part that does, it counts as fallen and can no longer arrive, or a heavy truck could pass on the plainest steel beam, down to the road below and up again. A piece more than about a metre deep that still hangs on a bank is not noticed. The rule is a placeholder ([#295](https://github.com/FaultySynapse/BridgeHorizons/issues/295)).
- **The ground is one line from left to right**: the top of all anchors, as it is now, without pieces that have cracked off. It goes on level beyond the outermost ones. Between them it is at `Site.floor`, without which nothing lands at all. The app takes it from the [backdrop](../../app/src/backdrop.ts) in `testSiteOf`. Where that shows water, things sink to about its bed.
- **A piece that has landed no longer breaks**, unless it still hangs on to the ground it was built on. A timber truss that went on to shatter on the ground took twice as long to work out as its whole fall. A joint itself costs next to nothing, but thin parts that buckle when they hit the ground do: the truss of the lesson Truss takes about twice as long as if it fell for ever. It would be five times as long if the solver did not settle for less accuracy once anything has landed (`ROUGH` in [`motion.rs`](../../crates/bh-fea/src/motion.rs)).
- The ground does not feel what lands on it. Only nodes are stopped, so a corner of the ground can reach into a piece between two of them, by less than half an element.

## Letting go

Code: [`bond.rs`](../../crates/bh-fea/src/bond.rs). Call `let_go` after each step.

- **Each spot of a [bond](analysis.md#bonds) goes on its own.** In every step, the worst spots of each joint that are past their limit let go, with those within 10% of them. The rest takes over in the next step. So a joint peels from an end, and an even pull opens it all at once.
- **A few spots at a time are taken out of the factorisation that is there.** When more go in one step, a new one is faster.
- **The parts stay whole and the mesh stays the same.** Glued parts then push and slide, as their contacts were there all along.
- No rest is accepted that a bond could not hold.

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

[`crack.rs`](../../crates/bh-fea/tests/crack.rs) checks breaking. A beam on two supports holds at 102% of the strength that beam theory asks for, and at 98% snaps in the middle.

[`yielding.rs`](../../crates/bh-fea/tests/yielding.rs) checks giving way:

| Check | Allowed error |
| --- | --- |
| Bar pulled past its limit: length under load, and after | 0.01% |
| Cantilever loaded to 1.1–1.4 times where it first gives way: droop, against plastic theory | 4% |

[`shearing.rs`](../../crates/bh-fea/tests/shearing.rs) checks ground:

| Check | Holds at | Slides at |
| --- | --- | --- |
| Long strip footing on level clay, 8 elements wide, as a share of Prandtl's 5.14 × strength | 96% | 110% |
| Upright bank, 16 elements high, as a share of the height 3.78 × strength ÷ weight | 95% | 112% |

[`bond.rs`](../../crates/bh-fea/tests/bond.rs) pulls on a lap joint. It holds at 95% of its strength by theory and comes apart at 105%. Drawn joints that are pulled evenly [let go](../../crates/bh-sim/tests/test_run.rs) between 80% and 102% of their area times the strength.

A [drawn steel beam](../../crates/bh-sim/tests/test_run.rs) built in at both ends stands at 90% of the load at which plastic theory says it collapses. At 120% it sags more than three times as far, and stays bent.

## Speed

[`motion_time.rs`](../../crates/bh-fea/examples/motion_time.rs), in WebAssembly in desktop Chromium on a cloud machine, at 120 steps per second. Milliseconds to compute each second. "Swinging" has one support gone and everything turning. "Breaking" is too weak for its own weight. The cloud machine's speed varies by half between runs.

| Members | Unknowns | Standing | Swinging | Breaking |
| --- | --- | --- | --- | --- |
| 5 | 3,279 | 115 | 204 | 972 |
| 13 | 5,151 | 218 | 555 | 1,152 |
| 30 | 9,129 | 346 | 659 | 2,682 |

Nothing gives way in these. Stretching steel is not timed in WebAssembly yet. Natively, random steel designs took no longer than when steel snapped at once.

So a test can play while it is still being computed until it breaks up, when a large one falls behind ([#62](https://github.com/FaultySynapse/BridgeHorizons/issues/62)). [`Playback`](../../app/src/playback/playback.ts) then slows down as what is ahead runs out, so that it hardly ever has to stop and wait. Pause, reverse and slow motion come from saved frames. Phones are not measured yet ([#8](https://github.com/FaultySynapse/BridgeHorizons/issues/8)).

## Limits

- Nothing floats or is slowed down by water. The arrows for forces leave out what the ground does to pieces that have landed.
- Ground is stronger with coarser elements: a bank of four elements high slides at about 120% of the known height, one of eight at about 110%. Its shear stress at nodes is never more than it can take. That goes past its strength only by what sliding adds, which is little until the brake is on. It never cracks if `crack` is given an infinite strength for it, and holds a pull as well as a push.
- A cable that snaps under a high pull whips back, and a heavy load that comes on at once makes cables shake. Either can take several times longer to compute than it plays ([#62](https://github.com/FaultySynapse/BridgeHorizons/issues/62)).
- Merged joints never break. Members break beside them.
- Glue and bolts snap, and do not stretch first ([#122](https://github.com/FaultySynapse/BridgeHorizons/issues/122)). Members fall through each other where bolts have failed. The ground still holds them.
- Stress at the sharp corner of a joint grows as the mesh is refined, so the load at which a member breaks there depends on the mesh.
- Members resist breaking where the lines across them are tilted by more than about 53°, as they can be near very sharp corners.
- A corner that belongs to one element is not judged. A member held all across its end breaks one element away from there, at slightly more than its true strength.
- A constant load left on a small loose piece throws it down absurdly fast. Take loads off what is falling.
- Pieces that spin very fast slow down. At two turns a second they lose about 5% in ten seconds, and the loss climbs steeply above that.
- Pushed far beyond any real strength, an element can turn inside out and stay so. Breaking has to come first.
- Bent back and forth, steel gives way at the same stress both ways. Real steel gives way sooner on the way back.
- Ties that hold in one direction only do not turn with the parts they join. No joint uses them, because parts that slide have contacts.
- Friction time damps fast vibrations more than slow ones. 0.002 s suits a bridge and has not been tuned.
