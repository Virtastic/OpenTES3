// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// M8 operator commands (PROTOCOL.md §M8). ONE implementation serves both entry points —
// the `/slash` chat path and the `AdminCommand` event — so a rank gate can never be
// enforced on one and forgotten on the other.
//
// Ranks (stored on the account, 0-3):
//   0 player     nothing privileged
//   1 moderator  kick, tp, tpto, reports, triage, chatlog, mute  (crowd control + evidence)
//   2 admin      ban, unban, ipban, give, motd  (state + access control)
//   3 owner      setrank, console                (privilege escalation + remote code)
//
// `console` ships arbitrary Lua to a player's own machine, so it is owner-only, can be
// switched off entirely ([admin] allowConsole=false), and every use is logged with actor,
// target and the full payload. Refusals are explicit ("/ban requires rank 2, you are 1")
// rather than "unknown command": a moderator who cannot ban should learn that, and hiding
// the command's existence buys nothing when the command list is in the protocol doc.

import { coded, msg, type Msg } from '../l10n';
import type { AuditOutcome, AuditRow, LoginLog } from './admin-audit';
import type { Schedule } from './schedule';
import type { LedgerEntry } from './trade';
import { newJournalEpoch, type PlayerDoc } from '../persist/playerstore';
import type { Player, Roster } from './players';
import type { AccountStore, DashboardRole } from './accounts';
import { banWords, type BanStore } from '../persist/banstore';
import type { ResumeStore } from './resume';
import type { Moderation } from './moderation';
import { refusals } from './refusals';
import { broadcastChat, operatorLine, serverLine } from './chat';
import { log } from '../log';
import { GOLD_ID, hintGold } from './economy';
import { itemSources } from './itemsource';
import { giveItem, type GiveStore } from './owedgives';
import { FACTS_USAGE, runFactsCommand, clearSummary, type FactAdmin } from '../phase/factadmin';
import { questEffectsSummary, type QuestEffects } from './quest-effects';
import { MAX_RESTART_MINUTES, type RestartCountdown } from './restart';

// OT3-191: 1 is the helper tier (kick, mute, reports); 2 adds bans, give and restore.
// 4 is the platform itself (the gateway's erase-kick) and is never assignable.
const RANK_NAMES: Record<number, string> = { 0: 'player', 1: 'moderator', 2: 'admin', 3: 'owner', 4: 'platform' };
const MAX_RANK = 3;

export const PLATFORM_ACTOR = '(platform)';
const SHARED_TOKEN_ACTOR = '(shared-token)';

// OT3-191: what a dashboard role may do in game terms. A plain dashboard moderator is a
// rank-1 helper; one whose account ALSO holds in-game rank 2 keeps it. Only owner is 3.
export function dashboardRank(role: DashboardRole | undefined, accountRank = 0): number {
  return role === 'owner' ? 3 : role === 'moderator' ? Math.min(2, Math.max(1, accountRank)) : 0;
}

// The rank of a dashboard principal, from its ACCOUNT -- never from a role the request
// carried. An unknown name is rank 0: fail closed.
export async function operatorRank(accounts: Pick<AccountStore, 'get' | 'keyForUsername'>, name: string): Promise<number> {
  if (name === PLATFORM_ACTOR) return 4;
  if (name === SHARED_TOKEN_ACTOR) return 1;
  const a = await accounts.get(accounts.keyForUsername(name) ?? name.toLowerCase());
  return dashboardRank(a?.dashboardRole, a?.rank);
}

const MAX_ARG = 256;
const BAN_USAGE = '/ban <account> [30m|12h|7d|perm] <reason>';
const IPBAN_USAGE = '/ipban <player|ip> [30m|12h|7d|perm] <reason>';
const HANDLE_USAGE = '/handle <player|account> <newHandle|@reset> -- <reason>';
const RESTART_USAGE = '/restart <minutes 0.5-120> [force] -- <reason> | /restart cancel | /restart status';
const LAYER_USAGE = '/layer [status] | /layer where <account> | /layer move <player> <layer> -- <reason> | /layer drain <layer> -- <reason>';
/** OT3-3243: this one word instead of a message of the day takes the message away. */
export const isMotdClear = (text: string): boolean => text.toLowerCase() === 'clear';

const SCHEDULE_USAGE = '/schedule <10m|2h|1d> [motd] <text> | /schedule list | /schedule cancel <id>';
const MAX_SCHEDULE_MS = 30 * 86_400_000;
const SPAN_MS: Record<string, number> = { m: 60_000, h: 3_600_000, d: 86_400_000 };
const MAX_SCRIPT = 4096;
// A4: an admin answer is whispered line-by-line over the chat tier, so an unbounded
// /chatlog would be a self-inflicted flood. Bound the reply, not the stored data.
const MAX_REPORT_LIST = 50;
const MAX_CHATLOG_LINES = 40;
const MAX_CHATLOG_MINUTES = 60 * 24 * 7;
const MAX_RECORD_ROWS = 200; // OT3-719 /records
const MAX_RECORD_SHOWN = 200; // characters of a book's text per row

interface AdminCtx {
  roster: Roster;
  accounts: AccountStore;
  bans: BanStore;
  resume: ResumeStore;
  moderation: Moderation;
  // Phase 4 quest repair (absent on worlds that do not load it).
  questRepair?: {
    inspect(charId: string): { journal: Record<string, number>; globals: Record<string, number> };
    setStage(charId: string, questId: string, index: number, by: string): boolean;
    clearSpawnCooldowns(charId: string, by: string): void;
  };
  allowConsole: boolean;
  // OT3-67: staff revoke/restore of Novice-channel mentor status (Social.setMentor).
  setMentor?(player: Player, state: 'revoked' | 'off'): string;
  motd: () => string;
  setMotd(text: string): void;
  // Plugin veto: false = this actor may not run this command (default allow).
  allow(actor: Player, cmd: string): boolean;
  // OT3-183: the durable audit table (admin-audit.ts). Absent in tests that do not care.
  audit?: { write(row: AuditRow): void; recent?(limit: number, filter?: { outcome?: AuditOutcome; cmd?: string; before?: number }): AuditRow[] };
  // OT3-184: point-in-time character restore (PlayerStore.restoreTo).
  restore?(charKey: string, at: number): number | undefined;
  // OT3-185: the moderator mute (Social.setServerMuted); until = epoch ms, absent = permanent.
  setMuted?(accountKey: string, muted: boolean, until?: number, reason?: string): void;
  // OT3-186: login history (admin-audit.ts LoginLog). Absent = /logins reports it is off.
  logins?: LoginLog;
  // OT3-190: scheduled broadcasts / MOTD (schedule.ts). Absent = /schedule reports it is off.
  schedule?: Schedule;
  // OT3-181: the item ledger (trade.ts TradeLedger) -- restorations sit next to trades.
  ledger?(e: LedgerEntry): void;
  /** Findings 735, 1161: the records, for a gift (owedgives.ts). */
  records?: GiveStore;
  // OT3-180..182: offline character edits. resolve = online name, account (its most recently
  // played character) or a raw charKey; edit writes the doc and flushes it now.
  chars?: {
    resolve(who: string): Promise<string | undefined>;
    edit(charKey: string, fn: (doc: PlayerDoc) => void): void;
    safePoint(): { cellKey: string; x: number; y: number; z: number };
    // OT3-194: returns the old name, or the refusal sentence.
    rename?(charKey: string, name: string): Promise<{ old: string } | string>;
    /** OT3-277: the account that owns a character (outrank checks on an offline target). */
    accountOf?(charKey: string): string | undefined;
    /** OT3-295: an offline character by its display name (case-insensitive), and a key's name. */
    byName?(name: string): string | undefined;
    nameOf?(charKey: string): string | undefined;
    /** OT3-159: the stored doc, read-only (/inventory). */
    doc?(charKey: string): Promise<PlayerDoc | undefined>;
  };
  // OT3-159: the item-source tally of one character (itemsource.ts), for /inventory.
  itemSourceOf?(charKey: string): { unexplained: number; unexplainedItems: number; likely: number; explained: number } | undefined;
  // OT3-295: `/quest set ... effects` (quest-effects.ts). Absent = the flag reports it is off.
  questEffects?: Pick<QuestEffects, 'apply'>;
  // OT3-277: the staff world-fact tools (phase/factadmin.ts). Absent = /facts reports it is off.
  facts?: FactAdmin;
  // OT3-159: staff end a stuck down / a body that never respawns. `downed` is absent when
  // [rules] downed = false; `respawn` (respawn.ts respawnDowned) works either way.
  downed?: {
    staffList(): { down: { id: number; name: string; cellKey: string; bleedMs: number; downs: number; reviver?: number }[];
      parked: { charId: string; name: string; bleedMs: number }[]; owed: string[]; protectedIds: number[] };
    staffRevive(p: Player, byName: string): boolean;
    staffRespawn(p: Player | undefined, charId: string): 'down' | 'parked' | 'owed' | 'respawn' | 'none';
    staffUnprotect(id: number): boolean;
  };
  respawn?(p: Player): void;
  /** OT3-1076: a staff /respawn skips the death wait (core/deathwait.ts staffNow/staffDone). */
  deathWait?: { staffNow(charId: string, p?: Player): void; staffDone(charId: string): void };
  // OT3-159: one ref's SHARED death / disable (core/worldstate.ts).
  refs?: {
    staffRefState(cellKey: string, refKey: string): Promise<{ enabled?: boolean; death?: { atH: number; reset?: true; openWorld?: true; respawns?: true; story?: true; paced?: true };
      writers: { event: string; at: number; by: string; byChar: string; killer?: string; killerChar?: string }[] }>;
    staffClearRef(cellKey: string, refKey: string, by: string): Promise<{ wasDead: boolean; wasDisabled: boolean } | undefined>;
  };
  // OT3-159: the online party members of a player (ids), for /list.
  partyOf?(id: number): number[];
  // OT3-159: consent PvP (pvp-consent.ts).
  pvp?: { staffEnd(p: Player): { duel: boolean; flag: boolean } };
  // OT3-159: the in-memory config every reader of these keys reads at use time (/live).
  liveConfig?: { server: { maxPlayers: number }; login: { allowRegistration: boolean }; limits: { probationHours: number }; rules?: { downed?: boolean };
    simPeer?: { admitHeldCellsPerPeer?: number; admitMaxWaitMin?: number } };
  // Finding 2152: who waits at the admission valve (core/simadmit.ts). Absent = it was off at boot.
  valve?: { waiting(): { name: string; cellKey: string | null; waitedSec: number }[] };
  // OT3-323: `/live rules.downed`. Present only when the Downed module was built at boot.
  downedSwitch?: { resolveAll(byName: string): { revived: string[]; parked: number; owed: number } };
  // OT3-323: staff replace an account's public handle live (accounts.ts staffSetUsername, then
  // Roster.renameLive on every live session of the account, the path a player's own change takes).
  handles?: {
    lockMs: number;
    set(accountKey: string, handle: string, lockUntil: number): Promise<{ ok: true; old?: string; announced: number; sessions: number } | { ok: false; why: string }>;
  };
  // OT3-323: the warned restart (core/restart.ts).
  restart?: Pick<RestartCountdown, 'start' | 'cancel' | 'pending'>;
  /** OT3-3767: what cannot be saved now and a stop would lose, in words. */
  unsaved?: () => string | undefined;
  // OT3-323: private escorts (phase/escort.ts EscortForks), listed and ended with /forks.
  escorts?: {
    all(): { id: string; home: string; refKey: string; cellKey: string; members: string[]; since: number; awaySince?: number }[];
    staffEnd(id: string, by: string, here: boolean): { cellKey: string; home: string; members: number; at: string } | undefined;
  };
  // OT3-400: the phase budget (phase/budget.ts), read by /phases.
  phaseBudget?: {
    cappedList(): { cellKey: string; region: string; key: string; near: number; waitedMs: number }[];
    stats(regions: readonly string[]): { region: string; active: number; maxPerCell: number; maxDemandPerCell: number; overAlert: number; cappedPlayers: number }[];
    regions(): readonly string[];
  };
  // OT3-159: private fights (phase/fork.ts PhaseForks).
  forks?: {
    all(): { id: string; cellKey: string; phase: string; members: string[]; attacker: number; since: number;
      actors: Map<string, { refKey: string; recordId?: string; state: string }> }[];
    staffEnd(id: string, by: string): { cellKey: string; members: number; released: number; dead: number } | undefined;
  };
  // OT3-503 (layers, off by default): this world is one layer of several. Absent = one world:
  // /layer says so and does nothing.
  layers?: {
    /** This world's layer id. */
    layer: string;
    /** The routed layer ids (layer 0 first). */
    routed(): string[];
    /** The layer an account plays in (its live lease), if any. */
    whereIs(accountKey: string): string | undefined;
    /** Accounts this layer holds the lease of. */
    held(): number;
    /** Move one account's sessions here to `target` (flush, lease, redirect). */
    handoff(accountKey: string, target: string, reason: string, trigger: string): boolean;
    /** Move everyone here to `target`; how many moved. */
    drain(target: string, reason: string): number;
  };
}

// OT3-191: staff act only on people BELOW them; equal rank is refused too (a moderator
// cannot kick or mute another moderator). Acting on yourself stays allowed.
function outranks(rank: number, t: { name: string; accountKey?: string }, actor: Player): boolean {
  const self = (t.accountKey !== undefined && t.accountKey === actor.accountKey) || t.name.toLowerCase() === actor.name.toLowerCase();
  return rank >= actor.rank && !self;
}

function outrankSentence(name: string, rank: number, actor: Player): string {
  const label = RANK_NAMES[rank] ?? `rank ${rank}`;
  return rank >= 3
    ? `${name} is not below your rank: they are the ${label}, and staff cannot act on the ${label}.`
    : `${name} is not below your rank: they are ${label === 'admin' ? 'an' : 'a'} ${label} and you are ${RANK_NAMES[actor.rank] ?? `rank ${actor.rank}`}.`;
}

