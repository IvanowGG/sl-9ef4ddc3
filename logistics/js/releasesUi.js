// "Обновления" (admin only): app releases, rollback builds, the forced version, who runs which version, upload.
import { h, card, table, td, fullName, ROLE } from './dom.js';
import { tr, locale } from './i18n.js';
import { TZ } from './agg.js';
import * as R from './releases.js';

// Filter of the users table lives for the visit (the 60 s refresh keeps it).
const state = { users: 'all', who: null, send: null, note: '' };
const when = (iso) => (iso ? new Date(iso).toLocaleString(locale(), { timeZone: TZ, dateStyle: 'short', timeStyle: 'short' }) : '—');

/** ctx: { backend, me, toast, reload } */
export async function renderReleases(main, { backend, me, toast, reload }) {
  if (me.role !== 'admin') { main.replaceChildren(h('p', { class: 'muted' }, tr('Само за администратор.', 'Administrators only.'))); return; }
  let list, installs;
  try {
    [list, installs] = await Promise.all([backend.releases(), backend.installs()]);
  } catch (e) {
    main.replaceChildren(card(tr('Обновления', 'Updates'), h('p', { class: 'error' }, e.message)));
    return;
  }
  if (list == null || installs == null) {
    main.replaceChildren(card(tr('Обновления', 'Updates'),
      h('p', { class: 'notice' }, tr('Сървърът още няма управлението на версиите. Пусни supabase/migrations/0007_release_manager.sql в Supabase SQL editor.',
        'The server has no release manager yet. Run supabase/migrations/0007_release_manager.sql in the Supabase SQL editor.'))));
    return;
  }
  const releases = list.releases || [];
  const target = R.targetBase(list);
  const targetName = R.nameOf(releases, target);

  /** Run an action, toast, reload. */
  const act = async (btn, fn, ok) => {
    if (btn) btn.disabled = true;
    try { await fn(); toast(ok); await reload(); } catch (e) { toast(e.message, true); if (btn) btn.disabled = false; }
  };
  const button = (label, onclick, cls = 'small ghost') => { const b = h('button', { type: 'button', class: cls }, label); b.onclick = () => onclick(b); return b; };

  main.replaceChildren(
    forceCard(),
    releasesCard(),
    state.who != null ? whoCard() : null,
    usersCard(),
    uploadCard(),
  );

  // ---- 1. forced version
  function forceCard() {
    const s = R.summary(installs, releases, target);
    const forced = list.force_base != null;
    const stuck = forced ? R.needRollbackBuild(installs, list, list.force_base) : [];
    return card(tr('Принудителна версия', 'Forced version'),
      forced
        ? h('p', null, tr('Всички трябва да са на ', 'Everybody must be on '), h('strong', null, targetName),
          h('span', { class: 'badge warn' }, tr('принудена', 'forced')), ' ', h('span', { class: 'muted small' }, when(list.force_set_at)), ' ',
          button(tr('Спри принуждаването', 'Stop forcing'), (b) => act(b, () => backend.forceRelease(null), tr('Принуждаването е спряно.', 'Forcing stopped.')), 'small'))
        : h('p', null, tr('Няма принудена версия – всеки получава най-новата публикувана (', 'No forced version – everybody gets the newest published one ('), h('strong', null, targetName), ').'),
      h('p', null, tr(`${s.on} от ${s.total} са на ${targetName}`, `${s.on} of ${s.total} are on ${targetName}`),
        s.behind ? h('span', { class: 'badge warn' }, tr(`${s.behind} изостават`, `${s.behind} behind`)) : null,
        s.rollback ? h('span', { class: 'badge' }, tr(`${s.rollback} на върната версия`, `${s.rollback} rolled back`)) : null,
        s.ahead ? h('span', { class: 'badge' }, tr(`${s.ahead} на по-нова`, `${s.ahead} newer`)) : null,
        s.unknown ? h('span', { class: 'badge' }, tr(`${s.unknown} неизвестни`, `${s.unknown} unknown`)) : null),
      stuck.length ? h('p', { class: 'notice' }, tr(
        `${stuck.length} души са на по-висок код и Android не им позволява да слязат без връщаща сборка. Направи я с: node tools/publish-apk.mjs (rollback build) и я публикувай.`,
        `${stuck.length} people are on a higher code and Android won't let them go down without a rollback build. Make one with node tools/publish-apk.mjs (rollback build) and publish it.`)) : null);
  }

  // ---- 2. releases
  function releasesCard() {
    const rows = releases.map((r) => {
      const rb = R.isRollbackBuild(r);
      const st = r.status || 'published';
      const isTarget = R.baseOf(r) === target;
      return h('tr', { 'data-release': r.version_code, class: st === 'published' ? '' : 'muted' },
        td(String(r.version_code), true),
        td(h('span', null, h('strong', null, r.version_name), isTarget ? h('span', { class: 'badge DONE' }, list.force_base != null ? tr('принудена', 'forced') : tr('текуща', 'current')) : null,
          r.title ? h('div', { class: 'small' }, r.title) : null,
          r.notes ? h('div', { class: 'small muted', style: 'white-space:pre-wrap;max-width:28rem' }, r.notes) : null)),
        td(R.kindLabel(r, releases)),
        td(h('span', { class: `badge ${st === 'published' ? 'DONE' : 'warn'}` }, R.statusLabel(st))),
        td(r.required ? h('span', { class: 'badge warn' }, tr('задължителна', 'required')) : tr('по избор', 'optional')),
        td(rb ? '—' : r.rollback_allowed ? tr('да', 'yes') : tr('не', 'no')),
        td(R.sizeMb(r.size_bytes), true),
        td(when(r.created_at)),
        td(h('a', { href: '#', onclick: (e) => { e.preventDefault(); state.who = state.who === r.version_code ? null : r.version_code; reload(); } }, String(r.users ?? R.usersOn(installs, r.version_code).length)), true),
        td(h('span', { class: 'actions', style: 'flex-wrap:wrap;white-space:normal' }, ...actions(r))));
    });
    return card(tr('Версии', 'Releases'),
      h('p', { class: 'muted small' }, tr(
        'Връщащата сборка е старата версия, компилирана с по-висок код, за да мине върху новата (Android не позволява по-нисък код). Приложението я предлага само ако версията, върху която се слага, позволява връщане.',
        'A rollback build is the old version compiled with a higher code so it installs over the newer one (Android refuses a lower code). The app offers it only when the release it goes over allows going back.')),
      table([{ label: tr('Код', 'Code'), num: true }, tr('Версия', 'Version'), tr('Вид', 'Kind'), tr('Статус', 'Status'), tr('Обновяване', 'Update'),
        tr('Връщане', 'Going back'), { label: tr('Размер', 'Size'), num: true }, tr('Дата', 'Date'), { label: tr('Хора', 'Users'), num: true }, ''],
      rows, { scroll: true, empty: tr('Няма публикувани версии.', 'No releases yet.') }));
  }

  function actions(r) {
    const code = r.version_code;
    const st = r.status || 'published';
    const rb = R.isRollbackBuild(r);
    const out = [];
    out.push(button(tr('Преименувай', 'Rename'), (b) => {
      const name = prompt(tr('Име на версията (видимо в приложението, 1–32 знака):', 'Version name (shown in the app, 1–32 characters):'), r.version_name);
      if (name == null) return;
      const title = prompt(tr('Заглавие (по избор, до 80 знака):', 'Title (optional, up to 80 characters):'), r.title || '');
      if (title == null) return;
      act(b, () => backend.editRelease(code, { name: name.trim().slice(0, 32), title: title.slice(0, 80) }), tr('Преименувано.', 'Renamed.'));
    }));
    out.push(button(tr('Бележки', 'Notes'), (b) => {
      const notes = prompt(tr('Какво е новото (до 2000 знака):', 'What is new (up to 2000 characters):'), r.notes || '');
      if (notes == null) return;
      act(b, () => backend.editRelease(code, { notes: notes.slice(0, 2000) }), tr('Бележките са запазени.', 'Notes saved.'));
    }));
    out.push(button(r.required ? tr('Направи по избор', 'Make optional') : tr('Направи задължителна', 'Make required'),
      (b) => act(b, () => backend.editRelease(code, { required: !r.required }), r.required ? tr('Вече е по избор.', 'Now optional.') : tr('Вече е задължителна.', 'Now required.'))));
    if (!rb) {
      out.push(button(r.rollback_allowed ? tr('Забрани връщане', 'Forbid going back') : tr('Позволи връщане', 'Allow going back'),
        (b) => act(b, () => backend.editRelease(code, { rollback: !r.rollback_allowed }), r.rollback_allowed ? tr('Връщането е забранено.', 'Going back forbidden.') : tr('Връщането е позволено.', 'Going back allowed.'))));
    }
    if (st !== 'published') out.push(button(tr('Публикувай', 'Publish'), (b) => act(b, () => backend.editRelease(code, { status: 'published' }), tr('Публикувана.', 'Published.')), 'small'));
    if (st === 'published') out.push(button(tr('Скрий', 'Unpublish'), (b) => {
      if (!confirm(tr(`Да се скрие ли ${r.version_name}? Приложенията спират да я предлагат.`, `Hide ${r.version_name}? The apps stop offering it.`))) return;
      act(b, () => backend.editRelease(code, { status: 'hidden' }), tr('Скрита.', 'Hidden.'));
    }));
    if (st !== 'draft') out.push(button(tr('Чернова', 'Draft'), (b) => act(b, () => backend.editRelease(code, { status: 'draft' }), tr('Върната в чернова.', 'Back to draft.'))));
    if (st === 'published' && R.baseOf(r) !== list.force_base) {
      out.push(button(tr('Принуди всички', 'Force everyone'), (b) => {
        const base = R.baseOf(r);
        const stuck = R.needRollbackBuild(installs, list, base);
        const msg = tr(`Всички приложения ще трябва да минат на ${R.nameOf(releases, base)} (задължително, щом смяната свърши).`,
          `Every app will have to move to ${R.nameOf(releases, base)} (required, as soon as the shift ends).`)
          + (stuck.length ? tr(`\n\n${stuck.length} души са на по-висок код: те ще минат само ако има публикувана връщаща сборка с по-висок код.`,
            `\n\n${stuck.length} people are on a higher code: they can only move if a published rollback build with a higher code exists.`) : '');
        if (!confirm(msg)) return;
        act(b, () => backend.forceRelease(base), tr('Принудено.', 'Forced.'));
      }, 'small'));
    }
    out.push(button(tr('Изтрий', 'Delete'), (b) => {
      const warn = R.deleteWarning(r, list);
      if (!confirm(tr(`Да се изтрие ли ${r.version_name} (код ${code}) и файлът ѝ? Това не може да се върне.`, `Delete ${r.version_name} (code ${code}) and its file? This cannot be undone.`) + (warn ? `\n\n${warn}` : ''))) return;
      act(b, () => backend.deleteRelease(code), tr('Изтрита.', 'Deleted.'));
    }, 'small ghost bad'));
    return out;
  }

  // ---- "who is on it"
  function whoCard() {
    const code = state.who;
    const on = R.usersOn(installs, code);
    return card(tr(`На код ${code}`, `On code ${code}`),
      on.length ? h('ul', null, on.map((u) => h('li', null, fullName(u), ' ', h('span', { class: 'muted small' }, when(u.seen_at)))))
        : h('p', { class: 'muted' }, tr('Никое приложение не е докладвало този код (по-старите версии не докладват).', 'No app reported this code (older versions do not report).')),
      h('button', { type: 'button', class: 'small ghost', onclick: () => { state.who = null; reload(); } }, tr('Затвори', 'Close')));
  }

  // ---- 3. users
  function usersCard() {
    const ready = R.hasInvites(installs);
    const options = R.sendable(releases);
    const chosen = options.find((r) => r.version_code === state.send) || options[0] || null;
    const pick = h('select', { 'data-send': '1' }, ...options.map((r) => h('option', { value: String(r.version_code) },
      `${r.version_name} (${r.version_code})${r.status === 'draft' ? tr(' · чернова', ' · draft') : ''}`)));
    if (chosen) pick.value = String(chosen.version_code);
    pick.onchange = () => { state.send = Number(pick.value); reload(); };
    const note = h('input', { type: 'text', maxlength: '300', placeholder: tr('Бележка към човека (по избор)', 'Note to the person (optional)') });
    note.value = state.note;
    note.oninput = () => { state.note = note.value; };
    const personButtons = (u) => {
      if (!ready || !chosen) return [];
      const can = R.personActions(u, chosen);
      const send = (kind, ok) => (b) => act(b, () => backend.inviteRelease(u.id, chosen.version_code, kind, state.note.trim()), ok);
      const mk = (label, on, fn, cls) => { const b = button(label, fn, cls); b.disabled = !on; return b; };
      return [
        mk(tr('Направи задължителна', 'Make required'), can.require, (b) => {
          if (confirm(tr(`${fullName(u)} ще трябва да инсталира ${chosen.version_name}. Продължи?`, `${fullName(u)} will have to install ${chosen.version_name}. Continue?`))) send('required', tr('Изпратено като задължителна.', 'Sent as required.'))(b);
        }),
        mk(tr('Покани за тест', 'Invite to test'), can.test, send('test', tr('Поканата е изпратена.', 'Invitation sent.'))),
        mk(tr('Покажи прозореца', 'Show the window'), can.show, send('show', tr('Прозорецът ще се отвори на телефона.', 'The window will open on the phone.'))),
        can.cancel ? button(tr('Махни', 'Remove'), (b) => act(b, () => backend.cancelInvite(u.id), tr('Махнато.', 'Removed.')), 'small ghost bad') : null,
      ].filter(Boolean);
    };
    const inviteLine = (u) => { const l = R.inviteLabel(u.invite, releases); return l ? h('div', { style: 'margin-top:.25rem' }, h('span', { style: 'margin-left:0', class: `badge ${l.cls}` }, l.text), h('div', { class: 'small muted' }, when(l.at), u.invite.note ? ` · ${u.invite.note}` : '')) : null; };
    const rows = installs
      .map((u) => ({ u, s: R.userStatus(u, releases, target) }))
      .filter(({ s }) => state.users === 'all' || s.key !== 'on')
      .map(({ u, s }) => h('tr', { 'data-user': u.id, class: u.approved === false ? 'muted' : '' },
        td(ready ? h('div', { style: 'white-space:normal;width:min(21rem,72vw)' }, h('strong', null, fullName(u)), inviteLine(u),
          h('div', { class: 'actions', style: 'flex-wrap:wrap;justify-content:flex-start;margin-top:.35rem' }, ...personButtons(u))) : fullName(u)),
        td(ROLE[u.role] || u.role),
        td(s.source === 'app' ? h('span', null, s.name || '—', h('span', { class: 'muted small' }, ` (${s.code}${s.base !== s.code ? ` → ${R.nameOf(releases, s.base)}` : ''})`))
          : s.source === 'day' ? h('span', { class: 'muted' }, tr(`последен ден качен с v${s.name}`, `last day uploaded with v${s.name}`)) : '—'),
        td(s.source === 'app' ? when(u.seen_at) : s.source === 'day' ? when(u.day_at) : '—'),
        td(h('span', { class: `badge ${s.key === 'on' ? 'DONE' : s.key === 'behind' ? 'warn' : ''}` }, R.userStatusLabel(s.key)))));
    const seg = (k, label) => h('button', { type: 'button', class: state.users === k ? 'on' : '', onclick: () => { state.users = k; reload(); } }, label);
    return card(tr('Кой на коя версия е', 'Who runs which version'),
      h('div', { class: 'row' }, h('span', { class: 'seg' }, seg('all', tr('Всички', 'All')), seg('off', tr(`Не са на ${targetName}`, `Not on ${targetName}`)))),
      ready ? h('div', { class: 'row' }, h('label', { class: 'inline' }, tr('Изпрати на един човек: ', 'Send to one person: '), pick), h('span', { style: 'flex:1' }, note)) : null,
      ready ? h('p', { class: 'muted small' }, tr('Избери версията и натисни бутона до човека. Чернова вижда само поканеният. Телефонът я получава, щом приложението се отвори, или до няколко минути, ако е отворено.',
        'Choose the version, then press the button next to the person. Only the invited person sees a draft. The phone gets it when the app is opened, or within minutes if it is open.'))
        : h('p', { class: 'notice' }, tr('За бутоните „само за един човек“ пусни supabase/migrations/0008_release_invites.sql в Supabase SQL editor.',
          'For the one-person buttons run supabase/migrations/0008_release_invites.sql in the Supabase SQL editor.')),
      table([tr('Име', 'Name'), tr('Роля', 'Role'), tr('Версия', 'Version'), tr('Видян', 'Seen'), tr('Статус', 'Status')], rows,
        { scroll: true, empty: tr('Всички са на целевата версия.', 'Everybody is on the target version.') }),
      h('p', { class: 'muted small' }, tr('Приложенията от 2.7.7 нататък докладват версията си при всяка проверка за обновления; по-старите се виждат само по версията на последния качен ден.',
        'Apps from 2.7.7 on report their version at every update check; older ones are only seen by the version of their last uploaded day.')));
  }

  // ---- 4. upload
  function uploadCard() {
    const file = h('input', { type: 'file', accept: '.apk,application/vnd.android.package-archive' });
    const code = h('input', { type: 'number', min: '1', step: '1', placeholder: '240', style: 'width:7rem' });
    const name = h('input', { type: 'text', maxlength: '32', placeholder: '2.7.8', style: 'width:8rem' });
    const title = h('input', { type: 'text', maxlength: '80', placeholder: tr('Заглавие (по избор)', 'Title (optional)') });
    const notes = h('textarea', { rows: '3', maxlength: '2000', placeholder: tr('Какво е новото', 'What is new'), style: 'width:100%' });
    const required = h('input', { type: 'checkbox' });
    const rollback = h('input', { type: 'checkbox' });
    const status = h('select', null, h('option', { value: 'published' }, tr('Публикувай веднага', 'Publish now')), h('option', { value: 'draft' }, tr('Чернова', 'Draft')));
    const base = h('input', { type: 'number', min: '1', step: '1', placeholder: '22', style: 'width:6rem' });
    const over = h('input', { type: 'number', min: '1', step: '1', placeholder: '230', style: 'width:6rem' });
    const err = h('p', { class: 'error small' });
    const send = h('button', { type: 'submit' }, tr('Качи', 'Upload'));
    const form = h('form', {
      onsubmit: async (e) => {
        e.preventDefault();
        const f = { file: file.files[0], code: code.value, name: name.value, title: title.value, notes: notes.value, base: base.value, for: over.value };
        const bad = R.validateUpload(f);
        err.textContent = bad || '';
        if (bad) return;
        await act(send, () => backend.uploadRelease(f.file, {
          code: Number(f.code), name: f.name.trim(), title: f.title, notes: f.notes, required: required.checked, rollback: rollback.checked,
          status: status.value, base: f.base ? Number(f.base) : null, for: f.for ? Number(f.for) : null,
        }), tr('Качено.', 'Uploaded.'));
      },
    },
    h('div', { class: 'row' }, h('label', { class: 'inline' }, 'APK ', file)),
    h('div', { class: 'row' },
      h('label', { class: 'inline' }, tr('Код ', 'Code '), code),
      h('label', { class: 'inline' }, tr('Име ', 'Name '), name),
      h('label', { class: 'inline', style: 'flex:1' }, title)),
    h('div', { class: 'row' }, notes),
    h('div', { class: 'row' },
      h('label', { class: 'inline' }, required, tr(' задължителна', ' required')),
      h('label', { class: 'inline' }, rollback, tr(' позволи връщане от нея', ' allow going back from it')),
      status),
    h('details', null, h('summary', null, tr('Връщаща сборка (по избор)', 'Rollback build (optional)')),
      h('div', { class: 'row' },
        h('label', { class: 'inline' }, tr('съдържа код ', 'contains code '), base),
        h('label', { class: 'inline' }, tr('слага се върху код ', 'goes over code '), over))),
    err, send);
    return card(tr('Качи нова версия', 'Upload a new version'),
      h('p', { class: 'muted small' }, tr('Кодът трябва да е същият като в APK-то (приложението проверява кода, sha-256 и подписа преди инсталация). Новите версии са в стъпки по 10 (2.7.7 = 230).',
        'The code must match the APK (the app checks the code, sha-256 and signature before installing). New releases go in steps of 10 (2.7.7 = 230).')),
      form);
  }
}
