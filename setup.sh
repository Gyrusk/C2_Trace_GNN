#!/usr/bin/env bash
# C2-TRACE one-time setup (Linux/macOS). Needs python3.12 and Node 20+.
#   ./setup.sh [--data] [--train] [--cpu]
set -euo pipefail
cd "$(dirname "$0")"
DATA=0; TRAIN=0; IDX=https://download.pytorch.org/whl/cu128
for a in "$@"; do case "$a" in --data) DATA=1;; --train) TRAIN=1;; --cpu) IDX=https://download.pytorch.org/whl/cpu;; esac; done
[ -x .venv/bin/python ] || python3.12 -m venv .venv
PY=.venv/bin/python
$PY -m pip install --upgrade pip
# requirements.lock.txt was frozen on Windows; pywin32-style packages are skipped if present
grep -viE '^(pywin32|pywinpty)' requirements.lock.txt > /tmp/c2trace-req.txt
$PY -m pip install -r /tmp/c2trace-req.txt --extra-index-url "$IDX"
(cd frontend && npm ci && npm run build)
if [ "$DATA" = 1 ]; then
  for s in download_dataset extract_dataset inspect_dataset preprocess_dataset build_checkpoints; do $PY -X utf8 scripts/$s.py; done
fi
if [ "$TRAIN" = 1 ]; then
  $PY -X utf8 -W ignore scripts/run_experiments.py --models rf tgn mlp_flow sage_static sage_lstm --splits all
  $PY -X utf8 -W ignore scripts/run_ablations.py
  $PY -X utf8 scripts/evaluate.py
  $PY -X utf8 scripts/prepare_demo.py
fi
echo "Done. Start the app with ./run.sh"
