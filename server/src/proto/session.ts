// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// JSON session tier (text frames) per PROTOCOL.md: parse+validate client messages,
// build server messages. One JSON object per frame, discriminated by "t".

export class SessionParseError extends Error {
  constructor(message: string) {
    super(`session: ${message}`);
    this.name = 'SessionParseError';
  }
}

export interface ManifestEntry {
  name: string;
  size: number;
  idx: number;
  sha256?: string;
}

export interface SessionHello {
  t: 'SessionHello';
  proto: number;
  engineHash: string;
  lserVersion: number;
  manifest: ManifestEntry[];
  resumeToken?: string;
  // Does this client run a game engine that can SIMULATE a cell's actors? Cell authority is
  // otherwise elected on network fitness alone, and a client that cannot simulate — a
  // protocol bot, a headless tool — is a near-perfect candidate on RTT while producing
  // nothing, which freezes every NPC in the cell for everyone. Absent = false, so anything
  // that does not explicitly claim the capability is never handed the job.
  simulatesActors?: boolean;
  // A headless simulation peer (Phase H), not a human. It is exempt from the human-facing
  // surfaces — player list, playerCount, maxPlayers, idle/AFK — because it is
  // infrastructure the operator runs, not a participant. Absent = false.
  system?: boolean;
  // OT3-302: this build carries the test hooks (give items, set stats/quests, run MWScript:
  // link-openmw.sh's buildflags.lua, OMW_TEST_HOOKS=1). An HONESTY flag, not security: a
  // modified client can omit it. A world that is not a harness world refuses it ([engine]
  // refuseTestBuilds). Absent = false, so every older client is unaffected.
  testHooks?: boolean;
  // OT3-278 outbox: this client stamps its one-shot progress events with `oseq` and replays the
  // un-acknowledged ones after a reconnect (PROTOCOL.md "One-shot outbox"). Absent = an older
  // client: no stamps, no Ack, nothing else changes.
  outbox?: 1;
  // Finding 2501: this page turns a dead werewolf back without witnesses when its clock goes to the morning (TimeOffset `now`).
  // Absent = an older page, for whom [rules] wolfDeathEndsNight does nothing.
  quietTurn?: boolean;
}
export interface SessionRegister {
  t: 'SessionRegister';
  account: string;
  password: string;
  serverPassword?: string;
  inviteCode?: string; // OT3-700: required when [login] requireInvite is on (SSO is the player path)
  characterId?: string; // character slots: which character to play; absent = last played
}
export interface SessionLoginRequest {
  t: 'SessionLoginRequest';
  account: string;
  password: string;
  serverPassword?: string;
  characterId?: string;
}
// M8: rejoin-in-place with a token parked when the previous session dropped. Sent in
// HELLO_OK, i.e. AFTER Hello — a resume never bypasses the engine/content policy.
export interface SessionResume {
  t: 'SessionResume';
  token: string;
}
// Phase B SSO: the browser completed an OAuth round trip against /auth/:provider/* and
// came back holding a one-time ticket. Sent in HELLO_OK exactly where a login goes; it
// carries no provider token and no password. Single use, <=60 s.
export interface SessionLoginTicket {
  t: 'SessionLoginTicket';
  ticket: string;
  serverPassword?: string;
  characterId?: string;
}
interface SessionReady {
  t: 'SessionReady';
}
// Character slots: create a new slot. Valid in AUTHED (the select screen) — the client
// then reconnects (or Readies) with the new characterId. Selection itself is the
// characterId on the auth messages; there is no separate select op.
export interface CharacterCreate {
  t: 'CharacterCreate';
  name: string;
}
// Onboarding: one-time (and later, edit-profile) submission of the contact email and the
// unique public handle. Valid in AUTHED and IN_WORLD. The email never travels back out to
// anyone but this account's owner.
export interface ProfileSetup {
  t: 'ProfileSetup';
  email: string;
  username: string;
  marketingOptIn?: boolean; // unchecked-by-default consent checkbox; absent = false
}
interface SessionPing {
  t: 'SessionPing';
  clientTime: number;
}
/** Finding 1306: a script of the game started this movie on the page, which sends nothing more until it
 *  is over (finding 734). Goes ahead of the frames held for it. */
