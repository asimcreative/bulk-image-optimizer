import { randomBytes } from 'node:crypto';
import { copyFile, mkdir, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { GIF_EXTENSIONS, IMAGE_EXTENSIONS, isInside, scanImages } from './scan.js';
import { normalizeOptions, UsageError } from './options.js';
import { assertValidColor, EXTENSION_FOR, formatForExtension, inspect, transform } from './pipeline.js';

// Batch work: libvips' operation cache only costs memory here.
sharp.cache(false);

/** Default output folder: "<folder>-optimized" next to a folder, "optimized/" next to a file. */
export function defaultOutputDir(input, isFile) {
  return isFile ? path.join(path.dirname(input), 'optimized') : `${input}-optimized`;
}

/**
 * Decides the output path (relative to the output root) for every source
 * file. Two sources that would map to the same name (e.g. logo.png and
 * logo.jpg both converted to WebP) are disambiguated by adding the source
 * extension: logo.jpg -> logo.webp, logo.png -> logo-png.webp.
 *
 * With `inPlace` the sources themselves are taken names, so converting
 * logo.jpg never replaces a logo.webp that is a different source image.
 */
export function planOutputs(files, { format, suffix, inPlace = false }) {
  const taken = new Map(inPlace ? files.map((f) => [f.relative.toLowerCase(), f.relative]) : []);
  const jobs = files.map((file) => {
    const srcExt = path.extname(file.relative);
    const dir = path.dirname(file.relative);
    const base = path.basename(file.relative, srcExt);
    const target = format === 'original' ? formatForExtension(srcExt) : format;
    // Keep the original spelling of the extension (".JPG", ".jpeg") when the format is unchanged.
    const keepExt = format === 'original' && !GIF_EXTENSIONS.has(srcExt.toLowerCase());
    const ext = keepExt ? srcExt : EXTENSION_FOR[target];

    let rel = path.join(dir, `${base}${suffix}${ext}`);
    let note;
    const clash = taken.get(rel.toLowerCase());
    if (clash && clash !== file.relative && !(inPlace && rel === file.relative)) {
      // The renamed path can itself be taken (an existing "logo-png.webp",
      // or "a.JPG", "a.Jpg" and "a.jpg" on a case-sensitive disk), so add a
      // counter until it is free instead of overwriting another output.
      const stem = `${base}-${srcExt.slice(1).toLowerCase()}`;
      const owner = clash.toLowerCase() === rel.toLowerCase() ? clash : `the output of ${clash}`;
      rel = path.join(dir, `${stem}${suffix}${ext}`);
      for (let n = 2; taken.has(rel.toLowerCase()); n++) rel = path.join(dir, `${stem}-${n}${suffix}${ext}`);
      note = `renamed to avoid a name clash with ${owner}`;
    }
    taken.set(rel.toLowerCase(), file.relative);
    return { ...file, format: target, outputRelative: rel, note };
  });
  for (const job of jobs) job.keptRelative = planKept(job, taken, suffix);
  return jobs;
}

/**
 * Path used when --skip-larger copies the original instead of the encoded
 * file. It keeps the source extension, so it can be the output name of
 * another source: with --format webp, a kept "logo.webp" must not replace
 * the "logo.webp" made from logo.jpg.
 */
function planKept(job, taken, suffix) {
  const srcExt = path.extname(job.relative);
  const dir = path.dirname(job.relative);
  const base = path.basename(job.relative, srcExt);
  const stem = `${base}-${srcExt.slice(1).toLowerCase()}`;
  const isFree = (rel) => (taken.get(rel.toLowerCase()) ?? job.relative) === job.relative;

  let rel = path.join(dir, `${base}${suffix}${srcExt}`);
  if (!isFree(rel)) rel = path.join(dir, `${stem}${suffix}${srcExt}`);
  for (let n = 2; !isFree(rel); n++) rel = path.join(dir, `${stem}-${n}${suffix}${srcExt}`);
  taken.set(rel.toLowerCase(), job.relative);
  return rel;
}

async function writeAtomic(dest, data) {
  await mkdir(path.dirname(dest), { recursive: true });
  const tmp = `${dest}.${randomBytes(6).toString('hex')}.tmp`;
  try {
    await writeFile(tmp, data);
    await rename(tmp, dest);
  } catch (err) {
    await unlink(tmp).catch(() => {});
    throw err;
  }
}

async function copyAtomic(src, dest) {
  await mkdir(path.dirname(dest), { recursive: true });
  const tmp = `${dest}.${randomBytes(6).toString('hex')}.tmp`;
  try {
    await copyFile(src, tmp);
    await rename(tmp, dest);
  } catch (err) {
    await unlink(tmp).catch(() => {});
    throw err;
  }
}

/** Runs `worker` over `items` with at most `limit` in flight, preserving order of results. */
export async function mapPool(items, limit, worker) {
  const results = new Array(items.length);
  let next = 0;
  async function lane() {
    while (next < items.length) {
      const i = next++;
      results[i] = await worker(items[i], i);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, lane));
  return results;
}

/**
 * True when both paths lead to one folder, even if they are spelled
 * differently: "Photos" and "photos" on a case-insensitive disk, or a symlink.
 */
async function isSameFolder(a, b) {
  if (path.resolve(a) === path.resolve(b)) return true;
  const identify = (p) => stat(p, { bigint: true }).catch(() => null);
  const [x, y] = await Promise.all([identify(a), identify(b)]);
  return Boolean(x && y) && x.dev === y.dev && x.ino === y.ino;
}

/** Report paths always use forward slashes, whatever the platform. */
const toPosix = (p) => (p == null ? p : p.split(path.sep).join('/'));

async function processOne(job, opts, outRoot) {
  const record = {
    source: toPosix(job.relative),
    output: toPosix(job.outputRelative),
    status: 'optimized',
    before: 0,
    after: 0,
    width: null,
    height: null,
  };
  if (job.note) record.note = job.note;

  try {
    const buffer = await readFile(job.absolute);
    record.before = buffer.length;

    const meta = await inspect(buffer);
    const isGif = GIF_EXTENSIONS.has(path.extname(job.relative).toLowerCase());
    if (meta.pages > 1 && !isGif) {
      record.status = 'skipped';
      record.output = null;
      record.reason = 'animated image: only the first frame would be kept';
      return record;
    }

    const result = await transform(buffer, { ...opts, format: job.format, meta });
    record.after = result.data.length;
    record.width = result.width;
    record.height = result.height;

    if (opts.skipLarger && result.data.length >= buffer.length) {
      record.status = 'kept';
      record.after = buffer.length;
      record.width = meta.width;
      record.height = meta.height;
      record.reason = `output was not smaller (${result.data.length} bytes)`;
      if (opts.inPlace) {
        record.output = toPosix(job.relative); // original left untouched
      } else {
        record.output = toPosix(job.keptRelative);
        if (!opts.dryRun) await copyAtomic(job.absolute, path.join(outRoot, job.keptRelative));
      }
      return record;
    }

    if (!opts.dryRun) await writeAtomic(path.join(outRoot, job.outputRelative), result.data);
    return record;
  } catch (err) {
    record.status = 'failed';
    record.output = null;
    record.error = err?.message ?? String(err);
    return record;
  }
}

/**
 * Optimizes every image below `options.input` (or a single image file).
 *
 * @param {object} options raw or normalized options (see README for the list)
 * @param {{ onFile?: (record: object, done: number, total: number) => void }} [hooks]
 * @returns {Promise<object>} report with `files` and `totals`
 */
export async function optimize(options, hooks = {}) {
  const opts = normalizeOptions(options);
  const started = Date.now();

  let info;
  try {
    info = await stat(opts.input);
  } catch {
    throw new UsageError(`Input not found: ${opts.input}`);
  }
  const isFile = info.isFile();
  if (!isFile && !info.isDirectory()) throw new UsageError(`Input is not a file or folder: ${opts.input}`);

  const root = isFile ? path.dirname(opts.input) : opts.input;
  const outRoot = opts.inPlace ? root : (opts.out ?? defaultOutputDir(opts.input, isFile));
  if (!opts.inPlace && (await isSameFolder(outRoot, root))) {
    throw new UsageError('The output folder is the input folder; choose another --out or use --in-place --yes');
  }
  if (opts.background !== '#ffffff') {
    try {
      await assertValidColor(opts.background);
    } catch (err) {
      throw new UsageError(err.message);
    }
  }

  let files;
  if (isFile) {
    const ext = path.extname(opts.input).toLowerCase();
    if (!IMAGE_EXTENSIONS.has(ext) && !GIF_EXTENSIONS.has(ext)) {
      throw new UsageError(`Unsupported file type "${ext}"; expected jpg, jpeg, png, webp, avif or gif`);
    }
    files = [{ absolute: opts.input, relative: path.basename(opts.input) }];
  } else {
    const exclude = !opts.inPlace && isInside(outRoot, root) ? [outRoot] : [];
    files = await scanImages(root, { includeGif: opts.includeGif, exclude });
  }

  const jobs = planOutputs(files, opts);
  let done = 0;
  const records = await mapPool(jobs, opts.concurrency, async (job) => {
    const record = await processOne(job, opts, outRoot);
    done += 1;
    hooks.onFile?.(record, done, jobs.length);
    return record;
  });

  return buildReport(records, opts, outRoot, Date.now() - started);
}

/** Aggregates per-file records into totals. */
export function buildReport(records, opts, outRoot, durationMs) {
  const count = (status) => records.filter((r) => r.status === status).length;
  const counted = records.filter((r) => r.status === 'optimized' || r.status === 'kept');
  const before = counted.reduce((sum, r) => sum + r.before, 0);
  const after = counted.reduce((sum, r) => sum + r.after, 0);
  return {
    input: opts.input,
    output: outRoot,
    dryRun: opts.dryRun,
    inPlace: opts.inPlace,
    options: {
      format: opts.format,
      quality: opts.quality ?? null,
      maxWidth: opts.maxWidth ?? null,
      maxHeight: opts.maxHeight ?? null,
      square: opts.square ?? null,
      background: opts.background,
      strip: opts.strip,
      suffix: opts.suffix,
      skipLarger: opts.skipLarger,
      concurrency: opts.concurrency,
    },
    totals: {
      files: records.length,
      optimized: count('optimized'),
      kept: count('kept'),
      skipped: count('skipped'),
      failed: count('failed'),
      before,
      after,
      saved: before - after,
      savedPercent: before > 0 ? Math.round(((before - after) / before) * 1000) / 10 : 0,
      durationMs,
    },
    files: records,
  };
}
