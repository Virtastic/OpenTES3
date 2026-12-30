// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// ChatSend -> ChatMessage broadcast. The channel is explicit on the wire; a "/" line is plain chat.

import { msSince } from './clock';
import type { LValue } from '../proto/lser';
import { fanOut } from '../proto/fanout';
import type { Player, Roster } from './players';
import type { Moderation } from './moderation';
import { msg as tr, type Msg, type MsgArgs, type MsgCode } from '../l10n'; // `msg` is a local name here

/** What chat delivery needs to know about the world it runs in. */
interface Budget { tokens: number; at: number }

export interface ChatContext {
  roster: Roster;
  /** Record a delivered line for SCROLLBACK. Optional so a partial context in a test still
   *  constructs, and absent simply means no history is kept. */
  history?(player: Player, channel: string, text: string, scope?: string, at?: number): void;
  // Phase 2.5: mute lookup for chat delivery (see broadcastChat). Optional so a partial
  // context in a test still constructs.
  isMuted?(listenerAcct: string, speakerAcct: string): boolean;
  // World chat tier ('@'): the accountKeys of everyone in this player's world.
  worldOf?(accountKey: string): string[];
  // OT3-110: party chat. The accountKeys of this player's party (empty when unpartied).
  partyMembers?(accountKey: string): string[];
  // OT3-650: fellowship chat. The accountKeys of this player's fellowship (empty when in none).
  fellowshipMembers?(accountKey: string): string[];
  // OT3-650: faction chat. This player's standing in a faction (any case) when a member (rank
  // >= 1, not expelled), else undefined. Read per line and per listener (factionchat.ts).
  factionStanding?(player: Player, factionId: string): { id: string; rank: number } | undefined;
  // Phase 2.5: is plain 'say' proximity-scoped in THIS world? True for public worlds.
  sayProximity?: boolean;
  // OT3-23: accountKey -> when it last spoke on global. Per server, created on first use.
  lastGlobalAt?: Map<string, number>;
  globalCooldownMs?: number;
  // OT3-583: accountKey -> its budget for lines the whole server hears (world, world-scoped say).
  wideChat?: Map<string, Budget>;
  // Finding 1835: accountKey -> its budget for lines people nearby hear, and for whispers to strangers.
  nearChat?: Map<string, Budget>;
  strangerWhispers?: Map<string, Budget>;
  /** Who whispered to whom, and when (`from>to`). */
  whispered?: Map<string, number>;
  /** Finding 2290: a whisper went out (account keys): the writer sees them in any crowd. */
  onWhisper?(from: string, to: string): void;
  /** Friends, or in one party or fellowship. */
  knowEachOther?(a: string, b: string): boolean;
  /** Finding 2863: `to` is not to be reached by strangers, and `from` is one (account keys). */
  shutTo?(from: string, to: string): boolean;
  // OT3-67: may this player read and post on the Novice channel? Absent = nobody may.
  noviceOk?(player: Player): boolean;
  // OT3-185: the public-channel filter (makeChatFilter). Absent = no filtering.
  filter?(line: string): string;
  // OT3-503 (layers, off by default): a whisper to someone playing in ANOTHER layer of the
  // world. Returns the name to echo when it was relayed (a mute drops it silently, as here),
  // undefined when `to` plays in no other layer. Absent = one world process.
  relayWhisper?(player: Player, to: string, line: string): string | undefined;
  // OT3-503: a party line, for the members who are not in this layer (the relay picks them out).
  relayParty?(player: Player, msg: ChatMessageBody, members: readonly string[]): void;
}

// OT3-185: mask listed words (whole words, any case) and links on PUBLIC channels. Party and
// whisper lines are between people who chose each other and go through untouched. The
// moderation log keeps the raw line: evidence is what was typed, not what was shown.
// ponytail: a fixed TLD list for bare domains; a link on an unlisted TLD without www./http
// gets through. Widen the list if spam finds the gap.
const LINK = /\b(?:https?:\/\/|www\.)\S+|\b[a-z0-9-]+\.(?:com|net|org|gg|io|xyz|ru|cn|tk|ly)\b(?:\/\S*)?/gi;
export function makeChatFilter(words: readonly string[], links: boolean): ((line: string) => string) | undefined {
  const esc = words.map((w) => w.trim()).filter((w) => w !== '').map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (esc.length === 0 && !links) return undefined;
  const word = esc.length > 0 ? new RegExp(`(?<![\\p{L}\\p{N}])(?:${esc.join('|')})(?![\\p{L}\\p{N}])`, 'giu') : undefined;
  const mask = (m: string): string => '*'.repeat(m.length);
  return (line) => {
    let out = word ? line.replace(word, mask) : line;
    if (links) out = out.replace(LINK, mask);
    return out;
  };
}

