import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatBytes } from '../src/report.js';

test('formatBytes picks the unit after rounding', () => {
  assert.equal(formatBytes(512), '512 B');
  assert.equal(formatBytes(1536), '1.5 KB');
  assert.equal(formatBytes(-2048), '-2.0 KB');
  assert.equal(formatBytes(1024 * 1024 - 1), '1.0 MB', 'just under 1 MB is not shown as 1024 KB');
  assert.equal(formatBytes(1024 * 1024 - 1024), '1023 KB');
  assert.equal(formatBytes(-(1024 * 1024 - 1)), '-1.0 MB');
});
