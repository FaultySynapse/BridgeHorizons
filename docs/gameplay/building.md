# Building

The player should feel they are shaping material, not assembling sticks.

## Stated

- Overlapping members create a joining region that the player can select and configure. What happens there is one of five things:
  - **Merged**: similar materials become one solid. This is the default for them. For wood with wood it is strictly better than bolted, so v doubts that both should be offered.
  - **Bolted**: both are kept and held together. This is the default for different materials. The player never deals with single bolts. We assume a reasonable size and spacing, so stress does not gather around them. What holds the two has properties of its own, as glue does.
  - **Glued**: one of the two is kept where they overlap, and the player picks which. The bond between them has a strength. Embedding, like steel in concrete, is a glued joint.
  - **Sliding**: the same as glued, without the bond. The two push on each other and can lift off. There is no version that holds them down.
  - **No interaction**: they pass each other as if the other were not there.
- A pin is not a joint of its own. A tool makes it easy to add a circle that slides against what is around it. Its size spreads the load, and its centre is what things turn about.
- The player should not have to draw matching edges, or waste material, to make parts slide.
- A member that crosses itself, or is too thick for its bends, becomes one solid shape. Nothing is counted twice where it meets itself. Some limits are fine.
- The player selects which members are road. Every bridge needs a road. Its surface adds weight, and is free. Small steps on the road get ramps by themselves, which are free and weigh nothing. It should be predictable where vehicles drive, though the game may pick a deck if the player marks none. Road also changes [how the bridge looks](vision.md).
- Helper tools, such as adding a joint plate or an end cap, simplify common operations.
- An arch applied to a member with two points gives it one in the middle.

Asked for on 2026-12-31, and built in a first version:

- The tool bar is hidden while a tool is selected.
- Some tools need a cancel button.
- Everything works on a phone held sideways.
- The joint to a piling, or any other anchor, has a look and properties of its own, such as its type and strength. (Later the same day v settled that the strength is not a setting. See the next point.)
- A member cannot ignore the ground, of any material. The joint there can fail, and so can the piling itself. How strong it is cannot be set: more overlap makes it stronger.
- Every joint costs by the total area it covers.

Asked for on 2026-12-30, and built in a first version:

