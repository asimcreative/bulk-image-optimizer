import { mkdir, mkdtemp, readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';

/** Creates a fresh temp folder and returns its path plus a cleanup function. */
export async function tempDir(t) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'bio-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

/**
 * Writes a generated image to `file`.
 * @param {string} file
 * @param {object} o
 * @param {number} o.width
 * @param {number} o.height
 * @param {'jpeg'|'png'|'webp'|'avif'|'gif'} [o.format] defaults to the file extension
 * @param {object|string} [o.color] solid background
 * @param {boolean} [o.noise] gaussian noise instead of a solid colour (compresses badly)
 * @param {number} [o.quality]
 * @param {number} [o.orientation] EXIF orientation tag to embed
 * @param {boolean} [o.alpha]
 */
export async function makeImage(file, o) {
  await mkdir(path.dirname(file), { recursive: true });
  const channels = o.alpha ? 4 : 3;
  const create = o.noise
    ? { width: o.width, height: o.height, channels, noise: { type: 'gaussian', mean: 128, sigma: 40 } }
    : { width: o.width, height: o.height, channels, background: o.color ?? { r: 200, g: 30, b: 30, alpha: 1 } };
  let img = sharp({ create });
  const format = o.format ?? path.extname(file).slice(1).toLowerCase().replace('jpg', 'jpeg');
  img = img[format]({ quality: o.quality ?? 90 });
  if (o.orientation) img = img.withMetadata({ orientation: o.orientation });
  await img.toFile(file);
  return file;
}

/** Lists every file below `dir` as forward-slash relative paths, sorted. */
export async function listFiles(dir) {
  const out = [];
  async function walk(d) {
    let entries;
    try {
      entries = await readdir(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const full = path.join(d, e.name);
      if (e.isDirectory()) await walk(full);
      else out.push(path.relative(dir, full).split(path.sep).join('/'));
    }
  }
  await walk(dir);
  return out.sort();
}

export const meta = (file) => sharp(file).metadata();

/** RGB of the pixel at (x, y). */
export async function pixel(file, x, y) {
  const { data, info } = await sharp(file).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const i = (y * info.width + x) * info.channels;
  return [data[i], data[i + 1], data[i + 2]];
}
