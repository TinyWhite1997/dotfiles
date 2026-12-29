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
  const events = {};
  let value = '';
  const space = { id: 'source', machine, folder: 'stale-folder', tabs: [{ id: 'tab' }], active: true };
  let focus = { space: 'source', tab: 'tab', cwd };
  const element = () => new Proxy({}, { get: () => () => element() });
  const context = vm.createContext({
    View: class {}, div: element, v_flex: element, h_flex: element, theme: () => ({}),
    Input: { new: element },
    InputState: { new: () => ({
      on(event, handler) { events[event] = handler; },
      value: () => value,
      focus() {},
    }) },
    checking: () => checking,
    spaces: () => world ?? [space],
    focused: () => focus,
    panes: () => [{ tab: 'unrelated', cwd: 'wrong-folder' }, { tab: 'tab', cwd: folder }],
    props: () => ({ overlay: 'worktree-overlay' }),
    closeOverlay: id => calls.push(['close', id]),
    run: (...args) => calls.push(JSON.parse(JSON.stringify(args))),
    exec: async (command, args, options) => {
      calls.push(JSON.parse(JSON.stringify([command, args, options])));
      if (execute) {
        const result = await execute(command, args, options);
        if (result !== undefined) return result;
      }
      return {
        code: 0, stderr: '',
        stdout: args[0] === 'config' ? 'main\n'
          : args[0] === 'for-each-ref' ? 'origin\0refs/heads/main\n'
          : args[0] === 'rev-parse' ? 'a'.repeat(40) + '\n'
          : args[0] === 'worktree'
            ? `worktree other\0branch refs/heads/feature\0\0worktree ${folder}\\new checkout\0branch refs/heads/${view.branch}\0\0`
          : '',
      };
    },
  });
  const source = readFileSync(join(__dirname, 'mods', 'worktrunk-space', 'main.js'), 'utf8')
    .replace(/^import .*;\r?\n/gm, '')
    .replace('export default class WorktrunkSpace', 'globalThis.WorktrunkSpace = class WorktrunkSpace');
  vm.runInContext(source, context);
  const view = new context.WorktrunkSpace();
  const cx = {
    notify() {},
    focus_handle: () => ({ focus() {} }),
    timer: { after() {} },
    spawn: fn => tasks.push(Promise.resolve().then(() => fn(cx))),
  };
  view.init({}, cx);
  return {
    view, calls, done: () => Promise.all(tasks), focus: value => { focus = value; },
    type(text) { value = text; events.change({}, cx); },
    submit() { events.submit({}, cx); },
  };
}

for (const [machine, folder, command] of [
  [null, 'C:\\repo\\nested', 'git-wt'],
  ['windows-host', 'D:\\repo\\nested', 'git-wt'],
  [null, '/home/me/repo/nested', 'wt'],
  ['linux-host', '/home/me/repo/nested', 'wt'],
]) {
  test(`creates a space on ${machine ?? 'local'} from ${folder}`, async () => {
    const m = mod({ machine, folder });
    m.type('my-feature');
    m.submit();
    await m.done();
    assert.equal(m.view.error, '');
    assert.equal(m.view.branch, 'weikai/my-feature');
    assert.deepEqual(m.calls, [
      [command, ['config', 'state', 'default-branch'], { cwd: folder, on: machine, timeout: 600_000 }],
      ['git', ['for-each-ref', '--format=%(upstream:remotename)%00%(upstream:remoteref)', 'refs/heads/main'],
        { cwd: folder, on: machine, timeout: 600_000 }],
      ['git', ['worktree', 'list', '--porcelain', '-z'], { cwd: folder, on: machine, timeout: 600_000 }],
      ['git', ['fetch', '--no-tags', 'origin', 'refs/heads/main:refs/heads/main'], { cwd: folder, on: machine, timeout: 600_000 }],
      ['git', ['rev-parse', '--verify', 'refs/heads/main^{commit}'], { cwd: folder, on: machine, timeout: 600_000 }],
      [command, ['switch', '-c', m.view.branch, '--base', 'a'.repeat(40), '--no-cd', '--yes'],
        { cwd: folder, on: machine, timeout: 600_000 }],
      ['git', ['worktree', 'list', '--porcelain', '-z'], { cwd: folder, on: machine, timeout: 600_000 }],
      ['space.new', { name: m.view.branch, folder: `${folder}\\new checkout`, machine: machine ?? '', focus: true }],
      ['close', 'worktree-overlay'],
    ]);
  });
}

