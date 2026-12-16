import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { listFiles, makeImage, tempDir } from './helpers.js';

const CLI = fileURLToPath(new URL('../bin/cli.js', import.meta.url));
const run = promisify(execFile);

/** Runs the CLI and resolves with { code, stdout, stderr } whatever the exit code. */
async function cli(args) {
  try {
    const { stdout, stderr } = await run(process.execPath, [CLI, ...args]);
    return { code: 0, stdout, stderr };
  } catch (err) {
    return { code: err.code, stdout: err.stdout, stderr: err.stderr };
  }
}

async function inputFolder(t) {
  const root = await tempDir(t);
  const input = path.join(root, 'images');
  await makeImage(path.join(input, 'a.jpg'), { width: 800, height: 600, noise: true });
  await makeImage(path.join(input, 'nested', 'b.png'), { width: 400, height: 400 });
  return { root, input };
}

test('--help and --version exit 0', async () => {
  const help = await cli(['--help']);
  assert.equal(help.code, 0);
  assert.match(help.stdout, /Usage: bulk-image-optimizer <input>/);
  const version = await cli(['--version']);
  assert.equal(version.code, 0);
  assert.match(version.stdout.trim(), /^\d+\.\d+\.\d+$/);
});

test('prints per-file lines and a summary table', async (t) => {
  const { root, input } = await inputFolder(t);
  const res = await cli([input, '--format', 'webp', '--max-width', '400']);
  assert.equal(res.code, 0, res.stderr);
  assert.match(res.stdout, /ok {4}a\.jpg -> a\.webp/);
  assert.match(res.stdout, /ok {4}nested\/b\.png -> nested\/b\.webp/);
  assert.match(res.stdout, /\| Files found +\| +2 \|/);
  assert.match(res.stdout, /\| Saved +\| .+%\) \|/);
  assert.match(res.stdout, /\| Errors +\| +0 \|/);
  assert.deepEqual(await listFiles(path.join(root, 'images-optimized')), ['a.webp', 'nested/b.webp']);
});

test('--json prints only a parseable report', async (t) => {
  const { input } = await inputFolder(t);
  const res = await cli([input, '--json', '--dry-run', '-f', 'avif']);
  assert.equal(res.code, 0, res.stderr);
  const report = JSON.parse(res.stdout);
  assert.equal(report.dryRun, true);
  assert.equal(report.totals.files, 2);
  assert.deepEqual(report.files.map((f) => f.output).sort(), ['a.avif', 'nested/b.avif']);
  assert.equal(existsSync(`${input}-optimized`), false, 'dry run wrote nothing');
});

test('--quiet prints the summary only', async (t) => {
  const { input } = await inputFolder(t);
  const res = await cli([input, '--quiet', '-n']);
  assert.equal(res.code, 0);
  assert.doesNotMatch(res.stdout, /a\.jpg/);
  assert.match(res.stdout, /DRY RUN/);
});

test('exit code 1 when an image fails', async (t) => {
  const { input } = await inputFolder(t);
  await writeFile(path.join(input, 'broken.png'), 'nope');
  const res = await cli([input, '-n']);
  assert.equal(res.code, 1);
  assert.match(res.stdout, /FAIL {2}broken\.png/);
  assert.match(res.stdout, /\| Errors +\| +1 \|/);
});

test('exit code 2 for usage errors', async (t) => {
  const { input } = await inputFolder(t);
  for (const args of [
    [],
    [input, '--format', 'bmp'],
    [input, '--quality', 'high'],
    [input, '--unknown-flag'],
    [input, '--in-place'],
    [path.join(input, 'missing')],
    [input, 'second-input'],
  ]) {
    const res = await cli(args);
    assert.equal(res.code, 2, `args: ${args.join(' ')}`);
    assert.match(res.stderr, /^Error: /);
  }
});

test('--in-place --yes overwrites originals', async (t) => {
  const { input } = await inputFolder(t);
  const res = await cli([input, '--in-place', '--yes', '--max-width', '100', '--quiet']);
  assert.equal(res.code, 0, res.stderr);
  assert.deepEqual(await listFiles(input), ['a.jpg', 'nested/b.png']);
  assert.match(res.stdout, new RegExp(`Output: ${input.replace(/\\/g, '\\\\')}`));
});

test('reports when no images are found', async (t) => {
  const root = await tempDir(t);
  const empty = path.join(root, 'empty');
  await writeFile(path.join(root, 'readme.txt'), 'x');
  const res = await cli([root, '--out', empty]);
  assert.equal(res.code, 0);
  assert.match(res.stdout, /No images found/);
});
