import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { test } from 'node:test';
import { backupTimestamp, listBackups, restoreAuth, toImportOptions, toImportRecord } from '../dist/index.js';

test('backupTimestamp is sortable and file-name safe', () => {
    assert.equal(backupTimestamp(new Date('2024-05-17T09:30:05.123Z')), '20240517-093005Z');
});

test('listBackups returns only backups, newest first, optionally by project', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'auth-backup-'));
    for (const name of [
        'auth-a-20240101-000000Z.json',
        'auth-a-20240301-000000Z.json',
        'auth-b-20240201-000000Z.json',
        'notes.txt',
        'auth-a-latest.json'
    ]) {
        await writeFile(join(dir, name), '{}');
    }
    assert.deepEqual(
        (await listBackups(dir)).map((file) => basename(file)),
        ['auth-a-20240301-000000Z.json', 'auth-b-20240201-000000Z.json', 'auth-a-20240101-000000Z.json']
    );
    assert.deepEqual(
        (await listBackups(dir, 'a')).map((file) => basename(file)),
        ['auth-a-20240301-000000Z.json', 'auth-a-20240101-000000Z.json']
    );
    assert.deepEqual(await listBackups(join(dir, 'missing')), []);
});

const user = {
    uid: 'u1',
    email: 'ana@example.com',
    emailVerified: true,
    disabled: false,
    metadata: { creationTime: 'Mon, 01 Jan 2024 00:00:00 GMT', lastSignInTime: null, lastRefreshTime: null },
    passwordHash: Buffer.from('hash').toString('base64'),
    passwordSalt: Buffer.from('salt').toString('base64'),
    customClaims: { admin: true },
    providerData: [
        { uid: 'ana@example.com', providerId: 'password', email: 'ana@example.com' },
        { uid: '123', providerId: 'google.com', email: 'ana@example.com', displayName: undefined }
    ]
};

test('toImportRecord maps an exported user', () => {
    const record = toImportRecord(user, true);
    assert.equal(record.passwordHash.toString(), 'hash');
    assert.equal(record.passwordSalt.toString(), 'salt');
    assert.deepEqual(record.metadata, { creationTime: 'Mon, 01 Jan 2024 00:00:00 GMT' });
    assert.deepEqual(record.providerData, [{ uid: '123', providerId: 'google.com', email: 'ana@example.com' }]);
    assert.deepEqual(record.customClaims, { admin: true });

    const withoutPassword = toImportRecord(user, false);
    assert.equal('passwordHash' in withoutPassword, false);
    assert.equal('passwordSalt' in withoutPassword, false);
});

test('toImportOptions decodes base64 keys', () => {
    const { hash } = toImportOptions({
        algorithm: 'SCRYPT',
        key: Buffer.from('k').toString('base64'),
        saltSeparator: Buffer.from('s').toString('base64'),
        rounds: 8,
        memoryCost: 14
    });
    assert.equal(hash.algorithm, 'SCRYPT');
    assert.equal(hash.key.toString(), 'k');
    assert.equal(hash.saltSeparator.toString(), 's');
    assert.equal(hash.rounds, 8);
});

test('dry run restore reports users that would lose their password', async () => {
    const data = {
        meta: { format: 'firebase-auth-export', version: 1, tenantId: null },
        users: [user, { ...user, uid: 'u2', providerData: [] }]
    };
    const result = await restoreAuth(data, { projectId: 'demo-test', dryRun: true });
    assert.deepEqual(result, { users: 2, imported: 2, withoutPassword: 1, errors: [] });
});
