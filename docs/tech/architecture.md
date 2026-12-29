# Architecture

A Rust core holds everything that decides an outcome. A TypeScript app draws it and takes input.

```
app/src/main.ts          wires the parts together
  ui/                    panels and input
  render/                3D view (three.js)
  engine/                the only door to WebAssembly
    crates/bh-wasm       conversion only
      crates/bh-model    what the player builds, and its rules
      crates/bh-fea      meshes and mechanics
```

| Part | Owns | Must not know about |
| --- | --- | --- |
| [`bh-fea`](../../crates/bh-fea/src/lib.rs) | Elasticity now, the solver next | The game |
| [`bh-model`](../../crates/bh-model/src/lib.rs) | Members, materials, cost | Analysis, rendering, UI |
| [`bh-wasm`](../../crates/bh-wasm/src/lib.rs) | Bindings | Any logic of its own |
| [`engine/`](../../app/src/engine/index.ts) | Loading the core, its TypeScript types | Rendering, UI |
| [`render/`](../../app/src/render/viewport.ts) | Drawing | UI, WebAssembly |
| [`ui/`](../../app/src/ui/hud.ts) | Panels, input | Rendering, WebAssembly |

Cargo enforces the Rust boundaries, and lint rules in [`biome.json`](../../app/biome.json) enforce the app's.

- A `bh-sim` crate will join `bh-model` and `bh-fea`, so that neither depends on the other ([#5](https://github.com/FaultySynapse/BridgeHorizons/issues/5)).
- A member's shape is computed once, by `Member::outline`, and shared by cost, analysis and drawing.
- The types in [`engine/types.ts`](../../app/src/engine/types.ts) mirror `bh-model` by hand. Change both together.
