"""Unit checks and a reproducible synthetic QA snapshot for Experiment 01."""
import argparse
import csv
from datetime import date, datetime, time, timedelta, timezone
import json
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "tools/benchmark"))
from best_fit import load_sql, summarize, timing

HEADER = ("request_id,round,start_at,end_at,attendees,representative_type,covered,eligible,"
          "first_id,first_capacity,best_id,best_capacity,filter_query_ns,first_select_ns,recommend_query_ns,best_select_ns\n")


class MetricsTest(unittest.TestCase):
    def test_formula_and_pairing(self):
        raw = HEADER + ("1,1,s,e,40,CLASS,true,2,1,100,2,50,1000,100,2000,20\n"
                        "2,1,s,e,50,OTHER,false,0,,,,,5000,200,9000,30\n"
                        "1,2,s,e,40,CLASS,true,2,1,100,2,50,2000,100,3000,20\n"
                        "2,2,s,e,50,OTHER,false,0,,,,,7000,200,8000,30\n")
        detail, (first, best) = summarize(raw, 2, 2)
        self.assertEqual(first["found"], 1)
        self.assertEqual(best["not_found"], 1)
        self.assertEqual(best["covered_requests"], 1)
        self.assertEqual(best["best_fit_better"], 1)
        self.assertEqual(best["utilization_pct"], 80)
        self.assertAlmostEqual(best["best_fit_spare_reduction_pct"], 100 * 50 / 60)
        self.assertEqual(first["total_p95_ms"], .0072)
        self.assertIsNone(detail[1]["best_spare"])
        with self.assertRaises(ValueError):
            summarize(raw.replace("1,2,s,e,40", "1,2,s,e,42"), 2, 2)

    def test_v27_projection_requires_matching_deployed_function(self):
        source = Path(__file__).resolve().parents[2] / "docs/experiments/best-fit-qa/snapshot.json"
        fixture = json.loads(source.read_text(encoding="utf-8"))
        v26 = load_sql(fixture)
        fixture["version"] = "27"
        self.assertEqual(v26,load_sql(fixture))
        fixture["availability_body"] += " /* altered availability logic */"
        with self.assertRaisesRegex(ValueError, "Deployed room availability"):
            load_sql(fixture)
        fixture["version"] = "28"
        with self.assertRaisesRegex(ValueError, "supports Flyway"):
            load_sql(fixture)

    def test_zero_denominators(self):
        raw = HEADER + "1,1,s,e,2,CLASS,true,0,,,,,100,100,100,100\n"
        _, (first, best) = summarize(raw, 1, 1)
        self.assertIsNone(first["mean_spare"])
        self.assertIsNone(best["utilization_pct"])
        self.assertIsNone(best["best_fit_spare_reduction_pct"])
        self.assertEqual(timing(list(range(1, 101)))[2], .000095)


def fixture(metadata, output):
    data = json.loads(metadata.read_text(encoding="utf-8"))
    data["source_kind"] = "QA tổng hợp — không phải Windows"
    data["captured_at"] = "QA fixture (cùng phiên bản/collation với nguồn QA)"
    specifications = [
        (1, "101-A", "A", 1, 120, True, "AVAILABLE", True),
        (2, "102-A", "A", 1, 45, True, "AVAILABLE", True),
        (3, "103-A", "A", 2, 45, True, "AVAILABLE", True),
        (4, "101-B", "B", 1, 75, True, "AVAILABLE", True),
        (5, "104-A", "A", 2, 165, False, "AVAILABLE", True),
        (6, "105-A", "A", 3, 260, True, "MAINTENANCE", True),
        (7, "106-A", "A", 3, 100, True, "AVAILABLE", True),
        (8, "107-A", "A", 3, 90, True, "AVAILABLE", False),
    ]
    data["rooms"] = [dict(id=i,name=name,building=building,floor_no=floor,capacity=capacity,category="CLASSROOM",
                          status=status,loan_authorized=loan,timetable_verified=True,catalog_source="CSV",
                          listed=listed,resource_keys=[name])
                     for i,name,building,floor,capacity,loan,status,listed in specifications]
    start = date.fromisoformat(data["first_day"])
    tz = timezone(timedelta(hours=7))
    data["coverage"] = [dict(first_day=start.isoformat(),last_day=(start+timedelta(days=data["days"]-1)).isoformat())]
    data["calendar"] = []
    for i in range(data["days"]):
        day = start + timedelta(days=i)
        if day.weekday() == 6:
            continue
        for room, hour, length, kind in ((1,12,2,"TEACHING"),(2,8,3,"TEACHING"),
                                          (3,13,3,"BOOKING"),(4,9,1,"BOOKING"),(5,14,2,"TEACHING")):
            edge = datetime.combine(day,time(hour),tz)
            data["calendar"].append(dict(room_id=room,kind=kind,active=True,start_at=edge.isoformat(),
                occupied_until=(edge+timedelta(hours=length,minutes=15)).isoformat()))
    data["holds"] = []
    data["transfers"] = []
    data["late_returns"] = []
    data["return_blocks"] = [dict(room_id=7,cleared_at=None)]
    output.write_text(json.dumps(data,ensure_ascii=False),encoding="utf-8")



def audit(snapshot, requests):
    """Independent oracle only for the intentionally simple QA fixture above."""
    data = json.loads(snapshot.read_text(encoding="utf-8"))
    assert data["source_kind"].startswith("QA tổng hợp")
    blocked = {b["room_id"] for b in data["return_blocks"]}
    with requests.open(encoding="utf-8-sig") as file:
        rows = list(csv.DictReader(file))
    for row in rows:
        start = datetime.fromisoformat(row["start_at"])
        protected_end = datetime.fromisoformat(row["end_at"]) + timedelta(minutes=15)
        attendees = int(row["attendees"])
        candidates = []
        for room in data["rooms"]:
            if (not room["listed"] or room["status"] != "AVAILABLE" or room["id"] in blocked
                    or room["capacity"] < attendees or (not room["loan_authorized"] and row["representative_type"] != "OTHER")):
                continue
            if any(slot["room_id"] == room["id"] and datetime.fromisoformat(slot["start_at"]) < protected_end
                   and datetime.fromisoformat(slot["occupied_until"]) > start for slot in data["calendar"]):
                continue
            candidates.append(room)
        assert int(row["eligible"]) == len(candidates), row["request_id"]
        def key(room):
            return room["floor_no"], room["building"], room["name"], room["id"]
        first = min(candidates, key=key, default=None)
        best = min(candidates, key=lambda room: (room["capacity"], key(room)), default=None)
        assert row["first_id"] == (str(first["id"]) if first else ""), row["request_id"]
        assert row["best_id"] == (str(best["id"]) if best else ""), row["request_id"]
    print(f"Verified both selections against the fixture oracle for {len(rows)} requests.")


if __name__ == "__main__":
    mode = sys.argv[1] if len(sys.argv)>1 else ""
    if mode in {"fixture", "audit"}:
        parser = argparse.ArgumentParser()
        parser.add_argument("first", type=Path)
        parser.add_argument("second", type=Path)
        args = parser.parse_args(sys.argv[2:])
        (fixture if mode == "fixture" else audit)(args.first, args.second)
    else:
        unittest.main()
