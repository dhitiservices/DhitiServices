#!/usr/bin/env bash
# Builds the one Fraunces face Studio ships (DESIGN-V7 5.2): a static instance of the variable font at opsz 72,
# wght 500 (the website's heading weight), latin subset, woff2. Dev-time only: needs Python with fonttools + brotli
# (pip install fonttools brotli). Output: src/assets/fonts/fraunces-display-latin.woff2 (+ the OFL licence).
set -euo pipefail
here="$(cd "$(dirname "$0")/../.." && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
(cd "$tmp" && npm pack --silent @fontsource-variable/fraunces@5.3.0 >/dev/null && tar xzf fontsource-variable-fraunces-5.3.0.tgz)
src="$tmp/package/files/fraunces-latin-opsz-normal.woff2"
python3 - "$src" "$here/src/assets/fonts/fraunces-display-latin.woff2" <<'PY'
import sys
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer
font = TTFont(sys.argv[1])
axes = {a.axisTag for a in font["fvar"].axes}
pins = {"opsz": 72, "wght": 500}
inst = instancer.instantiateVariableFont(font, {k: v for k, v in pins.items() if k in axes})
inst.flavor = "woff2"
inst.save(sys.argv[2])
PY
cp "$tmp/package/LICENSE" "$here/src/assets/fonts/OFL-Fraunces.txt"
ls -l "$here/src/assets/fonts/"
