import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as R from './releases.js';

const rel = (code, name, extra = {}) => ({ version_code: code, version_name: name, status: 'published', base_code: code, for_code: null, ...extra });
const releases = [
  rel(17, '2.7.1'), rel(22, '2.7.6'), rel(230, '2.7.7', { rollback_allowed: true }),
  rel(231, '2.7.6-r231', { base_code: 22, for_code: 230 }), rel(240, '2.7.8', { status: 'draft' }),
];

test('objectName matches tools/publish-apk.mjs', () => {
  assert.equal(R.objectName(230, 'abcdef0123456789'), 'ShiftLedger-230-abcdef01.apk');
});

test('kind: normal release vs rollback build', () => {
  assert.equal(R.isRollbackBuild(releases[2]), false);
  assert.equal(R.isRollbackBuild(releases[3]), true);
  assert.equal(R.isRollbackBuild({ version_code: 5 }), false); // old row without base_code
  assert.match(R.kindLabel(releases[3], releases), /2\.7\.6.*2\.7\.7/);
});

test('target = forced base, else newest published normal release (drafts and rollback builds skipped)', () => {
  assert.equal(R.latestRelease(releases).version_code, 230);
  assert.equal(R.targetBase({ releases, force_base: null }), 230);
  assert.equal(R.targetBase({ releases, force_base: 22 }), 22);
  assert.equal(R.targetBase({ releases: [], force_base: null }), null);
});

test('user status: app heartbeat, rollback build, old app by its last day, unknown', () => {
  assert.equal(R.userStatus({ version_code: 230, base_code: 230 }, releases, 230).key, 'on');
  assert.equal(R.userStatus({ version_code: 22, base_code: 22 }, releases, 230).key, 'behind');
  assert.equal(R.userStatus({ version_code: 240, base_code: 240 }, releases, 230).key, 'ahead');
  assert.equal(R.userStatus({ version_code: 231, base_code: 22 }, releases, 230).key, 'rollback');
  assert.equal(R.userStatus({ version_code: 231, base_code: 22 }, releases, 22).key, 'on');
  assert.equal(R.userStatus({ day_version: '2.7.6' }, releases, 230).key, 'behind');
  assert.equal(R.userStatus({ day_version: '2.7.7' }, releases, 230).key, 'on');
  assert.equal(R.userStatus({}, releases, 230).key, 'unknown');
});

test('summary counts approved people only', () => {
  const installs = [
    { approved: true, version_code: 230, base_code: 230 },
    { approved: true, version_code: 22, base_code: 22 },
    { approved: true, version_code: 231, base_code: 22 },
    { approved: true },
    { approved: false, version_code: 230, base_code: 230 },
  ];
  assert.deepEqual(R.summary(installs, releases, 230), { total: 4, on: 1, behind: 1, ahead: 0, rollback: 1, unknown: 1 });
});

test('upload validation', () => {
  const file = { name: 'ShiftLedger-2.7.8.apk', size: 3_500_000 };
  const ok = { file, code: '240', name: '2.7.8', notes: '', title: '', base: '', for: '' };
  assert.equal(R.validateUpload(ok), null);
  assert.ok(R.validateUpload({ ...ok, file: null }));
  assert.ok(R.validateUpload({ ...ok, file: { name: 'x.zip', size: 1 } }));
  assert.ok(R.validateUpload({ ...ok, file: { name: 'x.apk', size: R.MAX_SIZE + 1 } }));
  assert.ok(R.validateUpload({ ...ok, code: '0' }));
  assert.ok(R.validateUpload({ ...ok, code: '2.5' }));
  assert.ok(R.validateUpload({ ...ok, name: 'x'.repeat(33) }));
  assert.ok(R.validateUpload({ ...ok, base: '22' })); // only one of the two codes
  assert.equal(R.validateUpload({ ...ok, code: '231', base: '22', for: '230' }), null);
  assert.ok(R.validateUpload({ ...ok, code: '229', base: '22', for: '230' })); // must be above "over"
  assert.ok(R.validateUpload({ ...ok, code: '232', base: '230', for: '230' })); // must contain an older version
});

test('delete warning only for the forced version\'s last build', () => {
  assert.equal(R.deleteWarning(releases[2], { releases, force_base: null }), null);
  assert.ok(R.deleteWarning(releases[2], { releases, force_base: 230 }));
  assert.equal(R.deleteWarning(releases[1], { releases, force_base: 22 }), null); // 231 is another build of 22
});

test('users above a forced version without a rollback build are listed', () => {
  const installs = [{ version_code: 230, base_code: 230 }, { version_code: 17, base_code: 17 }, { version_code: 231, base_code: 22 }];
  assert.deepEqual(R.needRollbackBuild(installs, { releases }, 22).map((u) => u.version_code), []); // 231 goes over 230
  assert.deepEqual(R.needRollbackBuild(installs, { releases }, 17).map((u) => u.version_code), [230, 231]);
});

test('missing migration 0007 is recognised', () => {
  assert.ok(R.missing0007({ code: 'PGRST202', message: 'Could not find the function public.release_admin_list' }));
  assert.ok(R.missing0007({ message: 'Could not find the function public.release_installs without parameters in the schema cache' }));
  assert.ok(!R.missing0007({ code: '42501', message: 'admin only' }));
});

test('one person: what can be sent and which buttons are on', () => {
  assert.deepEqual(R.sendable(releases).map((r) => r.version_code), [240, 230, 22, 17]); // draft yes, rollback build no
  const pub = releases[2], draft = releases[4];
  assert.deepEqual(R.personActions({ version_code: 22 }, pub), { require: true, test: true, show: true, cancel: false });
  assert.deepEqual(R.personActions({ version_code: 230 }, pub), { require: false, test: false, show: false, cancel: false });
  assert.equal(R.personActions({ version_code: 230 }, draft).show, false); // a draft is shown only through an invitation
  assert.equal(R.personActions({ version_code: 230, invite: { version_code: 240 } }, draft).show, true);
  assert.equal(R.personActions({}, pub).require, true); // old app, version unknown
  assert.equal(R.hasInvites([{ id: 1 }]), false);
  assert.equal(R.hasInvites([{ id: 1, invite: null }]), true);
  assert.equal(R.inviteLabel(null, releases), null);
  assert.match(R.inviteLabel({ version_code: 240, kind: 'test' }, releases).text, /2\.7\.8|240/);
  assert.equal(R.inviteLabel({ version_code: 230, kind: 'required', installed_at: 'x' }, releases).cls, 'DONE');
});
