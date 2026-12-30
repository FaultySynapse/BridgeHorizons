# Vision

A next-generation bridge-building game where players sculpt structures and see the mechanics inside them.

## Stated

- Physics and design are 2D. Visuals are 3D.
- There are no truss-based designs. Players shape solid, composite structures.
- The look is realistic.
- How wide things are is only for looks. The game makes it up from the bridge, and the player does not control it.
- Stress is made visible, to help players understand the mechanics at play.
- Flexibility is balanced against complexity.
- Unusual shapes and ideas are welcome and are not penalised.
- It is playable across platforms, including phones and the web.
- Scenarios are worth playing again. Each has a [main goal and optional achievements](scenarios.md), and no single design meets them all.

## Current direction

The look of a bridge, from v's first ideas:

- It has two sides that mirror each other. Members that overlap lie in layers beside each other.
- The deck has depth, and lies between the sides.
- Bracing ties the sides together wherever a real bridge could have it and no vehicle would run into it.

What works now, as a placeholder:

- Slender members are in front, so that none is hidden, and road is furthest in. Merged members share a layer, and a circle goes through all that it holds.
- A concrete deck is solid. A steel or timber one is a plate on beams.
- Kerbs and railings line both sides of a road on the bridge. They have no strength and nothing hits them. Where the road breaks, so do they.
- Bolted joints between members show rows of bolts. Their number is for looks, and says nothing about strength. They are hidden while stress or strain is shown, to leave the colours free.
- Check and Test show the same shape, and bracing moves with it. A bar disappears when what it ties together breaks apart. The deck is solid there.
- While stress or strain is shown, all members come to the front, so that the one [closer to its limit](testing.md) is seen where they overlap. The far side is a little darker.
- Timber has grain that follows its bends, concrete shows the marks of its boards, and steel is painted. The sun throws shadows. The road is asphalt with a white line on both sides.
- Stress and strain are shown without light or shadow, so that colours match the legend.
- The bridge stands over a river between two grassy banks, with a road, trees and hills. It is the same for every scenario, and nothing can be built on it or run into it. What is under water still shows a little.
- While stress or strain is shown, the surroundings turn pale, so that they do not compete with it.
- The grid shows only where the player can build, so not in Test.
- The truck has a cab, a cargo box, and wheels that turn as it drives. Longer vehicles are the same truck with more axles.

Code: [`scenery.ts`](../../app/src/render/scenery.ts) for the surroundings, [`materials.ts`](../../app/src/render/materials.ts) and [`daylight.ts`](../../app/src/render/daylight.ts) for the look, [`layout.ts`](../../app/src/render/layout.ts) for the layers, [`bracing.ts`](../../app/src/render/bracing.ts), [`deck.ts`](../../app/src/render/deck.ts), [`railings.ts`](../../app/src/render/railings.ts), [`bolts.ts`](../../app/src/render/bolts.ts), [`truck.ts`](../../app/src/render/truck.ts), and [`bridge-view.ts`](../../app/src/render/bridge-view.ts), which draws them. [`analysis-view.ts`](../../app/src/render/analysis-view.ts) and [`moving-bracing.ts`](../../app/src/render/moving-bracing.ts) do so in Check and Test.
