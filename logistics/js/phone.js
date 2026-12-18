// Phone → digits in international form → the synthetic login e-mail. Must match public.normalize_phone() in
// supabase/migrations/0001_logistics.sql and the Android app.
export const EMAIL_DOMAIN = 'phone.shiftledger.app';

export function normalizePhone(p) {
  let d = String(p ?? '').replace(/[^0-9]/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  else if (d.startsWith('0') && d.length === 10) d = '359' + d.slice(1);
  else if (d.length === 9 && /^[89]/.test(d)) d = '359' + d;
  return /^[1-9][0-9]{7,14}$/.test(d) ? d : null;
}

export const phoneToEmail = (p) => {
  const d = normalizePhone(p);
  return d ? `${d}@${EMAIL_DOMAIN}` : null;
};

/** 359888123456 → +359 888 123 456 */
export const prettyPhone = (d) => (/^359\d{9}$/.test(d || '') ? `+359 ${d.slice(3, 6)} ${d.slice(6, 9)} ${d.slice(9)}` : d ? '+' + d : '');