// OT3-67 NOVICE channel: new characters (below NOVICE_MAX_LEVEL) and opted-in mentors only,
// so a sprout's question is not lost in world chat. A mentor must be at least
// MENTOR_MIN_LEVEL to opt in; staff can revoke (admin.ts /mentor).
export const NOVICE_MAX_LEVEL = 5;
export const MENTOR_MIN_LEVEL = 10;
export function noviceEligible(level: number, mentorState: string | undefined): boolean {
  return level < NOVICE_MAX_LEVEL || mentorState === 'on';
}
import { cellsVisible } from './movement';
import { log } from '../log';

const MAX_CHAT_CHARS = 1024;

// OT3-278 (wire F9): what a chat line may carry. Control characters (C0, DEL, C1) fake a line
// break or a second speaker in the feed and the moderation log; bidi overrides, embeddings,
// isolates and marks turn "evil.exe" around or put another player's name at the start of a line;
// zero-width spaces hide words from the filter. Stripped, and runs of whitespace (newlines and
// tabs included) collapsed to one space. The zero-width JOINER stays: emoji sequences use it.
// Character names and handles have their own letters-only rules (accounts.ts).
// eslint-disable-next-line no-control-regex
const CHAT_STRIP = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u061c\u200b\u200c\u200e\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/g;
export function sanitizeChatText(text: string): string {
  return text.replace(CHAT_STRIP, '').replace(/[\s\u0085\u2028\u2029]+/g, ' ');
}

/** Lines the server replays on join. MUST equal the client buffer (CHAT_LOG_MAX in
 *  scripts/mp/player.lua), or the oldest part of a replay is dropped on arrival. Whispers and
 *  'say' are deliberately not stored, so they do not survive a reconnect (OT3-127 decision:
 *  whispers are private, 'say' is proximity noise on replay). */
export const CHAT_REPLAY_LINES = 50;

/** Merge the replay sources oldest-first and keep only the newest CHAT_REPLAY_LINES. */
export function replayWindow<T extends { ts: number }>(...sources: T[][]): T[] {
  return sources.flat().sort((a, b) => a.ts - b.ts).slice(-CHAT_REPLAY_LINES);
}

/** Finding 1105: the channels whose lines are kept and sent again on the next join (server.ts chatCtx.history). */
const REPLAYED = new Set(['world', 'global', 'fellowship', 'faction']);
let lastChatAt = 0;
/** When a replayed line was said, in ms, never the same twice: the line carries it live and in the replay, so a
 *  client that kept its chat over a reload or a redial knows which replayed lines it already shows. */
function chatAt(): number {
  lastChatAt = Math.max(Date.now(), lastChatAt + 1);
  return lastChatAt;
}
// GLOBAL reaches every player on the server, so it is held to a tighter budget than say or
// world chat (OT3-23): a shorter line, one line per account per cooldown -- keyed on the
// ACCOUNT, so reconnecting does not reset it -- and nothing at all while on probation.
const MAX_GLOBAL_CHARS = 256;

// Returns the refusal to whisper back, or null when the line may go out.
function globalRefusal(lastGlobalAt: Map<string, number>, cooldownMs: number, player: Player, now: number): Msg | null {
  if ((player.probationUntil ?? 0) > now) return tr('srv.chat.global_probation');
  const last = lastGlobalAt.get(player.accountKey) ?? 0;
  if (now - last < cooldownMs) {
    return tr('srv.chat.global_wait', { s: Math.ceil((cooldownMs - (now - last)) / 1000) });
  }
  // ponytail: one entry per account that ever spoke globally; prune when it passes 10k.
  if (lastGlobalAt.size > 10_000) {
    for (const [k, t] of lastGlobalAt) if (now - t >= cooldownMs) lastGlobalAt.delete(k);
  }
  lastGlobalAt.set(player.accountKey, now);
  return null;
}

