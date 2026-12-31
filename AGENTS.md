# Working on Bridge Horizons

A bridge-building game with 2D physics and 3D visuals. Players shape solid members instead of trusses, and see how stress flows through them. Start with the [docs index](docs/README.md).

## Commands

Run app commands from `app/`. Rust and Node 22.12 or later are required.

| Task | Command |
| --- | --- |
| Install | `npm ci` |
| Play locally | `npm run dev` |
| Build core and app | `npm run build` |
| App lint, unit tests | `npm run lint`, `npm test` |
| Browser tests, after a build | `npm run test:e2e -- --project '*-chromium'` |
| Find the [cheapest bridges](docs/tech/optimizer.md) for a level | `npm run optimize -- heavy-load` |
| Fix formatting | `npm run format`, `cargo fmt` |
| Core lint, tests | `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test --workspace` |

The first build compiles a WebAssembly tool and can take a few minutes. `@playwright/test` is pinned to match the browser in the cloud containers.

## Decisions

- v does not review changes. A pull request merges once CI is green and a reviewer agent that did not write it has reviewed it and its findings are fixed.
- Make implementation decisions yourself. Ask v before settling gameplay or experience that would be hard to change later.
- Do not wait on v. Build a placeholder that can grow into the full design, mark it `PLACEHOLDER` in the code, and track the question as an issue labelled `ux-question`.
- Nothing in the design is final. Expect it to change with learning and testing.

## Code

- Keep the boundaries in [architecture](docs/tech/architecture.md). Simulation, game rules, rendering and UI do not reach into each other.
- Test new behaviour. Check physics against known analytical results where they exist, and state the tolerance.
- Everything must run on phones and in WebAssembly. Avoid anything that rules either out.
- Use SI units in the core. Convert only for display.

## Pull requests

- One goal per pull request, kept small. Link the issue it resolves.
- Open pull requests as drafts, which CI skips. Run the commands above yourself, get the review, fix its findings and merge in `main`, then mark the pull request ready. CI is free while the repository is public.
- CI must have run and passed on the last commit: `Check` and all three browser test jobs. Skipped does not count, except for pull requests that only change docs, where CI does not run. If `main` is broken, fix that first.
- WebKit, which stands in for iPhones, is tested only by CI. If its install step times out, re-run the job: the package mirror is sometimes slow. On `main` that also holds back the playable build. If `main` gains overlapping code before you merge, merge it in and let CI run again.
- Update the affected docs in the same pull request.

Reviewers check:

1. Correctness, including edge cases.
2. Tests that would fail if the behaviour broke.
3. Modularity and the boundaries above.
4. That the gameplay docs still describe what the player experiences, and that anything v has not decided is marked as open.

## Docs

- Keep them short, listed in the [index](docs/README.md), and pointing to the code they describe.
- Gameplay docs state the intended experience, not the implementation. Keep what v stated separate from current direction and open questions. v shapes the experience from summaries of them.

## Goals and issues

- [Goals](docs/goals.md) hold the short-term and long-term aims. Update them when a milestone ends.
- Open an issue when you find a problem, gap or open question. Search for duplicates first, and close issues through the pull requests that resolve them.
