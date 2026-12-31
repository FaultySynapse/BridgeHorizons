<!-- Made by `npm run textures` from the folders here. Do not edit. -->

# Textures

Textures that pictures can replace, the most valuable first. The game makes up the others in code, and these too until they have a picture. Each folder has `about.json` with its use and status, its current pictures, the prompt that is pending, and the prompts of each earlier round in `rounds/`.

| Texture | Now | Status | Rounds | Use | Covers | Pictures |
| --- | --- | --- | --- | --- | --- | --- |
| [grass](grass) | none yet | needs generation run | 0 | Banks and land in the forest and at the airport | 5 m | colour, height |
| [plank](plank) | none yet | needs generation run | 0 | Wooden members | 1.2 m | colour, height, roughness |
| [water](water) | none yet | needs generation run | 0 | Rivers and the sea | 8 m | colour, height |
| [clay](clay) | none yet | needs generation run | 0 | Clay banks to build on, and later the cut face of the ground | 4 m | colour, height |
| [rock](rock) | none yet | needs generation run | 0 | Rock to build on, and later deep layers of the cut face | 6 m | colour, height |
| [concrete](concrete) | none yet | needs generation run | 0 | Concrete members and the blocks a bridge stands on | 3 m | colour, height |
| [steel](steel) | none yet | needs generation run | 0 | Steel members and plates | 3 m | colour, roughness |
| [timber](timber) | none yet | needs generation run | 0 | Large wooden beams glued from boards | 1.2 m | colour, height |
| [topsoil](topsoil) | none yet | needs generation run | 0 | Top layer of the cut face. Not in the game before the layers of the cut face | 3 m | colour, height |
| [gravel](gravel) | none yet | needs generation run | 0 | A layer of the cut face. Not in the game before the layers of the cut face | 3 m | colour, height |
| [silt](silt) | none yet | needs generation run | 0 | Soft wet ground to build on | 4 m | colour, height, roughness |
| [sandstone](sandstone) | none yet | needs generation run | 0 | Canyon walls and cut face. Not in the game before layers in the canyon walls and cut face | 8 m | colour, height |
| [sand](sand) | none yet | needs generation run | 0 | Desert ground in the canyon | 5 m | colour, height |
| [asphalt](asphalt) | none yet | needs generation run | 0 | Highway in the city | 3 m | colour |
| [masonry](masonry) | none yet | needs generation run | 0 | River walls in the city | 4 m | colour, height |
| [paving](paving) | none yet | needs generation run | 0 | City ground | 4 m | colour |
| [foliage](foliage) | none yet | needs generation run | 0 | Leaves of trees and bushes. Light grey only, because the game adds the colour | 2 m | colour |

## Running a round

1. Paste a prompt from below into an image generator. Ask for a square picture of 2048 × 2048, or at least 1024 × 1024.
2. In the same chat, paste the height prompt, and the roughness prompt where the texture asks for it.
3. Name the files as listed. PNG is best, and JPEG works.
4. Attach them in the project thread about textures, with anything you noticed. A few at a time is fine.

Pass over a picture with one thing you notice at once, such as a big stone. It would stand out every time the picture repeats. Edges that do not quite match are fine.

### Height prompt

```text
Turn the picture you just made into a height map with exactly the same layout, framing and size. Pure greyscale: white is the highest point, black is the lowest, mid grey is the average surface. Show only real relief, such as grains, cracks and gaps. Ignore colour, stains and shadows. No lighting, no text, no border.
```

### Roughness prompt

```text
Turn the picture you just made into a roughness map with exactly the same layout, framing and size. Pure greyscale: black is mirror-smooth and shiny, white is completely dull. Show only where the surface is smoother or rougher, such as worn, wet or dirty areas. No lighting, no text, no border.
```

## Prompts to run

### grass

Round 1. Hand back `grass.png`, `grass-height.png`.

```text
Seamless tileable texture, square, 2048 x 2048. Photorealistic natural meadow grass seen from directly above, covering 5 metres across. Short, dense, slightly dry grass in muted olive green with small patches of lighter and darker blades and a little clover. Even density everywhere, no flowers, no bare soil, no paths, no feature that stands out. Flat, even, overcast light with no shadows. No perspective, no horizon, no objects, no text, no border. The left edge continues into the right edge and the top edge into the bottom edge.
```

### plank

Round 1. Hand back `plank.png`, `plank-height.png`, `plank-roughness.png`.

