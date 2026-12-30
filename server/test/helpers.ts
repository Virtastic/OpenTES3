import { DatabaseSync } from 'node:sqlite';
import { join as pathJoin } from 'node:path';
// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Test-side omw-mp/2 client: JSON session tier + binary event tier over a real ws socket.

import { WebSocket } from 'ws';
import { tmpDir } from './tmpdirs';
import { packEvent, packEnvelope, unpackEnvelope, unpackEvent, MSG_EVENT, MSG_PLAYER_MOVE, MSG_PLAYER_MOVE_BATCH, MSG_ACTOR_MOVE_BATCH } from '../src/proto/envelope';
import { lserEncode, lserDecode, jsToL, lToJs, type JsLike } from '../src/proto/lser';
import type { ManifestEntry } from '../src/proto/session';
import { packMove, packActorMoveBatch, unpackMoveBatch, unpackActorMoveBatch, type PlayerPose, type BatchEntry, type ActorEntry, type ActorMoveBatch } from '../src/proto/movement';
import { MSG_PLAYER_INPUT, MSG_PLAYER_STATE_BATCH, MSG_AVATAR_MOVE_BATCH, packInput, unpackInput,
  packAvatarMoveBatch, unpackPlayerStateBatch, type PlayerInput, type AvatarMoveEntry } from '../src/proto/input';

// Generous: argon2id logins are deliberately CPU-heavy, and several test files run
// concurrently, so a busy machine can take seconds to answer a register/login. Real
// failures still surface via the assertions; this only bounds a genuine hang.
const DEFAULT_TIMEOUT_MS = 20_000;
const realTimeout = setTimeout; // a test with mocked timers keeps these limits

// H2 probation would refuse every fresh test account's drops and slow its chat; the tests
// model established players. test/probation.test.ts clears this to exercise probation itself.
process.env.OMW_NO_PROBATION = '1';

// OT3-677: removed when the test process exits (tmpdirs.ts; OMW_KEEP_TEST_DIRS=1 keeps it). With a
// test context it goes when that test ends, unless a server in this process still has it open.
export function tmpDataDir(t?: { after(fn: () => unknown): void }): string {
  return tmpDir('openmw-mp-test-', t);
}

// OT3-265: as the engine numbers content files: builtin.omwscripts is always file 0, so
// Morrowind.esm is 1 and a wire key c:<n>:1 is the scanner tables' c:<n>:0. A manifest with
// Morrowind.esm at 0 made the two key spaces coincide and hid every missing re-key.
export const MANIFEST: ManifestEntry[] = [
  { name: 'builtin.omwscripts', size: 4321, idx: 0 },
  { name: 'Morrowind.esm', size: 79837557, idx: 1 },
  { name: 'mp.omwscripts', size: 1234, idx: 2 },
];

type JsonMsg = { t: string; [key: string]: unknown };
type EventMsg = { name: string; seq: number; value: unknown };
type BatchMsg = { seq: number; entries: BatchEntry[] };
type ActorBatchMsg = { seq: number; batch: ActorMoveBatch };
type Inbox = { json: JsonMsg[]; events: EventMsg[]; batches: BatchMsg[]; actorBatches: ActorBatchMsg[];
  stateBatches: { seq: number; entries: AvatarMoveEntry[] }[];
  inputForwards: { seq: number; id: number; input: PlayerInput }[] };

export class TestClient {
  // Overridden before hello() by callers that model a non-simulating participant.
  simulatesActors = true;
  /** Finding 2501: a page whose engine turns a werewolf back unseen. */
  quietTurn = false;
  // Phase H: a headless sim peer sets this; the server then keeps it out of the player
  // list, playerCount and maxPlayers. Default false = an ordinary human client.
  system = false;
  // Set by simPeer(); tests assert the peer is the cell holder by id.
  playerId = 0;
  // The sim peer's shared secret. Rides every auth message when set, exactly as the real peer
  // does — `system` is client-declared, so this is the only thing that makes it believable.
  serverPassword = '';
  // A sim peer acknowledges each ActorPhaseSets the way actors.lua does (ActorPhaseSetsApplied
  // echoing gen). False holds the echo back: a peer that has not applied the new phases yet.
  ackPhaseSets = true;

