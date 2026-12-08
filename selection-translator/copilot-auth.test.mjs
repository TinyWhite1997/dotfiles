import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { readCredential } from './copilot-auth.mjs';

test('reads only the selected GitHub login using the native credential store', async () => {
    const calls = [];
    const token = await readCredential({
        async authGetLastLoggedInUserForContext(context) {
            assert.ok(context.homeDirectory);
            assert.equal(context.environment, process.env);
            return JSON.stringify({ host: 'https://github.com', login: 'test-user' });
        },
        async authGetTokenForAuthInfo(raw) {
            calls.push(JSON.parse(raw));
            return 'test-oauth';
        },
    });
    assert.equal(token, 'test-oauth');
    assert.deepEqual(calls, [{ type: 'user', host: 'https://github.com', login: 'test-user' }]);
});

test('missing login or token fails rather than falling back to another account', async () => {
    for (const raw of [null, JSON.stringify({ host: 'https://github.com', login: 'test-user' })]) {
        await assert.rejects(readCredential({
            async authGetLastLoggedInUserForContext() { return raw; },
            async authGetTokenForAuthInfo() { return null; },
        }));
    }
});

test('does not read credentials for an unsupported GitHub host', async () => {
    await assert.rejects(readCredential({
        async authGetLastLoggedInUserForContext() {
            return JSON.stringify({ host: 'https://other.invalid', login: 'test-user' });
        },
        async authGetTokenForAuthInfo() { assert.fail('must not read this credential'); },
    }), /AUTH_ACCOUNT_UNSUPPORTED/);
});

test('reads the current selection with ProcessAuthHandle and disposes it', async () => {
    const calls = [];
    assert.equal(await readCredential({
        ProcessAuthHandle: class {
            async current() {
                return { selectionId: 'selected-account', authInfo: { type: 'user', host: 'https://github.com', login: 'test-user' } };
            }
            async githubTokenForSelection(id) { calls.push(id); return 'test-oauth'; }
            dispose() { calls.push('dispose'); }
        },
        authGetLastLoggedInUserForContext() { assert.fail('new API must take precedence'); },
    }), 'test-oauth');
    assert.deepEqual(calls, ['selected-account', 'dispose']);
});

test('new API failures do not fall back and always dispose the handle', async () => {
    for (const [authInfo, token, code] of [
        [null, null, 'AUTH_LOGIN_REQUIRED'],
        [{ type: 'user', host: 'https://other.invalid' }, null, 'AUTH_ACCOUNT_UNSUPPORTED'],
        [{ type: 'token', host: 'https://github.com' }, null, 'AUTH_ACCOUNT_UNSUPPORTED'],
        [{ type: 'user', host: 'https://github.com' }, null, 'AUTH_TOKEN_UNAVAILABLE'],
    ]) {
        let disposed = false;
        await assert.rejects(readCredential({
            ProcessAuthHandle: class {
                async current() { return authInfo && { selectionId: 'selected-account', authInfo }; }
                async githubTokenForSelection(id) {
                    assert.equal(code, 'AUTH_TOKEN_UNAVAILABLE', 'unsupported accounts must not read tokens');
                    assert.equal(id, 'selected-account');
                    return token;
                }
                dispose() { disposed = true; }
            },
            authGetLastLoggedInUserForContext() { assert.fail('must not fall back'); },
        }), { message: code });
        assert.ok(disposed);
    }
});

test('native lookup errors propagate and release the handle', async () => {
    const failure = new Error('native lookup failed');
    let disposed = false;
    await assert.rejects(readCredential({
        ProcessAuthHandle: class {
            async current() { throw failure; }
            dispose() { disposed = true; }
        },
    }), error => error === failure);
    assert.ok(disposed);
});

test('unrecognized runtime API fails explicitly', async () => {
    await assert.rejects(readCredential({}), /AUTH_API_UNSUPPORTED/);
});

test('helper reports only diagnostic codes, never native error details or credentials', () => {
    const directory = mkdtempSync(join(tmpdir(), 'selection-translator-auth-'));
    const runtime = join(directory, 'runtime.cjs');
    const helper = fileURLToPath(new URL('./copilot-auth.mjs', import.meta.url));
    try {
        for (const [source, code] of [
            [null, 'AUTH_RUNTIME_LOAD_FAILED'],
            ['module.exports = {};', 'AUTH_API_UNSUPPORTED'],
            ['exports.ProcessAuthHandle = class { async current() { return null; } dispose() {} };', 'AUTH_LOGIN_REQUIRED'],
            ["exports.ProcessAuthHandle = class { async current() { throw new Error('SECRET-TOKEN'); } dispose() {} };", 'AUTH_READ_FAILED'],
        ]) {
            if (source !== null) writeFileSync(runtime, source);
            const result = spawnSync(process.execPath, [helper, runtime], { encoding: 'utf8' });
            assert.equal(result.status, 1);
            assert.equal(result.stdout, '');
            assert.equal(result.stderr, code + '\n');
        }
    } finally {
        rmSync(directory, { recursive: true });
    }
});
