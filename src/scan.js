import { readdir, stat } from 'node:fs/promises';
import path from 'node:path';

/** Extensions processed by default (lower case, with the dot). */
export const IMAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.avif']);

/** GIFs are opt-in because only the first frame is kept. */
export const GIF_EXTENSIONS = new Set(['.gif']);

/**
 * Returns true when `child` is the same path as `parent` or lives inside it.
 * Both paths must be absolute.
 */
export function isInside(child, parent) {
  const rel = path.relative(parent, child);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/**
 * Recursively collects image files below `root`.
 *
 * - Hidden files and folders (dot-prefixed) and node_modules are skipped.
 * - Any folder listed in `exclude` (absolute paths) is skipped, which keeps
 *   an output folder placed inside the input folder from being re-processed.
 * - Results are sorted so runs are deterministic.
 *
 * @param {string} root absolute path of a folder
 * @param {{ includeGif?: boolean, exclude?: string[] }} [opts]
 * @returns {Promise<Array<{ absolute: string, relative: string }>>}
 */
export async function scanImages(root, opts = {}) {
  const exclude = (opts.exclude ?? []).map((p) => path.resolve(p));
  const allowed = new Set(IMAGE_EXTENSIONS);
  if (opts.includeGif) for (const ext of GIF_EXTENSIONS) allowed.add(ext);

  const found = [];

  async function walk(dir) {
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch (err) {
      if (dir === root) throw err;
      return; // unreadable sub-folder: skip it rather than abort the run
    }
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

    for (const entry of entries) {
      if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
      const full = path.join(dir, entry.name);

      if (entry.isDirectory()) {
        if (exclude.some((ex) => isInside(full, ex))) continue;
        await walk(full);
      } else if (entry.isFile()) {
        if (allowed.has(path.extname(entry.name).toLowerCase())) {
          found.push({ absolute: full, relative: path.relative(root, full) });
        }
      }
    }
  }

  const info = await stat(root);
  if (!info.isDirectory()) {
    throw new Error(`Not a directory: ${root}`);
  }
  await walk(root);
  return found;
}
