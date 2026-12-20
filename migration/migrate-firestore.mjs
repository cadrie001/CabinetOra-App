import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore, Timestamp, GeoPoint, DocumentReference } from 'firebase-admin/firestore';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BACKUPS_DIR = path.join(__dirname, 'backups');

const EXPECTED_SOURCE_PROJECT = 'loyal-lead-5hh41';
const EXPECTED_DEST_PROJECT = 'cabinetora-4849c';
const NAMED_DATABASE_ID = 'ai-studio-builtindesigner-2aeb8043-fe2b-40fb-9c42-730f179841e5';
const DATABASE_EDITION = 'Enterprise';
const DATABASE_LOCATION = 'us-west1';

function parseArgs(argv) {
  const args = {
    mode: 'backup',
    dryRun: false,
    allowOverwrite: false,
    backup: null,
  };
  for (const raw of argv) {
    if (raw.startsWith('--mode=')) args.mode = raw.slice('--mode='.length);
    else if (raw === '--dry-run') args.dryRun = true;
    else if (raw === '--allow-overwrite') args.allowOverwrite = true;
    else if (raw.startsWith('--backup=')) args.backup = raw.slice('--backup='.length);
  }
  return args;
}

function assertNamedDatabaseId(envName, value) {
  if (!value || value.trim() === '' || value === '(default)') {
    throw new Error(
      `Safety check failed: ${envName} must target the named Enterprise database "${NAMED_DATABASE_ID}", never "(default)" or empty.`,
    );
  }
  return value.trim();
}

function requireServiceAccount(envName, expectedProjectId) {
  const keyPath = process.env[envName];
  if (!keyPath) {
    throw new Error(`Missing required environment variable ${envName} (path to service account JSON key).`);
  }
  const resolved = path.resolve(keyPath);
  if (!fs.existsSync(resolved)) {
    throw new Error(`Service account key file not found at ${resolved} (from ${envName}).`);
  }
  const parsed = JSON.parse(fs.readFileSync(resolved, 'utf8'));
  if (!parsed.project_id || !parsed.private_key || !parsed.client_email) {
    throw new Error(`Invalid service account JSON in ${envName}.`);
  }
  if (parsed.project_id !== expectedProjectId) {
    throw new Error(
      `Safety check failed: ${envName} belongs to "${parsed.project_id}", expected "${expectedProjectId}".`,
    );
  }
  return parsed;
}

function serializeValue(val) {
  if (val === null || val === undefined) return val;
  if (val instanceof Timestamp) {
    return { __fsType: 'timestamp', seconds: val.seconds, nanoseconds: val.nanoseconds };
  }
  if (val instanceof GeoPoint) {
    return { __fsType: 'geopoint', latitude: val.latitude, longitude: val.longitude };
  }
  if (val instanceof DocumentReference) {
    return { __fsType: 'reference', path: val.path };
  }
  if (Buffer.isBuffer(val) || val instanceof Uint8Array) {
    return { __fsType: 'bytes', base64: Buffer.from(val).toString('base64') };
  }
  if (Array.isArray(val)) return val.map(serializeValue);
  if (typeof val === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(val)) {
      if (v !== undefined) out[k] = serializeValue(v);
    }
    return out;
  }
  return val;
}

function deserializeValue(val, destDb) {
  if (val === null || val === undefined) return val;
  if (Array.isArray(val)) return val.map((item) => deserializeValue(item, destDb));
  if (typeof val === 'object') {
    if (val.__fsType === 'timestamp' && typeof val.seconds === 'number') {
      return new Timestamp(val.seconds, val.nanoseconds ?? 0);
    }
    if (val.__fsType === 'geopoint' && typeof val.latitude === 'number') {
      return new GeoPoint(val.latitude, val.longitude);
    }
    if (val.__fsType === 'reference' && typeof val.path === 'string') {
      return destDb.doc(val.path);
    }
    if (val.__fsType === 'bytes' && typeof val.base64 === 'string') {
      return Buffer.from(val.base64, 'base64');
    }
    const out = {};
    for (const [k, v] of Object.entries(val)) {
      out[k] = deserializeValue(v, destDb);
    }
    return out;
  }
  return val;
}

