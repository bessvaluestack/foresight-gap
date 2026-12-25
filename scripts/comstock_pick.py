"""Choose the ComStock buildings for the demo by a fixed rule, so none are hand-picked.

Rule: Denver County models of six building types that use 150,000 kWh or more of electricity a year
(smaller sites are rarely on demand rates). Sort each type by building id and take evenly spaced ones.

Usage: python -I scripts/comstock_pick.py <index file>
Prints one line per building: type, building id, floor area (ft2), annual MWh, how many qualified.
"""
import csv
import io
import sys
import tarfile

WANT = {"MediumOffice": 7, "RetailStandalone": 7, "SecondarySchool": 7, "Warehouse": 7, "Grocery": 6, "LargeHotel": 6}
MIN_KWH = 150_000
KWH_PER_TBTU = 1e12 / 3412.142


def main():
    # The published ".csv.gz" index is a tar archive holding one CSV. It is read as a stream, never unpacked.
    with tarfile.open(sys.argv[1], "r:gz") as tar:
        member = next(m for m in tar if m.isfile())
        reader = csv.DictReader(io.TextIOWrapper(tar.extractfile(member), encoding="utf-8", newline=""))
        rows = {k: {} for k in WANT}
        for r in reader:
            kind = r["in.comstock_building_type"]
            if kind not in rows or not float(r["weight"] or 0):
                continue
            kwh = float(r["calc.weighted.electricity.total.energy_consumption..tbtu"]) * KWH_PER_TBTU / float(r["weight"])
            if kwh >= MIN_KWH:
                rows[kind][int(r["bldg_id"])] = (float(r["in.sqft..ft2"]), kwh)
    for kind, n in WANT.items():
        ids = sorted(rows[kind])
        if len(ids) < n:
            raise SystemExit(f"{kind}: only {len(ids)} buildings qualify, {n} wanted")
        for j in range(n):
            i = ids[(2 * j + 1) * len(ids) // (2 * n)]
            print(kind, i, round(rows[kind][i][0]), round(rows[kind][i][1] / 1000), len(ids))


if __name__ == "__main__":
    main()
