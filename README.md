# firebase-auth-backup

Timestamped backups of Firebase Authentication users, with a retention policy and restore. Built on [firebase-auth-export](https://github.com/danilozano413/firebase-auth-export) and [firebase-auth-import](https://github.com/danilozano413/firebase-auth-import). Use it from the command line or as a library.

To back up Authentication and Firestore together see [firebase-project-backup](https://github.com/danilozano413/firebase-project-backup).

## Install

Requires Node.js 22.23+ and `firebase-admin` 12+ (peer dependency).

```bash
npm install github:danilozano413/firebase-auth-backup firebase-admin
```

## CLI

```bash
# backups/auth-my-project-20240517-093005Z.json, keeping the 7 newest
npx firebase-auth-backup backup --project my-project --keep 7

npx firebase-auth-backup list

npx firebase-auth-backup restore backups/auth-my-project-20240517-093005Z.json \
    --project my-project --hash-config hash-config.json
```

```
Usage: firebase-auth-backup <command> [options]

Commands:
  backup                     Export every user to <dir>/auth-<project>-<timestamp>.json
  restore <file>             Import the users of a backup (overwrites users with the same uid)
  list                       List the backups in <dir>, newest first

Common options:
  -p, --project <id>         Firebase project id (default: from credentials/environment)
  -c, --credentials <file>   Service account JSON (default: Application Default Credentials)
  -t, --tenant <id>          Identity Platform tenant id
  -d, --dir <dir>            Backups directory (default: "backups")

backup options:
  -k, --keep <n>             Keep only the newest <n> backups of the project
      --no-passwords         Do not store password hashes and salts
      --compact              Do not indent the JSON

restore options:
      --hash-config <file>   JSON with the password hash parameters of the source project
      --dry-run              Validate the file and count users without writing
```

## Library

```ts
import { backupAuth, listBackups, restoreAuthFromFile } from 'firebase-auth-backup';

const { file, users, removed } = await backupAuth({ projectId: 'my-project', dir: 'backups', keep: 7 });

const [latest] = await listBackups('backups', 'my-project');
const result = await restoreAuthFromFile(latest, { projectId: 'my-project', hashFile: 'hash-config.json' });
console.log(result.imported, result.withoutPassword, result.errors);
```

## Restoring passwords

Firebase can only re-import password hashes if you tell it how they were hashed. Get the parameters of the **source** project in _Firebase console > Authentication > Users > ⋮ > Password hash parameters_ and save them as JSON:

```json
{
    "algorithm": "SCRYPT",
    "key": "base64_signer_key",
    "saltSeparator": "base64_salt_separator",
    "rounds": 8,
    "memoryCost": 14
}
```

Without `--hash-config`, users are restored with their profile, providers and custom claims but **without password**: email/password users have to reset it. The command reports how many users are affected.

## What is restored

| Restored                                                         | Not restored                     |
| ---------------------------------------------------------------- | -------------------------------- |
| uid, email, phone, display name, photo, disabled, email verified | Multi-factor enrolments          |
| Creation and last sign-in time                                   | Refresh tokens / active sessions |
| Custom claims                                                    |                                  |
| Federated providers (Google, Apple…)                             |                                  |
| Password hash (with `--hash-config`)                             |                                  |

Users that already exist with the same uid are overwritten; users that are not in the backup are left untouched.

## Security

Backups contain personal data and password hashes. They are written with owner-only permissions (`0600`); keep the backups directory and the hash config out of version control.

## Related packages

These packages are designed to work together:

| Package                                                                                 | What it does                                                                       |
| --------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| [firebase-auth-export](https://github.com/danilozano413/firebase-auth-export)           | Export Authentication users to JSON                                                |
| [firebase-auth-import](https://github.com/danilozano413/firebase-auth-import)           | Import that JSON back into Authentication (uses `firebase-auth-export`)            |
| [firebase-auth-backup](https://github.com/danilozano413/firebase-auth-backup)           | Timestamped Authentication backups with retention and restore (uses the two above) |
| [firebase-firestore-export](https://github.com/danilozano413/firebase-firestore-export) | Export Cloud Firestore to type-preserving JSON                                     |
| [firebase-firestore-import](https://github.com/danilozano413/firebase-firestore-import) | Import that JSON back into Cloud Firestore (uses `firebase-firestore-export`)      |
| [firebase-project-backup](https://github.com/danilozano413/firebase-project-backup)     | Full project backup and restore (uses the export and import packages)              |

## Authentication

All the tools use [firebase-admin](https://firebase.google.com/docs/admin/setup). Credentials are resolved in this order:

1. `--credentials <service-account.json>` (or the `credentials` option).
2. [Application Default Credentials](https://cloud.google.com/docs/authentication/application-default-credentials): `GOOGLE_APPLICATION_CREDENTIALS`, `gcloud auth application-default login`, or the runtime service account on Google Cloud.

When the emulator variables (`FIRESTORE_EMULATOR_HOST`, `FIREBASE_AUTH_EMULATOR_HOST`, `FIREBASE_STORAGE_EMULATOR_HOST`) are set, the tools talk to the [Firebase Emulator Suite](https://firebase.google.com/docs/emulator-suite) and need no credentials, only `--project`.

## Development

```bash
npm install
npm test              # unit tests
npm run test:emulator # integration tests against the Firebase emulators (needs Java)
```

## License

[Apache-2.0](LICENSE)
