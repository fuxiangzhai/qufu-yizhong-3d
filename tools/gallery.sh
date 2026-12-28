#!/usr/bin/env bash
# Re-encode the V68 daily campus gallery from the original Blender exports.
# No old/event gate variants, comparison images, or reference photos.
set -euo pipefail
source_dir="$(cd "${1:?Pass the root of the V68 project containing tmp/renders and tmp/frames60}" && pwd)"
cd "$(dirname "$0")/.."
names=(front gate plinth campus avenue terrace)
sources=(
  renders/68G-oblique60
  frames60/film-0094
  renders/68G-plinth60
  renders/68G-high
  renders/68G-streetHigh
  renders/68G-terrace60
)
for name in "${sources[@]}"; do
  test -r "$source_dir/tmp/$name.png" || { echo "Missing $name.png" >&2; exit 1; }
done

mkdir -p public/art
for i in "${!names[@]}"; do
  input="$source_dir/tmp/${sources[$i]}.png"
  target="public/art/${names[$i]}"
  # Keep the native 1440/1920 widths in sync with the responsive srcsets.
  cwebp -quiet -metadata none -sharp_yuv -q 91 -m 5 "$input" -o "$target.webp"
  cwebp -quiet -metadata none -sharp_yuv -resize 1112 0 -q 86 -m 5 "$input" -o "$target-sm.webp"
  cwebp -quiet -metadata none -sharp_yuv -resize 320 0 -q 80 -m 5 "$input" -o "$target-thumb.webp"
done