interface MovieStart {
  t: 'MovieStart';
  video: string;
}
export type ClientSessionMsg =
  | SessionHello
  | SessionRegister
  | SessionLoginRequest
  | SessionLoginTicket
  | SessionResume
  | SessionReady
  | ProfileSetup
  | CharacterCreate
  | SessionPing
  | MovieStart;

export type DisconnectCode =
  | 'BAD_PROTO'
  | 'BAD_ENGINE'
  | 'BAD_CONTENT'
  | 'AUTH_FAILED'
  | 'BANNED'
  | 'SUPERSEDED'
  | 'KICKED'
  | 'RATE'
  | 'BACKLOG' // outbound buffer overflow: the client stopped reading (background tab), transient
  | 'IP_CAP'
  | 'SERVER_FULL'
  | 'TEST_BUILD' // OT3-302: a test-hook build in a world that is not a harness world; terminal
  | 'SHUTDOWN'
  // OT3-503 (layers): follows a SessionRedirect; the client dials the named layer, not an error.
  | 'REDIRECT';

type Json = { [key: string]: unknown };

function str(o: Json, key: string, opt = false): string {
  const v = o[key];
  if (v === undefined && opt) return '';
  if (typeof v !== 'string') throw new SessionParseError(`"${key}" must be a string`);
  return v;
}

function num(o: Json, key: string): number {
  const v = o[key];
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new SessionParseError(`"${key}" must be a number`);
  return v;
}

function parseManifest(o: Json): ManifestEntry[] {
  const raw = o['manifest'];
  if (!Array.isArray(raw)) throw new SessionParseError('"manifest" must be an array');
  if (raw.length > 1024) throw new SessionParseError('manifest too long');
  return raw.map((e, i) => {
    if (typeof e !== 'object' || e === null) throw new SessionParseError(`manifest[${i}] must be an object`);
    const entry = e as Json;
    const m: ManifestEntry = {
      name: str(entry, 'name'),
      size: num(entry, 'size'),
      idx: num(entry, 'idx'),
    };
    if (m.name.length === 0 || m.name.length > 256) throw new SessionParseError(`manifest[${i}].name bad length`);
    if (typeof entry['sha256'] === 'string') m.sha256 = entry['sha256'];
    return m;
  });
}

// characterId on auth messages: optional, bounded, and shape-checked here so the handlers
// never see a junk id. Malformed values are a parse error (client bug), not a silent skip.
function charIdField(o: Json): { characterId?: string } {
  const v = o['characterId'];
  if (v === undefined) return {};
  if (typeof v !== 'string' || v.length === 0 || v.length > 64)
    throw new SessionParseError('"characterId" must be a string of 1-64 chars');
  return { characterId: v };
}

// Returns null for well-formed JSON objects with an unknown "t" (ignored for forward
// compatibility inside M0); throws SessionParseError on anything malformed.
export function parseSessionMessage(text: string): ClientSessionMsg | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SessionParseError('text frame is not valid JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw))
    throw new SessionParseError('text frame must be a JSON object');
  const o = raw as Json;
  const t = o['t'];
  if (typeof t !== 'string') throw new SessionParseError('missing "t" discriminant');
  switch (t) {
    case 'SessionHello':
      return {
        t,
        proto: num(o, 'proto'),
        engineHash: str(o, 'engineHash', true),
        lserVersion: num(o, 'lserVersion'),
        manifest: parseManifest(o),
        ...(typeof o['resumeToken'] === 'string' ? { resumeToken: o['resumeToken'] } : {}),
        ...(o['simulatesActors'] === true ? { simulatesActors: true } : {}),
        ...(o['system'] === true ? { system: true } : {}),
        ...(o['testHooks'] === true ? { testHooks: true } : {}),
        ...(o['outbox'] === 1 ? { outbox: 1 as const } : {}),
        ...(o['quietTurn'] === true ? { quietTurn: true } : {}),
      };
    case 'SessionRegister':
      return {
        t,
        account: str(o, 'account'),
        password: str(o, 'password'),
        ...(typeof o['serverPassword'] === 'string' ? { serverPassword: o['serverPassword'] } : {}),
        ...(typeof o['inviteCode'] === 'string' ? { inviteCode: o['inviteCode'].slice(0, 128) } : {}),
        ...(charIdField(o)),
      };
    case 'SessionLoginRequest':
      return {
        t,
        account: str(o, 'account'),
        password: str(o, 'password'),
        ...(typeof o['serverPassword'] === 'string' ? { serverPassword: o['serverPassword'] } : {}),
        ...(charIdField(o)),
      };
    case 'SessionLoginTicket':
      return {
        t,
        ticket: str(o, 'ticket'),
        ...(typeof o['serverPassword'] === 'string' ? { serverPassword: o['serverPassword'] } : {}),
        ...(charIdField(o)),
      };
    case 'SessionResume':
      return { t, token: str(o, 'token') };
    case 'SessionReady':
      return { t };
    case 'CharacterCreate': {
      const name = str(o, 'name');
      if (name.length > 64) throw new SessionParseError('"name" too long');
      return { t, name };
    }
    case 'ProfileSetup': {
      const email = str(o, 'email');
      const username = str(o, 'username');
      if (email.length > 254) throw new SessionParseError('"email" too long');
      if (username.length > 64) throw new SessionParseError('"username" too long');
      return {
        t,
        email,
        username,
        ...(o['marketingOptIn'] === true ? { marketingOptIn: true } : {}),
      };
    }
    case 'MovieStart':
      return { t, video: str(o, 'video').slice(0, 64) };
    case 'SessionPing':
      return { t, clientTime: num(o, 'clientTime') };
    default:
      return null;
  }
}

