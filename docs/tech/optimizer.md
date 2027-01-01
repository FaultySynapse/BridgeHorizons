# Finding the cheapest bridges

A development tool that looks for the cheapest designs that pass a scenario, so that budgets and cost targets can be set by what can be done. Code: [`crates/bh-optimize`](../../crates/bh-optimize/src/lib.rs). It is not part of the game.

From `app/`:

```
npm run optimize -- heavy-load              one scenario, or several, or all without a name
npm run optimize -- heavy-load --looks 800  a longer search, which finds cheaper ones
npm run optimize -- heavy-load --seed 2     other turns, to see how much is luck
```

It prints the least cost it found for just passing, for passing 10% clear of failure, and for each achievement that is not about cost, next to the budget and cost targets that the scenario has now. The designs are written to `target/optimize.jsonl`, one on each line, in the form that the game saves. To see one, put its `structure` in the browser's `localStorage` as `bridge-horizons.design.1.<scenario>` and load the game.

## How it works

1. [`optimize.mjs`](../../app/trials/optimize.mjs) reads the scenarios, the grid and the steps of thickness from the app, so the tool draws only what a player can draw.
2. [`starts.rs`](../../crates/bh-optimize/src/starts.rs) has the kinds of bridge that people build: beams, arches, props, trusses, cables and piers, in every material.
3. [`search.rs`](../../crates/bh-optimize/src/search.rs) improves up to eight of the most promising ones for each aim, side by side. Each changes a little at a time by [`moves.rs`](../../crates/bh-optimize/src/moves.rs), and goes on from what is better. At first it also accepts what is a little worse, because that can lead somewhere better (threshold accepting). Those that fall behind drop out. Four then go on from the best.
4. A [quick look](../../crates/bh-optimize/src/screen.rs) with the [stress solver](analysis.md), with the vehicle standing at places along the way, steers this. What looks as if it holds and would be the cheapest yet has to pass [the test of the game](collapse.md#from-a-drawing-to-a-recording).

The same seed gives the same finds on every computer of one kind, whatever its number of cores.

## How far to trust it

- **What it finds can be built.** Every find passed the whole test. As in the game, a bridge may crack or lose a joint on the way, and the table says so. The simulation in the browser can round differently, so check a design there before relying on one that only just holds.
- **It is not the least there is.** Something cheaper may exist, so what it finds is an upper limit. Run it with other seeds before setting a target close to a find.
- **It leaves out** the choice of which part keeps the space in a glued or sliding joint, circles, preset shapes and trimming, and bridges that fall apart behind the vehicle but still pass.
- **Run it again** when prices, strengths, vehicles or the simulation change.

## Budgets

What a search with `--looks 300` found, which the budgets and cost targets are set from. A plain beam is one from bank to bank that is thick enough to pass.

| Scenario | Plain beam | Cheapest | 10% clear | One material | Budget | Targets |
| --- | --- | --- | --- | --- | --- | --- |
| First crossing | $1,357 | $683 | $683 | $840 timber | $1,300 | $950, $800 |
| Heavy load | $7,830 | $3,619 | $3,981 | $3,619 timber, $3,713 concrete | $6,000 | $5,000, $4,200 |
| Middle pier* | over the budget | $6,967 | $9,657 | $9,824 timber, $6,967 concrete | $9,900 | $8,900, $7,800 |
| Step up* | over the budget | $2,042 | $2,589 | | $2,800 | $2,500, $2,250 |
| Soft banks | $1,810 | $947 | $947 | $947 timber | $1,750 | $1,300, $1,100 |

- **Budget:** about 1.7 times the cheapest, and more than every achievement takes. In First crossing and Soft banks it is up to 1.9 times, just below the plain beam. In Middle pier and Step up it is 1.4 times, just below one arch from bank to bank and one that is bolted.
- **First cost target:** about 1.4 times the cheapest, and less than any plain beam that holds. **Second:** 1.15 to 1.2 times, because the search may have missed something but a player does not have to find the very same bridge. In Middle pier and Step up both are lower, to fit below the budget.
- **\*** These figures are from tries by hand. For Middle pier the search stopped at $8,335, and it has not run for Step up since that lost its concrete.
- [`examples.ts`](../../app/src/scenarios/examples.ts) has a bridge for every achievement, some of them from this search.
