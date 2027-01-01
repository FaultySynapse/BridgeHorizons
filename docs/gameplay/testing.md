# Testing and understanding

The player should come away knowing why a structure held or failed, not just whether it did.

## Stated

Stresses are visualised to help the player understand the mechanics. The player works in two modes. Design is our name, for what v called the normal design view.

- **Design** is the normal design view. It has no loads and no simulation, until the player picks the tool for test loads.
- The **load tool** shows the structure under its own weight, and lets the player place test loads on it. Overloads are shown, but nothing fails and nothing changes with time. It was a mode of its own, called Check, until v asked for a tool on 2026-12-30.
- **Test** simulates the design over time and decides whether the [scenario is passed](scenarios.md).
  - The load is applied and the structure stretches under it.
  - Materials like steel stretch a bit before they snap, so that loads can move to other parts. This need not be realistic.
  - Where it fails it splits, and the structure collapses. This is mostly for spectacle, but it also shows how one failure leads to the next. Falling pieces may pass through each other, but not through the ground, which breaks the illusion. That need not be accurate. v suggested on 2027-01-01 that they form a joint where they touch it.
  - The player can pause, reverse and slow down. This can be faked from saved moments, so the simulation does not have to repeat exactly.

On 2026-12-30 v said how overlays, such as stress and movement, go together with tools:

