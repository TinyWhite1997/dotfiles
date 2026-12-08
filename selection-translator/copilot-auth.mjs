import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { pathToFileURL } from 'node:url';

class CredentialError extends Error {}

export async function readCredential(runtime) {
    const auth = typeof runtime.ProcessAuthHandle === 'function' ? new runtime.ProcessAuthHandle() : null;
    try {
        let selection, user;
        if (auth) {
            selection = await auth.current();
            user = selection?.authInfo;
        } else {
            if (typeof runtime.authGetLastLoggedInUserForContext !== 'function' ||
                typeof runtime.authGetTokenForAuthInfo !== 'function') {
                throw new CredentialError('AUTH_API_UNSUPPORTED');
            }
            const raw = await runtime.authGetLastLoggedInUserForContext({
                homeDirectory: homedir(),
                environment: process.env,
            });
            user = raw ? JSON.parse(raw) : null;
        }
        if (!user) throw new CredentialError('AUTH_LOGIN_REQUIRED');
        if (user.host !== 'https://github.com' || (auth && user.type !== 'user')) {
            throw new CredentialError('AUTH_ACCOUNT_UNSUPPORTED');
        }
        const token = auth
            ? await auth.githubTokenForSelection(selection.selectionId)
            : await runtime.authGetTokenForAuthInfo(JSON.stringify({
                type: 'user', host: user.host, login: user.login,
            }));
        if (!token) throw new CredentialError('AUTH_TOKEN_UNAVAILABLE');
        return token;
    } finally {
        auth?.dispose();
    }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    let failure = 'AUTH_RUNTIME_LOAD_FAILED';
    try {
        const runtime = createRequire(import.meta.url)(process.argv[2]);
        failure = 'AUTH_READ_FAILED';
        // stdout is a private pipe to the desktop process; never log this value.
        process.stdout.write(await readCredential(runtime));
    } catch (error) {
        process.stderr.write((error instanceof CredentialError ? error.message : failure) + '\n');
        process.exitCode = 1;
    }
}
