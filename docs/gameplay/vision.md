# Vision

A next-generation bridge-building game where players sculpt structures and see the mechanics inside them.

## Stated

- Physics and design are 2D. Visuals are 3D.
- There are no truss-based designs. Players shape solid, composite structures. (v has since asked for a [helper that makes a truss](https://github.com/FaultySynapse/BridgeHorizons/issues/164). We read this as one more way to build, beside solid shapes.)
- The look is realistic.
- How wide things are is only for looks. The game makes it up from the bridge, and the player does not control it.
- Bridges are worth a screenshot. Members and joints look natural for their type, shape and material, with a preference for symmetry. This takes much trying out.
- Members lie in one layer. This reverses v's earlier idea of separate layers.
- v's ideas to try for this: Wood joins wood with cut joints and pegs. Metal has plates and bolts, and enters wood as if the wood was shaped around it. Long wooden members are joined from pieces, and long metal ones have a profile such as a box.
- Menus have a look of their own, not a generic one. ([#162](https://github.com/FaultySynapse/BridgeHorizons/issues/162), not built yet)
- Stress is made visible, to help players understand the mechanics at play.
- Flexibility is balanced against complexity.
- Unusual shapes and ideas are welcome and are not penalised.
- It is playable across platforms, including phones and the web.
- Scenarios are worth playing again. Each has a [main goal and optional achievements](scenarios.md), and no single design meets them all.

## Current direction

The look of a bridge, from v's first ideas:

- It has two sides that mirror each other.
- The deck has depth, and lies between the sides.
- Bracing ties the sides together wherever a real bridge could have it and no vehicle would run into it.

What works now, as a placeholder:

- Members lie in one layer, and joints look as [described below](#joints-and-members). A circle goes through all that it holds.
- A concrete deck is solid. A steel or timber one is a plate on beams.
- Kerbs and railings line both sides of a road on the bridge. They have no strength and nothing hits them. Where the road breaks, so do they.
- Joints and profiles are only for looks. The number of bolts or pegs says nothing about strength. They are hidden while stress or strain is shown, to leave the colours free.
- Check and Test show the same shape, and joints and bracing move with it. Where a member breaks, its profile breaks too. A bar disappears when what it ties together breaks apart.
- While stress or strain is shown, all members come to the front, so that the one [closer to its limit](testing.md) is seen where they overlap. The far side is a little darker.
- Timber is glued from boards that follow its bends, concrete shows the marks of its boards, and steel is painted. The sun throws shadows. The road is asphalt with a white line on both sides.
- Stress and strain are shown without light or shadow, so that colours match the legend.
- The bridge stands over a river between two grassy banks, with a road, trees and hills. It is the same for every scenario, and nothing can be built on it or run into it. What is under water still shows a little.
- While stress or strain is shown, the surroundings turn pale, so that they do not compete with it.
- The grid shows only where the player can build, so not in Test.
- The truck has a cab, a cargo box, and wheels that turn as it drives. Longer vehicles are the same truck with more axles.

## Joints and members

A first set of rules for v to react to. They grew out of v's ideas above.

- **Wood** is a beam of glued boards. **Steel** is a girder with flanges and ribs, or a box if it is slender. **Concrete** is solid and the thickest, and steel is the thinnest.
- The member that ends at a joint goes into the one that runs on. If neither or both end there, a member does as it does at its other joints, so that a bridge looks regular. After that, the more slender one goes in.
- Joints are symmetric about the member that goes in.

| | Merged | Bolted |
| --- | --- | --- |
| Wood and wood | A dovetail | A tab in a slot, with wooden pegs |
| Steel and steel | Welded: one flange goes around both | A plate over both, with bolts |
| Steel that ends in wood | | It goes into the wood, with bolts through |
| Wood that ends at steel | | A steel plate over both, with bolts |
| Concrete | One piece | The other goes into it, with a steel collar |

- A glued joint shows a thin line of glue, and a sliding one a gap.
- Members that ignore each other lie side by side, within the thickness of their material.

## Open

- Do these joints and members look natural? v has [pictures](https://github.com/FaultySynapse/BridgeHorizons/issues/159) to react to.

- [How should members look that pass each other in one layer?](https://github.com/FaultySynapse/BridgeHorizons/issues/167)

Code: [`scenery.ts`](../../app/src/render/scenery.ts) for the surroundings, [`materials.ts`](../../app/src/render/materials.ts) and [`daylight.ts`](../../app/src/render/daylight.ts) for the look, [`layout.ts`](../../app/src/render/layout.ts) for what lies where across the bridge, [`dress/`](../../app/src/render/dress/dress.ts) for joints and profiles, [`bracing.ts`](../../app/src/render/bracing.ts), [`deck.ts`](../../app/src/render/deck.ts), [`railings.ts`](../../app/src/render/railings.ts), [`truck.ts`](../../app/src/render/truck.ts), and [`bridge-view.ts`](../../app/src/render/bridge-view.ts), which draws them. [`analysis-view.ts`](../../app/src/render/analysis-view.ts) and [`moving-bracing.ts`](../../app/src/render/moving-bracing.ts) do so in Check and Test.
