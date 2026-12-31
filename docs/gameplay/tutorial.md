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

- A lesson offers only what it is about. Most start with a bridge that is almost right, so that one thing is left to do. It has a name and a goal, and no explanation.
- There are never more than two lessons in a row. After the first few the tree branches, and the player chooses what to learn next.
- [The sketch of the whole tree](https://claude.ai/artifact/E2k8YuQqWi5yezwGxm5Whh) has 11 lessons between 10 challenges.

What works now, as a placeholder:

| Lesson | On offer | Situation |
| --- | --- | --- |
| Plank | Drawing in timber, deleting | A car and a gap of 6 m, with nothing built |
| Stiffer plank | Height | A thin plank over 16 m, already selected, breaks under a truck |
| Prop it up | Drawing in timber, bending, deleting | A thin deck over 24 m breaks, and cannot be made thicker. An arch or props below it hold |

- First crossing comes after Stiffer plank. On a first visit it has only timber, drawing, deleting and height, which is enough. Prop it up follows, and then the rest of the [tree](scenarios.md). For now it also brings everything that has no lesson yet ([#264](https://github.com/FaultySynapse/BridgeHorizons/issues/264)).
- What is not on offer does not show. The [manual](building.md) still describes everything, for those who look, and says which materials are there now. With one material there is no material to pick, and a member that cannot be bent yet can still be made longer.
- A pass leads straight to the next level, with a button beside the verdict. It does so after challenges too.
- A lesson starts afresh each time, and undo stops at what was there.
- **Skip**, on the scenario screen, passes a lesson without playing it. The player gets what it teaches.
- Lessons before a level that the player has passed or bought count as passed, and so do those right after one that was passed before there were lessons. Only someone who had built in First crossing without passing it starts at Plank. Their bridge is there when they get back.
- In [dev mode](scenarios.md), **Unlock all** also gives every tool and material in challenges. Lessons stay as they are, so that they can be tried, until **All tools here** gives everything there too. Neither is taken away again before the player leaves the level. Passing a challenge this way also counts the lessons before it, and right after it, as passed.

## Open

- [How should lessons be skipped, show hidden gestures and be rewarded?](https://github.com/FaultySynapse/BridgeHorizons/issues/265)
- [Which scenarios should there be, and how do they branch?](https://github.com/FaultySynapse/BridgeHorizons/issues/132)

Code: what can be learned is in [`skill.ts`](../../app/src/skill.ts). `lesson` in a [scenario](../../app/src/scenarios/scenario.ts) says what it offers and what is built already, and [`tree.ts`](../../app/src/scenarios/tree.ts) where it comes. [`campaign.ts`](../../app/src/campaign.ts) works out what the player can use. [`tree.test.ts`](../../app/src/scenarios/tree.test.ts) checks that each lesson fails as it starts and passes with what it teaches.
