#!/usr/bin/env python3
"""Fail if a ZAP JSON report has a medium-or-higher alert not accepted in security/zap-accepted.tsv.

Usage: scripts/zap-check.py <zap-report.json> [accepted.tsv]
"""

import json
import re
import sys
from pathlib import Path

report = json.loads(Path(sys.argv[1]).read_text())
accepted_file = Path(sys.argv[2] if len(sys.argv) > 2 else "security/zap-accepted.tsv")
accepted = []
for line in accepted_file.read_text().splitlines():
    if line.strip() and not line.startswith("#"):
        plugin, pattern, _reason = line.split("\t", 2)
        accepted.append((plugin, re.compile(pattern)))

open_alerts = []
for site in report.get("site", []):
    for alert in site.get("alerts", []):
        if int(alert["riskcode"]) < 2:  # 0 info, 1 low, 2 medium, 3 high
            continue
        for inst in alert.get("instances", []):
            uri = inst.get("uri", "")
            if not any(p == alert["pluginid"] and rx.search(uri) for p, rx in accepted):
                open_alerts.append(
                    f"{alert['riskdesc']}: {alert['alert']} [{alert['pluginid']}] {uri}"
                )

for a in sorted(set(open_alerts)):
    print(a)
print(f"{len(set(open_alerts))} medium-or-higher alert(s) not accepted")
sys.exit(1 if open_alerts else 0)
