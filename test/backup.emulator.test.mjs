import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { before, test } from 'node:test';
import { promisify } from 'node:util';
import { getAuth } from 'firebase-admin/auth';
import { resolveApp } from 'firebase-auth-export';
import { backupAuth, listBackups, restoreAuthFromFile } from '../dist/index.js';

const run = promisify(execFile);
const projectId = 'demo-test';
const auth = getAuth(resolveApp({ projectId }));
const wipe = async () => auth.deleteUsers((await auth.listUsers()).users.map((user) => user.uid));
let dir;

before(async () => {
    assert.ok(process.env.FIREBASE_AUTH_EMULATOR_HOST, 'run with "npm run test:emulator"');
    dir = await mkdtemp(join(tmpdir(), 'auth-backup-'));
    await wipe();
    await auth.createUser({
        uid: 'ana',
        email: 'ana@example.com',
        password: 'secret1',
        displayName: 'Ana',
        emailVerified: true
    });
    await auth.createUser({ uid: 'bob', email: 'bob@example.com', password: 'secret2', disabled: true });
    await auth.createUser({ uid: 'phone', phoneNumber: '+34600000000' });
    await auth.setCustomUserClaims('ana', { admin: true });
});

test('backup writes timestamped files and prunes old ones', async () => {
    const first = await backupAuth({ projectId, dir, date: new Date('2024-01-01T00:00:00Z') });
    assert.equal(first.file, join(dir, 'auth-demo-test-20240101-000000Z.json'));
    assert.equal(first.users, 3);
    await backupAuth({ projectId, dir, date: new Date('2024-01-02T00:00:00Z') });
    const third = await backupAuth({ projectId, dir, date: new Date('2024-01-03T00:00:00Z'), keep: 2 });
    assert.deepEqual(third.removed, [first.file]);
    assert.deepEqual(await listBackups(dir, projectId), [
        join(dir, 'auth-demo-test-20240103-000000Z.json'),
        join(dir, 'auth-demo-test-20240102-000000Z.json')
    ]);
    await assert.rejects(backupAuth({ projectId, dir, keep: 0 }), /positive integer/);
});

test('restore recreates deleted users', async () => {
    const [latest] = await listBackups(dir, projectId);
    await wipe();
    assert.equal((await auth.listUsers()).users.length, 0);

    const result = await restoreAuthFromFile(latest, { projectId });
    assert.deepEqual(result, { users: 3, imported: 3, withoutPassword: 2, errors: [] });

    const ana = await auth.getUser('ana');
    assert.equal(ana.email, 'ana@example.com');
    assert.equal(ana.displayName, 'Ana');
    assert.equal(ana.emailVerified, true);
    assert.deepEqual(ana.customClaims, { admin: true });
    assert.equal((await auth.getUser('bob')).disabled, true);
    assert.equal((await auth.getUser('phone')).phoneNumber, '+34600000000');
});

test('cli backup, list and restore', async () => {
    const cli = (...args) => run(process.execPath, ['dist/cli.js', ...args, '-p', projectId, '-d', dir]);
    const { stderr } = await cli('backup', '--no-passwords');
    const file = stderr.match(/to (.+\.json)/)[1];
    assert.equal(JSON.parse(await readFile(file, 'utf8')).meta.passwords, false);
    assert.ok((await cli('list')).stdout.includes(file));
    await wipe();
    assert.match((await cli('restore', file)).stderr, /Restored 3 of 3 users/);
    assert.equal((await auth.listUsers()).users.length, 3);
});
