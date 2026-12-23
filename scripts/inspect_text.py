"""Create a local, text-free line index for UTF-8 chapter samples."""
import argparse
import hashlib
import json
import re
from pathlib import Path

HEADING = re.compile(r"^\s*(?:#{1,6}\s*)?(?:第[零〇一二两三四五六七八九十百千万0-9０-９]+[章回节]|chapter\s+\d+\b)", re.I)


def index(data):
    lines = data.decode("utf-8-sig").splitlines()
    if not any(line.strip() for line in lines):
        raise ValueError("空样本")
    starts = [n for n, line in enumerate(lines) if HEADING.match(line)]
    bounds = sorted(set([0, *starts, len(lines)]))
    spans = []
    for a, b in zip(bounds, bounds[1:]):
        body = lines[a + int(a in starts):b]
        spans.append(dict(first=a+1, last=b, heading=a in starts,
                          body_chars=sum(len("".join(s.split())) for s in body)))
    return dict(sha256=hashlib.sha256(data).hexdigest(), headings=len(starts), spans=spans)


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("sample", type=Path)
    args = p.parse_args()
    try:
        print(json.dumps(index(args.sample.read_bytes()), ensure_ascii=False, indent=2))
    except (OSError, ValueError) as exc:
        p.error(str(exc))
