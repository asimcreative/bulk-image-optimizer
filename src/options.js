import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';

export const FORMATS = ['original', 'webp', 'avif', 'jpeg', 'png'];

/** Default encoder quality per output format when --quality is not given. */
export const DEFAULT_QUALITY = { jpeg: 80, webp: 80, avif: 50, png: null };

/** Thrown for invalid user input; the CLI maps it to exit code 2. */
export class UsageError extends Error {
  constructor(message) {
    super(message);
    this.name = 'UsageError';
  }
}

const CLI_OPTIONS = {
  out: { type: 'string', short: 'o' },
  format: { type: 'string', short: 'f' },
  quality: { type: 'string', short: 'q' },
  'max-width': { type: 'string' },
  'max-height': { type: 'string' },
  square: { type: 'string' },
  background: { type: 'string' },
  strip: { type: 'boolean' },
  'no-strip': { type: 'boolean' },
  suffix: { type: 'string' },
  concurrency: { type: 'string', short: 'c' },
  'dry-run': { type: 'boolean', short: 'n' },
  'skip-larger': { type: 'boolean' },
  'in-place': { type: 'boolean' },
  yes: { type: 'boolean', short: 'y' },
  'include-gif': { type: 'boolean' },
  json: { type: 'boolean' },
  quiet: { type: 'boolean' },
  help: { type: 'boolean', short: 'h' },
  version: { type: 'boolean', short: 'v' },
};

/**
 * Parses process arguments into a plain options object (camelCase keys).
 * Values are still raw strings; run them through normalizeOptions().
 */
export function parseCliArgs(argv) {
  let parsed;
  try {
    parsed = parseArgs({ args: argv, options: CLI_OPTIONS, allowPositionals: true, strict: true });
  } catch (err) {
    throw new UsageError(err.message);
  }
  const { values, positionals } = parsed;
  if (positionals.length > 1) {
    throw new UsageError(`Expected one input path, got ${positionals.length}: ${positionals.join(', ')}`);
  }
  if (values.strip && values['no-strip']) {
    throw new UsageError('Use either --strip or --no-strip, not both');
  }
  return {
    input: positionals[0],
    out: values.out,
    format: values.format,
    quality: values.quality,
    maxWidth: values['max-width'],
    maxHeight: values['max-height'],
    square: values.square,
    background: values.background,
    strip: values['no-strip'] ? false : undefined,
    suffix: values.suffix,
    concurrency: values.concurrency,
    dryRun: values['dry-run'],
    skipLarger: values['skip-larger'],
    inPlace: values['in-place'],
    yes: values.yes,
    includeGif: values['include-gif'],
    json: values.json,
    quiet: values.quiet,
    help: values.help,
    version: values.version,
  };
}

function toInt(value, name, { min, max }) {
  if (value === undefined || value === null || value === '') return undefined;
  const str = String(value).trim();
  if (!/^\d+$/.test(str)) throw new UsageError(`${name} must be a whole number, got "${value}"`);
  const n = Number(str);
  if (n < min || n > max) throw new UsageError(`${name} must be between ${min} and ${max}, got ${n}`);
  return n;
}

/**
 * Validates and fills in defaults. Accepts either the output of
 * parseCliArgs() or a hand-written object when used as a library.
 *
 * @returns {object} normalized options with absolute paths
 */
export function normalizeOptions(raw) {
  if (!raw.input) throw new UsageError('Missing <input>: pass a folder or an image file');

  const format = (raw.format ?? 'original').toLowerCase().replace(/^jpg$/, 'jpeg');
  if (!FORMATS.includes(format)) {
    throw new UsageError(`--format must be one of ${FORMATS.join(', ')} (got "${raw.format}")`);
  }

  const quality = toInt(raw.quality, '--quality', { min: 1, max: 100 });
  const maxWidth = toInt(raw.maxWidth, '--max-width', { min: 1, max: 100000 });
  const maxHeight = toInt(raw.maxHeight, '--max-height', { min: 1, max: 100000 });
  const square = toInt(raw.square, '--square', { min: 1, max: 100000 });
  const defaultConcurrency = Math.max(1, Math.min(4, os.availableParallelism?.() ?? os.cpus().length));
  const concurrency = toInt(raw.concurrency, '--concurrency', { min: 1, max: 64 }) ?? defaultConcurrency;

  if (square && (maxWidth || maxHeight)) {
    throw new UsageError('--square cannot be combined with --max-width or --max-height');
  }

  const suffix = raw.suffix ?? '';
  if (/[\\/]/.test(suffix)) throw new UsageError('--suffix must not contain path separators');

  const inPlace = Boolean(raw.inPlace);
  if (inPlace && raw.out) throw new UsageError('--in-place and --out cannot be used together');
  if (inPlace && !raw.yes && !raw.dryRun) {
    throw new UsageError('--in-place overwrites your original files; add --yes to confirm (or --dry-run to preview)');
  }

  const input = path.resolve(raw.input);

  return {
    input,
    out: raw.out ? path.resolve(raw.out) : undefined,
    format,
    quality,
    maxWidth,
    maxHeight,
    square,
    background: raw.background ?? '#ffffff',
    strip: raw.strip !== false,
    suffix,
    concurrency,
    dryRun: Boolean(raw.dryRun),
    skipLarger: Boolean(raw.skipLarger),
    inPlace,
    includeGif: Boolean(raw.includeGif),
  };
}