// -------------------------------------------------------- server -> client

export function helloOk(serverName: string, contentPolicy: 'names' | 'sizes' | 'strict' | 'off'): string {
  return JSON.stringify({ t: 'SessionHelloOk', serverName, contentPolicy });
}

// M5: rule flags the client reflects locally. difficulty (OT3-88) overrides the local slider
// in the engine of whichever side rules the body -- the server never computes damage.
interface SessionFlags {
  pvp: boolean;
  duels?: boolean; // an accepted duel is consent even with pvp off ([rules] duels)
  difficulty: number;
  // G2 render LOD. The client degrades DISTANT avatars rather than hiding them, and it
  // tiers on the SAME radii the broadcaster uses to tier send rate — so a puppet updated at
  // 1 Hz is never also being asked to walk smoothly, which is what made distant avatars
  // both expensive and visibly wrong. Shipped as flags rather than client constants so a
  // crowded public world and a 4-player co-op session can be tuned without a client
  // rebuild; the client bakes its scripts into openmw.data, so a constant here would cost a
  // full relink to change.
  renderLod: 'full' | 'tiered'; // 'full' = pre-G2 behaviour (every puppet fully driven)
  lodNearRadius: number;
  lodMidRadius: number;
  lodPartyMid?: boolean; // OT3-3660: the party's poses come at the mid rate past lodMidRadius too: walk them. Absent = they do not
  // Backlog 317: where the client puts a character whose stored cell no longer exists in
  // this load order (a removed mod's interior). The world's [rules].respawn* point.
  respawn?: { cellKey: string; x: number; y: number; z: number };
  lodNearMaxAvatars: number; // hard ceiling on fully-simulated avatars; 0 = radius only
  lodNearRoomAvatars?: number; // finding 1912: the ceiling while the page holds its frame rate; absent = lodNearMaxAvatars
  // The WoW model ([limits] clientAuthority): the client owns its own position; the peer
  // places avatars on the relayed poses instead of replaying inputs.
  clientAuthority?: boolean;
  // A sim peer simulates this world: the client must not roll its own levelled-list
  // creatures or script-spawned actors (they arrive as named net objects from the holder).
  // Known at join, before the first cell's authority info -- which is after the first
  // cell's lists have already rolled.
  simulated?: boolean;
  // OT3-289: cosmetic hit feel at swing time on NPC puppets ([rules] hitPrediction); absent = off
  // (OT3-1093: the local roll is not the one that lands).
  hitPrediction?: boolean;
  // Finding 1796: [rules] strayMonstersGoHome, told to a sim peer only; absent = off.
  strayHome?: boolean;
  // Finding 2430: [rules] respawnGraceSeconds, told to a sim peer only; absent = its own 5.
  respawnGrace?: number;
  // OT3-3667: this server says what a spell or a blade shows on the body it lands on (ActorFlash, PlayerFlash). The page then
  // draws a blade's flash by that word and no longer by its own dice; absent = an older server, by its own dice.
  flashes?: boolean;
  // OT3-278: [rules] playerCollision; false = other players' bodies do not block (absent = solid, as before).
  playerCollision?: boolean;
  // OT3-450: [social] inspect and summonFriend, so the page offers only what the server allows.
  inspect?: 'off' | 'party' | 'friends' | 'all';
  summon?: boolean;
  // OT3-294: present only when [rules] downed = true: what a client needs to draw hold-to-revive.
  downed?: { holdMs: number; range: number; protectMs: number; reviveBy: 'anyone' | 'party'; bleedMaxMs?: number };
  // OT3-278 outbox: the highest one-shot seq this character has had applied. Sent only to a
  // client that said `outbox: 1` in its hello; its next stamp is above this.
  oseq?: number;
}

