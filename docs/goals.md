# Goals

## Now: a game that v can play through and judge

The aim: a player starts with nothing explained, learns the tools one at a time, and gets through nine scenarios with bridges worth a screenshot. All nine can be played and passed, but they are placeholders. What is left:

- [The rest of the tutorial](gameplay/tutorial.md): tools now come a few per level, and [the levels still need situations](https://github.com/FaultySynapse/BridgeHorizons/issues/264) that call for each.
- [Tests of long bridges on soft ground](https://github.com/FaultySynapse/BridgeHorizons/issues/270) that keep up with playback. They pause to be worked out now, more so on phones.
- Measure speed and look [on real phones](https://github.com/FaultySynapse/BridgeHorizons/issues/17), and [package the app for them](https://github.com/FaultySynapse/BridgeHorizons/issues/8).
- Real scenarios in place of the placeholders, after v's answers to the [open questions](#questions-for-v). [Five of them](https://github.com/FaultySynapse/BridgeHorizons/issues/279) also need budgets from the optimizer.

## Done

- **First playable slice** ([M1](https://github.com/FaultySynapse/BridgeHorizons/milestone/1), but for the packaging): draw a member, see stress, watch a vehicle cross.
- **A test that can fail** ([M2](https://github.com/FaultySynapse/BridgeHorizons/milestone/2)): structures break and collapse, playback goes both ways, and the player is told whether it passed.
- **Tools and a smoother build flow** ([M3](https://github.com/FaultySynapse/BridgeHorizons/milestone/3)): drawing and shaping by dragging, and a list where a press could mean several things.
- **Bridges worth a screenshot** ([M4](https://github.com/FaultySynapse/BridgeHorizons/milestone/4)): members in one layer with joints that look built, nine places with moving surroundings, and menus with a look of their own.
- **More to build with** ([M5](https://github.com/FaultySynapse/BridgeHorizons/milestone/5)): cables, preset shapes, trimming, patterns and copies.
- **A tree of scenarios**, as placeholders: a [map](gameplay/scenarios.md) where they open each other, with achievements, special prices and materials, room to keep clear, and three on varied ground. Five have budgets from the cheapest bridges known, most of them from an [optimizer](tech/optimizer.md).
- A **manual** with materials, joints and controls.

## Questions for v

Everything open has the label [`ux-question`](https://github.com/FaultySynapse/BridgeHorizons/issues?q=is%3Aissue+is%3Aopen+label%3Aux-question). A placeholder is in the game for most. These shape the most:

- [Which scenarios should there be, and how do they branch?](https://github.com/FaultySynapse/BridgeHorizons/issues/132)
- [Which materials, joints and prices should each have?](https://github.com/FaultySynapse/BridgeHorizons/issues/250)
- [Do joints and members look natural?](https://github.com/FaultySynapse/BridgeHorizons/issues/159)
- [What can players do about weak soil?](https://github.com/FaultySynapse/BridgeHorizons/issues/221)

## After that

- Material-specific settings such as preload.
- Cost that players can predict.
- Loads that are not vehicles, such as an [observation deck that must stay in place](https://github.com/FaultySynapse/BridgeHorizons/issues/70).

## Long term

- A game that teaches how structures work by letting people see and feel it.
- Shapes and composites that truss-based bridge games cannot express.
- Varied scenarios, including loads that are not vehicles.
- The same game in a browser, on phones and on desktop.
