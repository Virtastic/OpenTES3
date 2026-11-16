# Peer cluster Stage 4: several world processes on one shared store (OT3-503)

Status: **slices 1-6 coded, OFF by default** (section 8; open: hub overflow copies with cell
leases, Postgres/Redis). DECISIONS-V2 OT3-423 stands: one world process
for the beta and 2.0, layers only once measured load says so. Nothing here changes the default
path; `[gateway.layers] enabled = false` is the shipped value.

Stages 0-3 (OT3-500/501/502) split the *simulation* across several sim peers under one world
process. Stage 4 splits the *world process itself*: N copies of Vvardenfell ("layers"), each its
own Node world process with its own peer(s), behind the one gateway, sharing one store.

## 1. When to build it (the trigger)

Stage 4 is gated on a measurement, not on a date:

- `omwmp_event_loop_delay_p99_seconds` of the world process **over 0.050 s** sustained at the
  target population, **after** the cheaper fixes are in: `maxVisiblePlayers` (OT3-278 social audit,
  50), presence deltas instead of full rosters (OT3-76), ring-margin interest (OT3-500) and the peer
  cluster (OT3-501/502).
- or one hub cell alone (Balmora, Vivec Foreign Quarter, Seyda Neen at a launch) pushing the loop
  past that line while the rest of the world is quiet: that is the hub-overflow case (section 6),
  which a layer for the whole world does not need to solve.
- `measuredCapacityPerRegion` (OT3-423, OT3-77/197) is the number the operator publishes; when the
  sum over regions/clusters falls below the concurrent peak, turn layers on.

How to measure: the capacity soak (OT3-308) with `[simPeer.cluster]` on, at 150/200/250 bots,
reading the p99 gauge per world process, peer RSS and the VPS's free RAM. Each layer costs a full
world process (Node ~300-600 MB at 150 players) plus its peer(s) (~1-1.5 GB each with retail data),
so the VPS budget, not the code, caps `maxLayers` first.

## 2. What already is shared, and what is per process

The F3 gateway was built for several world processes and most of the sharing exists already:

| Store | Where | Shared? | Notes |
|---|---|---|---|
| accounts, identities, tickets, bans | shared dir (`*.db`, WAL) | yes | proven multi-process (`persist/sqlite.ts`, two-world soak) |
| `players.db` (character docs, `player_facts`, snapshots) | shared dir | yes | a character follows its player across worlds; `positions` holds one stamped entry (OT3-41) |
| `social.sqlite` (friends, party, presence, invites, chat history) | shared dir | yes | presence row names the world; newcomer-wins SUPERSEDED across worlds (`onecharacteroneworld.test.ts`) |
| `trades.db` ledger | shared dir | yes | append-only |
| `world/world.db` (cell docs: containers, actor deaths, locks, world scripts) | `worlds/<id>/` | **per layer** | each layer is its own copy of the world |
| phase tables, gamedata, config.toml | shared dir | read-only | |
| `leases.db` (new, this slice) | shared dir | yes | account and cell leases with fencing epochs |

So the per-character half of the game (journal, facts, inventory, stats, bounty: module 18) is
already layer-independent, and the per-world half (who killed which NPC, what is in a barrel)
is per layer. That is the right split for an MMO layer: your quest state follows you, the
contents of the world do not.

## 3. Shared store: SQLite WAL across processes, not a store process (yet)

Options:

