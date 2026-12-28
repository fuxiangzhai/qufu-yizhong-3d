#!/usr/bin/env bash
# Convert the three source scenes into the public runtime assets.
set -euo pipefail
cd "$(dirname "$0")/.."
source_dir="${1:?Pass the directory containing scene.blend, winter.blend, and meet.blend}"
work=.checks/v68
mkdir -p "$work"
export OPENBLAS_NUM_THREADS=1 VECLIB_MAXIMUM_THREADS=1
for file in scene.blend winter.blend meet.blend; do
  test -r "$source_dir/$file" || { echo "Missing $file" >&2; exit 1; }
done
extract() {
  "${BLENDER:-blender}" --background --factory-startup --disable-autoexec \
    "$source_dir/$1" -t 5 --python-exit-code 1 -P tools/extract.py -- "$work/$2"
}
extract scene.blend green
extract winter.blend winter
extract meet.blend meet
"${CXX:-c++}" -std=c++17 -O3 -shared -fPIC tools/raster.cpp -o "$work/raster.so"
"${PYTHON:-python3}" tools/bake.py
"${PYTHON:-python3}" tools/prepare.py
node tools/pack.mjs
npm test
