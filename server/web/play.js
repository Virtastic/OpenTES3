// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
//
// THE FRONT DOOR: sign in, then straight into the world.
//
// This page used to link at launcher.html, which is the wrong destination for a self-hosted
// server. The launcher is a CHOOSER, asking whether you want the bundled sample game, your
// own local Morrowind files, or multiplayer, and none of those questions apply to somebody
// who has arrived at your server to play on it. So the sign-in happens here and the game
// page is booted directly.
//
// ONLY THE METHODS THE OPERATOR ENABLED ARE DRAWN. The launcher renders the full provider
// line-up and greys off the ones that are disabled, which suits a storefront advertising
// what is coming. A server's front door is not that: an option nobody here can use is a dead
// end wearing a button.
//
// A separate file because the page's CSP is script-src 'self': inline script does not run.

(async () => {
  const $ = (s) => document.querySelector(s);
  // OT3-721: the words are message codes (l10n.js, generated from server/src/l10n/en.json). A
  // page.* template may carry <b>/<a> markup: it is written with innerHTML, never an argument.
  const T = (c, a) => (window.OMW_L10N ? window.OMW_L10N.t(c, a) : c);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const NICE = { google: 'Google', discord: 'Discord' };
  const ICONS = window.PROVIDER_ICONS || {}; // providers.js; absent = plain labelled buttons

  // OT3-1011: WHAT A NEW PLAYER NEEDS IS THE SERVER'S ANSWER (/auth/providers), never this
  // page's guess. An open beta ([content] serveToAll) needs no invite and no upload; an
  // invite-only server needs the code; a server that hands out no files needs the player's own
  // three master files. Pure (the test runs it in a VM): the <li> of "What you need" as HTML.
  function needPapers(a) {
    const hosted = a && a.hostedFiles;
    const STREAMS = 'the complete game, with its music, voices and video, streams to you from the server.';
    const OWN = '<b>Your own Morrowind.</b> The first time you play, the game asks for Morrowind.esm, '
      + 'Tribunal.esm and Bloodmoon.esm from your Data Files folder, to prove you own it; the rest streams from the server.';
    if (a && a.allowRegistration === false) {
      return '<b>An existing account.</b> This server is not taking new players right now; returning players sign in as usual.';
    }
    if (a && a.inviteRequired) {
      return hosted === 'none'
        ? '<b>Your invite code</b>, the first time you sign in. ' + OWN
        : '<b>Your invite code.</b> Enter it the first time you sign in. That is all: ' + STREAMS + ' Nothing to install or upload.';
    }
    if (hosted === 'all') {
      return '<b>Nothing else.</b> No invite code and no upload: ' + STREAMS + ' Nothing to install.';
    }
    return OWN + (hosted === 'invited' ? ' An invite link from this server skips this step.' : '');
  }

  const note = (msg, kind = '') => {
    const el = $('#note');
    el.setAttribute('role', kind === 'err' ? 'alert' : 'status'); // finding 2048: read out, as it was not
    el.className = `note ${kind}`;
    el.innerHTML = msg;
    el.hidden = !msg;
  };

  // Finding 1713: every request ends, and what only decorates the page does not hold up the sign-in. The three
  // below went one after another with no limit: one that was never answered left "Checking how this server signs
  // people in…" for good.
  const ask = (url, opts, ms) => fetch(url, { ...opts,
    ...(typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? { signal: AbortSignal.timeout(ms) } : {}) });

  // The player app is served from the same origin. Absent (404) means no release has been staged,
  // which is the operator's problem to fix and not something to hide from them. No answer says nothing about it.
  const client = ask('/index.html', { method: 'HEAD' }, 8000).then((r) => r.status !== 404, () => true);
  client.then((there) => { $('#noclient').hidden = there; });

  // PLAIN HTTP cannot run the game: the engine needs cross-origin isolation, which browsers
  // grant only to https://. Say it here, before they sign in, rather than on the game page after.
  if (!self.isSecureContext) {
    note(T('page.door.insecure'), 'err');
  }

  // no-store, like the dashboard's api(): a browser that once cached a 308 for this URL
  // (a proxy's redirect loop) replayed it forever.
  ask('/admin/api/state', { cache: 'no-store' }, 8000).then((r) => r.json()).then((s) => {
    if (s.serverName) { $('#name').textContent = s.serverName; document.title = s.serverName; }
  }).catch(() => { /* keep the default heading */ });

  // CHROME, EDGE OR FIREFOX ON A COMPUTER, SAID BEFORE SIGN-IN. The engine is a wasm64 build that
  // Chromium and Firefox 134+ run; a Safari player used to sign in, wait for a download and only then
  // meet "Browser not supported" on the game page. The brand decides it, the probe catches an old
  // Chromium, and a phone is a small touch screen with no mouse or trackpad at all, the game page's own rule
  // (omwTouchOnly): a laptop with a touch screen has both, and in a small window it was called a phone
  // (finding 1714). Insecure pages are already explained above, and they hide the brand list, so they are not judged here.
  const unsupported = (() => {
    // Firefox 134+ runs the engine too (measured at parity with Chromium in Seyda Neen); every other
    // non-Chromium browser is still refused.
    const chromium = !!navigator.userAgentData?.brands?.some((b) => b.brand === 'Chromium')
      || (/\bFirefox\/(\d+)/.exec(navigator.userAgent)?.[1] ?? 0) >= 134;
    let mem64 = true;
    try { new WebAssembly.Memory({ initial: 1n, maximum: 2n, address: 'i64' }); } catch { mem64 = false; }
    const touch = !matchMedia('(any-pointer: fine)').matches
      && (matchMedia('(any-pointer: coarse)').matches || navigator.maxTouchPoints > 0);
    const phone = touch && Math.min(innerWidth, innerHeight) < 820 && Math.max(innerWidth, innerHeight) < 1100;
    // OT3-159: say WHICH check failed, so the fix is the right one.
    if (/[?&]forceUnsupported\b/.test(location.search) || !chromium) return 'browser';
    if (phone) return 'phone';
    if (!mem64) return 'memory64';
    return '';
  })();
  const UNSUPPORTED = {
    browser: T('page.door.unsupported_browser'),
    phone: T('page.door.unsupported_phone'),
    memory64: T('page.door.unsupported_memory64'),
  };
  if (self.isSecureContext && unsupported) {
    // One line for staff (the same /clientlog the game page ships to): why this tester stopped here.
    fetch('/clientlog', { method: 'POST', keepalive: true, headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ session: 'door', lines: ['[preflight] door refused: ' + unsupported + ' ua=' + String(navigator.userAgent).slice(0, 200)] }) }).catch(() => {});
    $('#options').innerHTML = '<div class="note err" role="alert">' + UNSUPPORTED[unsupported] + '</div>'
      + '<button class="btn mw-button" type="button" id="copyLink">' + T('page.door.copy_link') + '</button>';
    const copy = $('#copyLink');
    copy.onclick = async () => {
      try { await navigator.clipboard.writeText(location.href); copy.textContent = T('page.door.link_copied'); }
      catch { copy.textContent = location.href; }
    };
    return;
  }

  // Finding 1255: SIGNING IN NEEDS ONE COOKIE, which ties the provider's answer to this browser. One that refuses
  // cookies came back from every try to "sign in again from this page, in this tab", which it had done. A browser
  // that refuses them refuses storage too, and that is what tells (cookieEnabled stays true in Chrome).
  const cookiesBlocked = (() => { try { return !sessionStorage || !navigator.cookieEnabled; } catch { return true; } })();

  let auth = null;
  // Only an answer with a list is one: a refusal in JSON read as "no sign-in method switched on".
  try {
    auth = await (await ask('/auth/providers', { cache: 'no-store' }, 20000)).json();
    if (!auth || !Array.isArray(auth.providers)) auth = null;
  } catch { /* handled below */ }
  const box = $('#options');
  if (!auth) {
    box.innerHTML = '<div class="note" role="alert">' + T('page.door.no_providers_answer') + '</div>'
      + '<button class="btn mw-button" type="button" id="tryAgain">Try again</button>';
    $('#tryAgain').onclick = () => location.reload(); // the reason in the address (#mperror) is still there
    return;
  }

  // In NICE's order (the launcher's: Google, Discord), not the config's.
  const providers = Object.keys(NICE).filter((p) => (auth.providers || []).includes(p));
  // Password sign-in is for the harness and the peer only (CL13), never offered here.
  if (!providers.length) {
    box.innerHTML = '<div class="note">' + T('page.door.no_providers') + '</div>';
    return;
  }

  let out = '';
  // THE INVITE LINK (OT3-700). An invite-only server checks the code when an SSO sign-in would
  // create a new account. The link the dashboard hands out is /play?invite=<code>, so an invited
  // player never types it. Kept for the tab, so a redirect that drops the query does not lose it.
  // A returning player who comes through the link redeems it too (the server never asks them).
  let invited = new URLSearchParams(location.search).get('invite') || '';
  try {
    if (invited) sessionStorage.setItem('opentes3:invite', invited);
    else invited = sessionStorage.getItem('opentes3:invite') || '';
  } catch { /* storage blocked: the query is all there is */ }
  // A REFUSED INVITE IS A STALE ONE, forgotten BEFORE the links are drawn: the refusal lands
  // back here, and re-reading the stored code put the same wrong code on every link (v1 s176).
  // Finding 1250: it is still SHOWN, in the refusal, so the player can hold it against the right one.
  let refusedCode = '';
  if (/[#&]mperror=invite_required(&|$)/.test(location.hash)) {
    refusedCode = invited.trim();
    invited = '';
    try { sessionStorage.removeItem('opentes3:invite'); } catch { /* blocked */ }
  }
  if (providers.length) {
    // The theme's large buttons, the first (Google, in NICE's order) as the primary one.
    providers.forEach((p, i) => {
      out += `<a class="prov mw-button mw-button-large${i ? '' : ' mw-button-primary'}" href="/auth/${esc(p)}/start">${ICONS[p] || ''}<span>${esc(T('page.door.continue_with', { provider: NICE[p] }))}</span></a>`;
    });
  }
  box.innerHTML = out;
  // Remembered for a refused 'state' (below): the link that was clicked.
  box.addEventListener('click', (e) => {
    const a = e.target.closest('a.prov');
    if (!a) return;
    try { sessionStorage.setItem('opentes3:prov', a.href); } catch { /* blocked */ }
  });
  // The code rides on every provider link as ?invite= (checked server-side, never stored there).
  // Finding 2113: and on the link to a second account in a refusal: it went without the code typed after it was
  // drawn, and the next page called the right code "not its invite code".
  const carry = (code) => {
    for (const a of [...box.querySelectorAll('a.prov'), $('#secondAccount')]) {
      if (!a) continue;
      const u = new URL(a.href);
      if (code) u.searchParams.set('invite', code); else u.searchParams.delete('invite');
      a.href = u.href;
    }
  };
  if (invited) carry(invited.trim());
  // Finding 1256: refused for WHO they are, so the next try asks the provider to ask which account. One that is
  // signed in there with a single account was sent straight back with it, and never saw a choice.
  // The same for somebody who came "Back to sign-in" from the characters, to change accounts (finding 1712).
  if (/[#&](mperror=(invite_required|other_provider|email_unverified|registration_disabled|banned|link_conflict)|pick=1)(&|$)/.test(location.hash)) {
    for (const a of box.querySelectorAll('a.prov')) { const u = new URL(a.href); u.searchParams.set('pick', '1'); a.href = u.href; }
  }

  // WHERE TO GET A CODE: shown on the invite form AND on a refused sign-in (the refusal note
  // replaces the form's note, so it must carry the link too: v1 prod 2026-10-19).
  const helpLink = typeof auth.inviteHelpUrl === 'string' && /^https:\/\//.test(auth.inviteHelpUrl)
    ? (/^https:\/\/(discord\.gg|(www\.)?discord(app)?\.com)\//i.test(auth.inviteHelpUrl)
      // OT3-1058: the maintainer's wording when the code comes from the project's Discord.
      ? ` Need an invite code? <a href="${esc(auth.inviteHelpUrl)}" rel="noopener">Join our Discord</a> and ask there.`
      : ` <a href="${esc(auth.inviteHelpUrl)}" rel="noopener">Get an invite code here.</a>`) : '';
  const help = helpLink || ' Ask whoever runs it for the invite code.';
  // The link to our Discord is not the invite code, but it has "invite" and a code in it too: live, the
  // same people typed it again and again (finding 1250). Caught while typing, so it costs no try.
  const discordCode = /^https:\/\/(?:discord\.gg|(?:www\.)?discord(?:app)?\.com\/invite)\/([\w-]+)/i.exec(auth.inviteHelpUrl || '')?.[1] || '';
  const isDiscordLink = (code) => /\bdiscord(?:app)?\.(?:gg|com)\b/i.test(code) || (discordCode !== '' && code === discordCode);
  // After any refusal the field is there with the code in it (finding 1251): a code that came back with a
  // refusal is the one thing the player may have to change, and it used to be out of sight on every link.
  const cameBack = /[#&]mperror=/.test(location.hash);
  if (auth.allowRegistration === false) {
    note('This server is not taking new players: sign-in works for existing accounts, but new '
      + 'ones cannot be created here.');
  } else if (auth.inviteRequired && (!invited || cameBack)) {
    // NEW PLAYERS TYPE THE CODE when it did not come in a link (a Discord post, a friend reading
    // it out). It then rides on every provider link exactly as a link's would.
    const form = document.createElement('form');
    form.id = 'inviteForm';
    form.className = 'mw-field';
    form.innerHTML = '<label for="inviteCode">Invite code (new players only)</label>'
      + '<input class="mw-input" id="inviteCode" name="invite" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="128">';
    box.prepend(form);
    $('#inviteCode').value = invited.trim();
    const ask = 'This server is invite-only. New players: enter your invite code above, then pick a sign-in. '
      + 'Returning players sign in as usual.' + help;
    let corrected = false; // a refusal stays readable while the next code is typed
    const apply = () => {
      let code = String($('#inviteCode').value || '').trim();
      if (isDiscordLink(code)) {
        code = ''; corrected = true;
        note('That is the link to our Discord, not the invite code.' + help, 'err');
      } else if (corrected) { corrected = false; note(ask); }
      try { if (code) sessionStorage.setItem('opentes3:invite', code); else sessionStorage.removeItem('opentes3:invite'); } catch { /* blocked */ }
      carry(code);
    };
    // THE BUTTONS ARE NEVER GREYED (v1 1.7.6 locked returning players out on a new browser).
    // The server refuses a new account without a code; that is the gate.
    $('#inviteCode').addEventListener('input', apply);
    form.addEventListener('submit', (e) => { e.preventDefault(); apply(); });
    note(ask);
  } else if (auth.inviteRequired && invited) {
    note('Your invite code is ready: pick a sign-in to create your account.');
  } else if (auth.hostedFiles === 'all' && self.isSecureContext) {
    // OT3-1011: the open beta. Said where it is seen, not only under "What you need" (never over
    // the plain-http note above, which is the one thing such a visitor must read).
    note('New here? Pick a sign-in and your account is made: no invite code, nothing to upload.');
  }
  const papers = $('#needPapers');
  if (papers) papers.innerHTML = needPapers(auth);

  /**
   * Hand the ticket to the game page.
   *
   * Single player: the ticket is the whole handshake, and the game page boots straight away.
   *
   * Multiplayer: this front door is a GATEWAY, and a gateway's socket accepts only /w/<id>
   * (booting #mp=wss://host/ws here dialled a door that does not exist: 502, "could not be
   * reached", forever). The launcher is the page that asks the gateway for a profile, a
   * character list and a world to put them in (/auth/profile, /auth/characters), so the
   * ticket goes there, in the same fragment an SSO round trip comes back with -- its
   * handleSsoReturn takes over from here.
   *
   * In the FRAGMENT, never the query: a ticket is a credential, and a fragment is not sent
   * to a server, written to an access log, or leaked through Referer.
   */
  const enterGame = (res) => {
    try { localStorage.setItem('opentes3:returning', '1'); } catch { /* blocked */ }
    const acct = res.account ? `&mpaccount=${encodeURIComponent(res.account)}` : '';
    // The token always rides along: it is what buys server-side saves, whichever library the
    // game data itself comes from. mwdata=1 is what picks the library.
    const lock = res.locker ? `&mplocker=${encodeURIComponent(res.locker)}` : '';

    // /join, not /launcher.html: the same multiplayer steps (username, character, world) with
    // the hosted site's demo chooser stripped away. See DOOR MODE in play/launcher.html.
    location.href = '/join'
      + `#mpticket=${encodeURIComponent(res.ticket)}`
      + acct
      + lock;
  };

  // An SSO round trip returns here with the ticket in the fragment. Carry it into the game
  // through /join (enterGame).
  const hash = location.hash || '';
  const tk = /[#&]mpticket=([^&]+)/.exec(hash);
  if (tk) {
    const acct = /[#&]mpaccount=([^&]+)/.exec(hash);
    const lock = /[#&]mplocker=([^&]+)/.exec(hash);
    history.replaceState(null, '', location.pathname);
    if (await client) {
      enterGame({
        ticket: decodeURIComponent(tk[1]),
        account: acct ? decodeURIComponent(acct[1]) : '',
        locker: lock ? decodeURIComponent(lock[1]) : '',
      });
    } else {
      note('Signed in, but the player app has not been added to this server yet.', 'err');
    }
  }
  const err = /[#&]mperror=([^&]+)/.exec(hash);
  if (err) history.replaceState(null, '', location.pathname);
  if (cookiesBlocked) {
    note(`This browser blocks cookies for this site, and signing in needs one. Allow cookies and site data for ${esc(location.host)} `
      + 'in the browser settings, then reload this page.', 'err');
  } else if (err) {
    // Words for the codes a player can act on; anything else keeps the code for a bug report.
    const code = decodeURIComponent(err[1]);
    // A LOST STATE COOKIE IS RETRIED ONCE, SILENTLY. The callback came back without the cookie
    // its start set (a phone handing the provider page to another app, Back, a reload): 36 of
    // those in a week, and 30 of the 33 people never tried again. The same link usually works.
    if (code === 'state') {
      let again = '';
      try {
        const last = Number(sessionStorage.getItem('opentes3:stateRetry') || 0);
        if (Date.now() - last > 120000) again = sessionStorage.getItem('opentes3:prov') || '';
        if (again) sessionStorage.setItem('opentes3:stateRetry', String(Date.now()));
      } catch { /* blocked: say it instead */ }
      if (again.startsWith(location.origin + '/auth/')) { location.href = again; return; }
    }
    const wait = Number(/[#&]mpwait=(\d{1,6})(?:&|$)/.exec(hash)?.[1] || 0);
    const until = Number(/[#&]mpuntil=(\d{10})(?:&|$)/.exec(hash)?.[1] || 0);
    const minutes = Math.ceil(wait / 60);
    const waitWords = !minutes ? 'a few minutes' : minutes === 1 ? '1 minute' : `${minutes} minutes`;
    const named = (k) => Object.keys(NICE).find((p) => new RegExp('[#&]' + k + '=' + p + '(?:&|$)').test(hash)) || '';
    // The codes server/src/auth/routes.ts sends back. The ONE map: /join forwards its mperror here.
    const said = {
      registration_disabled: 'This server is not taking new players.',
      // Finding 1250: no code and a wrong code are two different things to put right.
      invite_required: refusedCode
        ? `This server is invite-only, and "${refusedCode}" is not its invite code. A code looks like XXXX-XXXX-XXXX. `
          + 'Enter yours above and sign in again.'
        : 'This server is invite-only, and that sign-in came with no invite code. Enter your code above and sign in again. '
          + 'Played here before? That was another account: use the sign-in you started with.',
      // Finding 1251: the tries are counted per connection, so it may have been somebody else on it.
      invite_locked: 'Your code was not checked: too many invite codes have been tried in a short time. '
        + `Try again in ${waitWords}. Returning players can sign in as usual.`,
      // Finding 1253: the same person, the other button.
      other_provider: NICE[named('mpwith')] ? `You already have an account here with this e-mail address, made with ${NICE[named('mpwith')]}. `
        + `Sign in with ${NICE[named('mpwith')]} to find your characters.` : '',
      email_unverified: 'New accounts need a verified email address at that provider. Verify it there, then sign in again.',
      signup_limited: 'Too many new accounts from your network. Wait a while before trying again.',
      // Finding 2830: a timed ban names its end, in the player's own time.
      banned: until ? `This account is banned from this server until ${new Date(until * 1000).toLocaleString([], { dateStyle: 'long', timeStyle: 'short' })}. Sign in again after that.`
        : 'This account is banned from this server.',
      link_conflict: 'That sign-in is already linked to a different account. Sign in with the account it belongs to, or use another provider.',
      provider_disabled: 'That sign-in provider is switched off on this server. Pick another.',
      unknown_provider: 'That sign-in provider is not set up on this server. Pick another.',
      disabled: 'That sign-in provider is switched off on this server. Pick another.',
      provider_refused: 'The sign-in was cancelled, or the provider said no. Pick a sign-in to try again.',
      provider_unreachable: 'The sign-in provider could not be reached. Try again in a moment.',
      discovery: 'The sign-in provider could not be reached. Try again in a moment.',
      network: 'The sign-in provider could not be reached. Try again in a moment.',
      http: 'The sign-in provider answered with an error. Try again in a moment.',
      busy: 'The sign-in provider is busy. Try again in a moment.',
      rate: 'Too many sign-in attempts from your connection. Wait a minute and try again.',
      not_signed_in: 'Your session has ended. Sign in again.',
      state: 'The sign-in did not come back to this browser tab. Sign in again from this page, in this tab.',
      bad_callback: 'The sign-in came back incomplete. Try again.',
      account: 'The server could not set up your account. Try again; if it keeps happening, tell whoever runs this server.',
    }[code];
    const secondAccount = code === 'other_provider' && NICE[named('mpfor')]
      ? ` <a class="second" id="secondAccount" href="/auth/${named('mpfor')}/start?pick=1&amp;second=1${esc(invited ? '&invite=' + encodeURIComponent(invited.trim()) : '')}">Make a second account with ${NICE[named('mpfor')]} instead.</a>` : '';
    note(said ? esc(said) + (code === 'invite_required' ? helpLink : '') + secondAccount
      : `Sign-in did not finish (${esc(code.replace(/_/g, ' '))}). Try again.`, 'err');
  }
})();