// OT3-295: ONE resolver for every staff action that names somebody, online or offline.
//
// A target's standing is the HIGHEST of its live in-game rank (online only), its ACCOUNT's
// rank and that account's dashboard role (OT3-20: the dashboard owner usually plays at in-game
// rank 0). An OFFLINE character has no live rank, so its standing is its owning account's: the
// live session's account, else accounts.characterOwner (the account doc that lists the
// character), else -- when `who` named an account -- that account. A character whose account no
// longer exists (erased; its PlayerDoc left behind) has nobody to protect: standing 0, marked
// `orphan` in the audit. The lookup never falls back to "an account whose username equals the
// character's name": that would rank a stranger's character by a namesake's account.
//
// Before this, /unstick, /restoreitem, /quest set|clear, /rename and /restore ran the outrank
// check only for an ONLINE target, so a moderator could edit an offline admin's character.
export type TargetKind = 'online' | 'account' | 'char';
export interface StaffTarget {
  kind: TargetKind;
  /** The name at the time: the character's (char / online) or the account's display name. */
  name: string;
  charKey?: string;
  accountKey?: string;
  online?: Player;
  rank: number;
  orphan?: boolean;
}
export type TargetRefusal = { refuse: 'notfound' | 'outrank' | 'unavailable'; text: string };

export async function resolveTarget(ctx: AdminCtx, actor: Player, who: string, kind: TargetKind,
  opts: { outrank?: boolean } = {}): Promise<StaffTarget | TargetRefusal> {
  let t: StaffTarget;
  if (kind === 'online') {
    const p = ctx.roster.findByName(who);
    if (!p) return { refuse: 'notfound', text: `No player named "${who}".${elsewhereHint(ctx, who)}` };
    t = { kind, name: p.name, charKey: p.charId, accountKey: p.accountKey, online: p, rank: p.rank ?? 0 };
  } else if (kind === 'account') {
    if (!ctx.accounts) return { refuse: 'unavailable', text: 'Accounts are not available on this world.' };
    const key = ctx.accounts.keyForUsername(who) ?? who.toLowerCase();
    const account = await ctx.accounts.get(key);
    if (!account) return { refuse: 'notfound', text: `No account named "${who}".` };
    const p = ctx.roster.activeForAccount?.(key) ?? ctx.roster.findByName(account.name);
    t = { kind, name: account.name, accountKey: key, ...(p ? { online: p, charKey: p.charId } : {}), rank: p?.rank ?? 0 };
  } else {
    const p = ctx.roster.findByName(who);
    if (p) {
      t = { kind, name: p.name, charKey: p.charId, accountKey: p.accountKey, online: p, rank: p.rank ?? 0 };
    } else {
      if (!ctx.chars) return { refuse: 'unavailable', text: 'Offline character tools are not available on this world.' };
      const byName = ctx.chars.byName?.(who);
      const charKey = byName ?? await ctx.chars.resolve(who);
      if (!charKey) return { refuse: 'notfound', text: `No character "${who}".` };
      const live = ctx.roster.activeForChar?.(charKey);
      const named = ctx.accounts?.keyForUsername(who);
      const accountKey = live?.accountKey ?? ctx.chars.accountOf?.(charKey) ?? (byName ? undefined : named);
      const charName = live?.name ?? ctx.chars.nameOf?.(charKey);
      t = { kind, name: charName ?? who, charKey, ...(accountKey ? { accountKey } : {}), ...(live ? { online: live } : {}), rank: live?.rank ?? 0 };
    }
  }
  // The owning account's standing (unit-test contexts may carry no account store).
  if (t.accountKey && ctx.accounts) {
    const account = await ctx.accounts.get(t.accountKey);
    if (account) t.rank = Math.max(t.rank, account.rank ?? 0, dashboardRank(account.dashboardRole, account.rank));
    else if (kind === 'char' && !t.online) t.orphan = true;
  } else if (kind === 'char' && !t.online && !t.accountKey) t.orphan = true;
  if (opts.outrank !== false && outranks(t.rank, t, actor)) return { refuse: 'outrank', text: outrankSentence(t.name, t.rank, actor) };
  return t;
}
const refused = (x: StaffTarget | TargetRefusal): x is TargetRefusal => 'refuse' in x;

// OT3-503 slice 5: with layers on, a player "not here" may be playing in ANOTHER layer. Say so,
// and how to reach them, instead of a bare "no player named". '' with layers off.
function elsewhereHint(ctx: AdminCtx, who: string): string {
  const L = ctx.layers;
  if (!L) return '';
  const charKey = ctx.chars?.byName?.(who);
  // The character's account, else a handle, else the name as an account key (a lease row for a
  // key nobody has is simply absent).
  const acct = (charKey ? ctx.chars?.accountOf?.(charKey) : undefined) ?? ctx.accounts?.keyForUsername(who) ?? who.toLowerCase();
  const at = L.whereIs(acct);
  return at && at !== L.layer ? ` They play in layer ${at}: act from that layer (/layer where, the dashboard's layer rows), or /layer move them here from there.` : '';
}

// Finding 2039: WHAT A PLAYER READS NEVER NAMES WHO ACTED. From the dashboard actor.name is the account's sign-in name, an
// e-mail address more often than not. The name is in the audit and the log, and in the answer the operator gets.
const SERVER = 'The server';

// OT3-295: what one Admin.exec call writes to admin_audit besides the result text. Every exit of
// a command sets it: `no(why, text)` for a refusal or an error, `on(target)` once the target is
// resolved, `audit()` for what changed. ok | refused (minrank, veto, outrank) | error (args,
// notfound, unavailable, invalid, exception).
const REFUSED_WHY = new Set(['minrank', 'veto', 'outrank']);
export class AuditRec {
  outcome: AuditOutcome = 'ok';
  why = '';
  reason?: string;
  targetKey?: string;
  targetName?: string;
  fields: Record<string, unknown> = {};
  no(why: string, text: string): string {
    this.outcome = REFUSED_WHY.has(why) ? 'refused' : 'error';
    this.why = why;
    return text;
  }
  on(t: StaffTarget): void {
    this.targetKey = t.charKey ?? t.accountKey ?? t.name;
    this.targetName = t.name;
    if (t.accountKey) this.fields.account = t.accountKey;
    if (t.orphan) this.fields.orphan = true;
  }
  /** Resolution failed: record who was named and why it stopped. */
  miss(who: string, r: TargetRefusal): string {
    this.targetKey ??= who;
    return this.no(r.refuse, r.text);
  }
}
const usage = (rec: AuditRec, text: string) => rec.no('args', text.startsWith('usage') ? text : `usage: ${text}`);

// OT3-180..182: resolve a character for an offline edit. An online target is disconnected
// first: a live client would write its own state straight back over the edit.
async function offlineChar(ctx: AdminCtx, actor: Player, who: string, rec: AuditRec, why: string): Promise<{ charKey: string; label: string } | string> {
  const t = await resolveTarget(ctx, actor, who, 'char');
  if (refused(t)) return rec.miss(who, t);
  rec.on(t);
  if (t.online) {
    // Synchronous: the logout flush lands now, so the edit after this is the last write.
    t.online.peer.disconnect('KICKED', why);
    ctx.resume.revokeAccount(t.online.accountKey); // after: teardown parks a resume ticket
  }
  return { charKey: t.charKey!, label: t.name };
}

const MAX_MUTE_MINUTES = 60 * 24 * 30;

/** The commands a rank may run, one line each. The dashboard's catalog is the same table. */
function adminHelpLines(rank: number): string[] {
  return Object.entries(ADMIN_COMMANDS)
    .filter(([, spec]) => rank >= spec.minRank)
    .map(([, spec]) => `${spec.usage} — ${spec.help}`);
}

interface AdminCommandSpec {
  minRank: number;
  usage: string;
  help: string;
  run(ctx: AdminCtx, actor: Player, args: string[], rec: AuditRec): string | Promise<string>;
}

// Everything a player can name is untrusted text: bound it before it reaches a filename,
// a log line or another client's screen.
function arg(args: string[], i: number): string | undefined {
  const v = args[i];
  return typeof v === 'string' && v.length > 0 && v.length <= MAX_ARG ? v : undefined;
}

