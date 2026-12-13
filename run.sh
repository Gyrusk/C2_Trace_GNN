#!/usr/bin/env bash
# C2-TRACE offline launcher (Linux/macOS). Never downloads data or trains models.
set -euo pipefail
cd "$(dirname "$0")"
PORT="${PORT:-8765}"
PY=.venv/bin/python
[ -x "$PY" ] || { echo "Python environment missing. Run ./setup.sh first."; exit 1; }
for f in data/processed/events data/processed/checkpoints artifacts/metrics/results.json artifacts/demo_cache/case_index.json frontend/dist/index.html; do
  [ -e "$f" ] || { echo "Missing prepared file: $f  (run ./setup.sh --data --train)"; exit 1; }
done
echo "Starting on http://127.0.0.1:$PORT  (Ctrl+C to stop)"
exec "$PY" -X utf8 -W ignore -m uvicorn backend.main:app --host 127.0.0.1 --port "$PORT"
