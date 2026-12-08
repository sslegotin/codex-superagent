'use strict';
const { stripVTControlCharacters } = require('node:util');
const readline = require('node:readline');

const lanes = [
  ['attention', '!', 'Needs attention', 203],
  ['active', '◉', 'In flight', 80],
  ['queue', '◇', 'Up next', 222],
  ['waiting', '┄', 'Waiting', 109],
  ['done', '✓', 'Completed', 114],
  ['excluded', '–', 'Excluded', 245]
];
const needsAttention = new Set(['interrupted', 'regression', 'changes', 'blocked', 'conflict']);
function lane(row) {
  if (['done', 'excluded'].includes(row.status)) return row.status;
  if (row.alerts.length || needsAttention.has(row.status)) return 'attention';
  if (row.role || row.status === 'merging') return 'active';
  return row.status === 'waiting' ? 'waiting' : 'queue';
}

function clean(text) {
  return stripVTControlCharacters(String(text)).replace(/[\x00-\x1f\x7f-\x9f]+/g, ' ').trim();
}

const segments = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
function cellWidth(char) {
  return /[\p{Script=Han}\p{Script=Hangul}\p{Script=Hiragana}\p{Script=Katakana}\p{Emoji_Presentation}\uFF01-\uFF60\uFE0F]/u.test(char) ? 2 : 1;
}

// Keep long titles and findings readable in a narrow viewport, including hard-wrapped paths.
function wrap(value, width) {
  const lines = [];
  let line = '', used = 0;
  for (const { segment } of segments.segment(clean(value))) {
    const size = cellWidth(segment);
    if (used + size > width) {
      const space = line.lastIndexOf(' ');
      if (space > 0 && segment !== ' ') {
        lines.push(line.slice(0, space));
        line = line.slice(space + 1);
        used = Array.from(segments.segment(line), (s) => cellWidth(s.segment)).reduce((a, b) => a + b, 0);
      } else {
        lines.push(line.trimEnd());
        line = '';
        used = 0;
      }
    }
    if (segment === ' ' && !line) continue;
    line += segment;
    used += size;
  }
  if (line) lines.push(line);
  return lines;
}

function frame(rows, { name = '', width = 90, height, offset = 0, color = false, now = Date.now(), live = false } = {}) {
  const paint = (n, s) => color ? '\x1b[38;5;' + n + 'm' + s + '\x1b[0m' : s;
  const buckets = new Map(lanes.map(([key]) => [key, []]));
  for (const row of rows) buckets.get(lane(row)).push(row);
  width = Math.max(12, width - 1);
  const done = buckets.get('done').length;
  const excluded = buckets.get('excluded').length;
  const total = rows.length - excluded;
  const meter = Math.min(30, Math.max(6, width - 22));
  const filled = total ? Math.floor(meter * done / total) : 0;
  const pulse = live ? ['◐', '◓', '◑', '◒'][Math.floor(now / 3000) % 4] : '◉';
  const summary = [done + '/' + total + ' complete'];
  if (excluded) summary.push(excluded + ' excluded');
  const working = rows.filter(r => r.role || r.status === 'merging').length;
  if (working) summary.push(working + ' working');
  const alerts = buckets.get('attention').length;
  if (alerts) summary.push(alerts + ' need attention');
  const heading = [
    ...wrap('▂▄▆  SUPERAGENT   /   ' + (live ? 'LIVE' : 'BATCH'), width).map(s => paint(80, s)),
    ...wrap(name, width),
    paint(114, '▰'.repeat(filled)) + paint(243, '▱'.repeat(meter - filled)),
    ...wrap(summary.join('   ·   '), width)
  ];
  const body = [];
  for (const [key, mark, label, tone] of lanes) {
    const tickets = buckets.get(key);
    if (!tickets.length) continue;
    const heading = (key === 'active' ? pulse : mark) + '  ' + label + '   ' + tickets.length;
    const rule = '─'.repeat(Math.max(0, Math.min(width, 68) - heading.length - 2));
    body.push('', ...wrap(heading, width).map(s => paint(tone, s)));
    if (rule) body[body.length - 1] += paint(240, '  ' + rule);
    for (const r of tickets) {
      const prefix = '  #' + r.id + '  ';
      const chunks = wrap(r.title, Math.max(2, width - prefix.length));
      body.push(paint(tone, prefix) + (chunks.shift() || ''), ...chunks.map(s => ' '.repeat(prefix.length) + s));
      const elapsed = r.started && Math.max(0, Math.floor((now - Date.parse(r.started)) / 60000));
      const details = [r.role, r.status];
      if (Number.isFinite(elapsed)) details.push(elapsed ? elapsed + 'm elapsed' : '<1m elapsed');
      if (r.turns) details.push(r.turns + (r.turns === 1 ? ' turn' : ' turns'));
      if (r.wait.length) details.push('needs ' + r.wait.map(id => '#' + id).join(', '));
      for (const line of wrap(details.filter(Boolean).join(' · '), width - 4)) body.push(paint(248, '    ' + line));
      for (const alert of r.alerts)
        for (const line of wrap('! ' + alert, width - 4)) body.push(paint(203, '    ' + line));
    }
  }
  if (!rows.length) body.push('', 'No tickets');
  if (!height) return { text: [...heading, ...body].join('\n'), offset: 0 };
  const header = heading.slice(0, Math.max(0, height - 3));
  const room = Math.max(1, height - header.length - 1);
  const start = Math.min(Math.max(0, offset), Math.max(0, body.length - room));
  const footer = body.length > room
    ? (start + 1) + '–' + Math.min(start + room, body.length) + '/' + body.length + '   ↑↓ scroll   q quit'
    : 'q quit';
  return { text: [...header, ...body.slice(start, start + room), paint(248, wrap(footer, width)[0])].join('\n'), offset: start };
}

function watchBoard(draw, input = process.stdin, output = process.stdout) {
  const interactive = Boolean(input.isTTY && output.isTTY && process.env.TERM !== 'dumb');
  if (!interactive) {
    const print = () => output.write(draw({ live: true }).text + '\n');
    print();
    setInterval(print, 3000);
    return;
  }
  let offset = 0;
  const wasRaw = input.isRaw;
  const refresh = () => {
    const view = draw({ live: true, height: output.rows || 24, offset });
    offset = view.offset;
    output.write('\x1b[H' + view.text.replaceAll('\n', '\x1b[K\n') + '\x1b[K\x1b[J');
  };
  let timer;
  const restore = () => {
    clearInterval(timer);
    input.off('keypress', keypress);
    output.off('resize', refresh);
    input.setRawMode(Boolean(wasRaw));
    input.pause();
    output.write('\x1b[?25h\x1b[?1049l');
    process.off('exit', restore);
    process.off('SIGTERM', restore);
    process.off('SIGINT', restore);
  };

  function keypress(_, key) {
    if (key?.name === 'q' || (key?.ctrl && key.name === 'c')) return restore();
    const page = Math.max(1, output.rows - 5);
    const step = { up: -1, k: -1, down: 1, j: 1, pageup: -page, pagedown: page }[key?.name];
    if (typeof step === 'number') {
      offset += step;
      refresh();
    }
  }
  process.once('exit', restore);
  process.once('SIGTERM', restore);
  process.once('SIGINT', restore);
  output.write('\x1b[?1049h\x1b[?25l');
  readline.emitKeypressEvents(input);
  input.setRawMode(true);
  input.on('keypress', keypress);
  input.resume();
  output.on('resize', refresh);
  refresh();
  timer = setInterval(refresh, 3000);
}
module.exports = { frame, watchBoard };