test('captures the source machine and live folder before focus changes', async () => {
  const m = mod({ machine: 'remote' });
  m.type('my-feature');
  m.submit();
  m.focus({ space: 'other', cwd: '/different' });
  await m.done();
  assert.equal(m.calls[0][2].on, 'remote');
  assert.equal(m.calls[0][2].cwd, 'C:\\repo\\nested');
  assert.equal(m.calls.find(call => call[0] === 'space.new')[1].machine, 'remote');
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

test('updates the local default branch while waiting for a nonempty name without creating automatically', async () => {
  const m = mod();
  await m.done();
  assert.equal(m.view.error, '');
  assert.equal(m.calls.length, 5);
  m.type('   ');
  m.submit();
  await m.done();
  assert.match(m.view.error, /Enter a branch name/);
  assert.equal(m.calls.length, 5);
  m.type('  chosen/name  ');
  m.submit();
  m.submit();
  await m.done();
  assert.equal(m.view.branch, 'weikai/chosen/name');
  assert.equal(m.view.error, '');
  assert.equal(m.calls.filter(call => call[1]?.[0] === 'fetch').length, 1);
  assert.equal(m.calls.filter(call => call[1]?.[0] === 'switch').length, 1);
});

test('Enter during fetching queues the chosen name until the latest commit is ready', async () => {
  let finishFetch;
  const fetch = new Promise(resolve => { finishFetch = resolve; });
  const m = mod({ execute: async (_command, args) => args[0] === 'fetch' ? fetch : undefined });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(m.calls.at(-1)[1][0], 'fetch');
  m.submit();
  assert.match(m.view.error, /Enter a branch name/);
  m.type('queued-feature');
  assert.equal(m.view.error, '');
  m.submit();
  m.submit();
  assert.equal(m.view.busy, true);
  assert.equal(m.calls.some(call => call[1]?.[0] === 'switch'), false);
  finishFetch({ code: 0, stdout: '', stderr: '' });
  await m.done();
  assert.equal(m.view.error, '');
  assert.equal(m.calls.find(call => call[0] === 'space.new')[1].name, 'weikai/queued-feature');
  assert.equal(m.calls.filter(call => call[1]?.[0] === 'switch').length, 1);
});

test('allows editing and resubmitting after Worktrunk rejects a name without fetching again', async () => {
  const m = mod({ execute: async (_command, args) => {
    if (args[0] === 'switch' && args[2] === 'weikai/bad name') {
      return { code: 1, stdout: '', stderr: 'invalid branch name' };
    }
  } });
  m.type('bad name');
  m.submit();
  await m.done();
  assert.match(m.view.error, /invalid branch name/);
  assert.equal(m.view.busy, false);
  assert.equal(m.calls.some(call => call[0] === 'space.new'), false);
  m.type('good-name');
  m.submit();
  await m.done();
  assert.equal(m.view.error, '');
  assert.equal(m.calls.find(call => call[0] === 'space.new')[1].name, 'weikai/good-name');
  assert.equal(m.calls.filter(call => call[1]?.[0] === 'fetch').length, 1);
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
    let lists = 0;
    const m = mod({ execute: async (_command, args) => args[0] === 'worktree' && ++lists === 2 ? result : undefined });
    m.type('my-feature');
    m.submit();
    await m.done();
    assert.match(m.view.error, /git failed|could not find its worktree/);
    assert.equal(m.calls.length, 7);
  }
});

test('fetches the default branch upstream even when its remote and branch names differ', async () => {
  const m = mod({ execute: async (_command, args) => {
    if (args[0] === 'for-each-ref') return { code: 0, stdout: 'company\0refs/heads/stable\n', stderr: '' };
  } });
  await m.done();
  assert.equal(m.view.error, '');
  assert.deepEqual(m.calls[3][1], ['fetch', '--no-tags', 'company', 'refs/heads/stable:refs/heads/main']);
});

test('pulls in the default branch worktree on the source machine without switching the source branch', async () => {
  const m = mod({ machine: 'remote', folder: '/repo/feature', execute: async (_command, args) => {
    if (args[0] === 'worktree') return {
      code: 0, stderr: '',
      stdout: `worktree /repo/main checkout\0branch refs/heads/main\0\0worktree /repo/new checkout\0branch refs/heads/${m.view.branch}\0\0`,
    };
  } });
  m.type('my-feature');
  m.submit();
  await m.done();
  assert.equal(m.view.error, '');
  assert.deepEqual(m.calls[3], [
    'git', ['-C', '/repo/main checkout', 'pull', '--ff-only', '--no-tags', 'origin', 'refs/heads/main'],
    { cwd: '/repo/feature', on: 'remote', timeout: 600_000 },
  ]);
  assert.equal(m.calls.find(call => call[0] === 'space.new')[1].machine, 'remote');
});

test('stops before creating a branch when fetching fails or the default branch has no upstream', async () => {
  for (const [step, result, error] of [
    ['fetch', { code: 1, stdout: '', stderr: 'network unavailable' }, /network unavailable/],
    ['for-each-ref', { code: 0, stdout: '\0\n', stderr: '' }, /needs a remote upstream/],
  ]) {
    const m = mod({ execute: async (_command, args) => args[0] === step ? result : undefined });
    m.type('my-feature');
    m.submit();
    await m.done();
    assert.match(m.view.error, error);
    assert.equal(m.calls.at(-1)[1][0], step);
    assert.equal(m.calls.some(call => call[1]?.[0] === 'switch' || call[0] === 'space.new'), false);
  }
});

test('reads the exact checkout path, including spaces, Unicode and newlines', async () => {
  const path = '/tmp/worktrees/a space/\u4e2d\u6587\ncheckout';
  const m = mod({ folder: '/tmp/repo', execute: async (_command, args) => args[0] === 'worktree' ? ({
    code: 0, stderr: '',
    stdout: `worktree ${path}\0branch refs/heads/${m.view.branch}\0\0`,
  }) : undefined });
  m.type('my-feature');
  m.submit();
  await m.done();
  assert.equal(m.calls.find(call => call[0] === 'space.new')[1].folder, path);
});

for (const state of ['unchecked-out', 'checked-out', 'dirty', 'diverged']) {
  test(`real Worktrunk updates local default branch before creation: ${state}`, async () => {
    const root = mkdtempSync(join(tmpdir(), 'herdr-worktrunk-'));
    const config = join(root, 'config.toml');
    const checkout = join(root, 'new checkout');
    const repo = join(root, 'repo');
    const remote = join(root, 'remote.git');
    const publisher = join(root, 'publisher');
    const mainCheckout = join(root, 'main checkout');
    function git(args, cwd = repo) {
      const result = spawnSync('git', args, { cwd, encoding: 'utf8' });
      if (result.error) throw result.error;
      assert.equal(result.status, 0, result.stderr);
      return result.stdout.trim();
    }
    try {
      git(['init', '-b', 'trunk', repo], root);
      writeFileSync(join(repo, 'tracked.txt'), 'base\n');
      git(['add', 'tracked.txt']);
      git(['-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-m', 'base']);
      const base = git(['rev-parse', 'HEAD']);
      git(['init', '--bare', '-b', 'trunk', remote], root);
      git(['remote', 'add', 'company', remote]);
      git(['push', '-u', 'company', 'trunk']);
      git(['switch', '-c', 'feature']);
      git(['-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '--allow-empty', '-m', 'feature']);
      const feature = git(['rev-parse', 'HEAD']);
      git(['config', 'worktrunk.default-branch', 'trunk']);
      if (state !== 'unchecked-out') git(['worktree', 'add', mainCheckout, 'trunk']);
      git(['clone', remote, publisher], root);
      writeFileSync(join(publisher, 'tracked.txt'), 'remote update\n');
      git(['add', 'tracked.txt'], publisher);
      git(['-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-m', 'remote update'], publisher);
      const latest = git(['rev-parse', 'HEAD'], publisher);
      git(['push', 'origin', 'trunk'], publisher);
      if (state === 'dirty') writeFileSync(join(mainCheckout, 'tracked.txt'), 'uncommitted local changes\n');
      if (state === 'diverged') {
        git(['-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '--allow-empty', '-m', 'local update'], mainCheckout);
      }
      const localMain = git(['rev-parse', 'trunk']);
      writeFileSync(config, `worktree-path = ${JSON.stringify(checkout.replace(/\\/g, '/'))}\n`);
      const m = mod({ folder: repo, execute: async (command, args, options) => {
        const result = spawnSync(command, command === 'git' ? args : ['--config', config, ...args],
          { cwd: options.cwd, encoding: 'utf8', env: { ...process.env, WORKTRUNK_WORKTREE_PATH: checkout } });
        if (result.error) throw result.error;
        return { code: result.status, stdout: result.stdout, stderr: result.stderr };
      } });
      await m.done();
      assert.equal(m.calls.some(call => call[1]?.[0] === 'switch' || call[0] === 'space.new'), false);
      m.type('my-feature');
      m.submit();
      await m.done();
      if (state === 'dirty' || state === 'diverged') {
        assert.match(m.view.error, state === 'dirty' ? /local changes|overwritten/ : /fast-forward/);
        assert.equal(git(['rev-parse', 'trunk']), localMain);
        assert.equal(m.calls.some(call => call[1]?.[0] === 'switch' || call[0] === 'space.new'), false);
        assert.equal(git(['rev-parse', 'HEAD']), feature);
        if (state === 'dirty') assert.equal(readFileSync(join(mainCheckout, 'tracked.txt'), 'utf8'), 'uncommitted local changes\n');
        return;
      }
      assert.equal(m.view.error, '');
      assert.equal(git(['rev-parse', m.view.branch]), latest);
      assert.notEqual(latest, base);
      assert.equal(git(['rev-parse', 'trunk']), latest);
      if (state === 'checked-out') assert.equal(readFileSync(join(mainCheckout, 'tracked.txt'), 'utf8').trim(), 'remote update');
      assert.equal(git(['rev-parse', 'HEAD']), feature);
      assert.equal(git(['branch', '--show-current']), 'feature');
      assert.equal(m.calls.find(call => call[0] === 'space.new')[1].folder.replace(/\\/g, '/'), checkout.replace(/\\/g, '/'));
      assert.equal(git(['branch', '--show-current'], checkout), m.view.branch);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
}