// OT3-583: WORLD chat (every human in the one world, server.ts worldOf) and plain say under the
// default sayScope = "world" reach the same audience as GLOBAL, and their lines are stored and
// replayed to every joiner. They went out at the connection's chat rate (5 lines/s, 1024 chars,
// reset by a reconnect, probation 1 per 5 s). A line the whole server hears is now held to the
// global line length, and to a per-ACCOUNT budget a reconnect does not refill: WIDE_BURST lines,
// then one per WIDE_EVERY_MS (WIDE_PROBATION_EVERY_MS on probation). Conversation-paced chat
// never meets it; a flood is cut to a line every couple of seconds. Proximity say, party,
// whisper and novice are unchanged; global keeps its own stricter rule.
const WIDE_BURST = 8;
const WIDE_EVERY_MS = 2_000;
const WIDE_PROBATION_EVERY_MS = 5_000;

function wideRefusal(budget: Map<string, { tokens: number; at: number }>, player: Player, now: number): Msg | null {
  const every = (player.probationUntil ?? 0) > now ? WIDE_PROBATION_EVERY_MS : WIDE_EVERY_MS;
  const b = budget.get(player.accountKey) ?? { tokens: WIDE_BURST, at: now };
  b.tokens = Math.min(WIDE_BURST, b.tokens + msSince(b.at, now) / every);
  b.at = now;
  if (b.tokens < 1) {
    budget.set(player.accountKey, b);
    return tr('srv.chat.wide_wait', { s: Math.ceil(((1 - b.tokens) * every) / 1000) });
  }
  b.tokens -= 1;
  budget.set(player.accountKey, b);
  // Bounded: drop the accounts whose budget is full again (they would start full anyway).
  if (budget.size > 10_000) {
    for (const [k, v] of budget) if (v.tokens + (now - v.at) / WIDE_EVERY_MS >= WIDE_BURST) budget.delete(k);
  }
  return null;
}

// Finding 1835: one connection may send five lines a second. That was all that held somebody who whispers to a
// stranger, or shouts and waves beside them. Lines people nearby hear: a pasted
// paragraph at once (20, as the connection allows), then one in two seconds. Whispers to people
// who are no friends, share no party or fellowship and have not whispered back in the last ten minutes: a few, then
// one in twenty seconds, counted over all of them together. The answer is the same whether a block or a mute holds.
const NEAR_BURST = 20;
const STRANGER_WHISPERS = 6;
const STRANGER_WHISPER_EVERY_MS = 20_000;
const ANSWERED_MS = 10 * 60_000;

function spend(budget: Map<string, Budget>, key: string, burst: number, every: number, now: number): boolean {
  const b = budget.get(key) ?? { tokens: burst, at: now };
  b.tokens = Math.min(burst, b.tokens + msSince(b.at, now) / every);
  b.at = now;
  budget.set(key, b);
  if (b.tokens < 1) return false;
  b.tokens -= 1;
  if (budget.size > 10_000) for (const [k, v] of budget) if (v.tokens + (now - v.at) / every >= burst) budget.delete(k);
  return true;
}

function nearRefused(ctx: ChatContext, player: Player, line: string): boolean {
  if (spend(ctx.nearChat ??= new Map(), player.accountKey, NEAR_BURST, WIDE_EVERY_MS, Date.now())) return false;
  refuseLine(player, tr('srv.chat.rate'), line);
  log('info', 'chat.near_refused', { from: player.name });
  return true;
}

/** Has `from` whispered to `to` in the last ten minutes? */
export function hasWritten(ctx: ChatContext, from: string, to: string): boolean {
  return Date.now() - (ctx.whispered?.get(`${from}>${to}`) ?? -Infinity) < ANSWERED_MS;
}

