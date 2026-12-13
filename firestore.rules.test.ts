import fs from 'fs';
import assert from 'assert';

const rulesContent = fs.readFileSync('firestore.rules', 'utf8');
const blueprint = JSON.parse(fs.readFileSync('firebase-blueprint.json', 'utf8'));

// 1. Verify every Firestore path in firebase-blueprint.json has an explicit match block
const collectionMatches = Object.keys(blueprint.firestore).map((p) => {
  const parts = p.split('/').filter(Boolean);
  return parts.length === 2 ? `match /users/{userId}` : `match /${parts[2]}/{`;
});

for (const fragment of collectionMatches) {
  assert(
    rulesContent.includes(fragment),
    `Missing Firestore rules match block for blueprint path fragment: ${fragment}`
  );
}

// 2. Verify Eight Pillars structural invariants
assert(rulesContent.includes("rules_version = '2';"), 'Missing rules_version = 2');
assert(
  rulesContent.includes('match /{document=**} {\n      allow read, write: if false;'),
  'Missing default-deny global safety net'
);
assert(
  rulesContent.includes('request.auth.token.email_verified == true'),
  'Missing email_verified guard'
);
assert(
  rulesContent.includes('hasWorkspaceMasterGate(userId)'),
  'Missing Master Gate get() helper for subcollections'
);
assert(
  rulesContent.includes('request.time'),
  'Missing server request.time validation'
);
assert(
  rulesContent.includes('affectedKeys().hasOnly'),
  'Missing Action-Based Update affectedKeys().hasOnly guard'
);
assert(
  !rulesContent.includes('allow list: if isSignedIn()'),
  'Forbidden blanket list rule found'
);

// 3. Validate "Dirty Dozen" static guard expectations
const dirtyDozenAssertions = [
  'allow list: if false;',
  'allow update: if false;',
  'isValidId(',
  'incoming().ownerId == existing().ownerId',
  "existing().status != 'disposed'",
  'data.data.size() <= 650000',
];
for (const snippet of dirtyDozenAssertions) {
  assert(rulesContent.includes(snippet), `Missing security assertion: ${snippet}`);
}

// 4. Verify Firebase Storage rules (`storage.rules`) exist and are strictly owner + email_verified scoped
const storageRulesContent = fs.readFileSync('storage.rules', 'utf8');
assert(storageRulesContent.includes("rules_version = '2';"), 'Missing storage.rules rules_version');
assert(storageRulesContent.includes('allow read, write: if false;'), 'Missing storage.rules default deny');
assert(storageRulesContent.includes('request.auth.token.email_verified == true'), 'Missing storage.rules email_verified guard');
assert(storageRulesContent.includes('request.auth.uid == userId'), 'Missing storage.rules UID ownership guard');
assert(storageRulesContent.includes('/users/{userId}/drugImages/{imageFile}'), 'Missing drugImages storage rule');
assert(storageRulesContent.includes('/users/{userId}/noteAttachments/{attachmentFile}'), 'Missing noteAttachments storage rule');

// 5. Verify cloudSyncService.ts uses ownerId-filtered queries (no bare collection() in getDocs/onSnapshot) and never clears syncQueue
const cloudSyncCode = fs.readFileSync('src/services/cloudSyncService.ts', 'utf8');
assert(
  !/getDocs\(\s*collection\s*\(/.test(cloudSyncCode),
  'Unfiltered getDocs(collection(...)) found in cloudSyncService.ts — violates allow list rule!'
);
assert(
  !/onSnapshot\(\s*collection\s*\(/.test(cloudSyncCode),
  'Unfiltered onSnapshot(collection(...)) found in cloudSyncService.ts — violates allow list rule!'
);
assert(
  cloudSyncCode.includes("where('ownerId', '=='"),
  'Missing ownerId filter in Firestore queries in cloudSyncService.ts'
);
assert(
  !cloudSyncCode.includes("clear('syncQueue')"),
  'Forbidden syncQueue wipe detected in cloudSyncService.ts'
);

// 6. Verify emergencyCatalogItems & flexible nullable emergency sales rules
const flexibleEmergencyAssertions = [
  'match /emergencyCatalogItems/{itemId}',
  'function isValidEmergencyCatalogItem(',
  'incoming().barcode == existing().barcode',
  'data.unitPrice == null || (data.unitPrice is number',
  'data.grossTotal == null || (data.grossTotal is number',
  'data.netTotal == null || (data.netTotal is number',
  "'complete_data'",
  'hasIncompletePrices',
  'pricedSubtotalNet',
];
for (const snippet of flexibleEmergencyAssertions) {
  assert(
    rulesContent.includes(snippet),
    `Missing flexible emergency sales / catalog security assertion: ${snippet}`
  );
}
assert(
  cloudSyncCode.includes('emergencyCatalogItems'),
  'Missing emergencyCatalogItems handling in cloudSyncService.ts'
);

// 7. Verify General Pharmacology rules & cloud sync support
const gpAssertions = [
  'match /gpSections/{sectionId}',
  'match /gpTopics/{topicId}',
  'match /gpAttachments/{attachmentId}',
  'function isValidGpSection(',
  'function isValidGpTopic(',
  'function isValidGpAttachmentMeta(',
  "'gp_attachment'",
  "'general_pharmacology'",
];
for (const snippet of gpAssertions) {
  assert(
    rulesContent.includes(snippet),
    `Missing General Pharmacology security assertion: ${snippet}`
  );
}
assert(
  cloudSyncCode.includes('gpSections') && cloudSyncCode.includes('gpTopics') && cloudSyncCode.includes('gpAttachments'),
  'Missing General Pharmacology handling in cloudSyncService.ts'
);

console.log('All firestore.rules, storage.rules, firebase-blueprint.json, and cloudSyncService query checks passed!');

