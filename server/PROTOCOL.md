# omw-mp.2 wire protocol

Authoritative contract between the browser client (C++ `mwmp/` transport + `scripts/mp/` Lua)
and the `openmw-mp` server. This file is the source of truth; both sides cite it in code
comments. Scope grows per milestone — sections are tagged with the milestone that introduces
them. Current: **M8** (M0-M7 shipped). Wire version: `SessionHello.proto = 3`.

## Changelog

### proto 3 (2026-09-15) — the doc re-read against the code (backlog 398)

Corrections, each checked against the validator or handler named:

- Peer-pose freshness is **2 s** (`PEER_POSE_FRESH_MS`, players.ts), not 300 ms; the "driving
  the input tier" predicate behind bars, item states, PvP routing and peer-owned writes is
  **5 s** (`INPUT_DRIVING_MS`), not 1 s.
- `ActorAI` has no `pkg=` shape. The holder relays `{cellKey, epoch, ref|net, combat}` /
  `{…, travel}`; a NON-holder may send exactly four claims (follow/escort, travel, combat,
  position), each with its own gate (§M4).
- `JournalSync` carries `{quests, journalLog, topics}`; `CrimeUpdate` is raise-only under
  shared crime, echoed back on a refused drop, and relayed with `byId`/`shared`.
- `CombatHit`/`CombatSpellHit` reach the owner with `attackerId`; `CombatCast` with `fromId`.
- Downed (OT3-174): a player who dies with a party member online is not respawned for 30 s.
  A beneficial `CombatSpellHit` carrying `restorehealth` from a party member in that window is
  consumed as a revive (not relayed): `PlayerResurrect {cellKey,x,y,z, standUp:true, hp}` at
  a quarter of base health. Otherwise the respawn lands at the nearest visited temple/shrine.
  With `[rules] downed = true` this is replaced by hold-to-revive (OT3-294, §M5 "Downed and
  hold-to-revive").
- `StoryLicense {actors: recordId[], players: {[playerId]: recordId[]}}` server -> world peer
  every 2 s (OT3-164): the story actors, and which of them each in-world human may hurt
  (a kill quest started by them or an online party member). The peer vetoes the rest.
- `PlayerLines {l: {[playerId]: seconds}}` server -> every world peer, every 2 s while `[rules] forgivenLineMs` is set and
  somebody in the world has a line of 100 ms or more there and back (finding 1919), and once more, empty, when nobody has.
  The server's own measurement (the quickest of the last six pings), cut at the setting. The peer lets a blow of that player
  or an arrow of theirs land on an NPC or creature where it stood within that time (`mwmp/lagrewind.hpp`). Never sent to a player.
- `PvpPairs {v: {[victimId]: attackerId[]}}` server -> every world peer, every 2 s (a full
  table: a new or restarted peer is current within one pass), on a peer's hello, and at once
  when a duel or a PvP flag changes. Per ordered pair of in-world players, the pvp plugin's own
  `onPlayerHit` answer (duel, flags, Arena, zone, Seyda Neen, sprout, party friendly fire), so
  the damage the peer resolves natively -- melee, arrows, thrown weapons, on-strike enchantments,
  a player's summons and followers -- obeys the rule relayed spells do. The peer refuses any
  avatar->avatar damage whose pair is absent (default deny; an older server sends no table, so
  its peers allow no PvP melee at all). Victims nobody may hurt are left out.
  `pt` (OT3-1063 finding 018): `{[playerId]: partyId}` for the in-world players in a party. On the
  peer a blow or a harmful spell of a member of a follower's leader's party is a friendly hit, as
  the leader's own (vanilla's three forgiven hits, counted per attacker), not an assault or a fork.
  Absent (an older server) = nobody is in a party.
  An accepted duel is in the table whatever `[rules] pvp` says (`[rules] duels`, default true);
  `SessionWelcome.flags.duels` tells the client, which then forwards harmful spells at another
  player with pvp off and lets the server's plugin judge them (absent = on).
- Trade (OT3-177), client -> server: `TradeRequest {name}`, `TradeAccept {name}`, `TradeOffer
  {payload: JSON [{id,n}] <=12 lines}`, `TradeConfirm {worn?}` (1st = lock, 2nd = accept once both
  locked; any offer change unlocks both; `worn`: `[{id, n, condition?, charge?, soul?}]`, the stacks
  the giver has on, given away last; absent = the record's first stacks go; also on `MailSend`), `TradeCancel`, `TradeApplied {id, seq?, short}`. Server ->
  client: `TradeAsk {fromName}`, `TradeState {id, with, mine, theirs, myStage, theirStage}`,
  `TradeApply {id, remove, add}` (docs already swapped and ledgered in trades.db; the client's
  inventory declarations are held until it acks), `TradeEnd {ok, why?}`.
- Mail (OT3-650, `[mail] enabled`, off by default), client -> server: `MailList` (the mailbox;
  marks it read), `MailSend {name: public name, payload: JSON {subject?, body?, items?:
  [{id,n}] <=12 lines with gold, gold?}}`, `MailCollect {id}`, `MailReturn {id}` (back to the
  sender unopened, once), `MailDelete {id}` (an empty letter only). Server -> client: `MailBox
  {unseen, mails: [{id, from, subject, body, sentAt, expiresAt?, items, returned, seen}]}` (also
  sent at join), `MailResult {op: List|Send|Collect|Return|Delete, ok, detail}` (`detail` = the
  letter id, or why: `disabled`, `not_ready`, `busy`, `bad_payload`, `too_long`,
  `too_many_items`, `empty`, `no_such_player` (also a block or a mute either way), `self`,
  `rate`, `mailbox_full`, `contained`, `failed`, `not_held:<id>`, `bound:<id>`, `no_such_mail`,
  `has_items`). A send's attachments leave the sender's server doc into the letter's escrow in
  ONE players.db transaction (table `mail`, migration 006-mail), and a collect moves them into
  the recipient's doc the same way, emptying the letter only if it still holds them (a second
  collect rolls back). Item states and stolen marks travel inside the letter. Either side's
  client is then told by `TradeApply {id: 0, remove | add, states?, stolen?}` (a send: `id` = minus the letter's id,
  and the letter is in nobody's box until that engine has answered; `short` = there is no letter, the goods are the
  sender's again, `MailResult {op: Send, ok: false, detail: not_held:<id>}`; the line gone before the answer = the
  letter comes back to its sender; so does one that engine does not answer for in two minutes, and it cannot be collected
  before that answer or the end of the line) and acks with
  `TradeApplied` (declarations held meanwhile); ledger rows in trades.db read `mail: send <id>` /
  `mail: collect <id>`. A letter still holding items at `expiryDays` goes back to its sender (and
  then never expires); an empty one is deleted. Not stamped (a request whose answer is awaited).
- Bound items (OT3-178): a quest or notable item in a drop (`fromInventory`) or a container
  `put` is refused with reason `bound`; a trade offer with one gets `TradeEnd {why:
  "bound:<id>"}` unless it is notable loot inside its 2 h party window.
- `ContainerOpen` first-open caps and the `op="gold"` purse op; `ContainerState.gold`.
- `DialogueLock` gates (reach, contention, one lock per player) and the 5 s "recently held"
  grace the M4 claims use.
- `SelfStats.kd/blk`, `PlayerStatsDynamic.speed`.
- `ObjectMove` C→S is dead: validated and relayed, sent by no client (#203).
- Session tier: `CharacterCreate`/`CharacterResult`, `ProfileSetup`/`ProfileResult`,
  `SessionHello.system`, `characterId` on every auth message, `SessionWelcome.characters`
  / `characterId` / `profile`, `flags.simulated` / `flags.respawn`, disconnect codes
  `BACKLOG` and `IP_CAP`.
- Event tier, previously undocumented (now in their milestone sections): `PlayerMark`,
  `PlayerActiveSpells`, `AvatarActiveSpells`, `SelfActiveSpells`, `SelfSpells`,
  `SelfSkillUse`, `AvatarEffectsBatch`, `AvatarSkillUse`, `AvatarBlow`, `SelfBlow`, `StateRefused`, `ChargenComplete`,
  `PlayerLeaving`, `ObjectEnabled`, `ObjectTakeRequest`, `ActorDisposition`, `ActorEffects`,
  `ActorCellChange`, `ActorRevive`, `ActorStripLoot`, `TopicsLearned`, `GlobalVarSync`,
  `PlayerCrime`, `PlayerArrest`, `SetAvailability`, `ReportPlayer` without `voice` (#402).
- OT3-31 (one world): `WorldList`, `WorldCreate`, `JoinFriend`, `SetWorldMode`, `WorldKick`,
  `WorldMode` and `WorldClosed` are gone. There is one public world and no owner.

## Transport (M0)

- WebSocket, path `/ws`, subprotocol `omw-mp.2` (server rejects other subprotocols).
  The dot is deliberate: `/` is not a legal RFC 6455 subprotocol token character — WHATWG
  WebSocket clients throw on it before any I/O. The protocol NAME in prose stays "omw-mp/2".
- **Text frames** carry the JSON control tier: one JSON object per frame, discriminated by
  `"t"` — used **only** for the `Session*` family (debuggable in DevTools).
- **Binary frames** carry everything else: little-endian 6-byte header
  `[u16 type][u32 seq]` followed by the payload.
  - `seq` is per-sender, monotonic from 1, independent per direction. Receivers use it for
    stale-drop on movement families (M1+); for the event tier it is informational.
- Keepalive: the server sends WS protocol-level pings every 25 s (browsers auto-pong).
  App-level `SessionPing`/`SessionPong` exist for RTT/clock display (client-initiated).

## Binary type registry

| type | name | milestone |
|---|---|---|
| `0x0002` | Event | M0 |
| `0x0100` | PlayerMove (C→S) | M1 |
| `0x0101` | PlayerMoveBatch (S→C) | M1 |
| `0x0200` | ActorMoveBatch (holder→S→C; the sim peer is the holder) | M4 |
| `0x0102` | PlayerInput (C→S; S→peer with u16 id prefix) | Phase 3 |
| `0x0103` | PlayerStateBatch (S→C) | Phase 3 |
| `0x0105` | AvatarMoveBatch (peer→S) | Phase 3 |

### The WoW model (`[limits] clientAuthority = true`, the default since 2026-10-22)

The player's OWN position is client-authored, as in World of Warcraft: `0x0100` PlayerMove is
the canonical pose. The server checks each one against the speed envelope (12000 u/s over a
200 ms window; a frame inside the window may cover at most what the whole window allows) and
REFUSES an impossible move: nobody hears it, and the mover gets one `0x0103` entry holding the
last validated position at its newest input seq, which its reconcile applies as a correction.
An accepted move is relayed as usual AND forwarded to the world peer at once as a one-entry
`0x0101`; the peer stands that player's avatar on it (global.lua `kit.placeAvatar`) instead of
walking it. `0x0102` still flows: it aims, swings, blocks and readies the avatar. `0x0105` is
ignored for players (it describes the placed body a few frames late) and no `0x0103` reconcile
stream is sent. Combat, NPCs, quests, loot and world state stay on the peer. `false` is the
input-replay model below, kept as the kill switch.

### Phase 3 input tier (`0x0102` / `0x0105` / `0x0103`)

With `clientAuthority = false`, the server (via the sim peer) is authoritative over the player's own movement. The three
types sit BESIDE the M1 movement tier, which remains the DEGRADED MODE: with no peer
holding the world, `0x0102` frames are dropped (counted) and the client-authored `0x0100`
path is authoritative again — a peer crash never freezes every player, and no switchover
signal exists or is needed (the peer-pose freshness window, **2 s** — `PEER_POSE_FRESH_MS`
— is the whole switch; 300 ms let a peer GC hitch alternate writers).

- **`0x0102` PlayerInput (C→S, ~30 Hz).** 12-byte payload: `0` u32 seq (client-monotonic,
  echoed back as `lastInputSeq`; the server's stale-drop and teleport gate key on THIS seq,
  not the envelope counter, which every binary frame shares) · `4` i8 move axis (−127..127 ≡ −1..1) · `5` i8 side axis ·
  `6` u16 yaw · `8` u8 pitch (same quantization as PlayerMove) · `9` u8 flags (bit0 run,
  bit1 sneak, bit2 jump-edge, bit3 use/attack, bit4 weapon stance, bit5 spell stance — the
  avatar only swings from a drawn stance) · `10` u16 simMs (the owner's simulated
  milliseconds since its previous input; avatar.lua plays it as a timed segment). Authenticated by
  CONNECTION IDENTITY — this connection owns exactly one avatar — which is deliberately a
  different check from ActorMoveBatch's holder/epoch ("may you author this cell's
  actors"); do not conflate them. Forwarded to the world peer as the same 12 bytes
  prefixed with the owning player's u16 id; a client never receives this type.
- **`0x0105` AvatarMoveBatch (peer→S, ~20 Hz).** `[u8 count]` + count × (`u16 id` +
  `u32 lastInputSeq` + 20-byte pose). The authoritative result of simulating the avatars.
  Only the world peer may send it: a client's frame is dropped and counted
  (`omwmp_avatar_batch_rejected_total{reason="not_peer"}`), the negative control mirroring
  `actor_batch_rejected{not_holder}`. Accepted poses become each player's canonical pose
  and feed the ordinary `0x0101` fan-out, so every other client renders the authoritative
  result with no second channel; while the stream is fresh (2 s) a client's own `0x0100`
  claim is consumed but not applied. An entry is only applied for a player who sent
  `PlayerInput` within the last 2 s (an input-less client keeps its own authority), and
  after a `PlayerCellChange` entries are ignored until the avatar's pose arrives within
  512 units of the declared spot (positional teleport grace, warned after 30 s).
  An entry whose pose flags carry **bit 7** is the avatar's body as it stands, sent just
  before the seq-matched entry for the same id: the server fans the body out (bit stripped)
  and keeps the seq-matched pose for that player's own `0x0103`. A server that ignores the
  bit applies both in order, so the seq-matched one wins.
- **`0x0103` PlayerStateBatch (S→C).** Same entry layout as `0x0105`. Each player receives
  their OWN entry on the broadcast tick — pose + `lastInputSeq`, only when either changed
  since the last one sent (an unchanged sample is not resent) — which is the anchor for
  client-side reconciliation (predict + smooth blend via capped physics offsets; hard snap
  past the threshold). The local player never renders from the delayed interpolation
  buffer: `RENDER_DELAY` is for remote puppets only.

### `0x0100` PlayerMove (M1, C→S)

20-byte payload, little-endian, explicit offsets: `0` f32 x · `4` f32 y · `8` f32 z
(world units) · `12` u16 yaw (0..65535 ≡ 0..2π, wraps) · `14` u8 pitch
(0..255 ≡ −π/2..+π/2, clamped) · `15` u8 flags (bit0 run, bit1 sneak, bit2 jump-edge,
bit3 inAir, bit4 weaponDrawn, bit5 spellReady) · `16` u8 animVel (0..255 ≡ 0..2× base walk
speed, clamped) · `17` u8 counter: bit0 = bytes 18-19 carry a sample time, other bits 0, but
for an actor (`0x0200`): bit1 = a creature's stride, bits 2-4 its gait (`mwmp/stride.hpp`), and byte `16` is then the part
of the loop that is over (0..255 ≡ 0..1), not a speed ·
`18-19` u16 SAMPLE TIME, the sender's monotonic ms clock mod 65536, when bit0 is set (else
zero). Today only the peer's `0x0200` actor poses are stamped (netmanager.cpp, one stamp per
batch); player poses leave all three bytes zero (under the WoW model the client's own timing
rides `0x0102`'s `simMs`, not the pose). Decoders that predate the stamp ignore bytes 17-19,
so old and new clients and peers interoperate; a receiver without bit0 falls back to arrival
time (interp.lua).
Sent at ~15 Hz while moving + edge-triggered (jump, stop); receivers drop any frame whose
envelope `seq` ≤ the last seen from that sender. Movement has its OWN server rate budget
(~40 msg/s) separate from the general bucket.

### `0x0101` PlayerMoveBatch (M1, S→C)

`u8 count` then `count ×` (`u16 playerId` + the 20-byte PlayerMove payload). Server
broadcasts on a 66 ms tick containing the latest pose of every VISIBLE player that moved
since the last tick. An accepted `0x0100` is also forwarded ON ARRIVAL, as a one-entry batch,
to every observer that already has that player in view at the near LOD tier (at most every
50 ms per sender, the client's 15 Hz with jitter room; a jump/use edge always goes); the tick
then skips what already went out, and keeps visibility, first sightings and the mid/far tiers. A player with more than `[limits] relayCrowdThreshold` (default 12) near-tier observers gets no on-arrival forward except jump/use edges: in a crowd every pose rides the next tick's batch (at most 66 ms later); 0 = always forward (OT3-280). Visibility = same cell, or adjacent exterior grid cells, narrowed by
interest management (below). When a player first becomes visible (join, cell entry, or
re-entering the interest radius), the server sends their current pose in the next batch
unconditionally. Client transport decodes this in C++ and delivers ONE global Lua
event `MP_MoveBatch` whose body is an LSER array of
`{id=number, x=..., y=..., z=..., yaw=..., pitch=..., flags=..., animVel=...}`.

## Event-tier additions (M1)

| name | dir | body |
|---|---|---|
| `PlayerCellChange` | C→S, relayed S→C with `id` added | `{cellKey=string, x=number, y=number, z=number, script=string?, alone=true?, light=true?}` — `alone`: Recall or an Intervention, the followers stay (told to the sim peer only); `light` (with `alone`): an Intervention, relayed to whoever sees them arrive, and never to the sim peer: the light around them (OT3-2696); `cellKey` = `"x,y"` for exteriors (comma, integers) or the lowercased interior cell name (≤128 chars; ≤4096 distinct cells per session). Updates server occupancy; receivers despawn/teleport that player's puppet. A SAME-cell change of more than 1024 units is refused (counted `cell_jump`) unless explained within 5 s by a cast, a door, a dialogue, or within 15 s by a resurrect/join (#361), or (OT3-349) by `script`: the MWScript that moved the player there (the engine's self-move note, `mp.takeSelfScriptMove`, named by player.lua when it landed within 256 u of the jump within 1 s), accepted when the content tables list it as moving refs (any name without a table), at most 6 a minute per session. The sim peer's changes are not relayed to others. |
| `PlayerLeaveView` | S→C only | `{id=number}` — that player is no longer in YOUR view. See below. |
| `ServantsUnshown` | S→C only | `{ids=[number]}` — players near you whom the display cap (`[limits] maxVisiblePlayers`) keeps off your screen and whom somebody serves (`ActorEquip.serves`): do not draw their summons, pack animals and companions, unless dead. Somebody of the world who serves them under a Command only (`ActorEquip.byCommand`) is drawn. The whole list, on a change, at most twice a second; `[]` = nobody any more. Not named: an owner whose servant fights you or your party, or has one of you next on its list (`ActorAI.also`). A page forgets the list when it joins or resumes. |
| `ClientVisibility` | C→S | `{hidden=bool}` — the page's tab went to the background / came back (`visibilitychange` → page command `vis:hidden\|shown` → player.lua). While hidden the server holds this client's `0x0101`/`0x0103`/`0x0200` to the newest frame of each (sent when shown), relays the player's last pose once with run/jump/use and animVel cleared (the avatar stands still), and does not disconnect it with `BACKLOG` below 4 × `maxBufferedBytesHard`. Ignored from a system peer. |

### Interest management & LOD (M9, `0x0101` and `0x0200`)

Cell-granular visibility alone makes one busy cell an N×N pose mesh. On top of the cell
rule the server applies, **for exterior cells only** (interiors stay cell-granular):

- **Distance culling.** A peer enters your view within `[limits] interestRadius` and leaves
  it only beyond `interestRadius + interestHysteresis` — the two thresholds differ so a
  player pacing the boundary does not flicker in and out. The nearest
  `interestMinPeers` are always in view regardless of radius. `interestRadius = 0`
  disables culling.
- **Rate tiering.** Pose updates are sent at `lodNearHz` within `lodNearRadius`,
  `lodMidHz` within `lodMidRadius`, and `lodFarHz` beyond it (rounded to whole 66 ms
  ticks); with `lodPartyMid` the recipient's own party keeps `lodMidHz` beyond it. `0x0200` ActorMoveBatch is tiered the same way on the recipient's distance from
  the centre of the streamed cell, and is not sent at all to a recipient farther than
  `[limits] actorCullRadius` (default 14336; 0 = never) from that centre. The default lies past
  7168 (the largest client actors processing range, beyond which NPCs are not drawn) plus 5793
  (centre to cell corner), so a cut stream never leaves a visible NPC frozen. The recipient's
  own cell is never tiered or culled (OT3-280).
  Of a batch that is left out for a recipient by its tier they still get a shorter one (finding 2688,
  `core/actorparts.ts`): every actor within 4,096 units of the recipient whose use bit (flags bit 3) changed
  in it, and every actor within 700. A batch never was a list of who is there: whoever is not in it is unchanged.
  Rates are per-peer; a first sighting or re-entry always bypasses the tier.

**`PlayerLeaveView {id}` — required client behaviour.** Puppets are spawned on the first
`MP_MoveBatch` entry for a rostered id, so if pose sends simply stopped the peer would keep
a **ghost frozen at the boundary**. The server therefore sends exactly one
`PlayerLeaveView` to a client at the moment a player it had been receiving poses for leaves
that client's view (cull, or cell exit). On receipt the client MUST, for that `id`:

1. despawn the puppet immediately and deterministically — no stale timeout;
2. drop cached pose/interpolation state so a later re-entry starts clean;
3. **keep the roster entry** — the player is still in the world, just not visible to you.
   Only `PlayerLeaveWorld` removes them from the roster and the player list.

It is idempotent and safe for an unknown id (drop it). Re-entry needs no signal: the server
force-sends that player's pose in the next batch, which respawns the puppet through the
normal first-sighting path. `PlayerLeaveView` is never sent for a player whose pose never
actually reached that client.

**Envelope seq for the lossy binary family.** `0x0101` and `0x0200` draw their envelope
`seq` from a single server-global counter minted once per broadcast group, not from the
per-connection event counter. A recipient receives at most one frame per group, so its
socket still sees a strictly increasing `seq` and the client's shared stale-drop cursor is
unaffected — this is what lets one serialized `0x0200` frame be sent to every peer in a
cell. Clients MUST NOT assume these sequences are dense or shared with the event tier. The counter
comes round to 0 after 2^32 (weeks in a full world): "older" means less than 2^31 behind, and a
client takes the first one it hears as it comes. `0x0102` to the peer has a counter of its own.

M1 semantics: clients MUST send `PlayerCellChange` immediately after `SessionReady` (until
then they are visible to nobody and receive no batches); the relay goes to ALL in-world
players INCLUDING the sender (ignore your own id); the server synthesizes/refreshes the
stored pose at the cell-change coordinates so never-moving players still spawn for newly
visible peers; move `seq` is strictly increasing per connection; movement bytes count
against `bytesPerSec` but not `msgsPerSec` (own `moveMsgsPerSec` budget, default 40, and a
separate `actorMoveMsgsPerSec` budget, default 60, for `ActorMoveBatch`). Exceeding either
movement budget DROPS the frame; it does not close the session.

**Outbound: latest state wins.** `0x0101`, `0x0103` and `0x0200` are state streams, so a
client never has more than ONE frame of each queued (per epoch for `0x0200`): while an
earlier lossy frame is still being written to its socket, or its send queue is over
`maxBufferedBytes`, a newer frame is folded into the pending one BY ENTITY (player id, or
actor ref) -- newest pose wins, an entity only the older frame carried is kept (a big cell
arrives as several 255-actor batches) -- and the pending frames go out, oldest `seq` first,
once the write completes. The merged frame carries the newer frame's `seq`. Every other
frame is reliable: never held, never dropped, sent in order. A client is disconnected with
`BACKLOG` once its send queue passes `maxBufferedBytesHard` (not within 2 s of a cell entry).

### `0x0002` Event (M0)

Payload: `[u8 nameLen][name: nameLen bytes, ASCII][body: LSER blob]`.

- `name` is the event name without any prefix (e.g. `ChatSend`). The client transport
  delivers inbound Events to Lua as global events named `MP_<name>` whose data is the raw
  `body` bytes — which are exactly the engine's `LuaUtil::serialize` format, so the Lua VM
  decodes them natively. The transport never parses `body`.
- `body` encoding ("LSER") = OpenMW's `LuaUtil::serialize`
  (`openmw/components/lua/serialization.cpp`, FORMAT_VERSION 0). The server implements a
  hardened codec for it (depth ≤ 16, node/length caps). Server-arbitrated event bodies are
  restricted to numbers/strings/booleans/nested tables (no userdata); peer-relayed bodies
  may additionally contain RefNum userdata (typeName `"o"`, 8 bytes: u32 index + i32
  contentFile).

## Session tier (JSON text frames, M0)

Flow: `CONNECTED → (Hello ≤45 s, `[limits] helloTimeoutMs`) → HELLO_OK → (auth) → AUTHED → (Ready) → IN_WORLD`.

### One world

There is exactly one world (`vvardenfell`) and no owner, host or guest: every signed-in
character is in it (OT3-31, OT3-58). Parties are a social layer on top of the one world
(`PartyUpdate`, invites), not separate worlds. The older private/party world modes, the
`WorldMode`/`WorldClosed` events and `joinfriend`-style entry no longer exist.

- **Movement is measured, never enforced.** Sustained implausible speed is counted as an
  anomaly for moderation. Speed is measured over a **200 ms window**, not between consecutive
  frames: frame spacing is ARRIVAL spacing, and a stalled connection delivers a burst of
  ordinary little movements milliseconds apart, which per-frame reads as an enormous speed for
  a player who did nothing wrong.

  **`PlayerCellChange` is bounded separately, and only bounded.** A cell change is a legitimate
  teleport — a door, a silt strider, Recall, Divine Intervention — so the envelope resets its
  baseline on every one, which would otherwise leave "declare a cell change" as a free teleport.
  The server ships no game data and cannot tell a real door from an invented one, but it does
  not need to: **walking is always into an ADJACENT exterior cell, and a door goes through an
  interior.** An exterior-to-exterior jump across the grid is a spell, a silt strider, or a lie,
  and those are rare in play — so `[limits] farTravelPerMin` (default 6) bounds the RATE rather
  than refusing the act. Over the limit the change is counted as an anomaly.

  This makes map-hopping useless without touching a real player: walking any distance and using
  doors any number of times are both unaffected, by construction. It is still **not** a teleport
  check — a single unearned jump inside the budget goes through. Closing that needs the sim peer
  to validate arrivals against the real cell graph, which is not built.
  OT3-278: every LOAD-type change (an interior on either side, or an exterior jump beyond the
  visible grid) makes the shared peer load a cell, so they are capped at `[limits]
  cellLoadsPer10s` (default 8) per 10 s per session: past it the `PlayerCellChange` is refused
  (no relay, the server and the peer keep the old cell; `omwmp_cell_load_refused_total`), and
  more than `cellLoadKickAfter` (30) refusals in 60 s disconnects with `RATE`. A door has a load
  screen, so honest play stays far below; adjacent-exterior walking is never counted.
- **Rule floor.** `timeSkip` is `off` and PvP is on with `pvpZone = "wilderness"` unless the
  operator has stated otherwise.


`SessionHello` carries an optional **`simulatesActors: true`** and an optional **`system: true`**
(a headless sim peer, Phase H: exempt from the player list, `playerCount`/`maxPlayers`,
idle/AFK and the engine-hash check; only THE world peer's avatar reports are accepted). A
client that omits `simulatesActors` is
never granted cell actor authority — neither by election nor by claiming a dormant cell.
Authority is otherwise chosen on network fitness, and a protocol-only client (a load bot, a
headless tool) is a near-perfect RTT candidate that simulates nothing: it wins the cell and
every NPC in it freezes for everyone. A cell with no capable occupant stays **dormant**,
which is the same amount of simulation without the server believing the job is covered.

Client → server:

- `{"t":"SessionHello", "proto":3, "engineHash":"<12-hex or empty>", "lserVersion":0,
   "manifest":[{"name":"Morrowind.esm","size":123,"idx":0}, …], "resumeToken":"<opt>",
   "simulatesActors":<opt bool>, "system":<opt bool>, "testHooks":<opt bool>, "outbox":<opt 1>,
   "quietTurn":<opt bool>}` — `proto ≠ 3` → `BAD_PROTO`.
  **`outbox: 1`** (OT3-278): the client keeps a one-shot outbox; see "One-shot outbox" under Ops.
  **`quietTurn: true`** (finding 2501): this page turns a werewolf who died back without witnesses when `TimeOffset` carries `now`;
  without it `[rules] wolfDeathEndsNight` leaves their night alone.
  **`testHooks: true`** (OT3-302) is sent only by a bake with the page-command test hooks
  (`TEST_HOOKS=1`: `scripts/mp/buildflags.lua`), and is absent otherwise. Unless the world is a
  harness world (`[login] allowHarnessAuth` or `[limits] harness`) and while `[engine]
  refuseTestBuilds` is on (default), such a client is refused with `TEST_BUILD` ("this client is a
  test build"), counted in `omwmp_test_builds_refused_total` and logged as
  `conn.test_build_refused` at most once a minute. A system peer is exempt. It is an honesty
  flag, not a security control: a modified client can leave it out.
  **`engineHash` may only be empty under `[engine] enforce = "warn"` or `"off"`.** Under
  `"refuse"` a client that sends none is refused with `BAD_ENGINE` — an absent hash used to be
  an unconditional pass, which let anything opt out of the check by declining to identify
  itself, while still catching honest players on a stale build. `[engine] pin` additionally
  fixes the canonical build to an operator statement rather than adopting whichever client
  connects first. The **sim peer is exempt**: it is the operator's own binary, a native build
  whose hash could never equal a wasm one, and refusing it would leave every cell unsimulated
  while the server reported itself healthy.

  Manifest = the client's content files in load order (`strict` mode adds `"sha256"`,
  M0 implements `names` mode: name+size+order). Reality check: OpenMW 0.52 Lua exposes
  content-file NAMES only (`core.contentFiles.list`, lowercased) — sizes are unreachable,
  so clients always send `size:0` and `names` mode effectively compares name+order.
- `{"t":"SessionRegister", "account":"name", "password":"…", "serverPassword":"<opt>",
   "inviteCode":"<opt>", "characterId":"<opt>"}` — `inviteCode` is required when
   `[login] requireInvite` is on (OT3-700; the sim peer and harness auth are exempt).
- `{"t":"SessionLoginRequest", "account":"name", "password":"…", "serverPassword":"<opt>",
   "characterId":"<opt>"}`
- `{"t":"SessionResume", "token":"<hex>"}` — M8 rejoin-in-place; valid in `HELLO_OK`
  instead of a Register/Login (see §Ops).
- `{"t":"SessionLoginTicket", "ticket":"<base64url>", "serverPassword":"<opt>",
   "characterId":"<opt>"}` — Phase B SSO; valid in `HELLO_OK` instead of a Register/Login
   (see §Single sign-on).

  **Character slots.** `characterId` (1–64 chars) on any of the three auth messages selects
  which of the account's characters this session plays; absent = last played. There is no
  separate select op: switching slots is a reconnect.
- `{"t":"CharacterCreate", "name":"<≤64, account-name rules>"}` — valid in `AUTHED` (the
  select screen) and `IN_WORLD` (the hub). Answered by
  `{"t":"CharacterResult", "ok":bool, "characters":[…], "error":"badname"|"full"?}` with the
  refreshed slot list, so the select screen re-renders without a reconnect. The slot is
  PROVISIONAL until the client's `ChargenComplete` event; an abandoned creation is reaped.
- `{"t":"ProfileSetup", "email":"<≤254>", "username":"<≤64>", "marketingOptIn":<opt bool>}` —
  onboarding, valid in `AUTHED` and `IN_WORLD`. Answered by
  `{"t":"ProfileResult", "ok":bool, "error":"badformat-email"|"badformat-username"|
  "reserved-word"|"taken"|"cooldown"|"profile-required"|"internal"?}`. Under
  `[login] requireProfile` a `SessionReady` before email+username are set is refused with
  `ProfileResult{error:"profile-required"}` and the session stays alive. The public username
  becomes the display name (live in the roster, and announced to in-world players as a re-sent `PlayerJoinWorld`).
- `{"t":"SessionReady"}` — after the client has applied `SessionWelcome` and is in-game.
- `{"t":"SessionPing", "clientTime":<ms>}` — allowed in any state.
- `{"t":"MovieStart", "video":"<file ≤64>"}` — a script of the game started this movie (finding 1306). Sent at once,
  ahead of the frames the page holds back while a movie plays (finding 734), so the next frame of any kind means the
  movie is over. The server protects the character meanwhile if the movie is one of their story at this stage
  (`src/core/storymovie.ts`), they are in no fight, and for two minutes at most. No answer. An older server ignores it.

Server → client:

- `{"t":"SessionHelloOk", "serverName":"…", "contentPolicy":"names|strict|off"}`
- `{"t":"SessionWelcome", "playerId":<u16>, "sessionToken":"<hex>", "motd":"…",
   "flags":{…}, "playerRecord":null, "serverSeq":<u32>,
   "characters":[{"id","name","lastPlayedAt"}, …], "characterId":"<id or empty>",
   "profile":{"required":bool, "username"?, "email"?}}`
  (`playerRecord:null` → fresh character; non-null restore is M2. `serverSeq` = binary
  seq already consumed on this connection: 0 at welcome, first server Event frame is seq 1.
  `characters` is the account's slot list (empty for system peers) and `characterId` the one
  this session plays; `profile` is the owner's OWN profile — the one place the email appears
  on the wire — and `required:true` means `ProfileSetup` must precede `SessionReady`.)

  `flags` are session rules the client applies locally:

  | field | meaning |
  | --- | --- |
  | `pvp` | player-vs-player hits are relayed (M5) |
  | `difficulty` | applied client-side, in the victim's own combat pipeline |
  | `renderLod` | `"tiered"` degrades distant avatars; `"full"` simulates every avatar |
  | `lodNearRadius` / `lodMidRadius` | render tier boundaries, in world units |
  | `lodPartyMid` | optional, `true` when the party's poses keep the mid rate beyond `lodMidRadius`: the client may walk them there |
  | `lodNearMaxAvatars` | hard ceiling on fully-simulated avatars; `0` = radius only |
  | `lodNearRoomAvatars` | optional (finding 1912): the ceiling while the client's frames stay under 1/55 s; absent = `lodNearMaxAvatars` |
  | `simulated` | optional, `true` when a sim peer simulates this world: the client must not roll its own levelled-list creatures or script-spawned actors (they arrive as named net objects from the holder). Known at join, before the first cell's authority info |
  | `hitPrediction` | optional, default `false` since OT3-1093 (`[rules] hitPrediction`, OT3-289; the client's roll is not the one that lands, so a predicted hit was a coin flip against the peer's; absent = off): when the client's OWN melee/arrow hit lands on an NPC puppet it plays the hit sound, blood and a brief flinch at once, and skips the copy the confirming `ActorStatsDynamic` drop would play (one prediction answers one drop within 1 s). Never health, death or knockdown; never player puppets; nothing on the wire changes. `false` = feel only from the drop |
  | `playerCollision` | optional (`[rules] playerCollision`, OT3-278): `false` = while `pvp` is off, another player's puppet outside your party is intangible on your engine (no body blocking, your projectiles pass through); `true` or absent = every body collides, as before. Local physics only: nothing else on the wire changes. OT3-505: the sim peer reads the same two flags from its own welcome and lets AVATAR bodies pass each other under the same condition (`mp.setPlayerCollision`, movement only: blows and bolts still land; world-wide, no party exception on the peer) |
  | `duels` | optional (`[rules] duels`, default `true`, OT3-278): an accepted duel is consent even with `pvp` off, so the client forwards harmful spells at another player and lets the server's pvp plugin judge them; absent = on (see PvpPairs) |
  | `respawn` | optional `{cellKey, x, y, z}` (backlog 317): where the client puts a character whose stored cell no longer exists in this load order; the world's `[rules].respawn*` point |

  The render-LOD fields are sent rather than baked into the client because the client's
  scripts live inside `openmw.data` and changing a constant there costs a full relink.
  **A client that does not understand them must default to full fidelity** — the fallback
  for a missing tier is "near", never a silent degrade. They intentionally mirror the
  server's own network-LOD radii so an avatar receiving poses at 1 Hz is not also being
  asked to walk smoothly between them.
- `{"t":"SessionPong", "clientTime":<ms>, "serverTime":<ms>}`
- `{"t":"Ack", "seq":<int>}` — OT3-278 outbox acknowledgement (only to a client whose hello said
  `outbox: 1`; see "One-shot outbox" under Ops).
- `{"t":"SessionRedirect", "wsPath":"/w/<layer>", "reason":"human-readable"}` — OT3-503, only
  with `[gateway.layers] enabled` (off by default): this character plays in another layer of the
  world (its account lease is there), or the layer handed it off. A `SessionDisconnect` `REDIRECT`
  and the close follow. The client reboots the page into `wsPath` on the same origin with a fresh
  ticket (`layerRedirect` mirror; at most three moves in two minutes per tab), never redials.
- `{"t":"SessionDisconnect", "code":"<CODE>", "detail":"human-readable"}` then close.
  Codes: `BAD_PROTO BAD_ENGINE BAD_CONTENT AUTH_FAILED BANNED SUPERSEDED KICKED RATE
  BACKLOG IP_CAP SERVER_FULL TEST_BUILD SHUTDOWN REDIRECT`. `SERVER_FULL` = wait: no place
  (answered to the login, never to the hello, with the number in line; the ticket or token is not
  spent; redial every 4-8 s, 20 s of silence lets the next one pass) or a busy sim peer. `REDIRECT` = follows a
  `SessionRedirect` (not a failure). With layers on, `SUPERSEDED` is also the refusal for a
  character leased to a layer the gateway no longer routes, and the drop of a session whose
  layer lost the account's lease. `TEST_BUILD` = a test-hook client in a
  world that is not a harness world (terminal). `BACKLOG` = outbound buffer overflow past
  `maxBufferedBytesHard` (the client stopped reading; transient, reconnect). A tab that reported
  itself hidden (`ClientVisibility`) is held idle instead, up to 4 × that ceiling.
  `IP_CAP` = too many connections from one address, sent at socket accept (close 1008).
  OT3-278 (editions): a manifest entry's `size` is now the real byte size when the page knew it
  (the own-files boot passes `size:<lowercase name>=<bytes>` in OPENMW_MP_CONTENT_SHA256), else 0
  as before; the server compares a non-zero size with its own copy per `[content] enforce`
  (names: log; sizes/strict: `BAD_CONTENT` naming the file and edition).
  OT3-278 (tables): `SHUTDOWN` (not `recovering`) is also sent to a joiner while the world's
  table set does not fit its content list (`[phases] requireMatchingTables`); the detail says the
  world is closed for maintenance. No new code, so older clients show it as before.

Rules: one active session per account (later login supersedes, old socket gets
`SUPERSEDED`); Hello timeout 45 s by default (config.default.toml; disconnect code `BAD_PROTO`); auth attempts limited
5/min/IP; failed auth = `AUTH_FAILED` + close (retry = reconnect). The content list is
pinned from the sim peer's own manifest (remembered across boots; a brand-new world turns
players away with `SHUTDOWN` until its peer reports). The engine hash is adopt-first only
while `[engine] pin` is empty. Join semantics:
`PlayerJoinWorld` broadcasts to everyone in-world including the joiner; `PlayerList` goes to
the joiner only; MOTD arrives both in Welcome and as a `channel:"server"` ChatMessage.
Event-body conventions: arrays = 1-based integer-keyed tables; nil fields = omitted keys.

## Message codes and the string table (OT3-721)

Every player-facing sentence the server sends is a **message code** plus **parameters**, and it
still carries the English sentence, so a client that knows no codes shows what it always showed.

- **Where.** `ChatMessage {…, text, code, args}`; any other event's coded text field `f` is
  `{f=english, fCode=code, fArgs=args}` (`AdminGive.note`, `WorldTimeRefused.reason`).
- **Codes.** Dotted ids: `srv.*` sent by the server, `cl.*` the client Lua's own notices,
  `page.*` the page's. The table is `server/src/l10n/en.json` (the source; every code), plus
  `fr.json` and `de.json` (any subset; a missing code falls back to English). A template's
  `{name}` is filled from `args`; an argument may itself be a message `{code, args, text}`,
  rendered in the same language (`srv.state.not_saved {what, why}`). Names, cells, region
  names, operator reasons and other data are plain arguments, never translated.
- **Copies.** `npx tsx tools/gen-l10n.ts` (in `server/`) writes the client Lua table
  (`openmw/files/data/scripts/mp/strings.lua`, baked into `openmw.data`) and the page tables
  (`play/l10n.js`, `server/web/l10n.js`); `test/l10n.test.ts` fails while a copy is stale.
- **Rendering.** The client renders in ONE place, the player script's `MP_UiChatMessage`
  (`scripts/mp/l10n.lua` `localize`): the code in the chosen language, else English, else `text`.
  The page chooses the language (`?lang=xx`, then the saved choice, then the browser's, among
  tables that hold strings; `window.OMW_L10N`) and tells the game with the page command
  `lang:<xx>` (none for English, the default).
- **Enforced.** The server's notice paths take a `Msg` (`msg(code, args)`), so a sentence cannot
  be passed where a code is due; `test/l10n-lint.test.ts` fails on a hand-built chat or event
  body with a literal sentence, and the Lua runner on a client notice that is a literal.
  `operatorLine(text)` is the one uncoded server line: an operator's own words.
  The page's multiplayer overlays (Social and its trade card, the server prompts, the downed
  panel and revive prompt, whose story the party is in, the confirmations) and the engine party
  frame (`scripts/mp/partyui.lua`, `cl.hud.party.*` through an injected translator) render
  codes too (OT3-944); `test/l10n-overlay.test.ts` fails on a bare English literal there.