function whisperRefused(ctx: ChatContext, player: Player, to: string, line: string): boolean {
  const now = Date.now(), from = player.accountKey;
  const sent = ctx.whispered ??= new Map();
  if (ctx.knowEachOther?.(from, to) !== true && now - (sent.get(`${to}>${from}`) ?? -Infinity) >= ANSWERED_MS
    && !spend(ctx.strangerWhispers ??= new Map(), from, STRANGER_WHISPERS, STRANGER_WHISPER_EVERY_MS, now)) {
    refuseLine(player, tr('srv.chat.rate'), line);
    log('info', 'chat.whisper_refused', { from: player.name });
    return true;
  }
  sent.set(`${from}>${to}`, now);
  if (sent.size > 10_000) for (const [k, at] of sent) if (now - at >= ANSWERED_MS) sent.delete(k);
  return false;
}

// Type alias (not interface) so it structurally satisfies JsLike's index signature.
export type ChatMessageBody = {
  // Phase 2.5 chat tiers:
  //   say     proximity — everyone whose interest bubble you are in (the default)
  //   world   WORLD chat: everyone in your world (OT3-110: was 'party' on the wire)
  //   party   your party (OT3-106), and only them
  //   global  the whole world, rate-limited
  //   server  announcements; never muted, never proximity-filtered
  //   whisper one recipient
  //   novice  new characters + mentors (OT3-67)
  //   fellowship  your fellowship (OT3-650), and only them
  //   faction the members of one in-game faction (OT3-650): `faction` names it, `rank` is the
  //           speaker's (1-based; the client names it from its own game data)
  channel: 'say' | 'world' | 'party' | 'global' | 'server' | 'whisper' | 'novice' | 'fellowship' | 'faction';
  faction?: string;
  rank?: number;
  from?: string;
  fromId?: number;
  // Whisper only: on the SENDER's echo copy, the recipient's display name, so the client can
  // render "-> Name: text" instead of "Name: text". Absent on the recipient's copy.
  to?: string;
  text: string;
  // Finding 1105: when a line that is kept for the replay was said (chatAt), and whether this is the replay.
  at?: number;
  replay?: boolean;
  // OT3-721: a line the SERVER wrote (a notice, a refusal, a canned emote) also carries its
  // message code and parameters; the client renders it in the player's language and falls back
  // to `text`. Player chat carries none: what a player typed is not translated.
  /** Finding 1111: on a refusal, the player's own line that was not delivered. */
  line?: string;
  code?: MsgCode;
  args?: MsgArgs;
  // OT3-103: an action line ("Alice waves"): the client draws it as "* Alice waves" and, for a
  // named emote, plays `anim` on the speaker's body if it has that animation group.
  emote?: boolean;
  anim?: string;
};

// OT3-103: the canned emotes. "/wave" shows "<name> waves." to everyone in range; `anim` is the
// animation group the client tries on the speaker (a group the body lacks is simply skipped).
// OT3-721: `code` names the canned text in the string table (a /me line is the player's own words).
const emote = (code: MsgCode, anim: string): { text: string; anim: string; code: MsgCode } => ({ text: tr(code).text, anim, code });
export const EMOTES: Readonly<Record<string, { text: string; anim: string; code: MsgCode }>> = {
  wave: emote('srv.emote.wave', 'idle2'),
  bow: emote('srv.emote.bow', 'idle3'),
  laugh: emote('srv.emote.laugh', 'idle4'),
  cheer: emote('srv.emote.cheer', 'idle5'),
  shrug: emote('srv.emote.shrug', 'idle6'),
  salute: emote('srv.emote.salute', 'idle7'),
  dance: emote('srv.emote.dance', 'idle8'),
};

/** "/me waves" -> {text:'waves'}; "/wave" -> the canned emote; anything else -> undefined. */
export function parseEmote(line: string): { text: string; anim?: string; code?: MsgCode } | { empty: true } | undefined {
  const m = /^\/(\S+)(?:\s+([\s\S]*))?$/.exec(line);
  if (!m) return undefined;
  const cmd = m[1]!.toLowerCase();
  if (cmd === 'me' || cmd === 'em') {
    const t = (m[2] ?? '').trim();
    return t === '' ? { empty: true } : { text: t };
  }
  const e = Object.prototype.hasOwnProperty.call(EMOTES, cmd) ? EMOTES[cmd] : undefined;
  return e ? { text: e.text, anim: e.anim, code: e.code } : undefined;
}

