import { readFile } from 'node:fs/promises';
import type { UserImportOptions, UserImportRecord } from 'firebase-admin/auth';
import {
    type AppOptions,
    type AuthExport,
    type ExportedUser,
    assertAuthExport,
    resolveAuth
} from 'firebase-auth-export';

/**
 * Password hash parameters of the source project, as shown in
 * Firebase console > Authentication > Users > ⋮ > Password hash parameters.
 * `key` and `saltSeparator` are base64 strings.
 */
export interface HashConfig {
    algorithm: string;
    key?: string;
    saltSeparator?: string;
    rounds?: number;
    memoryCost?: number;
    parallelization?: number;
    blockSize?: number;
    derivedKeyLength?: number;
}

export interface RestoreOptions extends AppOptions {
    /** Restore into this Identity Platform tenant. Defaults to the tenant of the backup, if any. */
    tenantId?: string;
    /** Hash parameters of the project the backup was taken from. Without them users are restored without password. */
    hash?: HashConfig;
    /** Validate and count without writing. Defaults to `false`. */
    dryRun?: boolean;
}

export interface RestoreResult {
    /** Users in the backup. */
    users: number;
    /** Users created or overwritten. */
    imported: number;
    /** Users restored without their password (no hash config, or no hash in the backup). */
    withoutPassword: number;
    errors: Array<{ uid: string; message: string }>;
}

const BATCH_SIZE = 1000;
/** Providers that importUsers derives from the email/phone fields and rejects in `providerData`. */
const IMPLICIT_PROVIDERS = new Set(['password', 'phone']);

const compact = <T extends object>(value: T): T =>
    Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined && item !== null)) as T;

/** Converts an exported user into the record `importUsers` expects. */
export function toImportRecord(user: ExportedUser, passwords: boolean): UserImportRecord {
    const providerData = user.providerData
        .filter((provider) => !IMPLICIT_PROVIDERS.has(provider.providerId))
        .map(compact);
    return compact({
        uid: user.uid,
        email: user.email,
        emailVerified: user.emailVerified,
        displayName: user.displayName,
        photoURL: user.photoURL,
        phoneNumber: user.phoneNumber,
        disabled: user.disabled,
        metadata: compact({
            creationTime: user.metadata.creationTime,
            lastSignInTime: user.metadata.lastSignInTime
        }),
        customClaims: user.customClaims,
        providerData: providerData.length ? providerData : undefined,
        passwordHash: passwords && user.passwordHash ? Buffer.from(user.passwordHash, 'base64') : undefined,
        passwordSalt: passwords && user.passwordSalt ? Buffer.from(user.passwordSalt, 'base64') : undefined
    }) as UserImportRecord;
}

/** Converts the JSON hash config into firebase-admin import options. */
export function toImportOptions(hash: HashConfig): UserImportOptions {
    const { key, saltSeparator, ...rest } = hash;
    return {
        hash: {
            ...rest,
            ...(key ? { key: Buffer.from(key, 'base64') } : {}),
            ...(saltSeparator ? { saltSeparator: Buffer.from(saltSeparator, 'base64') } : {})
        } as UserImportOptions['hash']
    };
}

/** Imports the users of a backup. Existing users with the same uid are overwritten. */
export async function restoreAuth(data: AuthExport, options: RestoreOptions = {}): Promise<RestoreResult> {
    assertAuthExport(data);
    const tenantId = options.tenantId ?? data.meta.tenantId ?? undefined;
    const auth = resolveAuth({ ...options, tenantId });
    const result: RestoreResult = { users: data.users.length, imported: 0, withoutPassword: 0, errors: [] };

    for (let index = 0; index < data.users.length; index += BATCH_SIZE) {
        const batch = data.users.slice(index, index + BATCH_SIZE);
        const records = batch.map((user) => toImportRecord(user, options.hash !== undefined));
        result.withoutPassword += records.filter(
            (record, position) =>
                !record.passwordHash && batch[position].providerData.some((p) => p.providerId === 'password')
        ).length;

        if (options.dryRun) {
            result.imported += records.length;
            continue;
        }
        const response = await auth.importUsers(records, options.hash ? toImportOptions(options.hash) : undefined);
        result.imported += response.successCount;
        for (const failure of response.errors) {
            result.errors.push({ uid: batch[failure.index].uid, message: failure.error.message });
        }
    }
    return result;
}

/** Reads a backup file and imports its users. */
export async function restoreAuthFromFile(
    file: string,
    options: RestoreOptions & { hashFile?: string } = {}
): Promise<RestoreResult> {
    const data: unknown = JSON.parse(await readFile(file, 'utf8'));
    assertAuthExport(data);
    const hash = options.hashFile ? (JSON.parse(await readFile(options.hashFile, 'utf8')) as HashConfig) : options.hash;
    return restoreAuth(data, { ...options, hash });
}
