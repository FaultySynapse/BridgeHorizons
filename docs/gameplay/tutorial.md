# Tutorial

Players learn one tool at a time, from situations that call for it, between challenges that use it.

## Stated

- A tree of lessons limits the tools drastically, so that the player learns slowly.
- There is not a ton of text. A lesson takes away other solutions and distractions, and presents a situation that the tool is good for. (v wrote "It should not have a tone". This is our reading.)
- It need not all come first. Players complete some early challenges before they have all tools and materials.
- It is easy to skip while testing. (v wrote "shippable". This is our reading.)
- Hints on screen do not replace it. It also covers what they leave out, such as that the player can choose another road than the game did.
- Limits in early levels keep things simple. In later ones they add challenge, and disrupt a player who is not evolving.
- What the player has learned can be used in every challenge, also earlier ones, unless a level's own rules take it away.

## Current direction

- Every level teaches one idea. Most bring one to three new things, and none more except Plank, where there is nothing else. Each is on offer in its level, and everywhere once that is passed. v found the first version "a bit too slow followed by everything", and chose this pace.
- A lesson offers only what it is about. It can start with a bridge that is almost right, so that one thing is left to do. It has a name and a goal, and no explanation.

| Level | What it teaches | What it brings |
| --- | --- | --- |
| Plank, a lesson | Draw across a gap. A thicker plank is stronger | Drawing in timber, height, deleting |
| First crossing | Stress shows where material is needed, and where to spare it | Layers, test loads, uneven thickness |
| Prop it up, a lesson | Support from below beats a thicker deck | Bending, and picking how fine the grid is |
| Heavy load | An arch carries what a beam cannot | Concrete |
| Which road, a lesson | The player chooses the road, not the game | Choosing the road |
| Middle pier | Two short spans beat one long one | Steel, sides |
| Hang it, a lesson | Cables hold a deck from above | Cable |
| Deep strait | Where nothing can stand below, hold the deck from above | Trimming |
| Step up | How parts are joined matters as much as the parts | Joints, circles and other shapes |
| Soft banks | Do not lie on weak ground, but reach into it | |
| Rolling valley | Choose where to stand | Selecting many |
| Mud flats | Go down to firm ground, or spread out on the mud | Patterns |
| Shipping lanes | Tall supports buckle, so make them stiff or brace them | |
| Rocky gorge | Tall supports or one huge span | |

What works now, as a placeholder:

- Plank is over 22 m. As thick as it comes, it breaks under the truck, and one step thicker holds. In Prop it up a thin deck over 24 m breaks and cannot be made thicker. An arch or props below it hold.
- In Which road the game takes a thin tie for the road, and it breaks. Nothing can be built or deleted. The arch above it holds once the player makes it the road. In Hang it an arch stands over a deck that breaks, and there is only cable. One is not enough, two hold.
- In First crossing a straight beam of one thickness breaks or is over the budget. Thick at the banks and thin in the middle it holds, and the other way around it breaks. A thin beam that rises in the middle holds too, so bending comes after it. A thin beam with a short prop at each bank just holds as well. Coming back with it earns more medals. On Soft banks a beam that lies on the clay slides off or costs too much, and one that bends down into it holds.
- In Step up an arch of timber is over the budget, because it starts out bolted to the banks. Glued it fits.
- In Middle pier one arch from bank to bank breaks or is over the budget, and two that meet on the pier are not. Deep strait has nothing to stand on in the middle, and banks that an arch pushes aside.
- Circles and other shapes, trimming, selecting and patterns still need [situations](https://github.com/FaultySynapse/BridgeHorizons/issues/264) that call for them.
- Each challenge can be passed with what the way to it brings. Some of its achievements take a tool or material from another branch, so they are for coming back.
- What is not on offer does not show. The [manual](building.md) still describes everything, for those who look, and says which materials are there now. With one material there is no material to pick, and a member that cannot be bent yet can still be made longer.
- A pass leads straight to the next level, with a button beside the verdict. It does so after challenges too.
- A lesson starts afresh each time, and undo stops at what was there.
- **Skip**, on the scenario screen, passes a lesson without playing it. The player gets what it teaches.
- Lessons before a level that the player has passed or bought count as passed. Who goes back to a level that is locked now starts at the first that is left to pass. Their bridge is there when they get back. Who had a tool from an earlier version of the tree gets it again at the level that brings it now.
- In [dev mode](scenarios.md), **Unlock all** also gives every tool and material in challenges. Lessons stay as they are, so that they can be tried, until **All tools here** gives everything there too. Neither is taken away again before the player leaves the level. Passing a challenge this way also counts the lessons before it as passed.

## Open

- [How should lessons be skipped, show hidden gestures and be rewarded?](https://github.com/FaultySynapse/BridgeHorizons/issues/265)
- [Which scenarios should there be, and how do they branch?](https://github.com/FaultySynapse/BridgeHorizons/issues/132)

Code: what can be learned is in [`skill.ts`](../../app/src/skill.ts). `lesson` in a [scenario](../../app/src/scenarios/scenario.ts) says what it offers and what is built already, and [`tree.ts`](../../app/src/scenarios/tree.ts) where it comes. [`campaign.ts`](../../app/src/campaign.ts) works out what the player can use. [`tree.test.ts`](../../app/src/scenarios/tree.test.ts) checks that each lesson fails as it starts and passes with what it teaches.
