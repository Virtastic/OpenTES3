# Bots

## Soak (`soak.ts`): load and quest isolation

Protocol-level bots (no browser, no WASM) driving the real wire: 15 Hz movement, chat, cell
hops, drop/pickup, container ops, player-targeted hits (dropped with PvP off), journal races,
record creation, rest. It is a gate: any drop, leak, stall or broken invariant exits nonzero.
Full flag reference: the header of `soak.ts`. Run from `server/`; standalone runs need
`npm run build` first (they spawn `dist/testhost.mjs`, which has NO sim peer).

### Standalone (no peer)

```sh
npm run build
npx tsx bots/soak.ts --bots 24 --cells 6 --minutes 5                 # spread, synthetic cells
npx tsx bots/soak.ts --onecell --layout cluster --bots 50 --minutes 3 # hub: everyone in one cell
npx tsx bots/soak.ts --ramp --steps 8,16,32 --step-minutes 2          # one-cell ramp (implies --onecell)
npx tsx bots/soak.ts --mixed 0.5 --bots 100 --minutes 5               # half in Balmora, half on spread20
npx tsx bots/soak.ts --mixed 0.5 --bots 24 --minutes 3 --quests       # + quest isolation check
```

Standalone writes its own throwaway config (per-IP caps raised, metrics on) and gives a
`--onecell` run a fake system peer to hold the cell; the actor columns then read zero.

### Playtest soak, one command (`run-playtest-soak.sh`, OT3-308)

```sh
MWDATA_DIR=<retail Data Files> bots/run-playtest-soak.sh --image openmw-mp:tier2 --capacity  --out <dir>/cap
MWDATA_DIR=<retail Data Files> bots/run-playtest-soak.sh --image openmw-mp:tier2 --isolation --out <dir>/iso
```

Everything below, done for you: build-lock and memory preflight, a fresh container and volume per
step, the config, the content list, the tables, teardown, then `soak-verdict.ts` prints a table
and `VERDICT: PASS|FAIL` (exit 1 on FAIL; missing data is a FAIL). `--dry-run` prints the commands,
`--full` runs 25/50/100 x 10 min. Gates, cost and limits: server/README.md "Playtest soak".

### Against a real peer (`--attach`)

Run a world from the tier2 image in single mode and attach. In `<datadir>/config.toml` raise
what a fleet from one IP trips: `[server] maxPlayers = 256`;
`[limits] maxConnsPerIp = 1000`, `loginPerMinPerIp = 100000`; `[metrics] enabled = true`,
`token = "cap-scrape"`. (No `[server] password`: it is only the peer's credential, generated on
first start. With `--network host` the bots are loopback, so password login needs no harness
auth; through `-p` port publishing it needs `[login] allowHarnessAuth = true`.)

```sh
docker run -d --name omw-cap --network host -e OMW_DEFAULT_MODE=single -e OMW_PORT=18737 \
  -v "$PWD/play/mwdata:/data/gamedata:ro" -v <datadir>:/data openmw-mp:tier2
A="--attach 18737 --metrics-token cap-scrape --container omw-cap \
  --content builtin.omwscripts,morrowind.esm,tribunal.esm,bloodmoon.esm,mp.omwscripts"
npx tsx bots/soak.ts $A --cellkeys spread20 --layout spread --bots 100 --minutes 10 --prefix sp_ --json cap.jsonl  # spread
npx tsx bots/soak.ts $A --cellkeys balmora --layout cluster --bots 50 --minutes 10 --prefix hub_ --json cap.jsonl  # hub
npx tsx bots/soak.ts $A --onecell --cellkey -3,-2 --bots 32 --minutes 5 --prefix one_                            # one cell
npx tsx bots/soak.ts $A --ramp --cellkey -3,-2 --steps 25,50,75,100 --step-minutes 3 --prefix ramp_             # ramp
npx tsx bots/soak.ts $A --mixed 0.5 --bots 100 --minutes 10 --prefix mix_ --json cap.jsonl                      # mixed
npx tsx bots/soak.ts $A --mixed 0.5 --bots 40 --minutes 5 --quests --quest-npc <index>:<file> --prefix q_       # quests
```

- `--content` must equal the server log's `content.authoritative` list, in order, or every bot
  is refused `BAD_CONTENT`.
- NEVER pass `--server-password` against a real peer: it stands up a fake system peer, and one
  with the wrong content list gets the real peer `simpeer.disabled`.
