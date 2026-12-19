/**
 * Master switch controlling automatic cloud synchronization of pharmacy data
 * (drugs, categories, images, richImages, notes, batches, settings, etc.)
 * between devices.
 *
 * When `false`:
 * - Every device/browser operates as a strictly independent local workspace.
 * - Zero pharmacy data is automatically uploaded to or downloaded from Firebase.
 * - No real-time Firestore listeners, debounce timers, or background sync cycles run.
 * - Existing IndexedDB stores, localStorage data, Firestore documents, and security
 *   rules remain intact and untouched (nothing is deleted or reset).
 * - Google Authentication (for identity/licensing/admin checks), AI/search/pricing
 *   services, read-only shared public drug translations, PWA updates, offline mode,
 *   and manual JSON Backup/Restore all continue working normally.
 *
 * Reversible: restore the backed-up files from `.backups/pre_disable_cloud_sync/`
 * or set this flag to `true` only if you explicitly decide to re-enable cloud sync.
 */
export const PHARMACY_CLOUD_SYNC_ENABLED = false;