- **Not coded yet:** the rest of the page outside those overlays (the feature tour, the handle
  prompt, chat's chrome, loading screens), the session tier's (JSON) failure details and character/profile results,
  admin command replies (staff-facing), the dashboard.

## Event-tier messages (M0)

| name | dir | body |
|---|---|---|
| `ChatSend` | C→S | `{text=string, channel="say"\|"world"\|"party"\|"global"\|"whisper"\|"novice"\|"fellowship"\|"faction"?, to=string?, faction=string?}` — `faction` (OT3-650) speaks on one in-game faction's channel, named by `faction` (or `to`, which the page's chat command uses), any case; `fellowship` (OT3-650) reaches the sender's fellowship (refused with a server whisper when in none), unfiltered like party, and is kept as the fellowship's scrollback; without `channel` the line is `say` (typed `!`/`@` prefixes are not channel markers); `to` names a whisper target. A `/`-prefixed line is chat like any other (there is no command path, §Ops). Own `chat` rate bucket; over it the sender is whispered once and the line dropped. A line refused for any reason comes back in the refusal, `ChatMessage{channel=server, code, line}` (finding 1111): the page puts `line` in the chat field again |
| `ChatMessage` | S→C | `{channel="say"\|"world"\|"party"\|"global"\|"server"\|"whisper"\|"novice"\|"fellowship"\|"faction", faction=string?, rank=int?, from=string?, fromId=u16?, to=string?, text=string, at=number?, replay=bool?, code=string?, args=table?}` — `say` is proximity when `[chat] sayProximity`; `server` is never muted; a whisper is echoed to the sender with `to`. Finding 1105: a line that is kept for the scrollback (world, global, fellowship, faction) carries `at`, the ms it was said, never the same twice; the scrollback sent on a join repeats it with `replay=true`, and a client that kept its chat drops the replayed lines not newer than its newest. OT3-721: a line the SERVER wrote (every `server` line but an operator's own words — MOTD, a broadcast, a schedule — a server-written `party` line, a canned emote's words) also carries its message `code` and `args` (see "Message codes"); `text` is its English, what a client without the table shows |
| `PlayerJoinWorld` | S→C | `{id=u16, name=string}` — also RE-SENT for an id already in-world when that player's display name changes mid-session (OT3-297: a `ProfileSetup` handle chosen or changed after joining, or a handle saved through the gateway's front door `POST /auth/profile`, which the gateway relays to every running world as the platform-principal admin action `{kind:"handleChanged", target:<accountKey>}`; the world re-reads the name from the account store, and the HTTP reply carries `live:true` when a session showed it at once, `live:false` when it applies at next join), to the same audience as the join (every in-world session, the renamer included). A client that already knows the id treats it as a rename: it updates its roster, player list and that player's nameplate, and posts no join line. Later `ChatMessage.from` carries the new name |
| `PlayerLeaveWorld` | S→C | `{id=u16}` |
| `PlayerList` | S→C | `{players={{id=u16, name=string}, …}}` — humans only (system peers are omitted) |
| `PresenceDelta` | S→C | `{changes={{acct, name, online, playerId?, cellKey?}, …}}` — friends and party mates only: sent on the presence heartbeat for each account that joined, left or changed cell since the last beat (same row shape and location rules as `FriendList.friends`). There is no periodic full `PlayerList`; an idle server sends nothing |
| `PlayerLeaving` | C→S | `{}` — the client is leaving (Exit, character switch). The session ends at once instead of after the disconnect grace |
| `ChargenComplete` | C→S | `{}` — the engine reports `CharGenState == -1`; the provisional character slot is adopted and named from the chargen `PlayerAppearance.name`, and saves are enabled. Idempotent; re-sent on every login |
| `Refused` | S→C | `{what=string, why=string, held=bool?}` (OT3-278) — one surface for a claim the server did not take or held back (`what` names the check: `inventory_budget`, `inventory_redeclare` (OT3-513: an item that left the pack by a trade give, drop or put, declared back; only with `[economy] redeclareCheck = "enforce"`, never held), `inventory_shape`, `active_spell_magnitude` (clamped), `active_spell_unknown`, `active_spell_flood`, `base_step`, `move_speed`, `same_cell_jump`, `cell_flood`). Every refusal, told or not, is counted in `omwmp_refused_total{check}` and kept in the account's last 20 (admin overview `players[].refusals`, `players[].flags`; `/flags <account> [clear]`). `held=true`: part of it lands later as a budget refills — the client needs no resend. Logged in the dev HUD; a one-time plain `ChatMessage{channel=server}` accompanies player-relevant cases. Older clients ignore it |
| `StateRefused` | S→C | `{kind=string, why=string}` — an M2 `Player*` declaration the server would not store (shape, cap, rate). `why` (OT3-497): `shape` (malformed or out of bounds), `raise_rate`, `level_rate`, `level_jump`, `foreign_record`, `unknown_record`, `too_many_items`, `incomplete`, `unknown_content`; every code but `shape` is also told to the player once per session per kind as a server chat line. The client forgets its diff cache for that kind and re-sends on its next tick, at most 3 times per unchanged value (backlog 336) |

OT3-278 combat logging: for a player the sim peer reported hurt in the last
`[limits] combatLogWindowSec` (10 s), `PlayerLeaveWorld` is sent up to `combatLogLingerSec`
(15 s) after the socket closed, so the body stays in the world (the peer keeps simulating it and
its `AvatarStatsBatch` rows for that id are written to the offline character). A rejoin of the
same character sends it at once, before the new id's `PlayerJoinWorld`.

## Event-tier additions (M2)