  readonly inbox: Inbox = { json: [], events: [], batches: [], actorBatches: [], stateBatches: [], inputForwards: [] };
  // No wait without a limit (helperlimits.test.ts): one that never ended held up the whole suite and the image build.
  static OPEN_LIMIT_MS = 30_000;
  static CLOSE_LIMIT_MS = 60_000;
  /** The close, whenever it comes: for a watcher over a whole run (bots). A test awaits `closed`. */
  readonly whenClosed: Promise<{ code: number; reason: string }>;
  isClosed = false;
  closeInfo = ''; // "1008 IP_CAP", plus the SessionDisconnect code if one arrived: a wait that dies on close says WHY
  private seq = 0;
  private waiters: (() => void)[] = [];

  private constructor(readonly ws: WebSocket) {
    ws.on('message', (data: Buffer, isBinary: boolean) => {
      if (isBinary) {
        const env = unpackEnvelope(data);
        if (env.type === MSG_EVENT) {
          const { name, body } = unpackEvent(env.payload);
          const value = lToJs(lserDecode(body));
          this.inbox.events.push({ name, seq: env.seq, value });
          const ps = value as { cellKey?: string; gen?: number } | null;
          if (name === 'ActorPhaseSets' && this.system && this.ackPhaseSets && typeof ps?.gen === 'number') {
            this.sendEvent('ActorPhaseSetsApplied', { cellKey: ps.cellKey, gen: ps.gen });
          }
        } else if (env.type === MSG_PLAYER_MOVE_BATCH) {
          this.inbox.batches.push({ seq: env.seq, entries: unpackMoveBatch(env.payload) });
        } else if (env.type === MSG_ACTOR_MOVE_BATCH) {
          this.inbox.actorBatches.push({ seq: env.seq, batch: unpackActorMoveBatch(env.payload) });
        } else if (env.type === MSG_PLAYER_STATE_BATCH) {
          this.inbox.stateBatches.push({ seq: env.seq, entries: unpackPlayerStateBatch(env.payload) });
        } else if (env.type === MSG_PLAYER_INPUT) {
          // Only a peer stand-in ever receives these: [u16 id][12-byte input].
          this.inbox.inputForwards.push({ seq: env.seq, id: env.payload.readUInt16LE(0),
            input: unpackInput(env.payload.subarray(2)) });
        }
      } else {
        this.inbox.json.push(JSON.parse(data.toString('utf8')) as JsonMsg);
      }
      this.wake();
    });
    this.whenClosed = new Promise((resolve) => {
      ws.on('close', (code, reason) => {
        this.isClosed = true;
        const dc = this.inbox.json.find((m) => m.t === 'SessionDisconnect');
        this.closeInfo = code + ' ' + reason.toString() + (dc ? ' after SessionDisconnect ' + String(dc.code) + ': ' + String(dc.reason ?? '') : '');
        this.wake();
        resolve({ code, reason: reason.toString() });
      });
    });
    ws.on('error', () => {}); // surfaced via closed/connect rejection instead
  }

  /** The close, or an error after CLOSE_LIMIT_MS from asking. */
  get closed(): Promise<{ code: number; reason: string }> {
    const ms = TestClient.CLOSE_LIMIT_MS, asked = new Error('asked here');
    return new Promise((resolve, reject) => {
      const timer = realTimeout(() => reject(new Error(this.gaveUp('the server to close the connection', ms), { cause: asked })), ms);
      timer.unref();
      void this.whenClosed.then((info) => { clearTimeout(timer); resolve(info); });
    });
  }

