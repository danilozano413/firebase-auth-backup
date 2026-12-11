#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { backupAuth, listBackups } from './backup.js';
import { restoreAuthFromFile } from './restore.js';

const HELP = `Usage: firebase-auth-backup <command> [options]

Commands:
  backup                     Export every user to <dir>/auth-<project>-<timestamp>.json
  restore <file>             Import the users of a backup (overwrites users with the same uid)
  list                       List the backups in <dir>, newest first

Common options:
  -p, --project <id>         Firebase project id (default: from credentials/environment)
  -c, --credentials <file>   Service account JSON (default: Application Default Credentials)
  -t, --tenant <id>          Identity Platform tenant id
  -d, --dir <dir>            Backups directory (default: "backups")
  -v, --version              Print the version
  -h, --help                 Print this help

backup options:
  -k, --keep <n>             Keep only the newest <n> backups of the project
      --no-passwords         Do not store password hashes and salts
      --compact              Do not indent the JSON

restore options:
      --hash-config <file>   JSON with the password hash parameters of the source project
                             ({"algorithm":"SCRYPT","key":"...","saltSeparator":"...","rounds":8,"memoryCost":14}).
                             Without it users are restored without password.
      --dry-run              Validate the file and count users without writing
`;

async function main(): Promise<void> {
    const { values, positionals } = parseArgs({
        allowPositionals: true,
        options: {
            project: { type: 'string', short: 'p' },
            credentials: { type: 'string', short: 'c' },
            tenant: { type: 'string', short: 't' },
            dir: { type: 'string', short: 'd' },
            keep: { type: 'string', short: 'k' },
            'no-passwords': { type: 'boolean' },
            compact: { type: 'boolean' },
            'hash-config': { type: 'string' },
            'dry-run': { type: 'boolean' },
            version: { type: 'boolean', short: 'v' },
            help: { type: 'boolean', short: 'h' }
        }
    });
    const [command, ...args] = positionals;

    if (values.help || (!command && !values.version)) {
        process.stdout.write(HELP);
        return;
    }
    if (values.version) {
        const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
        process.stdout.write(`${pkg.version}\n`);
        return;
    }

    const app = { projectId: values.project, credentials: values.credentials, tenantId: values.tenant };
    switch (command) {
        case 'backup': {
            const result = await backupAuth({
                ...app,
                dir: values.dir,
                keep: values.keep === undefined ? undefined : Number(values.keep),
                passwords: !values['no-passwords'],
                compact: values.compact
            });
            process.stderr.write(`Backed up ${result.users} users to ${result.file}\n`);
            for (const removed of result.removed) {
                process.stderr.write(`Removed old backup ${removed}\n`);
            }
            return;
        }
        case 'restore': {
            if (args.length !== 1) {
                throw new Error('restore expects exactly one backup file');
            }
            const result = await restoreAuthFromFile(args[0], {
                ...app,
                hashFile: values['hash-config'],
                dryRun: values['dry-run']
            });
            process.stderr.write(
                `${values['dry-run'] ? 'Would restore' : 'Restored'} ${result.imported} of ${result.users} users\n`
            );
            if (result.withoutPassword) {
                process.stderr.write(
                    `${result.withoutPassword} users have no password (they must reset it); pass --hash-config to keep passwords\n`
                );
            }
            for (const error of result.errors) {
                process.stderr.write(`  failed ${error.uid}: ${error.message}\n`);
            }
            if (result.errors.length) {
                process.exitCode = 1;
            }
            return;
        }
        case 'list':
            for (const file of await listBackups(values.dir)) {
                process.stdout.write(`${file}\n`);
            }
            return;
        default:
            throw new Error(`unknown command "${command}" (see --help)`);
    }
}

main().catch((error: unknown) => {
    process.stderr.write(`firebase-auth-backup: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
});