export const ADMIN_COMMANDS: Record<string, AdminCommandSpec> = {
  // The capability query, rank-filtered from this same table so it cannot drift from the
  // gate that enforces it.
  help: {
    minRank: 0,
    usage: '/help',
    help: 'list the commands your rank permits',
    run(_ctx, actor) {
      return adminHelpLines(actor.rank).join('\n');
    },
  },
  list: {
    minRank: 0,
    usage: '/list',
    help: 'list players in world with id, rank and cell',
    run(ctx, actor) {
      const players = ctx.roster.inWorld();
      if (players.length === 0) return 'No players in world.';
      // OT3-159: the drill's "who is where": account and character key (what the other tools take),
      // the party, a down, a private fight. Staff only: a player sees the short form.
      if (actor.rank < 1) return players.map((p) => `#${p.id} ${p.name} [${RANK_NAMES[p.rank] ?? p.rank}] ${p.cellKey ?? '-'}`).join('\n');
      const down = new Set(ctx.downed?.staffList().down.map((d) => d.id) ?? []);
      const forks = ctx.forks?.all() ?? [];
      // OT3-503: with layers on, the roster is this layer's; say which.
      const head = ctx.layers ? [`Layer ${ctx.layers.layer} (${players.length} here; /layer where <account> for the others):`] : [];
      return [...head, ...players.map((p) => {
        const party = ctx.partyOf?.(p.id).map((id) => ctx.roster.get?.(id)?.name ?? `#${id}`) ?? [];
        const fork = forks.find((f) => f.members.includes(p.charId)) ?? ctx.escorts?.all().find((e) => e.members.includes(p.charId));
        return `#${p.id} ${p.name} (${p.accountKey} ${p.charId}) [${RANK_NAMES[p.rank] ?? p.rank}] ${p.cellKey ?? '-'}`
          + (p.system === true ? ' SIM PEER' : '') + (party.length ? ` party: ${party.join(', ')}` : '')
          + (down.has(p.id) ? ' DOWNED' : '') + (fork ? ` fork ${fork.id}` : '');
      })].join('\n');
    },
  },
  motd: {
    minRank: 0, // reading is public; SETTING is gated below (rank 2)
    usage: '/motd [text|clear]',
    help: 'show the message of the day, set it, or take it away with clear (rank 2)',
    run(ctx, actor, args, rec) {
      const text = args.join(' ').trim();
      if (!text) return `MOTD: ${ctx.motd()}`;
      if (actor.rank < 2) return rec.no('minrank', refusal('motd', 2, actor.rank));
      if (text.length > 512) return rec.no('args', 'MOTD too long (max 512 chars).');
      if (isMotdClear(text)) { // OT3-3243: an empty text only asks what the message is
        ctx.setMotd('');
        audit(rec, actor, 'motd', { text: '' });
        return 'MOTD cleared.';
      }
      ctx.setMotd(text);
      broadcastChat(ctx.roster, operatorLine(text)); // the operator's own words
      audit(rec, actor, 'motd', { text });
      return `MOTD set to: ${text}`;
    },
  },
  reports: {
    minRank: 1,
    usage: '/reports [n]',
    help: 'list the most recent player reports (moderator)',
    async run(ctx, _actor, args, rec) {
      const n = args[0] === undefined ? 10 : Number(args[0]);
      if (!Number.isInteger(n) || n < 1 || n > MAX_REPORT_LIST) return usage(rec, `/reports [1-${MAX_REPORT_LIST}]`);
      const found = await ctx.moderation.reports.list(n);
      if (found.length === 0) return 'No reports on file.';
      return found
        .map(({ id, doc, status, assignee }) =>
          `#${id} [${status}${assignee ? ` ${assignee}` : ''}] ${doc.ts} ${doc.reporter.name} -> ${doc.target.name}` +
          ` @${doc.target.cellKey ?? '?'}: ${doc.reason.slice(0, 120)}` +
          (doc.context ?? []).slice(-5).map((l) => `\n    ${l.name} (${l.channel}): ${l.text.slice(0, 120)}`).join(''))
        .join('\n');
    },
  },
  // OT3-188: work a report. claim = assigned to you (or to [staff]); close keeps who had it.
  triage: {
    minRank: 1,
    usage: '/triage <report#> <claim|close|open> [staff]',
    help: 'claim, close or reopen a player report (moderator)',
    async run(ctx, actor, args, rec) {
      const id = Number(String(args[0] ?? '').replace(/^#/, ''));
      const verb = args[1];
      const to = { claim: 'assigned', close: 'closed', open: 'open' } as const;
      if (!Number.isInteger(id) || id < 1 || !(verb === 'claim' || verb === 'close' || verb === 'open')) {
        return usage(rec, '/triage <report#> <claim|close|open> [staff]');
      }
      rec.targetKey = `report#${id}`;
      const who = verb === 'claim' ? (arg(args, 2) ?? actor.name) : verb === 'close' ? actor.name : undefined;
      // Close names the closer only when nobody had claimed it (COALESCE keeps a claimant).
      if (!ctx.moderation.reports.setStatus(id, to[verb], who)) return rec.no('notfound', `No report #${id}.`);
      audit(rec, actor, 'triage', { report: id, status: to[verb], assignee: who });
      return `Report #${id} is ${to[verb]}${who && verb === 'claim' ? ` (${who})` : ''}.`;
    },
  },
  // Phase 4: the quest-unstick tool. Stuck quests are inevitable in a system covering
  // 300+ vanilla quests written for one player — Skyrim Together shipped an F3 debugger
  // for exactly this reason — so repair is a first-class feature, not an admission.
  //
  // Rank 0 for the READ: a player looking at their own quest state needs no permission,
  // and is the fastest way for them to tell a moderator what is wrong.
  quest: {
    minRank: 0,
    usage: `/quest [player] [questId text|globals] | /quest set <player|charKey> <questId> <index> [effects] [live] | /quest clear <player|charKey> <questId>`,
    help: 'inspect quest state, or (moderator) force or clear a stage when a quest is stuck; `effects` also applies the world changes of the stages up to it; `live` sets it on an online player\'s screen without a disconnect',
    async run(ctx, actor, args, rec) {
      if (!ctx.questRepair) return rec.no('unavailable', 'Quest repair is not available on this world.');
      const sub = args[0] ?? '';
      if (sub === 'set' || sub === 'clear') {
        // OT3-182: works offline; an online target is disconnected so its rejoin's JournalSync
        // carries the change (a live client would otherwise keep its own journal).
        if (actor.rank < 1) return rec.no('minrank', 'Only a moderator can force a quest stage.');
        const [, who, rawQuest, raw, ...flagArgs] = args;
        const flags = flagArgs.map((f) => f.toLowerCase());
        const use = sub === 'set' ? '/quest set <player|charKey> <questId> <index> [effects] [live]' : '/quest clear <player|charKey> <questId>';
        const okShape = sub === 'set'
          ? raw !== undefined && flags.length <= 2 && flags.every((f) => f === 'effects' || f === 'live') && new Set(flags).size === flags.length
          : raw === undefined;
        if (!who || !rawQuest || !okShape) return usage(rec, use);
        const effects = sub === 'set' && flags.includes('effects');
        const wantLive = sub === 'set' && flags.includes('live');
        const questId = rawQuest.toLowerCase();
        const index = sub === 'set' ? Number(raw) : 0;
        if (!Number.isInteger(index) || index < 0 || index > 0x7fffffff) return rec.no('args', 'Index must be a whole number.');
        if (effects && !ctx.questEffects) return rec.no('unavailable', 'World changes (effects) are not available on this world.');
        // OT3-323: `live` = no disconnect. The server already moves a journal down on a live client:
        // JournalEntry { regress: true } (quests.lua applyJournalEntry, 1.7.1) sets the engine stage
        // and the client's own cache to it, so its echo matches and nothing older is written back
        // (quests.ts journal(): an equal index writes nothing, a lower one is refused). A player
        // not in the world yet (loading, no JournalSync) cannot take it: the disconnect path runs.
        let live: Player | undefined;
        let fellBack = '';
        if (wantLive) {
          const t = await resolveTarget(ctx, actor, who, 'char');
          if (refused(t)) return rec.miss(who, t);
          if (t.online && t.online.inWorld !== false && t.online.journalSyncAt !== undefined) { live = t.online; rec.on(t); }
          else fellBack = t.online ? `${t.name} is still loading (no journal on their client yet): disconnected instead, as without \`live\`.`
            : `${t.name} is offline: edited on disk for their next login.`;
        }
        const got = live
          ? { charKey: live.charId, label: live.name }
          : await offlineChar(ctx, actor, who, rec, `${SERVER} is fixing your character; rejoin to continue.`);
        if (typeof got === 'string') return got;
        ctx.chars!.edit(got.charKey, (doc) => {
          // OT3-454: a new journal revision, so the rejoin's sync moves the stage even below
          // what the client's engine had (a rejoin of the same revision would keep the higher).
          doc.journalEpoch = newJournalEpoch();
          if (sub === 'set') {
            (doc.journal ??= {})[questId] = index;
            return;
          }
          if (doc.journal) delete doc.journal[questId];
          if (doc.journalLog) doc.journalLog = doc.journalLog.filter((e) => e.q.toLowerCase() !== questId);
        });
        // Cooldowns go too: the usual reason a stage is forced is that an encounter never
        // appeared, and leaving the cooldown would block the retry.
        ctx.questRepair.clearSpawnCooldowns(got.charKey, actor.name);
        // OT3-277: and the world facts the quest's later stages caused (the NPC it killed or
        // moved comes back for this character), unless another reached quest also produces them.
        const facts = ctx.facts ? await ctx.facts.clear(got.charKey, { scope: 'quest', questId, ...(sub === 'set' ? { indexAfter: index } : {}) }) : undefined;
        // OT3-295: opt-in, the world changes of every stage up to `index` as this character's facts.
        const applied = effects ? await ctx.questEffects!.apply(got.charKey, questId, index) : undefined;
        if (live) {
          live.peer.sendEvent('JournalEntry', { questId, index, regress: true });
          live.peer.sendEvent('ChatMessage', serverLine(msg('srv.staff.journal_set', { staff: SERVER, quest: questId, index })));
        }
        audit(rec, actor, 'quest', { sub, questId, ...(sub === 'set' ? { index, effects } : {}), ...(wantLive ? { live: live !== undefined } : {}),
          ...(facts ? { factsRemoved: facts.removed, factsKept: facts.kept.length } : {}),
          ...(applied ? { factsSet: applied.set, factsUndone: applied.cleared, factsFailed: applied.failed.length,
            effectsSkipped: applied.skipped } : {}) });
        const head = sub === 'set'
          ? live ? `Set ${got.label}'s ${questId} to ${index} live, no disconnect (spawn cooldowns cleared; their journal moved now).`
            : `Set ${got.label}'s ${questId} to ${index} (spawn cooldowns cleared; applies on their next login).`
          : `Cleared ${got.label}'s ${questId} (applies on their next login).`;
        const parts = fellBack ? [fellBack, head] : [head];
        if (facts && (facts.removed.length || facts.kept.length || facts.failed.length || facts.waits.length)) parts.push(clearSummary(got.label, facts, `quest ${questId}`));
        if (effects) parts.push(applied ? questEffectsSummary(got.label, applied) : 'No world changes applied: no effect tables on this world.');
        return parts.join('\n');
      }
      const who = sub === '' ? actor.name : sub;
      if (sub !== '' && actor.rank < 1 && who.toLowerCase() !== actor.name.toLowerCase()) {
        return rec.no('minrank', 'You can only inspect your own quests.');
      }
      const target = ctx.roster.findByName(who);
      if (!target) return rec.no('notfound', `${who} is not online.`);
      rec.targetKey = target.charId; rec.targetName = target.name;
      const state = ctx.questRepair.inspect(target.charId);
      // OT3-159: `/quest <player> globals` = the character's story globals (per-character world);
      // `/quest <player> <text>` = only the quests whose id contains it (a journal is 100+ rows).
      const filter = args[1]?.toLowerCase();
      const globals = filter === 'globals';
      const all = Object.entries(globals ? state.globals : state.journal).sort(([a], [b]) => a.localeCompare(b));
      const entries = globals || !filter ? all : all.filter(([q]) => q.toLowerCase().includes(filter));
      if (entries.length === 0) {
        return globals ? `${target.name} has no story globals.` : filter ? `${target.name} has no journal entry matching "${filter}".` : `${target.name} has no journal entries.`;
      }
      const more = entries.length > 40 ? [`(+${entries.length - 40} more; add a quest id filter: /quest ${target.name} <text>)`] : [];
      return [...entries.slice(0, 40).map(([q, i]) => `${q} = ${i}`), ...more].join('\n');
    },
  },
  // OT3-277: a character's world facts (quest-caused changes to NPCs and objects that only
  // they see). List, or clear one / a cell / all / what one quest can produce. Works online
  // (live, no disconnect) and offline (on disk for the next login). A clear needs a reason.
  facts: {
    minRank: 1,
    usage: FACTS_USAGE,
    help: 'list or clear a character\'s world facts (an NPC gone or back only for them), online or offline',
    async run(ctx, actor, args, rec) {
      const fa = ctx.facts;
      if (!fa) return rec.no('unavailable', 'World facts are not available on this world.');
      const sep = args.indexOf('--');
      if (sep >= 0) rec.reason = args.slice(sep + 1).join(' ').trim().slice(0, MAX_ARG);
      let resolvedTarget = false;
      const out = await runFactsCommand({
        admin: fa,
        // The one resolver, without the disconnect: fact writes reach an online screen live.
        target: async (who) => {
          const t = await resolveTarget(ctx, actor, who, 'char');
          if (refused(t)) return rec.miss(who, t);
          rec.on(t);
          resolvedTarget = true;
          return { charId: t.charKey!, label: t.name };
        },
        logCleared: (fields) => {
          audit(rec, actor, 'facts', { scope: fields.scope, what: fields.what, removed: fields.removed, kept: fields.kept, failed: fields.failed });
          log('info', 'admin.facts_cleared', fields);
        },
      }, actor.name, args);
      if (rec.outcome === 'ok' && (out.startsWith('usage:') || out.startsWith('A reason is required'))) rec.no('args', out);
      else if (rec.outcome === 'ok' && resolvedTarget && out.startsWith('No character')) rec.no('notfound', out);
      else if (rec.outcome === 'ok' && !resolvedTarget) rec.targetKey ??= args[0];
      return out;
    },
  },
  chatlog: {
    minRank: 1,
    usage: '/chatlog <player> [minutes]',
    help: 'read one player\'s recent chat (moderator)',
    async run(ctx, _actor, args, rec) {
      const name = arg(args, 0);
      if (!name) return usage(rec, '/chatlog <player> [minutes]');
      rec.targetKey = name; rec.targetName = name;
      const minutes = args[1] === undefined ? 15 : Number(args[1]);
      if (!Number.isInteger(minutes) || minutes < 1 || minutes > MAX_CHATLOG_MINUTES) {
        return rec.no('args', `minutes must be an integer 1-${MAX_CHATLOG_MINUTES}.`);
      }
      const lines = await ctx.moderation.chat.readRecent(minutes, name);
      if (lines.length === 0) return `No chat from "${name}" in the last ${minutes} min.`;
      // Tail, not head: the interesting part of an incident is always the end of it.
      return lines
        .slice(-MAX_CHATLOG_LINES)
        .map((l) => `${l.ts} [${l.channel}] ${l.name}: ${l.text}`)
        .join('\n');
    },
  },
  // OT3-719: the names and texts of the custom records an account made (spells, potions,
  // enchanted items, books), AS TYPED, newest first; [masked] = other players see the word
  // filter's copy. A read: no outrank check, as /chatlog.
  records: {
    minRank: 1,
    usage: '/records <account> [count]',
    help: 'list the names and texts of a player\'s custom spells, potions, items and books (moderator)',
    async run(ctx, actor, args, rec) {
      const name = arg(args, 0);
      if (!name) return usage(rec, '/records <account> [count]');
      const n = args[1] === undefined ? 30 : Number(args[1]);
      if (!Number.isInteger(n) || n < 1 || n > MAX_RECORD_ROWS) return rec.no('args', `count must be an integer 1-${MAX_RECORD_ROWS}.`);
      const t = await resolveTarget(ctx, actor, name, 'account', { outrank: false });
      if (refused(t)) return rec.miss(name, t);
      rec.on(t);
      const rows = ctx.moderation.recordTexts.listFor(t.accountKey!, n);
      if (rows.length === 0) return `${t.name} has made no named custom records.`;
      const shown = (s: string, chars: number) => {
        const one = s.replace(/\s+/g, ' ');
        return one.length > MAX_RECORD_SHOWN || chars > s.length ? `${one.slice(0, MAX_RECORD_SHOWN)}... (${chars} chars)` : one;
      };
      return [`${t.name}: ${rows.length} custom record text(s), newest first`,
        ...rows.map((r) => `${new Date(r.tsMs).toISOString().slice(0, 16).replace('T', ' ')} ${r.kind} ${r.recordNetId} `
          + `(${r.name}) ${r.field}: "${shown(r.text, r.chars)}"${r.masked ? ' [masked]' : ''}`)].join('\n');
    },
  },
  mentor: {
    minRank: 1,
    usage: '/mentor <player> revoke|restore',
    help: 'revoke or restore a Novice-channel mentor (moderator)',
    async run(ctx, actor, args, rec) {
      const name = arg(args, 0);
      const sub = args[1];
      if (!name || (sub !== 'revoke' && sub !== 'restore')) return usage(rec, '/mentor <player> revoke|restore');
      if (!ctx.setMentor) return rec.no('unavailable', 'Mentors are not available on this world.');
      const t = await resolveTarget(ctx, actor, name, 'online');
      if (refused(t)) return rec.miss(name, t);
      rec.on(t);
      // Restore clears the revoke to 'off': the player opts back in themselves.
      const r = ctx.setMentor(t.online!, sub === 'revoke' ? 'revoked' : 'off');
      if (r !== 'ok') return rec.no('invalid', `/mentor failed: ${r}`);
      audit(rec, actor, 'mentor', { sub });
      return sub === 'revoke' ? `${t.name} can no longer mentor.` : `${t.name} may opt in as a mentor again.`;
    },
  },
  // OT3-278 (false-positives F10/F13): what the server held back or refused for a player, and the
  // staff flags those raised (auto-expiring evidence, never a punishment). `clear` removes the
  // flags and the account's anomaly tallies (which is also what lifts a quarantine).
  flags: {
    minRank: 1,
    usage: '/flags <account> [clear]',
    help: 'show (or clear) a player\'s refusal flags and last refusals (moderator)',
    async run(ctx, actor, args, rec) {
      const name = arg(args, 0);
      const sub = args[1];
      if (!name || (sub !== undefined && sub !== 'clear')) return usage(rec, '/flags <account> [clear]');
      const t = await resolveTarget(ctx, actor, name, 'account');
      if (refused(t)) return rec.miss(name, t);
      rec.on(t);
      const key = t.accountKey!;
      if (sub === 'clear') {
        const n = refusals.clearFlags(key);
        ctx.moderation.forgetAnomalies(key);
        const lifted = ctx.moderation.quarantine.lift(key); // OT3-497
        audit(rec, actor, 'flags_clear', { flags: n, quarantine: lifted });
        return `Cleared ${n} flag(s) and the anomaly tallies of ${t.name}${lifted ? ', and lifted the quarantine' : ''}.`;
      }
      const ago = (at: number) => `${Math.round((Date.now() - at) / 1000)}s ago`;
      const flags = refusals.flags(key);
      const recent = refusals.recent(key);
      const anomalies = ctx.moderation.anomaliesFor(key);
      const q = ctx.moderation.quarantine.get(key);
      const lines = [
        `${t.name}: ${flags.length} flag(s); anomalies ${JSON.stringify(anomalies)}`,
        ...(q ? [`QUARANTINED (${q.kind}) until ${new Date(q.untilMs).toISOString().slice(0, 16).replace('T', ' ')} UTC`] : []),
        ...flags.map((f) => `FLAG ${ago(f.at)} ${f.check}: ${f.why} ${f.detail ? JSON.stringify(f.detail).slice(0, 300) : ''}`),
        ...recent.slice(-10).map((f) => `  ${ago(f.at)} ${f.check}: ${f.why}${f.held ? ' (held)' : ''}`),
      ];
      return lines.join('\n');
    },
  },
  // OT3-497: quarantined accounts (no drops, no container puts in the shared world), which used
  // to live only in memory with no way to see or lift them short of a restart. Stored with an
  // expiry; `lift` ends one now (and tells the player if online).
  quarantine: {
    minRank: 1,
    usage: '/quarantine [list | lift <account>]',
    help: 'list quarantined accounts, or lift one (moderator)',
    async run(ctx, actor, args, rec) {
      const sub = args[0] ?? 'list';
      const fmt = (ms: number) => new Date(ms).toISOString().slice(0, 16).replace('T', ' ');
      if (sub === 'list' && args.length <= 1) {
        const rows = ctx.moderation.quarantine.list();
        if (rows.length === 0) return 'No account is quarantined.';
        return [`${rows.length} quarantined:`,
          ...rows.slice(0, 50).map((r) => `  ${r.account} (${r.kind}) since ${fmt(r.sinceMs)}, lifts ${fmt(r.untilMs)} UTC`)].join('\n');
      }
      const name = arg(args, 1);
      if (sub !== 'lift' || !name) return usage(rec, '/quarantine [list | lift <account>]');
      const t = await resolveTarget(ctx, actor, name, 'account');
      if (refused(t)) return rec.miss(name, t);
      rec.on(t);
      const key = t.accountKey!;
      const lifted = ctx.moderation.quarantine.lift(key);
      ctx.moderation.forgetAnomalies(key); // a stale tally would mislead /flags
      audit(rec, actor, 'quarantine_lift', { lifted });
      if (!lifted) return `${t.name} is not quarantined.`;
      t.online?.peer.sendEvent('ChatMessage', serverLine(msg('srv.staff.quarantine_lifted')));
      return `Lifted the quarantine of ${t.name}.`;
    },
  },
  mute: {
    minRank: 1,
    usage: `/mute <account> <minutes 1-${MAX_MUTE_MINUTES}|perm> [reason]`,
    help: 'silence an account\'s chat everywhere; a timed mute lifts itself (moderator)',
    async run(ctx, actor, args, rec) {
      const name = arg(args, 0);
      const span = args[1];
      const minutes = span === 'perm' ? 0 : Number(span);
      if (!name || !(span === 'perm' || (Number.isInteger(minutes) && minutes >= 1 && minutes <= MAX_MUTE_MINUTES))) {
        return usage(rec, `/mute <account> <minutes 1-${MAX_MUTE_MINUTES}|perm> [reason]`);
      }
      if (!ctx.setMuted) return rec.no('unavailable', 'Mutes are not available on this world.');
      const t = await resolveTarget(ctx, actor, name, 'account');
      if (refused(t)) return rec.miss(name, t);
      rec.on(t);
      const reason = args.slice(2).join(' ').slice(0, MAX_ARG) || 'no reason was given';
      const until = minutes > 0 ? Date.now() + minutes * 60_000 : undefined;
      ctx.setMuted(t.accountKey!, true, until, reason);
      t.online?.peer.sendEvent('ChatMessage', serverLine(minutes > 0
        ? msg('srv.staff.muted_for', { minutes, reason }) : msg('srv.staff.muted_perm', { reason })));
      audit(rec, actor, 'mute', { minutes: minutes || 'perm', reason });
      return `Muted ${t.name} ${minutes > 0 ? `for ${minutes} min` : 'permanently'}: ${reason}`;
    },
  },
  unmute: {
    minRank: 1,
    usage: '/unmute <account>',
    help: 'lift a moderator mute (moderator)',
    async run(ctx, actor, args, rec) {
      const name = arg(args, 0);
      if (!name) return usage(rec, '/unmute <account>');
      if (!ctx.setMuted) return rec.no('unavailable', 'Mutes are not available on this world.');
      const t = await resolveTarget(ctx, actor, name, 'account');
      if (refused(t)) return rec.miss(name, t);
      rec.on(t);
      ctx.setMuted(t.accountKey!, false);
      audit(rec, actor, 'unmute', {});
      return `Unmuted ${t.name}.`;
    },
  },
  // OT3-159: a duel that should stop, or a flagged player hunting others. The arena pit is
  // consent by standing in it: /send them out.
  pvpoff: {
    minRank: 1,
    usage: '/pvpoff <player> [reason]',
    help: 'end a player\'s duel and drop their PvP flag (it stays off for 5 min)',
    async run(ctx, actor, args, rec) {
      const name = arg(args, 0);
      if (!name) return usage(rec, '/pvpoff <player> [reason]');
      if (!ctx.pvp) return rec.no('unavailable', 'PvP consent is not available on this world.');
      rec.reason = args.slice(1).join(' ').slice(0, MAX_ARG);
      const t = await resolveTarget(ctx, actor, name, 'online');
      if (refused(t)) return rec.miss(name, t);
      rec.on(t);
      const r = ctx.pvp.staffEnd(t.online!);
      audit(rec, actor, 'pvpoff', r);
      return `${t.name}: ${r.duel ? 'duel ended' : 'no duel'}, ${r.flag ? 'flag dropped' : 'no flag'}; the flag cannot go back on for 5 min.`
        + (/arena/i.test(t.online!.cellKey ?? '') ? ' They are in the arena pit (PvP by standing there): /send them out.' : '');
    },
  },
  kick: {
    minRank: 1,
    usage: '/kick <player> [reason]',
    help: 'disconnect a player (they may reconnect)',
    async run(ctx, actor, args, rec) {
      const name = arg(args, 0);
      if (!name) return usage(rec, '/kick <player> [reason]');
      const t = await resolveTarget(ctx, actor, name, 'online');
      if (refused(t)) return rec.miss(name, t);
      rec.on(t);
      const reason = args.slice(1).join(' ').slice(0, MAX_ARG); // none: the page says "The server ended your session."
      t.online!.peer.disconnect('KICKED', reason);
      audit(rec, actor, 'kick', { reason });
      return `Kicked ${t.name}: ${reason || 'no reason given'}`;
    },
  },
  // OT3-180: the "stuck" fix that works offline -- the saved position goes to the respawn
  // point ([rules] respawnCellKey), where the next login spawns.
  unstick: {
    minRank: 1,
    usage: '/unstick <player|account|charKey> <reason>',
    help: 'move a character (online or offline) to the respawn point for their next login',
    async run(ctx, actor, args, rec) {
      const who = arg(args, 0);
      const reason = args.slice(1).join(' ').slice(0, MAX_ARG);
      if (!who || !reason) return usage(rec, '/unstick <player|account|charKey> <reason>');
      rec.reason = reason;
      const got = await offlineChar(ctx, actor, who, rec, `${SERVER} is fixing your character; rejoin to continue.`);
      if (typeof got === 'string') return got;
      const safe = ctx.chars!.safePoint();
      ctx.chars!.edit(got.charKey, (doc) => { doc.position = { ...safe }; });
      audit(rec, actor, 'unstick', { cellKey: safe.cellKey, reason });
      return `Moved ${got.label} to ${safe.cellKey}; they spawn there on their next login.`;
    },
  },
  // OT3-159: a player stuck downed, dead and never respawning, or dying again inside the
  // protection window. Live (no disconnect): the respawn is the one every death takes.
  downed: {
    minRank: 1,
    usage: '/downed | /downed revive <player> | /downed unprotect <player>',
    help: 'list downed players (and parked downs of offline characters); stand one up where they lie; lift revive protection',
    async run(ctx, actor, args, rec) {
      const d = ctx.downed;
      if (!d) return rec.no('unavailable', 'Downed is off on this world ([rules] downed = false); use /respawn.');
      const sub = args[0];
      if (sub === undefined || sub === 'list') {
        const l = d.staffList();
        const lines = [
          ...l.down.map((x) => `down #${x.id} ${x.name} @${x.cellKey} bleed ${Math.round(x.bleedMs / 1000)} s, down ${x.downs}x${x.reviver !== undefined ? `, being revived by #${x.reviver}` : ''}`),
          ...l.parked.map((x) => `parked (offline) ${x.name} [${x.charId}] bleed ${Math.round(x.bleedMs / 1000)} s`),
          ...l.owed.map((c) => `respawn owed at next login: ${ctx.chars?.nameOf?.(c) ?? c} [${c}]`),
          ...l.protectedIds.map((id) => `protected #${id} ${ctx.roster.get?.(id)?.name ?? ''}`.trimEnd()),
        ];
        return lines.length ? lines.join('\n') : 'Nobody is downed.';
      }
      const who = arg(args, 1);
      if ((sub !== 'revive' && sub !== 'unprotect') || !who) return usage(rec, '/downed | /downed revive <player> | /downed unprotect <player>');
      const t = await resolveTarget(ctx, actor, who, 'online');
      if (refused(t)) return rec.miss(who, t);
      rec.on(t);
      if (sub === 'revive') {
        if (!d.staffRevive(t.online!, SERVER)) return rec.no('invalid', `${t.name} is not downed (use /respawn for a dead body).`);
        audit(rec, actor, 'downed', { sub });
        return `Stood ${t.name} up where they lay.`;
      }
      const had = d.staffUnprotect(t.online!.id);
      audit(rec, actor, 'downed', { sub, had });
      return had ? `Lifted ${t.name}'s revive protection.` : `${t.name} had no revive protection running.`;
    },
  },
  respawn: {
    minRank: 1,
    usage: '/respawn <player|charKey> [reason]',
    help: 'send a player to the respawn point now (ends a down, a parked down or an owed respawn); works with downed on or off',
    async run(ctx, actor, args, rec) {
      const who = arg(args, 0);
      if (!who) return usage(rec, '/respawn <player|charKey> [reason]');
      rec.reason = args.slice(1).join(' ').slice(0, MAX_ARG);
      const t = await resolveTarget(ctx, actor, who, ctx.chars ? 'char' : 'online');
      if (refused(t)) return rec.miss(who, t);
      rec.on(t);
      if (ctx.downed) {
        // OT3-1076: now, not after the death wait (the down machine's respawn goes through it).
        ctx.deathWait?.staffNow(t.charKey!, t.online);
        let r: ReturnType<NonNullable<typeof ctx.downed>['staffRespawn']>;
        try { r = ctx.downed.staffRespawn(t.online, t.charKey!); } finally { ctx.deathWait?.staffDone(t.charKey!); }
        if (r === 'none') return rec.no('invalid', `${t.name} is offline with no parked down; /unstick moves their saved position.`);
        audit(rec, actor, 'respawn', { ended: r });
        return r === 'down' ? `Ended ${t.name}'s down; respawning them.`
          : !t.online ? `Dropped ${t.name}'s ${r === 'parked' ? 'parked down' : 'owed respawn'}; their next login is an ordinary one.`
          : `Respawning ${t.name}${r === 'respawn' ? '' : ` (dropped a ${r === 'parked' ? 'parked down' : 'owed respawn'})`}.`;
      }
      if (!t.online) return rec.no('invalid', `${t.name} is not online; /unstick moves their saved position.`);
      if (!ctx.respawn) return rec.no('unavailable', 'Respawn is not available on this world.');
      ctx.respawn(t.online);
      audit(rec, actor, 'respawn', { ended: 'respawn' });
      return `Respawning ${t.name}.`;
    },
  },
  // OT3-159: a quest NPC dead or disabled for EVERYONE (a shared write that should have been a
  // character's fact). Read at rank 1; the clear (everyone's world) at rank 2. /facts is the
  // per-character side; /resetCell (dashboard, owner) the whole cell.
  refstate: {
    minRank: 1,
    usage: '/refstate <cellKey> <refKey> | /refstate <cellKey> <refKey> clear -- <reason>',
    help: 'show one ref\'s shared death/disable and who wrote it (since this process started); clear (admin) stands it up for everyone',
    async run(ctx, actor, args, rec) {
      if (!ctx.refs) return rec.no('unavailable', 'World state is not available here.');
      const cellKey = arg(args, 0), refKey = arg(args, 1);
      const clear = args[2] === 'clear';
      const sep = args.indexOf('--');
      const reason = sep >= 0 ? args.slice(sep + 1).join(' ').trim().slice(0, MAX_ARG) : '';
      if (!cellKey || !refKey || (args[2] !== undefined && !clear) || (clear && !reason)) {
        return usage(rec, '/refstate <cellKey> <refKey> | /refstate <cellKey> <refKey> clear -- <reason>');
      }
      rec.targetKey = `${cellKey}|${refKey}`;
      if (clear) {
        if (actor.rank < 2) return rec.no('minrank', refusal('refstate clear', 2, actor.rank));
        rec.reason = reason;
        const r = await ctx.refs.staffClearRef(cellKey, refKey, actor.name);
        if (!r) return rec.no('args', `"${refKey}" is not a ref key (c:<n>:<file> or n:<n>).`);
        audit(rec, actor, 'refstate', { clear: true, cellKey, refKey, wasDead: r.wasDead, wasDisabled: r.wasDisabled, reason });
        if (!r.wasDead && !r.wasDisabled) return `${refKey} in ${cellKey} has no shared death or disable; nothing changed (a character's own fact? see /facts).`;
        return `Cleared ${[r.wasDead ? 'the shared death' : '', r.wasDisabled ? 'the shared disable' : ''].filter(Boolean).join(' and ')} of ${refKey} in ${cellKey}: `
          + 'it stands for everyone in the cell now (characters with their own fact on it keep it).';
      }
      const st = await ctx.refs.staffRefState(cellKey, refKey);
      const when = (ts: number) => new Date(ts).toISOString().slice(11, 19);
      const lines = [`${refKey} in ${cellKey}: ${st.death ? `DEAD for everyone (${st.death.reset ? 'unique, stands again 2 h after' : st.death.openWorld ? 'open-world, back after 72 h' : st.death.respawns ? 'respawns' : 'stays dead'}${st.death.paced ? ', sooner in a busy cell ([respawn])' : ''})` : 'alive'}, `
        + `${st.enabled === false ? 'DISABLED for everyone' : st.enabled === true ? 'enabled by a script' : 'as the content files say'}.`];
      for (const w of st.writers) lines.push(`  ${when(w.at)} UTC ${w.event} sent by ${w.by} [${w.byChar}]${w.killer ? `, killer ${w.killer}${w.killerChar ? ` [${w.killerChar}]` : ''}` : ''}`);
      if (st.writers.length === 0) lines.push('  no writes seen since this process started (the log has older ones: world.* events with this refKey).');
      return lines.join('\n');
    },
  },
  // OT3-400: the phase budget degrades a busy cell quietly (a capped player's peer simulates the
  // base world: they may be hit by what their screen shows dead; a blow on a per-character NPC is
  // withheld). This makes the state visible to staff, with the same numbers as the metrics.
  phases: {
    minRank: 1,
    usage: '/phases',
    help: 'who is capped by the phase budget right now (cell, players near, waiting time) and per-region slot use; the same numbers as omwmp_phase_* metrics',
    async run(ctx) {
      const b = ctx.phaseBudget;
      if (!b) return 'The phase budget is not running on this world.';
      const capped = b.cappedList();
      const regions = b.stats(b.regions()).filter((s) => s.active > 0 || s.cappedPlayers > 0 || s.overAlert > 0);
      const lines = regions.map((s) => `${s.region}: ${s.active} peer phases, most per cell ${s.maxPerCell} (demand ${s.maxDemandPerCell}), ${s.overAlert} cell(s) over alert, ${s.cappedPlayers} player(s) capped`);
      for (const c of capped.slice(0, 20)) lines.push(`CAPPED ${c.cellKey} [${c.region}] key ${c.key}: ${c.near} player(s) near, waiting ${Math.round(c.waitedMs / 1000)} s`);
      if (capped.length > 20) lines.push(`... and ${capped.length - 20} more`);
      return lines.length > 0 ? lines.join('\n') : 'No phase pressure: nobody is capped.';
    },
  },
  // OT3-159: a private fight that never ends (the copy is stuck, the members stay ghosts to
  // everyone else, or the original looks dead to them). Live: the fact deltas reach screens now.
  forks: {
    minRank: 1,
    usage: '/forks [player|cellKey] | /forks end <id> [here] -- <reason>',
    help: 'list running private fights and escorts (id, cell, age, members, actors); end one: fight copies go back to the world (dead ones stay dead for the members); an escort\'s NPC goes home, or stays where it stands with `here`',
    async run(ctx, actor, args, rec) {
      const fk = ctx.forks;
      const es = ctx.escorts;
      if (!fk && !es) return rec.no('unavailable', 'Private fights are not available on this world.');
      if (args[0] === 'end') {
        const id = arg(args, 1);
        const sep = args.indexOf('--');
        const reason = sep >= 0 ? args.slice(sep + 1).join(' ').trim().slice(0, MAX_ARG) : '';
        const here = args[2] === 'here';
        if (!id || !reason || (sep !== 2 && !(here && sep === 3))) return usage(rec, '/forks end <id> [here] -- <reason>');
        rec.reason = reason;
        rec.targetKey = `fork#${id}`;
        // OT3-323: an escort id first (the two id spaces never collide: both are random hex).
        const er = es?.staffEnd(id, actor.name, here);
        if (er) {
          audit(rec, actor, 'forks', { end: id, escort: true, cellKey: er.cellKey, home: er.home, members: er.members, here, reason });
          return `Ended escort ${id} (in ${er.cellKey}): the copy is retired; for its ${er.members} member(s) the NPC is ${er.at === er.home ? `back at its place in ${er.home}` : `standing in ${er.at}`}.`;
        }
        if (here) return usage(rec, '`here` is for an escort; /forks end <id> -- <reason>');
        const r = fk?.staffEnd(id, actor.name);
        if (!r) return rec.no('notfound', `No running fork or escort ${id} (it may have ended by itself; /forks lists them).`);
        audit(rec, actor, 'forks', { end: id, cellKey: r.cellKey, members: r.members, released: r.released, dead: r.dead, reason });
        return `Ended fork ${id} in ${r.cellKey}: ${r.released} fighting cop${r.released === 1 ? 'y' : 'ies'} back to the world, ${r.dead} dead for its ${r.members} member(s).`;
      }
      const filter = args.join(' ').trim();
      const who = filter ? ctx.roster.findByName(filter) : undefined;
      const now = Date.now();
      const match = (members: string[], cells: string[]) => !filter || (who ? members.includes(who.charId) : cells.some((c) => c.toLowerCase() === filter.toLowerCase()));
      const rows = (fk?.all() ?? []).filter((f) => match(f.members, [f.cellKey]));
      const escorts = (es?.all() ?? []).filter((e) => match(e.members, [e.cellKey, e.home]));
      if (rows.length === 0 && escorts.length === 0) return filter ? `No running fork for "${filter}".` : 'No private fights running.';
      const nameOf = (c: string) => ctx.roster.activeForChar?.(c)?.name ?? ctx.chars?.nameOf?.(c) ?? c;
      return [
        ...rows.map((f) => `${f.id} @${f.cellKey} ${Math.round((now - f.since) / 1000)} s, members ${f.members.map(nameOf).join(', ')}; `
          + [...f.actors.values()].map((a) => `${a.recordId ?? a.refKey} ${a.state}`).join(', ')),
        ...escorts.map((e) => `${e.id} ESCORT ${e.refKey} (home ${e.home}) @${e.cellKey} ${Math.round((now - e.since) / 1000)} s, members ${e.members.map(nameOf).join(', ')}`
          + (e.awaySince !== undefined ? `; nobody near for ${Math.round((now - e.awaySince) / 1000)} s` : '')),
      ].slice(0, 40).join('\n');
    },
  },
  // OT3-194: force a new name on a character (an offensive one). Online targets are
  // disconnected first, like the other character edits, and see the new name on rejoin.
  rename: {
    minRank: 1,
    usage: '/rename <player|account|charKey> <new name> -- <reason>',
    help: 'force a new character name (online or offline); the old name stays in the audit',
    async run(ctx, actor, args, rec) {
      const who = arg(args, 0);
      const rest = args.slice(1).join(' ');
      const [rawName = '', ...why] = rest.split(' -- ');
      const newName = rawName.trim();
      const reason = why.join(' -- ').trim().slice(0, MAX_ARG);
      if (!who || !newName || !reason) return usage(rec, '/rename <player|account|charKey> <new name> -- <reason>');
      rec.reason = reason;
      if (!ctx.chars?.rename) return rec.no('unavailable', 'Renaming is not available on this world.');
      const got = await offlineChar(ctx, actor, who, rec, `${SERVER} is fixing your character; rejoin to continue.`);
      if (typeof got === 'string') return got;
      const res = await ctx.chars.rename(got.charKey, newName);
      if (typeof res === 'string') return rec.no('invalid', res);
      // The character's own stored look carries the name too, and it is the one that counts at
      // the next login: the Welcome restores it into the engine, the client declares it back,
      // OT3-570's freeze holds the declaration to it, and onCharacterNamed writes it onto the
      // slot. Renaming only the slot was undone by that login (OT3-194).
      ctx.chars.edit(got.charKey, (doc) => { if (doc.appearance) doc.appearance.name = newName; });
      audit(rec, actor, 'rename', { oldName: res.old, newName, reason });
      return `Renamed ${res.old} to ${newName}; they and others see it from their next login (old name kept in the audit).`;
    },
  },
  // OT3-323: an offensive HANDLE (the account's public name; /rename is the character's). Live,
  // no disconnect: the same validation as the player's own change, re-announced through
  // Roster.renameLive, and locked so the player cannot put it back for [admin] handleLockDays.
  handle: {
    minRank: 1,
    usage: HANDLE_USAGE,
    help: 'replace an account\'s public handle live (no disconnect); @reset picks a neutral one; the player cannot change it back for [admin] handleLockDays',
    async run(ctx, actor, args, rec) {
      const who = arg(args, 0);
      const sep = args.indexOf('--');
      const raw = arg(args, 1);
      const reason = sep >= 0 ? args.slice(sep + 1).join(' ').trim().slice(0, MAX_ARG) : '';
      if (!who || !raw || sep !== 2 || !reason) return usage(rec, HANDLE_USAGE);
      rec.reason = reason;
      if (!ctx.handles) return rec.no('unavailable', 'Handles are not kept on this world.');
      const t = await resolveTarget(ctx, actor, who, ctx.roster.findByName(who) ? 'online' : 'account');
      if (refused(t)) return rec.miss(who, t);
      rec.on(t);
      if (!t.accountKey) return rec.no('notfound', `${t.name} has no account.`);
      const lockUntil = Date.now() + ctx.handles.lockMs;
      const reset = raw.toLowerCase() === '@reset';
      let r: Awaited<ReturnType<NonNullable<AdminCtx['handles']>['set']>> = { ok: false, why: 'taken' };
      let handle = raw;
      for (let i = 0; i < (reset ? 8 : 1) && !r.ok; i++) {
        if (reset) handle = `Wanderer${Math.floor(10000 + Math.random() * 90000)}`;
        r = await ctx.handles.set(t.accountKey, handle, lockUntil);
        if (!r.ok && r.why !== 'taken') break;
      }
      if (!r.ok) {
        const why: Record<string, string> = { badformat: 'a handle is 3-20 letters and digits', 'reserved-word': 'that word is reserved',
          taken: 'another account holds or reserves it', same: 'that is already their handle', noaccount: 'no such account' };
        return rec.no(r.why === 'noaccount' ? 'notfound' : 'invalid', `Handle not changed: ${why[r.why] ?? r.why}.`);
      }
      const until = new Date(lockUntil).toISOString().slice(0, 16).replace('T', ' ');
      for (const p of ctx.roster.inWorld()) {
        if (p.accountKey === t.accountKey) p.peer.sendEvent('ChatMessage', serverLine(msg('srv.staff.handle_changed', { staff: SERVER, handle, reason })));
      }
      audit(rec, actor, 'handle', { old: r.old, handle, reset, lockedUntil: new Date(lockUntil).toISOString(), live: r.sessions, reason });
      return `Handle of ${t.accountKey} is now ${handle} (was ${r.old ?? 'none'}); `
        + (r.sessions ? `shown live to everyone (${r.sessions} session(s), no disconnect)` : 'they are offline: it applies at their next join')
        + `. Locked until ${until} UTC. The old handle is held so nobody else can take it.`;
    },
  },
  // OT3-181: put an item back on a character, online or offline, through the item ledger.
  // /give stays the live tool; this one is for restitution and always leaves a trail.
  restoreitem: {
    minRank: 2,
    usage: '/restoreitem <player|account|charKey> <recordId> <count> [live] [condition=N] [charge=N] [soul=<id>] <reason>',
    help: 'add an item to a character (online or offline); ledgered with the reason; `live` hands it to an online player without a disconnect',
    async run(ctx, actor, args, rec) {
      const who = arg(args, 0);
      const recordId = arg(args, 1)?.toLowerCase();
      const count = Number(args[2]);
      const wantLive = args[3]?.toLowerCase() === 'live';
      // Economy fix 3: the restored item's own state (condition=N charge=N soul=<id>), so a
      // restitution is not a repaired or emptied copy. Applied on the disk path.
      const st: { condition?: number; charge?: number; soul?: string } = {};
      let at = wantLive ? 4 : 3;
      for (; at < args.length; at++) {
        const m = /^(condition|charge|soul)=(.+)$/i.exec(args[at] ?? '');
        if (!m) break;
        const k = m[1]!.toLowerCase(), v = m[2]!;
        if (k === 'soul') st.soul = v.toLowerCase().slice(0, 64);
        else { const n = Number(v); if (Number.isFinite(n) && n >= 0 && n <= 65535) st[k as 'condition' | 'charge'] = n; }
      }
      const reason = args.slice(at).join(' ').slice(0, MAX_ARG);
      if (!who || !recordId || !reason) return usage(rec, '/restoreitem <player|account|charKey> <recordId> <count> [live] <reason>');
      rec.reason = reason;
      if (!Number.isInteger(count) || count < 1 || count > 10000) return rec.no('args', 'count must be an integer 1-10000.');
      if (!ctx.ledger) return rec.no('unavailable', 'The item ledger is not available on this world.');
      // OT3-323: `live` = the /give path (AdminGive: the client creates the item, its inventory
      // diff reports it, item sources credit it as staff), ledgered like the disk restore. A
      // player not in the world (offline, loading) gets the disk edit below instead.
      let fellBack = '';
      if (wantLive) {
        const t = await resolveTarget(ctx, actor, who, 'char');
        if (refused(t)) return rec.miss(who, t);
        if (t.online && t.online.inWorld !== false) {
          rec.on(t);
          const p = t.online;
          if (recordId === GOLD_ID) hintGold(p, 'admin');
          itemSources.credit(p, 'staff', recordId, count);
          giveItem(p, ctx.records, recordId, count, coded('note', msg('srv.staff.gave_back', { staff: SERVER, count, item: recordId })));
          ctx.ledger({ id: 0, ts: Date.now(), reason: `restore by ${actor.name}: ${reason}`,
            a: { char: `staff:${actor.accountKey}`, name: actor.name, gave: [{ id: recordId, n: count }] },
            b: { char: p.charId, name: p.name, gave: [] } });
          audit(rec, actor, 'restoreitem', { recordId, count, reason, live: true });
          return `Gave ${count}x ${recordId} back to ${p.name} live, no disconnect (ledgered). Check with /inventory after their next sync.`;
        }
        fellBack = t.online ? `${t.name} is still loading: disconnected and edited on disk instead. ` : `${t.name} is offline: edited on disk. `;
      }
      const got = await offlineChar(ctx, actor, who, rec, `${SERVER} is fixing your character; rejoin to continue.`);
      if (typeof got === 'string') return got;
      ctx.chars!.edit(got.charKey, (doc) => {
        const inv = (doc.inventory ??= []);
        const stack = inv.find((i) => i.id.toLowerCase() === recordId);
        if (stack) stack.n += count;
        else inv.push({ id: recordId, n: count });
        if (Object.keys(st).length) {
          const states = (doc.itemStates ??= {});
          const key = stack?.id ?? recordId;
          (states[key] ??= []).push({ n: count, ...st });
        }
      });
      ctx.ledger({ id: 0, ts: Date.now(), reason: `restore by ${actor.name}: ${reason}`,
        a: { char: `staff:${actor.accountKey}`, name: actor.name, gave: [{ id: recordId, n: count }] },
        b: { char: got.charKey, name: got.label, gave: [] } });
      audit(rec, actor, 'restoreitem', { recordId, count, reason, ...(wantLive ? { live: false } : {}) });
      return `${fellBack}Restored ${count}x ${recordId} to ${got.label}; it is there on their next login.`;
    },
  },
  // OT3-3623: how often a character's own story has somebody dead (GetDeadCount): lines and quests go by it, and neither /quest
  // nor /facts touches it. The same way as /takeitem: disconnect, edit the stored doc; the old value is in the audit.
  deathcount: {
    minRank: 2,
    usage: '/deathcount <player|account|charKey> <recordId> <0-100> <reason>',
    help: 'set how often one actor is dead in a character\'s own story (online or offline); the mark that keeps them away is /facts',
    async run(ctx, actor, args, rec) {
      const who = arg(args, 0);
      const recordId = arg(args, 1)?.toLowerCase();
      const count = Number(args[2]);
      const reason = args.slice(3).join(' ').slice(0, MAX_ARG);
      if (!who || !recordId || !args[2] || !reason) return usage(rec, '/deathcount <player|account|charKey> <recordId> <0-100> <reason>');
      rec.reason = reason;
      if (!Number.isInteger(count) || count < 0 || count > 100) return rec.no('args', 'the count must be an integer 0-100.');
      const got = await offlineChar(ctx, actor, who, rec, `${SERVER} is fixing your character; rejoin to continue.`);
      if (typeof got === 'string') return got;
      let was = 0;
      ctx.chars!.edit(got.charKey, (doc) => {
        const kills = (doc.kills ??= {});
        for (const id of Object.keys(kills)) if (id.toLowerCase() === recordId) { was = Math.max(was, kills[id]!); delete kills[id]; }
        if (count > 0) kills[recordId] = count;
      });
      audit(rec, actor, 'deathcount', { recordId, was, count, reason });
      return `${got.label}: ${recordId} is counted dead ${count} time(s) now (was ${was}); it holds from their next login.`;
    },
  },
  // OT3-159: a duplicated item (or a quest item that should not be there) comes off, the same
  // way /restoreitem puts one on: disconnect, edit the stored doc, ledger it with the reason.
  takeitem: {
    minRank: 2,
    usage: '/takeitem <player|account|charKey> <recordId> <count|all> <reason>',
    help: 'remove an item from a character (online or offline); ledgered with the reason',
    async run(ctx, actor, args, rec) {
      const use = '/takeitem <player|account|charKey> <recordId> <count|all> <reason>';
      const who = arg(args, 0);
      const recordId = arg(args, 1)?.toLowerCase();
      const all = args[2] === 'all';
      const count = all ? Infinity : Number(args[2]);
      const reason = args.slice(3).join(' ').slice(0, MAX_ARG);
      if (!who || !recordId || !reason) return usage(rec, use);
      rec.reason = reason;
      if (!all && (!Number.isInteger(count) || count < 1 || count > 10000)) return rec.no('args', 'count must be an integer 1-10000 or all.');
      if (!ctx.ledger) return rec.no('unavailable', 'The item ledger is not available on this world.');
      const got = await offlineChar(ctx, actor, who, rec, `${SERVER} is fixing your character; rejoin to continue.`);
      if (typeof got === 'string') return got;
      let taken = 0;
      ctx.chars!.edit(got.charKey, (doc) => {
        const inv = doc.inventory ?? [];
        let left = count;
        for (const st of inv) {
          if (st.id.toLowerCase() !== recordId || left <= 0) continue;
          const n = Math.min(st.n, left);
          st.n -= n; left -= n; taken += n;
        }
        doc.inventory = inv.filter((st) => st.n > 0);
      });
      if (taken === 0) return rec.no('notfound', `${got.label} holds no ${recordId} in their saved inventory (they were disconnected; nothing changed).`);
      ctx.ledger({ id: 0, ts: Date.now(), reason: `removed by ${actor.name}: ${reason}`,
        a: { char: got.charKey, name: got.label, gave: [{ id: recordId, n: taken }] },
        b: { char: `staff:${actor.accountKey}`, name: actor.name, gave: [] } });
      audit(rec, actor, 'takeitem', { recordId, count: taken, reason });
      return `Removed ${taken}x ${recordId} from ${got.label}; gone on their next login.`;
    },
  },
  // OT3-159: what the server has on record for a character's inventory, and its item-source
  // tally. The peer's avatar may hold something newer until the next inventory sync; OT3-323
  // shows the peer's last report beside it.
  inventory: {
    minRank: 1,
    usage: '/inventory <player|account|charKey> [recordId text]',
    help: 'read a character\'s saved inventory (online or offline), the sim peer\'s last report on the live avatar (items, bars, age), and their unexplained-item tally',
    async run(ctx, actor, args, rec) {
      const who = arg(args, 0);
      if (!who) return usage(rec, '/inventory <player|account|charKey> [recordId text]');
      if (!ctx.chars?.doc) return rec.no('unavailable', 'Character records are not available on this world.');
      const t = await resolveTarget(ctx, actor, who, 'char', { outrank: false });
      if (refused(t)) return rec.miss(who, t);
      rec.on(t);
      const doc = await ctx.chars.doc(t.charKey!);
      if (!doc) return rec.no('notfound', `No saved record for ${t.name}.`);
      const filter = args[1]?.toLowerCase();
      const inv = (doc.inventory ?? []).filter((st) => !filter || st.id.toLowerCase().includes(filter));
      const tally = ctx.itemSourceOf?.(t.charKey!);
      const head = `${t.name} [${t.charKey}] ${t.online ? 'online (record = last sync from their client)' : 'offline'}: ${inv.length} stack(s)`
        + (tally ? `; item sources: ${tally.unexplained} unexplained (${tally.unexplainedItems} items), ${tally.likely} likely, ${tally.explained} explained` : '');
      // OT3-323: beside the record, the sim peer's last report on the live avatar (no new query:
      // what AvatarItemStatesBatch / AvatarStatsBatch last said, with its age). The item part
      // covers stateful stacks only (weapons, armour, enchanted, soul gems): the peer reports no
      // plain items.
      const peerItems = t.online?.peerItemCounts;
      const bars = t.online?.peerBars;
      const age = (at: number) => `${Math.max(0, Math.round((Date.now() - at) / 1000))} s ago`;
      const peerOf = (id: string) => {
        const k = Object.keys(peerItems?.counts ?? {}).find((r) => r.toLowerCase() === id.toLowerCase());
        return k === undefined ? undefined : peerItems!.counts[k];
      };
      const saved = new Map<string, number>();
      for (const st of inv) saved.set(st.id.toLowerCase(), (saved.get(st.id.toLowerCase()) ?? 0) + st.n);
      const peerOnly = Object.entries(peerItems?.counts ?? {}).filter(([r]) => !saved.has(r.toLowerCase()) && (!filter || r.toLowerCase().includes(filter)));
      const lines = inv.slice(0, 60).map((st) => {
        const pv = peerOf(st.id);
        return `  ${st.id} x${st.n}` + (pv !== undefined && pv !== saved.get(st.id.toLowerCase()) ? `  (peer: x${pv})` : '');
      });
      const peerHead = !t.online ? [] : [
        bars ? `  peer bars ${age(bars.at)}: health ${Math.round(bars.hp.c)}/${Math.round(bars.hp.b)}, magicka ${Math.round(bars.mp.c)}/${Math.round(bars.mp.b)}, fatigue ${Math.round(bars.ft.c)}/${Math.round(bars.ft.b)}`
          : '  peer bars: none reported (not driving input, or a cell the peer does not hold)',
        peerItems ? `  peer items ${age(peerItems.at)} (stateful stacks only; shown where they differ from the record)` : '  peer items: none reported',
      ];
      return [head, ...peerHead, ...lines, ...peerOnly.slice(0, 20).map(([r, n]) => `  ${r} (peer only: x${n})`),
        ...(inv.length > 60 ? [`  (+${inv.length - 60} more; add a filter)`] : [])].join('\n');
    },
  },
  tp: {
    minRank: 1,
    usage: '/tp <player>',
    help: 'teleport a player to you',
    async run(ctx, actor, args, rec) {
      const name = arg(args, 0);
      if (!name) return usage(rec, '/tp <player>');
      // Moving somebody else's body: the outrank rule applies.
      const t = await resolveTarget(ctx, actor, name, 'online');
      if (refused(t)) return rec.miss(name, t);
      rec.on(t);
      if (!actor.cellKey || !actor.pose) return rec.no('invalid', 'You are not in a cell yet.');
      if (t.online!.id === actor.id) return rec.no('invalid', 'You are already there.');
      sendTeleport(t.online!, actor.cellKey, actor.pose);
      audit(rec, actor, 'tp', { cellKey: actor.cellKey });
      return `Teleported ${t.name} to you.`;
    },
  },
  tpto: {
    minRank: 1,
    usage: '/tpto <player>',
    help: 'teleport yourself to a player',
    async run(ctx, actor, args, rec) {
      const name = arg(args, 0);
      if (!name) return usage(rec, '/tpto <player>');
      // Moves only the actor, so no outrank check: going to where an admin stands edits nobody.
      const t = await resolveTarget(ctx, actor, name, 'online', { outrank: false });
      if (refused(t)) return rec.miss(name, t);
      rec.on(t);
      const target = t.online!;
      if (!target.cellKey || !target.pose) return rec.no('invalid', `${target.name} is not in a cell yet.`);
      if (target.id === actor.id) return rec.no('invalid', 'You are already there.');
      sendTeleport(actor, target.cellKey, target.pose);
      audit(rec, actor, 'tpto', { cellKey: target.cellKey });
      return `Teleporting you to ${target.name}.`;
    },
  },
  // OT3-159: /tp and /tpto move the ACTOR's body, so a dashboard operator (no body) could not
  // move anybody. This moves one player to another, or to the respawn point, live: the client
  // loads the cell itself (works with the player's cell unsimulated; /unstick is the offline one).
  send: {
    minRank: 1,
    usage: '/send <player> <toPlayer|@respawn> [reason]',
    help: 'teleport a player to another player, or to the respawn point, without disconnecting them',
    async run(ctx, actor, args, rec) {
      const name = arg(args, 0), dest = arg(args, 1);
      if (!name || !dest) return usage(rec, '/send <player> <toPlayer|@respawn> [reason]');
      rec.reason = args.slice(2).join(' ').slice(0, MAX_ARG);
      const t = await resolveTarget(ctx, actor, name, 'online');
      if (refused(t)) return rec.miss(name, t);
      rec.on(t);
      let at: { cellKey: string; x: number; y: number; z: number };
      let label: string;
      let told: Msg; // OT3-721: what the moved player reads
      if (dest.toLowerCase() === '@respawn') {
        if (!ctx.chars) return rec.no('unavailable', 'The respawn point is not known on this world.');
        at = ctx.chars.safePoint();
        label = `the respawn point (${at.cellKey})`;
        told = msg('srv.staff.moving_to_respawn', { staff: SERVER, cell: at.cellKey });
      } else {
        const to = ctx.roster.findByName(dest);
        if (!to) return rec.no('notfound', `No player named "${dest}".`);
        if (to.id === t.online!.id) return rec.no('invalid', 'That is the same player.');
        if (!to.cellKey || !to.pose) return rec.no('invalid', `${to.name} is not in a cell yet.`);
        at = { cellKey: to.cellKey, x: to.pose.x, y: to.pose.y, z: to.pose.z };
        label = `${to.name} (${to.cellKey})`;
        told = msg('srv.staff.moving_to_player', { staff: SERVER, name: to.name, cell: to.cellKey });
      }
      sendTeleport(t.online!, at.cellKey, at);
      t.online!.peer.sendEvent('ChatMessage', serverLine(told));
      audit(rec, actor, 'send', { to: dest, cellKey: at.cellKey });
      return `Teleporting ${t.name} to ${label}. If they do not arrive (still loading, client stuck), /unstick moves their saved position.`;
    },
  },
  give: {
    minRank: 2,
    usage: '/give <player> <recordId> <count> <reason>',
    help: 'add an item to a player\'s inventory (the reason is audited)',
    async run(ctx, actor, args, rec) {
      const name = arg(args, 0);
      const recordId = arg(args, 1);
      // OT3-191: item creation is an economy event, so it always says why (the audit row keeps it).
      const reason = args.slice(3).join(' ').slice(0, MAX_ARG);
      if (!name || !recordId || !reason) return usage(rec, '/give <player> <recordId> <count> <reason>');
      rec.reason = reason;
      const count = Number(args[2]);
      if (!Number.isInteger(count) || count < 1 || count > 10000) return rec.no('args', 'count must be an integer 1-10000.');
      const t = await resolveTarget(ctx, actor, name, 'online');
      if (refused(t)) return rec.miss(name, t);
      rec.on(t);
      if (recordId.toLowerCase() === GOLD_ID) hintGold(t.online!, 'admin'); // OT3-189
      itemSources.credit(t.online!, 'staff', recordId, count); // OT3-278
      giveItem(t.online!, ctx.records, recordId, count);
      audit(rec, actor, 'give', { recordId, count, reason });
      return `Gave ${count}x ${recordId} to ${t.name}.`;
    },
  },
  // OT3-184: put one character back to how it was N minutes ago. Online targets are
  // disconnected first (a live client would write its state straight back); the rejoin
  // loads the restored doc. OT3-295: offline characters by name, account or key, outrank included.
  restore: {
    minRank: 2,
    usage: '/restore <player|account|charKey> <minutesAgo> <reason>',
    help: 'restore one character to a snapshot from N minutes ago',
    async run(ctx, actor, args, rec) {
      const who = arg(args, 0);
      const minutes = Number(args[1]);
      const reason = args.slice(2).join(' ').slice(0, MAX_ARG);
      if (!who || !Number.isInteger(minutes) || minutes < 1 || minutes > 7 * 24 * 60 || !arg(args, 2)) {
        return usage(rec, '/restore <player|account|charKey> <minutesAgo 1-10080> <reason>');
      }
      rec.reason = reason;
      if (!ctx.restore) return rec.no('unavailable', 'Restore is not available on this world.');
      // Without the offline tools, a raw character key is still restorable (it outranks nobody known).
      const got = ctx.chars
        ? await offlineChar(ctx, actor, who, rec, 'Your character was restored by the server; rejoin to continue.')
        : await (async () => {
          const t = await resolveTarget(ctx, actor, who, 'online');
          if (refused(t) && t.refuse !== 'notfound') return rec.miss(who, t);
          if (refused(t)) { rec.targetKey = who; rec.targetName = who; return { charKey: who, label: who }; }
          rec.on(t);
          t.online!.peer.disconnect('KICKED', 'Your character was restored by the server; rejoin to continue.');
          ctx.resume.revokeAccount(t.online!.accountKey);
          return { charKey: t.charKey!, label: t.name };
        })();
      if (typeof got === 'string') return got;
      const ts = ctx.restore(got.charKey, Date.now() - minutes * 60_000);
      if (ts === undefined) return rec.no('notfound', `No snapshot of ${got.label} from ${minutes} min ago or earlier.`);
      audit(rec, actor, 'restore', { minutes, snapshot: new Date(ts).toISOString(), reason });
      return `Restored ${got.label} to ${new Date(ts).toISOString()}.`;
    },
  },
  ban: {
    minRank: 2,
    usage: BAN_USAGE,
    help: 'ban an account (kicks them if online); a timed ban lifts itself',
    async run(ctx, actor, args, rec) {
      const name = arg(args, 0);
      const terms = banTerms(args);
      if (!name || !terms) return usage(rec, BAN_USAGE);
      const { reason, until } = terms;
      rec.reason = reason;
      const t = await resolveTarget(ctx, actor, name, 'account');
      if (refused(t)) return rec.miss(name, t);
      rec.on(t);
      ctx.bans.banAccount(t.name, actor.name, reason, until);
      // The account flag is the permanent marker only: a timed ban lives in bans.db alone, so
      // it can lift itself there (every login path checks bans.db too).
      ctx.accounts.setBanned(t.name, !until);
      ctx.resume.revokeAccount(t.name.toLowerCase()); // no rejoin-in-place for a banned account
      t.online?.peer.disconnect('BANNED', banWords({ reason, until }));
      audit(rec, actor, 'ban', { reason, until: until ? new Date(until).toISOString() : 'perm' });
      return `Banned ${t.name}${forSpan(until)}: ${reason}`;
    },
  },
  schedule: {
    minRank: 2,
    usage: SCHEDULE_USAGE,
    help: 'broadcast or set the MOTD later (survives a restart); list or cancel pending ones',
    run(ctx, actor, args, rec) {
      if (!ctx.schedule) return rec.no('unavailable', 'Scheduling is not available on this server.');
      const when = (ts: number) => new Date(ts).toISOString().slice(0, 16).replace('T', ' ');
      if (args[0] === 'list') {
        const rows = ctx.schedule.list();
        return rows.length === 0 ? 'Nothing scheduled.'
          : rows.map((r) => `#${r.id} ${when(r.at)} UTC ${r.kind} by ${r.by}: ${r.text}`).join('\n');
      }
      if (args[0] === 'cancel') {
        const id = Number(args[1]);
        if (!Number.isInteger(id)) return usage(rec, SCHEDULE_USAGE);
        rec.targetKey = `schedule#${id}`;
        if (!ctx.schedule.cancel(id)) return rec.no('notfound', `Nothing scheduled as #${id}.`);
        audit(rec, actor, 'schedule', { cancel: id });
        return `Cancelled #${id}.`;
      }
      const m = /^(\d+)([mhd])$/i.exec(args[0] ?? '');
      const ms = m ? Number(m[1]) * SPAN_MS[m[2]!.toLowerCase()]! : 0;
      const kind = args[1]?.toLowerCase() === 'motd' ? 'motd' : 'say';
      const text = args.slice(kind === 'motd' ? 2 : 1).join(' ').trim();
      if (!(ms > 0 && ms <= MAX_SCHEDULE_MS) || !text) return usage(rec, SCHEDULE_USAGE);
      if (text.length > 512) return rec.no('args', 'Text too long (max 512 chars).');
      const at = Date.now() + ms;
      const id = ctx.schedule.add(at, kind, text, actor.name);
      rec.targetKey = `schedule#${id}`;
      audit(rec, actor, 'schedule', { id, at: new Date(at).toISOString(), kind, text });
      return `Scheduled #${id} ${kind === 'motd' ? 'MOTD change' : 'broadcast'} for ${when(at)} UTC.`;
    },
  },
  logins: {
    minRank: 2,
    usage: '/logins <account>',
    help: 'recent logins (time, character, address) and other accounts seen on the same addresses',
    async run(ctx, actor, args, rec) {
      const name = arg(args, 0);
      if (!name) return usage(rec, '/logins <account>');
      if (!ctx.logins) return rec.no('unavailable', 'Login history is not kept on this server.');
      // A read: resolved through the one resolver for the name, no outrank (staff may look).
      const t = await resolveTarget(ctx, actor, name, 'account', { outrank: false });
      if (refused(t)) return rec.miss(name, t);
      rec.on(t);
      const key = t.accountKey!;
      const rows = ctx.logins.recent(key);
      if (rows.length === 0) return `No logins recorded for ${t.name}.`;
      const when = (ts: number) => new Date(ts).toISOString().slice(0, 16).replace('T', ' ');
      const lines = [`Recent logins for ${t.name}:`, ...rows.map((r) => `  ${when(r.ts)} UTC  ${r.character}  ${r.ip}`)];
      const alts = ctx.logins.sharingIp(key);
      lines.push(alts.length ? 'Same address as:' : 'No other account seen on these addresses.');
      for (const a of alts) lines.push(`  ${a.account} (${a.ip})`);
      return lines.join('\n');
    },
  },
  unban: {
    minRank: 2,
    usage: '/unban <account|ip>',
    help: 'lift an account or IP ban',
    async run(ctx, actor, args, rec) {
      const name = arg(args, 0);
      if (!name) return usage(rec, '/unban <account|ip>');
      // No outrank check: lifting a ban takes nothing from the target.
      rec.targetKey = name; rec.targetName = name;
      const lifted = await liftAccountBan(ctx.bans, ctx.accounts, name);
      const liftedIp = ctx.bans.unbanIp(name);
      if (!lifted && !liftedIp) return rec.no('notfound', `"${name}" is not banned.`);
      if (lifted) rec.targetKey = lifted.toLowerCase();
      audit(rec, actor, 'unban', { account: lifted !== undefined, ip: liftedIp });
      return `Unbanned ${lifted ?? name}${liftedIp ? ' (IP)' : ''}.`;
    },
  },
  ipban: {
    minRank: 2,
    usage: IPBAN_USAGE,
    help: 'ban the address of an online player, or a literal IP; a timed ban lifts itself',
    async run(ctx, actor, args, rec) {
      const who = arg(args, 0);
      const terms = banTerms(args);
      if (!who || !terms) return usage(rec, IPBAN_USAGE);
      const { reason, until } = terms;
      rec.reason = reason;
      const t = await resolveTarget(ctx, actor, who, 'online');
      if (refused(t) && t.refuse !== 'notfound') return rec.miss(who, t);
      const target = refused(t) ? undefined : t;
      if (!target && !looksLikeIp(who)) return rec.no('notfound', `No online player named "${who}" and "${who}" is not an IP.`);
      const ip = target?.online?.ip ?? who;
      if (target) rec.on(target);
      else rec.targetKey = ip;
      // OT3-295: a literal address protects whoever is playing from it: the ban would drop them.
      for (const p of ctx.roster.inWorld()) {
        if (p.ip !== ip || target?.online === p) continue;
        const o = await resolveTarget(ctx, actor, p.name, 'online');
        if (refused(o)) return rec.no(o.refuse, `${o.text} (they are playing from ${ip})`);
      }
      ctx.bans.banIp(ip, actor.name, reason, until);
      for (const p of ctx.roster.inWorld()) if (p.ip === ip) p.peer.disconnect('BANNED', `This internet address is banned: ${banWords({ reason, until })}`);
      audit(rec, actor, 'ipban', { ip, reason, until: until ? new Date(until).toISOString() : 'perm' });
      return `IP-banned ${ip}${forSpan(until)}: ${reason}`;
    },
  },
  // OT3-159: the dashboard's settings save needs a restart for everything. These three are read
  // at use time, so they can change mid-session: not saved (also save them in Settings, or the
  // restart puts config.toml's value back). OT3-323: rules.downed too (off resolves every down; on is
  // guarded, see below). Everything else needs the settings page and a restart.
  live: {
    minRank: 3,
    usage: '/live | /live maxPlayers <n> | /live registration open|closed | /live probationHours <h> | /live admitCells <n> | /live admitMaxWaitMin <min> | /live rules.downed on|off',
    help: 'show or change, until the next restart, the max players, in-world registration, probation hours, who waits for a new area (admitCells, admitMaxWaitMin) and downed (owner)',
    run(ctx, actor, args, rec) {
      const c = ctx.liveConfig;
      if (!c) return rec.no('unavailable', 'Live settings are not available here.');
      const now = () => `maxPlayers ${c.server.maxPlayers}, registration ${c.login.allowRegistration ? 'open' : 'closed'}, probationHours ${c.limits.probationHours}`
        + (ctx.valve ? `, admitCells ${c.simPeer?.admitHeldCellsPerPeer ?? 0}, admitMaxWaitMin ${c.simPeer?.admitMaxWaitMin ?? 0}` : '')
        + (c.rules ? `, rules.downed ${c.rules.downed === true ? 'on' : 'off'}` : '');
      const wait = ctx.valve?.waiting() ?? []; // finding 2152: nobody could see who waits for a new area
      const [key, raw] = args;
      if (key === undefined) return `Live: ${now()}.` + (wait.length === 0 ? '' : ` ${wait.length} waiting because their place would be a new area: `
        + `${wait.slice(0, 10).map((w) => `${w.name} (${w.cellKey ?? 'no place yet'}, ${Math.floor(w.waitedSec / 60)} min)`).join(', ')}${wait.length > 10 ? ', ...' : ''}.`);
      const use = '/live | /live maxPlayers <n> | /live registration open|closed | /live probationHours <h> | /live admitCells <n> | /live admitMaxWaitMin <min> | /live rules.downed on|off';
      let extra = '';
      rec.targetKey = `live:${key}`;
      let before: unknown;
      if (key === 'maxPlayers') {
        const n = Number(raw);
        if (!Number.isInteger(n) || n < 1 || n > 10000) return usage(rec, use);
        before = c.server.maxPlayers; c.server.maxPlayers = n;
      } else if (key === 'registration') {
        if (raw !== 'open' && raw !== 'closed') return usage(rec, use);
        before = c.login.allowRegistration ? 'open' : 'closed'; c.login.allowRegistration = raw === 'open';
      } else if (key === 'probationHours') {
        const h = Number(raw);
        if (!Number.isFinite(h) || h < 0 || h > 24 * 30) return usage(rec, use);
        before = c.limits.probationHours; c.limits.probationHours = h;
      } else if ((key === 'admitCells' || key === 'admitMaxWaitMin') && c.simPeer) {
        if (!ctx.valve) return rec.no('unavailable', 'The valve was off at boot: it needs the Settings page and a restart.');
        const n = Number(raw), field = key === 'admitCells' ? 'admitHeldCellsPerPeer' : 'admitMaxWaitMin';
        if (raw === undefined || !Number.isInteger(n) || n < 0 || n > 10_000) return usage(rec, use);
        before = c.simPeer[field] ?? 0; c.simPeer[field] = n;
        extra = key === 'admitCells' ? ' Each new area slows everybody a little: watch sim/real. 0 = no limit on areas (a slow world still makes them wait).'
          : ' Who has waited that long comes in although the world is busy, one every 30 s. 0 = they wait until there is room.';
      } else if (key === 'rules.downed' && c.rules) {
        // OT3-323: OFF resolves every down now (all stood up, parked downs dropped) and later
        // deaths take the plain path (the plugins read the rule at use time). ON only when the
        // module was built at boot AND every session in the world was welcomed with the downed
        // flags: a client without them ignores PlayerDowned and would lie dead with no revive.
        if (raw !== 'on' && raw !== 'off') return usage(rec, use);
        const was = c.rules.downed === true;
        before = was ? 'on' : 'off';
        if ((raw === 'on') === was) return rec.no('invalid', `rules.downed is already ${raw}.`);
        if (raw === 'on') {
          if (!ctx.downedSwitch) return rec.no('unavailable', 'Downed was off at boot (the module is not built): turning it on needs the Settings page and a restart.');
          const without = ctx.roster.inWorld().filter((p) => p.system !== true && p.downedFlags !== true);
          if (without.length) {
            return rec.no('invalid', `${without.length} player(s) joined while downed was off (${without.slice(0, 5).map((p) => p.name).join(', ')}): `
              + 'their client has no revive screen. They must rejoin first, or restart.');
          }
          c.rules.downed = true;
          extra = ' Applies to the next death; nobody is downed by the switch.';
        } else {
          c.rules.downed = false;
          const r = ctx.downedSwitch?.resolveAll(SERVER) ?? { revived: [], parked: 0, owed: 0 };
          extra = ` Stood up ${r.revived.length} downed player(s) where they lay${r.revived.length ? ` (${r.revived.slice(0, 10).join(', ')})` : ''} with the usual protection window;`
            + ` dropped ${r.parked} parked down(s) and ${r.owed} owed respawn(s) (their next login is ordinary). Later deaths are plain respawns.`;
          rec.fields.revived = r.revived.length; rec.fields.parked = r.parked; rec.fields.owed = r.owed;
        }
      } else return usage(rec, use);
      audit(rec, actor, 'live', { key, before, after: raw });
      return `Changed ${key} from ${String(before)} to ${raw} until the next restart (save it in Settings to keep it). Now: ${now()}.`
        + (key === 'probationHours' ? ' Applies at each player\'s next login.' : key === 'maxPlayers' ? ' Players already in stay in.'
          : extra ? extra : ' Covers sign-up inside the game connection; a gateway front door has its own [login] setting.');
    },
  },
  // OT3-323: restart with a warning. Broadcast countdown, joins refused in the last 30 s, then the
  // SIGTERM graceful path (resume tickets and downs parked, stores flushed); cancellable.
  restart: {
    minRank: 3,
    usage: RESTART_USAGE,
    help: 'announce a restart countdown, then restart gracefully (players are reconnected in place); /restart cancel stops it (owner)',
    run(ctx, actor, args, rec) {
      const r = ctx.restart;
      if (!r) return rec.no('unavailable', 'Restart is not available here.');
      rec.targetKey = 'restart';
      const when = (ts: number) => new Date(ts).toISOString().slice(11, 19);
      if (args[0] === undefined || args[0] === 'status') {
        const p = r.pending;
        return p ? `Restart at ${when(p.at)} UTC (in ${Math.max(0, Math.round((p.at - Date.now()) / 1000))} s) by ${p.by}: ${p.reason}.` : 'No restart scheduled.';
      }
      if (args[0] === 'cancel') {
        const was = r.cancel();
        if (!was) return rec.no('notfound', 'No restart is counting down.');
        audit(rec, actor, 'restart', { cancel: true, wasAt: new Date(was.at).toISOString(), by: was.by });
        return `Cancelled the restart ${was.by} set for ${when(was.at)} UTC; players were told.`;
      }
      const minutes = Number(args[0]);
      const sep = args.indexOf('--');
      const force = sep === 2 && args[1] === 'force';
      const reason = sep === 1 || force ? args.slice(sep + 1).join(' ').trim().slice(0, MAX_ARG) : '';
      if (!(minutes >= 0.5 && minutes <= MAX_RESTART_MINUTES) || !reason) return usage(rec, RESTART_USAGE);
      rec.reason = reason;
      const lost = force ? undefined : ctx.unsaved?.();
      if (lost) return rec.no('invalid', `No restart: ${lost} cannot be saved now, and it would lose what is new of them. Make room first (docs/PLAYTEST-OPS.md, "While saves fail"). `
        + 'To lose it all the same: /restart <minutes> force -- <reason>.');
      const ms = Math.round(minutes * 60_000);
      if (!r.start(ms, reason, actor.name, force)) return rec.no('invalid', `A restart is already counting down (${r.pending?.by}); /restart cancel first.`);
      audit(rec, actor, 'restart', { minutes, ...(force ? { force } : {}), at: new Date(Date.now() + ms).toISOString(), reason });
      return `Restart in ${minutes} min (${when(Date.now() + ms)} UTC). Broadcast now and at 10/5/3/2/1 min, 30 s, 10 s; joins refused (retryable) in the last 30 s; `
        + 'then the graceful path: players keep their place (resume tickets, downs saved) and redial automatically.';
    },
  },
  // OT3-503 (layers, off by default): the operator side of the layer handoff. /layer reads
  // (where am I, who is where); move and drain hand players to another layer the way a party
  // join does (flush, move the lease, redirect: one loading screen, nothing lost). move acts on
  // ONE person, so the outrank rule applies; drain empties the whole layer (a rolling restart,
  // a layer being retired), so it is an admin's (rank 2) and names no one. Both need a reason.
  layer: {
    minRank: 1,
    usage: LAYER_USAGE,
    help: 'layers: where a player plays, or move a player / drain this layer to another layer (drain: rank 2)',
    async run(ctx, actor, args, rec) {
      const L = ctx.layers;
      if (!L) return rec.no('unavailable', 'Layers are off: this server runs one world process ([gateway.layers] enabled = false).');
      const sub = args[0] ?? 'status';
      const sep = args.indexOf('--');
      const reason = sep >= 0 ? args.slice(sep + 1).join(' ').trim().slice(0, MAX_ARG) : '';
      const target = (i: number): string | undefined => {
        const t = arg(args, i);
        return t !== undefined && L.routed().includes(t) ? t : undefined;
      };
      if (sub === 'status') {
        return `This is layer ${L.layer}; it holds ${L.held()} account lease(s). Routed layers: ${L.routed().join(', ')}.`;
      }
      if (sub === 'where') {
        const who = arg(args, 1);
        if (!who) return usage(rec, LAYER_USAGE);
        const t = await resolveTarget(ctx, actor, who, 'account', { outrank: false });
        if (refused(t)) return rec.miss(who, t);
        rec.on(t);
        const at = t.accountKey ? L.whereIs(t.accountKey) : undefined;
        return at ? `${t.name} plays in layer ${at}${at === L.layer ? ' (this one)' : ''}.` : `${t.name} is not held in any layer.`;
      }
      if (sub === 'move') {
        const who = arg(args, 1);
        const to = target(2);
        if (!who || sep !== 3 || !reason) return usage(rec, LAYER_USAGE);
        if (!to) return rec.no('invalid', `${args[2]} is not a layer this server routes (${L.routed().join(', ')}).`);
        rec.reason = reason;
        // A character name (the dashboard's player row) or an account key (the gateway's move
        // route, which finds the layer by the account's lease); either way someone playing HERE.
        let t = await resolveTarget(ctx, actor, who, 'online');
        if (refused(t) && t.refuse === 'notfound') t = await resolveTarget(ctx, actor, who, 'account');
        if (refused(t)) return rec.miss(who, t);
        rec.on(t);
        if (!t.online || !t.accountKey) return rec.no('notfound', `${t.name} is not playing in this layer (${L.layer}).`);
        if (to === L.layer) return rec.no('invalid', `${t.name} is already in layer ${to}.`);
        if (!L.handoff(t.accountKey!, to, `moved to another layer by staff: ${reason}`, 'operator')) {
          return rec.no('invalid', `${t.name} could not be moved now (still creating a character, or the save did not land); try again.`);
        }
        audit(rec, actor, 'layer', { op: 'move', from: L.layer, to, reason });
        return `Moved ${t.name} from layer ${L.layer} to ${to}.`;
      }
      if (sub === 'drain') {
        if (actor.rank < 2) return rec.no('minrank', refusal('layer drain', 2, actor.rank));
        const to = target(1);
        if (sep !== 2 || !reason) return usage(rec, LAYER_USAGE);
        if (!to) return rec.no('invalid', `${args[1]} is not a layer this server routes (${L.routed().join(', ')}).`);
        if (to === L.layer) return rec.no('invalid', 'Drain to another layer, not this one.');
        rec.reason = reason;
        rec.targetKey = `layer:${L.layer}`;
        const n = L.drain(to, reason);
        audit(rec, actor, 'layer', { op: 'drain', from: L.layer, to, moved: n, reason });
        return `Draining layer ${L.layer} into ${to}: ${n} player(s) moved.`;
      }
      return usage(rec, LAYER_USAGE);
    },
  },
  setrank: {
    minRank: 3,
    usage: '/setrank <account> <0-3>',
    help: 'set an account rank (owner only)',
    async run(ctx, actor, args, rec) {
      const name = arg(args, 0);
      const rank = args[1] === undefined ? NaN : Number(args[1]);
      if (!name || !Number.isInteger(rank) || rank < 0 || rank > MAX_RANK) {
        return usage(rec, `/setrank <account> <0-${MAX_RANK}>`);
      }
      // Resolved through the one resolver but NOT outrank-checked: setrank is owner-only, and an
      // owner must be able to take back a rank 3 they handed out (the audit names both).
      const t = await resolveTarget(ctx, actor, name, 'account', { outrank: false });
      if (refused(t)) return rec.miss(name, t);
      rec.on(t);
      ctx.accounts.setRank(t.name, rank);
      // A live session must feel it immediately, not at next login.
      const online = t.online ?? ctx.roster.findByName(t.name);
      if (online) online.rank = rank;
      audit(rec, actor, 'setrank', { rank });
      return `${t.name} is now ${RANK_NAMES[rank]} (${rank}).`;
    },
  },
  console: {
    minRank: 3,
    usage: '/console <player> <script>',
    help: 'run a script on a player\'s client (owner only)',
    async run(ctx, actor, args, rec) {
      if (!ctx.allowConsole) return rec.no('unavailable', 'Console execution is disabled on this server ([admin] allowConsole).');
      const name = arg(args, 0);
      const script = args.slice(1).join(' ');
      if (!name || !script) return usage(rec, '/console <player> <script>');
      if (script.length > MAX_SCRIPT) return rec.no('args', `script too long (max ${MAX_SCRIPT} chars).`);
      const t = await resolveTarget(ctx, actor, name, 'online');
      if (refused(t)) return rec.miss(name, t);
      rec.on(t);
      t.online!.peer.sendEvent('ConsoleCommand', { script });
      // Remote code execution on someone else's machine: the audit line carries the FULL
      // payload on purpose, so an operator reading logs can reconstruct exactly what ran.
      log('warn', 'admin.console', { actor: actor.name, actorId: actor.id, target: t.name, script });
      audit(rec, actor, 'console', { script });
      return `Sent to ${t.name}: ${script}`;
    },
  },
};

// OT3-187: `<who> [30m|12h|7d|perm] <reason>`. The reason is mandatory; no span = permanent.
// Parsed from the joined rest so the dashboard's one free-text field ("1d spamming") works too.
const MAX_BAN_MS = 365 * 86_400_000;
export function banTerms(args: string[], now = Date.now()): { reason: string; until?: number } | undefined {
  const rest = args.slice(1).join(' ').trim();
  const m = /^(perm|(\d+)([mhd]))(?:\s+|$)/i.exec(rest);
  const reason = (m ? rest.slice(m[0].length) : rest).trim().slice(0, MAX_ARG);
  if (!reason) return undefined;
  if (!m || m[1]!.toLowerCase() === 'perm') return { reason };
  const ms = Number(m[2]) * SPAN_MS[m[3]!.toLowerCase()]!;
  if (!(ms > 0 && ms <= MAX_BAN_MS)) return undefined;
  return { reason, until: now + ms };
}
const forSpan = (until?: number): string =>
  until ? ` until ${new Date(until).toISOString().slice(0, 16).replace('T', ' ')} UTC` : '';

function looksLikeIp(s: string): boolean {
  // Both alternatives REQUIRE a separator. Without it, any name spelled in hex ("Facade",
  // "dead") or digits ("1234" — a legal username) passed as an address: the name was banned
  // as a literal IP string, the roster loop matched nobody, and the operator was told it
  // worked. A real address always carries '.' or ':'.
  return /^(?=.*\.)[0-9.]+$/.test(s) || /^(?=.*[.:])[0-9a-fA-F:.]+$/.test(s);
}

/** Finding 2071: a permanent ban is TWO marks, the row in bans.db and `banned` on the account, and every sign-in reads both.
 *  They are lifted together, here, whichever of them is left (a row alone, or a mark alone after an unban that took only the
 *  row). `who` is an account name or a handle; the account of that very name comes first. The name that was let in again, or undefined. */
export async function liftAccountBan(bans: Pick<BanStore, 'unbanAccount'>, accounts: AccountStore, who: string): Promise<string | undefined> {
  for (const key of new Set([who.toLowerCase(), accounts?.keyForUsername?.(who) ?? who.toLowerCase()])) {
    const account = await accounts?.get?.(key); // loads it: setBanned touches the cache only
    const marked = account?.banned === true, row = bans.unbanAccount(key);
    if (marked) accounts.setBanned(key, false);
    if (row || marked) return account?.name ?? who;
  }
  return undefined;
}

/** A move the server orders, live (staff /tp /tpto /send; OT3-647: the player's own /stuck). */
export function sendTeleport(player: Player, cellKey: string, pose: { x: number; y: number; z: number }): void {
  // OT3-278 (F2): the server ordered this move: connection.ts takes a same-cell jump that lands here.
  player.serverMove = { cellKey, x: pose.x, y: pose.y, z: pose.z, at: Date.now() };
  player.peer.sendEvent('AdminTeleport', { cellKey, x: pose.x, y: pose.y, z: pose.z });
}

function refusal(cmd: string, need: number, have: number): string {
  return `/${cmd} requires rank ${need} (${RANK_NAMES[need]}); you are rank ${have} (${RANK_NAMES[have] ?? have}).`;
}

// The log line (the ring, "what just happened") and the audit row's fields ("who did this").
function audit(rec: AuditRec, actor: Player, cmd: string, fields: Record<string, unknown>): void {
  Object.assign(rec.fields, fields);
  log('info', 'admin.action', { actor: actor.name, actorId: actor.id, cmd, target: rec.targetKey, targetName: rec.targetName, ...fields });
}

export class Admin {
  constructor(private readonly ctx: AdminCtx) {}

  known(cmd: string): boolean {
    return Object.hasOwn(ADMIN_COMMANDS, cmd);
  }

  helpLines(rank: number): string[] {
    return adminHelpLines(rank);
  }

  /** OT3-295: the durable audit, newest first (the dashboard's Audit page). */
  auditRecent(limit: number, filter: { outcome?: AuditOutcome; cmd?: string; before?: number } = {}): AuditRow[] {
    return this.ctx.audit?.recent?.(limit, filter) ?? [];
  }

  /** OT3-277: a name / account / charKey -> charKey, as the offline tools resolve it. */
  async resolveChar(who: string): Promise<string | undefined> {
    return this.ctx.roster.findByName(who)?.charId ?? this.ctx.chars?.byName?.(who) ?? await this.ctx.chars?.resolve(who);
  }

  /** OT3-186: one login-history row per authed human session. Never throws. */
  recordLogin(p: Player): void {
    if (p.system === true || !p.ip) return;
    try {
      this.ctx.logins?.record(p.accountKey, p.name, p.ip);
    } catch (err) {
      log('error', 'admin.login_record_failed', { error: String(err) });
    }
  }

  // THE ONE GATE. Operator commands enter only through the dashboard (server.ts runCommand,
  // behind POST /admin/api/command); there is no typed or in-game route. Never throws: a
  // failure comes back as text the caller shows the actor.
  async exec(actor: Player, cmd: string, args: string[]): Promise<string> {
    return (await this.execRec(actor, cmd, args)).message;
  }

  /** exec, plus the outcome the audit row got (the dashboard shows ok / refused / error). */
  async execRec(actor: Player, cmd: string, args: string[]): Promise<{ message: string; outcome: AuditOutcome; why: string }> {
    const spec = Object.hasOwn(ADMIN_COMMANDS, cmd) ? ADMIN_COMMANDS[cmd] : undefined;
    if (!spec) return { message: `Unknown command /${cmd}.`, outcome: 'error', why: 'args' };
    const rec = new AuditRec();
    let ran = false;
    const row = (result: string) => {
      try {
        this.ctx.audit?.write({ ts: Date.now(), actor: actor.accountKey, actorName: actor.name, cmd,
          // `target` stays what it always was (the first argument, as typed); the resolved
          // identity is targetKey + targetName.
          target: args[0] ?? '', args: args.join(' '),
          // A command that takes a reason sets it; one refused before it ran keeps the old guess.
          reason: rec.reason ?? (ran ? '' : args.slice(1).join(' ')), outcome: rec.outcome, why: rec.why, result,
          targetKey: rec.targetKey ?? args[0] ?? '', targetName: rec.targetName ?? '',
          fields: { args, ...rec.fields } });
      } catch (err) {
        log('error', 'admin.audit_failed', { cmd, error: String(err) });
      }
      return { message: result, outcome: rec.outcome, why: rec.why };
    };
    if (actor.rank < spec.minRank) {
      log('warn', 'admin.refused', { actor: actor.name, cmd, rank: actor.rank, need: spec.minRank });
      return row(rec.no('minrank', refusal(cmd, spec.minRank, actor.rank)));
    }
    if (!this.ctx.allow(actor, cmd)) {
      log('warn', 'admin.vetoed', { actor: actor.name, cmd });
      return row(rec.no('veto', `/${cmd} is not permitted for you on this server.`));
    }
    try {
      ran = true;
      const out = await spec.run(this.ctx, actor, args, rec);
      if (rec.outcome !== 'ok') log('info', 'admin.not_done', { actor: actor.name, cmd, outcome: rec.outcome, why: rec.why });
      return row(out);
    } catch (err) {
      log('error', 'admin.failed', { actor: actor.name, cmd, error: String(err) });
      return row(rec.no('exception', `/${cmd} failed: internal error.`));
    }
  }

}