  private gaveUp(what: string, ms: number): string {
    const had = this.inbox.json.slice(-3).map((m) => m.t).concat(this.inbox.events.slice(-3).map((e) => e.name));
    return `timeout after ${ms} ms waiting for ${what} (unread last: ${had.join(', ') || 'nothing'})`;
  }

  private wake(): void {
    const ws = this.waiters;
    this.waiters = [];
    for (const w of ws) w();
  }

  // subprotocol: null = offer none (must be refused by the server).
  /** `path` defaults to a world's own '/ws'. A GATEWAY publishes no world ports at all and
   *  splices clients through '/w/<worldId>' instead, so anything driving a real gateway (the
   *  capacity measurement, a scenario) has to be able to say so. */
  static connect(
    port: number,
    subprotocol: string | null = 'omw-mp.2',
    path = '/ws',
    headers: Record<string, string> = {},
    /** The native engine offers no extensions (mwmp/websocket.cpp): nothing on a simulator's connection is compressed. */
    peer = false,
  ): Promise<TestClient> {
    return new Promise((resolve, reject) => {
      const url = `ws://127.0.0.1:${port}${path}`, ms = TestClient.OPEN_LIMIT_MS, opts = { headers, handshakeTimeout: ms, ...(peer ? { perMessageDeflate: false } : {}) };
      const ws = subprotocol ? new WebSocket(url, subprotocol, opts) : new WebSocket(url, opts);
      ws.once('open', () => resolve(new TestClient(ws)));
      ws.once('error', (e) => reject(/timed out/.test(e.message) ? new Error(`${url}: ${e.message} after ${ms} ms`) : e));
    });
  }

  sendJson(obj: Record<string, unknown>): void {
    this.ws.send(JSON.stringify(obj));
  }

  sendEvent(name: string, body: JsLike): void {
    this.ws.send(packEvent(++this.seq, name, lserEncode(jsToL(body))));
  }

  sendRawBinary(buf: Buffer): void {
    this.ws.send(buf);
  }