- **Tools** fit the controls to the task: build, joint, shape, pattern, trim and [test loads](testing.md). With none active, the player can select a member and change it.
- **Drawing** is one drag from start to end. Dragging any place on the path bends it there, and the middle is marked and snaps. Curve type and material stay in view and can change at any moment. After the drag there is a button to confirm.
- **Shapes** are ovals and polygons that the player scales and moves, and that otherwise are members.
- **Trimming** removes parts of members, split where they cross. They come back into view with the trim tool, and can be restored. Drawing an arch through a beam, and then cutting off the corner that sticks out, is what it is for. When a member moves, the cut moves along for as long as the crossing it was made at is there. Cuts shape the bridge before a test starts, and its motion does not change them.
- **Cables** are cheaper than steel, and cannot be pushed.
- **Choosing**: where a press could mean several things, the player picks from a list. Hovering shows what would be selected, and the members involved.
- **Helpers** take over laborious work, such as making a truss or repeating a part along a line. ([#164](https://github.com/FaultySynapse/BridgeHorizons/issues/164))
- **Shaping** a whole member is by dragging up or down from a button: its thickness, evenly or as an arch. Its place too.
- **A small menu at a point** changes or removes only that one, and moves it with a finer touch.
- **Thickness** can lie above a member's line, below it, or half on each side, and the player can switch. (v wrote "switching the member profile between mid, bellow and above". This is our reading.)

Asked for on 2027-01-01, and built in a first version:

- The player controls how fine the grid is, and it adapts to the zoom. v found it hard to line up members when zoomed in.

Asked for on 2026-12-31:

- Joints can only be selected while the joint tool is in use.
- There is a way to select all joints in a region and change them at once. v suggested a paint select button on the joint tool.
- There is a tool for removing many members quickly. Asked whether they should go at once or be selected first, to also change their material together, v chose selecting.
- The player has a manual that describes the tools, and the properties of materials and joints. Its numbers are in SI units. Each has a descriptive name, and a question mark that gives an intuitive explanation of the value.
- The icon for selecting looks like painting, not like dragging a box. While painting, a brush shows how far it reaches.
- Tools and menus are easy to predict. There is a single toolbar with what matters now, or two stacked if there really are many buttons. A tool's own controls and a back button take the place of the toolbar.
- Finishing a pattern leaves the pattern tool, and deleting a selection leaves the select tool.
- The build tool only sets the start and end of a new member. The player is then editing that member, which is what happens without a tool.
- The menu at a point is close to it without being in the way, and does not hide the controls for the member.
- Help text is rare. It is for hidden interactions, such as dragging to build a member or painting to select, and it disappears when the player starts to do that. It does not replace the tutorial, or say what the screen already shows, such as which deck the game picked as road.

## Current direction

Drawing a member, built on what v asked for:

1. Pick a curve type and a material, or change them later.
2. Drag from start to end.
3. Drag the member where it should bend, and its ends to make it longer.
4. Pick a default height profile, then tune the height at each point if needed.
5. Say that this one is done, and pick the build tool for the next. Selecting a member later brings the same controls back.

Curve types so far, one per member:

- **Circle** has one point, its centre, and its height is its diameter.
- **Straight** runs in straight lines with a clean corner at each point.
- **Oval**, **triangle**, **hexagon** and **octagon** are preset shapes, placed with the shape tool. See below.
- **Smooth** passes through every point without corners. Three points make a circular arc, unless one stretch covers more than about half the circle.

Height profiles so far: constant, tapered, and arched, which is deep at the ends and slender in the middle. A profile sets the height at the points the player placed, so an arch is only fully slender if a point is near the middle. A member with two points gains a middle one. Height changes smoothly from point to point and never bulges beyond the heights the player set.

One limit remains: a smooth member that turns straight back along its own line can be refused. The player is told near which point.

Some materials bring their own settings, such as preload.

How we read v's five joints, to be tried out:

- Merged members have the material they share once, in weight and in price. Bolted members keep and pay for both, because both are there.
- In a glued or sliding joint the other member is cut back to the edge of the one that is kept, so nobody pays twice. It starts with the stiffer material kept.
- A sliding part follows the whole edge of the one that is kept. Where that has a corner, such as a beam that ends inside a bank, it is stopped one way. A part that slides past an end runs off and can fall. There is no friction yet. For now it falls through other members that it has no joint with, down to the ground.
- Glue and bolts are one kind of bond, with a strength and a stiffness. Glue acts along the edge between the two. Bolts act evenly over the whole overlap, so a larger one holds more. A bond can fail bit by bit and pass its load on, so that a joint peels.
- A circle is a real member with its own material and price. The members it goes through slide around it and ignore each other.

How we read shaping by dragging, to be tried out:

- Three buttons are pressed and dragged from, and the drag can go on anywhere on the screen. The member changes along with it, and one undo takes it all back. The arrow keys do the same in steps. How a player who cannot drag or use keys gets at Arch and Move, of a member or a point, is [open](https://github.com/FaultySynapse/BridgeHorizons/issues/201).
- **Height** changes every point by the same. At the thickest point the edges go in fine steps from the line, so that members line up. How fine depends on the material, as below. Whether every point should land on the grid is open there too, because then they would not all change by the same. The plus and minus beside it take half such a step where the material lies on both sides of the line.
- **Arch** makes the ends thicker or thinner, and leaves the middle. In between it follows a parabola, which is close to a catenary. A member with two points gains one in the middle. Dragged down, it turns the arch over: slender at the ends.
- **Move** shifts the member at a quarter of the speed of the drag, in steps of a quarter metre, or of the grid where that is finer.
- It stops at the least thickness, and keeps its shape there.
- How thick a member starts out, and the steps of its thickness, suit its material. v suspected that they were too thick and too coarse for a bridge to fail. The numbers are our guess ([#32](https://github.com/FaultySynapse/BridgeHorizons/issues/32)). In metres:

  | | Starts at | Steps | Least |
  | --- | --- | --- | --- |
  | Concrete | 0.8 | 0.1 | 0.2 |
  | Timber | 0.5 | 0.1 | 0.2 |
  | Steel | 0.3 | 0.05 | 0.1 |
  | Cable | 0.2 | 0.05 | 0.05 |

  So short, straight wood starts out as [planks](vision.md#joints-and-members), and becomes a glued beam when it is made thicker than 0.75 m.
- Pressing a point, or bending the member, brings up a small menu next to it. That changes the thickness only there, by dragging or with its own minus and plus, moves the point at a quarter of the speed in the same steps as Move, or removes it. v asked for the same fine touch when moving a whole member. That speed and those steps are our guess for both ([#25](https://github.com/FaultySynapse/BridgeHorizons/issues/25)). It comes close to the point, on whichever side it covers least of the member, and goes away while the point is dragged itself. The controls for the whole member stay in the bar meanwhile. On phones it waits while the goals are open.

How we read thickness above, on or below the line, to be tried out:

- A switch beside curve type and material sets it, before drawing or at any later moment. The points stay, and the material moves. New members go to the side that was last picked, whichever way they are drawn.
- On a member steeper than halfway to upright, the switch says left and right.
- The edge on the line runs exactly through the points, so a deck that lies below its line can get deeper without moving its road. One that lies above it, drawn level with the bank, starts with a step as high as it is thick, and vehicles stop at more than about a metre. An arch or a taper then shapes only the other edge.
- A member keeps its side of the line when it is turned or bent. With all of its thickness on the inside of a bend, it runs out of room there twice as soon.
- A circle and a shape have no such line, so they have no sides.

How we read v's shapes, to be tried out:

- A shape fills a box around the line between two points. Moving an end scales and turns it, in the same proportions. Its width can be changed by itself, which stretches it. It has one width, and no points in between.
- A rectangle is a straight member with two points.
- Everything else is as for other members: it can be of any material, road or trimmed, and is merged or bolted to what it overlaps until the player chooses otherwise. Only a circle starts out sliding.

How we read trimming, to be tried out:

- Members and the ground split a member where they overlap it, whatever the joint is. Each overlap is a part of its own, and so is each stretch between two, or a corner of a few centimetres that sticks out. Edges that only touch split nothing, and neither does a member that crosses itself.
- A trimmed part has no price, weight or joints. If the place that two members share is trimmed from one of them, they only touch there, so nothing holds them together.
- Trimming one member never changes how it splits others.
- While its crossing is gone, a trimmed part is back. It is trimmed again once the crossing returns. Other crossings make no difference to it. A part between two crossings needs both. A member that no longer goes all the way through has stopped crossing, and one that is turned end for end crosses anew. On a member that weaves through another, a long drag can still move the cut to the next crossing that looks the same ([#205](https://github.com/FaultySynapse/BridgeHorizons/issues/205)). If the crossing is dragged past another one, all up to it is trimmed. A new member through a trimmed part does not bring it back. Deleting what it lies between brings it back for good.

How we read v's helpers, to be tried out. They are for players who want a truss or a row of posts, while [solid shapes](vision.md) stay at the heart of the game:

- The **pattern tool** makes many members at once: a zigzag, posts, posts with slopes between them, or posts with crosses. Each is even about its middle.
- A drag from corner to corner makes a whole truss along the longer side of that box, at least 2 m deep. One that is drawn flat lies above the line.
- Pressing one member and then another fills the space between them. Any two paths will do, such as an arch and its deck. A mast and a deck are joined from where they meet outwards, on both sides if the mast stands in between. What would lie almost wholly inside either of them is left out. It does not know yet what was trimmed from them, so a post can end where nothing is left. The pointer lights up what a press would pick.
- It starts with steps about as long as the two sides are apart, and with members about half as thick as usual. Until the player is done with it, its type, material, number of steps and thickness change it as a whole. After that they are ordinary members. ([Should it stay linked?](https://github.com/FaultySynapse/BridgeHorizons/issues/168))
- Until then a truss also has a dot at each of its four corners. Dragging one moves only that corner, on the grid, so a truss can slope or taper, down to a tip. A button moves the whole truss as finely as a point. Copies have one dot, in the first copy, which sets how far they are apart, and the same button. A drag from a dot adjusts, and one from elsewhere moves the view. A press elsewhere is done with it, and selects what is there. v asked for this on 2026-12-31. A pattern between two members has a dot where it begins and ends on each of them, to fill only a part. On members that run beside each other both sides end together, and on a mast and a deck each ends on its own. Both sides of a mast in the middle of a deck change alike. It stays with its members, so it has no button to move it.
- There are at most 20 steps, shared by both sides of a mast, because more take too long to test on a phone.
- **Copies** repeat members along a line. A drag shows where the first copy of a member goes, on the grid, and more follow at the same distance. Pressing several members first copies them together. Copies keep the joints that the player chose, also with what is not copied, such as a deck under a row of posts. They come back whole where the original was trimmed. There are at most 20 of each, and 60 in all.
- The whole pattern is one step to undo, and so is each change to it.

What works now, as a placeholder:

- There is one bar of controls, at the bottom. It has all of the tools, until the player picks one or selects a member. Then what that offers takes their place, with the way back first. Undo, redo and Fit are always at its end. On an upright phone it grows by a second row, above the first, for a selected member and for a new pattern. Every control is a picture with a name or value under it. Test hides all but Fit, which goes beside the timeline. Fit shows the whole road with both banks, and everything the player has built.
- **Back**, or **Done** while a member or new pattern is in hand, is always the first button, and always does the same: it goes back to all of the tools, and keeps what was made. Only the start of a member that has no end is dropped. Escape goes one step at a time: it closes a list, stops a drag or takes back a first press or pick, and with none of these it does the same. Enter does what Done does.
- A **line of text** tells of a drag that nothing on screen suggests: a new member or shape, a pattern, copies, or painting over members or joints. It goes as soon as the drag, or another way to the same end, begins. Once the player has finished such a drag, it stays away until the game is opened again, or another scenario is. Holding a button that is dragged from works the same. Otherwise the line only says what is wrong, or what cannot be seen elsewhere, such as why a shape is not possible, that there is nothing to put a load on, or how near a joint is to giving way. What else a tool can do is for the tutorial.
- What is done ends its tool. Drawing a member, placing a shape, finishing a pattern, and deleting a pattern or what is selected with the select tool all do. The joint, trim and load tools stay, because the player often does several in a row.
- To drop what was just made, delete it or undo. Undo goes back to all of the tools when it takes back a new pattern or a member drawn with a drag. For a member drawn with two presses, it first takes back the second.
- The **manual** opens from a **?** beside Scenario, in Design and in Test, and covers the screen of a phone. On an upright phone the button is hidden while the goals or the parts of the cost are open, and on the smallest ones also during a test. One page each is about the tools, the materials and the joints. It compares materials by price, weight, strength, stiffness and stretch, and says which ones the scenario offers. For each joint it says what it does, how much it holds, what it can join and what it costs. The numbers are those that the game counts with, at the prices of the level, and it says which joints the level does without.
- With **no tool**, pressing selects a member, never a joint, and shows what can be changed about it.
- The **build tool** draws a member with one drag, on the grid. The shape, its middle, the cost and how far the drag goes across and up show along the way. The distance keeps clear of a finger. Pressing the start and then the end does the same, for a finger that would hide the place or a player who cannot drag.
- That is all it does. The new member is then selected, and changed like any other. The next one takes the build tool again.
- The **grid** has lines 1 m apart while the whole bridge is in view, except on very wide screens. They go to 0.5 m, 0.25 m and 0.05 m as the player zooms in, and what is on a coarser grid is also on the finer ones. The finest is as fine as the steps of thickness, so that edges can meet. Fine lines lie over the members too. A **Grid** button says how fine it is, and lets the player fix it at any zoom or leave it on Auto. Where there is no room to draw the lines that were picked, coarser ones show, and points still snap to the finer. The choice is kept on the device. These steps, when they change, and what the button looks like are our guess ([#25](https://github.com/FaultySynapse/BridgeHorizons/issues/25)). The button is there from the first level, and is hidden in Test. On the smallest phones held sideways, it makes way for the menu at a point and for open panels.
- Curve type, material and the side for the thickness are in the bar before a member is drawn and while one is selected. New members get what was picked last, either way.
- The **joint tool** is the only one that picks joints. It picks nothing else, so members never get in the way, and a press can be further off. Where there are several, the player picks from the list of them. Going back to the tools lets go of them.
- **Paint select**, a button of the joint tool, is for changing many joints at once. While it is on, a drag selects every joint that it passes, and more drags add to them. The brush leaves the same trail as with the select tool, and is wider. A press adds a joint or takes it out, and two fingers still move the view. A new type then goes to all that are selected, as one step to undo. A type that only some can have says how many, and the others stay as they are.
- The **shape tool** places a circle or a preset shape, of the shape and material picked. It is put down after each, and leaves the new one selected.
- The **trim tool** outlines every part that members are split into. A press cuts one away, or brings it back. What is cut away is gone everywhere else, but here it shows as a pale shape with a dashed edge. Where members overlap, the list has the part of each. It stays open, so that the player can cut away several, or bring them back.
- The **select tool** is for changing many members at once. A drag paints: it selects every member that the brush passes, and more drags add to them. They are lit, and the brush leaves a trail that shows how far it reaches. A drag through a row of posts leaves out the deck they stand on. A press adds a member or takes it out, from a list where several overlap. Then Delete removes all that are selected, or a new material goes to all of them, each as one step to undo. Escape or a second finger stops a drag, and two fingers move the view. While movement is shown enlarged, it takes members where they were built, which show pale. Going back to the tools lets go of them. What else should change for many at once is [open](https://github.com/FaultySynapse/BridgeHorizons/issues/227).
- The **pattern tool** picks only members that something can be built along, so joints, circles and preset shapes never get in the way. Where several members overlap, the player picks from the list of them. The first of the two stays lit. **Copies** can also be of circles and preset shapes. A drag that begins where several overlap asks when it ends which one to copy, unless one of them is already picked.
- The **pointer** lights up what a press would select, and outlines the members involved. Where a press could mean several things, all of them are outlined.
- Such a press opens a **list** beside the place. It names each thing there that the tool can pick, such as a circle and the member it is on, with a small picture. Pointing at one lights it up on the bridge. A finger can slide over the list, and picks where it lifts. Escape closes it, and so does a press elsewhere, which then means what is there. Things count as in the same place if they overlap, or if they are too close together to tell which was meant, which is further for a finger than for a mouse. When only one thing is meant, it is selected at once.
- The **load tool** places [test loads](testing.md).
- Pressing a member selects it, and pressing one of its points selects that point. The player can drag its points, change its curve type or material, and delete a point or the member. Done lets go of it.
- Dragging a selected path, which is any member but a shape, adds a point there. With a mouse, a dot shows where. Small dots mark the middle between each two points, and a press near one takes hold of exactly the middle. Dragging an end makes the member longer. A press that does not drag means what is next to or under it. Pressing a selected point again offers what lies under it.
- A point between two others snaps to the grid, or to a place equally far from both. So an arch is even when its middle is not on the grid.
- On a phone, the bar leaves a level bridge and its dots in view, with every control in sight. On one held sideways a line of text goes to the top. Only the smallest, 568 px wide, needs a second row there.
- A height profile fills in the heights of the selected member. It keeps the greatest height and makes the slender part half of that. It is a starting point to tune, not a setting that stays. A taper is deep where the member was started.
- The shape tool places a **circle** of the chosen material with one press, 0.5 m across, on a grid of 0.25 m, or finer where the grid is. One handle at its centre moves it, and a dot beside it changes its size, as do minus and plus, in steps of 0.1 m. It has no road, profile or curve to choose.
- A **preset shape** is drawn with one drag from end to end, with all sides equal and on the same fine grid as circles. A press without a drag places one 2 m long, level, or pointing up if it is a triangle.
- Dragging a selected preset shape anywhere, or by the dot in its middle, moves it. Dragging an end scales and turns it, down to 0.1 m wide. Where the shape is small on screen, an end is taken from just beyond it. A dot beside it changes only its width, as do minus and plus, in steps of 0.1 m. It can become another preset shape in the same place, but not a circle. It has no height profile.
- Road marks the selected member as road, or not. It gets a dark strip on top and becomes heavier, by about as much as 10 cm of asphalt.
- If no member is road, the game picks a flat way across with few members. Where two ways are almost as flat, it may take either. Its strip is paler, and it weighs as much. Marking any member ends this.
- A step of up to about a metre anywhere along the road gets a ramp, also where the road meets the ground. It rises one metre in four and bends gently at both ends. What counts as small, and how steep it is, are our guesses. The ramp lies on the lower side of the step and moves with it.
- Minus and plus below change the height of the whole member, and those in the menu at a point only there.
- Undo steps back one drag at a time, even into a member that is done.
- A shape that is not possible disappears while the player draws or drags, leaving its points and the reason. The member then goes back to how it was before the drag.
- Two fingers, the mouse wheel or the right button move the view. One finger or the left button does too, except on what is selected, and with a tool that draws or paints.

Cables, as a placeholder. They are in the material menu wherever steel is, and [how they should behave](https://github.com/FaultySynapse/BridgeHorizons/issues/166) is open:

- A cable is a member of [steel rope](../../crates/bh-model/src/material.rs), with any curve, and as thick as the player likes. It can be far thinner than other members, because it holds four times as much as steel and costs 60% as much for its volume.
- A new one is 0.2 m thick, and minus and plus change that in steps of 5 cm, down to 5 cm. A member that becomes a cable gets as much thinner, and thicker again when it becomes something else.
- One that is pushed goes slack. It does no harm, holds nothing, and pulls again when it is stretched. One that is pulled too hard snaps at once.
- What only stands on cables sinks and falls. The load tool says that it is not held. A cable that is short and thick crumples to three quarters of its length at most, and one up to a few times longer than it is thick holds. The load tool can call a thick one held that crumples in Test.
- A circle or a preset shape of cable material is solid, and takes a push like any other.
- It cannot be tightened beforehand.

Joints so far, as a placeholder:

- Every overlap is joined, between members and with the ground. It starts out **merged** if both are of the same material, and **bolted** if not. Some [levels](scenarios.md) do without a type of joint, and then it is the next one that they have. Only the same material counts as similar. Merged wood is as strong as solid wood and costs as much as any joint, [which is open](https://github.com/FaultySynapse/BridgeHorizons/issues/226).
- The player can choose **bolted** (not for wood with wood), **glued**, **sliding** or, between members, **no interaction** instead. Merged is not offered for different materials. If a material changes later so that a choice no longer fits, the joint goes back to its default, but bolts between wood become merged.
- In a **glued** or **sliding** joint a button changes which of the two keeps the space. The edge between them is marked. The ground can make room too. A member that lies inside another always keeps its space, and one that nearly fills the other cuts it in two. A member that another goes right through is cut in two, and a stub shorter than it is deep disappears.
- **Glue** is as strong on every material. It outlasts concrete, holds half of what timber takes, and is far weaker than steel. Pressing glued parts together does it no harm. Where it has let go, they are as in a sliding joint.
- **Bolts** between members hold as well as the softer of the two materials. Two beams that overlap for half a metre hold about as much as the weaker one takes when pushed. Where they have let go, the parts pass each other.
- Both give way first where they are pulled hardest. The rest takes over, or follows. The [load tool](testing.md) shows how near a joint is to that.
- What a **circle** goes through slides around it. What it holds together at one place, unless the player lets it ignore one of them, ignores each other, and that includes the ground: a beam that was bolted to a bank only hangs on the circle there, which is the one way for a member to pass the ground. These are defaults that the player can change.
- Two members that ignore each other show side by side. While stress or strain is shown, they are in the same place. A member that nothing holds is reported, as before.
- Merging with the ground does not make a member cheaper.
- At **hard ground**, such as a piling, the same types are offered, except no interaction. A **bolted** member sits in a seat in the ground, which bears any push. Anchor bolts along the seat keep it from lifting off and from sliding. They hold less than glue but give a little, so they share a pull more evenly. A larger seat holds more. When bolts or glue have failed, the member still lies in its place, and can lift off or slide out. Concrete ground cracks like a member of concrete. A joint that holds more than the concrete does, so glued or merged, tears a piece out of it, which then moves along with the member. A slim pier can snap when an arch on one side pushes harder than the one on the other. For now nothing shows before a test how near a piling is to that. The space that a member takes up in it does not make it weaker yet. (Our proposal, apart from what v asked for above: [#219](https://github.com/FaultySynapse/BridgeHorizons/issues/219).)
- Where three members meet there is a joint for each pair. All that are merged with one another there are one solid, even if two of them are bolted to each other.
- Test loads and vehicles use the top of either of two members that ignore each other, as if the other were not there.
- Joints are marked on the front of the structure while building. With the joint tool, the player selects one or many and picks their type.
- A choice stays with its two members when they move or gain and lose points. If they no longer overlap, it waits until they do. If they overlap in several places, a large move can carry it to another of them, which is still to be fixed ([#88](https://github.com/FaultySynapse/BridgeHorizons/issues/88)).

## Open

- [How fine should the grid get, and when? Should snapping ever be off?](https://github.com/FaultySynapse/BridgeHorizons/issues/25)
- [What should players be able to change about many members at once?](https://github.com/FaultySynapse/BridgeHorizons/issues/227)
- [What should the view be while building?](https://github.com/FaultySynapse/BridgeHorizons/issues/26)
- [How should drawing feel on a touch screen?](https://github.com/FaultySynapse/BridgeHorizons/issues/27)
- [Is dragging a member anywhere a good way to bend it and make it longer?](https://github.com/FaultySynapse/BridgeHorizons/issues/93)
- [How should players set a member's height?](https://github.com/FaultySynapse/BridgeHorizons/issues/32)
- [What if an arched profile on three or more points has none near the middle?](https://github.com/FaultySynapse/BridgeHorizons/issues/29)
- [How should players place and size a circle?](https://github.com/FaultySynapse/BridgeHorizons/issues/120)
- [Is it one joint or several where three or more members meet?](https://github.com/FaultySynapse/BridgeHorizons/issues/81)
- [How strong should a joint between wood and wood be?](https://github.com/FaultySynapse/BridgeHorizons/issues/226)
- [How strong should glue and bolts be, and what is left when they fail?](https://github.com/FaultySynapse/BridgeHorizons/issues/122)
- [How should a player see that a piling is about to crack?](https://github.com/FaultySynapse/BridgeHorizons/issues/241)
- [Is what the player trims free?](https://github.com/FaultySynapse/BridgeHorizons/issues/165)
- [Which preset shapes should there be, and how far can they be changed?](https://github.com/FaultySynapse/BridgeHorizons/issues/185)
- [How should cables behave?](https://github.com/FaultySynapse/BridgeHorizons/issues/166)
- [Which side is "above" on an upright post, and what stays in place when switching?](https://github.com/FaultySynapse/BridgeHorizons/issues/170)
- [Should a repeated pattern stay linked after it is made?](https://github.com/FaultySynapse/BridgeHorizons/issues/168)

Code: [`app/src/editor/`](../../app/src/editor/index.ts) for drawing, adjusting, joints and undo, [`app/src/tools/`](../../app/src/tools/toolbox.ts) for the tools and what pressing does, [`pattern.ts`](../../app/src/editor/pattern.ts) for what a pattern consists of, [`app/src/ui/controls/`](../../app/src/ui/toolbar.ts) for their controls, [`member.rs`](../../crates/bh-model/src/member.rs) for members, [`shape.rs`](../../crates/bh-model/src/shape.rs) for preset shapes, [`placement.rs`](../../crates/bh-model/src/placement.rs) for the side of the line, [`joint.rs`](../../crates/bh-model/src/joint.rs) for joints, [`trim.rs`](../../crates/bh-model/src/trim.rs) for trimming, [`bond.rs`](../../crates/bh-model/src/bond.rs) for the strength of glue and bolts, [`curve.rs`](../../crates/bh-model/src/curve.rs) for curve types and [`height.rs`](../../crates/bh-model/src/height.rs) for profiles.
