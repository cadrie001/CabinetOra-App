# CabinetOra Firebase Migration Guide (`loyal-lead-5hh41` → `cabinetora-4849c`)

## Migration Parameters
| Setting | Source Project | Destination Project |
| :--- | :--- | :--- |
| **Project ID** | `loyal-lead-5hh41` | `cabinetora-4849c` |
| **Firestore Database ID** | `ai-studio-builtindesigner-2aeb8043-fe2b-40fb-9c42-730f179841e5` | `ai-studio-builtindesigner-2aeb8043-fe2b-40fb-9c42-730f179841e5` |
| **Edition & Region** | Enterprise (`us-west1`) | Enterprise (`us-west1`) |
| **Default DB `(default)`** | **NEVER USED** | **NEVER USED** |

> All scripts explicitly reject `(default)` or empty database IDs so data and rules can only target `ai-studio-builtindesigner-2aeb8043-fe2b-40fb-9c42-730f179841e5`. Nothing in `loyal-lead-5hh41` is ever modified or deleted.

## Files Included in This Kit
- `firebase.json` (repo root) — deploys `firestore.rules` and `firestore.indexes.json` explicitly to database `ai-studio-builtindesigner-2aeb8043-fe2b-40fb-9c42-730f179841e5`.
- `firestore.indexes.json` (repo root) — matches current single-field web & Flutter queries (no composite indexes required).
- `firestore.rules` (repo root) — hardened Eight Pillars rules (ESLint clean, admin email `tafadzwabamusi@gmail.com` preserved).
- `migration/package.json` — isolated `firebase-admin` dependency (never bundled in frontend).
- `migration/firebase.json` — standalone config referencing root `../firestore.rules` and `../firestore.indexes.json` for the named DB.
- `migration/migrate-firestore.mjs` — read-only recursive backup preserving all collections, subcollections, document IDs, and Firestore types (`Timestamp`, `GeoPoint`, `DocumentReference`, `Bytes`), destination empty check before writing, `--dry-run`, batch copy, and count verification.
- `migration/verify-auth.mjs` — read-only Auth user count, UID, provider, `emailVerified`, and `disabled` comparison between projects.
- `migration/switch-config.mjs` — backs up live configs, updates `firebase-applet-config.json` (keeping the named DB ID), removes the hardcoded old `appId` override in `src/firebase.ts`, updates `flutter_client/lib/firebase_options.dart` and `flutter_client/README.md`, and scans for leftover `loyal-lead-5hh41` / `477241649750` references.
- `migration/run-migration.sh` — end-to-end runner with `--skip-switch` support so you can verify `cabinetora-4849c` before modifying live app configuration.
- `migration/.gitignore` — prevents committing `backups/`, `keys/`, `*service-account*.json`, `*firebase-adminsdk*.json`, or `auth-export*.json`.

## Live App Firebase Services Audited
- **Firebase Authentication**: Web uses Google Sign-In (`signInWithPopup`, `onAuthStateChanged`); Flutter client also includes Email/Password registration/login and `sendPasswordResetEmail`.
- **Cloud Firestore** (named Enterprise DB `ai-studio-builtindesigner-2aeb8043-fe2b-40fb-9c42-730f179841e5`):
  - `/test/connection`
  - `/admins/{userId}`
  - `/users/{userId}` & `/users/{userId}/private/{infoId}`
  - `/users/{userId}/projects/{projectId}` (cabinet designs, runs, cutting/sheet settings, costing, hardware overrides)
  - `/users/{userId}/palettes/{paletteId}` (PG Bison & custom color library)
  - `/users/{userId}/devices/{deviceId}`
  - `/users/{userId}/notifications/{notificationId}`
  - `/supportTickets/{ticketId}` & `/supportTickets/{ticketId}/messages/{messageId}`
- **Not used**: Firebase Storage (`companyLogoDataUrl` is inline in `users/{uid}/private/info`), Realtime Database, Cloud Functions, Hosting, Analytics, FCM, App Check, or frontend Admin SDK.
- **Separate local backend store**: `.data/store.json` (Express `/admin` & `/support` routes and TOTP MFA) is untouched by this migration.

## Prerequisites (Local Machine Only — Never Commit Secrets)
1. Node.js 18+ and Firebase CLI (`npm i -g firebase-tools`), then run `firebase login`.
2. In **`cabinetora-4849c`** Firebase Console:
   - Confirm the Enterprise Firestore database **`ai-studio-builtindesigner-2aeb8043-fe2b-40fb-9c42-730f179841e5`** exists in **`us-west1`**.
   - Enable **Google** (and **Email/Password** if using Flutter email sign-in) under **Authentication → Sign-in method**.
   - Register a Web app under **Project Settings → Your apps** and save its config JSON to `migration/keys/cabinetora-4849c-web.json`.
   - Add your production/dev domains under **Authentication → Settings → Authorized domains**.
