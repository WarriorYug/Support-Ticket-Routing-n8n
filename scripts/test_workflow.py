#!/usr/bin/env python3
"""Test runner for the n8n Intelligent Support Ticket Routing workflow.

Usage:
  python3 scripts/test_workflow.py --url http://localhost:5678/webhook/support-ticket
  python3 scripts/test_workflow.py --dry-run
"""

import argparse
import json
import sys
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TEST_DIR = ROOT / "test-data"
EXPECTED_FILE = TEST_DIR / "expected_outcomes.json"


def load_json(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))


def post_json(url: str, payload: dict, timeout: int = 45):
    data = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(
        url,
        data=data,
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            body = resp.read().decode("utf-8")
            return resp.status, json.loads(body)
    except urllib.error.HTTPError as exc:
        body = exc.read().decode("utf-8", errors="replace")
        try:
            parsed = json.loads(body)
        except json.JSONDecodeError:
            parsed = {"raw_error": body}
        return exc.code, parsed


def main():
    parser = argparse.ArgumentParser(description="Test the n8n support ticket webhook.")
    parser.add_argument(
        "--url",
        default="http://localhost:5678/webhook/support-ticket",
        help="n8n webhook URL (use /webhook-test/... when testing in editor).",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Validate test-data JSON files and expected outcomes without calling n8n.",
    )
    args = parser.parse_args()

    expected = load_json(EXPECTED_FILE)
    passed = 0
    failed = 0

    print(f"Found {len(expected)} test cases in {TEST_DIR}\n")

    for filename, meta in expected.items():
        payload_path = TEST_DIR / filename
        if not payload_path.exists():
            print(f"[FAIL] {filename}: missing file")
            failed += 1
            continue

        payload = load_json(payload_path)
        if args.dry_run:
            print(
                f"[OK]   {filename} | type={meta['case_type']} | "
                f"expected={meta['expected_decision']} ({meta['expected_http_status']})"
            )
            passed += 1
            continue

        try:
            status, response = post_json(args.url, payload)
        except Exception as exc:
            print(f"[FAIL] {filename}: request error -> {exc}")
            failed += 1
            continue

        actual_decision = response.get("decision")
        ok = actual_decision == meta["expected_decision"]
        label = "PASS" if ok else "FAIL"
        if ok:
            passed += 1
        else:
            failed += 1

        print(
            f"[{label}] {filename} | HTTP {status} | "
            f"decision={actual_decision} (expected {meta['expected_decision']}) | "
            f"category={response.get('category')} | "
            f"confidence={response.get('confidence')} | "
            f"queue={response.get('assigned_queue')} | "
            f"reasons={response.get('escalation_reasons')}"
        )

    print(f"\nSummary: {passed} passed, {failed} failed.")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