  // seq override lets tests exercise the stale-drop path.
  sendMove(pose: Partial<PlayerPose>, seq?: number): void {
    const full: PlayerPose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 128, flags: 0, animVel: 0, counter: 0, ...pose };
    this.ws.send(packEnvelope(MSG_PLAYER_MOVE, seq ?? ++this.seq, packMove(full)));
  }

  sendCellChange(cellKey: string, x = 0, y = 0, z = 0): void {
    this.sendEvent('PlayerCellChange', { cellKey, x, y, z });
  }

  sendActorMoveBatch(epoch: number, entries: ActorEntry[]): void {
    this.ws.send(packEnvelope(MSG_ACTOR_MOVE_BATCH, ++this.seq, packActorMoveBatch(epoch, entries)));
  }

  // Phase 3 input tier.
  sendInput(input: Partial<PlayerInput>, seq?: number): void {
    const full: PlayerInput = { seq: seq ?? this.seq + 1, move: 0, side: 0, yaw: 0, pitch: 128, flags: 0, ...input };
    this.ws.send(packEnvelope(MSG_PLAYER_INPUT, seq ?? ++this.seq, packInput(full)));
  }

  sendAvatarMoveBatch(entries: AvatarMoveEntry[], seq?: number): void {
    this.ws.send(packEnvelope(MSG_AVATAR_MOVE_BATCH, seq ?? ++this.seq, packAvatarMoveBatch(entries)));
  }

  waitActorBatch(pred: (b: ActorBatchMsg) => boolean = () => true, timeoutMs = DEFAULT_TIMEOUT_MS): Promise<ActorBatchMsg> {
    return this.waitFor(
      () => {
        const i = this.inbox.actorBatches.findIndex(pred);
        return i === -1 ? undefined : this.inbox.actorBatches.splice(i, 1)[0];
      },
      'actor batch',
      timeoutMs,
    );
  }

  hello(manifest: ManifestEntry[] = MANIFEST, engineHash = 'abcdef123456'): void {
    // Default TRUE: a TestClient stands in for a real engine client in the server suite, and
    // cell authority is only ever granted to something that claims it can simulate. Set
    // false to model a protocol-only participant (a load bot that will never send an
    // ActorMoveBatch) — see bots/soak.ts --attach.
    this.sendJson({
      t: 'SessionHello', proto: 3, engineHash, lserVersion: 0, manifest,
      simulatesActors: this.simulatesActors,
      ...(this.system ? { system: true } : {}),
      ...(this.quietTurn ? { quietTurn: true } : {}),
    });
  }

  register(account: string, password: string, extra: Record<string, unknown> = {}): void {
    this.sendJson({
      t: 'SessionRegister', account, password,
      ...(this.serverPassword ? { serverPassword: this.serverPassword } : {}),
      ...extra,
    });
  }

  login(account: string, password: string, extra: Record<string, unknown> = {}): void {
    this.sendJson({ t: 'SessionLoginRequest', account, password,
      ...(this.serverPassword ? { serverPassword: this.serverPassword } : {}), ...extra });
  }

  private async waitFor<T>(pick: () => T | undefined, what: string, timeoutMs: number): Promise<T> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const found = pick();
      if (found !== undefined) return found;
      if (this.isClosed) throw new Error(`socket closed while waiting for ${what} (${this.closeInfo})`);
      const remaining = deadline - Date.now();
      if (remaining <= 0) throw new Error(this.gaveUp(what, timeoutMs));
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, remaining);
        this.waiters.push(() => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
  }

  // Non-consuming: blocks until `pred` holds, leaving the inbox intact. For assertions on a
  // whole received SEQUENCE, which the consuming waiters destroy as they match.
  waitUntil(pred: () => boolean, what = 'condition', timeoutMs = DEFAULT_TIMEOUT_MS): Promise<true> {
    return this.waitFor(() => (pred() ? true : undefined), what, timeoutMs);
  }

  // Consumes (removes) the first matching JSON message.
  waitJson(t: string, timeoutMs = DEFAULT_TIMEOUT_MS): Promise<JsonMsg> {
    return this.waitFor(
      () => {
        const i = this.inbox.json.findIndex((m) => m.t === t);
        return i === -1 ? undefined : this.inbox.json.splice(i, 1)[0];
      },
      `json ${t}`,
      timeoutMs,
    );
  }

  // Waits for SessionDisconnect with a specific code (does not require the close yet).
  async waitDisconnect(code: string, timeoutMs = DEFAULT_TIMEOUT_MS): Promise<JsonMsg> {
    const msg = await this.waitFor(
      () => {
        const i = this.inbox.json.findIndex((m) => m.t === 'SessionDisconnect' && m.code === code);
        return i === -1 ? undefined : this.inbox.json.splice(i, 1)[0];
      },
      `SessionDisconnect ${code}`,
      timeoutMs,
    );
    return msg;
  }

  // Consumes the first matching event.
  waitEvent(name: string, pred: (value: unknown) => boolean = () => true, timeoutMs = DEFAULT_TIMEOUT_MS): Promise<EventMsg> {
    return this.waitFor(
      () => {
        const i = this.inbox.events.findIndex((e) => e.name === name && pred(e.value));
        return i === -1 ? undefined : this.inbox.events.splice(i, 1)[0];
      },
      `event ${name}`,
      timeoutMs,
    );
  }

  // Consumes the first matching PlayerMoveBatch.
  waitBatch(pred: (b: BatchMsg) => boolean = () => true, timeoutMs = DEFAULT_TIMEOUT_MS): Promise<BatchMsg> {
    return this.waitFor(
      () => {
        const i = this.inbox.batches.findIndex(pred);
        return i === -1 ? undefined : this.inbox.batches.splice(i, 1)[0];
      },
      'move batch',
      timeoutMs,
    );
  }

  // Full happy path up to IN_WORLD. Returns the Welcome fields tests assert on (it is
  // consumed from the inbox here, so it cannot be looked up afterwards).
  async joinAsNew(
    account: string,
    password = 'hunter22',
    manifest: ManifestEntry[] = MANIFEST,
  ): Promise<{ playerId: number; welcome: JsonMsg }> {
    this.hello(manifest);
    await this.waitJson('SessionHelloOk');
    this.register(account, password);
    const w = await this.waitJson('SessionWelcome');
    this.sendJson({ t: 'SessionReady' });
    return { playerId: w['playerId'] as number, welcome: w };
  }

  // A SIM PEER: the only thing allowed to hold cell authority. Production runs exactly this
  // shape — one system peer plus N players — so any test that needs a cell simulated must
  // stand one up rather than electing a player, which is the mode that no longer exists.
  // The server must have been started with this same [server].password: an empty one now
  // refuses every system connection, because `system` is a client-declared flag and an unset
  // password is not permission to be believed.
  static async simPeer(port: number, serverPassword: string, name = 'simpeer-world'): Promise<TestClient> {
    const c = await TestClient.connect(port);
    c.system = true;
    c.hello();
    await c.waitJson('SessionHelloOk');
    c.sendJson({ t: 'SessionRegister', account: name, password: serverPassword, serverPassword });
    const w = await c.waitJson('SessionWelcome');
    c.playerId = w['playerId'] as number;
    c.sendJson({ t: 'SessionReady' });
    return c;
  }

  // Log in to an account that already exists — the cross-world identity case: a player who
  // registered in one world arriving at another that has never seen them.
  async joinExisting(account: string, password = 'hunter22', manifest: ManifestEntry[] = MANIFEST): Promise<JsonMsg> {
    this.hello(manifest);
    await this.waitJson('SessionHelloOk');
    this.login(account, password);
    const w = await this.waitJson('SessionWelcome');
    this.sendJson({ t: 'SessionReady' });
    return w;
  }

  close(): void {
    this.ws.close();
  }
}

