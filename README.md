# Bulk Image Optimizer: batch compress and convert images to WebP and AVIF for Shopify and WordPress

Bulk Image Optimizer is a free, open-source Node.js command-line tool for Shopify, WordPress and WooCommerce store owners and developers that batch-compresses, resizes and converts whole folders of product and blog images (WebP, AVIF, JPEG, PNG) before upload. One command, a mirrored output folder, originals untouched. Built by [Muhammad Asim Saleem](https://www.asimsaleem.dev).

```bash
npx @asimcreative/bulk-image-optimizer ./product-photos --format webp
```

[![CI](https://github.com/asimcreative/bulk-image-optimizer/actions/workflows/ci.yml/badge.svg)](https://github.com/asimcreative/bulk-image-optimizer/actions/workflows/ci.yml) [![npm](https://img.shields.io/npm/v/@asimcreative/bulk-image-optimizer.svg)](https://www.npmjs.com/package/@asimcreative/bulk-image-optimizer) [![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE) ![Node.js 20.9+](https://img.shields.io/badge/node-%3E%3D20.9-339933?logo=node.js&logoColor=white) ![Powered by sharp](https://img.shields.io/badge/powered%20by-sharp-99CC00)

Phone photos straight out of a camera roll are 3-6 MB each, 4000 px wide, carry GPS coordinates in their EXIF data and are sometimes sideways. Uploading a folder of them to a store slows down the admin, wastes storage on WordPress hosting and ships location data to the public. This tool fixes the whole folder before upload.

## Features

- **Recursive**: processes a whole folder tree (`.jpg`, `.jpeg`, `.png`, `.webp`, `.avif`, optionally `.gif`) and writes to a separate folder with the **same sub-folder structure**.
- **Safe by default**: never writes into the input folder. `--in-place` exists but refuses to run without `--yes`.
- **Convert**: `--format webp | avif | jpeg | png | original`.
- **Resize without upscaling**: `--max-width` / `--max-height` fit the image inside the box; small images are left at their size.
- **Marketplace squares**: `--square 1000` centres the product on a 1000 x 1000 canvas with a background colour of your choice, again without enlarging small images.
- **Strips metadata** (EXIF, GPS, XMP) by default, after baking the EXIF orientation into the pixels, so nothing ends up sideways.
- **`--skip-larger`**: keeps the original when re-encoding would make the file bigger (already well-compressed files).
- **`--dry-run`**: encodes in memory and reports the expected savings, writes nothing.
- **Parallel** (`--concurrency`), **atomic writes** (no half-written files if you press Ctrl+C), a **summary table**, a **`--json` report** for scripts and **documented exit codes**.

One runtime dependency: [sharp](https://sharp.pixelplumbing.com/) (libvips).

---

## Contents

- [Features](#features)
- [Requirements](#requirements)
- [Install](#install)
- [Usage](#usage)
- [Options](#options)
- [How it works](#how-it-works)
- [Recipes](#recipes)
- [JSON report](#json-report)
- [Exit codes](#exit-codes)
- [Library use](#library-use)
- [Troubleshooting](#troubleshooting)
- [Development](#development)
- [FAQ](#faq)
- [License](#license)

## Requirements

- Node.js **20.9 or newer** (required by sharp 0.35).
- Windows, macOS or Linux on x64 or arm64. sharp ships prebuilt binaries, so there is nothing to compile.

## Install

Run it without installing:

```bash
npx @asimcreative/bulk-image-optimizer ./product-photos --format webp
```

Or install it globally to get the `bulk-image-optimizer` command and its short alias `bio`:

```bash
npm install -g @asimcreative/bulk-image-optimizer
bio ./product-photos --format webp
```

Add a version to pin a release, for example `npm install -g @asimcreative/bulk-image-optimizer@1.0.5`.

From a clone of this repository:

```bash
git clone https://github.com/asimcreative/bulk-image-optimizer.git
cd bulk-image-optimizer
npm install
node bin/cli.js ./product-photos --format webp
```

## Usage

```
bulk-image-optimizer <input> [options]
```

`<input>` is a folder (searched recursively) or a single image file.

```bash
bulk-image-optimizer ./product-photos --format webp --max-width 2048 --quality 80
```

```
  ok    banners/sale-banner.png -> banners/sale-banner.webp  3.1 MB -> 61.4 KB (-98.0%)
  ok    hoodies/black-hoodie-back.jpg -> hoodies/black-hoodie-back.webp  2.6 MB -> 232 KB (-91.4%)
  ok    hoodies/black-hoodie-front.jpg -> hoodies/black-hoodie-front.webp  2.6 MB -> 218 KB (-91.9%)
  ok    mugs/mug-lifestyle.jpg -> mugs/mug-lifestyle.webp  1.9 MB -> 101 KB (-94.8%)
  ok    mugs/mug-white.png -> mugs/mug-white.webp  3.6 MB -> 96.8 KB (-97.4%)

  Output: product-photos-optimized
  to webp, quality 80, max 2048px wide, strip metadata
  +---------------+---------------+
  | Files found   |             5 |
  | Optimized     |             5 |
  | Kept original |             0 |
  | Skipped       |             0 |
  | Errors        |             0 |
  | Size before   |       13.8 MB |
  | Size after    |        708 KB |
  | Saved         | 13.2 MB (95%) |
  | Time          |          2.0s |
  +---------------+---------------+
```

> The run above used synthetic test images. Real savings depend entirely on your source files: oversized camera JPEGs and PNG photos shrink a lot, images that were already exported for the web shrink little (see `--skip-larger`).

The resulting tree mirrors the input:

```
product-photos/                    product-photos-optimized/
  banners/sale-banner.png            banners/sale-banner.webp
  hoodies/black-hoodie-back.jpg      hoodies/black-hoodie-back.webp
  hoodies/black-hoodie-front.jpg     hoodies/black-hoodie-front.webp
  mugs/mug-lifestyle.jpg             mugs/mug-lifestyle.webp
  mugs/mug-white.png                 mugs/mug-white.webp
```

Per-file status labels:

| Label  | Meaning                                                                   |
| ------ | ------------------------------------------------------------------------- |
| `ok`   | Encoded and written (or, with `--dry-run`, would be written).             |
| `kept` | `--skip-larger`: the result was not smaller, the original was copied.     |
| `skip` | Animated WebP; converting would silently drop every frame but the first.  |
| `FAIL` | The file could not be read or encoded. The run continues with the others. |

## Options

| Option                  | Default                    | Description                                                                                         |
| ----------------------- | -------------------------- | --------------------------------------------------------------------------------------------------- |
| `-o, --out <dir>`       | `<input>-optimized`        | Output folder. For a single file input the default is an `optimized/` folder next to it.            |
| `-f, --format <fmt>`    | `original`                 | `webp`, `avif`, `jpeg` (or `jpg`), `png`, or `original` to keep each file's format.                 |
| `-q, --quality <1-100>` | jpeg 80, webp 80, avif 50  | Encoder quality. PNG is lossless unless `--quality` is given, which switches to palette quantising. |
| `--max-width <px>`      | none                       | Fit inside this width. Never upscales.                                                              |
| `--max-height <px>`     | none                       | Fit inside this height. Never upscales. Combine with `--max-width` to fit a box.                    |
| `--square <px>`         | none                       | Centre the image on a `px x px` canvas. Cannot be combined with `--max-width/--max-height`.         |
| `--background <color>`  | `#ffffff`                  | Square padding colour and the colour transparent areas get when writing JPEG. Any CSS colour, or `transparent` (PNG/WebP/AVIF). |
| `--strip`               | on                         | Remove EXIF/GPS/XMP/ICC metadata. Orientation is applied to the pixels first.                       |
| `--no-strip`            | off                        | Keep metadata (orientation tag is reset to 1 because the pixels are already rotated).               |
| `--suffix <text>`       | none                       | Added before the extension: `--suffix -web` gives `shirt-web.webp`.                                 |
| `-c, --concurrency <n>` | CPU count, max 4           | Images processed at the same time (1-64).                                                           |
| `-n, --dry-run`         | off                        | Encode in memory and report sizes. Creates no folders and writes no files.                          |
| `--skip-larger`         | off                        | If the encoded file is not smaller than the source, copy the original instead.                      |
| `--in-place`            | off                        | Write into the input folder. Same-name files are overwritten. Requires `--yes`.                     |
| `-y, --yes`             | off                        | Confirms `--in-place`.                                                                              |
| `--include-gif`         | off                        | Also process `.gif` files. **Only the first frame is kept**; `original` format writes them as PNG.  |
| `--json`                | off                        | Print the full report as JSON on stdout (no progress lines, no table).                             |
| `--quiet`               | off                        | Print only the summary table.                                                                       |
| `-h, --help`            |                            | Show help.                                                                                          |
| `-v, --version`         |                            | Show the version.                                                                                   |

## How it works

For every image the pipeline is:

1. **Read** the file into memory (so `--in-place` can safely replace it).
2. **Auto-orient**: apply the EXIF orientation tag to the pixels.
3. **Resize**: fit inside `--max-width` x `--max-height`, or inside the `--square` box. The scale factor is capped at 1, so nothing is enlarged.
4. **Square canvas** (with `--square`): pad evenly on both sides with `--background` to reach exactly `px x px`.
5. **Flatten** transparency onto `--background` when the output is JPEG (white when the background is `transparent`).
6. **Encode**: mozjpeg for JPEG, libwebp, libaom AVIF, or PNG at compression level 9. Metadata is dropped unless `--no-strip`.
7. **Write** to a temporary file next to the destination and rename it into place, so an interrupted run never leaves a truncated image.

Other rules worth knowing:

- Hidden files and folders (names starting with `.`) and `node_modules` are skipped.
- If `--out` is inside the input folder, it is excluded from the scan, so running twice does not re-compress your output.
- With `--format original` the output keeps the exact extension spelling of the source (`IMG_0001.JPG` stays `.JPG`).
- If two sources would produce the same output name (`logo.jpg` and `logo.png` both converted to WebP), the later one gets the source extension appended: `logo.webp` and `logo-png.webp`. If that name is taken too, a counter is added (`logo-png-2.webp`), so no output ever overwrites another. The JSON report notes the rename.
- With `--in-place` and a format change, `photo.jpg` gets a sibling `photo.webp`; the original is **not** deleted. If the folder already has another image called `photo.webp`, that one keeps its name and the converted file becomes `photo-jpg.webp`.

## Recipes

**Shopify product photos.** Shopify's CDN serves resized copies to the storefront, so the main win here is faster uploads, a lighter admin and no GPS data in public files. 2048 px is plenty for zoom on most themes:

```bash
bio ./product-photos --format webp --max-width 2048 --max-height 2048
```

**WordPress / WooCommerce media library.** WordPress creates its own thumbnail sizes from whatever you upload and, since 5.3, scales anything over 2560 px down anyway. Doing that before upload saves bandwidth and server CPU:

```bash
bio ./uploads --max-width 2560 --max-height 2560 --quality 82 --skip-larger
```

**Square images for marketplaces** (Daraz, Amazon, Etsy, Facebook/Instagram shops), white background, JPEG:

```bash
bio ./listing-photos --square 1000 --format jpeg --quality 85 --out ./listing-1000
```

**Transparent square PNGs** for a product grid:

```bash
bio ./cutouts --square 1200 --background transparent --format png
```

**Preview first, then run**:

```bash
bio ./photos --format avif --dry-run --quiet
bio ./photos --format avif
```

**Shrink a folder of already-uploaded images where they are** (keep a backup):

```bash
cp -r ./wp-content/uploads ./uploads-backup
bio ./wp-content/uploads --in-place --yes --skip-larger --max-width 2560
```

**Keep camera metadata** (photographer portfolio, copyright EXIF):

```bash
bio ./portfolio --no-strip --format webp
```

**Use in a script / CI step** and fail on bad files:

```bash
bio ./assets --format webp --json > image-report.json || echo "some images failed"
```

## JSON report

`--json` prints one JSON document on stdout. Paths inside `files` are relative to the input/output folders and always use forward slashes; `input` and `output` are absolute.

```bash
bio product-photos/mugs/mug-white.png --dry-run --json -f avif
```

```json
{
  "input": "/home/me/shop/product-photos/mugs/mug-white.png",
  "output": "/home/me/shop/product-photos/mugs/optimized",
  "dryRun": true,
  "inPlace": false,
  "options": {
    "format": "avif",
    "quality": null,
    "maxWidth": null,
    "maxHeight": null,
    "square": null,
    "background": "#ffffff",
    "strip": true,
    "suffix": "",
    "skipLarger": false,
    "concurrency": 4
  },
  "totals": {
    "files": 1,
    "optimized": 1,
    "kept": 0,
    "skipped": 0,
    "failed": 0,
    "before": 3765886,
    "after": 87221,
    "saved": 3678665,
    "savedPercent": 97.7,
    "durationMs": 2339
  },
  "files": [
    {
      "source": "mug-white.png",
      "output": "mug-white.avif",
      "status": "optimized",
      "before": 3765886,
      "after": 87221,
      "width": 1500,
      "height": 1500
    }
  ]
}
```

Per-file fields: `status` is `optimized`, `kept`, `skipped` or `failed`; `before`/`after` are bytes; `kept` and `skipped` records have a `reason`, `failed` records an `error`, renamed records a `note`. `totals.before` and `totals.after` only count `optimized` and `kept` files.

## Exit codes

| Code | Meaning                                                                    |
| ---- | -------------------------------------------------------------------------- |
| `0`  | Success. Every image was optimized, kept or skipped (also: no images found). |
| `1`  | At least one image failed. The others were still processed and written.     |
| `2`  | Invalid usage: unknown option, bad value, missing input, `--in-place` without `--yes`. Nothing was written. |
| `3`  | Unexpected internal error (please open an issue with the message).          |

## Library use

The CLI is a thin wrapper around an `optimize()` function. Add the package to a project with `npm install @asimcreative/bulk-image-optimizer`, then:

```js
import { optimize } from '@asimcreative/bulk-image-optimizer';

const report = await optimize(
  { input: './product-photos', format: 'webp', maxWidth: 2048, skipLarger: true },
  { onFile: (file, done, total) => console.log(`${done}/${total} ${file.source} ${file.status}`) },
);
console.log(report.totals.savedPercent);
```

Options use the camelCase names of the CLI flags (`maxWidth`, `dryRun`, `inPlace`, `yes`, `includeGif`, `strip: false` for `--no-strip`). Invalid options throw a `UsageError`. The lower-level `transform(buffer, options)` is exported too if you want the pipeline for a single buffer.

## Troubleshooting

**`Error: --in-place overwrites your original files; add --yes to confirm`** This is deliberate. Add `--yes`, or use `--dry-run` to see what would happen.

**`FAIL photo.jpg  Input buffer contains unsupported image format`** The file is not really an image of that type (a renamed HEIC from an iPhone, an HTML error page saved as `.jpg`, a zero-byte download). Open it in an image viewer; re-export or re-download it.

**HEIC photos from an iPhone are not picked up.** Only `.jpg`, `.jpeg`, `.png`, `.webp`, `.avif` (and `.gif` with `--include-gif`) are scanned. Set the iPhone camera to "Most Compatible" or export as JPEG first.

**A file got bigger.** Images that were already compressed (or tiny PNG icons) can grow when re-encoded, especially at high `--quality`. Use `--skip-larger`.

**Colours look different after `--strip`.** Images with an embedded non-sRGB profile (Adobe RGB, Display P3) are converted to sRGB when metadata is stripped. That is what browsers expect. Use `--no-strip` to keep the profile.

**`Something went wrong installing the "sharp" module`.** sharp downloads a platform-specific binary at install time. Make sure you are on Node 20.9+, then reinstall: `npm install --include=optional sharp`. See the [sharp installation guide](https://sharp.pixelplumbing.com/install).

**The run uses too much memory on a small VPS.** Lower `--concurrency` to 1 or 2. Very large panoramas are decoded fully in memory.

**My output folder is inside the input and old outputs were processed.** Only the folder passed as `--out` is excluded. If you have older output folders inside the input, move them out or delete them.

## Development

```bash
npm install
npm test
```

Tests use the built-in `node --test` runner. They create small images with sharp in a temporary folder at test time, so there are no binary fixtures in the repository.

## FAQ

### Is Bulk Image Optimizer free?

Yes. It is open source under the MIT licence, so you can use it for personal and commercial stores at no cost.

### Does it change or delete my original images?

No. By default it writes to a separate `<input>-optimized` folder and never touches the input folder. `--in-place` refuses to run without `--yes`, and even then a format change writes a new sibling file instead of deleting the original.

### How do I convert a whole folder of images to WebP or AVIF?

Run `bio ./photos --format webp` (or `--format avif`). The folder is searched recursively and the output keeps the same sub-folder structure. Add `--dry-run` first to see the expected savings without writing anything.

### Does it remove EXIF and GPS data from photos?

Yes, metadata (EXIF, GPS, XMP, ICC) is stripped by default after the EXIF orientation is applied to the pixels, so photos do not end up sideways. Use `--no-strip` to keep it.

### Are my images uploaded anywhere?

No. Images are processed on your own computer by [sharp](https://sharp.pixelplumbing.com/) (libvips). It runs on Node.js 20.9+ on Windows, macOS and Linux.

### Can it make square product images for marketplaces like Daraz or Amazon?

Yes. `--square 1000` centres each image on a 1000 x 1000 canvas with the `--background` colour you choose, without enlarging small images.

## License

[MIT](LICENSE) © 2026 Muhammad Asim Saleem. Built by [Muhammad Asim Saleem](https://www.asimsaleem.dev).
