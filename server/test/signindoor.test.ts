// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// THE SIGN-IN PAGE AFTER A REFUSAL (findings 1250 to 1254). web/play.js is run here as the browser runs it,
// against a page of a few elements: what does the player read, and what does the next click send?
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';

const src = readFileSync(join(import.meta.dirname, '..', 'web', 'play.js'), 'utf8');

class El {
  html = ''; textContent = ''; hidden = false; className = ''; value = ''; id = ''; href = ''; search = ''; children: El[] = [];
  on: Record<string, ((e: unknown) => void)[]> = {}; onclick: unknown = null; focused = false;
  get innerHTML(): string { return this.html; }
  set innerHTML(v: string) {
    this.html = v; this.children = [];
    for (const m of v.matchAll(/<(a|input|button)\b([^>]*)>/g)) {
      const e = new El(); const at = (n: string) => new RegExp(`\\b${n}="([^"]*)"`).exec(m[2]!)?.[1] ?? '';
      e.id = at('id'); e.className = at('class'); e.value = at('value').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
      if (at('href')) e.href = new URL(at('href').replace(/&amp;/g, '&'), 'https://play.example.test/').href;
      this.children.push(e);
    }
  }
  addEventListener(t: string, f: (e: unknown) => void) { (this.on[t] ??= []).push(f); }
  fire(t: string, e: unknown = { preventDefault() {}, target: this }) { for (const f of this.on[t] ?? []) f(e); }
  all(): El[] { return this.children.flatMap((c) => [c, ...c.all()]); }
  prepend(e: El) { this.children.unshift(e); }
  querySelectorAll(s: string): El[] { return this.all().filter((e) => s === 'a.prov' ? e.className.split(' ').includes('prov') : s === '#' + e.id); }
  closest(s: string): El | null { return s === 'a.prov' && this.className.split(' ').includes('prov') ? this : null; }
  focus() { this.focused = true; }
  setAttribute() {}
}

interface Opts { hash?: string; search?: string; session?: Record<string, string>; local?: Record<string, string>; cookies?: boolean; device?: { fine: boolean; coarse: boolean; points: number; w: number; h: number }; auth?: Record<string, unknown>; answer?: (u: string) => 'hang' | { ok: boolean; status: number; json: () => Promise<unknown> } | undefined }
export async function door(o: Opts = {}) {
  const top = new El(); for (const id of ['note', 'name', 'options', 'noclient', 'needPapers']) { const e = new El(); e.id = id; top.children.push(e); }
  const store = (init: Record<string, string>) => { const m = new Map(Object.entries(init)); return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, String(v)), removeItem: (k: string) => void m.delete(k) }; };
  const session = store(o.session ?? {}), local = store(o.local ?? {}); const went: string[] = [];
  const location = { origin: 'https://play.example.test', host: 'play.example.test', pathname: '/play', search: o.search ?? '', hash: o.hash ?? '', get href() { return 'https://play.example.test/play'; }, set href(v: string) { went.push(v); } };
  const auth = { providers: ['discord', 'google'], allowRegistration: true, inviteRequired: true, inviteHelpUrl: 'https://discord.gg/aBcDeFgHiJ', hostedFiles: 'invited', ...o.auth };
  const document = { title: '', querySelector: (s: string) => top.all().find((e) => s === '#' + e.id) ?? null, createElement: () => new El() };
  const g: Record<string, unknown> = {
    document, location, URL, URLSearchParams, console, JSON, Date, setTimeout,
    navigator: { userAgent: 'Chrome/140', userAgentData: { brands: [{ brand: 'Chromium' }] }, maxTouchPoints: o.device?.points ?? 0, cookieEnabled: true },
    matchMedia: (q: string) => ({ matches: q === '(any-pointer: fine)' ? o.device?.fine ?? true : /coarse/.test(q) && (o.device?.coarse ?? false) }),
    innerWidth: o.device?.w ?? 1280, innerHeight: o.device?.h ?? 900, isSecureContext: true,
    WebAssembly: { Memory: class {} }, history: { replaceState() {} },
    AbortSignal: { timeout: (ms: number) => ({ ms }) },
    fetch: async (u: string, f: { signal?: unknown } = {}) => {
      const a = o.answer?.(u);
      if (a === 'hang') { if (f.signal) throw new Error('timed out'); return new Promise((_, no) => setTimeout(() => no(new Error('much later')), 600)); }
      return a ?? { ok: true, status: 200, json: async () => (u.includes('/auth/providers') ? auth : {}) };
    },
  };
  g.window = g; g.self = g;
  // A browser told to refuse cookies refuses storage with them: reading the property throws (seen in Chromium,
  // where navigator.cookieEnabled still says true).
  for (const [k, v] of [['sessionStorage', session], ['localStorage', local]] as const)
    Object.defineProperty(g, k, { enumerable: true, get() { if (o.cookies === false) throw new Error('SecurityError'); return v; } });
  vm.runInNewContext(src.replace('(async () => {', 'globalThis.done = (async () => {'), g);
  await Promise.race([(g as { done?: Promise<void> }).done, new Promise((r) => setTimeout(r, 200))]); // a page that waits for good is looked at as it stands
  const by = (id: string) => top.all().find((e) => e.id === id);
  const links = (cls = 'prov') => top.all().filter((e) => e.className.split(' ').includes(cls)).map((e) => e.href);
  return {
    session: session.m, local: local.m, went, links, field: () => by('inviteCode'),
    note: () => (by('note')!.hidden ? '' : by('note')!.html.replace(/<[^>]*>/g, '').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')),
    html: () => by('note')!.html, options: () => by('options')!.html,
    type: (v: string) => { const f = by('inviteCode')!; f.value = v; f.fire('input'); },
    sent: () => links().map((h) => new URL(h).searchParams.get('invite')),
  };
}
const refused = (code: string, invite?: string, more = '') => door({ hash: `#mperror=${code}${more}`, session: invite === undefined ? {} : { 'opentes3:invite': invite } });

