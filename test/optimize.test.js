import assert from 'node:assert/strict';
import { readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';
import { optimize, planOutputs } from '../src/optimize.js';
import { UsageError } from '../src/options.js';
import { listFiles, makeImage, meta, tempDir } from './helpers.js';

async function fixture(t) {
  const root = await tempDir(t);
  const input = path.join(root, 'photos');
  await makeImage(path.join(input, 'hero.jpg'), { width: 1600, height: 1200, noise: true });
  await makeImage(path.join(input, 'products', 'shirt.png'), { width: 900, height: 1200 });
  await makeImage(path.join(input, 'products', 'mugs', 'mug.webp'), { width: 300, height: 200 });
  await makeImage(path.join(input, 'blog', '2026', 'cover.JPG'), { width: 2400, height: 1000 });
  await writeFile(path.join(input, 'notes.txt'), 'not an image');
  return { root, input };
}

test('mirrors the folder structure into the default output folder', async (t) => {
  const { root, input } = await fixture(t);
  const report = await optimize({ input });

  assert.equal(report.output, `${input}-optimized`);
  assert.deepEqual(await listFiles(path.join(root, 'photos-optimized')), [
    'blog/2026/cover.JPG',
    'hero.jpg',
    'products/mugs/mug.webp',
    'products/shirt.png',
  ]);
  assert.equal(report.totals.files, 4);
  assert.equal(report.totals.optimized, 4);
  assert.equal(report.totals.failed, 0);
});

test('never modifies the originals', async (t) => {
  const { input } = await fixture(t);
  const file = path.join(input, 'hero.jpg');
  const before = await readFile(file);
  const mtime = (await stat(file)).mtimeMs;
  await optimize({ input, format: 'webp', maxWidth: 500 });
  assert.deepEqual(await readFile(file), before);
  assert.equal((await stat(file)).mtimeMs, mtime);
});

test('converts formats and changes extensions', async (t) => {
  const { input } = await fixture(t);
  const out = path.join(input, '..', 'webp');
  const report = await optimize({ input, out, format: 'webp' });
  assert.deepEqual(await listFiles(out), [
    'blog/2026/cover.webp',
    'hero.webp',
    'products/mugs/mug.webp',
    'products/shirt.webp',
  ]);
  for (const f of report.files) {
    assert.equal((await meta(path.join(out, f.output))).format, 'webp');
  }
});

test('respects max width and height and never upscales', async (t) => {
  const { input } = await fixture(t);
  const out = path.join(input, '..', 'sized');
  await optimize({ input, out, maxWidth: 1000, maxHeight: 1000 });

  const size = async (rel) => {
    const m = await meta(path.join(out, rel));
    return [m.width, m.height];
  };
  assert.deepEqual(await size('hero.jpg'), [1000, 750]);
  assert.deepEqual(await size('products/shirt.png'), [750, 1000]);
  assert.deepEqual(await size('blog/2026/cover.JPG'), [1000, 417]);
  assert.deepEqual(await size('products/mugs/mug.webp'), [300, 200], 'small image is not enlarged');
});

test('dry run writes nothing but still reports estimated sizes', async (t) => {
  const { root, input } = await fixture(t);
  const report = await optimize({ input, format: 'avif', dryRun: true });
  assert.equal(report.dryRun, true);
  assert.equal(report.totals.optimized, 4);
  assert.ok(report.totals.after > 0);
  assert.deepEqual(await listFiles(root), [
    'photos/blog/2026/cover.JPG',
    'photos/hero.jpg',
    'photos/notes.txt',
    'photos/products/mugs/mug.webp',
    'photos/products/shirt.png',
  ]);
});

test('skip-larger keeps the original bytes when the result is bigger', async (t) => {
  const root = await tempDir(t);
  const input = path.join(root, 'in');
  // Noise saved at low quality, then re-encoded at quality 100: always larger.
  const src = await makeImage(path.join(input, 'noisy.jpg'), { width: 400, height: 400, noise: true, quality: 20 });
  const out = path.join(root, 'out');

  const report = await optimize({ input, out, quality: 100, skipLarger: true });
  const [rec] = report.files;
  assert.equal(rec.status, 'kept');
  assert.equal(rec.after, rec.before);
  assert.deepEqual(await readFile(path.join(out, 'noisy.jpg')), await readFile(src));
  assert.equal(report.totals.kept, 1);
  assert.equal(report.totals.saved, 0);

  // Without the flag the bigger file is written.
  const out2 = path.join(root, 'out2');
  const report2 = await optimize({ input, out: out2, quality: 100 });
  assert.equal(report2.files[0].status, 'optimized');
  assert.ok((await stat(path.join(out2, 'noisy.jpg'))).size > (await stat(src)).size);
});

test('skip-larger with a format change copies the original under its own extension', async (t) => {
  const root = await tempDir(t);
  const input = path.join(root, 'in');
  await makeImage(path.join(input, 'noisy.jpg'), { width: 300, height: 300, noise: true, quality: 15 });
  const out = path.join(root, 'out');
  const report = await optimize({ input, out, format: 'png', skipLarger: true });
  assert.equal(report.files[0].status, 'kept');
  assert.equal(report.files[0].output, 'noisy.jpg');
  assert.deepEqual(await listFiles(out), ['noisy.jpg']);
});

test('skip-larger never copies a kept original over the output of another file', async (t) => {
  const root = await tempDir(t);
  const input = path.join(root, 'in');
  await makeImage(path.join(input, 'logo.jpg'), { width: 300, height: 300, noise: true, quality: 95 });
  const kept = await makeImage(path.join(input, 'logo.webp'), { width: 200, height: 200, noise: true, quality: 5 });
  const out = path.join(root, 'out');
  const report = await optimize({ input, out, format: 'webp', skipLarger: true });

  assert.deepEqual(
    report.files.map((f) => [f.source, f.status, f.output]),
    [
      ['logo.jpg', 'optimized', 'logo.webp'],
      ['logo.webp', 'kept', 'logo-webp.webp'],
    ],
  );
  assert.deepEqual(await listFiles(out), ['logo-webp.webp', 'logo.webp']);
  assert.equal((await meta(path.join(out, 'logo.webp'))).width, 300);
  assert.deepEqual(await readFile(path.join(out, 'logo-webp.webp')), await readFile(kept));
});

test('suffix is added before the extension', async (t) => {
  const { input } = await fixture(t);
  const out = path.join(input, '..', 'suffixed');
  await optimize({ input, out, format: 'webp', suffix: '-web' });
  assert.ok((await listFiles(out)).includes('products/shirt-web.webp'));
});

test('a single file can be the input', async (t) => {
  const { input } = await fixture(t);
  const report = await optimize({ input: path.join(input, 'products', 'shirt.png'), format: 'jpeg' });
  assert.equal(report.output, path.join(input, 'products', 'optimized'));
  assert.deepEqual(await listFiles(report.output), ['shirt.jpg']);
});

test('an output folder inside the input is not re-processed', async (t) => {
  const { input } = await fixture(t);
  const out = path.join(input, 'web');
  await optimize({ input, out, format: 'webp' });
  const second = await optimize({ input, out, format: 'webp' });
  assert.equal(second.totals.files, 4, 'files in the output folder are not picked up');
});

test('broken images are reported as failures without stopping the run', async (t) => {
  const { input } = await fixture(t);
  await writeFile(path.join(input, 'broken.jpg'), 'definitely not a jpeg');
  const report = await optimize({ input, format: 'webp' });
  assert.equal(report.totals.failed, 1);
  assert.equal(report.totals.optimized, 4);
  const failed = report.files.find((f) => f.status === 'failed');
  assert.equal(failed.source, 'broken.jpg');
  assert.match(failed.error, /unsupported image format/i);
});

test('gifs are ignored unless include-gif is set, then written as the first frame', async (t) => {
  const root = await tempDir(t);
  const input = path.join(root, 'in');
  await makeImage(path.join(input, 'banner.gif'), { width: 120, height: 60 });
  await makeImage(path.join(input, 'photo.jpg'), { width: 120, height: 60 });

  const without = await optimize({ input, dryRun: true });
  assert.deepEqual(without.files.map((f) => f.source), ['photo.jpg']);

  const out = path.join(root, 'out');
  const withGif = await optimize({ input, out, includeGif: true });
  assert.deepEqual(await listFiles(out), ['banner.png', 'photo.jpg']);
  assert.equal(withGif.totals.optimized, 2);
});

test('name clashes after conversion are resolved deterministically', async (t) => {
  const root = await tempDir(t);
  const input = path.join(root, 'in');
  await makeImage(path.join(input, 'logo.jpg'), { width: 50, height: 50 });
  await makeImage(path.join(input, 'logo.png'), { width: 50, height: 50 });
  const out = path.join(root, 'out');
  const report = await optimize({ input, out, format: 'webp' });
  assert.deepEqual(await listFiles(out), ['logo-png.webp', 'logo.webp']);
  assert.match(report.files[1].note, /clash/);
});

test('planOutputs keeps the original extension spelling for format original', () => {
  const plan = planOutputs(
    [
      { absolute: '/x/A.JPEG', relative: 'A.JPEG' },
      { absolute: '/x/b.Png', relative: path.join('sub', 'b.Png') },
    ],
    { format: 'original', suffix: '' },
  );
  assert.equal(plan[0].outputRelative, 'A.JPEG');
  assert.equal(plan[0].format, 'jpeg');
  assert.equal(plan[1].outputRelative, path.join('sub', 'b.Png'));
});

test('planOutputs never maps two sources to the same output, even after renaming', () => {
  const plan = planOutputs(
    [
      { absolute: '/x/logo-png.webp', relative: 'logo-png.webp' },
      { absolute: '/x/logo.jpg', relative: 'logo.jpg' },
      { absolute: '/x/logo.png', relative: 'logo.png' },
      { absolute: '/x/a.JPG', relative: 'a.JPG' },
      { absolute: '/x/a.Jpg', relative: 'a.Jpg' },
      { absolute: '/x/a.jpg', relative: 'a.jpg' },
    ],
    { format: 'webp', suffix: '' },
  );
  assert.deepEqual(
    plan.map((p) => p.outputRelative),
    ['logo-png.webp', 'logo.webp', 'logo-png-2.webp', 'a.webp', 'a-jpg.webp', 'a-jpg-2.webp'],
  );
  const lower = plan.map((p) => p.outputRelative.toLowerCase());
  assert.equal(new Set(lower).size, lower.length);
});

test('in-place requires confirmation and overwrites same-name files', async (t) => {
  const root = await tempDir(t);
  const input = path.join(root, 'in');
  const file = await makeImage(path.join(input, 'big.png'), { width: 1200, height: 800 });

  await assert.rejects(optimize({ input, inPlace: true }), UsageError);

  const report = await optimize({ input, inPlace: true, yes: true, maxWidth: 300 });
  assert.equal(report.output, input);
  assert.deepEqual(await listFiles(input), ['big.png']);
  assert.equal((await meta(file)).width, 300);
});

test('in-place with a format change writes a sibling and keeps the original', async (t) => {
  const root = await tempDir(t);
  const input = path.join(root, 'in');
  await makeImage(path.join(input, 'a.png'), { width: 100, height: 100 });
  await optimize({ input, inPlace: true, yes: true, format: 'webp' });
  assert.deepEqual(await listFiles(input), ['a.png', 'a.webp']);
});

test('in-place never replaces a different source image with a converted one', async (t) => {
  const root = await tempDir(t);
  const input = path.join(root, 'in');
  await makeImage(path.join(input, 'logo.jpg'), { width: 300, height: 300, noise: true });
  await makeImage(path.join(input, 'logo.webp'), { width: 200, height: 200, noise: true });
  const report = await optimize({ input, inPlace: true, yes: true, format: 'webp' });

  assert.deepEqual(
    report.files.map((f) => [f.source, f.output, f.note]),
    [
      ['logo.jpg', 'logo-jpg.webp', 'renamed to avoid a name clash with logo.webp'],
      ['logo.webp', 'logo.webp', undefined],
    ],
  );
  assert.deepEqual(await listFiles(input), ['logo-jpg.webp', 'logo.jpg', 'logo.webp']);
  assert.equal((await meta(path.join(input, 'logo.webp'))).width, 200);
  assert.equal((await meta(path.join(input, 'logo-jpg.webp'))).width, 300);
});

test('planOutputs overwrites each file with itself in place, also when names differ only in case', () => {
  const files = ['a.JPG', 'a.jpg'].map((relative) => ({ absolute: `/x/${relative}`, relative }));
  const plan = planOutputs(files, { format: 'original', suffix: '', inPlace: true });
  assert.deepEqual(plan.map((p) => p.outputRelative), ['a.JPG', 'a.jpg']);
});

test('usage errors are raised for bad input', async (t) => {
  const root = await tempDir(t);
  await assert.rejects(optimize({ input: path.join(root, 'missing') }), /Input not found/);
  await assert.rejects(optimize({ input: root, format: 'tiff' }), /--format/);
  await assert.rejects(optimize({ input: root, quality: '0' }), /--quality/);
  await assert.rejects(optimize({ input: root, square: 500, maxWidth: 100 }), /--square/);
  await assert.rejects(optimize({ input: root, out: root }), /output folder is the input folder/);
  await assert.rejects(optimize({ input: root, square: 100, background: 'not-a-colour' }), /background/);
});

test('an --out that is another name for the input folder is refused', async (t) => {
  const { symlink, readFile } = await import('node:fs/promises');
  const root = await tempDir(t);
  const input = path.join(root, 'photos');
  const source = await makeImage(path.join(input, 'a.jpg'), { width: 40, height: 40, noise: true });
  const original = await readFile(source);
  // A junction needs no extra rights on Windows; elsewhere the type is ignored.
  const alias = path.join(root, 'alias');
  await symlink(input, alias, 'junction');

  const refused = /output folder is the input folder/;
  await assert.rejects(optimize({ input, out: alias, quality: 10 }), refused);
  await assert.rejects(optimize({ input: source, out: alias, quality: 10 }), refused);
  assert.deepEqual(await readFile(source), original, 'the original is untouched');
});

test('an empty folder produces an empty report', async (t) => {
  const root = await tempDir(t);
  const report = await optimize({ input: root, out: path.join(root, '..', `${path.basename(root)}-o`) });
  assert.equal(report.totals.files, 0);
  assert.equal(report.totals.savedPercent, 0);
});

test('animated WebP files are skipped instead of losing frames', async (t) => {
  const { default: sharp } = await import('sharp');
  const root = await tempDir(t);
  const input = path.join(root, 'in');
  const frame = (background) => sharp({ create: { width: 20, height: 20, channels: 3, background } }).png().toBuffer();
  const animated = await sharp([await frame('red'), await frame('blue')], { join: { animated: true } })
    .webp()
    .toBuffer();
  await makeImage(path.join(input, 'still.webp'), { width: 20, height: 20 });
  await writeFile(path.join(input, 'spinner.webp'), animated);

  const out = path.join(root, 'out');
  const report = await optimize({ input, out });
  const spinner = report.files.find((f) => f.source === 'spinner.webp');
  assert.equal(spinner.status, 'skipped');
  assert.match(spinner.reason, /animated/);
  assert.equal(report.totals.skipped, 1);
  assert.deepEqual(await listFiles(out), ['still.webp']);
});
