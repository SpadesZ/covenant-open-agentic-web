"""Daily PM2.5 means for the seven Ministry of Environment stations in Taipei City, from the 2025 northern-region hourly file.

Source: airtw.moenv.gov.tw historical data, 全年逐時資料 · 北部空品區 · 2025 (north-2025.zip, 4,992,179 bytes).
Rules: values flagged invalid (#, *, x, A) or blank are skipped; a day needs at least 18 valid hours.
Weeks are calendar weeks from 1 January (1-53), so late-December days never fall into week 1.
Licence: the same MOENV hourly data is published on data.gov.tw (dataset 35131) under the Open Government Data License v1; attribution required.
Run with: python -I v4/scripts/prepare_air.py
"""
import csv
import datetime
import hashlib
import io
import json
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ZIP = ROOT / "data/raw/airtw-north-2025/north-2025.zip"
OUT = ROOT / "data/taipei-pm25-2025.json"
# Station -> (romanised station name, district it sits in), per MOENV station locations.
STATIONS = {"士林": ("Shilin", "Shilin"), "中山": ("Zhongshan", "Zhongshan"), "萬華": ("Wanhua", "Wanhua"), "古亭": ("Guting", "Zhongzheng"), "松山": ("Songshan", "Songshan"), "大同": ("Datong", "Datong"), "陽明": ("Yangming", "Beitou")}
MIN_VALID_HOURS = 18


def daily_rows(text, station):
    rows = []
    for record in csv.reader(io.StringIO(text)):
        if len(record) < 27 or record[2].strip() != "PM2.5":
            continue
        values = []
        for cell in record[3:27]:
            try:
                values.append(float(cell))
            except ValueError:
                pass  # flagged or missing hour
        if len(values) < MIN_VALID_HOURS:
            continue
        day = datetime.datetime.strptime(record[1].strip()[:10], "%Y/%m/%d").date()
        rows.append({"date": day.isoformat(), "week": (day.timetuple().tm_yday - 1) // 7 + 1, "station": STATIONS[station][0], "district": STATIONS[station][1], "pm25": round(sum(values) / len(values), 1), "valid_hours": len(values)})
    return rows


def main():
    digest = hashlib.sha256(ZIP.read_bytes()).hexdigest()
    archive = zipfile.ZipFile(ZIP, metadata_encoding="cp950")
    rows = []
    for name in archive.namelist():
        station = name.split("_")[0]
        if station in STATIONS:
            rows.extend(daily_rows(archive.read(name).decode("utf-8-sig"), station))
    rows.sort(key=lambda row: (row["date"], row["station"]))
    for i, row in enumerate(rows, 1):
        row["reading_id"] = i
    found = sorted({row["station"] for row in rows})
    if len(found) != len(STATIONS):
        sys.exit(f"Expected {len(STATIONS)} Taipei stations, found {found}")
    OUT.write_text(json.dumps({"source": "airtw.moenv.gov.tw 歷史資料 全年逐時資料 北部空品區 2025", "zipSha256": digest, "minValidHours": MIN_VALID_HOURS, "rows": rows}, ensure_ascii=False), encoding="utf-8")
    print(f"{len(rows)} station-days from {len(found)} stations; zip sha256 {digest[:16]}…")


if __name__ == "__main__":
    main()
