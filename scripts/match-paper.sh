#!/bin/sh
# Shifts the paper colour of a generated image to the tone of the site's
# figure panels, so a still sits on the page the way the drawn figures do.
#
#   scripts/match-paper.sh <image.png>             rewrites the file in place
#   scripts/match-paper.sh <in.png> <out.png>
#
# Generated paper comes out a little pinker or yellower every time. In these
# images most pixels are paper, so the median colour is the paper colour. Each
# channel gets a two-part curve through (0,0), (paper, target) and (255,255):
# the paper lands on the target, while black and white stay where they are.
#
# Needs ImageMagick 7: brew install imagemagick
set -eu

# --muted at 70% over --background (apps/web/src/index.css): the stage tone
# behind the drawn figures.
TARGET_R=239
TARGET_G=236
TARGET_B=230

if [ $# -lt 1 ] || [ $# -gt 2 ]; then
  echo "usage: scripts/match-paper.sh <in.png> [out.png]" >&2
  exit 2
fi
in=$1
out=${2:-$1}

# shellcheck disable=SC2046
set -- $(magick "$in" -format '%[fx:round(255*median.r)] %[fx:round(255*median.g)] %[fx:round(255*median.b)]' info:)

curve() {
  awk -v p="$1" -v t="$2" 'BEGIN {
    p /= 255; t /= 255
    if (p <= 0.001 || p >= 0.999) { printf "u"; exit }
    printf "u<%.6f ? u*%.6f : %.6f+(u-%.6f)*%.6f", p, t / p, t, p, (1 - t) / (1 - p)
  }'
}

magick "$in" \
  -channel R -fx "$(curve "$1" "$TARGET_R")" \
  -channel G -fx "$(curve "$2" "$TARGET_G")" \
  -channel B -fx "$(curve "$3" "$TARGET_B")" \
  +channel "$out"

echo "paper $1,$2,$3 -> $TARGET_R,$TARGET_G,$TARGET_B  $out"
