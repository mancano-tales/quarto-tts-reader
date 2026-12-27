#!/usr/bin/env bash
# Puts the public page together in _site/: this folder, the player and the rendered example. Usage: bash site/build.sh
set -euo pipefail
cd "$(dirname "$0")/.."
quarto render example.qmd --to html -M embed-resources=true
rm -rf _site
cp -r site _site
rm _site/build.sh
cp -r _extensions/tts-reader _site/tts-reader
mv example.html _site/example.html