```text
Seamless tileable texture, square, 2048 x 2048. Photorealistic surface of planed structural spruce wood, seen straight on, covering 1.2 metres across. One continuous wood surface with the grain running exactly horizontally from left to right, fine fibres, soft growth rings and a few very small pale knots. Light honey brown, slightly weathered. No gaps between boards, no nails, no large knots, no feature that stands out. Flat, even light with no shadows or glare. No perspective, no text, no border. The left edge continues into the right edge and the top edge into the bottom edge.
```

### water

Round 1. Hand back `water.png`, `water-height.png`.

```text
Seamless tileable texture, square, 2048 x 2048. Photorealistic surface of a calm river seen from directly above, covering 8 metres across. Small irregular wind ripples of many sizes in muted slate blue-green, opaque, low contrast. No foam, no sun glints, no reflections of the sky or of trees, no visible riverbed, no feature that stands out. Flat, even, overcast light. No perspective, no horizon, no objects, no text, no border. The left edge continues into the right edge and the top edge into the bottom edge.
```

### clay

Round 1. Hand back `clay.png`, `clay-height.png`.

```text
Seamless tileable texture, square, 2048 x 2048. Photorealistic vertical cut through clay subsoil, as in the wall of a freshly dug trench, seen straight on, covering 4 metres across. Warm mid-brown compacted earth with fine crumbs, small scattered pebbles, thin root traces and faint digging marks. Even density everywhere, no horizontal layers and no single feature that stands out. Flat, even, overcast light with no shadows or highlights. No perspective, no sky, no grass, no objects, no text, no border. The left edge continues into the right edge and the top edge into the bottom edge.
```

### rock

Round 1. Hand back `rock.png`, `rock-height.png`.

```text
Seamless tileable texture, square, 2048 x 2048. Photorealistic natural rock face of grey limestone bedrock, seen straight on, covering 6 metres across. Broken surface with fine cracks, small ledges and rough fracture planes at many sizes, in neutral mid grey with slight warm and cool variation. Even density everywhere, no plants, no large single crack and no feature that stands out. Flat, even, overcast light with no deep shadows. No perspective, no sky, no objects, no text, no border. The left edge continues into the right edge and the top edge into the bottom edge.
```

### concrete

Round 1. Hand back `concrete.png`, `concrete-height.png`.

```text
Seamless tileable texture, square, 2048 x 2048. Photorealistic cast concrete surface of a bridge pier, seen straight on, covering 3 metres across. Light neutral grey, smooth, with tiny air holes, faint cloudy stains and very subtle marks of the formwork. No panel joints, no cracks, no rust, no feature that stands out. Flat, even, overcast light with no shadows. No perspective, no objects, no text, no border. The left edge continues into the right edge and the top edge into the bottom edge.
```

### steel

Round 1. Hand back `steel.png`, `steel-roughness.png`.

```text
Seamless tileable texture, square, 2048 x 2048. Photorealistic painted structural steel plate of a road bridge, seen straight on, covering 3 metres across. Muted blue-green matt paint with slight fading, fine dust, a few tiny scratches and very light weathering. No bolts, no rivets, no seams, no large rust spots, no feature that stands out. Flat, even light with no reflections or shadows. No perspective, no text, no border. The left edge continues into the right edge and the top edge into the bottom edge.
```

### timber

Round 1. Hand back `timber.png`, `timber-height.png`. Its rows have to meet at the top and bottom edge, because the import only hides seams at the sides.

```text
Seamless tileable texture, square, 2048 x 2048. Photorealistic side of a glued laminated timber beam, seen straight on, covering 1.2 metres across. Exactly eight horizontal boards of equal height stacked from top to bottom with thin, tight glue lines between them, each board with its own slightly different honey-brown tone and horizontal grain. The first glue line lies exactly on the top edge. Very small knots only, no nails, no feature that stands out. Flat, even light with no shadows or glare. No perspective, no text, no border. The left edge continues into the right edge and the top edge into the bottom edge.
```

### topsoil

Round 1. Hand back `topsoil.png`, `topsoil-height.png`.

```text
Seamless tileable texture, square, 2048 x 2048. Photorealistic vertical cut through dark topsoil, seen straight on, covering 3 metres across. Very dark brown, crumbly, humus-rich soil with many fine pale roots and tiny stones. Even density everywhere, no grass, no layers, no feature that stands out. Flat, even, overcast light with no shadows. No perspective, no sky, no objects, no text, no border. The left edge continues into the right edge and the top edge into the bottom edge.
```

### gravel

Round 1. Hand back `gravel.png`, `gravel-height.png`.

