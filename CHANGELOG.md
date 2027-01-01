# Changelog

All notable changes to this project are documented in this file. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/).

## Unreleased

### Fixed

- `--out` could name the input folder in another way, such as `--out ./Photos` for `./photos` on Windows and macOS, or a symlink to it. The originals were then overwritten without `--in-place --yes`. Such an output folder is now refused.

## 1.0.5 - 2026-12-31

Published from GitHub Actions with npm provenance, so npm shows where and how this version was built.

## 1.0.4 - 2026-12-31

Published to npm as `@asimcreative/bulk-image-optimizer`.

### Fixed

- Sizes just under the next unit, such as 1,048,575 bytes, showed as `1024 KB` in the report. They now show as `1.0 MB`, also for negative savings.

## 1.0.3 - 2026-12-21

### Fixed

- Two sources could still be written to the same output file when the renamed name was itself taken, for example `logo-png.webp`, `logo.jpg` and `logo.png` converted to WebP, or `a.JPG`, `a.Jpg` and `a.jpg` on a case-sensitive disk. A counter is now added (`logo-png-2.webp`) until the name is free.
- `--skip-larger` with `--format` could lose an image: a kept original was copied to its own name even when that name was already the output of another file. With `--format webp`, a kept `logo.webp` replaced the `logo.webp` made from `logo.jpg` while the report listed both. The kept file is now copied as `logo-webp.webp`.
- `--in-place` with `--format` could replace a different source image: with `logo.jpg` and `logo.webp` in the same folder, `--format webp` wrote the converted `logo.jpg` over the original `logo.webp`. Names of images in the folder are now reserved, so the converted file becomes `logo-jpg.webp`.

## 1.0.2 - 2026-12-17

### Fixed

- `npm test` failed on Node.js 20 with "Could not find test/*.test.js": the glob was quoted, and `node --test` only expands globs itself from Node.js 21. The pattern is now left to the shell, so the tests run on every supported Node.js version.
- The README install pin now points to `v1.0.2`.

### Added

- GitHub Actions CI running `npm test` on Node.js 20, 22 and 24, with a CI badge in the README.

## 1.0.1 - 2026-12-16

### Fixed

- README install commands used `npx bulk-image-optimizer` and `npm install -g bulk-image-optimizer`, which fail because the package is not on npm. They now install from GitHub (`npx github:asimcreative/bulk-image-optimizer`, `npm install -g github:asimcreative/bulk-image-optimizer`), and the library section shows `npm install github:asimcreative/bulk-image-optimizer`.

### Changed

- Replaced the static "tests" badge with a plain line on how to run the tests.

## 1.0.0 - 2026-12-16

First public release.

### Added

- `bulk-image-optimizer` CLI (alias `bio`) that processes a folder recursively or a single file and mirrors the folder structure into a separate output folder.
- Formats: WebP, AVIF, JPEG (mozjpeg), PNG, or keep the original format.
- `--max-width` / `--max-height` fit-inside resizing that never upscales.
- `--square <px>` canvas with `--background` colour (including `transparent`) for marketplace listings, without enlarging small images.
- Metadata stripping on by default, with EXIF orientation applied first; `--no-strip` to keep it.
- `--suffix`, `--concurrency`, `--dry-run`, `--skip-larger`, `--include-gif` (first frame), `--quiet` and `--json`.
- `--in-place` mode guarded by a mandatory `--yes`.
- Atomic writes through a temporary file and rename.
- Deterministic renaming when two sources would map to the same output name.
- Animated WebP files are skipped instead of being flattened to one frame.
- Summary table and documented exit codes (0, 1, 2, 3).
- `optimize()` and `transform()` exported for use as a library.
