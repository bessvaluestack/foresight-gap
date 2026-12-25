# Give it to your agent

The engine behind the [web page](https://bessvaluestack.github.io/foresight-gap/) also runs from the command line, with a recipe that an agent can follow: what to ask for, what to run, what to check, what never to claim, and when to stop and ask.

Point your agent at [`recipe/SKILL.md`](recipe/SKILL.md). It needs Node 20 or later and nothing else.

## Commands

| Command | What it does |
|---|---|
| `node foresight.mjs check` | reproduce four hand-worked answers |
| `node foresight.mjs fields` | list every input, its range and its market value |
| `node foresight.mjs run case.json` | run a case and write its record |
| `node foresight.mjs audit run.json` | repeat the run and compare the figures |

## Files

| Part | What it holds |
|---|---|
| `recipe/SKILL.md` | the instructions, including when to stop and ask |
| `recipe/example-case.json` | an example case |
| `recipe/cases/` | four cases whose answers can be worked out by hand |
| `market/demo-market.json` | the made-up market: tariffs, building types, solar and battery costs |
| `engine/` | the load and price generators, the three controllers, the checks and the run record |
| `foresight.mjs` | the command line |

## Adding a market

A new market is a new file, not new code, as long as this engine's tariff describes it: an hourly supply price, delivery prices for a peak window and for other hours, one demand charge, and summer rates. A case names the market it uses. A market marked as real is refused until every number in it has a source. It is ready when its hand-worked answers come out right and someone other than its author has checked its sources.