// Character slots: what the client's select UI needs — never the whole doc.
export interface WelcomeCharacter {
  id: string;
  name: string;
  lastPlayedAt: string;
}

export function welcome(
  playerId: number,
  sessionToken: string,
  motd: string,
  serverSeq: number,
  playerRecord: unknown = null, // M2: stored snapshot doc, or null for fresh chargen
  // Default mirrors config.default.toml's radii, with renderLod 'full' so a caller that
  // omits flags gets full fidelity rather than a silent degrade.
  flags: SessionFlags = {
    pvp: false, difficulty: 0, renderLod: 'full',
    lodNearRadius: 4096, lodMidRadius: 8192, lodNearMaxAvatars: 0,
  },
  // The account's character slots + which one this session is playing. Empty for system
  // peers. Lets the client render a character list without another round trip.
  characters: WelcomeCharacter[] = [],
  characterId = '',
  // Onboarding: whether this session must complete ProfileSetup before Ready, plus the
  // owner's OWN current profile (this message goes only to the owner — the one place the
  // email is allowed to appear).
  profile: { required: boolean; username?: string; email?: string } = { required: false },
): string {
  return JSON.stringify({
    t: 'SessionWelcome',
    playerId,
    sessionToken,
    motd,
    flags,
    playerRecord: playerRecord ?? null,
    serverSeq,
    characters,
    characterId,
    profile,
  });
}

// Onboarding: answer to a ProfileSetup. `error` is a stable machine code the client can
// map to UI copy ('badformat-email' | 'badformat-username' | 'reserved-word' | 'taken' |
// 'cooldown').
// Character slots: answer to CharacterCreate — the refreshed slot list on success so the
// select screen re-renders without a reconnect.
// `reason` is player-readable copy (OT3-32); `error` stays the machine code.
export function characterResult(ok: boolean, characters: WelcomeCharacter[], error?: string, reason?: string): string {
  return JSON.stringify({ t: 'CharacterResult', ok, characters, ...(error !== undefined ? { error } : {}), ...(reason !== undefined ? { reason } : {}) });
}

export function profileResult(ok: boolean, error?: string): string {
  return JSON.stringify({ t: 'ProfileResult', ok, ...(error !== undefined ? { error } : {}) });
}

// OT3-278 outbox: cumulative acknowledgement, every one-shot up to and including `seq` is
// applied (or was a duplicate). Batched (connection.ts ACK_DELAY_MS) and repeated as a heartbeat.
export function outboxAck(seq: number): string {
  return JSON.stringify({ t: 'Ack', seq });
}

export function pong(clientTime: number, serverTime: number): string {
  return JSON.stringify({ t: 'SessionPong', clientTime, serverTime });
}

// `recovering` (OT3-278): the world is up but nothing simulates it; the client keeps redialling
// past its first-dial grace instead of reporting the server unreachable.
/** OT3-503 (layers, off by default): this character plays in another layer of the world. The
 *  client redials `wsPath` (always `/w/<layer>` on this origin) through the page, which mints a
 *  fresh ticket; a SessionDisconnect REDIRECT and the close follow. */
export function redirectMsg(wsPath: string, reason: string): string {
  return JSON.stringify({ t: 'SessionRedirect', wsPath, reason });
}

export function disconnectMsg(code: DisconnectCode, detail: string, extra?: { recovering?: boolean }): string {
  return JSON.stringify({ t: 'SessionDisconnect', code, detail, ...(extra?.recovering ? { recovering: true } : {}) });
}