function connectNamedDb(appName, serviceAccount, databaseId) {
  const safeDbId = assertNamedDatabaseId(`${appName}.databaseId`, databaseId);
  const app = initializeApp({ credential: cert(serviceAccount) }, appName);
  // Explicitly pass named Enterprise databaseId — never fall back to (default).
  return getFirestore(app, safeDbId);
}

async function exportRecursive(db) {
  const records = [];
  const counts = {};

  async function walkCollection(colRef, collectionPattern) {
    const snap = await colRef.get();
    if (!snap.empty) {
      counts[collectionPattern] = (counts[collectionPattern] ?? 0) + snap.size;
    }
    for (const docSnap of snap.docs) {
      records.push({
        path: docSnap.ref.path,
        collectionPattern,
        data: serializeValue(docSnap.data()),
      });
      const subCols = await docSnap.ref.listCollections();
      for (const sub of subCols) {
        await walkCollection(sub, `${collectionPattern}/{doc}/${sub.id}`);
      }
    }
  }

  const rootCols = await db.listCollections();
  for (const col of rootCols) {
    await walkCollection(col, col.id);
  }
  return { records, counts };
}

async function countRecursive(db) {
  const counts = {};
  let total = 0;

  async function walk(colRef, collectionPattern) {
    const snap = await colRef.get();
    if (!snap.empty) {
      counts[collectionPattern] = (counts[collectionPattern] ?? 0) + snap.size;
      total += snap.size;
    }
    for (const docSnap of snap.docs) {
      const subCols = await docSnap.ref.listCollections();
      for (const sub of subCols) {
        await walk(sub, `${collectionPattern}/{doc}/${sub.id}`);
      }
    }
  }

  const rootCols = await db.listCollections();
  for (const col of rootCols) {
    await walk(col, col.id);
  }
  return { total, counts };
}

