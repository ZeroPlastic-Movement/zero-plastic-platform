// App Store Connect release helper (runs in GitHub Actions with the ASC API key secrets).
//   MODE=check   (default) prints the App Store state: versions, latest builds, what's missing.
//   MODE=prepare creates/updates version STORE_VERSION, sets "What's new", attaches the newest
//                processed build, removes the old app's 2023 screenshots and uploads screenshots from
//                .github/store/ios/<display type>/ (SCREENSHOTS_DIR) if a set is empty.
//   MODE=submit  does "prepare", then sends the version to App Review.
//   MODE=release publishes an approved version that waits for the developer. Can't be undone. Refuses
//                while the public list still shows demo projects.
//   REPLACES     version waiting for review, or approved but never released, that STORE_VERSION takes over
//                (prepare and submit).
// Needs: ASC_API_KEY_P8, ASC_KEY_ID, ASC_ISSUER_ID, ASC_APP_ID.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const MODE = process.env.MODE || 'check';
const VERSION = process.env.STORE_VERSION || '2.0.0';
const WHATS_NEW = process.env.WHATS_NEW || '';
const APP_ID = process.env.ASC_APP_ID;
const BASE = 'https://api.appstoreconnect.apple.com';

function key() {
  let k = process.env.ASC_API_KEY_P8 || '';
  if (!k.includes('BEGIN')) k = Buffer.from(k, 'base64').toString('utf8');
  return k;
}
function token() {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const head = b64({ alg: 'ES256', kid: process.env.ASC_KEY_ID, typ: 'JWT' });
  const body = b64({ iss: process.env.ASC_ISSUER_ID, iat: now, exp: now + 15 * 60, aud: 'appstoreconnect-v1' });
  const sig = crypto.sign('sha256', Buffer.from(`${head}.${body}`), { key: key(), dsaEncoding: 'ieee-p1363' }).toString('base64url');
  return `${head}.${body}.${sig}`;
}
async function asc(method, url, body) {
  const res = await fetch(url.startsWith('http') ? url : BASE + url, {
    method,
    headers: { authorization: `Bearer ${token()}`, 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : {};
  if (!res.ok) throw new Error(`${method} ${url} -> ${res.status}: ${JSON.stringify(data.errors ?? data).slice(0, 800)}`);
  return data;
}
const log = (...a) => console.log(...a);

const app = await asc('GET', `/v1/apps/${APP_ID}`);
log(`App: ${app.data.attributes.name} (${app.data.attributes.bundleId})`);

// The store name lives on the app info, not on the version: one record is live, one waits for the next release.
const infos = await asc('GET', `/v1/apps/${APP_ID}/appInfos`);
for (const info of infos.data) {
  const names = await asc('GET', `/v1/appInfos/${info.id}/appInfoLocalizations`);
  for (const n of names.data) log(`Store name (${info.attributes.state ?? info.attributes.appStoreState}) ${n.attributes.locale}: "${n.attributes.name}", subtitle "${n.attributes.subtitle ?? ''}"`);
  try {
    const age = (await asc('GET', `/v1/appInfos/${info.id}/ageRatingDeclaration`)).data?.attributes ?? {};
    log(`Age rating (${info.attributes.state ?? info.attributes.appStoreState}): ${info.attributes.appStoreAgeRating}; answers that are not "no": ${JSON.stringify(Object.fromEntries(Object.entries(age).filter(([, v]) => v && v !== 'NONE')))}; not answered: ${Object.entries(age).filter(([, v]) => v === null).map(([k]) => k).join(', ') || 'none'}; all fields: ${Object.keys(age).join(', ')}`);
  } catch (e) { log(`Age rating: ${e.message.slice(0, 200)}`); }
}

// What Apple's reviewer finds in the app: the projects open to everyone right now.
try {
  const res = await fetch('https://api.zeroplasticmovement.org/public/projects');
  const json = await res.json();
  const list = json.data?.projects ?? json.projects ?? json.data ?? [];
  log(`Live public projects: ${Array.isArray(list) ? list.length : JSON.stringify(json).slice(0, 200)}`);
  if (Array.isArray(list)) for (const p of list) log(`  ${p.name ?? p.title}, starts ${p.startsAt ?? p.startAt ?? p.date}`);
} catch (e) { log(`Live public projects: ${e.message}`); }

// From 2.1.0 the Feed needs people the reviewer has met, so they sign in with the review account instead.
// Repo secret REVIEW_ACCOUNT = "<email> <6-digit code>".
const hasFeed = VERSION.split('.').map(Number).reduce((n, x) => n * 1000 + x, 0) >= 2001000;
const [reviewName, reviewCode] = (process.env.REVIEW_ACCOUNT || '').trim().split(/\s+/);
const useAccount = hasFeed && !!reviewName && /^\d{6}$/.test(reviewCode ?? '');
// Never log the account or its code: this repo's logs are public.
if (hasFeed) {
  let state = 'REVIEW_ACCOUNT is missing or not "<email> <6-digit code>"';
  if (useAccount) {
    try {
      const res = await fetch('https://api.zeroplasticmovement.org/auth/email/verify', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: reviewName, code: reviewCode }) });
      state = res.ok ? 'signs in on the live server' : `is refused by the live server (${res.status})`;
    } catch { state = 'could not be tried on the live server'; }
  }
  log(`Review account: ${state}`);
}

