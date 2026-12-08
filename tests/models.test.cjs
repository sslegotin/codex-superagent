const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { project } = require('./project.cjs');
const { write, commit } = require('./helpers.cjs');
const { validateModels } = require('../plugins/superagent/distribution/lib/models.cjs');
const { start, prepare, transaction } = require('../plugins/superagent/distribution/lib/jobs.cjs');
const cli = path.resolve(__dirname, '../plugins/superagent/distribution/scripts/superagent.cjs');

test('model map rejects invalid roles and values and accepts old configurations', () => {
  for (const value of [undefined, {}, { reviewer: 'provider/model-v2' }]) validateModels(value);
  for (const value of [null, [], { typo: 'model' }, { worker: '' }, { tester: 1 }, { router: '--flag' }])
    assert.throws(() => validateModels(value));
});

test('CLI routes configured models to Codex on launch, resume, team and watchdog turns', (t) => {
  const { cwd } = project(t, ['solo', 'team']);
  const config = JSON.parse(fs.readFileSync(path.join(cwd, '.superagent/project.json')));
  config.models = { router: 'router-model', worker: 'worker-model', watchdog: 'watch-model', teamLead: 'lead-model' };
  write(cwd, '.superagent/project.json', JSON.stringify(config));
  write(cwd, 'bin/codex', `#!/usr/bin/env node
const fs = require('node:fs');
fs.writeFileSync(process.env.ARGV_LOG, JSON.stringify(process.argv.slice(2)));
if (process.argv[2] === 'exec') {
  fs.readFileSync(0);
  for (const event of [
    { type: 'thread.started', thread_id: 'worker-session' },
    { type: 'item.completed', item: { type: 'agent_message', text: 'BLOCKED fixture' } },
    { type: 'turn.completed' }
  ]) console.log(JSON.stringify(event));
}
`);
  fs.chmodSync(path.join(cwd, 'bin/codex'), 0o755);
  commit(cwd, 'configure fixture roles');
  const log = path.join(cwd, '.git/argv.json');
  function run(...args) {
    execFileSync(process.execPath, [cli, ...args], {
      cwd, env: { ...process.env, PATH: path.join(cwd, 'bin') + path.delimiter + process.env.PATH, ARGV_LOG: log }
    });
    return JSON.parse(fs.readFileSync(log));
  }
  assert.deepEqual(run('router').slice(0, 2), ['--model', 'router-model']);
  start(cwd, 'demo');
  const job = prepare(cwd, 'demo', '001');
  const options = ['exec', '-C', job.worktree, '-s', 'workspace-write'];
  assert.deepEqual(run('agent', 'demo', '001', 'worker'), [...options, '--model', 'worker-model', '--json', '-']);
  assert.deepEqual(run('agent', 'demo', '001', 'worker'), [
    ...options, 'resume', '--model', 'worker-model', '--json', 'worker-session', '-'
  ]);
  prepare(cwd, 'demo', '002');
  assert.ok(run('agent', 'demo', '002', 'worker').includes('lead-model'));
  transaction(cwd, 'demo', (s) => { s.alerts = [{ id: '001', kind: 'blocked' }]; });
  assert.ok(run('watchdog', 'demo', '--investigate').includes('watch-model'));
});
