"""Turn the raw ComStock files into hourly average kW in Colorado standard time.

ComStock stamps each 15-minute value with the end of its period, in Eastern Standard Time.
Colorado standard time is two hours behind, so the series is rolled by eight quarter-hours.

Usage: python -I scripts/comstock_hourly.py <raw folder> <picked list> <output.json>     (needs pyarrow)
"""
import csv
import json
import sys
from pathlib import Path

import numpy as np
import pyarrow.parquet as pq

TOTALS = {"MediumOffice": "mediumoffice", "RetailStandalone": "retailstandalone", "SecondarySchool": "secondaryschool",
          "Warehouse": "warehouse", "Grocery": "grocery", "LargeHotel": "largehotel"}


def hourly(kwh_quarters):
    a = np.asarray(kwh_quarters, dtype=float)
    if a.shape != (35040,):
        raise SystemExit(f"expected 35040 quarter-hours, got {a.shape}")
    return np.roll(a, -8).reshape(8760, 4).sum(axis=1)  # kWh in the hour = average kW


def main():
    raw, picked, out = Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3])
    buildings = []
    for line in picked.read_text().splitlines():
        kind, bid, area, mwh, _ = line.split()
        t = pq.read_table(raw / "comstock_buildings" / f"{bid}-0.parquet", columns=["timestamp", "out.electricity.total.energy_consumption"])
        order = np.argsort(t.column(0).to_numpy())
        kw = hourly(t.column(1).to_numpy()[order])
        if abs(kw.sum() / 1000 - float(mwh)) > 0.02 * float(mwh) + 1:
            raise SystemExit(f"{bid}: {kw.sum() / 1000:.0f} MWh in the series, {mwh} in the index")
        buildings.append({"type": kind, "id": int(bid), "ft2": int(area), "kw": [round(float(x), 2) for x in kw]})
    totals = {}
    for kind, name in TOTALS.items():
        with open(raw / "comstock" / f"up0-co-{name}.csv", newline="") as fh:
            rows = sorted((r["timestamp"], float(r["out.electricity.total.energy_consumption.kwh"])) for r in csv.DictReader(fh))
        kw = hourly([v for _, v in rows])
        totals[kind] = [round(float(x), 5) for x in kw / kw.mean()]
    out.write_text(json.dumps({"buildings": buildings, "totals": totals}))
    print(len(buildings), "buildings,", len(totals), "type totals ->", out)


if __name__ == "__main__":
    main()
