#!/usr/bin/env python3
"""AI 비서실 웹 정적 검사.

1) HTML 주입 통로가 0건인지 확인한다.
   - innerHTML / outerHTML / insertAdjacentHTML / document.write / eval
   - 메시지는 textContent로만 화면에 넣는다.
2) 추적 대상 파일에 실제 비밀값이 섞이지 않았는지 패턴으로 확인한다.

사용: python3 check-static.py          (사람이 읽는 요약 출력, 위반 시 exit 1)
      python3 check-static.py --json   (기계가 읽는 JSON)
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
TARGETS = ("app.js", "index.html", "config.js", "style.css")

SINKS = {
    "innerHTML": re.compile(r"\.innerHTML\b"),
    "outerHTML": re.compile(r"\.outerHTML\b"),
    "insertAdjacentHTML": re.compile(r"insertAdjacentHTML"),
    "document.write": re.compile(r"document\.write\b"),
    "eval": re.compile(r"(?<![\w.])eval\s*\("),
}

SECRET_PATTERNS = {
    "github_token": re.compile(r"\bgh[pousr]_[A-Za-z0-9]{20,}"),
    "render_key": re.compile(r"\brnd_[A-Za-z0-9]{16,}"),
    "google_api_key": re.compile(r"\bAIza[0-9A-Za-z_\-]{20,}"),
    "private_key_block": re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----"),
}


def scan() -> dict:
    report: dict[str, object] = {}
    violations: list[str] = []
    total_lines = 0

    for name in TARGETS:
        path = ROOT / name
        if not path.exists():
            continue
        text = path.read_text(encoding="utf-8")
        lines = text.splitlines()
        total_lines += len(lines)
        for sink, pattern in SINKS.items():
            hits = [index + 1 for index, line in enumerate(lines) if pattern.search(line)]
            report[sink] = int(report.get(sink, 0)) + len(hits)
            for line_number in hits:
                violations.append(f"{name}:{line_number}: {sink}")
        for label, pattern in SECRET_PATTERNS.items():
            for match in pattern.finditer(text):
                line_number = text.count("\n", 0, match.start()) + 1
                violations.append(f"{name}:{line_number}: secret pattern {label}")

    report["files"] = [name for name in TARGETS if (ROOT / name).exists()]
    report["lines"] = total_lines
    report["textContent"] = sum(
        len(re.findall(r"\.textContent\s*=", (ROOT / name).read_text(encoding="utf-8")))
        for name in TARGETS
        if (ROOT / name).exists()
    )
    report["violations"] = violations
    report["ok"] = not violations
    return report


def main(argv: list[str]) -> int:
    report = scan()
    if "--json" in argv:
        print(json.dumps(report, ensure_ascii=False))
    else:
        for sink in SINKS:
            print(f"{sink}: {report.get(sink, 0)}")
        print(f"textContent 사용: {report['textContent']}")
        print(f"검사 파일: {', '.join(report['files'])} ({report['lines']}줄)")
        if report["violations"]:
            print("위반:")
            for line in report["violations"]:
                print(f"  - {line}")
    return 0 if report["ok"] else 1


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