function saveBackup(sourceDbId, exported) {
  fs.mkdirSync(BACKUPS_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const filePath = path.join(BACKUPS_DIR, `${EXPECTED_SOURCE_PROJECT}-${stamp}.json`);
  const payload = {
    meta: {
      sourceProjectId: EXPECTED_SOURCE_PROJECT,
      sourceDatabaseId: sourceDbId,
      edition: DATABASE_EDITION,
      location: DATABASE_LOCATION,
      exportedAt: new Date().toISOString(),
      documentCount: exported.records.length,
      countsByCollection: exported.counts,
    },
    documents: exported.records,
  };
  fs.writeFileSync(filePath, JSON.stringify(payload, null, 2), 'utf8');
  return filePath;
}

function findLatestBackup() {
  if (!fs.existsSync(BACKUPS_DIR)) return null;
  const files = fs
    .readdirSync(BACKUPS_DIR)
    .filter((f) => f.startsWith(`${EXPECTED_SOURCE_PROJECT}-`) && f.endsWith('.json'))
    .sort()
    .reverse();
  return files.length > 0 ? path.join(BACKUPS_DIR, files[0]) : null;
}

async function run() {
  const args = parseArgs(process.argv.slice(2));
  const sourceDbId = assertNamedDatabaseId(
    'SOURCE_DATABASE_ID',
    process.env.SOURCE_DATABASE_ID || NAMED_DATABASE_ID,
  );
  const destDbId = assertNamedDatabaseId(
    'DEST_DATABASE_ID',
    process.env.DEST_DATABASE_ID || NAMED_DATABASE_ID,
  );

  if (!['backup', 'migrate', 'verify'].includes(args.mode)) {
    throw new Error(`Unsupported --mode=${args.mode}. Use backup, migrate, or verify.`);
  }

  console.log(`Firestore target: ${DATABASE_EDITION} edition (${DATABASE_LOCATION})`);
  console.log(`  Source:      ${EXPECTED_SOURCE_PROJECT} / db=${sourceDbId}`);
  console.log(`  Destination: ${EXPECTED_DEST_PROJECT} / db=${destDbId}`);

  if (args.mode === 'backup') {
    const srcCred = requireServiceAccount('SOURCE_SERVICE_ACCOUNT', EXPECTED_SOURCE_PROJECT);
    const srcDb = connectNamedDb('source-backup', srcCred, sourceDbId);
    console.log(`Reading all collections & subcollections from ${EXPECTED_SOURCE_PROJECT} (read-only)...`);
    const exported = await exportRecursive(srcDb);
    const backupFile = saveBackup(sourceDbId, exported);
    console.log(`Backup complete: ${exported.records.length} documents saved to ${backupFile}`);
    console.table(exported.counts);
    return;
  }

  if (args.mode === 'migrate') {
    const backupPath = args.backup ? path.resolve(args.backup) : findLatestBackup();
    let backupData;
    if (backupPath && fs.existsSync(backupPath)) {
      console.log(`Loading backup from ${backupPath}`);
      backupData = JSON.parse(fs.readFileSync(backupPath, 'utf8'));
    } else {
      console.log('No backup file supplied; creating a fresh read-only backup from source first...');
      const srcCred = requireServiceAccount('SOURCE_SERVICE_ACCOUNT', EXPECTED_SOURCE_PROJECT);
      const srcDb = connectNamedDb('source-export', srcCred, sourceDbId);
      const exported = await exportRecursive(srcDb);
      const savedPath = saveBackup(sourceDbId, exported);
      console.log(`Backup saved to ${savedPath} (${exported.records.length} docs).`);
      backupData = { meta: { countsByCollection: exported.counts }, documents: exported.records };
    }

    const destCred = requireServiceAccount('DEST_SERVICE_ACCOUNT', EXPECTED_DEST_PROJECT);
    const destDb = connectNamedDb('dest-migrate', destCred, destDbId);

    console.log(`Checking existing data in ${EXPECTED_DEST_PROJECT} (db: ${destDbId})...`);
    const existing = await countRecursive(destDb);
    if (existing.total > 0) {
      console.log(`Destination already contains ${existing.total} documents:`);
      console.table(existing.counts);
      if (!args.allowOverwrite && !args.dryRun) {
        throw new Error(
          `Aborting to prevent overwriting existing data in ${EXPECTED_DEST_PROJECT} (db: ${destDbId}). Re-run with --allow-overwrite only after backing up destination.`,
        );
      }
    } else {
      console.log('Destination database is empty — safe to proceed.');
    }

    console.log(`Planned writes (${backupData.documents.length} documents):`);
    console.table(backupData.meta.countsByCollection || {});

    if (args.dryRun) {
      console.log(`Dry run complete. No data was written to ${EXPECTED_DEST_PROJECT} (db: ${destDbId}).`);
      return;
    }

    const BATCH_LIMIT = 400;
    let written = 0;
    for (let i = 0; i < backupData.documents.length; i += BATCH_LIMIT) {
      const slice = backupData.documents.slice(i, i + BATCH_LIMIT);
      const batch = destDb.batch();
      for (const entry of slice) {
        const docRef = destDb.doc(entry.path);
        batch.set(docRef, deserializeValue(entry.data, destDb));
      }
      await batch.commit();
      written += slice.length;
      console.log(`Committed ${written}/${backupData.documents.length} documents...`);
    }
    console.log(`Migration finished: ${written} documents written to ${EXPECTED_DEST_PROJECT} (db: ${destDbId}).`);
    return;
  }

  if (args.mode === 'verify') {
    const srcCred = requireServiceAccount('SOURCE_SERVICE_ACCOUNT', EXPECTED_SOURCE_PROJECT);
    const destCred = requireServiceAccount('DEST_SERVICE_ACCOUNT', EXPECTED_DEST_PROJECT);
    const srcDb = connectNamedDb('source-verify', srcCred, sourceDbId);
    const destDb = connectNamedDb('dest-verify', destCred, destDbId);

    console.log('Counting documents in source and destination named databases...');
    const [srcCount, destCount] = await Promise.all([countRecursive(srcDb), countRecursive(destDb)]);
    const allPatterns = Array.from(
      new Set([...Object.keys(srcCount.counts), ...Object.keys(destCount.counts)]),
    ).sort();

    let mismatches = 0;
    const report = allPatterns.map((pattern) => {
      const s = srcCount.counts[pattern] ?? 0;
      const d = destCount.counts[pattern] ?? 0;
      const match = s === d;
      if (!match) mismatches++;
      return { collection: pattern, source: s, destination: d, status: match ? 'OK' : 'MISMATCH' };
    });

    console.table(report);
    console.log(`Totals -> source: ${srcCount.total}, destination: ${destCount.total}`);
    if (mismatches > 0 || srcCount.total !== destCount.total) {
      process.exitCode = 1;
      console.error(`Verification found ${mismatches} collection count mismatch(es).`);
    } else {
      console.log('Verification PASSED: all collection and subcollection document counts match.');
    }
  }
}

run().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
