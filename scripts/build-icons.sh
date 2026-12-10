#!/bin/sh
set -eu

# Regenerates the committed icon assets from assets/gitnoculars-icon.svg.
# Needs macOS (qlmanage) and ImageMagick (magick). The SVG is the source of truth.

root=$(CDPATH= cd -- "$(dirname "$0")/.." && pwd)
svg="$root/assets/gitnoculars-icon.svg"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT HUP INT TERM

qlmanage -t -s 1024 -o "$work" "$svg" >/dev/null 2>&1
render="$work/$(basename "$svg").png"

magick -size 1024x1024 xc:none -fill white -draw "roundrectangle 0,0,1023,1023,216,216" "$work/mask.png"
magick "$render" "$work/mask.png" -alpha off -compose CopyOpacity -composite "$work/icon.png"

mkdir -p "$root/icon.iconset" "$root/assets"
for size in 16 32 64 128 256 512 1024; do
	magick "$work/icon.png" -resize "${size}x${size}" "$work/icon-$size.png"
done

cp "$work/icon.png" "$root/assets/gitnoculars-icon-1024.png"
cp "$work/icon-16.png" "$root/icon.iconset/icon_16x16.png"
cp "$work/icon-32.png" "$root/icon.iconset/icon_16x16@2x.png"
cp "$work/icon-32.png" "$root/icon.iconset/icon_32x32.png"
cp "$work/icon-64.png" "$root/icon.iconset/icon_32x32@2x.png"
cp "$work/icon-128.png" "$root/icon.iconset/icon_128x128.png"
cp "$work/icon-256.png" "$root/icon.iconset/icon_128x128@2x.png"
cp "$work/icon-256.png" "$root/icon.iconset/icon_256x256.png"
cp "$work/icon-512.png" "$root/icon.iconset/icon_256x256@2x.png"
cp "$work/icon-512.png" "$root/icon.iconset/icon_512x512.png"
cp "$work/icon-1024.png" "$root/icon.iconset/icon_512x512@2x.png"

magick "$work/icon-256.png" -define icon:auto-resize=256,128,64,48,32,16 "$root/assets/icon.ico"
cp "$work/icon-512.png" "$root/assets/icon.png"

echo "Icon assets written to $root/assets and $root/icon.iconset"