// isMuted: Phase 3.8/2.5 — a listener who muted the speaker (or a moderator mute, which
// is the same list under a server pseudo-muter) simply never receives the line. Enforced
// HERE rather than client-side because a mute a modified client can ignore is not a mute.
// Server lines (channel 'server') are never suppressed: they are announcements, not a
// player talking.
export function broadcastChat(
  roster: Roster,
  msg: ChatMessageBody,
  isMuted?: (listenerAcct: string, speakerAcct: string) => boolean,
  speakerAcct?: string,
): void {
  fanOut(msg, (m) => { // OT3-452: one encoding for every listener
    for (const p of roster.inWorld()) {
      if (isMuted && speakerAcct !== undefined && p.accountKey !== speakerAcct
        && isMuted(p.accountKey, speakerAcct)) continue;
      p.peer.sendEvent('ChatMessage', m);
    }
  });
}

/** OT3-721: a server line as it goes on the wire: the English text plus its code and parameters. */
export function serverLine(m: Msg): ChatMessageBody {
  return { channel: 'server', text: m.text, code: m.code, ...(m.args ? { args: m.args } : {}) };
}

/** OT3-721: a server line in an OPERATOR's own words (MOTD, a broadcast, a schedule): sent as
 *  typed, with no code. Never for a sentence written in this code base (use msg()). */
export function operatorLine(text: string): ChatMessageBody {
  return { channel: 'server', text };
}

export function serverWhisper(player: Player, m: Msg): void {
  player.peer.sendEvent('ChatMessage', serverLine(m));
}

/** Finding 2837: the same to somebody who may still be in creation, where the page shows whispers only (OT3-370): a
 *  server line waited there until creation was over. As a whisper without a sender it is seen at once. */
export function creationWhisper(player: Player, m: Msg): void {
  player.peer.sendEvent('ChatMessage', { ...serverLine(m), ...(player.inChargen === true ? { channel: 'whisper' } : {}) });
}

/** Finding 1111: a chat line that is not delivered. The page emptied its field when it sent the line, so
 *  the refusal brings it back (`line`) and the page puts it in the field again. */
export function refuseLine(player: Player, m: Msg, line: string): void {
  player.peer.sendEvent('ChatMessage', { ...serverLine(m), line: line.slice(0, MAX_CHAT_CHARS) } satisfies ChatMessageBody);
}

interface ChatHooks {
  // false = a plugin vetoed the line.
  onChat(player: Player, text: string): boolean;
  /** Record a line for SCROLLBACK (distinct from the moderation log, which is an archive
   *  answering a different question). Absent = no history kept. */
  history?(player: Player, channel: string, text: string, scope?: string, at?: number): void;
}

// A4: the durable moderation stream. Slash commands are recorded too (channel 'command')
// because "what did they type right before they got kicked" is exactly the question an
// operator asks — but the text is NOT broadcast, so it never reaches another player.
function recordChat(mod: Moderation | undefined, player: Player, channel: string, text: string): void {
  mod?.chat.record({
    ts: new Date().toISOString(),
    playerId: player.id,
    account: player.accountKey,
    name: player.name,
    channel,
    text,
  });
}

