"""Validate the model and optionally compare all calendar checkpoints with both pinned Java sources."""
import argparse
from datetime import datetime, timedelta
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "tools/benchmark"))
from dynamic_sla import (Case, DAY, HOLIDAYS, HOUR, JAVA, MINIMUM, VERSIONS, generate,
                         outcome, review_cutoff, run, source_review, summarize, work_shift, working_seconds)


def local(value):
    return datetime.fromisoformat(value + "+07:00")


class ModelTest(unittest.TestCase):
    def test_sources_and_full_sample_reproduce(self):
        self.assertEqual(set(source_review()), set(VERSIONS))
        sample = list(generate(20261202,1000))
        self.assertEqual(sample, list(generate(20261202,1000)))
        self.assertEqual({case.registered_at.weekday() for case in sample}, set(range(7)))
        sign_days = {(case.registered_at + timedelta(seconds=case.email_delay_seconds
                     + case.response_seconds)).weekday() for case in sample}
        self.assertEqual(sign_days, set(range(7)))
        self.assertTrue(all(c.use_at - c.registered_at >= 2*DAY for c in sample))
        detail, (v26, v27) = summarize(sample)
        budgets = {r["v26_working_seconds_at_transfer"] for r in detail}
        self.assertTrue({1799, 1800, 1801}.issubset(budgets))
        self.assertEqual(v27["transferred_under_30min"], 0)
        self.assertEqual(v27["transferred_no_work_time"], 0)
        self.assertGreater(v26["transferred_under_30min"], 0)
        self.assertEqual(v26["transferred_under_30min"] / v26["transferred"] * 100,
                         v26["pct_under_30min_of_transferred"])

    def test_exclusive_confirmation_boundary_and_transfer_budget(self):
        registered, use = local("2026-12-11T17:00"), local("2026-12-14T07:15")
        safe = local("2026-12-12T16:45")
        # The response arrives one second before the cutoff. Camunda can transfer later.
        response = int((safe - registered).total_seconds()) - 1
        for offset, expected, budget in [(0,"approved",1801),(1,"approved",1800),(2,"transfer_blocked",None)]:
            case = Case(1,"edge",registered,use,0,response,offset,900)
            result = outcome(case,True)
            self.assertEqual((result.outcome,result.working_seconds_at_transfer), (expected,budget))
            self.assertEqual(result.confirmation_deadline,safe)
        exact = Case(2,"edge",registered,use,0,response+1,0,900)
        self.assertEqual(outcome(exact,True).outcome,"confirmation_expired")
        self.assertEqual(outcome(exact,False).working_seconds_at_transfer,1800)

    def test_first_mail_delay_starts_v27_clock_but_does_not_move_the_safe_limit(self):
        registered, use = local("2026-12-08T10:00"), local("2026-12-11T18:00")
        case = Case(1,"delivery",registered,use,3600,23*3600,0,1800)
        before, after = outcome(case,False), outcome(case,True)
        self.assertEqual(before.outcome,"confirmation_expired")
        self.assertEqual(after.outcome,"approved")
        self.assertEqual(after.confirmation_deadline,registered+timedelta(hours=25))

    def test_after_closing_and_consecutive_holidays(self):
        self.assertEqual(review_cutoff(local("2026-12-14T19:00")),local("2026-12-14T17:00"))
        self.assertEqual(review_cutoff(local("2027-01-04T09:00")),local("2026-12-31T17:00"))
        self.assertEqual(work_shift(local("2026-12-31T15:00"),10*HOUR),local("2027-01-05T15:00"))


def compare_java(args):
    cases = list(generate(20261202,1000))
    holidays = ",".join(map(str, sorted(HOLIDAYS)))
    inputs, expected = [], {"V26": [], "V27": []}
    for case in cases:
        transfer = case.registered_at + timedelta(seconds=case.email_delay_seconds
                    + case.response_seconds + case.transfer_delay_seconds)
        inputs.append(f"{transfer.isoformat()} {case.use_at.isoformat()}")
        checkpoints = [str(work_shift(transfer, i*HOUR).timestamp()) for i in (3,6)]
        expected["V26"].append(checkpoints)
        expected["V27"].append(checkpoints + [str(work_shift(transfer, i*HOUR).timestamp()) for i in (9,10)] +
            [str(work_shift(case.use_at,MINIMUM,backward=True).timestamp()),
             str(review_cutoff(case.use_at).timestamp()),str(working_seconds(transfer,case.use_at))])

    for version, commit in VERSIONS.items():
        with TemporaryDirectory() as directory:
            root = Path(directory)
            (root/"BusinessCalendar.java").write_bytes(run("git","show",f"{commit}:{JAVA}BusinessCalendar.java"))
            extra = """value.append(" ").append(cal.addWorkingHours(from,9).getEpochSecond())
                           .append(" ").append(cal.addWorkingHours(from,10).getEpochSecond())
                           .append(" ").append(cal.beforeWorking(use,Duration.ofMinutes(30)).getEpochSecond())
                           .append(" ").append(cal.reviewCutoff(use).getEpochSecond())
                           .append(" ").append(cal.workingTime(from,use).toSeconds());""" if version == "V27" else ""
            probe = """
package vn.edu.uet.booking;
import java.time.*;
import java.util.*;
import java.util.stream.Collectors;
public class Probe {
 public static void main(String[] args) {
  var holidays = Arrays.stream(args[0].split(",")).map(LocalDate::parse).collect(Collectors.toSet());
  var cal = new BusinessCalendar(holidays);
  var input = new Scanner(System.in);
  while (input.hasNext()) {
   var from = OffsetDateTime.parse(input.next()).toInstant();
   var use = OffsetDateTime.parse(input.next()).toInstant();
   var value = new StringBuilder().append(cal.addWorkingHours(from,3).getEpochSecond())
                 .append(" ").append(cal.addWorkingHours(from,6).getEpochSecond());
   EXTRA
   System.out.println(value);
  }
 }
}
""".replace("EXTRA", extra)
            (root/"Probe.java").write_text(probe,encoding="utf-8")
            subprocess.run([str(args.java_home/"bin"/"javac"),"-d",directory,
                            str(root/"BusinessCalendar.java"),str(root/"Probe.java")],check=True)
            results = subprocess.run([str(args.java_home/"bin"/"java"),"-cp",directory,
                "vn.edu.uet.booking.Probe",holidays],check=True,input="\n".join(inputs),text=True,
                capture_output=True).stdout.splitlines()
            assert [[int(x) for x in line.split()] for line in results] == [
                [int(float(x)) for x in line] for line in expected[version]], version
            print(f"{version}: 1,000 kịch bản khớp checkpoint của BusinessCalendar.java")


if __name__ == "__main__":
    if len(sys.argv) > 1 and sys.argv[1] == "java":
        parser = argparse.ArgumentParser()
        parser.add_argument("--java-home", type=Path, required=True)
        compare_java(parser.parse_args(sys.argv[2:]))
    else:
        unittest.main()