| name | dir | body |
|---|---|---|
| `PlayerAppearance` | C→S on join/chargen-done/change; relayed S→C to ALL in-world with `id` | `{race=string, head=string, hair=string, isMale=bool, class=string, name=string}` (record-id strings from the player's own NPC record; ids ≤64 chars, name ≤64) |
| `PlayerEquipment` | C→S on change (client diffs); relayed to ALL with `id` | `{slots={[slotNumber]=recordId, …}, rolls={{s=slot, e=effectIndex, m=size}, …}?}` — full snapshot, slot numbers 0..20 per `types.Actor.EQUIPMENT_SLOT`. `rolls` (finding 916): what the owner's engine rolled for a worn constant effect of a range; one outside its enchantment's range is left out; the sim peer's body uses them, and the record keeps them (`wornRolls`) for the next login |
| `PlayerStatsDynamic` | C→S on change (0.25 s poll, instant on death); relayed to VISIBLE with `id` | `{hp={c=number,b=number,d=number?}, mp={c=,b=,d=?}, ft={c=,b=}}` (current/base; any subset). Relayed as `{id, hp, mp, ft, speed=number?}` — `speed` is the owner's base Speed attribute from the doc, so puppets run at the right pace (backlog 134). While a peer bar report is fresh (5 s) a claim may only RAISE a bar (a potion, a rest) up to base; lower values are ignored; base changes ≤60 per 10 s, ≤2000; restores are budgeted at 4× max health per 10 s (#359). `d` is the LOCAL GAIN since the last claim (backlog 461): when present the server applies it on top of the bar its doc holds (gains only for hp/ft, net for mp, capped at base) instead of trusting `c`, which the client computes on a peer report that is a round trip stale after every raise; `c` remains the fallback for a client without `d`. `n` (finding 2601) numbers a claim that carries a `d`; the record of the next Welcome names the newest one that arrived (`playerRecord.barClaims = {heard, life}`) |
| `PlayerBarsOwed` | C→S once after a reconnect, through the outbox | `{hp=number?, mp=number?, ft=number?, life=int}` — finding 2601: the sum of the `d`s numbered above `barClaims.heard`, said on a line that was already dead. Changes only, never a bar. `life` counts how often the server stood the character up (`PlayerResurrect.life`): another count drops it. Held until the simulator has reported the new session's body once (60 s at most), then judged like any claim |
| `PlayerAttributes` / `PlayerSkills` | C→S on change (1 s diff) | the body IS the flat `{name=number}` map (≤64 entries, keys ≤32 chars, values 0..100) — no wrapper key, unlike the other bodies. Each key rises from its own refilling bucket (15 points, +0.5/s; OT3-278): a raise beyond it is CLAMPED for that key only (the rest of the map lands) and the remainder is paid out server-side as the bucket refills (on later state events and at logout). After creation a value over 100 is clamped to 100 for that key; the first map (no baseline) with a value over 100 is still refused whole (`StateRefused`), as the engine template is not a character (#369/#422) |
| `PlayerLevel` | C→S on change | `{level=int 1..255, reputation=int 0..255?, progress?, attributeIncreases?, specializationIncreases?, skillProgress={skillId=0..1}?}`; stored for persistence; not relayed. `skillProgress` (OT3-278) = each skill's progress toward its next point (non-zero ones), stored as `stats.skillProgress` and restored after the skill bases; an entry outside [0,1) is dropped. One level step per 10 s, a jump of ≥2 refused. Reputation is NpcStats-only in the engine, so it rides here (backlog 223) |
| `PlayerMark` | C→S on change (1 s diff, set marks only) | `{cell=string, x=,y=,z=}` — the Mark spell's location, stored on the doc for relog |
| `PlayerTalkedTo` | C→S | `{list={ref,…}}` (1-64 content refs) — NPCs this character has spoken to (the engine's talked-to flag), merged into the doc (last 2048 kept) so a relog does not greet them as strangers. Content refs only (src/core/playerstate.ts handleTalkedTo) |
| `PlayerBooksRead` | C→S on change (1 s diff, fresh ids only) | `{list={recordId,…}}` (≤512) — skill books read (NpcStats used ids), stored as `usedBooks` (≤2048) and flagged again at join so a re-read teaches nothing (OT3-16) |
| `PlayerStolen` | C→S on change (1 s diff, whole snapshot) | `{list={{item=recordId, owner=id, faction=bool?, count=int≥1}, …}}` (≤256 entries, ids ≤128 chars; OT3-505) — the engine's stolen-items registry (`mp.getStolenItems`: item id → owner NPC or faction → count), stored as `stolen` on the character (an empty list clears it) and handed back in the join record (`record.stolen` → `mp.setStolenItems`), so an owner still recognises their goods after a relog. Sent only by an engine with the binding; not relayed |
| `PlayerSpellbook` | C→S `{add={id,…}, remove={id,…}}` | stored (≤1024 spells); not relayed. A custom record minted by ANOTHER account is refused (#362) |
| `PlayerActiveSpells` | C→S (0.5 s diff) | `{add={{key=string(≤32), id=recordId, effects={index,…}(1..8)}, …}, remove={{key, id}, …}}` — the player's own active magic by instance key. Budgeted (32 ops / 5 s, magnitude per 10 s window; over budget = consumed, not forwarded). Relayed to every OTHER client as `AvatarActiveSpells {id, add, remove}` (the peer applies the whole effect to the avatar; clients keep what is visible on a puppet); a joiner gets each player's current set. A peer that joins, or that starts to drive a player's body, gets what it has not heard, with `elapsed` (seconds it has run) on each entry; what the WORLD put on the player has a `w:<n>` key (finding 865) |
| `PlayerSelection` | C→S on change (1 s poll) | `{spell=recordId?, item=recordId?, stance=0\|1\|2?}` — OT3-278: the selected spell or enchanted item and the drawn stance, stored as the doc's `selection` and restored ~3 s after the join restore (`playerRecord.selection`). Not relayed. Quick keys and map notes ride `PlayerQuickKeys` / `PlayerMapNotes` (OT3-469) |
| `PlayerQuickKeys` | C→S on change (1 s poll, through global for net ids) | `{list={{type=0 item\|1 spell\|2 magic item\|3 unassigned, id=recordId?}, …}}` (the nine assignable keys, `mp.getQuickKeys`; OT3-469) — stored as the doc's `quickKeys` (all unassigned clears it) and restored with the selection (`playerRecord.quickKeys` → `mp.setQuickKeys`, after the inventory). Not relayed |
| `PlayerPowers` | C→S on change (1 s poll) | `{list={{id=recordId, at=absolute game hours (day*24+hour, the character's own clock)}, …}}` — OT3-1596 (finding 132): the greater powers used today (`mp.usedPowers`), stored as the doc's `powers` (an empty list clears it; at most 64) and restored whole at join (`playerRecord.powers` → `mp.setUsedPowers`; none clears the last character's set). Not relayed |
| `PlayerCorprus` | C→S on change (1 s poll) | `{w=worsenings, next=absolute game hours}` or `{}` — OT3-1598 (finding 134): the Corprus disease's worsenings (`mp.corprusState`), stored as the doc's `corprus` (`{}` clears it: cured or none) and put back at join once the engine has applied the disease again (`playerRecord.corprus` → `mp.setCorprusState`, which lays the Fortify share of the restored worsenings). Not relayed |
| `PlayerMapNotes` | C→S on change (1 s poll) | `{list={{cell=cell id, x=, y=, note=text≤1024}, …}}` (≤768 notes, 96 KB of text together; `mp.getMapNotes`; OT3-469) — the custom map markers, stored as the doc's `mapNotes` (an empty list clears it) and restored with the selection (`playerRecord.mapNotes` → `mp.setMapNotes`). Not relayed |
| `PlayerActivesSave` | C→S every 10 s while any effect runs (one empty list after the last ends) | `{list={{id=recordId, effects={index,…}(1..8), mags={number,…}?, elapsed=seconds}, …}}` (≤64) — OT3-278: every timed effect on the owner (own AND peer-applied), stored as the doc's `actives` (replaces the previous list; an entry naming a source this character was never seen to hold is dropped and counted `active_save_dropped`). Comes back in `playerRecord.actives`; the client re-adds each with `elapsed` GAME seconds already run (offline time does not count), so a relog neither cures a debuff nor refreshes a buff. Older clients send none |
| `PlayerInventory` | C→S full snapshot `{items={{id=recordId, n=count}, …}, itemStates={…}?, statesSeen=int?, applies=int?, isrc=1?}` (`applies`, finding 1118: the newest `TradeApply.seq` this pack has in it, once its things have landed; such a pack is taken at once, one without it waits 2.5 s after `TradeApplied`; `isrc`, OT3-314: this client reports its item sources itself -- pickup ids, `BarterDone`, `ItemGain` -- so a `JournalEntry` no longer opens the item-source quest wildcard for it) on change (2 s diff, cap 4096 entries; count ≤1e6, gold ≤1e8; OT3-278: an out-of-range entry keeps its stored count, a gain with no server-seen source spends a refilling per-key budget and only the surplus is held, answered by `Refused{held=true}`, never the whole snapshot) | stored for rejoin restore; not relayed. While a peer item-state report is fresh (5 s) the per-item STATES are ignored, counts still land (Phase 4D) |
| `ItemGain` | C→S (OT3-314) `{items={{id=recordId, n=int, why="script"\|"harvest"\|"alchemy", script=string?}, …}, took={{id, n}, …}?}` (≤16 entries; `took` = what a script took from the pack, not read by the server: a reloaded page plays its own stored tail back from it, finding 1159) — what the client's own engine put into its pack with no server-seen event: a script's `AddItem` on the player (`why="script"`; `script` = the engine's running script when it passes one, else `@dialogue:<speaker record>` while the Dialogue window is open), netted per frame | item-source attribution ONLY: credited exactly, budgeted per character (60 entries/min, n ≤ 1000 per entry), an id the content table does not define is dropped; nothing is granted. Never refused (no `StateRefused`) |
| `PlayerItemAcquired` | C→S `{id=recordId, n=count, script=true?}` (`script`: a script's gift; the client keeps it over a page reload) on every count INCREASE (0.25 s scan) | credits the item against drop conservation; SPENT by a drop that uses it, and cleared wholesale by the next `PlayerInventory`. Not stored, not relayed |
| `PlayerDeath` | C→S `{}` | server runs respawn/death-penalty plugins. While the doc says hp > 0 (the peer's report, or the client's own when peer stats are stale) the death is refused as unconfirmed (a respawn is a free heal + teleport). |
| `PlayerResurrect` | S→C `{cellKey=string, x=,y=,z=, restoreHp=bool}` | client teleports self, restores dynamic stats, clears death |
| `PlayerDeathWait` | S→C `{leftMs, totalMs}` | OT3-1076: the death is waited out before the respawn (`[rules] respawnDelaySeconds`, core/deathwait.ts); the client shows "You have died." with the time left and holds the body still until `PlayerResurrect`. Sent at the death, on a join that resumes a stored wait, and answering each 5 s `PlayerDeath` resend |

Rejoin restore (M2): `SessionWelcome.playerRecord` is non-null once the server has stored a
snapshot: `{appearance={…}, equipment={…}, inventory={…}, stats={dynamic=…, attributes=…,
skills=…, level=…}, spells={…}, position={cellKey=, x=,y=,z=}}`. The client applies it
instead of running chargen and teleports to `position`. The server flushes the player doc
on: cell change, level-up, equipment change (10 s debounce), logout, SIGTERM. Appearance
relays are the puppet-record source of truth — clients rebuild a puppet's NPC record when
an appearance arrives for an already-spawned puppet.

### Phase 4A — the peer reports avatar bars

| name | dir | body |
|---|---|---|
| `AvatarStatsBatch` | PEER→S (0.25 s, diffed per avatar) | `{entries={{id=int, hp={c=,b=}, mp={c=,b=}, ft={c=,b=}}, …}}` — dropped and ignored from any non-system sender |
| `SelfStats` | S→C (owner only, per accepted entry) | `{hp={c=,b=}, mp={c=,b=}, ft={c=,b=}, kd=bool, blk=string?, cry=string?, arm=string?}` — the owner applies CURRENT values to self. `kd` = knocked down on the peer (the owner holds still, backlog 73); `blk` = `"Light|Medium|Heavy Armor Hit"`, the shield sound of a block made on the peer (backlog 312). Wire names are BARE: the engine prefixes `MP_` on arrival `cry` = the voice file the peer's engine picked when a blow landed, also in `PlayerStatsDynamic` (finding 2675). `arm` = `"Light|Medium|Heavy Armor Hit"`, the armour a blow met, also there (finding 2781). |
| `SelfAttrDamage` | S→C (owner only) | `{damage={<attr>=n,…}}` — an attribute-damage fall (a cure) the server saw no cause for (OT3-322, core/curecheck.ts) was refused; the client puts each attribute's damage back to `n` so its sheet matches the record |
| `AvatarBlow` | PEER→S | `{id=int, ok=bool}` (OT3-1093) — the avatar of player `id` struck a body (melee or ranged) and the peer rolled it: `ok` = the hit roll succeeded. ≤10/s per owner, the avatar's own peer only. Forwarded to the owner as `SelfBlow {ok}`: the owner's client plays vanilla's `miss` sound on the puppet its own swing met (combat.lua, within 1.5 s of the local contact); a hit needs nothing (its bar drop plays the feel). The owner's engine no longer voices its own roll on a puppet (combat.cpp getHandToHandDamage; `hitPrediction` off by default) |
| `AvatarSkillUse` | PEER→S | `{id=int, skill="block"\|"lightarmor"\|"mediumarmor"\|"heavyarmor"\|"unarmored"\|a weapon skill, useType=0..3}` — an armour/block skill use on the avatar (backlog 307), or (OT3-447) a weapon skill's successful hit (`shortblade`/`longblade`/`bluntweapon`/`axe`/`spear`/`marksman`/`handtohand`, useType 0 only: the avatar's blow is the real one); ≤10/s per owner. Forwarded to the owner as `SelfSkillUse {skill, useType}` for its own `I.SkillProgression`; the owner drops its own swing's weapon-hit use (player.lua weaponUseGate) |
| `AvatarEffectsBatch` | PEER→S | `{entries={{id=int, spellsAdd={{id, effects}, …}?, effectsAdd={{key, id, effects}, …}?, effectsRemove={{key, id}, …}?}, …}}` — what the world did to the avatar (a disease from a bite, a hostile Paralyze). Spells are persisted to the doc and sent to the owner as `SelfSpells {add}`; effects as `SelfActiveSpells {add, remove}`. ≤32 entries/ops |

One-writer rule, same shape as the movement gate: while an accepted peer report for a
player is fresh (≤5 s, `INPUT_DRIVING_MS`), that player's own `PlayerStatsDynamic` may only
RAISE a bar (see the M2 row). A peer entry is only accepted for a player actively driving
the input tier (fresh `PlayerInput` ≤5 s) — an input-less client (old build, protocol bot,
mid-outage browser) keeps asserting its own bars, per-player degraded mode with no
switchover signal — EXCEPT a death (hp ≤ 0), which is always taken: the avatar is the body
in the world. For 6 s after a resurrect, dead-avatar reports are ignored (the new body's
bars have not arrived yet). Observer relay rides the ordinary `PlayerStatsDynamic` fan-out
(with `speed`), so other clients need no new type. An observer farther than 1000 units hears a
report in which only the current fatigue or magicka moved at most once a second (finding 1023,
`core/farbars.ts`). Death in a peer report flushes the doc
immediately, exactly like the client edge. Every `Avatar*Batch` is accepted from THE world
peer only; any other sender is dropped.

### Phase 4D — inventory keeps the avatar current, both ways

| name | dir | body |
|---|---|---|
| `AvatarState` | S→PEER at join and after every accepted `PlayerInventory` / `PlayerAttributes` / `PlayerSkills` / `PlayerLevel` / `PlayerSpellbook` | `{id=int, stats={dynamic, attributes, skills, level}?, spells={…}?, inventory={…}?, itemStates={…}?, itemStatesV={[recordId]={int, …}}?, factions={…}?, bounty=number?}` — the character doc the peer builds the avatar from (a dead doc is sent at 10 % health so the body stands). Only the join/handover seeds carry current bars, `<attr>_damage` and `<skill>_damage` (OT3-448: PlayerSkills carries a skill's damage as `<skill>_damage` while it is non-zero; a missing key is no damage); a mid-session refresh carries bases (OT3-278: the peer owns both once the body exists). The peer's `applyAvatarDoc` reconciles shortfall, **surplus** and item states without duplicating what the body already holds; progression has to reach the peer or it fights with a character who never improved. With several sim peers (regions, cluster slots; OT3-501): a mid-session refresh goes to every peer that drives a body of the player (the owner of their cell and the peers of the 3x3 around it); a peer that newly drives one gets a join seed; and the peer that newly becomes the player's canonical peer (a border crossing, a cluster handover or failover) gets a seed marked `handover=true`, on which the peer seeds current bars and attribute / skill damage AGAIN from the doc (the previous peer's last report) even for a body it already holds |
| `AvatarKnownWerewolf` | S→PEER (the holder of the owner's cell) when the owner's `PCKnownWerewolf` changes | `{id=int, on=bool}` — OT3-348: that global is a CHARACTER global the peer never holds, so its NPCs never added `iWerewolfFightMod` against a found-out werewolf in human form. `AvatarState` seeds it as `kw=1`; the peer keeps it on the avatar doc and applies `mp.setAvatarKnownWerewolf` (combat.cpp `isAggressive` reads it per avatar) |
| `AvatarClaws` | S→PEER (the holder of the owner's cell) when the owner's `WerewolfClawMult` changes | `{id=int, mult=number}` — finding 596: the strength of the werewolf form's claws (25; Hircine's first dream sets 35) is a CHARACTER global. The peer rolls every claw, so written to its own global one player's value armed every werewolf of the world. `AvatarState` seeds it as `claw` (absent = the game's own); bounded to 0..35; the peer applies `mp.setAvatarClawMult` (combat.cpp `getHandToHandDamage` reads it for the avatar that strikes, or the avatar a werewolf NPC strikes) |
| `AvatarItemStatesBatch` | PEER→S (2 s, diffed, 10 s refresh) | `{entries={{id=int, vSeen=int?, itemStates={[recordId]={{condition=,charge=,soul=}, …}, …}}, …}}` — the doc's own positional shape; dropped from any non-system sender. `vSeen`: the newest `itemStatesV` stamp the body has applied. OT3-322: never a source of counts -- an arrow lodged in the avatar (the engine adds a hit projectile to any victim but the local player, combat.cpp) shows up as a stack the record lacks or a bucket counting more than it holds, and is left out; vanilla never gives the player arrows shot into them. OT3-328: the peer no longer stores one in an avatar at all (combat.cpp projectileHit skips an avatar victim as it skips the player), so this is only the guard for an older peer |
| `SelfItemStates` | S→C (owner only, per accepted entry) | `{itemStates={…}, seq=int}` — applied positionally per record id to the owner's own items; `seq` comes back as `PlayerInventory.statesSeen`. Sent with no states right after a refused drop, put or take (`ObjectSpawnRefused`, `ContainerOpResult` / `ObjectTakeResult` `ok=false`): until that `seq` has come back, a declared count is put right by what was refused (`refusalheard.ts`, findings 2163, 2168) |

**Who owns each field of `AvatarState` (OT3-278).** A doc is re-sent on every accepted
`PlayerInventory` / `PlayerAttributes` / `PlayerSkills` / `PlayerLevel` / `PlayerSpellbook`, and every
figure in it is a report that is already old. A field the peer owns is taken from a body's
FIRST doc only and afterwards moves only by an explicit newer change; the server's
`avatarStateBody` drops such fields from mid-session refreshes where it can. The same table is
a comment above `applyAvatarDoc` (avatars.lua).

| field | owner | after a body's first doc |
|---|---|---|
| level, attribute / skill bases, bar bases | client | applied as sent |
| bar currents (`dynamic.*.c`) | peer | not sent mid-session; ignored on a later doc; restores carry a gain `g`; a rebuilt body (look change) gets the old body's |
| attribute damage (`<attr>_damage`) | peer | not sent mid-session; ignored on a later doc; cures reach the body as the relayed effect, or as `AvatarRestore.ad` when the owner's damage fell without one (OT3-300); a rebuilt body gets the old body's |
| `spells` | client (learn, forget) and peer (a disease, blight or curse caught there; reported back once) | added only when new to the doc; shed only when an earlier doc granted it, or on `AvatarRestore.cure` (the owner's book dropped it, OT3-300) |
| `inventory` counts | client | as listed — except ammunition and thrown weapons, which the body spends itself: they may fall to the doc but rise only by what the doc gained since the previous doc |
| `itemStates` (condition, charge, soul) | peer (wear, cast-on-strike drain, soul) and client (repair, recharge, cast from the item, a new stack) | only stacks whose `itemStatesV` stamp is newer than the body applied |
| `factions` | client (stored by the server) | applied as sent |
| `bounty` | server | the newest server statement in arrival order (`AvatarState.bounty` or a later `CrimeUpdate`) |

Not in the doc: equipment (`PlayerEquipment` relay), active effects (`AvatarActiveSpells`),
pose / stance / flags (the input stream), death, downed and respawn (`AvatarResurrect`), the
werewolf / vampire look (the appearance relay), level progress, reputation and werewolf kills
(stored for the owner, never applied to the avatar).

**Item-state stamps (OT3-278).** Both sides write a stack's condition/charge/soul and each
report is an absolute figure that is old on arrival. The server stamps every change the record
takes from one per-session counter, per `record#stackIndex` (OT3-300: a stack that only moved — one ahead of it used up, a split, a merge, an equip out of a pile — is recognised by its unchanged state tuple and keeps its stamp; only a changed tuple is stamped, so a layout change is not a fresh write; a stack that moves and changes in one report is the bounded leftover): `v` for a client change (repair,
recharge, a cast from the item, a stack just acquired), `pv` for a peer report that changed it.
`AvatarState.itemStatesV` carries `v`; the peer seeds a body from the states on its first doc and
afterwards writes only stacks whose `v` is newer than it applied, so a refresh never refunds wear.
A peer report with `vSeen` older than a stack's `v` does not overwrite that stack (the repair
stands), and a `PlayerInventory` whose `statesSeen` is older than a stack's `pv` makes no claim
about it (the wear stands). A sender without `vSeen` / `statesSeen` is merged as before.

Why: the peer swings the weapon now (4C), so the peer is where wear, charge spend and soul
capture happen — and the avatar must be *holding* what the owner holds (a weapon picked up
mid-session) for that swing to compute the right damage. **Counts stay client/M3-owned**
(world transfers are already arbitrated by `ContainerOpRequest`/`Result` with drop
conservation); only item **state** moves under the one-writer rule: while a peer report is
fresh (≤`INPUT_DRIVING_MS`), the client's own `itemStates` inside `PlayerInventory` are
ignored, its counts still land. An input-less player keeps their own states. No engine hook:
the plan's containerstore veto is not needed for this — `OnItemTransferred` (notify) plus
the two reconciliations above cover it.

## Event-tier additions (M3) — world objects & containers

Object addressing is a tagged union in every body: `{ref=<RefNum userdata>}` for
content-file objects (portable — login enforces identical load order) or `{net=<number>}`
for runtime-spawned objects (server-issued). Clients keep local↔net maps; client-local
generated RefNums NEVER travel.

| name | dir | body |
|---|---|---|
| `ObjectSpawnRequest` | C→S | `{tempId=number, recordId=string, cellKey=string, x=,y=,z=, rotZ=number, count=number, fromInventory=bool?, state={condition?, charge?, soul?}?, actor=bool?}` — count ≥1 (engine objects not yet placed report count 0; clients clamp). `actor=true` from the SIM PEER names a runtime-spawned NPC/creature (placed with `actor=true`, addressed by `net` in the actor stream); `actor=true` from a HUMAN is a PlaceAtPC its engine declined (backlog 214): not placed, but forwarded to the cell's holder as `QuestSpawn{…, forId}` — refused `reach` when the cell is not visible to the asker or count > 10, `rate` past 10/min per player. `tempId` is 0 for those `stored=true` with `actor=true` (finding 2543): from a closed page's stored tail; it waits for the page's first cell |
| `ObjectSpawnAck` | S→C (requester) | `{tempId=number, netId=number}` |
| `ObjectSpawnRefused` | S→C (requester) | `{tempId=number, ok=false, reason="unowned"\|"contained"\|"cell_full"\|"reach"\|"rate"}` — always sent, so an optimistic drop can be put back |
| `ObjectPlace` | S→C broadcast (cell-scoped visible) | `{netId=number, recordId=string, cellKey=, x=,y=,z=, rotZ=, count=, byId=u16, actor=true?, state={…}?}` |
| `ObjectDelete` | C→S; relayed cell-scoped with `byId` | `{ref|net, cellKey=string}` — tombstoned in the cell doc (2000 tombstones per cell) |
| `ObjectTakeRequest` | C→S | `{ref|net, cellKey=, opId=number, itemId=string?, n=int?}` — `itemId`/`n` (OT3-314, optional) name the record and stack count picked up: advisory, used only by the item-source attributor (a content ref's record is checked against phase-refs.json where it lists the ref and against the content table's `items`; a claim that fails credits nothing; absent = one wildcard use, as for older clients; the server's own `placed` record wins for a net ref). Picking up a loose item is a REQUEST: the client holds its native take until `ObjectTakeResult {opId, ok, reason="unreachable"\|"gone"\|"cell_full"?}`; on ok the relayed `ObjectDelete` (with `byId`) removes it from every other view. Two players activating the same item: one `ok`, one `gone` |
| `ObjectLock` | C→S; relayed cell-scoped with `byId` | `{ref|net, cellKey=, lockLevel=number|nil, hand=true|nil}` (nil = unlocked). OT3-381: `hand=true` on an unlock (a lockpick or key, from the activation window) opens the lock for that character only: stored per character (`CellDoc.unlocked`), sent to them in `WorldCellState.locks` on every entry, never relayed; without `hand` (a script, the peer) an unlock stays shared. `[economy] handUnlocksShared = true` restores the old rule |
| `Confiscated` | C→S (outbox one-shot) | `{ref, cellKey=, items=[{id=recordId, n=int≥1}…≤128]}`, or one stack as `{ref, cellKey=, itemId=recordId, n=int≥1}` — OT3-475: an arrest or a paid fine moved a stolen stack into the prison's `stolen_goods` chest on this engine (MechanicsManager::confiscateStolenItems, noted as `confiscate`). Filed under the character's OWN view of that chest (nobody else sees it; recovered by breaking in). A chest with no row gets an empty seeded one (`origin=[]`). Not reach-checked (the prison is elsewhere), ≤64 messages a minute (finding 1536: a message holds up to 128 stacks, the page sends 100). OT3-574: refused unless the ref is a content `stolen_goods` chest (phase tables `evidence-chests.json`; no table = nothing filed) and the item is in the character's stolen registry (or left it within 2 min); only min(n, what the server's pack holds) is filed, and it is debited from the pack. Not relayed |
| `ObjectTrap` | C→S (outbox one-shot); relayed cell-scoped with `byId` | `{ref|net, cellKey=}` — OT3-366: the trap on a door or container is gone (a probe disarmed it, an activation sprang it; the client's 1 s cell poll sees `types.Lockable.getTrapSpell` go to nil). OT3-1063 (finding 021): the sender's own, as a hand unlock is (OT3-381): persisted as the cell doc's `disarmed[refKey]=[charIds]`, relayed to nobody, replayed to that character only; with `[economy] handUnlocksShared` it is shared as before: the cell doc's `traps[refKey]=true`, relayed once (a repeat is dropped). Both replay as `WorldCellState.traps={refKey=true}` (the shared removals plus the viewer's own; present only when non-empty) and applied with `setTrapSpell(obj, nil)`. No reach gate beyond the cell's visibility. A cell reset forgets it. Trap damage is unchanged: the springing client's engine casts the trap on its own player |
| `ObjectEnabled` | C→S; relayed cell-scoped with `byId` | `{ref|net, cellKey=, enabled=bool}` — a script's Enable/Disable. The ONE object op with no reach gate (scripts toggle far cells: backlog 213/218): a far exterior must be inside the world's bounds, a session may name ≤64 distinct far cells, interiors need no prior visit (#384). A human write within 5 s of the peer's write to the same object is dropped (peer-owned) From a closed page's stored tail (finding 2543): `{key="c:<index>:<contentFile>", cellKey, enabled, script, held?}` within 60 s of the join, and only for a ref of the character's own story (a phase ref) |
| `DoorUsed` | C→S | `{ref, cellKey=}` (OT3-278) — a LOAD (teleport) door was activated (they send no `DoorState`). Explains a same-cell jump in the next 5 s that lands within 256 u of a retail same-cell door destination (`server/src/core/same-cell-doors.json`, from `tools/same-cell-doors.mjs`); in a cell the table does not list, the activation alone explains it (counted `omwmp_refused_total{check="same_cell_door_unlisted"}`). Not relayed |
| `DoorState` | C→S; relayed cell-scoped with `byId` | `{ref, cellKey=, open=bool}` — content refs only; a door used also explains the next same-cell teleport (#361). OT3-272: an open swing of a door locked in the sender's world (their quest's lock fact, or, on a ref `phase-locks.json` lists, the shared row else the content lock, when no quest of theirs unlocked it) is dropped: not stored, relayed to nobody, counted `omwmp_phase_refused_total{event="DoorState"}` |
| `ContainerOpen` | C→S | `{ref|net, cellKey=, contents={{id=,n=},…}|nil, gold=number?}` — first-opener's contents become canonical (leveled-loot roll) and `gold` seeds a merchant purse (restocked with the origin stock every 24 game hours); thereafter server state is truth. A HUMAN first-open is capped: >50 000 gold (in contents or purse) or any non-gold stack >100 is implausible — gold dropped, stacks clamped to 100, noted for moderation |
| `ContainerSeedAsk` | S→holder | `{ref|net, cellKey=}` (OT3-278) — a human's first open of an unseeded container in a cell the peer holds is parked (no `ContainerState` yet) and the holder is asked for its copy; it answers with an ordinary `ContainerOpen` (its contents become canonical) and every parked opener gets `ContainerState`, every `ContainerOpRequest` sent meanwhile is answered after it. No answer within `[economy] containerSeedWaitMs` (2500): the first opener's roll seeds the row (`containerSeedFallback = true`), else the openers stay without state. An older peer ignores the event |
| `ContainerState` | S→C (opener) | `{ref|net, items={{id=,n=},…}, stateSeq=number, gold=number?}` |
| `ContainerNotYours` | S→C (opener) | `{ref|net}` (OT3-2641): the ref is not in the opener's world, so there is no `ContainerState`. On a dead body the window shows nothing; what the body wears is left alone. |
| `ContainerOpRequest` | C→S | `{ref|net, cellKey=, opId=number, op="take"\|"put", itemId=string, n=number}` (OT3-585: `script=true` when the op is the engine's report of a script's AddItem/RemoveItem on that container, objects.lua flushScriptItemOps. The echo of the sender's own REFUSED script claim is answered `ContainerOpResult{ok=false, reason="script_refused"}` with nothing changed, and only a `script` op may be that echo; the client never undoes a `script` op on the pack, it resyncs the cell) or `{…, op="gold", goldDelta=int (|Δ| ≤ 1e6)}` — the merchant purse op (a barter's gold side; the purse never goes below 0). `op="gold"` alone may name the cell the player JUST left (a strider fare is paid one frame after the cell change). Economy fix 1 (`[economy] merchantGoldCheck`, default enforce): a gold op is accepted only from a player in conversation with that merchant (DialogueLock or its 5 s grace, any release); a NEGATIVE delta only right after (≤ 10 s) that player's `BarterDone` for the same ref and by no more than its `gold` (the player's gain); a positive delta paired with a `BarterDone` by no more than the player paid (finding 1692: `fee=true`, the fee of a service window, is never paired with a `BarterDone`; it is held to the gold that left the pack); ≤ 30 gold ops a minute. Refused: `ContainerOpResult{ok=false, reason="refused"}`, nothing changes. With `[economy] merchantPurse = "character"` (default) the purse in `ContainerState.gold` and moved by the op is the character's OWN view (refilled every 24 game hours on world time + their personal rest offset) and no `ContainerUpdate{gold}` is relayed |
| `ContainerOpResult` | S→C (requester) | `{opId=, ok=bool, reason="nostate"\|"gone"\|"locked"\|…?, stateSeq=}` — `nostate` = the container was never opened here; `locked` (OT3-272) = locked in the requester's world by the same rule as `DoorState` (a `ContainerOpen` on it gets no `ContainerState`); `members` (OT3-716) = a put into a guild member stash (stash-chests.json `{id, faction, rank}`) by a character who is not a member of its faction at its rank, or is expelled |
| `BarterDone` | C→S (OT3-314) | `{ref|net, cellKey=, got={{id=,n=},…}, gave={{id=,n=},…}, gold=int}` — sent once when a Barter window closes (a Training/Travel window from the same dialogue keeps the barter's starting pack): what entered and left the player's pack (gold excluded, ≤32 entries a side) and the player's gold delta. Item-source attribution ONLY: nothing is moved. Credits `got` exactly when the ref is a merchant the server holds a purse for (reach-checked like an edit) and goods bought with nothing sold cost gold; otherwise nothing is credited (`omwmp_item_credit_reports_total{kind="barter",result}`). Older clients never send it: the purchase heuristics stand |
| `ContainerUpdate` | S→C broadcast (cell-scoped) | `{ref|net, delta={itemId=, dn=number}, stateSeq=}` |
| `WorldCellState` | S→C (on PlayerCellChange for the cell and its 8 exterior neighbours, + ResyncRequest) | `{cellKey=, placed={…ObjectPlace-shaped…}, deleted={refKeys}, moved={…}, locks={…}, traps={refKey=true}?, doors={…}, containers={refKey={items,stateSeq}}, disabled={refKeys}, enabled={refKeys}, deaths={refKeys}, memberVars={refKey={name=value}}, invDeltas={refKey={recordId=signed count}}?}` — `deaths` are the actors still dead (corpses expire); `raised={refKeys}?` (humans only, finding 2598) are those whose own script was the last to raise them: a body still dead on the page stands up with its script's variables kept; trimmed to the LSER node budget, actors' placed entries kept first. OT3-272: `invDeltas` (humans only, per viewer) is the viewer's world's quest inventory delta on a ref with NO `containers` row; the client adds it to its own content-file copy once per session per object (objects.lua applyInvDeltas). A ref with a row gets the delta laid over its `containers` entry instead, and `gifts={refKey={recordIds}}?` names what of that entry a quest gave (finding 2293: the client dresses an NPC in it) |
| `ResyncRequest` | C→S | `{cellKey=string}` — reach-gated like an edit (#370) |
| `ScriptEffect` | C→S (client and sim peer) | `{ref|net, cellKey=, kind=, args={…}, script=string?}` — OT3-286: what a quest script did to a ref. `kind` additem\|removeitem (`args={item=, count=}`), setdelete (`{deleted=bool}`), lock\|unlock (`{level=}`), kill (`{}`), move (`{x=,y=,z=, rotZ=, destCellKey=?, cellName=?}`; `cellKey` is the cell it LEFT), ai (`{package=travel\|follow\|escort\|wander, target=?, destCellKey=?, x=,y=,z=}`), combat (`{on=bool, target=?}`). `script` = the executing script id, `@dialogue:<speaker>` for a dialogue result. Shape-checked, reach-gated (visible cell or a cell with a doc; the peer anywhere), counted (`omwmp_script_effects_total{kind,result}`) and logged; NOT applied to world state and not relayed. OT3-265: on a ref `phase-refs.json` lists, an attributed effect becomes the causer's fact (setdelete -> disabled, kill -> dead, move -> moved, lock/unlock -> lock, additem/removeitem -> invDelta; ai/combat none), counted in `omwmp_phase_captures_total{kind,result}` From a closed page's stored tail (finding 2543): `key=` in place of `ref`, within 60 s of the join; only for a phase ref, or an order (`args.order=true`), which then waits up to 60 s for the page's first cell |
| `ScriptEffect` (order) | C→S (client only) | OT3-291: the same event with `args.order=true` — a client-class script on a client acted on a peer-owned puppet and the engine did NOT apply it (mwmp `ordersPuppet`: a client, an NPC/creature puppet, a running script of class `client`; never a dialogue result, never with an empty class table). Extra kinds, orders only: aisetting (`{op=set\|mod, setting=fight\|flee\|alarm\|hello, value=}`), cast (`{spell=, target=?}`, no target = the caster), spell (`{spell=, added=bool}`), stat (`{op=set\|mod\|modcurrent, stat=health\|magicka\|fatigue, value=}`, never lethal: SetHealth ≤ 0 stays a `kill`), resurrect (`{}`); ai adds `range=?` (wander) and `duration=?`. Handled by `core/scriptorders.ts` (below) |
| `ScriptOrder` | S→holder | `{ref|net, cellKey=, kind=, args={…}, by=playerId, script=?}` — OT3-291: an admitted order, sent to the cell's holder only; `by` is always the reporting player (the sender's own id) and "player" in `args.target` means that player's avatar. The peer (`scripts/mp/scriptorders.lua`) applies it to its actor: ai travel / follow·escort of the player / combat with the player through the `MP_ActorAI` receiving half the dialogue claims use; NPC targets by record id (nearest active actor); wander, stopcombat (that player only), aisetting, stat (health floored at 1), spell via the actor's companion.lua (`MP_ScriptOrderSelf`); cast via `mp.castSpell`; resurrect via `mp.resurrect` |
| `ScriptOrderRefused` | S→C (the reporter) | `{ref|net, cellKey=, kind=, why=follower_owned\|follower_cap}` — OT3-291: a scripted AiFollow/AiEscort on an actor another character already has (the recruit's one-owner rule, OT3-119). OT3-278: also sent (`kind='ai'`, `why=follower_owned\|escort_capped`) for a DIALOGUE follow claim (`ActorAI follow`) on an NPC another character owns when no private copy (escort fork) could be made; the client drops its local Follow/Escort package, the player gets a server chat line, and another one when the NPC is free. A phase-relevant NPC forks for the second character instead (no refusal) |
| `ObjectPose` | sim peer→S→C (the cell's viewers) | `{ref|net, cellKey=, x=,y=,z=, rotX=,rotY=,rotZ=, script=?, t=?}` — `t`: seconds the script took over it, so viewers turn their copy in that time (finding 731; not in a replay). OT3-307: the pose a WORLD-class script left a non-actor object at on the peer (Rotate / SetAngle / SetPos / SetAtStart / Move / MoveWorld; bardoor's counter gate), sent once the object has stood still 0.3 s, or every 2 s while a script never lets it rest (`scripts/mp/scriptfx.lua`), never once a frame. Radians, the ESM pose's three angles (client: `rotateX * rotateY * rotateZ` in Lua). Only the cell's holder may send it; relayed to the cell's viewers in whose phase the ref is, and kept in memory per (cell, ref) for the current holder epoch so a later entrant gets it right after its `WorldCellState`. Not persisted (the peer's script locals reset with its run) |
| `ScriptSound` | sim peer→S→C | `{mode=once\|loop\|stop, ref|net, cellKey=, sound=, volume=0..4, pitch=0.1..4}` — OT3-307: a world script's PlaySound3D(VP) / PlayLoopSound3D(VP) / StopSound on an object, played on every viewer's copy (`core.sound.playSound3d`); a loop is relayed once per holder epoch, kept and replayed to entrants until its `stop`. `{mode=2d, sound=, volume=, pitch=, by=}`: a PlaySound(VP) with no object, sent to the causing player only (`by` mapped like the causer, below). Holder only (object modes), 20/s per cell burst 40, `omwmp_script_fx_total{event,result}` |
| `ScriptMessage` | sim peer→S→C (the causer) | `{text=≤512, by=playerId, cellKey=?, script=?}` → `{text=}` — OT3-307: a world script's MessageBox without buttons ("This door is blocked."), shown to the player whose action ran the script (a forwarded activation, an avatar's kill) through the player script's `ui.showMessage`. No `by` (or a player who left): shown to nobody, counted `unattributed` |

**Script orders (OT3-291).** Admission (`core/scriptorders.ts`, counted in
`omwmp_script_orders_total{kind,result}`): a human only (`peer`), a known kind (`unknown`), the
reporter sees the cell (`out_of_reach`), the cell has a holder other than the reporter
(`no_holder`/`own_holder`), the ref is in the reporter's phase (`absent_in_phase`, OT3-267), the
target is not a player body (`target`: a `Generated:` record; a cast only at the player or
itself), arguments in bounds (`bounds`: AiTravel within two cells of the actor's cell, wander
range ≤ 10000), the same order from the same character within 10 s (`duplicate`) or an order
that does not name the player and that anyone sent within 10 s (`idempotent`: two copies send an
NPC to one spot → one walk), 6 a minute per character per ref per kind and 60 a minute per
character (`rate`). AiFollow/AiEscort `player` goes through the follower-claim arbitration
(`followedBy`, stored and replayed like a recruit): the first character wins, the next is
refused (`follower_owned`) and told. The client sends one order per 10 s per (kind, ref, args)
however often the script re-issues it (objects.lua `orderRepeated`; relative Mod* orders always
pass and are summed while queued). Without the class table nothing is flagged, so behaviour is
unchanged.

Which script effects on a ref other than the player are what (retail Morrowind + Tribunal +
Bloodmoon, the 886 client-class scripts; lines / scripts, from `build-phase-tables.sh` and a
line scan of the script text; local scripts' implicit target counted as the attached ref):

| class | commands (client-class lines / scripts) | handling |
|---|---|---|
| FACT (OT3-266/capture, not orders) | Disable 595/329, Enable 426/267, Activate 128/103, AddItem 54/17, RemoveItem 9/5, PlaceItem 32/21, PlaceAtPC 11/8, PlaceAtMe 6/2, Lock 17/17, Unlock 17/17, PositionCell 16/10, Position 4/4, SetPos 7/5, MoveWorld 6/4, Move 2/2, SetAtStart 3/3, SetAngle 2/1, Rotate 9/6, SetDelete 3/3, Drop 6/3, SetScale 12/6, SetHealth 0 (kill) | per-character world facts, phase capture; `kill` = lethal SetHealth/ModHealth |
| ORDER, applied by the holder, NOT on the puppet | StartCombat 145/75, StopCombat 74/33, AiWander 95/61, AiTravel 67/18, AiFollow 19/15, AiEscort 5/4, (AiFollowCell/AiEscortCell 0), Cast 112/45, ExplodeSpell 1/1, SetHealth 27/18 + ModHealth 24/13 (non-lethal), SetFatigue 6/5, ModFatigue 7/4, ModCurrentFatigue 1/1, SetMagicka 3/2, ModMagicka 3/2, Resurrect 14/8 | `ScriptOrder`; StartCombat targets: player 95, NPCs ~40 (story-licence checked on the peer); Cast targets: player 111, other 2 (refused) |
| ORDER, applied on the puppet AND by the holder | SetFight 177/63, SetHello 72/29, SetFlee 10/5, SetAlarm 7/4, ModFight 1/1, AddSpell 102/15, RemoveSpell 53/7 | `ScriptOrder`; kept locally so the same script reads its own write back |
| ORDER, not reported yet (gap) | ModResist* / Mod/Set attributes and skills on an NPC (~70 lines in 6 scripts: ModResistParalysis 12, ModResistPoison 12, ModResistMagicka/Fire/Frost 6 each, ModStrength 5, ModSpeed 5, Set*/Mod* skills 1 each), AiActivate 0, Face 0, ForceSneak/ClearForceSneak 31/4 on an NPC, BecomeWerewolf 14/11 (on the player in practice), Fall 3/1 | applied to the puppet only, as before the class table (the holder's copy keeps its record values) |
| LOCAL: the caller's character or screen | MessageBox 320, Journal 448, AddTopic 57, ForceGreeting 128/93 (opens THIS player's dialogue), Say 141/56 (a line to this player; heard locally, the peer is headless), PlaySound/StopSound 86, PlaySound3D(VP)/PlayLoopSound3D(VP) 25/18, PlayGroup 19/11, LoopGroup 2/2, PlayBink, Fade*, ShowMap, ShowRestMenu, Enable/Disable*Menu, Enable/DisablePlayerControls/Fighting/Magic/Jumping, Wakeuppc, ModDisposition 8/7, SetDisposition 26/13 (per character, OT3-155), PCRaiseRank/PCJoinFaction/ModPCFacRep/RaiseRank/PCClearExpelled, ModRegion 11 / ChangeWeather 10 (OT3-83), StopScript/StartScript | unchanged; ForceGreeting still takes the dialogue lock when the window opens |

`ObjectMove` (`{ref|net, cellKey=, x=,y=,z=, rotZ=}`, relayed with `byId`) is still accepted
and relayed by the server, but **no client sends it** (#203: scripted movers are per-engine);
it is not part of the contract until a holder-authoritative sender exists. Every object op
except `ObjectEnabled` is REACH-gated: the sender's cell must be visible to `cellKey` (the sim
peer is exempt), a spawned/moved object must be within reach of the sender's last pose, and
an actor the holder streams is not an object (#364: a take/delete/move of one is refused and
noted).

**Drop conservation (`ObjectSpawnRequest`).** `fromInventory=true` marks a request as a DROP
rather than a placement — scripts and tools legitimately place objects nobody carries, so
without the flag conservation cannot be enforced at all. When `[economy] refuseUnownedDrops`
is on, a drop of more than the sender is known to hold is refused (no ack, no placement);
otherwise it is counted (`omwmp_unowned_drops_total`) and fed to moderation.

"Known to hold" is the last `PlayerInventory` snapshot **plus** anything credited by
`PlayerItemAcquired` since, **minus** whatever those credits have already been spent on. Both
halves of that bookkeeping matter: a snapshot is only sent when the inventory CHANGES, and
acquire-then-drop leaves it unchanged — so without spending the credit at the point of use it
is never superseded, and one pickup funds an unlimited supply of drops.

That sum is the point. Judged on the snapshot alone the server's picture is up to 2 s stale, and
a player who picks something up and drops it immediately — ordinary play — is indistinguishable
from one dropping an item they never had. Enforcement was built on the stale picture once and
had to be backed out. Clients MUST report acquisitions for
enforcement to be safe to enable; a client that does not will have legitimate drops refused.

Semantics: the server persists per-cell delta docs (`world/cells/<cellKey>.json`) and is
the serialization point — ops are applied in server-arrival order and rebroadcast with
`stateSeq`/order intact. Containers are transactional at the server (conservation-checked;
losing racer gets `ok=false, reason="gone"`); clients may apply optimistically and MUST
reconcile to `ContainerState`/`ContainerUpdate` on reject. `refKey` string form for doc
maps: `"c:<index>:<contentFile>"` for content refs, `"n:<netId>"` for spawned.

## Actor authority & sync (M4)

The server assigns each cell a single **authority holder** — the client that simulates that
cell's NPCs/creatures. Others render them as puppets driven off the wire. NPCs/creatures are
content-file objects, addressed by RefNum userdata (`ref`), exactly like M3 content objects.

**Authority protocol** — server state `Map<cellKey, {holderId, epoch:u32, lastSnapshot}>`:

| name | dir | body |
|---|---|---|
| `ActorAuthorityGrant` | S→C | `{cellKey=string, epoch=u32, snapshot={actors={ {ref|net, x,y,z,rotZ, hp={c,b},mp,ft, dead=bool, disp=number?, ai={fight?,flee?,alarm?,hello?}?, travel={x,y,z}?, fx={{id,effects,mags?,elapsed}}?}, … }}}` — apply the snapshot (the holder's last `ActorSnapshot`; `disp` = persuaded base disposition; OT3-278: `ai` = AI settings a script changed from what the engine loaded, `travel` = a script-given destination not reached yet, `fx` = ≤8 timed effects with >5 s left, re-added with `elapsed`), THEN begin simulating. All three are absent for an untouched actor; the server stores them opaquely |
| `ActorAuthorityRevoke` | S→C | `{cellKey=string, epoch=u32}` — stop simulating; re-attach puppets to those actors |
| `ActorAuthorityInfo` | S→C | `{cellKey=string, holderId=u16, epoch=u32}` — sent to a non-holder entering a claimed cell, and re-sent to every remaining non-holder whenever the epoch changes (handoff), so all occupants always know the live epoch |

- Claim: first client to `PlayerCellChange` into a cell with no holder gets `Grant` (epoch++).
  Contested entry: server is the single serialization point, first processed wins; the loser
  gets `ActorAuthorityInfo`. Clients MUST NOT self-start actor simulation without a Grant.
- Handoff on holder leave/disconnect: longest-present remaining occupant gets `Grant` +
  `lastSnapshot` (epoch++); empty cell → snapshot folds into the cell doc `actorOverrides`
  and is handed to the next claimant.

**Actor state** — every `Actor*` message carries `(cellKey, epoch)` and addresses the actor as
`{ref=RefNum}` or `{net=netId}` (a runtime actor the holder named through
`ObjectSpawnRequest{actor=true}`); the server drops any whose epoch ≠ the current cell epoch
(kills the handoff race). Only the holder may send — with the four non-holder CLAIMS below.

| name | dir | body / layout |
|---|---|---|
| `ActorMoveBatch` | holder→S→C (binary `0x0200`) | `[u32 epoch][u8 count]` + count × (`8-byte ref` + 20-byte pose, same pose layout as PlayerMove, sample-time stamped by the peer); server infers cell from the holder, validates epoch, relays the bytes cell-scoped untouched. The client decodes a stamp as `st` (ms mod 65536) on each `MP_ActorMoveBatch` entry, and puppets interpolate on it |
| `ActorStatsDynamic` | holder→S→C | `{cellKey, epoch, ref, hp={c,b}, mp={c,b}, ft={c,b}, hit?={x,y,z,by?}, was?, kd?, pn?, arm?, blk?}`. `hit` = where the blow of this report landed and the record id of what an NPC struck with; `was` = what an NPC last wounded it with (findings 633, 639); `kd` = true: the blow threw it down (finding 1977); `pn` = true: a punch landed, fatigue only (finding 1979); `arm` = the sound of the armour a blow met (finding 2100); `blk` = the sound of the shield that stopped one (finding 1978) |
| `ActorEquip` | holder→S→C | `{cellKey, epoch, ref, slots={[n]=recordId,…}}` |
| `ActorAI` | holder→S→C | `{cellKey, epoch, ref|net, combat=u16|false}` — who the actor now fights (a player id) or that it stopped; puppets mirror the state so vanilla's own checks (no rest with an enemy on you) read true. `again=true` (finding 536): a fight already running, said once more because a player came into sight of it; a puppet that has it changes nothing. `{…, travel={x,y,z}}` — the holder's own scripted travel. There is no `pkg=` package hint. OT3-577: a non-holder's claim (`travel`, `combat`+`crime`/`pursue`, `position`, `follow`/`escort`) is forwarded with only its address (`ref|net, cellKey, epoch, vphase`) and the fields its branch checked; `hold` (the server's dialogue park) and `done` are never taken from a client |
| `ActorProjectile` | sim peer→S→C | `{cellKey, epoch, ref|net, kind=arrow\|bolt\|thrown\|magic, recordId\|spellId=, from={x,y,z}, dir={x,y,z}, speed=}` (finding 537): a shot or spell bolt an NPC or creature loosed. The body is rebuilt and bounded as `CombatProjectile`'s; a viewer flies a cosmetic copy from its puppet, which never hits anything |
| `ActorCast` | sim peer→S→C | `{cellKey, epoch, ref|net, spellId=}` (finding 538): the spell an NPC or creature starts; its puppet shows the gesture, the cast sound and the casting glow, as for a friend's `CombatCast` |
| `ActorFlash` | sim peer→S→C | `{cellKey, epoch, ref|net, fx={effect id, … ≤8}, k?, t=server ms}` (OT3-3667, `core/bodyflash.ts`): what a spell (or a weapon that casts when it strikes) shows on the NPC's or creature's body it landed on: each effect's light and sound, once. `k`: `strike` of such a weapon; `catch` (OT3-3668) when a soul goes into a gem, `absorb` and `reflect` (OT3-3607) when the body takes the spell in or throws it back, all three without `fx`; `back` when a spell thrown back lands on its caster. The peer also says `by` (the player who cast or struck), `own` (their page drew it as they cast) and the place `x,y,z`; the server uses them and strips them. To whoever stands within 7,168 units, in the body's phase; not to `by` when `own`. ≤12/s per body, ≤30/s per watcher (own blows always pass). A page drops one older than 1 s. An older page has no handler for it; `SessionWelcome.flags.flashes` tells a newer page that it comes, and that page then no longer draws a blade's flash by its own dice |
| `AvatarFlash` / `PlayerFlash` | sim peer→S / S→C | the same on a player's body: `{pid, fx, k?, t}`; never to that player (`SelfActiveSpells` shows it to them), except `absorb`, `reflect` and `back` |
| `ActorEffects` | holder→S→C | `{cellKey, epoch, ref|net, add={{id, effects}, …}, remove={{id}, …}}` — the magic that SHOWS on an NPC (invisibility, chameleon, paralyze, levitate…), diffed by instance (#296); puppets add/remove the same active effects |
| `ActorDisposition` | holder→S→C, and dialogue-holder→S→C | `{cellKey, epoch, ref|net, disposition=0..100, ai={fight=,flee=,alarm=}?, cm={fh=0..4, att=bool, al=bool, alp=[playerId]?}?, ap={t=-1..32, tr=recordId?, tp=playerId?, w=true?}?}` — `ap` (OT3-356, holder only, NPCs: the beat needs a disposition): the holder's current AI package type (`AiPackageTypeId`, -1 none) and combat target (an NPC's record id, or an avatar's player id); a client writes it onto its puppet (`mp.setPuppetAiState`, the target as `"player"` when it is its own avatar) so a client-run escort script's GetCurrentAIPackage / GetTarget read the holder's; bounded by the server and stripped from a talker; for an actor a character has recruited (a shared follower), every other viewer gets `t=-1` in place of follow (3) / escort (2), and the holder's `ActorAI {done=true}` reaches the owner only (OT3-530: a bystander's copy of the escort script must not see the escort arrive). `w` (finding 1233): it follows or escorts a player, and its body stops no player; every viewer gets it, and it names nobody. `cm` (OT3-505, holder only, change-only like `ai`; stripped from a talker's body, bounded by the server) is the actor's combat memory on the holder's engine (friendly hits, attacked, alarmed): a client writes it onto its copy (`mp.setCombatMemory`) so the dialogue filters FriendHit / Attacked / Alarmed match. `alp` (OT3-1063 finding 015, up to 32 player ids): the players the witness is alarmed ABOUT (the engine's per-character crime book plus the crime fights and chases clients claimed); a client sets Alarmed only when its own id is in it (vanilla's Alarmed is about the one player: a guard chasing A greeted B with the arrest), and keeps `al` when `alp` is absent (an older holder); absent from an engine without `mp.combatMemory`, ignored by a client without `mp.setCombatMemory`. from the holder, `disposition` is the SHARED BASE (record + world scripts); a client keeps its own character's modifier on top (OT3-278). From a talker, `disposition` is their absolute value and `mod=-100..100` (optional, newer clients) their modifier over the base (OT3-446: clamped to within 50 + 40 per second of conversation of the character's stored modifier when the conversation began, 0 when none, logged `actor.disposition_bounded`): stored on the character (`dispositions[ref]={cellKey,d,m}`), never relayed. On entering a cell the server replays `{disposition=d, own=d, personal=m?}` to that character (older clients overwrite with `disposition`; newer ones add `personal`, or derive it from `own`). `heard=true` (finding 2660): said because of a blow of the character's own, which left after the end of any talk before it; the client takes it at once, where it leaves any other word about a standing alone for 3 s after a talk (finding 1703). S→holder only: `{personalFor=playerId, personal=m}` — that character's modifier, for the holder's AI about that avatar (the peer engine adds it toward that avatar: `mp.setPersonalDisposition`, finding 564). Sent when the character enters the cell and again when the holder reports the NPC. `personal/personalFor/own/mod` from a holder are stripped. `ai` (#229) is the Fight/Flee/Alarm a result script wrote; every value is clamped 0..100 on both paths (#401). From a talker, a RAISED `fight`/`alarm` (above the holder's last value, or none known) is not relayed under `[sharing] talkerAiRaise = "private"` (default, OT3-278): a taunt reaches the holder only as that talker's `ActorAI combat` claim |
| `ActorCellChange` | holder→S→C (BOTH cells) | `{cellKey, epoch, ref|net, toCellKey=string, x,y,z, led?=true}` — the actor walked through a door (`led`: under somebody's Command spell; it is taken home once they are gone, finding 2422); relayed to the cell it left and the cell it entered, and a follow claim moves with it |
| `ActorHandoff` | S→old holder | `{ref|net, cellKey, holderId}` — OT3-204: the actor's ActorCellChange took it into a cell ANOTHER peer holds (a region border). The old holder puppets its own copy (AI off) and never streams it while it stays handed off; the new holder already got the ActorCellChange and, if the actor was fighting a player, an `ActorAI {combat}` for its new cell |
| `AvatarCanonical` | S→region peer | `{off: playerId[]}` — OT3-500, 2+ regions only: the players whose avatar this peer drives (its ring reaches them, `peersNear`) WITHOUT owning their cell. Full list, sent on change. avatars.lua passes it to each body as `mpAvatarPolicy.border` |
| `AvatarBorderHit` | region peer→S | `{id, damage{health?,fatigue?,magicka?}, strength, sourceType, hitPos?, ammoId?, by=playerId?}` — OT3-500: a blow landed on a non-canonical avatar, cancelled there. Accepted only from a peer near the player that is not the canonical one, damage under `maxHitDamage`; forwarded to the canonical peer as `CombatHit {target={playerId}, border=true}` with `attackerId` = `by` when it names an in-world player other than the victim (OT3-552: the striker, an avatar or summon of theirs), else the sending peer, which applies it and never sends it on. Counted in `omwmp_combat_border_routed_total` |
| `SimPrepare` | S→cluster peer | `{cells: cellKey[]}` — OT3-501, `[simPeer.cluster]` only: this peer is about to be granted these cells (a cluster handover; they ride in its `SimAnchors` from this pass). actors.lua reports them back in `CellsLoaded` once each has an active actor; the server waits at most `loadTimeoutMs` |
| `CellsLoaded` | cluster peer→S | `{cells: cellKey[]}` — OT3-501: the cells of a pending `SimPrepare` that are loaded here (each reported once). System peers only; counted toward the handover in flight, ignored otherwise |
| `SimFreeze` | S→cluster peer | `{cells: cellKey[]}` — OT3-501: these held cells are about to move to another peer; send an `ActorSnapshot` of each now (the periodic one may be 5 s old). The grant follows when every snapshot is stored or after `snapshotTimeoutMs`; the new holder is entered before this peer leaves, so the cell goes straight to it (`ActorAuthorityRevoke` here, `ActorAuthorityGrant` there, epoch + 1) |
| (relay) | S→peer | OT3-500: a holder's `ActorMoveBatch` also goes to every OTHER system peer that hears the cell (holds it or a cell next to it), never strided or culled: that peer puppets its copy of the border actors on the first pose instead of running their AI |
| `ActorDeath` | holder→S→C | `{cellKey, epoch, ref|net, killerPlayerId=u16?, deathNo=number, killedRecordId=string?, respawns=true?, hitters=u16[]?, x/y/z/rotZ=number?}` — `x/y/z/rotZ` (finding 1140): where it fell; the killers of a private fight find the body there on their return. `home={x,y,z}?` (finding 1145): the actor's own place, where it will rise. `hitters` (sim peer only, else ignored; at most 32): every player whose avatar, summon or follower landed a blow on it in the last 30 s, counted as a fighter for kill credit (killeffects.ts, `[sharing] killEffectCheck`). Server dedups by (ref, deathNo), persists the death (only levelled `net` spawns and `respawns`-flagged records expire, after 72 game hours; other content NPCs stay dead), bumps the kill tally for EVERY death naming a record (vanilla `GetDeadCount` counts all causes); a corpse follows nobody. Under `[economy] noDrop` a unique NPC's corpse is stripped for everyone: `ActorStripLoot {ref|net, cellKey, reason="unique", keep={id,…}?}` S→C cell-wide; `keep` (OT3-278) names the quest item ids the strip leaves on the body (an older client strips everything, as before) and the canonical corpse keeps them too. An expired death also drops its corpse loot row (OT3-278) |
| `ActorOnDeath` | S→C | `{ref\|net, cellKey}` (OT3-292) — sent once per death (after `ActorDeath` dedup) to each witness the death belongs to (OT3-292 `deathOwners`: a fighter -- the killer, its combat target, an assist, the player whose avatar/summon/follower the peer names in `hitters` -- or a party member sharing a fighter's kill; every witness when no human fought it), never to a bystander, only when the script-class table is shipped. The engine lets a CLIENT-class local script read OnDeath only with this grant (`mp.grantOnDeath`; consumed once, expires after 60 s); a client without it never sees OnDeath for that script |
| `PeerMurder` | sim peer→S | `{ref, cellKey, by=playerId}` (OT3-451) — an avatar murdered that content actor on the peer (reportCrime OT_Murder, `mp.takeMurders`). Peer only; dropped from a human. `by` names the murderer (causer.ts); unattributed ones are logged `quest.onmurder_unattributed` and granted to nobody |
| `PeerResentment` | sim peer→S | `{ref, cellKey, by=playerId, change=-100..-1}` (finding 2660) — an avatar struck that content actor (reportCrime OT_Assault, `mp.takeResentments`; a private copy as its original), who thinks that much less of it for good. Peer only; dropped from a human. Added to the character's modifier (`dispositions[ref]`), told to the holder as `personalFor` and to the character as `ActorDisposition{personal, heard=true}` |
| `ActorOnMurder` | S→C | `{ref, cellKey}` (OT3-451) — to the murderer's client only (`quest.onmurder_grant`). The engine stores the grant (`mp.grantOnMurder`) and OnMurder on that ref reads 1 once (mwscript OpOnMurder); a client without it never sees OnMurder, because the murdered flag is set only on the peer's copy |
| `PeerKnockout` | sim peer→S | `{ref\|net, cellKey, vphase?, hitters=u16[]?, recordId?}` (OT3-451) — an actor the peer simulates was knocked out (the frame OnKnockout reads 1 there; `mp.takeKnockouts`); a fork's variant as its original plus `vphase`. Peer only; ignored while the script-class table is off; the same ref+phase within 3 s grants once |
| `ActorOnKnockout` | S→C | `{ref\|net, cellKey}` (OT3-451) — to the witnesses a `PeerKnockout` belongs to (`deathOwners`, as for `ActorOnDeath`: the fighters in `hitters`, the fights the server saw, a party member sharing them; every witness when no human fought it), logged `quest.onknockout_grant`. A CLIENT-class local script on a client reads OnKnockout only from this grant (`mp.grantOnKnockout`, read once within 5 s), never from its puppet's knockdown |
| `ActorHitBy` | sim peer→S | `{ref\|net, cellKey, vphase?, by=u16}` (finding 860) — player `by` (an avatar, its summon or follower) landed a blow on any actor the peer simulates (`actors.lua reportBlow`): the first at once, then every 5 s per player and actor; a private copy as its original plus `vphase`. Only the cell's holder; a `by` that is not an online human is ignored. The server keeps the blows of the last `killAssistSeconds` by character (`core/blows.ts`; the time a cell has no holder is not counted) and joins them to the `hitters` of `ActorDeath` and `PeerKnockout`, so a peer that died or handed the actor over does not take the credit along |
| `ActorFought` | sim peer→S | `{ref\|net, cellKey, vphase?, by=u16}` (OT3-715) — player `by` (an avatar, its summon or follower) landed a blow on a scripted actor the peer simulates (`actors.lua noteHitBy`), once a minute per player and actor; a fork's variant as its original plus `vphase`. Peer only; a `by` that is not an online human is ignored. A relayed spell hit (`combat.ts actorHit`) counts the same way |
| `ForcedGreeting` | S→C | `{ref\|net, cellKey, vphase?, mine}` (OT3-715) — to every human who sees the cell (in the actor's phase) when an actor's fighters change, and again after its cell state on arrival (`quests.ts replayForcedGreetings`): `mine` = this character fought it (`core/greetowners.ts`, remembered 6 h after the last blow). `mine=false` blocks the actor's mwscript ForceGreeting in this engine (`mp.blockForcedGreeting`, OpForceGreeting), so a bystander's copy of a yield script never opens the beaten actor's greeting; `mine=true` lifts it. Logged `quest.forced_greeting_owners` |
| `ScriptDisposition` | C→S (outbox) | `{ref, cellKey, mod=-100..100, script?}` (OT3-451) — a CLIENT-class script on this client changed a puppet NPC's disposition outside dialogue (ScriptNote `disposition`, SetDisposition / ModDisposition). `mod` is the character's new modifier over the shared base: stored on the character exactly like a persuasion's (`dispositions[ref]`, replayed on entering the cell as `personal`, told to the holder as `personalFor`). Content refs in a cell the player sees only; at most 20 per character per minute (`quest.dropped` why=rate); logged `actor.script_disposition` |
| `ActorRevive` | holder→S→C | `{cellKey, epoch, ref|net}` — `ActorDeath`'s inverse (#293): the doc forgets the death, then it relays |
| `ActorSnapshot` | holder→S (5 s + on death/combat-start) | `{cellKey, epoch, actors={{ref|net, x,y,z,rotZ, hp,mp,ft, dead, disp?, ai?, travel?, fx?}, …}, copies={{ref, vphase, x,y,z,rotZ, ai?, disp?, fx?}, …}?}` (OT3-278 deltas: see `ActorAuthorityGrant`; `copies`, finding 864: the private copies standing in the cell, back in the `variants` rows of the peer's next `WorldCellState` as `pose`, `ai`, `disp`, `fx`, with `fight` = the player it last fought, false = nobody) — server stores as `lastSnapshot` for handoff/dormancy |
| `ActorSay` | holder→S→C | `{cellKey, epoch, ref|net, file, text?, voice=true?}` — a line the holder's engine spoke to nobody: a scripted Say, or (OT3-278, `voice=true`) the combat voice its AI picked for an NPC (Attack/Hit/Flee; at most one per actor per 2 s on the peer -- a `CrimeShout` line excepted --, never a player's avatar). Sound file ≤ 128, subtitle ≤ 256; system holder only, relayed to the cell's viewers, who play it on the puppet; a viewer that has seen a `voice` line stops rolling its own combat voices for that NPC (no double shout). OT3-510: `about=playerId?` on a peer "Thief!" line (`CrimeShout`) names the thief, whose own client skips it (its engine already played its witness's shout). OT3-720: a fork's copy speaks as its original plus `vphase` (as do its `ActorAI` `done`/`travel` and its `ActorDisposition` beat, whose `disposition`/`ai` ride only while a script made them differ from the original's); relayed to that phase only, without `vphase`, never as the original's shared base |
| `CrimeShout` | S→peer | `{byId, cellKey, kind}` (OT3-510) — a theft raise the thief's own `CrimeUpdate` made, tagged `kind='theft'`, `'pickpocket'` or `'trespass'` (with the raise or on a same-figure re-send ≤ 3 s after it), one per raise and per 3 s per player, `[rules] thiefShout` (default on). The peer's nearest live NPC to that avatar (≤ fAlarmRadius, in a cell it holds) says `thief`, or for `trespass` the nearest who reports crimes (Alarm 100) `intruder`; the line its engine picks comes back as `ActorSay{voice=true, about=byId}` |
| `ActorForkRequest` | holder→S | `{cellKey, ref, playerId, recordId?, hp={c,b}?, allyOf=<RefNum>?}` — OT3-269: the holding peer withheld a player's blow on an original quest actor and asks the server to fork a private copy (phase/fork.ts); only the cell's holder, dropped otherwise. OT3-553: with `allyOf`, `ref` sides with that victim (follows/escorts it, or is followed by it) and joins the player's running fork of it (never starts one; no blow replayed) |
| `WorldKillCount` | S→C broadcast | `{refId=string, count=number, ref\|net?, vphase?}` — shared kill tally (quest-critical `GetDeadCount`); with a death it names the body the count holds, whose fall then adds none (finding 1465; `vphase` to the holder only); replayed in full at join, without a body |
| `KillNotCounted` | S→C | `{ref\|net}` — a death this player sees and that is not theirs: their tally stays (finding 1465) |

**The four non-holder claims** (all `ActorAI`, all from a HUMAN standing in or beside the cell,
each `epoch` present but unchecked). Dialogue runs on the talking player's client — never the
holder on a peer-simulated world — so the facts a conversation produces are admitted from the
player the server let talk to that NPC: the live `DialogueLock` holder, or whoever held it in
the last 5 s.

| claim | body | gate | delivery |
|---|---|---|---|
| follow / escort | `{cellKey, epoch, ref|net, follow=<own id>|nil, escort={x,y,z,duration}?}` | `follow` must be the sender's own id (`mine=true`, finding 1442: read as the sender's id whatever it names; sent through the outbox, and a talk the last session was in when its line died still counts, once) (nil = dismissed, only by the followed player); a NEW claim needs the conversation; ≤8 followers per player | stored on the cell doc (`follows`, survives peer and world restarts, rebinds to the character's next session), relayed cell-wide; replayed to whoever next holds the cell as `ActorAI{…, epoch=0, follow, escort?}` |
| travel | `{…, travel={x,y,z}}` (AITravel dialogue result) | the conversation | relayed cell-wide |
| combat | `{…, combat=<own id>}` (a taunt, resisting arrest) | the conversation; about the sender only | relayed cell-wide; the holder starts the real fight |
| position | `{…, position={cell=string?, x,y,z}}` (PositionCell from a player-gated script, backlog 216) | NOT dialogue-gated; ≤5/min per player, coordinates in-world | sent to the HOLDER only, who teleports the real actor; with no holder the client's own move stands |

Client contract: non-holders attach `puppet.lua` to the real cell actors (`addScript` +
`enableAI(false)`) and drive them from `ActorMoveBatch`/stats/death — the SAME puppet path
as remote players, keyed by ref instead of playerId. On `Grant`, detach those puppets,
apply the snapshot, re-enable AI, and simulate. On `Revoke`/handoff, reverse it. Death is
authoritative from the holder; non-holders converge via the 5 s snapshot + stats stream.

### Phase-tagged actor batches (OT3-267)

A phased cell (one whose peer copy holds several phases side by side, `WorldCellState.phaseRefs`)
streams the actors that differ between phases only to the viewers whose phase contains them.

- **`ActorPhaseSets` (S→peer, event).** `{cellKey, sets={["k1+k2"]=id, …}}`: every distinct tag
  list of the cell's `phaseRefs` (phase keys sorted, joined with `+`; `base` is the base phase)
  and the small id (1..255) the server gave it. Sent right after each `WorldCellState` /
  `CellSnapshotReplace` the peer gets for a phased cell, and once with `sets={}` when the cell
  stops being phased. Never sent for a cell that was never phased. Ids are stable while the
  cell stays phased (a set keeps its id; a new set takes the next; ids are not reused until
  all 255 are spent, then the cell restarts at 1).
- **`ActorPhaseSetsApplied` (peer→S, event, OT3-829).** `{cellKey, gen}`: the peer's echo of
  `ActorPhaseSets.gen` (a server-wide counter on every `ActorPhaseSets`), sent once it has
  handled that event and the cell state before it. A viewer whose non-base phase key for the
  cell the holder has not acknowledged yet gets none of the cell's actor batches (counted as
  `phaseWait` in `actor.relay_stats`): what the peer streamed before was simulated without that
  phase. A peer that never echoes is trusted after 2 s (`phase.peer_ack_timeout`). A new
  holder for the cell starts with nothing acknowledged. `ActorPhaseSets` may now also be sent
  with `sets={}` for a never-phased cell when only the gen needs echoing.
- **Tagged `0x0200` (peer→S).** Same layout; the tag-set id rides in the HIGH BYTE of the
  epoch: `epoch' = epoch + id × 2^24`. The peer (actors.lua) sends its untagged actors in the
  ordinary batch and each tagged actor in the batch of its set. A tagged actor whose set has
  no id yet is not sent at all (never as untagged); a cell whose epoch is ≥ 2^24 holds its
  tagged actors back. A high byte of 0 is today's batch, so an old peer is untagged. The
  server reads a high byte only when the full value names no live epoch but its low 24 bits
  do, so a real epoch ≥ 2^24 still works untagged.
- **A tagged actor out of its tag home (OT3-1165).** A content ref is tagged by the phase view
  of the cell that places it (its tag home); the tags stay on the body wherever it walks. The
  peer streams such an actor in its tag home's batch (home epoch, home set id) while it stands
  in an exterior next to the home and the peer holds both; anywhere else it is held back. It is
  never sent untagged from a cell whose sets do not name it (an NPC that wandered over the
  border reached every phase that way), nor before the home's sets arrive.
- **Relay.** An untagged batch goes to everyone near the cell, exactly as before. A tagged one
  goes only to near recipients whose phase key FOR THE STREAMED CELL (a player in a
  neighbouring cell has one too) is in the set, plus near system peers; the same LOD stride
  and `actorCullRadius` apply. Clients never see the tag: the server rewrites the epoch to
  the plain value before relaying. An id the server never gave out for the cell is dropped
  (`omwmp_actor_batch_rejected_total{reason="unknown_tag_set"}`).
- **Discrete actor events** (`ActorStatsDynamic/Equip/AI/Disposition/CellChange/Effects/Say`,
  `ActorDeath`, `ActorRevive`, `ActorStripLoot`) are not relayed to a viewer whose phase lacks
  the actor (judged in the actor's own cell; `ActorCellChange` to the destination too; OT3-1165:
  a ref some cell's `phaseRefs` tags is judged in THAT cell, with the viewer's key for it,
  whichever cell the event names).
  `WorldKillCount` and kill credit (`onKill` witnesses) go only to in-phase humans.
- **Refused requests** on an actor/object absent from the requester's phase, reason
  `absent_in_phase` (log `phase.refused`, `omwmp_phase_refused_total{event}`):
  `DialogueLock` (want=true) → `DialogueLockResult{granted=false, reason}`;
  `ObjectTakeRequest` → `ObjectTakeResult{ok=false, reason}`; `ContainerOpRequest` →
  `ContainerOpResult{ok=false, reason}`; `ContainerOpen`, `ObjectActivated`, `ScriptActivate`
  and a human's actor claims (`ActorAI` follow/travel/combat/position, `ActorDisposition`) →
  dropped; `CombatHit`/`CombatSpellHit` on such an actor → dropped
  (`combat.dropped` reason `absent_in_phase`). No active phases in a cell: nothing changes.

### Ghosts (OT3-274)

Players always see each other across phases. A player A ENGAGED with a ref that is absent from a
viewer V's phase is drawn translucent for V, and the actor A acts on is drawn for V as a second,
inert, translucent copy. Engagements: a fight with a phase-only variant (`requestVariant` with a
combat target, and every hit/spell/claim of A that is routed to the variant), a granted
`DialogueLock` (until released), a follow/escort claim (until dismissed/expired), `ContainerOpen`
/ `ContainerOpRequest` (a 5 s pulse) and `ObjectActivated` / `ScriptActivate` (a 1.5 s pulse).
A closed engagement lingers 1.5 s. V gets ghosts only when V is near the cell (same cell or, both
exterior, adjacent) and V's phase lacks the ref (a variant: V's key is not its phase); a party
member in A's world, or anyone for whom the ref is untagged, gets nothing. Sent only on change
(engagement events, a viewer's cell change or phase regroup, a variant's death, logout); never
in an unphased cell.

- **`PlayerGhost` (S→C, event).** `{id, on}`: draw player `id` translucent (`on=true`) or solid
  again. Purely visual on the viewer (a local Chameleon magnitude on the puppet, scripts/mp/
  ghosts.lua); chat, trade, party, nameplates and collision are unchanged.
- **`GhostActor` (S→C, event).** `{gid, of, cellKey, ref|net, dead?}`: show a ghost copy of the
  actor `ref` (the viewer's own copy of it, even disabled, names the record) that player `of` is
  engaged with. `gid` is in `[0xF0000000, 0xFFFFFFFF]`, never a real net id. Re-sent with
  `dead=true` when the actor dies (the corpse ghost of a loot). Idempotent upsert.
- **`GhostActorEnd` (S→C, event).** `{gid}`: fade the ghost out and remove it.
- **Ghost poses (`0x0200`, S→C).** For each (cell, tag set) with ghost subscribers the server
  sends, in addition to the in-phase relay, ONE copy per distinct subscription with only the
  subscribed entries, each entry's ref rewritten to the net form (`u32 gid`, `i32 -2`), plain
  epoch, the same LOD stride / `actorCullRadius`. The client decodes `net = gid` and routes it to
  the ghost (actors.lua). No copy is made for a batch nobody ghost-subscribes to.
- **Cap.** At most `[phases] maxGhostTargetsPerViewer` (default 6) ghost targets per viewer,
  nearest engaged player first; ghost players are not capped. Ghosts never take a peer phase
  slot. Metrics: `omwmp_phase_ghost_players`, `omwmp_phase_ghost_targets`,
  `omwmp_phase_ghost_targets_max_per_viewer`, `omwmp_phase_ghost_engagements`.
- **Refusals.** Any request naming a ghost id (`net >= 0xF0000000`: `CombatHit`, `CombatSpellHit`,
  `DialogueLock`, activation, container ops, actor claims) is refused like an out-of-phase ref
  (`phase.refused`, `omwmp_phase_refused_total`). On the viewer's client the ghost is inert: its
  activation is cancelled, hits on it are cancelled and its magic hits never forwarded, and it is
  tagged out of the viewer's physics / melee / projectile phase.

## Combat & magic (M5)

Authority model (TES3MP-equivalent): **the attacker's client detects the hit; the victim's
OWNER applies the damage.** For NPCs/creatures the owner is that cell's authority holder
(M4) — under the one-peer model, always the sim peer. For a PLAYER victim who is driving
the input tier, the owner is ALSO the peer (Phase 4B): the hit is applied to their avatar
and the damage travels back as `AvatarStatsBatch`, because the victim's own stat assertions
are ignored while peer bar reports are fresh (Phase 4A one-writer rule). An input-less
victim keeps the classic victim-client delivery. Raw pre-mitigation damage travels; armor,
difficulty, resistances and sounds are applied exactly once, on the victim's owner, by the
engine's own untouched Lua combat pipeline (`files/data-mw/scripts/omw/combat/local.lua`).
**Phase 4C — melee is COMPUTED on the peer.** The owner's `use` bit rides the input tier
(0x0102 flags bit 3); the peer routes it to the avatar (`avatar.lua` maps it onto
`controls.use`), the peer's engine swings, and the hit is resolved natively against the actors
it holds — armor, difficulty, hit chance and all, with no client assertion in the loop. While
a peer simulates the target's cell, a client's REAL swing is cancel-only (puppet.lua still
returns false to stop local ghost damage; combat.lua no longer forwards it), so a blow lands
exactly once. The `CombatHit` relay survives for exactly two callers: **degraded mode** (no
holder for the cell: forward as before — victim-applies for players, held/dropped for actors)
and the **test hooks** (`hitn`/`hitp` mark the synthetic Hit `mpTest`, which is the only
swing combat.lua forwards). **Relay reality (#362):** a HUMAN `CombatHit` arriving while a
simulator holds the target's cell is refused server-side (`combat_hit_refused`, silent to the
attacker) — that covers `mpTest` too, until the `[limits] harness` seam of #390 lands. In
degraded mode (no holder) there is no melee relay either: the client never forwards a real
swing, an actor-target hit is parked up to 6 s for a grant and then `CombatRefused`, and only
a player-target hit reaches its victim. Magic still forwards (`CombatSpellHit`) — the avatar
does not cast. The authoritative pose stream's flags bit 3 reports "avatar attacking" back to
the owner and to observers.

| name | dir | body |
|---|---|---|
| `CombatHit` | attacker→S→victim-owner | `{target={playerId=u16} \| {ref|net, cellKey=, epoch=?}, damage={health=n, fatigue=n?, magicka=n?} (≥1 channel, each ≤ `[limits] maxHitDamage`), strength=n, sourceType=string, weaponId=string?, ammoId=string?, hitPos={x,y,z}?, successful=bool}` — delivered with **`attackerId=u16`** added. 8/s per attacker, burst 20 |
| `CombatCast` | caster→S→cell-scoped | `{spellId=string, target={playerId}\|{ref|net,cellKey}\|nil, casterId=u16, kind="spell"\|"enchant"\|"potion"}` — visual/animation mirroring only; relayed with **`fromId=u16`** added. A cast also explains the caster's next same-cell teleport (Recall, Intervention: #361) |
| `CombatSpellHit` | caster→S→victim-owner | `{target={playerId}\|{ref|net,cellKey,epoch?}, spellId=string (net id: a spell, an enchantment, or the ITEM a scroll/cast-when-used source names), effects={{id=string, magnitude=n, duration=n, beneficial?=bool, index?=n}, …} (≤64), casterId=u16, beneficial?=bool, indexes?={n,…} (which of the record's effects hit, 0-based, < 64; absent = all), ignoreReflect?=bool (the hit is itself a reflection)}` — delivered with **`attackerId`** and the resolved `beneficial` added. Routed only when the caster's doc knows the source (spellbook or inventory; the sim peer is exempt). Rate: per CAST, not per hit (area spells send one per target): the first hit of a cast (its `CombatCast`; an item groups same-id hits within 1.5 s) takes a token from a spell bucket of 8/s burst 20, separate from melee; each further distinct target of that cast is free up to 64; a repeat target takes a token |

`CombatProjectile` (OT3-517, shooter→S→the 3x3 around the shooter): `{kind="arrow"|"bolt"|"thrown"|"magic",
recordId=string (ammo / thrown weapon, net id; not for magic) | spellId=string (magic: spell or
enchanted item, net id), from={x,y,z} (within 1024 of the shooter's pose), dir={x,y,z} (unit, ±10%),
speed=n (0..10000; magic: the bolt's speed factor), casterId=u16}` — the shooter's engine notes
each launch of its own player (`mp.takeProjectileLaunches`, combat.lua `pollLaunches`). The server
rebuilds the body (`casterId` = `fromId` = the sender, ids ≤ 64 chars, nothing else), rate-limits
4/s burst 8 per sender (drops counted, not logged), ignores a system sender and relays through the
interest index to humans only, never the sender. A viewer flies a COSMETIC copy from the shooter's
player puppet (`mp.launchCosmeticProjectile`): `ProjectileManager` drops it on contact without
`projectileHit` / `CastSpell::inflict` (no damage, no effect, no OnPCHitMe), never saves it, and
removes it after 8 s. It decides nothing: the real hit is the peer's avatar / `CombatSpellHit`.

Rules:
- The server validates shape + plausibility only (finite, `damage.health` within a config
  cap, target exists, attacker's cell visible to the target's) and routes: player targets →
  that player's session — or the WORLD PEER when the victim is driving the input tier (fresh
  `PlayerInput` ≤5 s), since the avatar is where the body is; actor targets → the cell's
  current authority holder. It never computes damage — it has no game data. Refusals the
  attacker is told about (`CombatRefused {reason}`): `cell has no authority holder`,
  `authority holder gone`, `stale epoch`; shape/rate/PvP refusals are logged and dropped.
- Actor targets: `epoch` is **optional** here, unlike the holder-authored `Actor*` family.
  The attacker is usually a NON-holder, so presence is proven by proximity (the attacker's
  own cell must be visible to `target.cellKey`) and the hit is routed to whoever holds the
  cell at arrival time. When `epoch` IS supplied it must be current, so a mid-handoff hit
  cannot land on the wrong simulator. Clients may take the live epoch from
  `ActorAuthorityInfo`/`ActorAuthorityGrant`, or omit it entirely.
- **PvP gate**: when `[rules] pvp = false`, `CombatHit`/`CombatSpellHit` whose target is a
  *player* are dropped server-side (the `pvp` plugin owns this decision so operators can
  replace it). Actor targets are unaffected. A `CombatSpellHit` crosses the gate only when
  `beneficial` is true AND no effect entry says `beneficial=false` (a heal on a friend is help;
  a record that heals and burns is an attack — the client keeps the heal and drops the burn).
- **Effect table** (OT3-169): a `CombatSpellHit` naming any of these effect ids is dropped,
  and the owner strips them from the record it applies. On a *player*: Command/Frenzy/Calm/
  Demoralize/Rally (Humanoid and Creature), Soul Trap, Divine/Almsivi Intervention, Recall,
  Mark, Telekinesis, Open, Lock. On an *actor*: Command Humanoid, Frenzy Humanoid, the four
  teleports. Ids compare lowercased with `_` removed.
- Clients MUST cancel local damage application for remote-authoritative victims (register an
  `I.Combat` handler that forwards then `return false`) and re-emit the stock `Hit` event
  locally when they receive `CombatHit` for themselves, so the victim's own armor/difficulty
  apply. Death still flows through M2 `PlayerDeath` / M4 `ActorDeath` — combat messages never
  carry death directly.

### Downed and hold-to-revive (OT3-294, `[rules] downed = true`)

Off by default. With `downed = false` nothing below exists and the OT3-174 behaviour (line in
the changelog above) is unchanged. The server owns the state, both timers, the range check and
completion; clients only announce intent and draw what they are told. State machine:
`server/src/core/downed.ts`; where an unrevived player goes is still the respawn plugin's.

**Going down.** A `PlayerDeath` (M2) downs the player when another human could plausibly reach
them: a party member anywhere, or (`reviveBy = "anyone"`) any human in the same or a visible
cell (`cellsVisible`). Downed players count as candidates, so the last one standing still goes
down and the wipe rule below decides. Nobody at all, `bleedOutSec` exhausted within
`downsWindowMin` (the down after the last entry): the usual respawn at once. `downedWhenAlone = true` always downs. The 5 s
`PlayerDeath` resend while downed, or during the protection window, is ignored; one within
10 s after a downed respawn re-sends that respawn (no new penalty).

Session flag (`SessionWelcome.flags`), present only when on:
`downed: {holdMs, range, protectMs, reviveBy: "anyone"|"party"}`.

Client -> server (humans only; sim peers are ignored):

- `ReviveStart {id}` — start holding revive on downed player `id`. Refused with `ReviveResult`
  (below) unless: not yourself (`self`), `id` is downed (`not_downed`), you are not downed and
  `reviveBy` allows you (`not_allowed`), nobody else is holding (`already`; a repeat by the same
  reviver is ignored), you are not busy (OT3-105 `UiBusy`, `busy`), and the server's own poses
  put you within `reviveRange` units in the same cell or a visible exterior (`too_far`), and your
  pose yaw faces the body within `reviveFacingDeg` (default 75 degrees either side; 0 = off;
  closer than 40 units always passes) (`not_facing`). Yaw is the wire's (u16 over 0..2pi, 0 = +Y,
  clockwise). Only the START is checked: looking away during a hold never cancels it. Starting a
  second revive cancels your first.
- `ReviveCancel {cause?}` — let go. Progress never carries over. `cause` is the client's own reason (`released`, `menu`, `combat`, `knocked`, `too_far`, `down`, `toggle`, `replaced`), logged as `clientCause` on `downed.revive_cancel` and otherwise ignored.
- `DownedGiveUp {}` — the downed player respawns now.
- `DownedHelp {}` — a downed player's ping (bucket: 2, refilling one per 5 s); relayed to the
  audience below as `DownedHelp {id, name, cellKey, x, y, z}` (not to the sender).

Server -> client. The AUDIENCE of a downed player is: themselves, every human whose cell is the
same or visible, and their party members anywhere (the reviver is always added).

Names: `name` / `byName` are the public in-world character name (`Player.name`, what nameplates
and chat show), so a downed party member or a reviver out of view is named. Clients prefer them,
then the body's name, then "Someone".

- `PlayerDowned {id, name, bleedMs, bleedTotalMs, downs, cellKey, x, y, z}` — `bleedMs` remaining
  now, `bleedTotalMs` the full bleed of this down (the ring's fixed size), `downs` =
  this down's number in the window (1-based), position = the server pose where they fell
  (rounded). Also sent to a player entering a cell (join, cell change: right after the
  occupants sync) for every downed player they can now see or who is in their party.
- `ReviveState {id, byId?, byName?, holdMs?, holdLeftMs?, bleedMs, reason?}` — on every start
  (`byId`, `byName`, `holdMs` = the full hold, `holdLeftMs` = what is left of it on the server
  clock at send time (= `holdMs` on a fresh start), bleed paused at `bleedMs`) and cancel (no `byId`; bleed resumes from
  `bleedMs`; `reason`: `released|too_far|reviver_down|reviver_moved_cell|reviver_left|busy|replaced`).
  Clients animate rings locally from these; there are no per-frame progress messages. A joiner
  mid-hold gets `PlayerDowned` then `ReviveState {id, byId, byName, holdMs, holdLeftMs, bleedMs}`
  and starts its ring at `holdMs - holdLeftMs` (an older client ignoring `holdLeftMs` starts at 0).
- `PlayerRevived {id, name, byId, byName, method: "hold"|"spell", protectMs, reward?}` — up.
  `reward` (gold) is on the REVIVER's copy only, when the helper credit below was granted (the
  revive-complete toast shows it). `hold` completes on the
  server clock exactly `holdMs` after the accepted start (re-checking range then);
  `spell` = a beneficial `CombatSpellHit` with Restore Health from another player (per
  `reviveBy`), instant, consumed (not relayed). The revived player also gets
  `PlayerResurrect {cellKey, x, y, z, standUp: true, hp, fatigueFraction: 0.25, protectMs}`
  (`hp` = `reviveHpFraction` of base health; stand up in place, no teleport). For `protectMs`
  the server refuses harmful hits on them; the peer must also not damage them (it vetoes hits in
  Lua and, through the engine switch `mp.setAvatarUnharmed`, harmful magic as god mode does,
  so one spell cannot take them from 25% to 0 in a frame), and no guard starts a new pursuit of
  them. Summons do NOT survive a down: the engine dismisses a player's summoned creatures at
  death (vanilla), so a revived player re-summons.
- `PlayerDownedEnd {id, reason: "bleedout"|"giveup"|"wipe"|"disconnect"}` — the marker clears;
  except for `disconnect` the usual respawn `PlayerResurrect {cellKey,x,y,z, restoreHp:true,
  weakened?}` follows to the player. `disconnect` goes to the other viewers and the peers only:
  the body left with the session, the down itself is kept (below).

**A drop while downed (resume).** The downed player's disconnect PARKS the down by character:
no body, no marker and no revive while they are away, and the bleed clock keeps running on the
server (the time away is never paused). When that character next enters the world (a resume, a
fresh login, a switch back; `onJoin` in handleReady) with a body the doc holds dead (hp 0), the
same down goes on under the new session id with what is left: `PlayerDowned {..., resumed: true}`
to the audience (the player themselves included) and the peers, so the overlay, rings and the
avatar laid down come back from that one message. If the bleed ran out while they were away,
their first death report within 15 s of the join is the respawn, with the penalty, once (and at
15 s it is sent anyway). A character that comes back alive is not downed (never an untouchable
walking body); the parked clock still ends it as a bleed-out respawn, and a real death before
then takes the same down up (no new down). Downs are in memory: after a restart a body that
joins dead with no down to take up gets one plain respawn on its first death report (one
penalty, never a fresh down). A reviver's drop cancels the hold (`reviver_left`); their new
session gets the late-joiner sync (no hold, no ring).
- `ReviveResult {ok: false, id, reason: too_far|busy|already|not_downed|not_allowed|self|not_facing}` — to
  the requester only. (`ok: true` is never sent: success is the `ReviveState` broadcast.)

Rules the server enforces: the bleed-out pauses while a hold is active and resumes with the
remainder; a hold cancels when the reviver lets go, moves out of range (re-checked on each
accepted pose of the reviver), dies / goes down, changes cell, disconnects or becomes busy.
Party wipe: when every possible reviver of a downed player is downed (or just respawned away),
they are told "Nobody can reach you" and respawn `5 s` later (`wipe`) unless one turns up. A
downed player sends no hits and takes no harmful player-targeted hit (`CombatHit` /
`CombatSpellHit` dropped, before the PvP gate: a duel's last swing included; the duel itself
ends at the `PlayerDeath`, as before). A downed player cannot trade or be traded with
(`TradeEnd`/fail `busy`), and their trade and dialogue lock end on going down. Nobody loots or
pickpockets a downed body: a client's Activate on any player body is refused in Lua (no loot or
pickpocket window), a body has no address the server's container/take family accepts, the
server never maps a cell container to a player's inventory, and on the peer the engine opens a
corpse only for its own (idle) player. A world peer's `PlayerArrest` for a downed or protected
player is dropped (the guard is not told; a protected avatar is skipped for a NEW pursuit on the
peer and normal rules apply once the window ends). Reviving is never
a crime or a PvP flag. A completed hold pays the reviver the helper reward (`REVIVE_GOLD` = 20,
once per rescuer/rescued pair per 10 min, under the OT3-91 daily cap and ledger). Chat notices
go to the audience only (never global, OT3-176). The death penalty (`onPlayerRespawn` hook) and
the OT3-175 weakening apply on a real respawn only, never on going down or a revive. Down
counts live in memory only.

### The player's own /stuck (OT3-647, `[rules] stuck = true`)

Client -> server (event tier): `StuckRequest {}` — "I am stuck" (the page's `/stuck` and
Social > Settings > Stuck?). There is no reply event: the server answers on the `server` chat
channel and, when it moves the player, with `AdminTeleport` (the client moves and reports the
landing with `PlayerCellChange`, which the same-cell jump check takes as a server-ordered move).

- Refused at once: off; in character creation; downed; jailed; in a duel; in combat (hit, or
  attacked/cast, within `[presence] recentCombatSec`; any health drop counts); in a conversation
  (an arrest is one); inside the cooldown (the answer says how long is left); nowhere known to go.
- Otherwise a channel of `stuckChannelSec` (default 10) starts. The server's own pose of the player
  must stay within 96 units horizontally (a fall is not a walk) in the same cell, and none of the
  refusals above may turn true; else it is cancelled and costs nothing.
- The move goes to the first of these that is not within 256 units of where they stand: where
  they came into the cell they are in (a door, travel, a spell or a respawn landing; not a walk
  across an exterior border, not the saved position of a join); the outdoor side of the last door
  they used (kept in the character doc as `lastDoor`); respawn's order (the last temple town,
  `respawnCellKey`, the nearest visited shrine). A point under an interior's water moves to that
  cell's dry landing or is skipped; a chargen cell is never a destination.
- Cooldown per character: `stuckCooldownMin` (default 15); a move inside the same cell costs 60 s.
- Each move writes one `admin_audit` row (`cmd = "stuck"`, the actor is the player, fields
  `via`, `from`, `to`), a `stuck.moved` log line, and `omwmp_stuck_total{result}` counts every
  outcome (`started`, `moved`, `refused_<why>`, `cancelled_<why>`).

## Quest layer (M6)

The milestone that makes retail co-op actually co-op: shared journal, vanilla script state,
factions, crime. Sharing is operator-configurable per family (`[sharing]`).

| name | dir | body |
|---|---|---|
| `JournalEntry` | C→S; relayed to all when `[sharing] journal` | `{questId=string, index=number, actorRefId=string?}` — server arbitrates **monotonic max per questId** (a lagging client can never regress a shared quest); a regression is dropped unless the writer is the sim peer, or `questId` is in the operator's `regressAllowlist`; a stage the dated log already holds is a replay (no write, no relay). Written to the writer's own character (OT3-31: no world owner); the sim peer's writes go to every human |
| `JournalWritten` | C→S | `{questId=string, index=number, actor=string?}` — an entry the writer's journal gained BELOW the quest's stage. The engine reports a write only when it raises the stage, so the client reads the journal's own list once a beat. Filed in the dated log; the stage, party credit and the stage's effects are untouched. Ignored for a quest the character is not on or an index above its stage (finding 559) |
| `JournalSync` | S→C at join | `{quests={[questId]=index, …}, journalLog={{q=questId, i=index, d=daysPassed, m=month, dm=day}, …}}` — the shared journal (shared mode, seeded as max(shared, owner's own) at boot) or the player's own (individual mode). (`borrowed` was removed in OT3-298; the client ignores it from an older server.) `journalLog` is the dated list in the order earned, newest `MAX_JOURNAL_LOG` = 5000 entries (#321). `topicLog={{t=topicId, i=infoId, a=speakerName}, …}?` (OT3-278) = the journal's Topics-tab entries as references (never text), replayed through `mp.addTopicEntry` |
| `GlobalVarUpdate` | C→S; never relayed to other humans (per character, OT3-51/113; world globals listed in `[sharing] worldGlobals` are shared) | `{name=string, value=number, seq=number?}` — MWScript globals; **last-write-wins with a per-variable sequence**; the time globals (`GameHour/Day/Month/Year/DaysPassed`) are EXCLUDED here and owned by M7. Character globals (player-state flags, werewolf…) are stored on the writer's own doc and relayed live without a seq (backlog 224); a human write within 5 s of the peer's write to the same name is dropped (Phase 4E). With script classes in force (OT3-284) a story global is the writer's alone and goes to no peer; a peer's story-global write or `JournalEntry` naming no character is dropped (`omwmp_peer_story_dropped_total`) |
| `GlobalVarSync` | S→C at join | `{globals={[name]=number, …}}` — the campaign's stored world globals plus this character's own character globals; the client applies them before its scripts run. A player is sent it even when `globals` is empty (finding 2597): its page compares its own globals with the last session's when it comes. To a sim peer with script classes in force (OT3-284) it carries no story global (one a client-class script reads or writes): world globals and quest-neutral globals only |
| `MemberVarUpdate` | C→S; relayed cell-scoped (the cell's HOLDER hears it wherever it stands) | `{ref|net, name=string, value=number}` — or, from a closed page's stored tail (finding 1162), `{key="c:<index>:<contentFile>", name, value, cellKey, cross?}` within 60 s of the join, filed on that character whatever cell it stands in — per-object MWScript locals, piggybacked on object interaction and on the dialogue lock (watched for the whole conversation, last diff on release); stored on the cell doc (2000 per cell) and replayed in `WorldCellState.memberVars`. Same 5 s peer-owned rule as globals. A human's write is filed on its own character and told only to the peer (OT3-113). **OT3-319** (`[sharing] memberVarIsolation`, default on): a peer write to an object within 3 s of exactly one human touching it (its write or `ObjectActivated`) is filed on that character and sent to them alone; an unattributed peer write is not relayed to a human whose doc keeps a different value; a human's var it already keeps is never refused as peer-owned (`omwmp_member_var_isolation_total{result}`) |
| `FactionUpdate` | C→S; relayed when `[sharing] factions` | `{factionId=string, rank=-1..20, reputation=number?, expelled=bool?}` — rank 0 = not a member, sent when that faction has an opinion of the player all the same (finding 1160) — never from the peer. OT3-278 plausibility (`[limits] factionCheck`): a faction the content table does not define, a rank past its ranks, a rise of more than one rank, or a join/raise/reinstatement with no dialogue held (or just released) and no journal/dialogue cause in 20 s is counted (`omwmp_faction_checks_total{why,result}`); observe (default) stores it and records the last verified rank in `factionsUnverified`, which caps the `PlayerTitles` rank; enforce refuses it (a multi-step rise with a cause is clamped to +1). Demotion and expulsion are never checked |
| `FactionReactions` | C→S on change, every 10 s and with every journal stage; a one-shot of the outbox (finding 1507) | `{list={{a=factionId, b=factionId, v=int}, …}}` (≤64) — OT3-278: faction reactions this character's scripts changed (ModFactionReaction/SetFactionReaction; diffed against what the session first read), stored as the doc's `factionReactions` (≤512 pairs) and replayed from `JournalSync.factionReactions={{a,b,v},…}` as `SetFactionReaction` through the console runner. Not relayed |
| `FactionViews` | S→C, once per credited stage | `{list={{a=factionId, b=factionId, v=int}, …}}` — finding 2745: what a stage's line changed between two factions, for a friend party credit gave the stage to; already on their record (`factionReactions`). The page runs it as `SetFactionReaction` and does not report it back. A page without the handler has it from its next `JournalSync` |
| `RestoreDone` | S→C at join, right after `GlobalScriptsSync` (or where it would be) | `{}` — OT3-278: the restore set (JournalSync, GlobalVarSync, GlobalScriptsSync) is out. A client that received a `playerRecord` holds MWScript off from the Welcome until this AND its own record pass have landed (scripts/mp/restoregate.lua; 20 s safety timeout); a new character and the sim peer are never held. Older clients ignore it |
| `TopicsLearned` | C→S; relayed when `[sharing] journal` | `{topics={string,…}}` (1..64 ids) — dialogue topics follow the journal's sharing rule; relayed as `{topics, byId}`. OT3-278: optional `entries={{t=topicId, i=infoId, a=speaker(≤64)}, …}` (≤64) = new Topics-tab entries, stored as the doc's `topicLog` (deduped, newest 2000) and never relayed; with entries, `topics` may be empty |
| `TopicLogGet`, `TopicLog` | C→S `{}`; S→C `{list={{t, i, a}, …}, last?}` | finding 2674: `JournalSync.topicLog` holds the newest 2,000 answers of the Topics tab and `topicLogOlder` says how many older ones there are. A page that asks (once a sync) gets those in parts of 400, the oldest first, the last with `last=true`. |
| `DialogueMenu` | C→S | `{npc=recordId, menu={topic, info, quest?, stage?, item?, left?}?}` — OT3-1849 (finding 436): a greeting or topic line wrote a journal stage and opened a choice menu, or took an item from the player before it asked (no `quest`/`stage`; `item` is what it took and `left` what the pack held after it, finding 884: the menu is dropped, `quest.open_menu_unpaid`, when the next `PlayerInventory` or the join still has more than `left`); without `menu`, that speaker's menu was answered. Kept on the character (`PlayerDoc.openMenus`, 16 at most, newest last). Dropped when the quest has no such stage. |
| `DialogueMenus` | S→C (owner) | `{menus={{npc, topic, info, quest?, stage?}, …}}` — the menus still open for this character: at join (not those whose quest has left `stage`), and when party credit gives a member the stage of a menu the talker opened. The NPC opens it again in place of the greeting at the next talk. |
| `CrimeUpdate` | C→S; S→C | `{bounty=number ≥0, base=number?, kind=string?}` (OT3-510: the client sends `kind='theft'`, `'pickpocket'` or `'trespass'` (finding 2661) when its engine noted a witness saw that crime (commitCrime's `theftseen` note, not the witness's voice line, which say() skips for an NPC already speaking); see `CrimeShout`). Per character (OT3-51; the old `[sharing] crime` switch is ignored): a claim LOWER than the stored bounty is refused unless the sender talked to an NPC within 10 s (the server echoes the stored bounty back); otherwise stored on the sender's doc and sent to the WORLD PEER only as `{bounty, byId, kind?}` (the avatar's guards need to know). The peer keeps every bounty statement — `CrimeUpdate` and `AvatarState.bounty` — in arrival order and the avatar carries the newest (OT3-278: a doc applied a frame late no longer undoes a fine paid in between) |
| `CrimeUpdate.base` | C→S | crime-law F7: optional, the last server total the client applied. A claim with `base` below the stored record (a peer raise was in flight) is read as `record + (bounty - base)`; the drop rule then applies to that figure, and the server echoes the result when it differs from the claim. Without `base`, as before |
| `CrimeCleared` | S→PEER (every peer) | `{byId=int, ck=string?}`. Sent when a character's stored bounty goes from above 0 to 0 (a fine paid, jail). The peer settles every crime filed under that character (`ck`, the character id; marks follow the character across bodies and sessions) and calms the witnesses of that character's crimes, fighting that avatar only. `CrimeUpdate` and `AvatarState` to the peer also carry `ck` (crime-law F1/F2). Older peers ignore it |
| `PlayerCrime` | PEER→S→owner | `{id=u16, bounty=number (|n| ≤ 100 000), kind=string?, faction=string?}` — the avatar committed a crime on the peer (assault, murder); the server raises the stored bounty and at once sends the world peer `CrimeUpdate {bounty=total, byId}` (OT3-278: the server owns the bounty; the peer does not wait for the owner's round trip); the owner's client receives `{bounty, kind?, faction?, total?}` (`total` = the new stored record, crime-law F7: a client that knows it sets its crime level to max(own, total) instead of adding, so an echo that already carried the raise is not counted twice; older clients add the increment) and its own `CrimeUpdate` then carries the total; `faction` = the victim's faction to expel itself from (backlog 144). World peer only |
| `PlayerArrest` | PEER→S→owner | `{id=u16, guard=<RefNum>}` — a guard reached the wanted avatar on the peer; the owner's client receives `{guard}` and opens the arrest dialogue with its copy of that guard. World peer only |
| `DialogueLock` | C→S | `{ref|net, cellKey=, want=bool, rid=recordId?}` → `DialogueLockResult {ref, granted=bool, holderId=u16?}` — one player may converse with an NPC at a time. Gates: `want=true` is refused with `holderId` while another IN-WORLD player holds it, refused (`lock from afar`) when `cellKey` is not visible to the sender, and taking a lock releases the sender's others (one conversation at a time); `want=false` always answers `granted=false, released=true` (OT3-352: never to be read as the answer to a request; a client gives back a grant it no longer waits for). Released on close, cell change, or disconnect. OT3-322: `rid` (want=true) is the speaker's record id; a granted lock is a standing `dialogue` cure cause carrying that speaker's dialogue-result effects (the cure check, below), and the release keeps it for 20 s more. Either edge stamps the sender as "talked" for 5 s (#361/#366), and a released lock keeps its holder for 5 s for the M4 claims. OT3-278: `reason='busy_combat'` refuses a talk to an NPC fighting another player; an NPC following/escorting another character is granted but not parked; one talker parks an NPC for at most `[sharing] dialogueParkSeconds` (not renewed by traffic or re-asking); an idle release (5 min without quest traffic) is sent unasked as `{granted=false, reason='idle'}`, and the talker's claims are still admitted for 30 s so the client can commit what was agreed |
| `GlobalScriptsUpdate` | C→S | `{started=[scriptId…]?, stopped=[scriptId…]?, targets={[scriptId]=recordId}?}` (≤256 each, lowercased; `targets`, finding 469: the record a started script runs on, kept on the character and returned as `GlobalScriptsSync.targets`) — the running GLOBAL scripts (Sleepers, VampireCheck, MoveMehra…) diffed every few seconds; stored as `scripts` on the player's own doc so a relog keeps them running. `GlobalScriptsSync {running=[…]}` S→C at join: the client starts any it lacks. OT3-285: while a script-class table is shipped (`ScriptClasses`), a client leaves `world`-class ids out of its report, the server drops them from a human's `started` and never puts them in a human's `GlobalScriptsSync` (the peer's own list keeps them) |
| `GlobalScriptVars` | C→S (human only) | `{id=string, vars={[name]=number}}` (OT3-278) — the locals of one of the character's running global scripts that changed since the last report (5 s diff). Stored on the character (≤64 scripts × 64 vars; only scripts on their list; dropped when the script stops) and returned as `GlobalScriptsSync.vars={[id]={[name]=number}}`; the client sets them the moment each script is running again (30 s limit). The peer's are not kept |
| `ItemScriptVars` | C→S (human only) | `{id=recordId, vars={[name]=number}}` (OT3-1982, finding 594) — all the locals of the script on one carried item, whole, when one changed (5 s beat); empty `vars` = the item left the pack. Stored on the character (≤64 items × 64 vars) and returned as `GlobalScriptsSync.items={[id]={[name]=number}}` for the items still carried; the client sets them when the item is in the pack, before MWScript runs. The engine's own (`OnPCEquip`, `OnPCAdd`…) are not sent, nor any while a script's message box is open |
| `ScriptClasses` | S→C | `{world=[scriptId…], client=[…], both=[…], worldOnActivate=[…]?, selfGates=[…]?, part=n, parts=m}` (OT3-282; `worldOnActivate` OT3-290: the world ids whose script reads OnActivate, ids counted in the same per-frame budget; lowercased ids, ≤8000 ids per frame) — where each MWScript runs (`mwmp/puppets.hpp` ScriptClass: `world` only on the sim peer, `client` only on clients, `both` everywhere). Sent to EVERY engine (humans and system peers) as the first event after `SessionReady`, only when `[sharing] scriptClasses = true` and the image has `phase-tables/script-classes.json`; otherwise not sent and the engine keeps its checked-in table (empty = everything runs everywhere). The client collects parts 1..m and replaces its table once, on part m (`mp.setScriptClasses`). ORDERING: it precedes `JournalSync`, `GlobalVarSync` and `GlobalScriptsSync` on the same stream, so scripts those start are gated; scripts the engine ran between loading the game and `SessionReady` (startup, the start cell's local scripts) ran ungated. With the table set, a human's `GlobalScriptsUpdate` ids of class `world` are ignored and never come back in its `GlobalScriptsSync` (OT3-285) `selfGates` (OT3-607, to the sim peer only, with `[sharing] scriptClasses` off and `peerUnattributedPhase = "drop"`): the non-world scripts the quest scan found toggling their own object (an implicit Enable/Disable). The peer still runs them, but its engine skips that implicit Enable/Disable on a content ref: the ref's presence is each character's (facts), and the server already drops the peer's report of it. |
| `OwnScripts` | S→C | `{ids=[scriptId…]}` (OT3-153; lowercased, ≤8000) — sent to a HUMAN instead of `ScriptClasses` when no table is shipped (`[sharing] scriptClasses` off) and `[sharing] ownLocalScripts` names client-class ids (default `pub_*` and `hessionscript`, the inn publicans' rent scripts), or the table has day keepers: client-class scripts on an object that read the calendar's Day (finding 1280), always added, as are those that hide their object once, would hand a thing out again or hold a local that a stage hands on to a friend (finding 1391); with `personalDayCounters` the day counters too. The engine still runs every script; the client only files those scripts' NPC locals on its character whenever it stands in the object's cell (`MemberVarUpdate`, polled), not only inside a conversation, and skips a cell-state replay of one it already holds this session. With `ScriptClasses` the `client` list plays this part |
| `ServiceOpen` | C→S | `{mode=string(≤32), rid=recordId?}` (OT3-322 M1) — the player opened an NPC service window (global.lua mpBarterOpen); sent for `mode="MerchantRepair"` only. With gold falling within 120 s it explains a condition rise in PlayerInventory itemStates (observed: `omwmp_item_restore_unexplained_total{kind}` otherwise). Classifies only; 6 per 10 s, the rest ignored. Malformed = `StateRefused`. Item condition/charge in itemStates are clamped to the record's maximum when the content table has `itemMax` (always; `kind=condition_over_max\|charge_over_max`), else to 65535 |
| `ObjectActivated` | C→S | `{ref\|net, cellKey, rid=recordId?}` — the client activated an object that runs a local MWScript (quests.lua onActivate). Reach-gated; stamps the quest trace. OT3-322: `rid` names the object's record, and an object whose script casts at the player or removes a spell from them (`objectEffects` in the content table: a shrine, an altar) is an `activate` cure cause with those effects. Classifies only; capped at 6 per 10 s |
| `ScriptActivate` | C→S; S→C to the cell's peer holder | `{ref\|net, cellKey}` (S→C adds `by=playerId`) (OT3-95) — the client activated an object whose local script is WORLD-class (`scripts/mp/scriptclasses.lua`). Reach-gated like `ObjectActivated`; the peer buffers OnActivate on its copy (`mp.activateForScript`). OT3-290: a client sends it only when that script reads OnActivate (`ScriptClasses.worldOnActivate`; absent = every world script); any other world-script object is activated locally as in single player. When no peer holds the cell the server answers the sender `ScriptDefaultActivate` (local activation) |
| `ScriptStart` | C→S; S→C to the peer | `{script=string}` (S→C adds `by=playerId`, OT3-283) (OT3-95) — the client's StartScript of a WORLD-class global script, which only the peer runs. OT3-541: also sent once per world, with no `by`, to the first peer that joins: `{script="startup"}`, vanilla's new-game Startup run for the world (the peer boots past chargen, so its Main never starts it); an `ObjectEnabled` whose `script` is Startup never overrides a ref the shared doc already has a row for (the peer is sent that row back). OT3-543: the same, once per world per script, for Tribunal's `marktrstartscript` and Bloodmoon's `bmstartupscript` (core/worldsetup.ts; only when the content defines them); a peer write by any of the three is the shared world's default, never a character's fact nor a dropped unattributed copy |
| `ScriptDefaultActivate` | peer→S; S→C to the named player | `{ref\|net, cellKey, by=playerId}` (S→C without `by`) (OT3-290) — the world script the peer ran on a forwarded activation asked for the object's default action (MWScript `Activate`), or did not take the activation, or the peer has no such object. The peer never acts as its own player; the server relays it ONLY to player `by` (in world, the cell visible from theirs) and that client runs the standard activation (`mp.runDefaultActivation`, not forwarded again). A human sender, no/unknown `by` or an out-of-reach player: dropped (counted in `omwmp_event_causers_total`). Also sent by the server to the activating client when no peer holds the cell |
| `PeerScriptStart` / `ClientScriptStart` | peer→S / S→C to the causer | `{script=string, by=playerId, ref?, cellKey?}` / `{script, ref?, cellKey?}` (OT3-292) — a world script on the peer ran StartScript on a CLIENT-class global script; the causing player's client starts it (`mp.startGlobalScript`). `x->StartScript` names x (a content ref and its cell); it is relayed when the causer can see that cell and the client runs the script on its x (untargeted when x is not there). Peer only; no causer: logged (`quest.peer_script_start_unattributed`), counted, started on no one |

**Causer (OT3-283).** The sim peer adds `by=playerId` to `JournalEntry`, `GlobalVarUpdate`, `ObjectEnabled`, `ObjectLock` and `ScriptEffect` when its engine knows whose action ran the script (a forwarded `ScriptActivate`, a forwarded `ScriptStart`, an avatar's kill or hit). The server maps it to that player's character (`causerCharId`) and credits that character alone; a peer `GlobalScriptsUpdate` is credited to whoever forwarded the `ScriptStart` it reports (60 s). A human's `by`/`charId` is ignored: a human sender is its own causer. Counted in `omwmp_event_causers_total{event,source=human|peer|peer_charid|unattributed|unknown}`; an unattributed peer journal entry keeps its old fallback and logs `quest.peer_journal_unattributed`.

**Phase capture (OT3-265).** On a ref the build-time `phase-refs.json` lists (a ref some quest can change), an `ObjectEnabled`, a scripted `ObjectLock` and every `ScriptEffect` with a causer are written to THAT character's facts (server/src/phase/capture.ts) instead of the cell doc: nothing is relayed to other players, and the reporting session is not echoed (everyone else viewing as that character gets the fact delta). An unattributed peer `ObjectEnabled`/`ObjectLock` on such a ref is held 3 s and dropped if an attributed report of the same ref and kind lands within 3 s either side (the peer then gets an `ObjectEnabled` putting its copy back, at most once per ref per 30 s, unless an active phase overlay re-tags it); otherwise it is applied to the world as before and counted `world_unattributed`. OT3-278: with `[sharing] peerUnattributedPhase = "drop"` (the default) such a peer report is instead dropped at once (`peer_dropped`, the peer's copy corrected as above) unless a world-class script made it; `"hold"` keeps the 3 s hold. A peer `ActorDeath` of a ref whose script kill was just captured is not recorded or relayed. No table = no phase-relevant ref = the shared behaviour above, unchanged. **S7 (OT3-287):** before a HUMAN's effect is written it is checked against `phase-ref-effects.json`: a quest effect of that op on that record id under a stage the character's journal has reached or is one stage from, or in the table's `unattributed` list (globals-gated), is accepted; anything else is unexpected. `[sharing] questEffectCheck` = off | observe (default: counted in `omwmp_quest_effect_checks_total{kind,result}`, one `phase.effect_unexpected` log line, applied anyway) | enforce (no fact; the client gets the fact delta from its claim back to its view). `[sharing] questEffectAllow` lists record ids always accepted. **Kill-reached effects (OT3-292).** A human's `JournalEntry` at a stage `story-kills.json` links to an actor, or `GlobalVarUpdate` of a global an OnDeath script attached to that actor writes, within 15 s of that actor's death in a cell the reporter sees, is a bystander's unless no human fought the actor, the reporter fought it, or a party member party credit would credit shares a fighter's kill. OT3-319: the fighters are a human `killerPlayerId` (never the peer: that field is the reporting holder), the actor's `ActorAI combat` target at death, and every human it targeted or who landed a relayed `CombatHit`/`CombatSpellHit` on it within `[sharing] killAssistSeconds` (30). `[sharing] killEffectCheck` = off | observe (default: `omwmp_kill_effect_bystander_total{kind,mode}` + `quest.kill_effect_bystander`, applied anyway) | enforce (not applied; a refused global is answered with the character's stored value). A sim-peer `JournalEntry` with no causer at such a stage credits the killer only (no killer: the witnesses on the quest), never every holder of the quest. The same check (OT3-319) covers a human's `FactionUpdate` and `TopicsLearned` (not stored under enforce) and `ItemGain` `why="script"` grants (counted only) when the dead actor's OnDeath script has that kind of effect (`onDeathKinds`: AddItem on the player, PCRaiseRank/PCExpell/ModPCFacRep, `analysis.addsTopic`), except while the reporter talks or just stopped. A human's own `WorldKillCount` tally follows the same rule: a death with a human killer counts for the killer and a sharing party member, a bystander is counted (observe) or not bumped (enforce); a death with no human killer (the peer as holder, a guard) counts for every witness. A sim-peer `JournalEntry` with no causer at a stage no recent death reaches is dropped (`omwmp_peer_story_dropped_total{kind="journal_fallback"}`) unless `[sharing] peerJournalFallback = "holders"` (OT3-319). **Peer story writes with script classes off (OT3-284).** With `[sharing] peerStoryIsolation` (default on) and the tables present, a sim-peer `GlobalVarUpdate` of a story global never takes ownership of the name (a client's own write inside `INPUT_DRIVING_MS` is kept and not answered with the peer's value), is credited to the named causer only, and one naming no character is dropped (`omwmp_peer_story_dropped_total{kind="global"}`). The peer's seed is unchanged unless `[sharing] peerWorldSeedOnly` applies the full script-classes split. OT3-278: under `peerStoryIsolation` a story global is never written into the peer's seed, a stored seed is scrubbed of story values when sent, and when a character leaves the world the peer is sent `GlobalVarUpdate {name, value=0}` for each story value it last took from that character.

Kill counts ride M4's `WorldKillCount`. Applying a received journal/faction/var update MUST
NOT re-broadcast it (echo guard) — clients seed their diff caches from applied state.

### Phase 4E — the peer's MWScript writes win, and clients receive them

Under the one-peer model the peer runs every cell script authoritatively, but each client's
engine runs its LOCAL COPY of the same scripts on the same puppeted actors, so a global or
member variable gets written twice and character globals were last-writer-wins. Rule: a
client `GlobalVarUpdate` / `MemberVarUpdate` for a name the **peer wrote within
`INPUT_DRIVING_MS`** is dropped (`quest.global_peer_owned` / `quest.member_peer_owned`);
names the peer never writes — dialogue-result scripts run only on the client that talked —
are untouched, so dialogue-driven quest state is exactly as before. And **character-global**
writes are relayed live to every client in the world whoever wrote them (the peer's from
Phase 4E; a human's since backlog 224 — one campaign per instance, and the other human's
journal had already advanced with it), so local script copies stop holding a stale value
until the next login's `GlobalVarSync`. Persistence: a human's write lands on their own doc; the sim peer's on every human's (OT3-31).

## World state (M7)

| name | dir | body |
|---|---|---|
| `WorldTime` | S→C (60 s + on change + at join) | `{gameHour=number, day=number, month=number, year=number, timeScale=number}` — the server owns the clock; clients slew rather than snap |
| `FollowersRest` | S→peer | `{id, hours}` — finding 591: player `id` slept `hours` (the `slept` of an accepted `WorldTimeRequest`); the peer restores that player's followers over them |
| `WorldTimeRequest` | C→S | `{advanceHours=number (0 < h ≤ 720), reason="rest"\|"wait"\|"script", slept?=hours of it slept (bed, trip, jail)}` — the server applies and rebroadcasts, so resting advances time for everyone; refused per `[rules] timeSkip` with `WorldTimeRefused {reason, reasonCode?, reasonArgs?}` (`reason` an English clause; OT3-721: `reasonCode` its message code) |
| `WorldRegionChange` | C→S | `{region=string}` — the client declares which region it is in (cell→region mapping lives in the content files, so the server cannot derive it); drives region occupancy and weather-authority handoff |
| `WorldWeather` | C→S from the region authority; S→C broadcast | `{region=string, current=number, next=number?, transition=0..1?}` — non-holders are dropped; also replayed per known region at join |
| `WorldWeatherScript` | C→S; S→C to the holder | `{region=string, current=number}` (OT3-83) — a script's `ChangeWeather` that ran on an engine NOT holding the region. Forwarded to the holder, which applies it and says it with its next `WorldWeather`; with no holder it becomes the region's saved weather and is broadcast as `WorldWeather` |
| `WorldModRegion` | C→S; S→C broadcast | `{region=string, chances=number[≤10] 0..100}` (OT3-83) — a script's `ModRegion` (endgame blight). Saved in the world's M7 state, relayed to everyone else and replayed per region at join (before `WorldWeather`) |
| `WeatherOverrides` | S→C (join, party view shift, a followed anchor's change) | `{modRegions={[region]=number[]}, weather={[region]=number}}` (OT3-278, `[sharing] weatherOverrides = "character"`, the default) — the FULL set of sky overrides of the world this player sees (its character's, or the party anchor's while following). With this rule a script `WorldModRegion`/`WorldWeatherScript` from a human is stored on the character (≤32 regions; a ChangeWeather lapses after 60 min) and never relayed, forwarded or replayed to anyone else; one from the sim peer is dropped (`omwmp_weather_override_total`). The client applies the set over the shared sky, ignores the shared `WorldWeather` for a ModRegion'd region, keeps a ChangeWeather until the shared sky of that region moves on, and as the holder does not say an overridden region's weather. The peer gets an empty set (it reverts its own copy of a client script's ChangeWeather). An older client ignores the event and keeps the OT3-83 behaviour on its own screen. `"shared"` restores the rows above |
| `WorldWeatherAuthority` | S→C | `{region=string, holderId=u16}` — same holder pattern as cells, keyed by region; `holderId` equal to your own id means YOU simulate the weather there, `holderId=0` means the region has no authority (you just lost it). Handoff goes to the longest-present occupant; an emptied region folds its last weather and resumes it for the next claimant |
| `RecordCreate` | C→S | `{tempId=number, kind="spell"\|"potion"\|"enchantment"\|"armor"\|"weapon"\|"clothing"\|"book"\|"misc", data=table (≤128 fields)}` → `RecordCreateAck {tempId, recordNetId=string}`. `data` is held to caps (≤8 effects, magnitude ≤100, duration ≤1440, a spell's `cost` ≥ its computed floor, weapon/armor/charge/speed/reach ceilings); a record beyond them is dropped and counted. 50 000 custom records per world. OT3-719: `name` loses control/bidi characters, and `name` and a book's `text` go through the public chat filter ([limits] chatFilterWords/chatFilterLinks); a match is MASKED in the stored copy (not refused), the author gets a server `ChatMessage` saying so, and the text as typed is kept for staff (moderation.db `record_texts`, `/records`) |
| `RecordsSync` | S→C | `{records={{recordNetId, kind, data}, …}}` — custom records are delivered LAZILY (OT3-81): at join the client gets only the records it authored (an empty batch when none, so it knows the set arrived); every other record is sent once, immediately ahead of the first event that names its id. Batches merge on the client. A creation pushes nothing to peers |
| `WorldCellReset` | S→C (all players) | `{cellKey=string}` — cell doc wiped on the operator's schedule (`[cellReset]`, persisted across restarts); clients drop local deltas and reload |
| `WorldMapExplored` | C→S; relayed when `[sharing] map` | `{cellKeys={string,…}}` (≤8192) — exterior keys are stored on the sender's doc (and the owner's when shared; newest 8192, #388) and relayed as `{cellKeys, byId}`, sender excluded |
| `WorldMapTiles` | C→S, S→C | C→S `{tiles={{cellKey, px}, …}}` (≤16; ≤60 messages a minute): the painted world map of exterior cells this character has explored (`px`: 18 x 18 pixels, 16 bits each, base64, 864 characters). Kept per character (`map_tiles`), the newer picture of a cell wins; anything else is dropped whole. S→C: the answer to `WorldMapTilesGet`, in parts of up to 32, the last with `last=true` (finding 723) |
| `WorldMapTilesGet` | C→S | `{}` — once per page after a record with explored cells was restored; ≤4 a minute |
| `RoomsWalked` | C→S, S→C | C→S `{rooms={{cellKey, walked}, …}}` (≤4; counted with `WorldMapTiles`): how far the character has walked a room's local map (`walked`, base64: seven floats of the map's frame, then per piece its x, its y and 32 x 32 points of two bits; ≤64 pieces). Kept in `map_tiles`, the newer one wins. S→C: the answer to `RoomsWalkedGet`, in parts, the last with `last=true`, also when there is none (finding 2820) |
| `RoomsWalkedGet` | C→S | `{}`: once per page after a place is known; ≤4 a minute, counted with `WorldMapTilesGet` |
| `MapShown` | C→S, S→C | `{names={string,…}}` (≤64, each ≤64 characters, stored lowercase): the places ShowMap marked on this character's world map. C→S: kept in the record (`mapShown`, newest 512) and given back in it at the next login. S→C: to a party member credited a stage, the places a ShowMap beside its `Journal` marks (`phase-quests.json` `maps`) (finding 558) |

## Ops (M8)

**Ranks** live on the account (`accounts/<name>.json`, seeded from `[admin] owners`):
`0` player, `1` moderator, `2` admin, `3` owner.

**Operator commands have ONE entry point: the admin dashboard** (`POST /admin/api/command`,
server.ts `runCommand` → `Admin.exec`). There is no typed `/slash` path and no
`AdminCommand` event: a chat line beginning with `/` is chat like any other, and a client
has no way to ask the server for an operator command. Players **report** from the social
panel (`ReportPlayer`, Phase C below), which writes `reports/<ts>-<reporter>.json` with the
target's current cell and the last `[moderation] contextLines` chat lines; `reports` and
`chatlog` are rank-1 dashboard commands. Chat is persisted to `logs/chat-YYYY-MM-DD.jsonl`
— see PRIVACY.md.

| name | dir | body |
|---|---|---|
| `ConsoleCommand` | S→C, owner-gated | `{script=string}` executed client-side. Remote code execution on the player's own machine: rank 3 only, removable with `[admin] allowConsole=false`, and every use is logged with actor, target and full payload |
| `AdminTeleport` | S→C | `{cellKey=string, x=, y=, z=}` — the `tp` and `tpto` effect; the client moves the player and then reports the move normally (`PlayerCellChange`) |
| `AdminGive` | S→C | `{recordId=string, count=number, k=string? (finding 1381: "Warm-resume inventory"), note=string?, noteCode=string?, noteArgs=table?}` — the `give` effect; the client adds the item and reports inventory as usual. `note` is the line the player reads (a reward, a festival gift, quest loot, a staff restore); OT3-721: `noteCode`/`noteArgs` are its message code |

Commands and their minimum rank: `list` `motd` (read) 0 · `kick` `tp` `tpto` 1 ·
`motd <text>` `ban` `unban` `ipban` `give` 2 · `setrank` `console` 3. A player who
outranks the actor cannot be kicked/banned/ip-banned. Account bans are enforced at
register/login/resume (`BANNED`); IP bans are enforced at socket accept, before any
parsing or hashing.

**Session resume** (§Session tier): when an IN-WORLD session drops, its `sessionToken` is
parked in memory for `[login] resumeWindowSec`. `{"t":"SessionResume","token":"<hex>"}` is
sent in `HELLO_OK` — i.e. AFTER `SessionHello`, so engine and content policy are enforced
exactly as for a login and resume can never bypass them. Tokens are single-use (a resumed
session gets a fresh one), memory-only (a restart invalidates every ticket), and revoked on
ban. Success answers `SessionWelcome` (new token, `playerRecord` restored) and the client
then sends `SessionReady` as usual; failure is `AUTH_FAILED` and the client falls back to a
normal login. Supersede semantics are unchanged: resuming an account that is currently
connected elsewhere kicks that connection with `SUPERSEDED`.

After `SessionReady` a resumed session receives **everything a fresh join receives** —
`PlayerJoinWorld`/`PlayerList`, the M2 appearance/equipment/stats sync, `JournalSync`,
`WorldTime`, per-region `WorldWeather`, `RecordsSync` — **plus** the rejoin-in-place set:
its previous cell is restored server-side, a `PlayerCellChange` for it is broadcast so
peers re-place the player, `WorldCellState` for that cell is re-sent, and cell authority is
re-claimed (`ActorAuthorityGrant`/`Info`). The client therefore needs no special resume
handling beyond sending the token: the post-Ready stream is a superset of the normal one.

### One-shot outbox (OT3-278)

A one-shot progress event is sent once; a connection that dies without closing (WiFi, a NAT
timeout) swallows everything sent until the client notices, and the rejoin's syncs then roll
the client back to the server's older state. Both sides now keep a sequence:

- **Hello** `outbox: 1` — the client stamps one-shots and replays them. Absent (an older
  client, every sim peer): nothing below happens.
- **Welcome** `flags.oseq` — the highest seq applied for this CHARACTER (`doc.oseq`, persisted
  in the same doc row as the state those events wrote, so a restart neither replays nor loses).
  Sent only to an outbox client. The client's next stamp is above it; held events at or below it
  are dropped (their ack was lost).
- **Stamp** — a covered event's LSER body carries `oseq=<int>` (per character, +1 each). The
  server strips it before the handler: `seq <= applied` is a duplicate (acked again, not
  applied); `applied+1` applies; higher applies too and logs `outbox.gap` (the client's outbox
  overflowed). A refused event still counts as applied. `omwmp_outbox_events_total{verdict}`.
- **`{"t":"Ack","seq":<int>}`** (S→C, session tier) — cumulative, batched (≤ one per 200 ms).
- **Replay** — after `SessionReady` (same socket, so the server is IN_WORLD) the client sends
  every un-acked event in seq order, ahead of anything newer, paced at 20/s (burst 30) inside
  `msgsPerSec`. The client holds at most 600 events / ~192 KB; when full it drops the oldest and
  tells the player once. A Welcome for another character empties it. Rolled back to a server
  without `flags.oseq`: what was held is sent once, unstamped.
- **Syncs name their seq** — `JournalSync.oseq` and `GlobalVarSync.oseq` (outbox clients only).
  The client keeps its OWN value for a quest / global / faction / bounty that it still holds
  un-acked above that seq (or wrote while not connected) instead of regressing; everything else
  takes the server's value as before (staff edits, party credit). After the ack covering a
  replayed cell edit (`ObjectLock`, `ObjectEnabled`, `ScriptEffect`, `ObjectPose`,
  `ContainerOpRequest`, `BarterDone`) the client sends `ResyncRequest` for that cell, so the
  cell state the resume sent (older) is replaced.
- **Liveness** — while Joined the client sends `SessionPing` every 3 s and presumes the
  connection dead after 12 s of SILENCE (no frame received), counted in real-time steps capped
  at 1 s per tick: a long frame (a cell load) or a throttled hidden tab cannot add up to it. It
  then hangs up and redials (silently: the page shows a "Reconnecting" screen only past 5 s,
  OT3-1034); one-shots wait in the outbox meanwhile.

Every client→server event the Lua client sends, by kind:

| kind | events | outbox |
|---|---|---|
| one-shot, saved progress | `JournalEntry`, `JournalWritten`, `GlobalVarUpdate`, `FactionUpdate`, `CrimeUpdate` (its own `base` semantics unchanged), `TopicsLearned`, `DialogueMenu`, `MemberVarUpdate`, `PlayerTalkedTo`, `PlayerBooksRead`, `PlayerSpellbook`, `PlayerBarsOwed`, `PlayerDeath` (the edge; the 5 s re-send while dead is plain), `WorldTimeRequest` (rest), `WorldMapExplored`, `MapShown`, `WorldModRegion`, `ActorDisposition` from a conversation's end | stamped |
| one-shot, items and cell state | `PlayerItemAcquired`, `ItemGain`, `ContainerOpRequest`, `BarterDone`, `ObjectSpawnRequest` (a drop; a script's placement or actor spawn), `ObjectLock`, `ObjectEnabled`, `ScriptEffect`, `ObjectPose` | stamped; the ack covering a replayed one re-asks that cell (`ResyncRequest`) |
| re-declared from state after every (re)join | `PlayerInventory`, `PlayerEquipment`, `PlayerSkills`, `PlayerAttributes`, `PlayerLevel`, `PlayerMark`, `PlayerStatsDynamic`, `PlayerActiveSpells`, `PlayerAppearance`, `PlayerCellChange`, `ChargenComplete`, `GlobalScriptsUpdate`, `RecordCreate` (re-registered on the next use), `WorldRegionChange`, `ClientVisibility`, `UiBusy`, `SetAvailability` | not stamped |
| request whose native action waits for the answer | `ObjectTakeRequest` (a granted take whose answer was lost comes back through `invSrv`, below), `ContainerOpen`, `DialogueLock`, `ResyncRequest`, `ActorForkRequest`, `CharacterCreate`, `ProfileSetup`, the trade / mail / party / friend / duel / report / downed-revive ops, `TradeApplied` (the trade is already written; `invSrv`) | not stamped |
| trigger for the world peer | `ScriptActivate`, `ScriptDefaultActivate`, `ScriptStart`, `PeerScriptStart`, `ObjectActivated` | not stamped (a replay seconds later would run a script in a world that moved on) |
| real-time / holder streams | movement, `CombatHit` / `CombatCast` / `CombatSpellHit`, `AvatarSkillUse`, `AvatarBlow`, `ChatSend`, `DoorState`, `ScriptSound`, `WorldWeather`, `WorldWeatherScript`, every `Actor*` a holder sends (`ActorDeath` is re-declared by the death edge when a holder tracks the corpse again; its epoch-checked claim could not be replayed), `ObjectDelete`, `Avatar*Batch` / `PlayerCrime` / `PlayerArrest` (sim peer only) | not stamped |

- **The Ack follows the disk.** The server sends an Ack only when the character's doc (which holds
  `oseq` and what the event wrote, one transaction with its fact rows) has no write pending: it
  waits for the doc's own flush (`[persist] progressFlushMs`, 1.5 s) and writes it itself after
  3 s. The Welcome's `flags.oseq` is written before it is sent. A crash therefore never loses an
  event the client has already forgotten.
- **A replayed conversation result.** `ActorDisposition` needs the sender to be talking to the
  NPC, and the lock went with the dropped session. The server remembers, for 120 s and per
  character, which NPCs a closing outbox session was talking to, and admits one
  `ActorDisposition` for each on the next session.
- **A replayed drop** keeps its `tempId`: the client holds the dropped object across the
  reconnect, and the replay's `ObjectSpawnAck` adopts it instead of the `ObjectPlace` building
  a second copy.
- Not carried across a PAGE reload: the outbox lives in the engine's memory. A reload joins from
  the server's state (the cold restore), as before.

**Warm-resume inventory.** The Welcome's `playerRecord.invSrv` (outbox clients) lists the record
ids whose count the SERVER changed since the character's last accepted `PlayerInventory` (a
trade's apply, a container take/put, a drop: `doc.invSrv`, cleared by each accepted
declaration). A client whose engine already holds this character (a redial, not a page load)
brings only those ids to the record's count, both ways, and leaves every other id alone (its
next declaration reports it through the normal checks). It no longer grants a "shortfall"
against a record older than its own pack. A cold boot (a page load) restores as before.

**What was given into a dead line (finding 1381).** `AdminGive` and `SelfRaise` carry a name, `k`. What the server gave or
raised and no declaration has shown when the session ends is counted in the record's `inventory` and `stats`, and listed in
the Welcome's `playerRecord.gives` (`[{k?, id, n, line?}]`) and `playerRecord.raises` (`[{k, add}]`) until the next accepted
`PlayerInventory`. A client whose engine already holds this character adds the entries whose `k` it has not had to its own
pack and sheet; it adds none of an id in `invSrv` (the record's count has it), and none with `line` (its own quest line
gave that). A cold boot adds nothing: the record counts them. A `PlayerItemAcquired` for a listed give is absorbed once.

**What was refused and not heard (finding 2515).** `playerRecord.saidNo` (outbox clients) names the `ContainerOpRequest` and
`ObjectTakeRequest` moves of this character refused in the last ten minutes, as `<oseq>.<opId>.<itemId, lower case>`; `[]` = none.
Their things are in the record already (`invSrv`). A client that still waits for the answer to a move at or below the Welcome's
`oseq` takes it for refused if it is named and for landed if it is not, once, and settles the gold of the trade it belonged to.

**What the server took out of the book (finding 1383).** `playerRecord.spellsGone` lists the spells a friend's cure or a credited
stage took out and no `PlayerSpellbook` has named since. A client that keeps its own book over the record's takes them off and
reports them as removed, which ends the entry.

**A paid fine (finding 1440).** A `CrimeUpdate` that lowers the bounty stands only out of a conversation or an arrest. In the first minute
of a session the one the session before was cut in counts too, once (`lawTalk` on the character's record).

**Faction credits (finding 1385).** `FactionUpdate.add` (S→C) carries a name, `k`. `playerRecord.standings`
(`[{k, at, factionId, rank, add}]`) lists the credits of friends' steps until a `PlayerInventory` is accepted ten seconds after them.
A client with an unheard `FactionUpdate` of its own for that faction keeps its numbers over the record's, lays on the credits it has
not had and says the sum. `FactionUpdate.had` (C→S, `[k, ...]`, at most 8) names the credits those numbers have in.

**Credits for what the server wrote itself (OT3-673).** A `PlayerItemAcquired` for items the
server already put in the record (a container take, a pickup, what a trade's `TradeApply` adds)
is absorbed, not credited again. Across a session break the same holds by `invSrv`: until a
session's first accepted `PlayerInventory`, a `PlayerItemAcquired` for an id listed in the
record's `invSrv` (a replay from the outbox of the session that died) is ignored; the record's
count stands for those ids.
Except one with `script=true` (finding 1384): what a quest line gave is no copy of what the server moved. On both ways back the
client counts its unheard `script` reports on top of the record, less the `line` entries of `gives`.

## Single sign-on (Phase B)

SSO runs **alongside** account+password, never instead of it (`[auth] allowPasswordLogin`,
default `true`). The browser half is OAuth 2.0 **Authorization Code + PKCE (S256)**;
implicit is not implemented and will not be (RFC 9700 §2.1.2). The relay is a
**Backend-For-Frontend**: it performs the code→token exchange itself, holding the client
secret, so the provider's access/refresh/ID tokens NEVER reach the browser and never enter
this protocol. Accounts are keyed on `(iss, sub)` — never on email, which is mutable and
re-assignable; no email scope is requested.

HTTP routes (all `GET`):

- `/auth/providers` → `{providers:[…], allowPasswordLogin, allowRegistration, inviteRequired,
  inviteHelpUrl, hostedFiles}` (public, CORS, so a client can render login buttons).
  `hostedFiles` (OT3-1011) says who plays from the server's own game files with no upload:
  `"all"` (`[content] serveToAll`), `"invited"` (`[content] serveToInvited`) or `"none"`.
- `/auth/:provider/start[?invite=…][&second=1][&pick=1]` → `302` to the provider (`pick`: it asks
  which account). PKCE verifier, `state` and
  `nonce` are minted server-side; `state` is mirrored into an `httpOnly; SameSite=Lax;
  Path=/auth` cookie (`omwmp_oauth_<first 12 characters of the state>`, one per round trip) and the callback requires both.
- `/auth/:provider/callback` → server-side code exchange, ID-token verification (RS256 only,
  against the provider JWKS, checking `iss`/`aud`/`exp`/`nbf`/`nonce`), then `302` back to
  `[auth] returnUrl` with the result in the **URL fragment**:
  `#mpticket=…` (success) · `#mperror=<code>` · `#mplink=<provider>`. `invite_locked` adds
  `&mpwait=<seconds>`; `other_provider` (this verified e-mail has an account made with another
  provider; `second=1` asks for a second one all the same) adds `&mpwith=<theirs>&mpfor=<this>`.
  A fragment is never logged, cached or sent in a `Referer`; a `return` parameter from the
  caller is ignored, so this is not an open redirector.
- `/auth/link/:provider?session=<sessionToken>` → same round trip, but binds the identity to
  the account holding that live game session. Refused with `#mperror=link_conflict` when the
  identity already belongs to a different account. One account, several providers.

`mpticket` is a **one-time, ≤60 s, 256-bit** login ticket. The client sends it as
`{"t":"SessionLoginTicket","ticket":"…"}` in `HELLO_OK`, exactly where a `SessionLoginRequest`
would go; the server claims it (single use), resolves the account and answers `SessionWelcome`
as usual. Bans are re-checked **against the resolved account** at redemption, so a ticket
minted before a ban is still refused with `BANNED`. Identities live in
`<dataDir>/identities/<sha256(iss\nsub)>.json` and are erased with the account.

`GET /status` (public, `access-control-allow-origin: *`) is the lobby payload:
`{name, motd, players[{id,name,cellKey,level?}], playerCount, maxPlayers, contentPolicy,
enginePolicy, requiresPassword, allowsRegistration, pvp, uptime, version}` — no IPs, no
account data. `GET /healthz` → `ok`.

## Social layer (Phase C)

Design and rationale in `docs/PHASE-C-SOCIAL.md`.

Identity is the **account key** (`acct`) throughout, never the player id: ids are
per-session, so an id-keyed friendship would expire on every reconnect. The live
`playerId` rides alongside and only while the friend is online.

Client → server (event tier). `name` is a typed display name; `acct` is an account id
returned by a previous `FriendList`.

OT3-278: every account id another client receives (`FriendList` rows, `PresenceUpdate.acct`,
`PresenceDelta`, `FriendRequestReceived`/`InviteReceived`/`PartyInviteReceived.fromAcct`,
`PartyState.leader`/`members[].acct`/`phase.anchor`, `PartyUpdate`, `PartyFinder`,
`PartyFollowPrompt.leaderAcct`, `PhaseShift.anchor`, the `SocialResult.detail` of
`PartyDecline`/`PartyFollowDecline`) is an OPAQUE id (`p` + 20 hex, an HMAC of the account key
under a per-world-process secret): stable while that world process runs, meaningless outside
it. It is never the account key, which for a password account is the login name. Clients
echo it back in `acct` unchanged; the server maps it back (a raw key is still accepted). Display
names never fall back to the key (`Someone`).

- `FriendRequest{name}` · `FriendAccept{name|acct}` · `FriendRemove{acct}` — accept takes the
  sender's NAME from the panel (the account key is not on the wire) and resolves it against
  the shared account index, so a request from someone in their own world can be accepted.
- `BlockAdd{name}` · `BlockRemove{acct}`
- `InviteSend{acct}` · `InviteAccept{acct}` — travel-to invite, answered by `InviteAccepted`
  (or `SocialResult{op="InviteAccept", ok=false}` when the inviter is gone).
- `PresenceMode{mode}` — one of `public` `friends` `private`
- `SetAvailability{state}` — `online` | `offline`: the where-am-I switcher's "appear
  offline"; friends get a `PresenceUpdate`.
- `MuteAdd{name}` · `MuteRemove{acct}`
- `ReportPlayer{name, reason}` — files a moderation report with the target's current cell and
  the last `[moderation] contextLines` chat lines (`reason` ≤500 chars; one report per
  reporter→target pair per cooldown). An OFFLINE name is accepted and recorded as typed (the
  griefer who logs off the moment they are done is the ordinary case). This is the only way
  to report; there is no typed command. (A `voice` flag used to ride here; nothing ever set
  it — dropped, #402.)

Server → client:

- `FriendList{friends:[{acct, name, online, playerId?, cellKey?}], blocked:[{acct, name}],
  muted:[{acct, name}], requests:[{acct, name}], invites:[{acct, name}],
  partyInvites:[{acct, name}]}` — full snapshot, sent
  on join, after any mutation, and on the presence heartbeat (the client rebuilds its panel from
  it; there is no incremental form). `blocked` and `muted` are the player's own lists, so the
  panel can offer the way back.

  `requests` and `invites` are what is WAITING for this player, and the snapshot is what
  actually delivers them. `FriendRequestReceived` and `InviteReceived` only reach a target who
  is in the sender's world, and two people each in their own game is the ordinary case — so
  without these fields a friend request or an invite sent across worlds was stored and never
  mentioned until the recipient next reconnected. Blocked senders are filtered out of both.
  `partyInvites` are the party invites that can be answered now (finding 1100): the client drops
  the card of one that ran out. `PartyInviteReceived{fromAcct, fromName, fresh?}` still brings a
  new one at once; `fresh` says none stood when it was sent. `presence` and `availability` are the
  player's own stored settings (finding 1101), so the panel shows the ones that are in force.
- `PresenceUpdate{acct, online, playerId?}`
- `FriendRequestReceived{fromAcct, fromName}` · `InviteReceived{fromAcct, fromName}` — both
  are pushed only when the sender is in the RECIPIENT'S world. The `FriendList` snapshot
  carries pending requests and invites for everyone else, and the presence heartbeat
  resends it, so a request or invite from a friend in their own game arrives while the
  recipient is online rather than on their next reconnect.
- `InviteAccepted{cellKey, x, y, z}` — the host's live position, resolved server-side.
  The client travels to THIS rather than to a coordinate it chose: the server is the only
  party that knows where the host actually is.
- `SocialResult{op, ok, detail}` — sent for every client→server op above. A refused action
  must never be silent; a friend request that does nothing is indistinguishable from a
  broken server.

Rules the implementation must honour, each because getting it wrong is silent rather than
loud:

- Identity is the **account id**, never the display name. Names are mutable and reusable, so
  a name-keyed friendship silently re-points at whoever holds the name next.
- **Blocks outrank friendship and invites, in both directions**, and cannot be defeated by
  the blocked party re-requesting.
- `cellKey` in `FriendList` **leaks location** and is therefore friends-only — never
  returned to a stranger, and never to someone the player has blocked.
- Presence must flip on an abrupt **drop**, not only a clean logout; the reconnect path is
  where presence goes stale.
- Invites expire and are capped per sender, or the channel is a spam vector.
- Friendship is stored **once per pair** (lower account id first). Two rows per friendship
  lets a half-applied mutation leave A friends with B but not the reverse.
- **Presence mode is a server-enforced privacy control**, not a client preference. Every
  path that could disclose a location or deliver an invite goes through one check, so a new
  surface cannot accidentally leak what a player asked to hide. `private` hides you from
  **friends too** and refuses invites outright — a mode that only hid you from strangers
  would be indistinguishable from the default. It is the one social field that persists.

### Parties, looking-for-group, PvP consent (added to this registry 2026-11-12)

These were live in the code (`src/core/social.ts`, `src/core/pvp-consent.ts`) but missing here.
Bodies are as the handlers read them; anything not listed is unverified.

Client → server:

- `PartyInvite{name|acct}` · `PartyAccept{acct}` · `PartyDecline{acct}` · `PartyKick{name|acct}` ·
  `PartyLead{name|acct}` · `PartySync{name|acct}` · `PartyLeave{}`. Each is answered by
  `SocialResult{op=<name>, ok, detail}` (a decline's `detail` is the inviter's account, so the
  client can drop that card). `PartySync` lines the party's world up on the named member
  (see docs/WORLD-MODEL.md, Parties). OT3-278: a `PartyInvite` or a `FriendRequest` is
  refused with `detail="too_many_requests"` when the same sender asked the same target in the
  last 30 s, the sender sent 10 in the last 10 min, or the target received 6 from non-friends
  in the last 10 min; a `FriendRequest` to a `private` player is refused with `private`
  (answering their own request still works).
- Away leader (OT3-278): a leader offline `[limits] partyLeadGraceSec` (120 s) hands the lead to
  the longest-present online member; a synced anchor offline as long is cleared. Members get a
  `ChatMessage{channel="server"}` line and a fresh `PartyState` (and `PhaseShift` when their
  world changes). The synced anchor and the LFG flags are persisted. The time begins again when
  nobody of the party was here for as long (finding 2623).
- `PartyTravel{state=<cell left>, value=<fare>}` — the leader's client saw itself travel
  (OT3-79); members get `PartyFollowPrompt`.
- `PartyFollow{acct}` · `PartyFollowDecline{acct}` — a member's answer to the prompt. OT3-450: the
  server takes the fare off the member's server-side pack first (a `TradeApply{id=0, remove=[gold],
  add=[]}` tells the client, ledger `server:party_fare`) and answers `PartyFollowGo{cellKey,x,y,z,
  fare=0, paid}`; a member who cannot cover it gets `SocialResult{op=PartyFollow, detail=cannot_afford}`.
- `InspectPlayer{name | acct}` — OT3-450: inspect a character. `[social] inspect` (off|party|friends|all,
  default party) decides who may; answered `InspectResult{acct, name, level, race, class, equipped=[recordId]}`
  (only what is visible on the body), or `SocialResult{op=InspectPlayer, detail=disabled|self|no_such_player|
  not_allowed|not_online|too_many_requests}`. A stranger is told not_allowed whether the target is online or
  not; one answer per second and 15 a minute per inspector.
- `SummonRequest{acct | name}` — OT3-450, `[social] summonFriend` (default off): ask a party member to come to
  you. The target gets `PartyFollowPrompt{leaderAcct, leaderName, fare=[social] summonFare, summon=true}` and
  answers with `PartyFollow` as for group travel (the server takes the fare from the target, then
  `PartyFollowGo` to the summoner's live spot). Refused with `disabled|self|not_in_party|not_online|blocked|
  in_combat|jailed|no_teleport|cooldown`; combat, jail, downed and the cell are checked again at the answer.
  `SessionWelcome.flags` carries `inspect` (the mode) and `summon` (bool) so the page offers only what is on.
- `SetLfg{state="on"|"off"}` · `LfgQuery{}` — looking for a group (OT3-73, persisted since OT3-278); both
  answered with `PartyFinder`.
- `MentorOptIn{state}` — answered by `SocialResult`.
- `DuelRequest{name}` · `PvpFlag{state}` — PvP consent (`src/core/pvp-consent.ts`).

Server → client:

- `PartyInviteReceived{fromAcct, fromName}`.
- `PartyState{id, leader, youLead, phase={anchor, anchorName, youAnchor, …}, members=[…]}` — full
  snapshot after any party change; `{id=0, leader='', members={}}` = no party.
- `PartyFollowPrompt{leaderAcct, leaderName, fare, summon?}` · `PartyFollowGo{cellKey, x, y, z, fare, paid?}`.
- `PartyFinder{nudge, lfg, players=[…]}`.
- `PhaseShift{reason, viewing="party"|"own", …hint}` — the player's world changed (they joined,
  left or re-synced a party); the cell deltas follow (server.ts deliverShift, OT3-273).

### Fellowships (OT3-650, OT3-424)

A fellowship is a named, persistent friend group: a roster with online state and one chat
channel (`ChatSend{channel="fellowship"}`), stored in `social.sqlite` (`fellowship`,
`fellowship_member`, `fellowship_invite`; the channel's scrollback is `chat_history` scope
`fellowship:<id>`, replayed on join with the other channels). One fellowship per account, at
most 30 members (`FELLOWSHIP_MAX`). It outlives logout, restart and deploy; it ends when its
leader disbands it or its last member leaves (the scrollback and pending invites go with it).
Account erasure removes the member and their invites and passes a lead on.

Client → server (each answered by `SocialResult{op=<name>, ok, detail}`):

- `FellowshipCreate{name}` — 3-24 letters, digits, spaces, `'` and `-`, starting with a letter or
  digit; unique ignoring case; refused `bad_name` (also when the `[limits] chatFilterWords`
  filter would mask it), `name_taken`, `in_fellowship`.
- `FellowshipInvite{name|acct}` — leader only (`not_leader`, `not_in_fellowship`,
  `fellowship_full`, `in_fellowship` when already a member, `too_many_requests` under the
  party/friend spam limits). A friend may be invited while offline (the invite waits 7 days);
  a stranger only while in this world. A block either way, `private`, or an absent stranger all
  answer `not_online`.
- `FellowshipAccept{id}` · `FellowshipDecline{id}` — `id` is the fellowship's (number or string).
  Accept refuses `no_request` (expired, or the inviter blocked you since), `in_fellowship`,
  `fellowship_full`.
- `FellowshipKick{name|acct}` · `FellowshipLead{name|acct}` · `FellowshipDisband{}` — leader only.
- `FellowshipLeave{}` — the leader leaving passes the lead to the longest-standing member.

Server → client:

- `FellowshipState{id, name, leader, youLead, members=[{acct, name, online, leader?, playerId?}],
  invites=[{id, name, fromAcct, fromName}]}` — full snapshot on join, after every change, and when
  a member comes online or goes offline; `id=0` = in no fellowship (`invites` still lists what
  waits). `online` follows the friend-row rule (the Offline setting reads offline); no location.
- `FellowshipInviteReceived{id, name, fromAcct, fromName}` — pushed when the invitee is in this
  world; otherwise the next `FellowshipState` carries it.

### Faction chat channels (OT3-650, OT3-424)

One channel per in-game faction. There is nothing to join: a character may read and speak on a
faction's channel while its OWN standing (`PlayerDoc.factions`, from `FactionUpdate`) says it is
a member: rank ≥ 1 after the unverified cap (`factionsUnverified`, as on nameplates) and not
expelled. Checked when a line is sent and for every listener, so an expulsion takes the channel
away with the update that expels (`src/core/factionchat.ts`).

- `ChatSend{channel="faction", faction|to=<faction id>, text}` — refused with a server whisper
  ("not a member") otherwise. Held to the wide-chat budget and line length (OT3-583), filtered
  (`[limits] chatFilterWords`/links) and logged to moderation as channel `faction:<id>`, like the
  public channels (OT3-185); mutes and blocks are honoured at delivery.
- `ChatMessage{channel="faction", faction=<the doc's id>, rank=<the speaker's 1-based rank>, from,
  fromId, text}` — to every member in the world. Kept as `chat_history` scope
  `faction:<lower-case id>` and replayed on join to current members (without `rank`).
- `FactionChannels{channels=[{id, rank}]}` (S→C) — the channels this character may use, sent from
  the 2 s tick when the set changes (and once after each join). The client names the faction and
  the rank from its own game data (`core.factions`), as for `PlayerTitles`.

Storage is `node:sqlite` in the existing data dir. This is only correct because the world
is single-process; if the map is ever region-sharded across processes, the social data has
to move out to a shared service first.

## Server-to-client replies and pushes

These are sent by the server and were, until now, documented only in the source. They are
listed here so the wire surface has one complete index: a coverage audit built from this file
silently skipped every one of them.

| name | dir | body |
|---|---|---|
| `CombatRefused` | S→C | `{reason=string}` — an M5 attack the server would not apply (rate, shape, PvP veto). Told rather than dropped, so a swing that does nothing is explainable |
| `WorldTimeRefused` | S→C | `{reason=string, reasonCode=string?, reasonArgs=table?}` (OT3-721: coded) — the `[rules] timeSkip` refusal. A Rest that silently does nothing gets pressed again and reported as a bug |
| `ObjectSpawnRefused` | S→C | `{tempId=number, ok=bool, reason=string}` — M3 drop conservation and placement refusals |
| `ObjectTakeResult` | S→C | `{opId=number, ok=bool, reason=string?}` — the paired answer to `ObjectTakeRequest`; always sent, so a client never waits |
| `CellSnapshotReplace` | S→C | `{cellKey=string, placed={…}, deleted={…}}` — the restored cell truth pushed straight after a `WorldCellReset`, so a reset is transparent rather than a kick. OT3-266: one frame per fact group (see below), the peer's with `phaseRefs` |
| per-viewer cell state (OT3-266) | S→C | A human's `WorldCellState`/`CellSnapshotReplace` is the base with the viewing character's facts (a stronghold guest: the host's) laid over it: `dead`/`disabled` → `disabled`, `enabled` → `enabled`, `moved` same cell → `moved[ref]={x,y,z,rotZ}`, `moved` to another cell → `disabled` here (destination not expressed yet), `lock` → `locks`; `invDelta` not presented (P10). A fact change while the viewer can see the cell arrives to them alone as `ObjectEnabled`/`ObjectMove`/`ObjectLock` with `byId=0`. A shared `ObjectEnabled`/`ObjectMove`/`ObjectLock` relay is withheld from a viewer whose fact owns that field of that ref |
| `QuestSpawn` | S→C on cell entry, or on a client's actor spawn request | `{recordId=string, questId=string?, cellKey=string, forId=u16?, x=, y=, z=, count=?}` — the operator's quest-repair rules replacing an object the character still needs; or (backlog 214) a client's `ObjectSpawnRequest{actor=true, …}` (a `PlaceAtPC` its engine declined to build) forwarded to the cell's holder with its spot, 10/min per player, refused with `ObjectSpawnRefused{reason='rate'}` past that OT3-278 (`[sharing] privateScriptSpawns`, default on): to a sim-peer holder it also carries `private=true` and `phase=string?` (the asker's peer phase key); the peer tags the actor with that phase and names it back with `ObjectSpawnRequest{actor=true, forId}`. The server honours a `forId` only for an ask it forwarded in the last 60 s: the `placed` row then has a server-side owner (never on the wire), and `ObjectPlace`, `WorldCellState`/`CellSnapshotReplace` rows and `refPresentFor` requests include it only for viewers of the owner's world (the owner and party members following them). No cross-player dedupe; removed (`ObjectDelete`) when the owner leaves the world or after 15 min (`omwmp_private_spawns_total`). The peer removes, unnamed, an actor its own engine placed by script (`mp.takeScriptPlaced`): the client's copy already asked. |
| `SimReady` | S→C | `{ready=bool}` — whether a world peer is simulating yet |
| `SimAnchors` | S→PEER | `{anchors={{x,y,z,idle=true?}, …}, interiors={cellKey, …}, place={cellKey, x,y,z}?}` — the cells the peer is to simulate (exterior anchor points + interior names) and where its dummy stands. A live anchor loads and ticks the 3x3 around it; one flagged `idle` (OT3-288: an exterior empty for `[simPeer].anchorRingIdleSec`, still within `anchorIdleSec`) keeps only its own cell loaded, with no ring, no navmesh grid and no processing range |
| `AvatarRestore` | S→PEER | `{id=int, hp?, mp?, ft?, kd?, ad?, cure?}` — a client restore the peer applies explicitly: bars as `{c, b, g}` (the avatar ADDS the gain `g`); `kd` the owner's fall knocked them down; `ad={[attr]={to, by}}` (OT3-300) the owner's `<attr>_damage` fell without a relayed effect (a shrine, a dialogue service, a script) — the body lowers it by at most `by` and never below `to`; `cure={spellId, …}` (OT3-300) spells the owner's book dropped that the record held — taken off the body whoever granted them, and a peer `spellsAdd` of one within 5 s is dropped as taken before the cure. With no body built yet (a handover) the peer folds all of it into the held doc's seed |

**OT3-616: `SelfSpells.remove`.** `SelfSpells` (S→C) is `{add={id,…}?, remove={id,…}?, quiet=bool?}`. `remove` names spells the client declared (`PlayerSpellbook.add`) that the server did not keep: a spell a dead NPC's OnDeath script gave a bystander's own engine under `killEffectCheck = "enforce"` (core/killeffects.ts `allowSpell`). The client takes them off its book; a client that predates it keeps them until relog.

**OT3-2545: `SelfRaise`, and `JournalEntry.stored`.** `SelfRaise` (S→C, owner) is `{k=string, add={["reputation"|"skills:<id>"|"attributes:<id>"]=number, …}}`: what a quest line adds to the character's own numbers, for a page that did not run the line (a friend credited with the stage, or a replayed stage). The record has it already (core/stageraises.ts); the client adds it to its body once and declares its new totals. To somebody who is talking it is sent a moment later, and not at all when a line on their own page has written the stage by then (finding 2220). `stored=true` on a `JournalEntry` (C→S) says that the outbox of an earlier page kept this entry, so this page never ran the line. A client that predates `SelfRaise` ignores it.

**OT3-322: the cure check (core/curecheck.ts).** A client-declared fall of `<attr>_damage` (PlayerAttributes) or a curable spell (disease, blight) leaving the book (PlayerSpellbook) reaches the avatar (`AvatarRestore.ad`/`cure`) only with a cause the server saw in the last 20 s that cures THAT: a cause carries `[effect, attribute]` pairs from the content table (`effects`, `objectEffects`, `dialogueEffects`; tools/gen-content-table.mjs). Causes: `effect` (an accepted PlayerActiveSpells add: the record's effects at the named indexes), `item` (an id's count fell in PlayerInventory), `charge` (an itemStates charge fell), `cast` (magicka spent, with the effects of the spells pressed in CombatCast in the 3 s before), `activate` (ObjectActivated `rid`), `dialogue` (DialogueLock `rid` held or released in the last 20 s; a `@dialogue:<speaker>` ScriptEffect), `rest` (≥1 h) and `level` (any attribute), `quest` (a JournalEntry: anything). An attribute cure needs Restore Attribute (74) of that attribute; a disease Cure Common Disease (69), a blight Cure Blight Disease (70). A cause whose id the table does not know (an older table, an unknown or custom id with no effect list) matches anything. Always refused: a cure within 5 s of the avatar being hurt without a matching relayed `effect`; more than 4 cures of one attribute a minute that no cause with known effects explains; an ability/vampirism/lycanthropy/corprus removal without a journal write, and a curse removal without a journal write or a known Remove Curse (100) effect. `[limits] cureCheck = "enforce"` also refuses a cure with no cause (`*_nocause`) or only non-matching ones (`*_mismatch`); `observe` counts them (`omwmp_cure_refused_total{kind="*_observed"}`) and applies them. A cure without its cause yet (enforce, or mid-fight in either mode) waits 3 s with the record unchanged: its cause applies it, else it is refused and the client corrected back. Refused: S→C `SelfAttrDamage {damage={[attr]=n}}` (the record's damage) or `SelfSpells {add={id}, quiet=true}`. Cause reports classify only; none grants anything.
| `AvatarResurrect` | S→PEER | `{id=int, …}` — the peer-side half of a respawn |
| `AvatarProtect` | S→PEER | `{id=int, ms=int}` — finding 1306: a story movie plays for this player: nothing hurts the avatar for `ms` (25000, said again every 10 s while it plays), no new fight picks it and running ones on it end. Bars, poisons and diseases stay as they are. `ms=0`: over. Sent to every region peer; one without the body keeps nothing |
| `AvatarActiveSpells` / `SelfActiveSpells` / `SelfSpells` / `SelfSkillUse` / `SelfItemStates` / `SelfStats` | S→C | see §M2 and §Phase 4A/4D — the owner-only (`Self*`) and observer (`Avatar*`) halves of the peer's reports |
| `ActorStripLoot` | S→C cell-wide | `{ref|net, cellKey, reason="unique"}` — see §M4 `ActorDeath` |
| `PlayerCrime` / `PlayerArrest` | S→C (owner) | see §M6 — the peer's crime and arrest reports, forwarded to the wanted player |
| `StateRefused` | S→C | `{kind=string, why=string}` — see §M0 |
| `RecordCreateRefused` | S→C | `{tempId, reason}` — an M7 record create refused: `beyond caps` (a number over the vanilla line; for a potion, stronger than this character can brew: src/core/brewlimit.ts), `invalid field` (a field the kind does not carry, `mwscript`, an `enchant` that is not a custom enchantment the player made or was shown, a non-finite number, a bad mesh/icon path: src/core/recordschema.ts), `record quota reached`, `record ceiling reached` |
| `TimeOffset` | S→C | `{hours, sky?, clock?, split?}` — this character's own clock offset at join and after each rest (OT3-108: a Rest/Wait moves only the rester's clock). OT3-278: `sky` is the part the drawn sky shows — whole days under `[rules] restSky = "shared"` (default), so every screen shows the shared sun the peer burns a vampire by; all of `hours` under `"personal"`. OT3-1096: `clock` is the part the client's clock applies (GameHour, Day, Month, Year, DaysPassed as scripts and dialogue read them): all of `hours` under `[rules] restClock = "character"` (default), `sky` under `"sky"`; `split: true` when the two differ by rule, and the engine then draws its sky `clock - sky` hours behind its clock (`mp.setSkyLagHours`). A client before OT3-1096 reads `sky` as its clock; one before OT3-278 reads `hours` |
| `SelfTalkedTo` | S→C (owner, LSER) | `{list={ref, …}}` — the NPCs this character has talked to, at join (backlog 230) |
| `PlayerTitles` | S→C | `{titles=[{id, faction?, rank?, level?, friend?}]}` — faction titles for nameplates, on change (OT3-99, src/core/titles.ts). OT3-504: per recipient, `level` only where `[presence] plateLevel` lets this recipient see it (party, friends or all; default party) and `friend: true` only on the recipient's own friends (`friendCue`, default on) |
| `ObjectRelocate` | S→C (the fact's viewers) | `{ref…, refKey, cellKey=<to>, from, x, y, z, rotZ}` — a per-character fact moved an object to another cell (OT3-271); viewers of both cells move their own copy |
| `PlayerBusy` | S→PEER | `{id, busy}` — the edge of the player's presence flag (OT3-105, OT3-278 `[presence]`): peer AI starts no NEW fight with a busy avatar; running fights go on. Sent to every region peer |
| `UiBusy` | C→S | `{busy=bool, kind='ui'\|'loading'?}` (OT3-278). `ui` (default): any UI mode is open (engine window, an input-taking page overlay, a script button box); the client RENEWS `busy=true` every 20 s and the server lets a claim lapse after `[presence] busyRenewSec`. `loading`: a teleport door was used and the load is about to block (`busy=true` only); arrival grace runs until `arrivalGraceSec` after the next PlayerCellChange to another cell, capped at `arrivalCapSec` from the door, and ends on the player's own attack/cast. Effective busy also covers a hidden tab (`ClientVisibility`). Busy is cancelled while the player was hit or attacked within `recentCombatSec`, or sends movement/attack input (within 2 s). While busy: no new NPC fight, PvP hits dropped (`combat.dropped` reason `target is busy`), `DuelRequest` refused. Older clients sending only edges keep working (their claim lapses after 45 s) |
| `PlayerBusyMarks` | S→C (all in-world players) | `{marks={{id=int, mark='busy'\|'away'\|'afk'}, …}}` — the full set, on change and every 10 s while not empty (an empty set clears). Drawn on nameplates: `...`, `(away)` (hidden tab past `hiddenAwaySec`), `(AFK)` (busy with no activity for `afkMin`) |
| `VariantRehome` | S→PEER | `{ref, phase, toCellKey, toPhase}` — a private actor copy crossed a cell border; the peer re-files it before the new cell's state arrives (OT3-271) |

## Client-side integration contract (M0)

- Join URL: `index.html?...&mp=<ws(s)-url>&name=<display-name>`; boot JS sets
  `ENV.OPENMW_MP_URL` / `OPENMW_MP_NAME` and appends `content=mp.omwscripts`.
- The page bridge (the HTML overlays and `wasm-build/mp-harness.mjs` both use it):
  `window.omw.state` is what Lua mirrors with `mp.set(key, value)` (`state`, `playerId`,
  `players`, `chatLog`, `friends`, …); `window.omw.send(text)` queues a command string
  for Lua, which drains the whole queue each frame (`mp.pollCommands`) and acks each entry
  (`mp.emit('ack', {id, ok, detail})`), so the returned promise resolves once the command
  has actually run; `window.omw.on(name, fn)` hears any event Lua emits;
  `&mpauto=1&mpuser=<account>` auto-registers/logs in with a fixed harness password.

### Economy fixes 2, 5, 6 (item moves vs. trade)
- `ContainerOpRequest op="put"` takes the item off the server's copy of the pack when it ARRIVES (wire order); a refused put gives it back. New refusals: `reason="trade_locked"` (the stack is offered in your open trade), `reason="unowned"` (a put into a shared merchant row of an item the pack does not hold or an unknown id, `[economy] refuseUnownedPuts`; or into any container during a trade's apply hold).
- `ObjectSpawnRequest` with `fromInventory` of an offered stack: `ObjectSpawnRefused{reason="trade_locked"}`.
- `ObjectSpawnRequest{actor=true}` from a human also carries a REST AMBUSH (OT3-505): in a peer-simulated cell the sleeper's engine rolls the region's sleep creature when the rest begins (its own level), interrupts the rest only when the roll named one, and asks for that creature 220 units ahead of the sleeper, through the same note a script's PlaceAtPC leaves. No new field: the reach, count and rate checks and `[sharing] privateScriptSpawns` apply as for a script spawn.
- `TradeEnd{ok=false, why="contained"}`: a quarantined/probation account offered items (`[economy] containTrade`).
- `TradeApply{…, stolen?}` (OT3-505): when the trade moved stolen marks (the giver's `stolen` entries for the given records, per owner at most the count given, become the receiver's in the same commit), each side gets its WHOLE new list `stolen={{item, owner, faction?, count}, …}` and replaces its engine's registry with it (`mp.setStolenItems`); absent on a trade of clean items. Older clients ignore it.
- `TradeApply{…, states?}` (economy fix 3): `states` = the receiver's whole post-trade item-state bucket (`{recordId: [{n, condition?, charge?, soul?}]}`) for each record it gains that carries state; the client applies it once the adds land (as a restore's states). The server moves the given stacks' entries (from the head of the giver's bucket) in the same commit. Older clients ignore it (fresh copies, as before).
- `TradeApply{…, seq=int}` (finding 1118): which one of this session's it is, from 1; the client says the newest it has applied back as `PlayerInventory.applies`. 0 on the one that only carries `stolen` outside a trade. `TradeApplied` says it back; without it the server goes by `id`.
- `TradeApply{…, remove=[{id, n, st?}]}` (finding 1116): on a swap taken back (an undone trade), `st` = `[{n, condition?, charge?, soul?}]`, the very stacks to remove: the ones that swap handed over, not another copy the player has. The client takes the nearest to each (soul first, then figures, the later in the pack of two alike), worn or not; without `st`, spares first and the worn one last, as before.
- `CrimeUpdate` bounty drop (economy fix 8): accepted while the player's arrest is open (≤ 2 min after the peer's `PlayerArrest`, cleared by the paid drop), or while the player holds a DialogueLock / within 10 s of its release. Outside an arrest the NPC last talked to must be a known guard (one that arrested someone this boot); `[rules] fineGuardCheck = "enforce"` refuses others (echoing `CrimeUpdate{bounty}`), "observe" (default) logs `quest.crime_drop_nonguard`.