- Use a fresh `--prefix` per run (bot names are accounts; a reused name supersedes).
- Each step prints `[step]`, a `[peer]` line (worst region frame p99, sim/real, held cells, peer
  and node RSS/CPU, loop p99, bytes/session) and, with `--mixed`, one `[group]` line per group.
  `--json` appends the full row. For per-frame Script/Mechanics/Physics/World timings set
  `[simPeer] osgStatsFile` on the server for the run.

### Shapes

| shape | flags | what it stresses |
| --- | --- | --- |
| spread | `--cellkeys spread20` (or `--cells N` synthetic) | many anchors, one peer region loading many 3x3 grids |
| hub | `--cellkeys balmora` or `--onecell` | O(N^2) pose fan-out, one dense cell on the peer |
| ramp | `--ramp --steps a,b,c` | the N where the one-cell gate fails |
| mixed | `--mixed F` | both at once in one process; F of the fleet in Balmora |

`--layout` (cluster: within 1800 of the cell centre, spread: within 3800) applies to
`--onecell`, `--cellkeys` and `--mixed`; on synthetic `--cells` keys it is refused.
`--join-batch N` (default 8) registers bots N at a time; bot numbering does not change.

### Quest isolation (`--quests`, off by default)

Bot i is on quest `soakq_a|b|c` (i mod 3) with its own final stage (10, 20, 30... per quest)
and its own value (1000+i) for one NPC local. Five times a second one bot takes a turn:
`DialogueLock want=true` on the `--quest-npc` ref in its cell; if granted it sends its journal
stages ascending plus one stale lower stage, `GlobalVarUpdate <quest>_stage = <its stage>` (a
story global: same name for every bot on that quest), `MemberVarUpdate soakq_state` on the NPC,
then releases the lock. At the end of the run every bot that completed a cycle logs in again
and reads JournalSync, GlobalVarSync and its quest cell's `WorldCellState.memberVars`. A value
that belongs to another bot's character, or any foreign soak quest state relayed live, is a
`QUEST LEAK` and fails the run; a lost or wrong own value fails it as a read-back mismatch.
World globals are shared by design and are not checked.

NPC hits are NOT simulated: while a peer holds the cell a human `CombatHit` on an actor is
refused server-side (#362), and the honest path (the input tier's `use` bit swinging the avatar
on the peer) needs the bot to drive its avatar through `PlayerInput`, which the soak does not do.

### Isolation (`--isolation`, off by default, OT3-278)

Cohorts at different stages of the same quests share cells and act (journal, story global, quest
effects on phase-relevant refs); any state crossing between characters fails the run. Standalone
uses a built-in synthetic table; `--attach` needs `--iso-tables <the server's phase tables>` and
optionally `--admin-token` (`auto` on a fresh data dir: it creates the first-run owner). Details, gate invocations and limits: server/README.md "Isolation
soak". Library and in-process runner: `bots/isolation.ts` (`runIsoSoak`), tested by
`test/isolationsoak.test.ts`.

# Test companions

`soak.ts` proves the server survives load. `companion-bots.ts` gives you players to
*interact with*: they accept friend requests, party invites and world invites,
and answer chat.

```bash
npx tsx bots/companion-bots.ts --port 9000 --data /path/to/shared-dir --names Ashka,Drels,Vera
```

`--data` is the server's SHARED dir. The bots write the same two rows the SSO
callback writes (an account + a login ticket), so the server's SSO-only posture
is unchanged — no password path is opened.

## When the server runs in a container

A macOS bind mount does not share SQLite's WAL shared-memory, and the world
caches accounts in memory at boot. So mint inside the container and restart it
once, then pass the tickets in:

```bash
docker exec omw-mp node -e '...mint accounts + tickets...' > /tmp/tickets.txt
docker restart omw-mp          # drops the cached account rows
npx tsx bots/companion-bots.ts --port 9000 --names Ashka,Drels,Vera --tickets "$(cat /tmp/tickets.txt)"
```

Bots need a COMPLETED character with an appearance: the shared world refuses
anyone still in creation, which is the right rule for players and just means a
bot has to arrive pre-made.

## Sweep

`sweep.ts` plays as a real client and asserts every social feature end to end
against a running server with bots present:

```bash
npx tsx bots/sweep.ts --port 9000 --ticket <t> --ticket2 <t> --bot Ashka
```

It is idempotent — a rerun finds you already friends / already partied and
passes — except quest ids, which are fresh per run because a repeat of an index
already recorded is non-monotonic and stored without relaying (M6).

`--ticket2` is a second real player, needed because the server relays a journal
entry to everyone EXCEPT its author.
