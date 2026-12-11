import { readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { type ExportOptions, exportAuthToFile, resolveApp } from 'firebase-auth-export';

export interface BackupOptions extends ExportOptions {
    /** Directory where backups are stored. Defaults to `backups`. */
    dir?: string;
    /** Keep only the newest N backups of the project and delete the rest. Defaults to keeping all. */
    keep?: number;
    /** Do not indent the JSON. Defaults to `false`. */
    compact?: boolean;
    /** Date used for the file name. Defaults to now. */
    date?: Date;
}

export interface BackupResult {
    file: string;
    users: number;
    /** Old backups deleted by the retention policy. */
    removed: string[];
}

const DEFAULT_DIR = 'backups';

/** `2024-05-17T09:30:05.123Z` -> `20240517-093005Z`. Sortable and safe in file names. */
export function backupTimestamp(date = new Date()): string {
    return date
        .toISOString()
        .replace(/[-:]/g, '')
        .replace('T', '-')
        .replace(/\.\d+Z$/, 'Z');
}

const prefix = (scope: string): string => `auth-${scope}-`;
const isBackup = (file: string, scope: string): boolean =>
    file.startsWith(prefix(scope)) && /^\d{8}-\d{6}Z\.json$/.test(file.slice(prefix(scope).length));

/** Backup files of a project (or tenant) in `dir`, newest first. */
export async function listBackups(dir = DEFAULT_DIR, scope?: string): Promise<string[]> {
    const files = await readdir(dir).catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') {
            return [] as string[];
        }
        throw error;
    });
    return files
        .filter((file) => (scope ? isBackup(file, scope) : /^auth-.+-\d{8}-\d{6}Z\.json$/.test(file)))
        .sort((a, b) => b.slice(-21).localeCompare(a.slice(-21)))
        .map((file) => join(dir, file));
}

/** Exports every user to `<dir>/auth-<project>-<timestamp>.json` and applies the retention policy. */
export async function backupAuth(options: BackupOptions = {}): Promise<BackupResult> {
    if (options.keep !== undefined && (!Number.isInteger(options.keep) || options.keep < 1)) {
        throw new Error('keep must be a positive integer');
    }
    const dir = options.dir ?? DEFAULT_DIR;
    const projectId = resolveApp(options).options.projectId ?? process.env.GCLOUD_PROJECT ?? 'project';
    const scope = options.tenantId ? `${projectId}-${options.tenantId}` : projectId;
    const file = join(dir, `${prefix(scope)}${backupTimestamp(options.date)}.json`);

    const data = await exportAuthToFile(file, options);

    const removed: string[] = [];
    if (options.keep !== undefined) {
        for (const old of (await listBackups(dir, scope)).slice(options.keep)) {
            await rm(old);
            removed.push(old);
        }
    }
    return { file, users: data.meta.users, removed };
}
