import assert from 'node:assert/strict';
import { test } from 'node:test';
import sharp from 'sharp';
import { fitInside, formatForExtension, inspect, transform } from '../src/pipeline.js';

const solid = (width, height, format = 'png', alpha = false) =>
  sharp({ create: { width, height, channels: alpha ? 4 : 3, background: { r: 10, g: 120, b: 200, alpha: alpha ? 0.5 : 1 } } })
    [format]()
    .toBuffer();

test('fitInside keeps aspect ratio and never enlarges', () => {
  assert.deepEqual(fitInside(4000, 3000, 2000), { width: 2000, height: 1500 });
  assert.deepEqual(fitInside(4000, 3000, undefined, 600), { width: 800, height: 600 });
  assert.deepEqual(fitInside(4000, 3000, 1000, 1000), { width: 1000, height: 750 });
  assert.deepEqual(fitInside(300, 200, 1000, 1000), { width: 300, height: 200 });
  assert.deepEqual(fitInside(300, 200), { width: 300, height: 200 });
});

test('formatForExtension maps extensions, gif becomes png', () => {
  assert.equal(formatForExtension('.JPG'), 'jpeg');
  assert.equal(formatForExtension('.jpeg'), 'jpeg');
  assert.equal(formatForExtension('.png'), 'png');
  assert.equal(formatForExtension('.webp'), 'webp');
  assert.equal(formatForExtension('.avif'), 'avif');
  assert.equal(formatForExtension('.gif'), 'png');
  assert.equal(formatForExtension('.tiff'), null);
});

test('transform resizes inside max bounds', async () => {
  const src = await solid(1200, 800);
  const r = await transform(src, { format: 'png', maxWidth: 600, maxHeight: 600 });
  assert.equal(r.width, 600);
  assert.equal(r.height, 400);
  const m = await sharp(r.data).metadata();
  assert.equal(m.width, 600);
  assert.equal(m.height, 400);
});

test('transform does not upscale small images', async () => {
  const src = await solid(120, 90);
  const r = await transform(src, { format: 'webp', maxWidth: 2000, maxHeight: 2000 });
  assert.equal(r.width, 120);
  assert.equal(r.height, 90);
});

test('transform converts formats', async () => {
  const src = await solid(64, 64, 'jpeg');
  for (const [format, expected] of [['webp', 'webp'], ['avif', 'heif'], ['png', 'png'], ['jpeg', 'jpeg']]) {
    const r = await transform(src, { format });
    assert.equal((await sharp(r.data).metadata()).format, expected, format);
  }
});

test('transform flattens transparency onto the background for JPEG', async () => {
  const src = await sharp({ create: { width: 10, height: 10, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .png()
    .toBuffer();
  const r = await transform(src, { format: 'jpeg', background: '#00ff00' });
  const { data } = await sharp(r.data).raw().toBuffer({ resolveWithObject: true });
  assert.ok(data[0] < 30 && data[1] > 220 && data[2] < 30, `expected green, got ${[...data.subarray(0, 3)]}`);
});

test('transform applies EXIF orientation before stripping metadata', async () => {
  const src = await sharp({ create: { width: 200, height: 100, channels: 3, background: 'red' } })
    .jpeg()
    .withMetadata({ orientation: 6 })
    .toBuffer();
  const info = await inspect(src);
  assert.deepEqual([info.width, info.height], [100, 200], 'inspect reports oriented size');

  const r = await transform(src, { format: 'jpeg' });
  const m = await sharp(r.data).metadata();
  assert.deepEqual([m.width, m.height], [100, 200]);
  assert.equal(m.orientation, undefined);
  assert.equal(m.exif, undefined);
});

test('transform keeps metadata with strip: false', async () => {
  const src = await sharp({ create: { width: 20, height: 10, channels: 3, background: 'red' } })
    .jpeg()
    .withMetadata({ orientation: 6 })
    .toBuffer();
  const r = await transform(src, { format: 'jpeg', strip: false });
  const m = await sharp(r.data).metadata();
  assert.ok(m.exif, 'EXIF kept');
  assert.equal(m.orientation, 1, 'orientation reset because pixels are already rotated');
  assert.deepEqual([m.width, m.height], [10, 20]);
});

test('square canvas pads a landscape image without distortion', async () => {
  const src = await sharp({ create: { width: 400, height: 200, channels: 3, background: { r: 255, g: 0, b: 0 } } })
    .png()
    .toBuffer();
  const r = await transform(src, { format: 'png', square: 300, background: '#ffffff' });
  assert.deepEqual([r.width, r.height], [300, 300]);
  const { data } = await sharp(r.data).raw().toBuffer({ resolveWithObject: true });
  const at = (x, y) => [...data.subarray((y * 300 + x) * 3, (y * 300 + x) * 3 + 3)];
  assert.deepEqual(at(150, 10), [255, 255, 255], 'top padding is background');
  assert.deepEqual(at(150, 150), [255, 0, 0], 'centre is the product');
  assert.deepEqual(at(150, 290), [255, 255, 255], 'bottom padding is background');
});

test('square canvas does not upscale a small image', async () => {
  const src = await sharp({ create: { width: 100, height: 50, channels: 3, background: { r: 255, g: 0, b: 0 } } })
    .png()
    .toBuffer();
  const r = await transform(src, { format: 'png', square: 300, background: '#000000' });
  assert.deepEqual([r.width, r.height], [300, 300]);
  const { data } = await sharp(r.data).raw().toBuffer({ resolveWithObject: true });
  const at = (x, y) => [...data.subarray((y * 300 + x) * 3, (y * 300 + x) * 3 + 3)];
  assert.deepEqual(at(150, 150), [255, 0, 0]);
  assert.deepEqual(at(60, 150), [0, 0, 0], 'left of the 100px-wide product is padding');
  assert.deepEqual(at(150, 110), [0, 0, 0], 'above the 50px-tall product is padding');
});

test('square canvas can be transparent for PNG/WebP', async () => {
  const src = await solid(100, 50);
  const r = await transform(src, { format: 'webp', square: 120, background: 'transparent' });
  const m = await sharp(r.data).metadata();
  assert.equal(m.hasAlpha, true);
});