test('1250: a wrong code and no code are two different messages, and the wrong one is shown so it can be compared', async () => {
  const none = await refused('invite_required');
  assert.match(none.note(), /no invite code/i);
  const wrong = await refused('invite_required', 'ABCD-EFGH-JKMM');
  assert.match(wrong.note(), /"ABCD-EFGH-JKMM"/, 'the player sees what they typed');
  assert.match(wrong.note(), /Join our Discord/);
  assert.notEqual(wrong.note(), none.note());
  // Shown, never sent again by itself (v1 s176): the field is empty and no link carries it.
  assert.equal(wrong.field()?.value, ''); assert.deepEqual(wrong.sent(), [null, null]);
  assert.equal(wrong.session.has('opentes3:invite'), false);
  const evil = await refused('invite_required', '<img src=x onerror=alert(1)>');
  assert.doesNotMatch(evil.note(), /^$/);
});

test('1250: the link to our Discord typed as the invite code is named for what it is, before a try is spent on it', async () => {
  for (const v of ['https://discord.gg/aBcDeFgHiJ', 'discord.gg/aBcDeFgHiJ', 'aBcDeFgHiJ']) {
    const d = await door(); d.type(v);
    assert.match(d.note(), /link to our Discord, not the invite code/i, v);
    assert.deepEqual(d.sent(), [null, null], `${v} is not sent`);
    d.type('ABCD-EFGH-JKMN');
    assert.deepEqual(d.sent(), ['ABCD-EFGH-JKMN', 'ABCD-EFGH-JKMN']); assert.doesNotMatch(d.note(), /not the invite code/i);
  }
});

test('1251: a locked player is told when to try again and can change the code', async () => {
  const d = await refused('invite_locked', 'WRONG-CODE-5', '&mpwait=700');
  assert.match(d.note(), /12 minutes/); assert.doesNotMatch(d.note(), /with a wrong invite code/i, 'it may have been somebody else on the same network');
  assert.equal(d.field()?.value, 'WRONG-CODE-5', 'the field is there, with the code in it');
  d.type('ABCD-EFGH-JKMN');
  assert.deepEqual(d.sent(), ['ABCD-EFGH-JKMN', 'ABCD-EFGH-JKMN']);
  assert.match((await refused('invite_locked', 'X', '&mpwait=20')).note(), /1 minute\b/);
  assert.match((await refused('invite_locked', 'X')).note(), /a few minutes/, 'an old server sends no time');
});

test('2830: a timed ban says until when; a permanent one and an address made by hand do not', async () => {
  const at = Date.UTC(2031, 5, 15, 12) / 1000;
  assert.match((await refused('banned', undefined, `&mpuntil=${at}`)).note(), /banned from this server until .*2031/);
  for (const more of ['', '&mpuntil=', '&mpuntil=soon', '&mpuntil=<b>1</b>']) assert.equal((await refused('banned', undefined, more)).note(), 'This account is banned from this server.', more);
});

test('1251: after a cancelled sign-in the code is still there to be read and changed', async () => {
  const d = await refused('provider_refused', 'ABCD-EFGH-JKMN');
  assert.equal(d.field()?.value, 'ABCD-EFGH-JKMN'); assert.deepEqual(d.sent(), ['ABCD-EFGH-JKMN', 'ABCD-EFGH-JKMN']);
});

test('an invite link still asks for nothing', async () => {
  const d = await door({ search: '?invite=ABCD-EFGH-JKMN' });
  assert.equal(d.field(), undefined); assert.deepEqual(d.sent(), ['ABCD-EFGH-JKMN', 'ABCD-EFGH-JKMN']); assert.match(d.note(), /ready/);
});

