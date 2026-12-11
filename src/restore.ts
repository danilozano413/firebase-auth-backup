/**
 * Restoring a backup is importing its users: the implementation lives in
 * firebase-auth-import and is re-exported here under the backup vocabulary.
 */
export {
    type HashConfig,
    type ImportOptions as RestoreOptions,
    type ImportResult as RestoreResult,
    importAuth as restoreAuth,
    importAuthFromFile as restoreAuthFromFile,
    toImportOptions,
    toImportRecord
} from 'firebase-auth-import';
