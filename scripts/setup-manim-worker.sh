#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR=$(cd "$(dirname "$0")/.." && pwd)
PYTHON_BIN=${PYTHON_BIN:-python3}
VENV_DIR=${VENV_DIR:-$ROOT_DIR/.venv-manim}

$PYTHON_BIN -m venv "$VENV_DIR"
source "$VENV_DIR/bin/activate"

pip install --upgrade pip
pip install -r "$ROOT_DIR/manim_worker/requirements.txt"

echo "Manim worker venv ready at: $VENV_DIR"
echo "Set MANIM_PYTHON_BIN=$VENV_DIR/bin/python in your .env"
