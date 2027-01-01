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
- There are reusable backgrounds for scenarios: a forest river, a city river, a city over a road, a shipping channel, a canyon, and city buildings at an airport.
- Menus have a look of their own, not a generic one. ([#162](https://github.com/FaultySynapse/BridgeHorizons/issues/162))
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
- Joints and profiles are only for looks. The number of bolts says nothing about strength. They are hidden while stress or strain is shown, to leave the colours free.
- The view with stress and Test show the same shape, and joints and bracing move with it. Where a member breaks, its profile breaks too. A bar disappears when what it ties together breaks apart. The deck is solid while stress or strain is shown.
- While stress or strain is shown, all members come to the front, so that the one [closer to its limit](testing.md) is seen where they overlap. The far side is a little darker.
- Timber is glued from boards that follow its bends, concrete shows the marks of its boards, and steel is painted. The sun throws shadows. The road is asphalt with a white line on both sides.
- Stress and strain are shown without light or shadow, so that colours match the legend.
- The bridge stands in one of twelve [places](#places). Each scenario names one, and any of them fits around any ground, though Sound and Strait need it to be deep to look right. In the five from Valley to Strait, the land behind goes on as the ground under the bridge does. Nothing can be built on it or run into it. The player looks at a cut through the ground, which goes on down to the bottom of the view. The water, road or apron at the bottom of the gap carries on forward past the player, only as wide as the gap, so no car or boat is cut through. In those five places it is as wide as the water is at the cut, and the ground that is built on shows through it. While stress is shown that water is gone in front of the ground, so that it does not change the colours. Traffic fades before it gets so close to the player that it fills the view, and in front of the bridge while stress is shown. What is built below it shows through.
- While stress or strain is shown, the surroundings turn pale, so that they do not compete with it.
- The grid shows only where the player can build, so not in Test.
- The truck has a cab, a cargo box, and wheels that turn as it drives. Longer vehicles are the same truck with more axles. Some scenarios have a car instead.

## Places

What we made of v's list, for v to react to:

| Place | Under the bridge | Around it |
| --- | --- | --- |
| Forest river | A river that winds away | Grassy banks, bushes, a forest of firs and broad trees, hills |
| City river | A river between stone quays, with boats and an old stone bridge | Rows of trees and old houses, towers far off |
| City over a road | A main road in a cutting, with traffic | Trees, offices, towers far off |
| Shipping channel | Deep water that opens into a harbour | Container ships, cranes and stacks of containers |
| Canyon | A river 34 m below the ground that can be built on | Cliffs with ledges, desert, rocks with flat tops |
| Airport | A road to the apron | Airliners at a glass terminal, a control tower, and the city behind |
| Valley | A stream in the lowest place | Grassy slopes with firs and broad trees, rock where the ground is rock, hills |
| Estuary | Wide, shallow water over mud | Low meadows with single trees |
| Gorge | A river far below | Bare rock on both sides, firs on top, high hills |
| Sound | Deep, wide water | Low shores with trees, a city across the water |
| Strait | Deep water between headlands | High slopes with firs, hills across the water |
| Builders' yard | A pit of bare earth, with lorries passing unless a pier is in their way | Tower cranes, huts, cones, and stacks of timber, steel, pipes and blocks |

v asked for a background and a theme for the tutorial and for each branch of the tree. So each branch keeps to one kind of place, which is our choice for v to react to: the builders' yard for all lessons, the city and the airport for the town, harbours and wide water for the waterways, and the canyon, valley and gorge for the highlands. No level stands at the forest river for now.

v wants to see through water to the bed, and to build supports on it. The five from Valley to Strait do that: the ground is cut open at the front, with the water on it. Building on the bed may be ruled out in some scenarios, and other water may be very deep, like the Golden Gate, the Bay Bridge or a viaduct.

v: "ships and planes should be used to explain build limits." So a scenario can have areas that the bridge must [keep clear](scenarios.md), and the place shows why: a ship or a boat in the water, an airliner coming in to land, or the traffic on the road. How deep the gap looks has no other effect on the rules.

v asked for the backgrounds to move. Traffic drives by below, water drifts, trees sway, birds circle, cranes carry containers, boats rock and planes take off. A ship, boat or plane that explains what to keep clear only rocks where it is, because the area does not move. All of it stands still while colours show stress or strain, where the device asks for less motion, and on a device that is too slow for it. PLACEHOLDER: the player cannot switch it off in the game yet ([#17](https://github.com/FaultySynapse/BridgeHorizons/issues/17)).

v chose from pictures that only the river or road comes forward, and not the ground beside it. That keeps the layers and what is buried in sight.

The cut shows layers of soil and rock, which v asked for. Each place has its own. PLACEHOLDER: they are only for looks, and say nothing of how strong the ground is.

v: the cut "is a good opportunity for some visual gags with buried objects", which "would look better as models and not stickers", in "a mix of expected items and jokes. For example, water main spilling water out of the cross section. Electrical wires basements." So each place has some of both: a water main, cables, a basement, roots and fossils, and a dinosaur, a rabbit in bed or a mole on the metro. They are only for looks, away from the ground that is built on and beside the gap.

v prefers "a transparent surface and modeled river bend" for water, and confirmed that this means the bed. It should suit levels where one builds into the ground, "like building a support". The bed has stones, light that plays on it, and gets darker with depth. The river of the canyon is muddy, and harbour water shows less than a river. PLACEHOLDER: nothing can be built on the bed yet.

## Joints and members

What v has said of trial pictures so far:

- Members that meet in one place are aware of each other.
- Merged steel is cut and welded. Plates lie on both sides of a beam. Steel looks best with flanges.
- Bolts have heads, and are for joints with metal, not between wood alone. Modern wood has small metal fixtures.
- Steel enters wood between two halves of it, or through a section with metal plates and an opening.
- Wooden members are thick.
- A joint changes the members themselves: it is not a model put on top of them. Steel sits in a real pocket in wood. Only the wood is cut for it, not the steel plate that reinforces the joint. It has to look right from above and from an angle too.

- Large and long wood is a composite beam. Smaller wood is a pair of planks for each side of the bridge, with a gap between them as wide as a plank. Two pairs that meet are offset, to pass each other. Where that is not possible, each is notched to half its thickness. Large wood has a chunk cut out for them.
- Planks cross completely where they meet, with wooden pegs through them.

What we made of it, for v to react to:

- **Wood** is a beam of glued boards, or planks if it is straight, at most 0.75 m high and at most 8 m long. A pair goes on both sides of steel or a cable that it passes, and its ends are cut to fit steel where it ends there. **Steel** is a girder with flanges and ribs. **Concrete** is solid and the thickest, and steel is the thinnest. A **cable** is a rope of wound strands. A road on cables has wooden planks.
- The member that ends at a joint goes into the one that runs on. If neither or both end there, a member does as it does at its other joints, so that a bridge looks regular. After that, the more slender one goes in.
- Joints in wood and steel are cut into the members, as deep as they would be in a workshop, and alike on both faces, but for the notches of planks. Concrete is cast around what goes into it.
- Where several meet, each ends at the next, and joints that are close share a plate.

| | Merged | Bolted |
| --- | --- | --- |
| Planks, with any wood | A wooden peg | |
| Large wood | Fingers of one are glued into the other | |
| Steel and steel | Cut and welded, with rounded corners | A plate over both, with bolts |
| Steel in wood | | The steel goes into a pocket in the wood, with wood on both sides of it. A whole iron plate is let into each face of the wood, over the joint |
| Wood that ends at steel or a cable | | A steel plate over both, with bolts |
| Concrete | One piece | The other goes into it, with a steel plate along the face of the concrete |
| Cable, with steel or another cable | A plate over both, with bolts | The same |
| Cable in wood | | It goes into the wood |

- A glued joint shows a thin line of glue, and a sliding one a gap.
- A member that is trimmed ends where the cut is, and is joined as if it had been drawn that way.
- Members that ignore each other lie side by side, within the thickness of their material.

Where a member goes into a piling or another hard anchor, the seat is cut out of the concrete, and is open to the player's side unless the member is cast in. This is our proposal ([#219](https://github.com/FaultySynapse/BridgeHorizons/issues/219)):

| Joint | At hard ground |
| --- | --- |
| Bolted | A steel shoe lines the seat. The nuts of its anchor bolts show beside the member, if that is thinner than the ground. A cable ends in a steel sleeve |
| Glued | The member goes into a pocket that is filled with light grout |
| Sliding | Rubber bearings near both ends of the seat, and a gap around the rest |
| Merged | One piece of concrete, without a gap or an edge between them. The ground is still a little darker |
| Held by a circle | A gap all around the member, which hangs on the circle |

- Where the ground is the one that keeps the space, the member ends at its face, with a line of grout or rubber between them.
- The seat, the shoe and the bolts belong to the ground. A member that comes off leaves them behind. Where a piling cracks, they move with the piece that they are on.

## Open

- [Which odd things should be buried in the ground?](https://github.com/FaultySynapse/BridgeHorizons/issues/257)
- [Where should ships, boats, traffic and planes limit the bridge, and how strictly?](https://github.com/FaultySynapse/BridgeHorizons/issues/248)
- [Is the look right, and does it run well on real phones?](https://github.com/FaultySynapse/BridgeHorizons/issues/17)
- [Do joints and members look natural?](https://github.com/FaultySynapse/BridgeHorizons/issues/159)
- [Should the player choose the cross section of steel?](https://github.com/FaultySynapse/BridgeHorizons/issues/181)
- [How should members look that pass each other in one layer?](https://github.com/FaultySynapse/BridgeHorizons/issues/167)

Code: [`scenery/templates/`](../../app/src/render/scenery/templates/index.ts) for the places, [`materials.ts`](../../app/src/render/materials.ts) and [`daylight.ts`](../../app/src/render/daylight.ts) for the look, [`layout.ts`](../../app/src/render/layout.ts) for what lies where across the bridge, [`dress/`](../../app/src/render/dress/dress.ts) for joints and profiles, [`bracing.ts`](../../app/src/render/bracing.ts), [`deck.ts`](../../app/src/render/deck.ts), [`railings.ts`](../../app/src/render/railings.ts), [`truck.ts`](../../app/src/render/truck.ts) and [`car.ts`](../../app/src/render/car.ts), and [`bridge-view.ts`](../../app/src/render/bridge-view.ts), which draws them. [`analysis-view.ts`](../../app/src/render/analysis-view.ts) and [`moving-bracing.ts`](../../app/src/render/moving-bracing.ts) do so while stress shows and in Test.