test('1253: the other sign-in is named, with a way to a second account; a refusal without a code says what a returning player did', async () => {
  const d = await refused('other_provider', 'ABCD-EFGH-JKMN', '&mpwith=google&mpfor=discord');
  assert.match(d.note(), /already (play|have an account) here/i); assert.match(d.note(), /Sign in with Google/);
  assert.match(d.html(), /href="\/auth\/discord\/start\?pick=1&amp;second=1&amp;invite=ABCD-EFGH-JKMN"/);
  assert.doesNotMatch((await refused('other_provider', undefined, '&mpwith=evil"><b>&mpfor=javascript:x')).html(), /evil|javascript/);
  assert.doesNotMatch((await refused('other_provider', undefined, '&mpwith=constructor&mpfor=constructor')).html(), /constructor|function/);
  assert.match((await refused('invite_required')).note(), /played here before/i);
});

test('2113: a code typed under "You already have an account here" goes with the link to a second account too', async () => {
  const d = await refused('other_provider', undefined, '&mpwith=google&mpfor=discord'); // came back without a code
  const link = () => new URL(d.links('second')[0]!).searchParams;
  assert.equal(link().get('invite'), null);
  d.type('ABCD-EFGH-JKMN');
  assert.equal(link().get('invite'), 'ABCD-EFGH-JKMN', 'or the next page says that the right code is not the code');
  assert.deepEqual([link().get('second'), link().get('pick')], ['1', '1']);
  d.type(''); assert.equal(link().get('invite'), null);
});

test('1255: a browser that refuses cookies is told so, before the first try and after it', async () => {
  for (const hash of ['', '#mperror=state', '#mperror=invite_required']) {
    const d = await door({ hash, cookies: false });
    assert.match(d.note(), /blocks cookies/i, hash || 'at the door'); assert.match(d.note(), /play\.example\.test/);
    assert.equal(d.links().length, 2, 'the buttons stay');
  }
  assert.doesNotMatch((await door()).note(), /cookies/i);
  assert.match((await refused('state')).note(), /in this tab/);
});

test('1256: the try after a refusal lets the player choose another account at the provider', async () => {
  const pick = (d: Awaited<ReturnType<typeof door>>) => d.links().map((h) => new URL(h).searchParams.get('pick'));
  for (const code of ['invite_required', 'other_provider&mpwith=google&mpfor=discord', 'email_unverified', 'registration_disabled', 'banned', 'link_conflict'])
    assert.deepEqual(pick(await refused(code)), ['1', '1'], code);
  for (const code of ['provider_refused', 'rate', 'network', 'invite_locked']) assert.deepEqual(pick(await refused(code)), [null, null], code);
  assert.deepEqual(pick(await door()), [null, null], 'one click for everybody else, as before');
  const d = await refused('invite_required'); d.type('ABCD-EFGH-JKMN');
  assert.deepEqual([d.sent(), pick(d)], [['ABCD-EFGH-JKMN', 'ABCD-EFGH-JKMN'], ['1', '1']], 'the code and the choice travel together');
});

test('1712: back from the characters to change accounts: the provider is told to ask which one', async () => {
  const d = await door({ hash: '#pick=1' });
  assert.deepEqual(d.links().map((h) => new URL(h).searchParams.get('pick')), ['1', '1']);
  assert.doesNotMatch(d.note(), /did not finish|ended/);
  const plain = await door();
  assert.deepEqual(plain.links().map((h) => new URL(h).searchParams.get('pick')), [null, null], 'everybody else keeps the single click');
});

test('1713: a request that is never answered does not hold up the sign-in, and no answer about it has a button', async () => {
  for (const which of ['/index.html', '/admin/api/state']) {
    const d = await door({ answer: (u) => (u.includes(which) ? 'hang' : undefined) });
    assert.equal(d.links().length, 2, `${which}: the sign-ins are there`);
  }
  const refusal = { ok: false, status: 429, json: async () => ({ error: 'rate' }) };
  for (const a of ['hang', refusal] as const) {
    const d = await door({ answer: (u) => (u.includes('/auth/providers') ? a : undefined) });
    assert.match(d.options(), /no_providers_answer|Could not reach the server/);
    assert.match(d.options(), /id="tryAgain">Try again</);
  }
});

test('1714: a laptop with a touch screen is no phone, however small its window; a phone still is', async () => {
  for (const [w, h] of [[1000, 700], [640, 720], [1536, 730]] as const) {
    const d = await door({ device: { fine: true, coarse: true, points: 10, w, h } });
    assert.equal(d.links().length, 2, `${w}x${h}: ${d.options()}`);
  }
  const phone = await door({ device: { fine: false, coarse: true, points: 5, w: 390, h: 844 } });
  assert.equal(phone.links().length, 0); assert.match(phone.options(), /keyboard and mouse|unsupported_phone/);
});
