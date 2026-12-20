import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const OLD_PROJECT = 'loyal-lead-5hh41';
const OLD_SENDER = '477241649750';
const NEW_PROJECT = 'cabinetora-4849c';
const NAMED_DATABASE_ID = 'ai-studio-builtindesigner-2aeb8043-fe2b-40fb-9c42-730f179841e5';

function parseArgs(argv) {
  const out = {
    config: null,
    databaseId: NAMED_DATABASE_ID,
    androidAppId: null,
    iosAppId: null,
  };
  for (const raw of argv) {
    if (raw.startsWith('--config=')) out.config = raw.slice('--config='.length);
    else if (raw.startsWith('--database-id=')) out.databaseId = raw.slice('--database-id='.length);
    else if (raw.startsWith('--android-app-id=')) out.androidAppId = raw.slice('--android-app-id='.length);
    else if (raw.startsWith('--ios-app-id=')) out.iosAppId = raw.slice('--ios-app-id='.length);
  }
  return out;
}

function backupFile(relPath, backupDir) {
  const src = path.join(ROOT, relPath);
  if (!fs.existsSync(src)) return;
  const dest = path.join(backupDir, relPath);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
}

function run() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.config) {
    throw new Error(
      `Usage: node switch-config.mjs --config=./keys/cabinetora-4849c-web.json [--database-id=${NAMED_DATABASE_ID}] [--android-app-id=...] [--ios-app-id=...]`,
    );
  }
  if (!args.databaseId || args.databaseId === '(default)') {
    throw new Error(
      `Safety check failed: --database-id must be the named Enterprise database "${NAMED_DATABASE_ID}", never "(default)".`,
    );
  }

  const cfg = JSON.parse(fs.readFileSync(path.resolve(args.config), 'utf8'));
  const required = ['projectId', 'appId', 'apiKey', 'authDomain', 'storageBucket', 'messagingSenderId'];
  for (const key of required) {
    if (!cfg[key] || typeof cfg[key] !== 'string') {
      throw new Error(`Config JSON is missing required string field "${key}".`);
    }
  }
  if (cfg.projectId !== NEW_PROJECT) {
    throw new Error(`Safety check failed: config.projectId is "${cfg.projectId}", expected "${NEW_PROJECT}".`);
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupDir = path.join(__dirname, 'backups', `config-backup-${stamp}`);
  const filesToUpdate = [
    'firebase-applet-config.json',
    'src/firebase.ts',
    'flutter_client/lib/firebase_options.dart',
    'flutter_client/README.md',
  ];
  for (const rel of filesToUpdate) backupFile(rel, backupDir);
  console.log(`Backed up current live configs to ${backupDir}`);

  // 1. Update firebase-applet-config.json (keeps named Enterprise databaseId intact)
  const newAppletConfig = {
    projectId: cfg.projectId,
    appId: cfg.appId,
    apiKey: cfg.apiKey,
    authDomain: cfg.authDomain,
    firestoreDatabaseId: args.databaseId,
    storageBucket: cfg.storageBucket,
    messagingSenderId: cfg.messagingSenderId,
    measurementId: cfg.measurementId || '',
    oAuthClientId: cfg.oAuthClientId || '',
    recaptchaSiteKey: cfg.recaptchaSiteKey || '',
  };
  fs.writeFileSync(
    path.join(ROOT, 'firebase-applet-config.json'),
    `${JSON.stringify(newAppletConfig, null, 2)}\n`,
    'utf8',
  );
  console.log(`Updated firebase-applet-config.json (db: ${args.databaseId})`);

  // 2. Remove hardcoded old appId override in src/firebase.ts
  const firebaseTsPath = path.join(ROOT, 'src/firebase.ts');
  if (fs.existsSync(firebaseTsPath)) {
    let ts = fs.readFileSync(firebaseTsPath, 'utf8');
    const overrideRegex = /const app = initializeApp\(\{\s*\.\.\.firebaseConfig,\s*appId: '[^']+',\s*\}\);/m;
    if (overrideRegex.test(ts)) {
      ts = ts.replace(overrideRegex, 'const app = initializeApp(firebaseConfig);');
      fs.writeFileSync(firebaseTsPath, ts, 'utf8');
      console.log('Removed hardcoded old appId override from src/firebase.ts');
    } else {
      console.log('src/firebase.ts already uses firebaseConfig without an appId override.');
    }
  }

  // 3. Update flutter_client/lib/firebase_options.dart (keeps named databaseId)
  const flutterOptionsPath = path.join(ROOT, 'flutter_client/lib/firebase_options.dart');
  if (fs.existsSync(flutterOptionsPath)) {
    let dart = fs.readFileSync(flutterOptionsPath, 'utf8');
    const androidId = args.androidAppId || `1:${cfg.messagingSenderId}:android:REPLACE_WITH_ANDROID_APP_ID`;
    const iosId = args.iosAppId || `1:${cfg.messagingSenderId}:ios:REPLACE_WITH_IOS_APP_ID`;

    dart = dart
      .replaceAll(OLD_PROJECT, cfg.projectId)
      .replaceAll(OLD_SENDER, cfg.messagingSenderId)
      .replace(/appId:\s*'1:\d+:web:[^']+'/, `appId: '${cfg.appId}'`)
      .replace(/apiKey:\s*'[^']+'(\s*,\s*appId:\s*'1:\d+:web:)/g, `apiKey: '${cfg.apiKey}'$1`)
      .replace(/appId:\s*'1:\d+:android:[^']+'/, `appId: '${androidId}'`)
      .replace(/appId:\s*'1:\d+:ios:[^']+'/, `appId: '${iosId}'`);
    fs.writeFileSync(flutterOptionsPath, dart, 'utf8');
    console.log('Updated flutter_client/lib/firebase_options.dart (re-run flutterfire configure for native Android/iOS keys if needed).');
  }

  // 4. Update flutter_client/README.md
  const flutterReadmePath = path.join(ROOT, 'flutter_client/README.md');
  if (fs.existsSync(flutterReadmePath)) {
    let md = fs.readFileSync(flutterReadmePath, 'utf8');
    md = md.replaceAll(OLD_PROJECT, cfg.projectId);
    fs.writeFileSync(flutterReadmePath, md, 'utf8');
    console.log('Updated flutter_client/README.md');
  }

  // 5. Scan source files for leftover old project ID / sender ID references
  //    (Named DB ID is intentionally shared between both projects.)
  const hits = [];
  const checkDirs = ['src', 'server', 'flutter_client', 'firebase-applet-config.json', 'firestore.rules', 'index.html'];
  const scan = (target) => {
    const full = path.join(ROOT, target);
    if (!fs.existsSync(full)) return;
    const stat = fs.statSync(full);
    if (stat.isDirectory()) {
      for (const item of fs.readdirSync(full)) {
        if (['node_modules', 'dist', 'build', '.git'].includes(item)) continue;
        scan(path.join(target, item));
      }
      return;
    }
    const text = fs.readFileSync(full, 'utf8');
    if (text.includes(OLD_PROJECT) || text.includes(OLD_SENDER)) {
      hits.push(target);
    }
  };
  checkDirs.forEach(scan);
  if (hits.length > 0) {
    console.warn('Remaining old-project references found in:', hits);
    process.exitCode = 1;
  } else {
    console.log(`Check PASSED: zero references to ${OLD_PROJECT} / ${OLD_SENDER} remain in app source files.`);
  }
}

run();