```text
Seamless tileable texture, square, 2048 x 2048. Photorealistic vertical cut through a natural river gravel deposit, seen straight on, covering 3 metres across. Tightly packed rounded pebbles from 1 to 12 centimetres in a sandy matrix, in mixed muted greys, beiges and browns. Even density everywhere, no large boulders, no layers, no feature that stands out. Flat, even, overcast light with only soft contact shading. No perspective, no objects, no text, no border. The left edge continues into the right edge and the top edge into the bottom edge.
```

### silt

Round 1. Hand back `silt.png`, `silt-height.png`, `silt-roughness.png`.

```text
Seamless tileable texture, square, 2048 x 2048. Photorealistic vertical cut through wet estuary silt, seen straight on, covering 4 metres across. Smooth, dense grey-brown mud with very fine sand grains, small shell fragments and soft smears. Even density everywhere, no puddles, no layers, no feature that stands out. Flat, even, overcast light with no glare or shadows. No perspective, no objects, no text, no border. The left edge continues into the right edge and the top edge into the bottom edge.
```

### sandstone

Round 1. Hand back `sandstone.png`, `sandstone-height.png`.

```text
Seamless tileable texture, square, 2048 x 2048. Photorealistic red desert sandstone cliff, seen straight on, covering 8 metres across. Pale, even orange-red rock with fine horizontal bedding lines, small pits and rough weathered grain. Similar tone everywhere, no wide colour bands, no large cracks, no plants, no feature that stands out. Flat, even, overcast light with no deep shadows. No perspective, no sky, no objects, no text, no border. The left edge continues into the right edge and the top edge into the bottom edge.
```

### sand

Round 1. Hand back `sand.png`, `sand-height.png`.

```text
Seamless tileable texture, square, 2048 x 2048. Photorealistic dry desert ground seen from directly above, covering 5 metres across. Pale orange-beige sand with fine gravel, tiny pebbles and faint wind marks. Even density everywhere, no dunes, no plants, no footprints, no feature that stands out. Flat, even light with no shadows. No perspective, no horizon, no objects, no text, no border. The left edge continues into the right edge and the top edge into the bottom edge.
```

### asphalt

Round 1. Hand back `asphalt.png`.

```text
Seamless tileable texture, square, 2048 x 2048. Photorealistic worn road asphalt seen from directly above, covering 3 metres across. Dark neutral grey with fine visible aggregate and very light wear. No painted lines, no cracks, no patches, no tyre marks, no feature that stands out. Flat, even, overcast light with no shadows. No perspective, no objects, no text, no border. The left edge continues into the right edge and the top edge into the bottom edge.
```

### masonry

Round 1. Hand back `masonry.png`, `masonry-height.png`. Its rows have to meet at the top and bottom edge, because the import only hides seams at the sides.

```text
Seamless tileable texture, square, 2048 x 2048. Photorealistic old river quay wall of cut stone blocks, seen straight on, covering 4 metres across. Exactly ten horizontal rows of equal height with blocks of varied length, staggered joints and thin mortar lines, in warm grey-beige stone. The first mortar line lies exactly on the top edge. Light weathering, no moss, no iron rings, no feature that stands out. Flat, even, overcast light with no shadows. No perspective, no water, no text, no border. The left edge continues into the right edge and the top edge into the bottom edge.
```

### paving

Round 1. Hand back `paving.png`.

```text
Seamless tileable texture, square, 2048 x 2048. Photorealistic city pavement of small grey granite setts seen from directly above, covering 4 metres across. Tight regular rows, light neutral grey with slight variation from stone to stone. No drains, no litter, no leaves, no pattern, no feature that stands out. Flat, even, overcast light with no shadows. No perspective, no objects, no text, no border. The left edge continues into the right edge and the top edge into the bottom edge.
```

### foliage

Round 1. Hand back `foliage.png`.

```text
Seamless tileable texture, square, 2048 x 2048. Dense cover of small tree leaves filling the whole picture, seen straight on, covering 2 metres across. Black and white photograph in light greys only, bright leaves with darker gaps between them, leaves pointing in all directions. Even density everywhere, no branches, no flowers, no sky, no feature that stands out. Flat, even, overcast light. No perspective, no text, no border. The left edge continues into the right edge and the top edge into the bottom edge.
```

## Adding a round

Put the files in a folder, and run `npm run textures -- add <folder>` in `app/`. It evens out the light, hides the seams, shrinks the pictures, calculates normal maps from heights, files the prompts in `rounds/`, and updates this list. It refuses a round without all pictures the list asks for, unless you add `--partial`. Originals stay out of the repository. They go to `textures/<name>/round-<n>/` in the project files.

To ask for another round, write `pending-prompt.txt`, set the status to `needs generation run`, say in `verdict` of the last round what was wrong with it, and run `npm run textures`.
