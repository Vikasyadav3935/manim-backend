#!/usr/bin/env bash
set -euo pipefail

WITH_LATEX=${1:-""}

sudo apt-get update
sudo apt-get install -y \
  python3 \
  python3-venv \
  python3-pip \
  ffmpeg \
  libcairo2 \
  libcairo2-dev \
  libpango-1.0-0 \
  libpango1.0-dev \
  libpangocairo-1.0-0 \
  pkg-config \
  libffi-dev \
  libgirepository1.0-dev \
  libglib2.0-dev \
  fonts-dejavu

if [[ "$WITH_LATEX" == "--with-latex" ]]; then
  sudo apt-get install -y \
    texlive-latex-recommended \
    texlive-latex-extra \
    texlive-fonts-recommended \
    dvipng \
    cm-super
fi

echo "Manim system dependencies installed."