1. **SQLite WAL in the shared dir, every process opens it** (what runs today).
   Readers never block; one writer at a time per file; `busy_timeout` 5 s and `BEGIN IMMEDIATE`
   for read-modify-write. Proven at 8 concurrent world processes (`scripts/two-world-soak.ts`).
   Limits: one box (WAL needs a shared mmap'd `-shm`; never on NFS), and write throughput of one
   file (thousands of small commits/s, far above our batched write-behind).
2. **A store process** (one Node owning the files, others speak RPC). Removes cross-process locking
   but adds a hop on every read and a single point of failure, and buys nothing while everything
   is on one box.
3. **Postgres + Redis/Valkey/NATS** (the ticket's long-term shape). Needed only when layers move to
   a second machine.

**Decision for Stage 4: option 1.** All layers on one box, the shared dir stays the store.
Option 3 is the step when one VPS cannot hold the layers; the lease API below is shaped so
`leases.db` can be swapped for a Postgres table (`SELECT ... FOR UPDATE`) or Redis (`SET NX PX` plus
an epoch counter) without changing callers.

What must change in option 1 for N writers:

- **Every doc that two layers can write needs a single owner at a time.** Character docs: the
  account lease (one layer per account) plus the existing SUPERSEDED presence check. Shared cell
  rows (hub overflow only): the cell lease.
- **Fencing.** A lease carries an epoch that goes up on every change of holder. A world process that
  stalls (GC, a blocked event loop, a SIGSTOP) past its lease and wakes up after a takeover must not
  write; it checks `fenced(scope, key, owner, epoch)` inside the write transaction. Expiry alone is
  not enough: "I still hold it" is a guess after a stall; "the epoch is still mine" is a fact.

## 4. Leases (`server/src/persist/leasestore.ts`, implemented)

`leases(scope, key, owner, epoch, expiresAt)` in `<shared>/leases.db`, WAL, every mutation one
`BEGIN IMMEDIATE` transaction.

- `acquire(scope, key, owner, ttl)`: the holder extends (same epoch); anyone else only after
  expiry (epoch + 1).
- `renew(..., epoch)`: false once the epoch moved: the caller lost it.
- `release(..., epoch)`: expires the row but **keeps the epoch** (deleting would restart at 1 and let
  a stale epoch-1 writer through).
- `fenced(..., epoch)`: the check a guarded write runs.
- `sweep(keepMs)`: drops rows expired for over a day.

Scopes: `account` (owner = layer id) and `cell` (owner = world process for a shared hub cell row).

## 5. Placement (`server/src/gateway/layers.ts`, implemented)

Layer ids: layer 0 **is** `vvardenfell` (so turning layers on moves nobody), layer n is
`vvardenfell-l<n>`. Each is an ordinary supervised world (`WorldSupervisor.ensure(id)`), with its own
data dir under `worlds/` and the same shared dir.

`POST /worlds` with layers on asks `LayerRouter.place(account)`:

1. **held**: the account's live lease, or its live presence row (fresher than 30 s), names a layer
   -> that layer, even full. One layer per character is a hard rule.
2. **party**: the most common layer among online party members, below `hardCap`.
3. **friends**: the most common layer among online friends, below `softCap`.
4. **pack**: the lowest running layer below `softCap` (layer 0 first), so off-peak everyone is on
   layer 0 and higher layers drain.
5. **open**: start the next layer, up to `maxLayers`.
6. **overflow**: the least loaded layer.

The result is written as the account lease (`leaseSec`, default 900 s), so a reconnect lands in the
same layer. The dial path `/w/<layer>` revives any configured layer, as it revives `vvardenfell`.
The launcher already dials the `wsPath` that `POST /worlds` returns, so the client needs no change.

```toml
[gateway.layers]
enabled = false   # OT3-423: one world process
maxLayers = 2     # 1..16, layer 0 included
softCap = 150     # no new placements past this unless with party/friends
hardCap = 200     # nobody past this, not even a party (a held account still returns)
leaseSec = 900
relayPollMs = 500 # cross-layer whisper/party mail poll (slice 4)
```

## 6. The hard parts (remaining slices)

**Party anchor in one layer.** Placement keeps a party together at join, but a party formed across
layers (friends in layer 0 invite someone in layer 1) must move one side. Rule: the invitee moves
to the leader's layer (a "join layer" handoff, below); a party is refused if the leader's layer is
at `hardCap`. The party anchor (OT3-79 follow) only ever points within the layer.

**Handoff between layers.** Same as a reconnect: the world flushes the doc (SIGUSR1-style flush for
one account), releases the account lease, the client is told to redial `/w/<target>`
(a `Redirect { wsPath }` frame), and the gateway places it into the target because the target lease
is pre-acquired for it. Position carries (one stamped `positions` entry). Cost: one loading screen.

**Cross-layer chat, whisper, party chat.** Today whisper is "this world process only"
(`core/chat.ts`). With layers: a relay through the gateway (each world already holds an
authenticated channel to it via `serverToken`), or the shared `social.sqlite` `chat_history` table
polled on the presence beat (latency up to one beat; fine for whispers and party chat, not for
local chat, which stays per layer by design: local chat is "people near you", and they are in
your layer).

**Cross-layer trade.** Forbidden. Trade needs both players in one cell of one layer (it already
needs proximity), so it cannot cross layers; the ledger stays append-only and shared. Mail/escrow
between layers would be a new feature, not part of Stage 4.

**"Dead in layer 1, alive in layer 2".** Accepted by design: NPC deaths and container contents are
per layer (section 2). A quest that needs an NPC dead is a fact on the character (module 18), not a
world fact, so it reads the same in every layer. The exceptions are world-scope facts with no
owner (shared disposition, `sharedDispositionOf`); those are written per layer and are documented
in KNOWN-LIMITS when this ships.

**Hub overflow copies.** A copy of one hub cell (not a whole layer) for when one cell, not the
world, is the hot spot. Shape: an extra world process that only accepts placements into the hub's
cells, whose cell rows are **shared** with its origin layer; the origin keeps the `cell` lease (the
only writer of the shared cell doc); the copy simulates its own NPC instances read-only for the
shared doc (no deaths/loot written back) or with its own per-copy delta. This is where the cell
lease and fencing matter. It is the last slice, and only if the measurement in section 1 shows a
hub-specific overload.

**Staff tools.** `/kick`, `/ban` already reach every world (shared bans, heartbeat check). `/tp`,
`/summon` and the dashboard roster must name the layer; the gateway's `/admin` already lists every
world with its roster (`WorldInfo.players`), so the layer is a column there.

**Peer placement.** Each layer runs its own peer(s); `[simPeer] cpuCores` must be split per layer
(today every world process would pin to the same cores).

## 7. Failure modes

| Failure | What happens | Mitigation |
|---|---|---|
| A layer process crashes | its accounts' leases stay until expiry; presence rows age out in 30 s | the gateway restarts it (crash backoff); reconnects find the lease and go back to it; if it stays down, leases expire and players are packed elsewhere. Next slice: the gateway releases a dead layer's leases at once (`heldBy('account', layer)`). |
| A layer stalls past `leaseSec` and wakes | its lease may have been taken by another layer | every character write is fenced at once (`layers.write_fenced`); its next presence beat finds the renewal refused and drops the session (`layers.lease_lost`). The fence is a read before the players.db commit, not one transaction across files: a takeover inside that millisecond after a stall of 2/3 `leaseSec` is the residual window |
| Two placers race (a world and the gateway, or two gateways) | `BEGIN IMMEDIATE` serialises them | the loser reads the winner's row and follows it (`layers.place_lost_race`) |
| `SQLITE_BUSY` storm on the shared dir | writes wait up to `busy_timeout` | batched write-behind; presence writes are already wrapped (one missed beat is harmless) |
| Shared dir on a network filesystem | WAL corrupts or locks fail | refuse: same box only; Postgres is the multi-box step |
| maxLayers lowered while players are in a higher layer | their lease names a layer no longer routed | the router places them by the other rules; the old lease expires; the operator drains the layer first (rolling restart) |
| Layer 0 full, `maxLayers` reached | overflow into the least loaded layer, past `softCap` | `hardCap` stops parties; the dashboard alerts on `world.at_cap` |

## 8. Slices

1. **Done (this commit):** lease table with fencing, layer settings (`[gateway.layers]`, off),
   placement, gateway routing in `POST /worlds` and revive on dial, tests with two world servers
   on one shared dir (`server/test/layers.test.ts`).
2. **Done:** world side (`server/src/core/layerguard.ts`, built only with layers on). A world
   admits a session only by taking or extending the account lease (another layer's live lease
   refuses the join, SUPERSEDED naming that layer, before the roster or the doc is touched);
   renews its roster's leases on the presence beat at a third of `leaseSec` and drops a session
   whose lease moved; fences every character write (`PlayerStore.setWriteFence`: the doc, its
   fact rows, inventory, snapshots, the atomic intent path too, since all of them stage through
   `PlayerStore.stage`) on the row still naming this layer at the admitted epoch
   (`LeaseStore.owns`: an expired lease nobody took still writes; a takeover does not). A fenced
   doc is dropped from the cache, so the next read is the owner's. The gateway releases a
   crashed layer's account leases at once (`WorldSupervisor.onWorldExit`,
   `releaseCrashedLayer`); a clean stop keeps them, so players return to their layer. The lease
   is per ACCOUNT: two characters of one account play in one layer. Tests:
   `server/test/layerguard.test.ts`.
3. **Done (frame + handoff; the triggers below are not wired yet):** `SessionRedirect { wsPath }`
   then `SessionDisconnect REDIRECT` (server/PROTOCOL.md). A join leased to another routed layer
   is redirected there instead of refused (newcomer-wins there, as in one world); an unrouted
   holder is still refused. The handoff (`RunningServer.layerHandoff(account, target)`,
   `layerDrain(target)`): flush every character doc of the account while the lease is still
   ours (refused if the write did not land, or for a character in creation, which is never
   written), move the lease to the target at the next epoch (`LayerGuard.handOff`: this layer
   is fenced from then on), redirect; no resume ticket is parked in the old layer. The client
   (net.lua) rewrites `/w/<id>` of its dial URL and asks the page (`layerRedirect` mirror) to
   reboot into it with a fresh ticket (index.html `watchLayerRedirect`: same origin, `/w/<id>`
   only, three moves per two minutes); the REDIRECT close is not a failure and nothing redials;
   a page that never reboots it fails visibly after 15 s. Residual: one-shots still in the
   client's outbox and not yet acked when the redirect lands die with the reload (as on any
   character switch). The triggers are 3b. Tests:
   `server/test/layerguard.test.ts` (handoff, redirect at admission, no-op with layers off),
   `wasm-build/lua-tests/run.lua` (SessionRedirect).
