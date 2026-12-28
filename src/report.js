/** Human-readable byte size: 1536 -> "1.5 KB". */
export function formatBytes(bytes) {
  if (!Number.isFinite(bytes)) return '-';
  const sign = bytes < 0 ? '-' : '';
  let n = Math.abs(bytes);
  const units = ['B', 'KB', 'MB', 'GB'];
  let i = 0;
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024;
    i += 1;
  }
  // 1023.6 KB would print as 1024 KB: move up to the next unit instead.
  if (i > 0 && i < units.length - 1 && Number(n.toFixed(n >= 100 ? 0 : 1)) >= 1024) {
    n /= 1024;
    i += 1;
  }
  return `${sign}${i === 0 ? n : n.toFixed(n >= 100 ? 0 : 1)} ${units[i]}`;
}

/** Percentage change from before to after, as a signed string: "-84.8%". */
export function formatChange(before, after) {
  if (!before) return '';
  const pct = ((after - before) / before) * 100;
  return `${pct > 0 ? '+' : ''}${pct.toFixed(1)}%`;
}

export function formatDuration(ms) {
  return ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(1)}s`;
}

const LABEL = { optimized: 'ok  ', kept: 'kept', skipped: 'skip', failed: 'FAIL' };

/** One progress line for a processed file. */
export function formatFileLine(record) {
  const label = LABEL[record.status] ?? record.status;
  switch (record.status) {
    case 'optimized': {
      const target = record.output && record.output !== record.source ? ` -> ${record.output}` : '';
      const sizes = `${formatBytes(record.before)} -> ${formatBytes(record.after)} (${formatChange(record.before, record.after)})`;
      const note = record.note ? `  [${record.note}]` : '';
      return `  ${label}  ${record.source}${target}  ${sizes}${note}`;
    }
    case 'kept':
      return `  ${label}  ${record.source}  ${formatBytes(record.before)}, original kept: ${record.reason}`;
    case 'skipped':
      return `  ${label}  ${record.source}  ${record.reason}`;
    case 'failed':
      return `  ${label}  ${record.source}  ${record.error}`;
    default:
      return `  ${label}  ${record.source}`;
  }
}

/** Short description of the transform, for the header. */
export function describeOptions(o) {
  const parts = [o.format === 'original' ? 'keep format' : `to ${o.format}`];
  if (o.quality) parts.push(`quality ${o.quality}`);
  if (o.square) parts.push(`${o.square}x${o.square} square on ${o.background}`);
  if (o.maxWidth && o.maxHeight) parts.push(`fit ${o.maxWidth}x${o.maxHeight}`);
  else if (o.maxWidth) parts.push(`max ${o.maxWidth}px wide`);
  else if (o.maxHeight) parts.push(`max ${o.maxHeight}px tall`);
  parts.push(o.strip ? 'strip metadata' : 'keep metadata');
  if (o.suffix) parts.push(`suffix "${o.suffix}"`);
  if (o.skipLarger) parts.push('skip larger');
  return parts.join(', ');
}

/** Renders a two-column bordered table. */
export function renderTable(rows) {
  const w0 = Math.max(...rows.map((r) => r[0].length));
  const w1 = Math.max(...rows.map((r) => r[1].length));
  const line = `  +${'-'.repeat(w0 + 2)}+${'-'.repeat(w1 + 2)}+`;
  const body = rows.map(([k, v]) => `  | ${k.padEnd(w0)} | ${v.padStart(w1)} |`);
  return [line, ...body, line].join('\n');
}

/** Summary table shown at the end of a run. */
export function formatSummary(report) {
  const t = report.totals;
  const rows = [
    ['Files found', String(t.files)],
    [report.dryRun ? 'Would optimize' : 'Optimized', String(t.optimized)],
    ['Kept original', String(t.kept)],
    ['Skipped', String(t.skipped)],
    ['Errors', String(t.failed)],
    ['Size before', formatBytes(t.before)],
    ['Size after', formatBytes(t.after)],
    ['Saved', `${formatBytes(t.saved)} (${t.savedPercent}%)`],
    ['Time', formatDuration(t.durationMs)],
  ];
  return renderTable(rows);
}