const versions = await asc('GET', `/v1/apps/${APP_ID}/appStoreVersions?filter[platform]=IOS&limit=10`);
for (const v of versions.data) log(`Version ${v.attributes.versionString}: ${v.attributes.appStoreState}`);

const builds = await asc('GET', `/v1/builds?filter[app]=${APP_ID}&sort=-uploadedDate&limit=5&include=preReleaseVersion`);
const pre = Object.fromEntries((builds.included ?? []).map((i) => [i.id, i.attributes.version]));
for (const b of builds.data) log(`Build ${pre[b.relationships.preReleaseVersion.data?.id] ?? '?'} (${b.attributes.version}): ${b.attributes.processingState}, uploaded ${b.attributes.uploadedDate}, expired ${b.attributes.expired}`);
const newest = builds.data.find((b) => pre[b.relationships.preReleaseVersion.data?.id] === VERSION && b.attributes.processingState === 'VALID' && !b.attributes.expired);

let version = versions.data.find((v) => v.attributes.versionString === VERSION);

if (MODE === 'release') {
  const state = version?.attributes.appStoreState;
  if (state !== 'PENDING_DEVELOPER_RELEASE') throw new Error(`Version ${VERSION} is ${state ?? 'missing'}, not waiting for release`);
  const res = await fetch('https://api.zeroplasticmovement.org/public/projects');
  if (!res.ok) throw new Error(`Could not check for demo projects: ${res.status}`);
  if (/"title":"Demo:/.test(await res.text())) throw new Error('Demo projects are still live: remove the demo data first');
  await asc('POST', '/v1/appStoreVersionReleaseRequests', { data: { type: 'appStoreVersionReleaseRequests', relationships: { appStoreVersion: { data: { type: 'appStoreVersions', id: version.id } } } } });
  log(`Release of ${VERSION} requested`);
  process.exit(0);
}

// Only one unreleased version can exist. One that waits for review, or was approved but never released, can be
// given up for VERSION: withdraw it, then rename it, so its description and screenshots carry over. Only when REPLACES names it.
const REPLACES = process.env.REPLACES || '';
if (!version && MODE !== 'check' && REPLACES) {
  const old = versions.data.find((v) => v.attributes.versionString === REPLACES);
  if (!old) throw new Error(`Version ${REPLACES} not found, nothing to replace`);
  if (old.attributes.appStoreState === 'PENDING_DEVELOPER_RELEASE') {
    const submission = (await asc('GET', `/v1/appStoreVersions/${old.id}/appStoreVersionSubmission`)).data;
    await asc('DELETE', `/v1/appStoreVersionSubmissions/${submission.id}`);
    log(`Cancelled the release of ${REPLACES}`);
  } else if (old.attributes.appStoreState === 'WAITING_FOR_REVIEW') {
    // Taken out of the queue. Once Apple has started (IN_REVIEW) it's left alone, and the check below stops here.
    const waiting = (await asc('GET', `/v1/reviewSubmissions?filter[app]=${APP_ID}&filter[platform]=IOS&filter[state]=WAITING_FOR_REVIEW`)).data;
    if (waiting.length !== 1) throw new Error(`Expected one submission waiting for review, found ${waiting.length}`);
    await asc('PATCH', `/v1/reviewSubmissions/${waiting[0].id}`, { data: { type: 'reviewSubmissions', id: waiting[0].id, attributes: { canceled: true } } });
    log(`Took ${REPLACES} out of review`);
  }
  const editable = ['PREPARE_FOR_SUBMISSION', 'DEVELOPER_REJECTED', 'REJECTED', 'METADATA_REJECTED', 'INVALID_BINARY'];
  let state = '';
  for (let i = 0; i < 12 && !editable.includes(state); i++) {
    if (i) await new Promise((done) => setTimeout(done, 5000));
    state = (await asc('GET', `/v1/appStoreVersions/${old.id}`)).data.attributes.appStoreState;
  }
  if (!editable.includes(state)) throw new Error(`Version ${REPLACES} is ${state} and cannot be edited`);
  version = (await asc('PATCH', `/v1/appStoreVersions/${old.id}`, { data: { type: 'appStoreVersions', id: old.id, attributes: { versionString: VERSION } } })).data;
  log(`Version ${REPLACES} is now ${VERSION}`);
}
if (!version && MODE !== 'check') {
  version = (await asc('POST', '/v1/appStoreVersions', { data: { type: 'appStoreVersions', attributes: { platform: 'IOS', versionString: VERSION }, relationships: { app: { data: { type: 'apps', id: APP_ID } } } } })).data;
  log(`Created version ${VERSION}`);
}
if (!version) { log(`Version ${VERSION} does not exist yet (MODE=prepare creates it).`); process.exit(0); }

const vid = version.id;
const missing = [];
const locs = await asc('GET', `/v1/appStoreVersions/${vid}/appStoreVersionLocalizations`);
for (const l of locs.data) {
  const a = l.attributes;
  log(`Localization ${a.locale}: description ${a.description ? a.description.length + ' chars' : 'MISSING'}, keywords ${a.keywords ? 'set' : 'MISSING'}, whatsNew ${a.whatsNew ? 'set' : 'empty'}, support ${a.supportUrl ?? 'MISSING'}`);
  if (!a.description) missing.push(`${a.locale} description`);
  if (!a.supportUrl) missing.push(`${a.locale} support URL`);
  if (MODE !== 'check' && WHATS_NEW && a.whatsNew !== WHATS_NEW && version.attributes.versionString !== '1.0') {
    try { await asc('PATCH', `/v1/appStoreVersionLocalizations/${l.id}`, { data: { type: 'appStoreVersionLocalizations', id: l.id, attributes: { whatsNew: WHATS_NEW } } }); log(`  set What's new for ${a.locale}`); }
    catch (e) { log(`  could not set What's new: ${e.message}`); }
  }
  const sets = await asc('GET', `/v1/appStoreVersionLocalizations/${l.id}/appScreenshotSets?include=appScreenshots`);
  const have = {};
  for (const s of sets.data) {
    const n = s.relationships.appScreenshots?.data?.length ?? 0;
    have[s.attributes.screenshotDisplayType] = { id: s.id, n };
    log(`  screenshots ${s.attributes.screenshotDisplayType}: ${n}`);
    const shots = await asc('GET', `/v1/appScreenshotSets/${s.id}/appScreenshots`);
    // Sets carried over from the old app (2023 simulator screens). Without them the App Store scales the new sets.
    if (MODE !== 'check' && shots.data.length && shots.data.every((shot) => /^Simulator Screen Shot.*2023-/.test(shot.attributes.fileName ?? ''))) {
      await asc('DELETE', `/v1/appScreenshotSets/${s.id}`);
      delete have[s.attributes.screenshotDisplayType];
      log('    removed: screens of the old app');
      continue;
    }
    for (const shot of shots.data) log(`    ${shot.attributes.fileName} ${shot.attributes.imageAsset?.width}x${shot.attributes.imageAsset?.height} ${shot.attributes.assetDeliveryState?.state}`);
  }
  // Upload screenshots from the repo when a display type has none.
  const root = path.resolve(process.env.SCREENSHOTS_DIR || '../store/ios');
  if (MODE !== 'check' && fs.existsSync(root)) {
    for (const type of fs.readdirSync(root)) {
      if (have[type]?.n) continue;
      const files = fs.readdirSync(path.join(root, type)).filter((f) => f.endsWith('.png')).sort();
      if (!files.length) continue;
      const setId = have[type]?.id ?? (await asc('POST', '/v1/appScreenshotSets', { data: { type: 'appScreenshotSets', attributes: { screenshotDisplayType: type }, relationships: { appStoreVersionLocalization: { data: { type: 'appStoreVersionLocalizations', id: l.id } } } } })).data.id;
      for (const f of files) {
        const buf = fs.readFileSync(path.join(root, type, f));
        const shot = (await asc('POST', '/v1/appScreenshots', { data: { type: 'appScreenshots', attributes: { fileName: f, fileSize: buf.length }, relationships: { appScreenshotSet: { data: { type: 'appScreenshotSets', id: setId } } } } })).data;
        for (const op of shot.attributes.uploadOperations) {
          const part = buf.subarray(op.offset, op.offset + op.length);
          const r = await fetch(op.url, { method: op.method, headers: Object.fromEntries(op.requestHeaders.map((h) => [h.name, h.value])), body: part });
          if (!r.ok) throw new Error(`upload ${f} -> ${r.status}`);
        }
        const md5 = crypto.createHash('md5').update(buf).digest('hex');
        await asc('PATCH', `/v1/appScreenshots/${shot.id}`, { data: { type: 'appScreenshots', id: shot.id, attributes: { uploaded: true, sourceFileChecksum: md5 } } });
        log(`  uploaded ${type}/${f}`);
      }
    }
  }
}

// Build attached to the version.
let attached = null;
try { attached = (await asc('GET', `/v1/appStoreVersions/${vid}/build`)).data; } catch { /* none */ }
log(`Attached build: ${attached ? attached.attributes.version : 'NONE'}; newest processed ${VERSION} build: ${newest ? newest.attributes.version : 'NONE'}`);
if (MODE !== 'check' && newest && attached?.id !== newest.id) {
  await asc('PATCH', `/v1/appStoreVersions/${vid}/relationships/build`, { data: { type: 'builds', id: newest.id } });
  log(`Attached build ${newest.attributes.version}`);
  attached = newest;
}
if (!attached) missing.push('build');

// Notes for Apple's reviewer. Anyone can create an account (Sign in with Apple, Google or an email code),
// so no demo account is needed.
if (hasFeed && !useAccount) missing.push('repo secret REVIEW_ACCOUNT (the review account email, a space, then its 6-digit code)');
const FEED_NOTES = [
  'Sign in: tap Get started, then Continue with email. Enter the account email above, then the 6-digit code given as the password. No email is sent.',
  'The Feed tab shows only Volunteers this person has met: both checked in to the same in-person project. This account has met sample Volunteers (names end in "Demo").',
  'User content in the Feed is limited to a profile photo and name. There are no posts, comments or chat; "Say thanks" sends a fixed message.',
  'Report and block: open a person in the Feed > Report this profile > Block them too. Reports go to our national team, who can hide a profile or suspend an account. Unblock: Profile > Feed settings.',
  'Sign-up with a new account: the choices under "I am a" open after the birthday is entered. Profile > Change club moves an account to another club at once.',
  'Sign in with Apple and Hide My Email: the app offers to add a usual email, to find points from our old app. It is optional: "Not now" goes on, and nothing is held back without it.',
  'Hide yourself: Profile > Feed settings. Volunteers under 18 start hidden. Offensive words in names and bios are refused.',
  'Terms and Privacy policy: on the sign-in screen, before the Feed opens the first time, and in Profile.',
  'Check-in only works at a project location in Sri Lanka during the project, so it cannot be tried remotely.',
  'Account deletion: Profile > Delete my account (please use an account of your own for this, not the one above).',
].join('\n');
const REVIEW_NOTES = process.env.REVIEW_NOTES || (hasFeed && FEED_NOTES) || [
  'No demo account is needed: anyone can create a free Volunteer account in the app.',
  'Tap Get started, then use Sign in with Apple (or Continue with email: a 6-digit code is emailed to any address you can read).',
  'Fill in your details, pick "District club", then "Colombo District Club": it has sample projects (names start with "Demo:") so you can open a project, RSVP, see points, gems and rewards.',
  'Check-in only works within about 150 m of a project location, so it cannot be tried away from Sri Lanka.',
  'Account deletion: Profile > Delete account.',
].join('\n');
try {
  const rd = await asc('GET', `/v1/appStoreVersions/${vid}/appStoreReviewDetail`);
  const a = rd.data?.attributes ?? {};
  log(`Review details: contact ${a.contactFirstName ?? '?'} ${a.contactLastName ?? ''}, demo account required ${a.demoAccountRequired}, notes ${a.notes ? 'set' : 'empty'}`);
  if (MODE !== 'check' && rd.data) {
    await asc('PATCH', `/v1/appStoreReviewDetails/${rd.data.id}`, { data: { type: 'appStoreReviewDetails', id: rd.data.id, attributes: { demoAccountRequired: useAccount, demoAccountName: useAccount ? reviewName : null, demoAccountPassword: useAccount ? reviewCode : null, notes: REVIEW_NOTES } } });
    log(`Review details: ${useAccount ? 'review account set' : 'no demo account needed'}, notes set`);
  }
} catch (e) { log(`Review details: ${e.message.slice(0, 300)}`); }

// The Feed counts as social media in Apple's age rating questions (product owner's answer, 25 Dec 2026): 13+.
if (hasFeed) {
  try {
    const open = (await asc('GET', `/v1/apps/${APP_ID}/appInfos`)).data.find((i) => ['PREPARE_FOR_SUBMISSION', 'DEVELOPER_REJECTED', 'REJECTED', 'METADATA_REJECTED'].includes(i.attributes.state ?? i.attributes.appStoreState));
    if (!open) throw new Error('no app info can be edited right now');
    let age = (await asc('GET', `/v1/appInfos/${open.id}/ageRatingDeclaration`)).data;
    if (MODE !== 'check' && !age.attributes.socialMedia)
      age = (await asc('PATCH', `/v1/ageRatingDeclarations/${age.id}`, { data: { type: 'ageRatingDeclarations', id: age.id, attributes: { socialMedia: true } } })).data;
    log(`Age rating question "Social media": ${age.attributes.socialMedia ? 'yes' : 'no'}`);
    if (!age.attributes.socialMedia) missing.push('age rating answer "Social media: yes"');
  } catch (e) {
    log(`Age rating: ${e.message.slice(0, 300)}`);
    missing.push('age rating answer "Social media: yes"');
  }
}

// Release by hand after approval (so demo data can be removed first), unless RELEASE_TYPE says otherwise.
log(`Release type: ${version.attributes.releaseType}`);
if (MODE !== 'check' && process.env.RELEASE_TYPE && version.attributes.releaseType !== process.env.RELEASE_TYPE) {
  await asc('PATCH', `/v1/appStoreVersions/${vid}`, { data: { type: 'appStoreVersions', id: vid, attributes: { releaseType: process.env.RELEASE_TYPE } } });
  log(`Release type set to ${process.env.RELEASE_TYPE}`);
}

log(missing.length ? `MISSING: ${missing.join(', ')}` : 'Nothing obviously missing.');

if (MODE === 'submit') {
  if (missing.length) { log('Not submitting: fix the missing items first.'); process.exit(1); }
  const sub = (await asc('POST', '/v1/reviewSubmissions', { data: { type: 'reviewSubmissions', attributes: { platform: 'IOS' }, relationships: { app: { data: { type: 'apps', id: APP_ID } } } } })).data;
  await asc('POST', '/v1/reviewSubmissionItems', { data: { type: 'reviewSubmissionItems', relationships: { reviewSubmission: { data: { type: 'reviewSubmissions', id: sub.id } }, appStoreVersion: { data: { type: 'appStoreVersions', id: vid } } } } });
  const done = await asc('PATCH', `/v1/reviewSubmissions/${sub.id}`, { data: { type: 'reviewSubmissions', id: sub.id, attributes: { submitted: true } } });
  log(`Submitted for review: ${done.data.attributes.state}`);
}