- They stay on when the player switches tools. The two are independent.
- While movement is shown bent out of place, a ghost of the original placement shows with every tool except the one for loads and the default one that selects, so that the player can build on it. ([#152](https://github.com/FaultySynapse/BridgeHorizons/issues/152))
- What v would love to see: create a design, add a load at the centre, switch on stress and see that it is high, leave the load tool with stress still shown, select the member, make it thicker, and watch stress and deflection go down.
- Switching deflection on or off is animated.

With results on screen, in Design or in Test, the player can switch from the normal view to others, such as stress or strain.

On 2026-12-31 v asked for these about the buttons for overlays:

- They are always visible.
- They look like what they do. Only one of the colours can be on, and a press on that one switches it off. Deflection is on its own, and each press switches it on or off.
- The game should not switch one on by itself, as it did the first time a test ran. v suggested this, as well as that the change of colours is animated, because the sudden light was jarring.

## Current direction

- Layers that show mass and forces. Showing how force flows inside members is [a later step](https://github.com/FaultySynapse/BridgeHorizons/issues/97).
- Steel that gives way stays bent, and is striped while it stretches. How far it stretches before it snaps is a placeholder.

What works now, as a placeholder:

- Entering Test starts one at once: the structure under its own weight, and a vehicle that crosses it. It ends about two seconds after it is decided. A line then says whether it was passed, with how many achievements, or why not. It appears when playback gets to that moment, and goes away when the player goes back. Leaving Test drops it, and coming back runs it again.
- A **Scenario** button opens all about the scenario in every mode: its name, the main goal, special prices and joints, the achievements, and the way to all other scenarios. v found that the name Goals hid most of that. The name Scenario is our choice. On a phone the list keeps clear of the stress legend and the controls, and scrolls where it does not fit. On a small phone, an open list folds away the legend and the upper row of controls until it closes. Each is open, done or missed. While building, it shows at once what the design rules out.
- That list opens by itself when a test passes for the first time or earns a new achievement. What is new glows for eight seconds, which is our guess, and so does the way to the other scenarios if a new one opened. A pass that adds nothing leaves it closed.
- Lists and menus open quickly out of the button or place they belong to, so that their colours do not come as a flash. A post joins an open list to its button. With reduced motion they only fade in, and what is new is coloured without pulsing. The lists of pickers are the browser's own, and open as it likes.
- The player switches modes at any time, with one press. Design allows edits. Test only lets the player look around, and a member that has only a start is waiting on return.
- The change of mode is animated, as v asked on 2026-12-31. The white plate slides to the other name while the old picture fades into the new one, and the controls fade in. The player can go on at once. The plate jumps for players whose device asks for less motion.
- The switches for the layers are always in view, in Design and in Test, also before anything is built. All are off at first. Only the player switches them, and they stay as they are with every tool and through a test. Picking the load tool switches none on, which is how we read v's wish that the game does not. It does say when a joint or the whole structure cannot hold.
- With a layer on or the load tool in hand, Design works out how the structure stands. Without either it is only a drawing, and test loads are out of sight until then.
- While it shows, results follow each finished edit. The last ones stay on screen until the new ones are there, so stress is seen to change. They go while a point is dragged, and when a member is added or removed.
- With the load tool, each press places a test load, and sliding adjusts it. A press on a load takes hold of it, to drag it along, make it lighter or heavier, or remove it. With any other tool, or none, loads stay where they are and presses pass them by.
- On an upright phone, the controls for a load leave the bridge in view, however far it bends. On one held sideways they take a single low row.
- A load rests on the nearest top surface, and stress follows as it moves. If nothing is under it, it turns pale and the player is told that it does not count.
- With Movement on, the scale stays the same while loads change, so a heavier load bends the structure more on screen. It also stays while members change, so a thicker one bends less. It is chosen again when a member is added or removed, and when Movement is switched on. Very large movement stops at a limit, so that it stays in view.
- When colours come, go or change, the old picture fades into the new one, the surroundings with it, in a little under half a second. While something is dragged, colours go at once, so that nothing covers it.
- Switching Movement on or off while building takes half a second, in which the bridge bends or straightens. It jumps for players whose device asks for less motion.
- The ghost is a pale blue bridge where it was built. The member being drawn shows in front of everything. The look is a placeholder. Without a tool, only a thin outline shows where the bridge was built, points lie on that, and a press selects the member that is seen there.
- Test loads cost nothing, are no part of the design, and are only seen while building with a layer on or the load tool in hand. Undo does not affect them. They are still there when the player comes back to them.
- If a member stops the structure from being checked, for example because nothing holds it, it glows red and the player is told why. The legends make room until there are results. The player can switch the layers off to go on building without that.
- Test does not refuse a loose member. It falls. If a design cannot be tested at all, the player is told why, and the member at fault glows red.
- Four layers: **Stress**, **Strain**, **Movement** and **Forces**. Stress and Strain are two halves of one control, because both use colour. The one that is on has a cross, for what another press does. Movement and Forces each have a box to tick.
- Strain shows how much longer (red) or shorter (blue) the material has become, in percent of its length. All materials share one scale, so the player can see that a stiff one stretches less under the same stress. Steel that has given way stays coloured. The ends of the scale fit the largest strain so far, and grow in steps during a test.
- Forces draws an arrow for everything that acts on the structure from outside. The weight of each member hangs from its centre, loads and wheels press where they stand, and the ground pushes back at each joint with it. A force four times as strong has an arrow twice as long, so the player sees the ground take more on the side a heavy load is nearer to. They are off until switched on.
- Arrows keep their scale during a test. Very weak forces have a shortest length, so that they can be seen, and very strong ones a longest. When a member breaks, each piece has its own weight.
- Stress shows as a percentage of what the material can take, blue for compression and red for tension. Colour changes in steps, so the player can follow lines of equal stress. Stripes mark where the limit is passed, with a dark rim at the edge so that small spots show too.
- Soil has the same colours, also before a test, so that the player sees where the ground is close to sliding. v asked for this. The percentage is how much of its strength against shearing is used, and stripes mark where it slides, or is about to. A small striped spot at the foot of a bank or under an edge is common and need not lead to a slide. Hard ground has no colours, and strain leaves soil as it is. A press on soil does not read out its percentage yet ([#235](https://github.com/FaultySynapse/BridgeHorizons/issues/235)).
- A press on the structure reads out the stress or strain there, whichever is shown, as a number beside a dot. Without a tool it still selects the member as well. With the load tool, a press places a load instead. The reading stays with the material as it moves, through a break and through playback. A press on nothing or on the vehicle puts it away, and so does a change to the structure.
- Where members overlap, the player sees the one closer to its limit. Joints are only outlined, so that they do not tint the stress.
- While building with stress on screen, selecting a joint with bolts or glue tells how much of what it can take is used where it is pulled hardest. A joint that is pulled harder than it can take is marked purple, which no stress is, and the player is told so.
- In Test, a joint turns purple as soon as its bolts or glue start to give way, and the player is told so. The mark stays with the part that keeps the shared space, or would, as it moves and falls. A purple mark on the timeline shows when it began. This look is a placeholder. The test does not say how much of a joint still holds.
- Material that is pulled one way and pushed the other, as in shear, shows the stronger of the two. It never looks unstressed.
- Movement is enlarged enough to see, and the player is told by how much. On a low screen the number is in the Movement button. A thin outline shows where the structure was built.
- A test can be played, paused, reversed, slowed down, and dragged to any moment. Red marks on the timeline show when something broke. While a test is still being worked out, the timeline grows smoothly, and keeps its length while the player has hold of it. When that takes longer than it plays, as it can when a large bridge breaks up, playback slows down gradually rather than stop and start. A bar then shows about how much of the test is worked out, with a button that stops it and goes back to Design. The bar also shows when a test takes more than a second to begin. This is a placeholder. Layers can be switched at any moment.
- During a test the structure moves at its real size. The Movement layer enlarges it, less so if it sags very far. Once something breaks, movement returns to its real size within half a second, so that the collapse looks right.
- A car or truck drives from left to right, slowing down for steep bends. The structure bends and its stress changes as it goes. If its road breaks, it tips and falls with the pieces. It can drive on over pieces that lie on the ground, but has failed then, which is a placeholder. Where nothing is below it, it comes to lie on the ground, often on its roof. It stops in front of a deck that starts more than about a metre above the bank. On a road that is too steep, it tips over backwards and falls to the ground, which is a placeholder.
- It drives only on [road](building.md) and the ground. It passes everything else as if that stood beside the road. It rolls over cracks, and falls into wide holes. How fast it goes decides whether it clears a hole of about a metre.

## Open

- [Does a bridge pass if the vehicle crosses on its wreck?](https://github.com/FaultySynapse/BridgeHorizons/issues/295) For now it does not.
- [What should a slow test do while it is still being worked out?](https://github.com/FaultySynapse/BridgeHorizons/issues/216)
- [How should test loads behave?](https://github.com/FaultySynapse/BridgeHorizons/issues/75)
- [Should movement look larger than life during a test?](https://github.com/FaultySynapse/BridgeHorizons/issues/47)
- [What should happen to members that only touch?](https://github.com/FaultySynapse/BridgeHorizons/issues/39)
- [How should strain be shown next to stress?](https://github.com/FaultySynapse/BridgeHorizons/issues/100)
- [How should weight and forces be shown?](https://github.com/FaultySynapse/BridgeHorizons/issues/98)
- [How technical should stress on the bridge be?](https://github.com/FaultySynapse/BridgeHorizons/issues/18)

Code: [`modes.ts`](../../app/src/modes.ts) for what each mode allows, [`app/src/render/`](../../app/src/render) for the 3D view and [`crates/bh-fea`](../../crates/bh-fea/src/lib.rs) for analysis. The layers are in [`analysis-view.ts`](../../app/src/render/analysis-view.ts), their colours in [`stress-scale.ts`](../../app/src/render/stress-scale.ts), the ends of the strain scale in [`strain-scale.ts`](../../app/src/render/strain-scale.ts), and how each pixel gets one in [`stress-material.ts`](../../app/src/render/stress-material.ts). Their switches are in [`layers-panel.ts`](../../app/src/ui/layers-panel.ts), and [`dissolve.ts`](../../app/src/render/dissolve.ts) fades from one look to the next. What a press reads out is found by [`spot.ts`](../../app/src/render/spot.ts), and joints that give way are marked by [`failed-joint-view.ts`](../../app/src/render/failed-joint-view.ts). Arrows are in [`forces.ts`](../../app/src/render/forces.ts), and the forces come from [`bh-sim`](../../crates/bh-sim/src/forces.rs). [`own-weight.ts`](../../app/src/own-weight.ts) decides when to analyse, [`load-tool.ts`](../../app/src/tools/load-tool.ts) how test loads are placed, and [`bh-sim`](../../crates/bh-sim/src/lib.rs) turns the design into an analysis. The vehicle is drawn by [`vehicle-view.ts`](../../app/src/render/vehicle-view.ts) and simulated as [a crossing](../tech/vehicle.md). [`design-test.ts`](../../app/src/design-test.ts) decides when to test. Playback is in [`app/src/playback/`](../../app/src/playback/index.ts) and [`test-player.ts`](../../app/src/test-player.ts).