3b. **Done (the triggers):**
   - **Party join across layers.** `Social.partyAccept` asks `partyLayerRefusal` first: a
     leader whose live account lease names another routed layer, with that layer's fresh
     presence count at `hardCap`, refuses the join (`layer_full`, shown to the player as "their
     part of the world is full"; nothing is formed). Otherwise the party forms and
     `partyJoined` hands the joiner to the leader's layer once the accept's answer has gone out.
     A party inside one layer moves nobody. The party's layer is its LEADER's.
   - **Staff: `/layer`** (core/admin.ts). `status` and `where <account>` read (rank 1);
     `move <player|account> <layer> -- <reason>` hands one player (rank 1, the outrank rule,
     a reason); `drain <layer> -- <reason>` hands everyone here (rank 2). Every use is an
     `admin_audit` row. Off: "Layers are off".
   - **Dashboard (gateway, layers on only):** `/admin/api/layer/<id>/*` proxies to that layer
     as `/admin/api/world/*` does to layer 0; `POST /admin/api/layers/drain {from, to, reason}`
     and `POST /admin/api/layers/move {account, to, reason}` (the gateway finds the layer from
     the account lease) run `/layer` in the source layer under the OPERATOR's identity, so the
     world's rank gate, outrank rule and audit decide, not the gateway.
   - **The gateway's own request** (`layerRequests` in gateway/admin.ts): `{kind: layerHandoff |
     layerDrain}` on the platform channel (`/admin/api/action`, serverToken, loopback), run as
     `/layer` by the actor `(platform)` and audited as such.
   Tests: `server/test/layertriggers.test.ts`, `staff-outrank.test.ts` (`/layer move`).
4. **Done: cross-layer whisper and party chat** through a mailbox in the shared dir
   (`server/src/persist/layerrelay.ts`, `<shared>/layerrelay.db`), not the gateway: every layer
   already shares the dir on one box, so the relay needs no new channel or credential and keeps
   working while the gateway restarts. A whisper whose recipient is not in this layer is looked
   up (character name, handle, account key or wire id) and, when the account lease places it in
   another routed layer, posted there; the sender's echo is the local one, and a mute or block
   drops it silently. A party line is delivered locally and posted once per other layer holding
   members. Each layer takes its own mail every `relayPollMs` (default 500 ms) in one
   `BEGIN IMMEDIATE` (at most once), checks mutes and that the listener is still in the
   speaker's party, and delivers without `fromId` (ids are per process). Mail older than a
   minute is dropped, not delivered out of context. Local chat (say, world, global, novice)
   stays per layer by design. Tests: `server/test/layerchat.test.ts`.
5. **Done: layer-aware staff tools, dashboard and metrics.** Staff: `/list` heads its roster
   with the layer; a command naming someone who is not here but plays in another layer says
   which (`No player named "X". They play in layer vvardenfell-l1: ...`); `/layer` (3b).
   Dashboard (gateway overview, layers on): a `layers` row per layer (state, players, account
   leases, a Drain button that posts `/admin/api/layers/drain`), every player row names its
   layer, the world card is layer 0 by id. Metrics, each layer reporting its own series and the
   gateway's `/metrics` folding them: `omwmp_layer_players{layer}`, `omwmp_layer_leases{layer}`,
   `omwmp_layer_handoffs_total{from,trigger}`, `omwmp_layer_relay_total{kind,dir}`. `[simPeer]
   cpuCores` is split per layer (`layerCores`: contiguous, even; one shared core each when there
   are fewer cores than layers). Tests: `server/test/layertriggers.test.ts`.
6. **Written, unrun (needs a tier2 + engine bake):** two-layer harness scenarios,
   `wasm-build/mp-scenarios/s540-s542` with `_layers.mjs` (`[gateway.layers]` on at
   `softCap = 1`, so the second player opens layer 1). s540: placement, a whisper across layers,
   a party accept that moves the joiner to the leader's layer. s541: the dashboard's layer rows
   and an operator drain of layer 1 into layer 0, audited under the operator. s542: a party split
   across layers by an operator move still hears party chat and whispers both ways.
7. Hub overflow copies with the `cell` lease (only if section 1 measures a hub-specific overload).
8. Postgres/Redis behind the same lease and store interfaces (only when layers leave one box).