3. Download two service account JSON keys into `migration/keys/` (git-ignored):
   - `migration/keys/loyal-lead-5hh41-sa.json` (source — read-only export)
   - `migration/keys/cabinetora-4849c-sa.json` (destination — write & verify)

## Firebase Authentication Migration (Preserving Passwords & UIDs)
UIDs MUST be preserved so every `users/{uid}` Firestore document stays linked to its owner.

1. In **`loyal-lead-5hh41`** Firebase Console → **Authentication → Users → ⋮ → Password hash parameters**, record:
   - `base64_signer_key` (`HASH_SIGNER_KEY`)
   - `base64_salt_separator` (`HASH_SALT_SEPARATOR`)
   - `rounds` (`HASH_ROUNDS`)
   - `mem_cost` (`HASH_MEM_COST`)
2. Manual export/import commands (also automated inside `run-migration.sh`):
   ```bash
   firebase auth:export ./migration/backups/auth-loyal-lead-5hh41.json --format=JSON --project loyal-lead-5hh41

   firebase auth:import ./migration/backups/auth-loyal-lead-5hh41.json \
     --project cabinetora-4849c \
     --hash-algo=SCRYPT \
     --hash-key="$HASH_SIGNER_KEY" \
     --salt-separator="$HASH_SALT_SEPARATOR" \
     --rounds="$HASH_ROUNDS" \
     --mem-cost="$HASH_MEM_COST"
   ```
   - **Google Sign-In users**: Keep the same email and UID when imported via `auth:export`/`auth:import`. Remember to configure the OAuth consent screen and Authorized Domains on `cabinetora-4849c`.
   - **Email/Password users**: Require all four SCRYPT parameters above so existing passwords keep working without forced resets.

## Step-by-Step Execution
1. **Dry-run / backup & migrate WITHOUT changing live app config yet**:
   ```bash
   chmod +x migration/run-migration.sh

   SOURCE_SERVICE_ACCOUNT=./migration/keys/loyal-lead-5hh41-sa.json \
   DEST_SERVICE_ACCOUNT=./migration/keys/cabinetora-4849c-sa.json \
   HASH_SIGNER_KEY="..." \
   HASH_SALT_SEPARATOR="..." \
   HASH_ROUNDS="8" \
   HASH_MEM_COST="14" \
   ./migration/run-migration.sh --skip-switch
   ```
2. **Switch live app config only after verification passes**:
   ```bash
   node migration/switch-config.mjs \
     --config=./migration/keys/cabinetora-4849c-web.json \
     --database-id=ai-studio-builtindesigner-2aeb8043-fe2b-40fb-9c42-730f179841e5
   npm run build
   ```
3. **Optional — Enterprise Managed Backup / Export via `gcloud`** (if you prefer GCS export/import instead of the Node script):
   ```bash
   # Source export (us-west1 bucket)
   gcloud firestore export gs://<YOUR_US_WEST1_BUCKET>/cabinetora-backup \
     --project=loyal-lead-5hh41 \
     --database=ai-studio-builtindesigner-2aeb8043-fe2b-40fb-9c42-730f179841e5

   # Destination import (verify destination DB is empty first!)
   gcloud firestore import gs://<YOUR_US_WEST1_BUCKET>/cabinetora-backup \
     --project=cabinetora-4849c \
     --database=ai-studio-builtindesigner-2aeb8043-fe2b-40fb-9c42-730f179841e5
   ```

## Syncing This Kit to GitHub (`https://github.com/cadrie001/CabinetOra-App`)
AI Studio workspaces do not contain a `.git` folder, so push these files from **AI Studio → GitHub panel** (or copy them into a local clone and run):
```bash
git add firebase.json firestore.indexes.json firestore.rules .gitignore migration/
git status   # Verify NO keys/, backups/, or *service-account*.json files are staged
git commit -m "Add Firebase migration kit for loyal-lead-5hh41 -> cabinetora-4849c"
git push origin main
```

## Post-Migration Verification Checklist
- [ ] `firebase-applet-config.json`, `src/firebase.ts`, and `flutter_client/lib/firebase_options.dart` point to `cabinetora-4849c` and database `ai-studio-builtindesigner-2aeb8043-fe2b-40fb-9c42-730f179841e5`.
- [ ] `node migration/migrate-firestore.mjs --mode=verify` reports zero collection/subcollection mismatches.
- [ ] `node migration/verify-auth.mjs` reports zero missing UIDs.
- [ ] Web Google Sign-In, Flutter Email/Password registration, login, and password reset work.
- [ ] User profiles, company accounts/branding, subscriptions, cabinet designs, cutting lists, nesting results, palettes, notifications, and support tickets read/write cleanly.
- [ ] Browser DevTools Console shows zero errors and zero network requests to `loyal-lead-5hh41`.
- [ ] Re-run `flutterfire configure --project=cabinetora-4849c` if building native Android/iOS Flutter apps, and repackage `public/cabinetora-flutter-client.zip`.
- [ ] Keep `loyal-lead-5hh41` untouched until everything is verified; delete temporary keys from `migration/keys/` afterward.
