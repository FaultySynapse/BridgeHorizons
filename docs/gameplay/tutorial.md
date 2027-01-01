# Tutorial

Ten short levels teach every tool, one at a time, in situations that call for it. They are optional.

## Stated

- The ten levels are the target for learning the full set of tools. Tools come first, so that the player has them all before techniques. Techniques are more a matter of gameplay, and can be learned in regular levels.
- The tutorial is a branch of the scenario tree, without achievements, and a button skips it.
- It has a background and a theme of its own, and so do the other branches of the tree.
- Tools that only make work easier, such as painting to select, are always there.
- The materials vary, to highlight each new tool.
- Lessons limit the tools drastically, so that the player learns slowly.
- There is not a ton of text. A lesson takes away other solutions and distractions, and presents a situation that the tool is good for. (v wrote "It should not have a tone". This is our reading.)
- It is easy to skip while testing. (v wrote "shippable". This is our reading.)
- Hints on screen do not replace it. It also covers what they leave out, such as that the player can choose another road than the game did.
- Limits in early levels keep things simple. In later ones they add challenge, and disrupt a player who is not evolving.

Earlier, v wanted tools to come between challenges, and found the first version "a bit too slow followed by everything". The notes above replace that.

## Current direction

Each level teaches one idea. It offers only the tools and the material that it is about, and most start with a bridge that is almost right, so that one thing is left to do. It has a name and a goal, and no explanation.

| Level | What it teaches | What is new | Material |
| --- | --- | --- | --- |
| Plank | Draw across a gap. A thicker plank is stronger | Drawing, height | Timber |
| Arch | Bent up, the same beam holds | Bending | Concrete |
| Weak link | Stress shows which part needs more | Layers, test loads | Timber |
| Thick and thin | Put material where it is needed, and spare it elsewhere | Uneven thickness, sides | Timber |
| Hang it | Cables hold a deck from above, and only pull | Cable | Cable |
| Which road | The player chooses the road, not the game | Choosing the road | Timber |
| Slipping | How parts are joined matters as much as the parts | Joints | Timber |
| Stepping stone | A solid block fills a space | Circles and other shapes | Concrete |
| Truss | Many thin members make a strong one | Patterns | Steel |
| Loose ends | Cut off what is in the way | Trimming | Timber |

What works now, as a placeholder:

- All ten are open from the start and can be played in any order. A pass leads to the next one that is left, and after the last to the regular levels.
- **Skip tutorial** shows in every lesson, and on the map. (On a narrow phone it makes way for an open panel in Weak link.) It leads to the first regular level that is left to pass. The lessons stay on the map.
- Regular levels offer every tool from the start, and every material that the level has. None of them waits for a lesson.
- **Select** and deleting are in every lesson. So are undo and redo.
- On the map the lessons are together on a board of their own, each smaller than a level in the tree. They still take their places from the regular levels. A place and a theme for each branch are to come.
- Each lesson fails as it starts, and passes with what it teaches:
  - In Plank a plank as thick as it comes breaks, and one step thicker holds.
  - In Arch the beam starts level, and has to rise about 2 m or more.
  - In Weak link three pieces of deck look the same, but the middle one is longer and breaks. The budget is too small to make all of them as thick as it has to be.
  - In Thick and thin the beam holds but is over the budget. Thinner it breaks. Thick at the banks and thin in the middle it holds for less.
  - In Hang it a deck breaks under an arch. One cable is not enough, and two are. From below cables do nothing.
  - In Which road the game takes a thin tie for the road, and it breaks. The arch above it holds as the road, but it rests loosely on the banks, so it needs the tie.
  - In Slipping an arch slides off both banks. Bolts or glue at both ends hold it.
  - In Stepping stone a deck breaks over a pier that it does not reach. A circle of 4 m between them holds it up, and one of 3 m is too small.
  - In Truss two thin members break, and hold once a pattern fills the space between them.
  - In Loose ends the bridge holds, but its hangers reach down to where ships pass.
- What is not on offer does not show. The [manual](building.md) still describes everything, for those who look, and says which materials are there now. With one material there is no material to pick.
- A lesson starts afresh each time, and undo stops at what was there.
- Who has played before goes on where they were, and what they passed or bought stays open. Some levels have moved in the tree. One that they had not passed can be locked again, and then they start at the first that is left to pass. Their bridge is there when they get back.
- In [dev mode](scenarios.md), **All tools here** gives everything in a lesson too, until the player leaves it.

## Open

- Should lessons be open in any order, or one after the other?
- Regular levels now offer every tool, also to those who skipped the lessons. Should some still hold tools back, as a challenge?

- [How should lessons show hidden gestures and be rewarded?](https://github.com/FaultySynapse/BridgeHorizons/issues/265)
- [Which scenarios should there be, and how do they branch?](https://github.com/FaultySynapse/BridgeHorizons/issues/132)

Code: the lessons are in [`tutorial.ts`](../../app/src/scenarios/tutorial.ts), and what can be learned in [`skill.ts`](../../app/src/skill.ts). `lesson` in a [scenario](../../app/src/scenarios/scenario.ts) says what it offers and what is built already. [`campaign.ts`](../../app/src/campaign.ts) works out what the player can use and where they go next. [`tutorial.test.ts`](../../app/src/scenarios/tutorial.test.ts) checks that each lesson fails as it starts and passes with what it teaches.