// Whisper: a directed line to exactly one recipient. `to` is an account key or (OT3-134)
// the name typed in the whisper box, any case. Delivered only if the recipient is in this
// world process — cross-world whisper waits on a platform relay that does not exist yet.
// A mute or a block either way (isMuted covers both) silently drops the recipient's copy,
// but the sender always gets their own echo so a block is not revealed.
function deliverWhisper(
  ctx: ChatContext,
  player: Player,
  toAcct: string,
  line: string,
  mod?: Moderation,
): void {
  if (toAcct === '' || toAcct === player.accountKey) {
    refuseLine(player, tr('srv.chat.whisper_pick'), line);
    return;
  }
  const target = ctx.roster.activeForAccount(toAcct) ?? ctx.roster.findByName(toAcct);
  if (target === player) {
    refuseLine(player, tr('srv.chat.whisper_pick'), line);
    return;
  }
  if (!target || !target.inWorld) {
    // OT3-503: in another layer of the world? The relay carries it there (the sender's echo is
    // the same as for a local whisper, a mute there drops it silently).
    const relayed = ctx.relayWhisper?.(player, toAcct, line);
    if (relayed !== undefined) {
      recordChat(mod, player, 'whisper', line);
      player.peer.sendEvent('ChatMessage', {
        channel: 'whisper', from: player.name, fromId: player.id, to: relayed, text: line,
      } satisfies ChatMessageBody);
      log('info', 'chat.whisper', { from: player.name, to: relayed, chars: line.length, relayed: true });
      return;
    }
    refuseLine(player, tr('srv.chat.whisper_nobody', { name: toAcct }), line);
    return;
  }
  if (ctx.shutTo?.(player.accountKey, target.accountKey)) { // finding 2863: as if they were not here
    refuseLine(player, tr('srv.chat.whisper_nobody', { name: toAcct }), line);
    return;
  }
  if (whisperRefused(ctx, player, target.accountKey, line)) return; // finding 1835
  ctx.onWhisper?.(player.accountKey, target.accountKey);
  recordChat(mod, player, 'whisper', line);
  const muted = ctx.isMuted?.(target.accountKey, player.accountKey) === true;
  if (!muted) {
    target.peer.sendEvent('ChatMessage', {
      channel: 'whisper', from: player.name, fromId: player.id, text: line,
    } satisfies ChatMessageBody);
  }
  // Sender's echo carries `to` so the client renders it as an outgoing whisper.
  player.peer.sendEvent('ChatMessage', {
    channel: 'whisper', from: player.name, fromId: player.id, to: target.name, text: line,
  } satisfies ChatMessageBody);
  log('info', 'chat.whisper', { from: player.name, to: target.name, chars: line.length });
}