// Player docs live in players.db since the persistence consolidation. Tests that used to
// JSON.parse(players/<key>.json) go through here so only this helper knows the storage.
import { readFullDoc } from '../src/persist/playerstore';
export function readPlayerDoc(dataDir: string, key: string): Record<string, unknown> | undefined {
  const db = new DatabaseSync(pathJoin(dataDir, 'players.db'));
  try {
    const row = db.prepare('SELECT doc FROM players WHERE key = ?').get(key) as
      { doc: string } | undefined;
    // OT3-278: facts live in their own rows; the doc the game sees has them folded back in.
    return row ? (readFullDoc(db, key, row.doc) as Record<string, unknown>) : undefined;
  } finally {
    db.close();
  }
}

export function listPlayerDocKeys(dataDir: string): string[] {
  const db = new DatabaseSync(pathJoin(dataDir, 'players.db'));
  try {
    return (db.prepare('SELECT key FROM players').all() as { key: string }[]).map((r) => r.key);
  } finally {
    db.close();
  }
}

/** OT3-278: social events carry opaque ids (Social.wireId) instead of account keys. Unit tests
 *  that assert on WHO a row is map them back; the test that no raw key ships is in party.test.ts. */
const WIRE_KEYS = new Set(['acct', 'fromAcct', 'leader', 'anchor', 'leaderAcct']);
export function unwire<T>(social: { acctIn(v: string): string }, v: T): T {
  if (Array.isArray(v)) return v.map((x) => unwire(social, x)) as T;
  if (v && typeof v === 'object' && !(v instanceof Map)) {
    const o: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) o[k] = WIRE_KEYS.has(k) && typeof x === 'string' ? social.acctIn(x) : unwire(social, x);
    return o as T;
  }
  return v;
}
