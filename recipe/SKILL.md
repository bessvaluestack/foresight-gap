---
name: storage-savings-screen
description: Estimate what a battery would save a commercial or industrial building, and how much of that saving depends on knowing the future. Use when someone asks whether storage saves money at a site, what size fits, or how far to trust an optimizer's savings figure. Runs a local calculator on generated loads and prices in a made-up market, so its results are for learning, not for investment decisions.
---

# Storage savings screen

## The job

- **Question:** would a battery lower this building's electricity bill by more than it costs, and would it still do so without perfect foresight?
- **You need:** the kind of building, its peak load, and its demand charge. Anything else you know helps.
- **You deliver:** a run record (`run.json`) and a short report that gives all three savings figures.
- **The costly mistake:** reporting the perfect-foresight saving as what the site will get. It is a ceiling that no real controller reaches.

## Steps

1. Run `node foresight.mjs check`. It solves four cases with known answers. If one fails, stop and say so.
2. Run `node foresight.mjs fields` for the inputs, their ranges and their market values. Look in `market/` for the markets there are. The demo market is made up.
3. Write a case file. Set only what you know, and give each value a source. `recipe/example-case.json` shows the form.
4. Run `node foresight.mjs run case.json -o run.json`.
5. Run `node foresight.mjs audit run.json`. It must end with "The figures match".
6. Write the report. Hand over `run.json` with it, so that anyone can repeat the run on the web page or the command line.

## Rules

- Always give the three net savings together: perfect foresight as the ceiling, and the bill tracker and the simple controller as what two basic rules achieve with the same battery. The bill tracker is usually the better of the two, but not always, so do not report only the higher one.
- Never edit a run record. Change the case file and run again.
- Do not guess a missing input. Leave it out, and list it in the report as a market value (made up, in the demo market).
- Quote a source as it is ("June bill, page 2"). If the user told you a value, the source is "stated by the user".
- Do not present the made-up rates or costs as those of a real utility or supplier.

## Stop and ask the user when

- you do not know the building's peak load or its demand charge;
- the site has a supply contract with a fixed price and you do not know whether to set `supplySwing` to 0;
- the site has a second meter, an existing battery, or a demand charge that applies only in certain hours, because this calculator models none of these;
- the user wants to use the result for a purchase, a loan or a contract, because that needs metered data and the filed tariff.

This calculator cannot read meter data or bills. If the question needs them, say that it takes other tools and a specialist. Do not offer to finish the job with this one.

## The report

Use this order, in plain sentences:

1. The answer: does a battery save money with perfect foresight, and does it still save with the bill tracker and with the simple controller? If none does even with perfect foresight, say so and give the record's `nearMiss`: the battery that came closest, and what it would lose. That field is empty when a battery does save money, and it says nothing about the other two.
2. All three net savings a year, the battery's size and its installed cost.
3. The size that suits the bill tracker best, or that no size saves money. To see all three results for that size, run the case again with `"size": "best-for-tracker"` under `battery`. `"best-for-simple"` does the same for the simple controller, and `"best"`, the default, sizes for perfect foresight.
4. The inputs you set, each with its source, then the inputs left at their market values.
5. The limits listed in the run record.

## Adding a market

A market is one file in `market/`: tariffs, building types, solar and battery costs. The engine does not change.

1. Copy `demo-market.json` to `market/<name>.json`. Set `id` to that name and `fictional` to false.
2. Fill it from published documents. Give every number an entry in `sources`, such as `"tariffs.<type>.demandCharge": "<document, page, date>"`. The command line refuses a real market with a number that has no source.
3. Add cases to `recipe/cases/` that name the market (`"market": "<name>"`) and whose answers you work out by hand from its rules, not with this tool.
4. Run `node foresight.mjs check`.

A market is ready when its known answers pass and someone other than its author has checked its sources. This engine knows one hourly supply price, two delivery prices, one demand charge and one summer season (June to September). Its hourly supply prices are generated around an average, so they are never a real market's history: give `supplySwing` a source too, or set it to 0. If the market's rules need more, say so instead of forcing them in.
