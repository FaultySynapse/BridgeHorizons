# Testing and understanding

The player should come away knowing why a structure held or failed, not just whether it did.

## Stated

- Stresses are visualised to help the player understand the mechanics.

## Current direction

- Time control, so the player can study a moment.
- Layers that show mass and forces.

What works now, as a placeholder:

- Two layers, each switched on or off: **Stress** and **Movement**.
- Stress shows as a percentage of what the material can take, blue for compression and red for tension. Colour changes in steps, so the player can follow lines of equal stress. Stripes mark where the limit is passed.
- Movement is enlarged enough to see, and the player is told by how much. A thin outline shows where the structure was built.
- Results disappear as soon as the structure changes, because they no longer describe it.

## Open

- [What should happen when a structure is overloaded?](https://github.com/FaultySynapse/BridgeHorizons/issues/11)
- [When should players see stress?](https://github.com/FaultySynapse/BridgeHorizons/issues/12)
- [How technical should the information be?](https://github.com/FaultySynapse/BridgeHorizons/issues/18)

Code: [`app/src/render/`](../../app/src/render) for the 3D view and [`crates/bh-fea`](../../crates/bh-fea/src/lib.rs) for analysis. The layers are in [`analysis-view.ts`](../../app/src/render/analysis-view.ts), and their colours in [`stress-scale.ts`](../../app/src/render/stress-scale.ts). The analysis works on its own but is not connected to designs yet ([#5](https://github.com/FaultySynapse/BridgeHorizons/issues/5)), so the layers appear only on a sample beam with made-up results, at `?sample=stress`.
