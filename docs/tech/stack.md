# Tech stack

Chosen in December 2026. Revisit if a reason below stops being true.

| Need | Choice |
| --- | --- |
| Simulation and game rules | Rust, compiled to WebAssembly |
| Merging outlines | [i_overlay](https://github.com/iShape-Rust/iOverlay), pure Rust |
| 3D view | three.js on WebGL 2, with [clipper2-ts](https://www.npmjs.com/package/clipper2-ts) to cut shapes for the looks of joints |
| Interface | HTML and TypeScript, built with Vite |
| Lettering of menus | [Overpass](https://github.com/RedHatOfficial/Overpass), 40 kB, under the [Open Font License](../../app/public/overpass-font-license.txt) |
| Hosting | GitHub Pages: static files, no server. [CI](../../.github/workflows/ci.yml) publishes `main` once its checks pass |
| iOS and Android | The same web build inside Capacitor ([#8](https://github.com/FaultySynapse/BridgeHorizons/issues/8)) |
| Tests | cargo test, Vitest, Playwright |

## Why

- **The simulation is the hard part.** Rust runs it fast on every target and tests it without a browser. If the front end is ever replaced, the core stays.
- **One build reaches the web, phones and desktop.** The same app is what players get everywhere.
- **The interface has many panels and must work by touch.** HTML gives text, layout and accessibility for free, and browser tests can drive it.
- **WebGL 2 first.** WebGPU has reached the major browsers but still has gaps: [Linux, Firefox on Android, some Android GPUs and iOS before 26](https://web.dev/blog/webgpu-supported-major-browsers). three.js has a WebGPU renderer to move to if we need it, and only `app/src/render/` would change.

## Considered

- **Godot 4.7.** A strong editor and native phone exports. Its [web export](https://docs.godotengine.org/en/4.7/tutorials/export/exporting_for_web.html) is limited to its WebGL 2 renderer, and a Rust core would have to go through its extension system on every platform.
- **Bevy 0.20.** All Rust, but it calls its [WebGPU support experimental](https://github.com/bevyengine/bevy/blob/v0.20.1/examples/README.md#webgl2-and-webgpu), has no editor yet, and changes its interfaces with each release.

## Risks

- Phone performance inside a web view is not yet measured. #8 will measure it.
- The analysis has to share the phone's processor with drawing, so it runs in a [worker](../../app/src/engine/evaluation-worker.ts).
