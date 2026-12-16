#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { optimize } from '../src/optimize.js';
import { normalizeOptions, parseCliArgs, UsageError } from '../src/options.js';
import { describeOptions, formatFileLine, formatSummary } from '../src/report.js';

/** Exit codes (documented in the README). */
const EXIT = { OK: 0, FILE_ERRORS: 1, USAGE: 2, INTERNAL: 3 };

/** Shows a path relative to the working directory when it is below it. */
function displayPath(p) {
  const rel = path.relative(process.cwd(), p);
  return rel && !rel.startsWith('..') && !path.isAbsolute(rel) ? rel : p;
}

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

const HELP = `
Usage: bulk-image-optimizer <input> [options]
       bio <input> [options]

Compress, resize and convert every image in <input> (a folder, searched
recursively, or a single file). Results go to a separate folder that mirrors
the input structure; originals are never modified unless --in-place --yes.

Options:
  -o, --out <dir>          Output folder (default: "<input>-optimized")
  -f, --format <fmt>       webp | avif | jpeg | png | original (default: original)
  -q, --quality <1-100>    Encoder quality (default: jpeg/webp 80, avif 50, png lossless)
      --max-width <px>     Fit inside this width, never upscale
      --max-height <px>    Fit inside this height, never upscale
      --square <px>        Centre on a <px> x <px> canvas (marketplace listings)
      --background <color> Padding/flatten colour (default: #ffffff, or "transparent")
      --strip              Remove metadata (default)
      --no-strip           Keep EXIF/ICC/XMP metadata
      --suffix <text>      Append to output names, e.g. "-web" -> photo-web.webp
  -c, --concurrency <n>    Images processed in parallel (default: CPU count, max 4)
  -n, --dry-run            Encode in memory and report, write nothing
      --skip-larger        Keep the original when the result is not smaller
      --in-place           Write next to the originals (overwrites same-name files)
  -y, --yes                Confirm --in-place
      --include-gif        Also process .gif files (first frame only)
      --json               Print a JSON report instead of the table
      --quiet              Only print the summary
  -h, --help               Show this help
  -v, --version            Show the version

Exit codes: 0 ok, 1 one or more images failed, 2 invalid usage, 3 unexpected error.

Examples:
  bulk-image-optimizer ./product-photos --format webp --max-width 2048
  bulk-image-optimizer ./listing --square 1000 --format jpeg --quality 82
  bulk-image-optimizer ./uploads --dry-run --json > report.json
`;

async function main(argv) {
  let raw;
  try {
    raw = parseCliArgs(argv);
    if (raw.help) {
      process.stdout.write(HELP.trimStart());
      return EXIT.OK;
    }
    if (raw.version) {
      process.stdout.write(`${pkg.version}\n`);
      return EXIT.OK;
    }
    normalizeOptions(raw); // validate early so usage errors come before any output
  } catch (err) {
    if (err instanceof UsageError) {
      process.stderr.write(`Error: ${err.message}\nRun "bulk-image-optimizer --help" for usage.\n`);
      return EXIT.USAGE;
    }
    throw err;
  }

  const human = !raw.json;
  const verbose = human && !raw.quiet;
  const out = (line = '') => process.stdout.write(`${line}\n`);

  let report;
  try {
    report = await optimize(raw, {
      onFile: verbose ? (record) => out(formatFileLine(record)) : undefined,
    });
  } catch (err) {
    if (err instanceof UsageError) {
      process.stderr.write(`Error: ${err.message}\n`);
      return EXIT.USAGE;
    }
    throw err;
  }

  if (raw.json) {
    out(JSON.stringify(report, null, 2));
  } else {
    if (report.totals.files === 0) {
      out(`No images found in ${displayPath(report.input)}`);
    } else {
      out();
      out(`  ${report.dryRun ? 'DRY RUN, nothing was written' : `Output: ${displayPath(report.output)}`}`);
      out(`  ${describeOptions(report.options)}`);
      out(formatSummary(report));
    }
  }

  return report.totals.failed > 0 ? EXIT.FILE_ERRORS : EXIT.OK;
}

main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
  },
  (err) => {
    process.stderr.write(`Unexpected error: ${err?.stack ?? err}\n`);
    process.exitCode = EXIT.INTERNAL;
  },
);