export function handleChatSend(
  ctx: ChatContext,
  hooks: ChatHooks,
  player: Player,
  body: LValue | undefined,
  mod?: Moderation,
): void {
  const text = body instanceof Map ? body.get('text') : undefined;
  if (typeof text !== 'string' || text.length === 0) {
    log('warn', 'chat.bad_body', { from: player.name });
    return;
  }
  // The client's channel selector sends the chosen channel explicitly; a missing or unknown
  // channel is plain 'say'. There are no typed !/@ prefixes. `to` is the whisper recipient's
  // ACCOUNT KEY (the friend dropdown carries accounts, never usernames — usernames change).
  const explicitChannel = body instanceof Map && typeof body.get('channel') === 'string'
    ? (body.get('channel') as string) : '';
  const whisperTo = body instanceof Map && typeof body.get('to') === 'string'
    ? (body.get('to') as string) : '';
  const trimmed = sanitizeChatText(text.slice(0, MAX_CHAT_CHARS));
  if (trimmed.trim() === '') return;
  // NO SLASH COMMANDS. A line starting with "/" is chat like any other line -- there is no
  // typed command path any more. Operators act from the dashboard (one gate, Admin.exec, an
  // audit line per action); players report, mute, block and set their privacy from the
  // social panel, which the server hears as SocialAction events. A second, typed route to
  // the same actions was a second place for the permission check to be wrong.
  if (!hooks.onChat(player, trimmed)) return; // vetoed lines were never delivered, so never logged
  // Channel resolution: the explicit channel from the selector, else 'say'.
  let channel: 'say' | 'world' | 'party' | 'global' | 'whisper' | 'novice' | 'fellowship' | 'faction' = 'say';
  let line = trimmed.trim();
  if (explicitChannel === 'say' || explicitChannel === 'world' || explicitChannel === 'party'
    || explicitChannel === 'global' || explicitChannel === 'whisper' || explicitChannel === 'novice'
    || explicitChannel === 'fellowship' || explicitChannel === 'faction') {
    channel = explicitChannel;
  }
  if (line === '') return; // a blank line is not a message
  // OT3-103: "/me waves" and "/wave": an action line to everyone whose interest bubble the
  // speaker is in (always proximity, whatever sayScope says: an emote is a thing you SEE).
  const emote = channel === 'say' || channel === 'world' || channel === 'global' ? parseEmote(line) : undefined;
  if (emote !== undefined) {
    if ('empty' in emote) { serverWhisper(player, tr('srv.chat.me_usage')); return; }
    if (nearRefused(ctx, player, line)) return; // finding 1835
    recordChat(mod, player, 'say', line);
    const shown = ctx.filter ? ctx.filter(emote.text) : emote.text;
    const msg: ChatMessageBody = {
      channel: 'say', from: player.name, fromId: player.id, text: shown, emote: true,
      ...(emote.anim !== undefined ? { anim: emote.anim } : {}),
      // A canned emote's words are the server's (translated); a /me line is the player's.
      ...(emote.code !== undefined && shown === emote.text ? { code: emote.code } : {}),
    };
    sayNear(ctx, player, msg);
    log('info', 'chat.emote', { from: player.name, chars: shown.length });
    return;
  }
  if (channel === 'global') {
    const refused = globalRefusal(ctx.lastGlobalAt ??= new Map(), ctx.globalCooldownMs ?? 0, player, Date.now());
    if (refused !== null) {
      refuseLine(player, refused, line);
      log('info', 'chat.global_refused', { from: player.name });
      return;
    }
    line = line.slice(0, MAX_GLOBAL_CHARS);
  } else if (channel === 'world' || (channel === 'say' && ctx.sayProximity !== true)) {
    const refused = wideRefusal(ctx.wideChat ??= new Map(), player, Date.now());
    if (refused !== null) {
      refuseLine(player, refused, line);
      log('info', 'chat.wide_refused', { from: player.name, channel });
      return;
    }
    line = line.slice(0, MAX_GLOBAL_CHARS);
  } else if (channel === 'say' && nearRefused(ctx, player, line)) return; // finding 1835

  if (channel === 'whisper') {
    deliverWhisper(ctx, player, whisperTo, line, mod);
    return;
  }
  if (channel === 'faction') {
    // The faction rides in `faction`; the page's chatx command carries it in `to`.
    const fRaw = body instanceof Map && typeof body.get('faction') === 'string' ? (body.get('faction') as string) : whisperTo;
    deliverFaction(ctx, player, fRaw, line, mod);
    return;
  }
  if (channel === 'novice' && ctx.noviceOk?.(player) !== true) {
    refuseLine(player, tr('srv.chat.novice_only', { level: NOVICE_MAX_LEVEL }), line);
    return;
  }
  // OT3-110: 'party' means the party now. A client from before the rename sends its world
  // chat as 'party'; unpartied, it is told so rather than its line reaching a group it is not in.
  const members = channel === 'world' ? ctx.worldOf?.(player.accountKey) ?? []
    : channel === 'party' ? ctx.partyMembers?.(player.accountKey) ?? []
    : channel === 'fellowship' ? ctx.fellowshipMembers?.(player.accountKey) ?? [] : [];
  if (channel === 'party' && members.length === 0) {
    refuseLine(player, tr('srv.chat.no_party'), line);
    return;
  }
  if (channel === 'fellowship' && members.length === 0) {
    refuseLine(player, tr('srv.chat.no_fellowship'), line);
    return;
  }
  recordChat(mod, player, channel, line);
  // Party and fellowship lines are between people who chose each other (OT3-185): unfiltered.
  if (channel !== 'party' && channel !== 'fellowship' && ctx.filter) {
    const shown = ctx.filter(line);
    if (shown !== line) {
      log('info', 'chat.filtered', { from: player.name, account: player.accountKey, channel });
      line = shown;
    }
  }
  const at = REPLAYED.has(channel) ? chatAt() : undefined;
  const msg: ChatMessageBody = { channel, from: player.name, fromId: player.id, text: line, ...(at !== undefined ? { at } : {}) };
  if (channel === 'world' || channel === 'party' || channel === 'fellowship') {
    // WORLD: the people in your world (server.ts commandCtx). PARTY / FELLOWSHIP: its members
    // here (a member offline reads the channel's scrollback on their next join).
    if (members.length === 0) {
      refuseLine(player, tr('srv.chat.nobody_hears'), line);
      return;
    }
    // OT3-124: one pass with a Set; includes() per recipient was O(N^2) on world chat.
    const audience = new Set(members);
    fanOut(msg, (m) => {
      for (const p of ctx.roster.inWorld()) {
        if (!audience.has(p.accountKey)) continue;
        if (p.accountKey !== player.accountKey && ctx.isMuted?.(p.accountKey, player.accountKey)) continue;
        p.peer.sendEvent('ChatMessage', m);
      }
    });
    // OT3-503: members playing in another layer hear it through the relay.
    if (channel === 'party') ctx.relayParty?.(player, msg, members);
  } else if (channel === 'novice') {
    fanOut(msg, (m) => {
      for (const p of ctx.roster.inWorld()) {
        if (ctx.noviceOk?.(p) !== true) continue;
        if (p.accountKey !== player.accountKey && ctx.isMuted?.(p.accountKey, player.accountKey)) continue;
        p.peer.sendEvent('ChatMessage', m);
      }
    });
  } else if (channel === 'say' && ctx.sayProximity === true) {
    // PROXIMITY say — opt-in per deployment. Shouting across the province is what makes a
    // crowded chat box unreadable. In a private or party world the opposite is
    // true: four friends spread across Vvardenfell must be able to talk, so 'say' stays
    // world-wide there and this scope follows the world's nature rather than a global
    // preference (see [rules].sayScope).
    sayNear(ctx, player, msg);
  } else {
    broadcastChat(ctx.roster, msg, ctx.isMuted, player.accountKey);
  }
  // Scrollback, after delivery: a line nobody received is not part of the conversation.
  ctx.history?.(player, channel, line, undefined, at);
  log('info', 'chat.' + channel, { from: player.name, chars: line.length });
}

