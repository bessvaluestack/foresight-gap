# Simulated savings calculator for C&I Storage - a foresight gap demo

By Nick Turchak, [Valuestack](https://valuestack.info/)

**[Open the demo](https://bessvaluestack.github.io/foresight-gap/)**

[![The savings map: where a battery still saves money when a bill tracker runs it](img/preview.png)](https://bessvaluestack.github.io/foresight-gap/)

An optimizer that sees the whole year in advance finds the most a battery can save. A controller that lives through that year hour by hour saves less. The difference is the **foresight gap**, and it can decide whether a commercial or industrial (C&I) storage project saves money.

This small calculator measures the gap. The market is made up and the loads are generated, so the numbers are an illustration, not advice.

## What is on the page

- **A savings map.** Eight 200 kW buildings at nine demand charges, run with perfect foresight, by a bill tracker or by a simple controller. Choose which of the three the battery is sized for, what a kW and a kWh cost ($150 to $400 each), and how much solar the building has (none, or 20% to 80% of yearly use). All 62,208 combinations were solved in advance.
- **A Closer Look.** Change the load, the tariff or the battery, and see the day each month's peak was set.
- **How the three controllers work.** A separate page shows them on the same three sample days.
- **Forty modelled buildings.** The same test on loads from ComStock, the US national model of commercial buildings.
- **An audit.** Drop in a saved run and the page solves it again and compares the figures.

The page is static. The solver runs in your browser and nothing is uploaded.

## Run it yourself

You need Node 20 or later. There is nothing to install.

```sh
npm start                                         # the page, at http://127.0.0.1:8080/
node foresight.mjs check                          # reproduce four hand-worked answers
node foresight.mjs run recipe/example-case.json   # run a case and write run.json
node foresight.mjs audit run.json                 # repeat that run and compare
npm test
```

## Give it to your agent

An agent can run the same engine from the command line. [`AGENT-GUIDE.md`](AGENT-GUIDE.md) has the commands, the files and how to add a market.

## How it works

**Perfect foresight** is one linear program over 8,760 hours. It minimises energy cost, demand charges and the battery's yearly cost, and picks the battery's size at the same time. The battery must respect its kW, its kWh and its losses, and may not sell to the grid. It knows every hour's load and price in advance. A small wear cost settles ties between equally cheap schedules. If the best battery does not cover the fixed project cost, the answer is no battery.

**The simple controller** knows the past and today's 24 prices, which are published the day before. At the start of each month it works out the lowest peak it could have held on the hardest of the past 28 days, and defends that. It keeps back twice the energy that the hardest of those days needed and uses the rest in the day's most expensive hours. If a higher peak gets through, that becomes the new aim.

**The bill tracker** is the same rule with a different aim. It follows the month's highest hour as the utility bills it, starting again at zero with each calendar month, and never shaves below it, because that would save nothing. Each morning it also works out the lowest peak it could have held over the past week, and aims for the higher of the two. So its aim can come down during a month, while the simple controller's cannot.

Is that better? Usually. `node scripts/compare_rules.mjs` runs both on 400 random buildings that were not used to design the rule: the tracker saves 6% more in total, does better on 292 and worse on 108. Most of that comes from the shorter memory, since the simple controller already raises its aim with the bill; checking the aim every morning adds about one point. Without the look at the past week it does worse than the simple controller. Both are basic rules, not the best a commercial controller can do.

**Prices** are generated. Supply follows the outline of an hourly power market: expensive in midwinter, midsummer and the early evening, cheap at night, with days that drift up and down together and a few spikes a year. Delivery costs more in a weekday peak window, and delivery prices and the demand charge are higher from June to September. The rates in the market file are yearly averages. `supplySwing` sets how strongly supply moves, and 0 makes it a fixed price.

**The checks** run on every case: the hourly power balance, the battery's limits and losses, no battery exports, a bill worked out separately from the solver, and no controller that beats the ceiling.

**A run record** holds the inputs, their sources, the results and the checks. An audit repeats the run from the inputs alone. A match shows that the arithmetic can be repeated, not that the inputs are right. The fingerprint only shows whether a file was edited after the run; anyone can make a new one, so the audit does not rely on it.

## Limits

- No utility charges these rates and no supplier quoted these costs.
- Loads are hourly. A 15-minute meter would see higher peaks.
- Only one sample year is modeled: no battery fade, price trend, tax or incentives. Solar is taken as already built.
- The calendar is 2018's. Six US holidays count as weekend days, for the generated load and for the prices. ComStock's buildings work through them.
- Supply prices do not follow the building's own weather. Real delivery rates have more parts, and real billing periods seldom match calendar months.
- Both controllers start January by looking back into the same year's December.

## The ComStock data

`data/comstock.json` is a small derived file: average days for six building types, and this demo's results for 40 buildings in Denver County, Colorado, picked by the fixed rule in `scripts/comstock_pick.py`. The raw files (about 140 MB) are not in this repository.

To rebuild it, take these files from ComStock 2025 Release 3 (AMY 2018) on the [Open Energy Data Initiative](https://data.openei.org/s3_viewer?bucket=oedi-data-lake&prefix=nrel-pds-building-stock%2Fend-use-load-profiles-for-us-building-stock%2F2025%2Fcomstock_amy2018_release_3%2F) and put them in `data/raw/`:

| From the release folder | Into |
|---|---|
| `metadata_and_annual_results/by_state_and_county/basic/csv/state=CO/county=G0800310/CO_G0800310_upgrade0_basic.csv.gz` | `data/raw/comstock/` |
| `timeseries_aggregates/by_state/upgrade=0/state=CO/up0-co-<type>.csv` for the six types | `data/raw/comstock/` |
| `timeseries_individual_buildings/by_state/upgrade=0/state=CO/<id>-0.parquet` for the 40 picked buildings | `data/raw/comstock_buildings/` |

```sh
python -I scripts/comstock_pick.py data/raw/comstock/CO_G0800310_upgrade0_basic.csv.gz > data/raw/comstock_picked.txt
python -I scripts/comstock_hourly.py data/raw data/raw/comstock_picked.txt data/raw/comstock_hourly.json   # needs pyarrow
node scripts/build_comstock.mjs
```

## Credits and licence

- The code is under the [MIT licence](LICENSE).
- Data includes information from the ComStock™ dataset developed by the National Laboratory of the Rockies (NLR) with funding from the U.S. Department of Energy (DOE). National Laboratory of the Rockies (NLR). (2025). ComStock 2025 Release 3 (AMY 2018) [Data set]. OEDI. https://doi.org/10.25984/1876417. Licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Changes: averaged to hours in Colorado standard time, scaled to the mean load, and battery results added.
- The solver is [HiGHS](https://highs.dev), compiled to WebAssembly by [highs-js](https://github.com/lovasoa/highs-js), both under the MIT licence. See `vendor/highs/LICENSE`.

Do you have a real site, or a market you would like covered? Let's work on it together: [gridcrunch.ai](https://gridcrunch.ai/#contact).
