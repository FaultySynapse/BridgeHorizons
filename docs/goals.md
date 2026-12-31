# Goals

## Short term: first playable slice

Draw one curved member between two anchors, check it under its own weight, then watch stress change as a vehicle crosses.

Tracked in the [M1 milestone](https://github.com/FaultySynapse/BridgeHorizons/milestone/1). All of it can be played. Still to do is [packaging the app for phones](https://github.com/FaultySynapse/BridgeHorizons/issues/8).

## Done

- [A test that can fail](https://github.com/FaultySynapse/BridgeHorizons/milestone/2): overloaded structures break and collapse, the player can replay it, and is told whether it passed.
- Optional [achievements](gameplay/scenarios.md). They are kept, and are samples so far.
- A [tree of scenarios](gameplay/scenarios.md) that open each other, with placeholders to try it out.
- Members that [join where they overlap](gameplay/building.md): merged, bolted, glued, sliding or not at all.

## Next: change requests from v

v asked for these on 2026-12-30, after trying the game. v's words are in the issues, mostly as ideas to improve on.

- [Tools and a smoother build flow](https://github.com/FaultySynapse/BridgeHorizons/milestone/3): tools with their own controls, a list where a press could mean several things, and members drawn and shaped by dragging.
- [Bridges worth a screenshot](https://github.com/FaultySynapse/BridgeHorizons/milestone/4): members in one layer with joints that look built, and menus and a scenario screen with a look of their own.
- [More to build with](https://github.com/FaultySynapse/BridgeHorizons/milestone/5): cables, preset shapes, trimming, and helpers for repetitive work.

Work in one row can go side by side. Each row waits for what it needs from the rows above.

| Step | Interface | Look | Core |
| --- | --- | --- | --- |
| 1 | [Tools](https://github.com/FaultySynapse/BridgeHorizons/issues/151), done | [Try out joints and members](https://github.com/FaultySynapse/BridgeHorizons/issues/159). [Scenario screen](https://github.com/FaultySynapse/BridgeHorizons/issues/163), which also [finds the look of the menus](https://github.com/FaultySynapse/BridgeHorizons/issues/162), done | [Cables](https://github.com/FaultySynapse/BridgeHorizons/issues/157), core part, done. [Above, on or below the line](https://github.com/FaultySynapse/BridgeHorizons/issues/170), core part, done, then [trimming](https://github.com/FaultySynapse/BridgeHorizons/issues/156), core part, done |
| 2 | [Load tool](https://github.com/FaultySynapse/BridgeHorizons/issues/152), done. [Drawing by dragging](https://github.com/FaultySynapse/BridgeHorizons/issues/154), done | [Joints](https://github.com/FaultySynapse/BridgeHorizons/issues/160) and [profiles](https://github.com/FaultySynapse/BridgeHorizons/issues/161) | [Shapes](https://github.com/FaultySynapse/BridgeHorizons/issues/158), core part, after that of trimming, done |
| 3 | [Choosing between things](https://github.com/FaultySynapse/BridgeHorizons/issues/153), done. [Shaping by dragging](https://github.com/FaultySynapse/BridgeHorizons/issues/155), done. The switch for [above, on or below](https://github.com/FaultySynapse/BridgeHorizons/issues/170), done. [Trim tool](https://github.com/FaultySynapse/BridgeHorizons/issues/156), done. [Cables](https://github.com/FaultySynapse/BridgeHorizons/issues/157) in the menu, done | | |
| 4 | [Shape tool](https://github.com/FaultySynapse/BridgeHorizons/issues/158), done. [Helpers for repetitive work](https://github.com/FaultySynapse/BridgeHorizons/issues/164), done | | |
| 5 | | [Menus everywhere](https://github.com/FaultySynapse/BridgeHorizons/issues/162), done | |

## After that

- [The other lessons](gameplay/tutorial.md) of the tutorial.
- Material-specific settings such as preload.
- Cost that players can predict.
- Real scenarios in place of the placeholders, each with its own goal and achievements, and with different anchors, loads and space limits.

## Long term

- A game that teaches how structures work by letting people see and feel it.
- Shapes and composites that truss-based bridge games cannot express.
- Varied scenarios, including loads that are not vehicles.
- The same game in a browser, on phones and on desktop.