// OT3-650: a faction channel line. Membership is the character's own standing, checked when the
// line is sent and again for every listener, so an expulsion takes effect with the update that
// expels. A guild can be large, so the line is held to the wide-chat budget and length (OT3-583),
// and it is filtered and logged like the public channels (OT3-185).
function deliverFaction(ctx: ChatContext, player: Player, factionId: string, rawLine: string, mod?: Moderation): void {
  const me = ctx.factionStanding?.(player, factionId);
  if (!me) {
    refuseLine(player, tr('srv.chat.not_in_faction'), rawLine);
    return;
  }
  const refused = wideRefusal(ctx.wideChat ??= new Map(), player, Date.now());
  if (refused !== null) {
    refuseLine(player, refused, rawLine);
    log('info', 'chat.wide_refused', { from: player.name, channel: 'faction' });
    return;
  }
  let line = rawLine.slice(0, MAX_GLOBAL_CHARS);
  const scope = `faction:${me.id.toLowerCase()}`;
  recordChat(mod, player, scope, line);
  if (ctx.filter) {
    const shown = ctx.filter(line);
    if (shown !== line) {
      log('info', 'chat.filtered', { from: player.name, account: player.accountKey, channel: scope });
      line = shown;
    }
  }
  const at = chatAt();
  const msg: ChatMessageBody = { channel: 'faction', faction: me.id, rank: me.rank, from: player.name, fromId: player.id, text: line, at };
  let heard = 0;
  fanOut(msg, (m) => {
    for (const p of ctx.roster.inWorld()) {
      if (p.system || p.bot) continue;
      if (p.id !== player.id && !ctx.factionStanding?.(p, me.id)) continue;
      if (p.accountKey !== player.accountKey && ctx.isMuted?.(p.accountKey, player.accountKey)) continue;
      p.peer.sendEvent('ChatMessage', m);
      heard++;
    }
  });
  ctx.history?.(player, 'faction', line, scope, at);
  log('info', 'chat.faction', { from: player.name, faction: me.id, chars: line.length, heard });
}

// OT3-509: a proximity line (say, an emote) reaches the speaker and the players in view of them,
// from the interest index: it walked the whole roster per line.
function sayNear(ctx: ChatContext, player: Player, msg: ChatMessageBody): void {
  fanOut(msg, (m) => { // OT3-452: one encoding for every listener
    let self = false;
    const hear = (p: Player): void => {
      if (p.id === player.id) self = true;
      else if (p.accountKey !== player.accountKey && ctx.isMuted?.(p.accountKey, player.accountKey)) return;
      p.peer.sendEvent('ChatMessage', m);
    };
    if (player.cellKey !== undefined) ctx.roster.interest.near(player.cellKey, hear);
    if (!self && player.inWorld) player.peer.sendEvent('ChatMessage', m);
  });
}
