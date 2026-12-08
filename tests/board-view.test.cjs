const test = require('node:test');
const assert = require('node:assert/strict');
const { stripVTControlCharacters } = require('node:util');
const { frame } = require('../plugins/superagent/distribution/lib/board-view.cjs');

function ticket(id, status, extra = {}) {
  return { id, title: 'Feature ' + id, status, turns: 0, role: '', wait: [], alerts: [], ...extra };
}

test('board prioritizes actionable work and counts completed and excluded tickets separately', () => {
  const rows = [
    ticket('001', 'done'), ticket('002', 'excluded'),
    ticket('003', 'built', { role: 'tester', started: new Date(0).toISOString(), turns: 1 }),
    ticket('004', 'waiting', { wait: ['003'] }),
    ticket('005', 'blocked', { alerts: ['quiet 10m'] }), ticket('006', 'merging')
  ];
  const view = frame(rows, { name: 'demo', now: 120000 }).text;
  assert.match(view, /1\/5 complete +· +1 excluded/);
  assert.ok(view.indexOf('#005') < view.indexOf('In flight'));
  assert.match(view, /In flight +2/);
  assert.match(view, /tester · built · 2m elapsed · 1 turn/);
  assert.match(view, /needs #003/);
  assert.match(view, /! quiet 10m/);
  assert.equal(stripVTControlCharacters(view), view);
});

test('narrow watch frames wrap content, scroll to the end, and retain all ticket details', () => {
  const rows = [ticket('012', 'changes', { title: 'Review the settings for the galaxy map',
    alerts: ['Check a-very-long-path-to-a-file and retry\x1b[2J'] })];
  const options = { name: 'first-playable', width: 28, height: 10, live: true };
  const plain = frame(rows, { ...options, height: undefined }).text;
  assert.doesNotMatch(plain, /\x1b/);
  assert.ok(plain.split('\n').every(s => [...s].length < options.width));
  const top = frame(rows, options);
  const end = frame(rows, { ...options, offset: 999, color: true });
  assert.equal(top.offset, 0);
  assert.ok(end.offset > 0);
  assert.ok(end.text.split('\n').length <= options.height);
  assert.match(stripVTControlCharacters(end.text), /retry/);
  assert.equal(frame(rows, { ...options, offset: end.offset }).text, stripVTControlCharacters(end.text));
});
