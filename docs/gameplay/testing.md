# Testing and understanding

The player should come away knowing why a structure held or failed, not just whether it did.

## Stated

- Stresses are visualised to help the player understand the mechanics.

## Current direction

- Time control, so the player can study a moment.
- Layers that show mass and forces.

## Open

- [What should happen when a structure is overloaded?](https://github.com/FaultySynapse/BridgeHorizons/issues/11)
- [When should players see stress?](https://github.com/FaultySynapse/BridgeHorizons/issues/12)
- [How technical should the information be?](https://github.com/FaultySynapse/BridgeHorizons/issues/18)

Code: [`app/src/render/`](../../app/src/render) for the 3D view and [`crates/bh-fea`](../../crates/bh-fea/src/lib.rs) for analysis. The analysis works on its own but is not connected to the game yet.
