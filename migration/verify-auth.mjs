import fs from 'node:fs';
import path from 'node:path';
import { initializeApp, cert } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

const EXPECTED_SOURCE_PROJECT = 'loyal-lead-5hh41';
const EXPECTED_DEST_PROJECT = 'cabinetora-4849c';
const NAMED_DATABASE_ID = 'ai-studio-builtindesigner-2aeb8043-fe2b-40fb-9c42-730f179841e5';

function loadKey(envName, expectedProjectId) {
  const keyPath = process.env[envName];
  if (!keyPath) throw new Error(`Missing required environment variable ${envName} (path to service account JSON key).`);
  const parsed = JSON.parse(fs.readFileSync(path.resolve(keyPath), 'utf8'));
  if (!parsed.project_id || !parsed.private_key || !parsed.client_email) {
    throw new Error(`Invalid service account JSON in ${envName}.`);
  }
  if (parsed.project_id !== expectedProjectId) {
    throw new Error(`Expected ${envName} project_id "${expectedProjectId}", got "${parsed.project_id}".`);
  }
  return parsed;
}

async function listAllUsers(auth) {
  const users = new Map();
  let pageToken;
  do {
    const res = await auth.listUsers(1000, pageToken);
    for (const u of res.users) {
      users.set(u.uid, {
        uid: u.uid,
        email: u.email ?? null,
        emailVerified: u.emailVerified,
        disabled: u.disabled,
        providers: u.providerData.map((p) => p.providerId).sort(),
      });
    }
    pageToken = res.pageToken;
  } while (pageToken);
  return users;
}

async function run() {
  const srcApp = initializeApp(
    { credential: cert(loadKey('SOURCE_SERVICE_ACCOUNT', EXPECTED_SOURCE_PROJECT)) },
    'src-auth',
  );
  const destApp = initializeApp(
    { credential: cert(loadKey('DEST_SERVICE_ACCOUNT', EXPECTED_DEST_PROJECT)) },
    'dest-auth',
  );

  const [srcUsers, destUsers] = await Promise.all([
    listAllUsers(getAuth(srcApp)),
    listAllUsers(getAuth(destApp)),
  ]);

  let missingInDest = 0;
  let providerDiffs = 0;
  let emailVerifiedDiffs = 0;
  let disabledDiffs = 0;
  const missingSamples = [];

  for (const [uid, src] of srcUsers.entries()) {
    const dst = destUsers.get(uid);
    if (!dst) {
      missingInDest++;
      missingSamples.push(src.email || uid);
      continue;
    }
    if (src.providers.join(',') !== dst.providers.join(',')) providerDiffs++;
    if (src.emailVerified !== dst.emailVerified) emailVerifiedDiffs++;
    if (src.disabled !== dst.disabled) disabledDiffs++;
  }

  console.log(`Source (${EXPECTED_SOURCE_PROJECT}) Auth users: ${srcUsers.size}`);
  console.log(`Dest   (${EXPECTED_DEST_PROJECT}) Auth users: ${destUsers.size}`);
  console.log(`Missing UIDs in destination (needed to keep users/{uid} links intact in db ${NAMED_DATABASE_ID}): ${missingInDest}`);
  console.log(`Provider differences: ${providerDiffs}`);
  console.log(`emailVerified differences: ${emailVerifiedDiffs}`);
  console.log(`disabled-flag differences: ${disabledDiffs}`);

  if (missingInDest > 0) {
    console.log('Sample missing accounts:', missingSamples.slice(0, 10));
    process.exitCode = 1;
  } else {
    console.log('Auth verification PASSED: all source UIDs exist in cabinetora-4849c.');
  }
}

run().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
