const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { mkdtempSync, readFileSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');

function mod({ machine = null, folder = 'C:\\repo\\nested', checking = false, execute, world, cwd = folder } = {}) {
  const calls = [];
  const tasks = [];
  const space = { id: 'source', machine, folder: 'stale-folder', tabs: [{ id: 'tab' }], active: true };
  let focus = { space: 'source', tab: 'tab', cwd };
  const element = () => new Proxy({}, { get: () => () => element() });
  const context = vm.createContext({
    View: class {}, div: element, v_flex: element, theme: () => ({}),
    checking: () => checking,
    spaces: () => world ?? [space],
    focused: () => focus,
    panes: () => [{ tab: 'unrelated', cwd: 'wrong-folder' }, { tab: 'tab', cwd: folder }],
    props: () => ({ overlay: 'worktree-overlay' }),
    closeOverlay: id => calls.push(['close', id]),
    run: (...args) => calls.push(JSON.parse(JSON.stringify(args))),
    exec: async (command, args, options) => {
      calls.push(JSON.parse(JSON.stringify([command, args, options])));
      if (execute) return execute(command, args, options);
      return {
        code: 0, stderr: '',
        stdout: command === 'git'
          ? `worktree other\0branch refs/heads/main\0\0worktree ${folder}\\new checkout\0branch refs/heads/${view.branch}\0\0`
          : '',
      };
    },
  });
  const source = readFileSync(join(__dirname, 'mods', 'worktrunk-space', 'main.js'), 'utf8')
    .replace(/^import .*;\r?\n/gm, '')
    .replace('export default class WorktrunkSpace', 'globalThis.WorktrunkSpace = class WorktrunkSpace');
  vm.runInContext(source, context);
  const view = new context.WorktrunkSpace();
  view.init({}, { spawn: fn => tasks.push(Promise.resolve().then(() => fn({ notify() {} }))) });
  return { view, calls, done: () => Promise.all(tasks), focus: value => { focus = value; } };
}

for (const [machine, folder, command] of [
  [null, 'C:\\repo\\nested', 'git-wt'],
  ['windows-host', 'D:\\repo\\nested', 'git-wt'],
  [null, '/home/me/repo/nested', 'wt'],
  ['linux-host', '/home/me/repo/nested', 'wt'],
]) {
  test(`creates a space on ${machine ?? 'local'} from ${folder}`, async () => {
    const m = mod({ machine, folder });
    await m.done();
    assert.equal(m.view.error, '');
    assert.match(m.view.branch, /^weikai\/[a-z]+-[a-z]+-[a-z]+$/);
    assert.deepEqual(m.calls, [
      [command, ['switch', '-c', m.view.branch, '--base', '^', '--no-cd', '--yes'],
        { cwd: folder, on: machine, timeout: 600_000 }],
      ['git', ['worktree', 'list', '--porcelain', '-z'], { cwd: folder, on: machine, timeout: 600_000 }],
      ['space.new', { name: m.view.branch, folder: `${folder}\\new checkout`, machine: machine ?? '', focus: true }],
      ['close', 'worktree-overlay'],
    ]);
  });
}

test('captures the source machine and live folder before focus changes', async () => {
  const m = mod({ machine: 'remote' });
  m.focus({ space: 'other', cwd: '/different' });
  await m.done();
  assert.equal(m.calls[0][2].on, 'remote');
  assert.equal(m.calls[0][2].cwd, 'C:\\repo\\nested');
  assert.equal(m.calls[2][1].machine, 'remote');
});

test('uses a terminal in the source space when an overlay has no focused cwd', async () => {
  const m = mod({ cwd: null });
  await m.done();
  assert.equal(m.calls[0][2].cwd, 'C:\\repo\\nested');
});

test('uses the space folder when it has no live terminal cwd', async () => {
  const m = mod({ folder: null });
  await m.done();
  assert.equal(m.calls[0][2].cwd, 'stale-folder');
});

test('checks and missing spaces have no process or space side effects', async () => {
  for (const options of [{ checking: true }, { world: [] }]) {
    const m = mod(options);
    await m.done();
    m.view.render();
    assert.deepEqual(m.calls, []);
    if (!options.checking) assert.match(m.view.error, /Select a space/);
  }
});

test('surfaces Worktrunk failures without creating a space or running more commands', async () => {
  for (const execute of [
    async () => ({ code: 1, stdout: '', stderr: 'default branch not found' }),
    async () => { throw new Error('remote machine is unreachable'); },
  ]) {
    const m = mod({ execute });
    await m.done();
    assert.match(m.view.error, /default branch not found|remote machine is unreachable/);
    assert.equal(m.calls.length, 1);
  }
});

test('surfaces Git failures and missing checkout results without creating a space', async () => {
  for (const result of [
    { code: 1, stdout: '', stderr: 'git failed' },
    { code: 0, stdout: 'worktree other\0branch refs/heads/main\0\0', stderr: '' },
  ]) {
    const m = mod({ execute: async command => command === 'git' ? result : { code: 0, stdout: '', stderr: '' } });
    await m.done();
    assert.match(m.view.error, /git failed|could not find its worktree/);
    assert.equal(m.calls.length, 2);
  }
});

test('reads the exact checkout path, including spaces, Unicode and newlines', async () => {
  const path = '/tmp/worktrees/a space/\u4e2d\u6587\ncheckout';
  const m = mod({ folder: '/tmp/repo', execute: async command => ({
    code: 0, stderr: '',
    stdout: command === 'git' ? `worktree ${path}\0branch refs/heads/${m.view.branch}\0\0` : '',
  }) });
  await m.done();
  assert.equal(m.calls[2][1].folder, path);
});

test('real Worktrunk creates from the default branch, not the current branch', async () => {
  const root = mkdtempSync(join(tmpdir(), 'herdr-worktrunk-'));
  const config = join(root, 'config.toml');
  const checkout = join(root, 'new checkout');
  const repo = join(root, 'repo');
  function git(args, cwd = repo) {
    const result = spawnSync('git', args, { cwd, encoding: 'utf8' });
    if (result.error) throw result.error;
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  }
  try {
    git(['init', '-b', 'trunk', repo], root);
    git(['-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '--allow-empty', '-m', 'base']);
    const base = git(['rev-parse', 'HEAD']);
    git(['switch', '-c', 'feature']);
    git(['-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '--allow-empty', '-m', 'feature']);
    git(['config', 'worktrunk.default-branch', 'trunk']);
    writeFileSync(config, `worktree-path = ${JSON.stringify(checkout.replace(/\\/g, '/'))}\n`);
    const m = mod({ folder: repo, execute: async (command, args, options) => {
      const result = spawnSync(command, command === 'git' ? args : ['--config', config, ...args],
        { cwd: options.cwd, encoding: 'utf8', env: { ...process.env, WORKTRUNK_WORKTREE_PATH: checkout } });
      if (result.error) throw result.error;
      return { code: result.status, stdout: result.stdout, stderr: result.stderr };
    } });
    await m.done();
    assert.equal(m.view.error, '');
    assert.equal(git(['rev-parse', m.view.branch]), base);
    assert.equal(git(['branch', '--show-current']), 'feature');
    assert.equal(m.calls[2][1].folder.replace(/\\/g, '/'), checkout.replace(/\\/g, '/'));
    assert.equal(git(['branch', '--show-current'], checkout), m.view.branch);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
