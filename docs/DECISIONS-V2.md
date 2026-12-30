# v2 design decisions (maintainer-delegated)

Decided 2026-11-13. The maintainer delegated these "Decide:" tickets. Rule used: keep what already
ships if it is safe; otherwise pick the conservative option that keeps honest players unblocked and
isolates one player's actions from others (per-character or private over shared; observe before
enforce until measured; smallest scope for 2.0). A decision that needs code that does not exist yet
says so under "Implies"; no such code is written here. Other delegated decisions (revive on, probation
0 h, killEffectCheck and cureCheck = observe, and so on) are recorded on OT3-313.

## OT3-410 Unique items, quest items and artifacts for N players

**Decision.** Per character on every source, bound artifacts, no gifting of quest items.
- Quest items: the list is derived from data (journal and script references) into the content table,
  replacing the 8 hand-listed `questItems`. Each character gets its own copy from every source
  (ground, container, corpse, variant corpse, pickpocket). A quest item cannot be traded, dropped or put
  into another player's container; a party member does not receive it, they fetch their own.
  Changed 2026-12-28 (OT3-3851, a player's report): once every quest it belongs to is finished it can be dropped and sold,
  if it is worth 500 at most and no artifact. The same for small quest rewards. The Bittercup can be sold, not dropped.
- Quest-reward artifacts (Azura's Star and the like) bind to the character at once: no trade, no drop,
  but storable in the owner's own chests and stronghold.
- Placed uniques: bind anything scanner-unique or above a value threshold; keep the existing 2 h
  tradeable window for the ~30 `notableItems` until the derived list ships. Skill books are per
  character and untradeable.

**Why.** It matches the auditors' recommendation, costs honest players nothing (their own bag is never
restricted), and stops alt farming of fixed loot. The 2 h window already ships and is safe.

**Implies.** Existing: `server/src/core/binding.ts`, `content-table.ts` (questItems, notableItems).
Needs new code: data-derived quest-item list, value-threshold binding, skill-book binding. Follow-up
under OT3-337, OT3-338, OT3-365 (the blocked tickets); no new ticket.

## OT3-412 Disposition and charm

**Decision.** Disposition stays personal for dialogue and prices (OT3-155). Charm and disposition
spells affect only the caster's view. Non-dialogue script ModDisposition is captured per character.
Accept and document the AI gap for 2.0: guards and AI read the record value, so a bribed guard is
friendly in dialogue but is not friendly in the peer's AI. Peer-side per-avatar aggression is later work.

**Why.** Per-avatar AI reads touch the peer C++ and are not measured as a problem. Smallest scope.

**Implies.** No new code for the gap; document it in player docs (PLAYTEST.md known limits). Later
ticket candidate: peer reads personal disposition per avatar (under OT3-331/353/360).

## OT3-1454 A clan lair spares its own clan's vampire (narrow exception to OT3-412)

**Decision** (delegated by the maintainer to the coordinator, by it to the fixing agent, 2026-12-02).
Option (a) of the ticket, at its narrowest: the peer's `isAggressive` (combat.cpp) treats an actor
that runs `Vampire_Aundae`, `Vampire_Berne` or `Vampire_Quarra` as not aggressive toward an avatar
whose body carries that clan's `Vampire <Clan> Specials` (mwmp/clanlair.hpp). Everyone else keeps the
shared Fight 90; a fight the vampire is already in stands (a clan player who strikes first is fought).
Option (b), resolving `player->GetSpell` in peer local scripts against "the avatar being judged",
was not taken: the script runs once per frame for all avatars and sets one shared Fight and
Disposition, so there is no single right avatar to resolve against.

**Why.** It is the vanilla rule, applied per avatar, for exactly the three scripts that encode it;
it can only make lair vampires less hostile, and only toward their own clan. OT3-412's general
per-avatar aggression stays later work; disposition 20 in dialogue is unchanged.

## OT3-413 Escorts, followers and hirelings wanted by two characters

**Decision.** The first owner keeps the shared NPC. A second character whose quest needs it gets a
private variant for the quest's duration (shown by the ghost rules). Hirelings and pack animals fork per
character. Parking (an NPC held in conversation) applies only to non-following, non-escorting NPCs, held
at most about 2 minutes without dialogue traffic. Talking to an NPC that is fighting another player is
refused. Show a "talking" cue on the nameplate, no subtitles.

**Why.** Nobody is blocked by another player, and nobody else's NPC is taken.

**Implies.** Needs new code (variant-for-quest, hireling fork, park cap, talk refusal, cue). Tracked by
the blocked tickets OT3-351, OT3-352, OT3-118, OT3-119.

## OT3-416 Sleep-spawned and script-summoned attackers

**Decision.** Private: a fork owned by the summoner and their party, invisible to others, loot only
theirs, deduped per summoner. Applies to Dark Brotherhood assassins, Sleepers, Hircine's hunt and
region rest ambushes.

**Why.** Isolates one player's sleep from everyone else's; the only shared cost is a fork per sleeper.

**Implies.** Needs new code on the fork/phase system (today they are shared actors). Tracked by
OT3-344, OT3-345.

## OT3-418 Mind spells on shared NPCs, and mob training

**Decision.** Short term: today's refusal of commandhumanoid and frenzyhumanoid on actors
(`EFFECTS_NEVER_ON_ACTORS`, `server/src/core/combat.ts`) stays. Additionally refuse frenzy and command
(creature variants too) on a shared actor outside the caster's fork, and refuse calm and demoralize while
the actor is fighting another player. Rally stays allowed. Long term: per-player AI stance. No tagging;
add a /report path for training mobs onto others.

**Implies.** Needs code: extend the set and add a "fighting another player" check in combat.ts and
`combat.lua` MP_CombatSpellHit (the record check is authoritative). Tracked by OT3-169. The /report
reason is a small follow-up there.

## OT3-419 Levelled spawn level and loot rule

**Decision.** Party anchor's level for parties (call `setPartyLevel` from global.lua; the hook exists in
`openmw/apps/openmw/mwmp` with no caller), nearest avatar solo, named bosses unscaled as vanilla. Loot
from levelled kills: personal copies per party member for levelled spawns.

**Why.** Prevents a high-level player from one-shotting the roll for a newcomer, and prevents loot
races. Nearest avatar is the status quo for solo, so nothing changes for it.

**Implies.** Needs code (global.lua caller, per-member loot copies). Tracked by OT3-97, OT3-146.

## OT3-420 What respawns and on whose clock

**Decision.** The holder seeds container contents on demand, never a human's roll. Hand unlocks are per
character; shared lock state stays the content default. Per-character views of organic and
Respawn-flagged containers expire 30 game days (world clock) after first take. The corpse row clears at
death expiry (fresh roll on respawn). Dropped items do not expire (changed 2026-12-24, OT3-2195: 72 game
hours are 2.4 real hours, and it would delete what players laid down); the caps of OT3-167 stay. Respawn and restock run on the shared world clock; rest never moves it
(consistent with OT3-417).

**Implies.** Needs code (expiry timers of containers and corpses). Tracked by OT3-329, OT3-364, OT3-380, OT3-381.

## OT3-421 Server authority and enforcement

**Decision (extends the 2026-11-12 partial comment: skill budget 15 points per skill refilling at 0.5/s;
factionCheck and cureCheck observe).**
- Faction rank: server-owned like bounty, `factionCheck` stays `observe`.
- Skills: drop the whole-map refusal; clamp per key with the 15-point budget (shrinking with the skill
  level as a later refinement); counts as a signal.
- Items: `itemSourceCheck` stays `observe`. Enforce only on transfer to others (trade, drop, put),
  never on the player's own bag.
- Movement: observe client-vs-peer divergence during the playtest: `positionClaimCheck` is set to
  `observe` in the playtest config (its default stays enforce), and no snapping is added.
- Switch each check from observe to enforce only after one playtest's counters show zero false refusals.
  Not before 2026-11-17 (the day after the playtest session). Default decision when counters are not
  reviewed: stay in observe.

**Implies.** Config already exists (`server/src/config.ts` limits.* enums). Needs code: skill clamp
change, transfer-only item enforcement, movement snap (beta). Tracked by OT3-330, OT3-382, OT3-384,
OT3-389, OT3-401, OT3-314.

## OT3-422 Great House stronghold per character

**Decision.** Per character. Visitors see the host's world through the existing guest view
(`strongholds.guestView`, default on, OT3-198). Deleting a character releases the stronghold.

**Implies.** Needs code: per-character built stages (built stages are world-wide today), release on
character delete. Tracked by OT3-350.

## OT3-423 One world process, or layered instances; capped-phase hits

**Decision.** One world process for the beta and 2.0. Layered instances (N copies of the world, own
process and peers each, gateway placement by party and friends, shared social/trade store) are the
approved route once concurrent players pass about 150; nothing is built now. For capped-phase handling:
yes, drop hits from a capped viewer's peer against refs that viewer sees as dead, at the combat router.

**Why.** Layering is a large build with no measured need; the router drop is small and safe because the
capped viewer's own world already has the ref dead.

**Implies.** Router drop is new code (small), tracked by OT3-400. Layering revisits with OT3-77 and
OT3-197 when measured capacity (`measuredCapacityPerRegion`) says so.

## OT3-424 MMO social scope

**Decision.** No player guilds for the beta. A "fellowship" (persistent friend group with chat and
roster) plus faction chat channels per in-game guild membership. Mail with attachments (asynchronous
trade over escrow), and no auction house. Achievements deferred (Arena win count as a leaderboard if
wanted). Party travel as a modal prompt with a 30 s countdown, default follow. Whisper and friend list
allowed during chargen.

**Implies.** All new code except whisper/friends (exist). Phase 4; tracked by OT3-370, OT3-79. Nothing
here is in 2.0 scope unless those tickets are scheduled.

## OT3-425 Ownership gate, minimum age, chat-log notice, erasure window

**Decision.**
- Ownership: the existing gate stays (`locker.ts` verifies Morrowind.esm, Tribunal.esm and Bloodmoon.esm).
  Base-game-only is acceptable only if the world content permits; where it does not, state the
  requirement on the chooser card before sign-in. Expansions load only when owned.
- Minimum age: 13+, as OT3-336 chose in PRIVACY.md; 16+ applies where local law requires it for the
  operator's jurisdiction. Not asked for by a gate in 2.0 (a stated term, not a birth-date check).
- Chat-log notice: one line shown at first sign-in (OT3-336): chat is logged for moderation and kept
  per `server/PRIVACY.md`.
- Erasure window: 48 h on local backups, plus a stated off-box retention window; tombstones of erased
  accounts replayed on any restore so an erased account stays erased. The existing
  `--delete-account` path (`server/PRIVACY.md`, Erasure) is the mechanism.
- Export: JSON of character docs (`players/<name>.json`).

**Implies.** Needs code and copy: chooser card text, tombstone replay on restore, export endpoint.
Tracked by OT3-369, OT3-336, OT3-395, OT3-396. Note: this repo's `server/PRIVACY.md` does not yet
state the 13+ age; OT3-336 must land that sentence.

## OT3-426 Stolen goods across players; fast-travel destination validation

**Decision.**
- The stolen flag survives relog and trade (it lives on the item, not the session).
- The owner's merchant refuses stolen goods; fences accept them. Matches vanilla.
- Fast-travel and interior entries are validated against a door/travel link table, in observe mode
  first (log and count mismatches), enforce after one playtest's counters show no false refusals.

**Why.** Observe before enforce, keeps honest players unblocked.

**Implies.** Needs new code: stolen flag persistence in trade, link table build, observe counter.
Tracked by OT3-378, OT3-388.

## OT3-536 The social wire id is a stable pseudonym (known trade-off against OT3-278)

**Decision.** The opaque id other clients see for an account (`Social.wireId`, an HMAC of the
account key) is keyed by one secret kept in the shared data dir (`social-wire-secret`), so it is
the same in every world and across restarts, and, being derived from the account key, it does
not change when a character is renamed. This weakens OT3-278's "means nothing outside this
process": a client can now link one account across sessions, deploys and name changes. Accepted:
the id still never reveals the account key (half a password credential), and a per-process id
broke parties and invites across every deploy (s426). Rotating the secret (deleting the file)
gives every account a new id at the cost of the stale-row breakage.

## OT3-535 Release decisions (2026-11-16, delegated to the agent by the maintainer)

The maintainer delegated the open product calls for the 2026-11-17 release ("you make decisions for
me"). Each was decided for vanilla fidelity and for the safety of a live shared economy. Deploying and
pushing are not product decisions and still need the maintainer's explicit go-ahead.

| # | Question | Decision | Why |
|---|---|---|---|
| 1 | `/admin` reachable from the internet (deploy/Caddyfile) or not | **Stays reachable**, behind its own owner login; the docs that say otherwise are corrected. TOTP for `/admin` is a follow-up ticket (high): OT3-638, `[admin] requireTotp` (default false until the owners have enrolled; docs/PLAYTEST-OPS.md). | The operator runs the box remotely; there is no VPN. Its routes already need an owner session and are rate-limited. |
| 2 | OT3-576: a client's unlock without the `hand` flag | **Never shared.** It becomes the sender's own per-character fact; the shared lock changes only by a peer/world script or a hand-pick the server saw. | One player's script must not open a door for everyone (the per-character world, module 18). |
| 3 | `[sharing].worldGlobals` written by clients | **Peer-only**, like the built-in weather/blight/ghostfence globals (OT3-575). A client write is counted and refused. | A shared global is a world-wide effect; only the authority writes it. |
| 4 | "busy" and NPC attacks | **Busy is social only.** It shields from player requests (trade, invite, duel) and PvP initiation, never from NPCs. `[presence] maxBusyMin` = 10. | A menu must not be an invulnerability window in a shared world (OT3-580). |
| 5 | Base skill/attribute ceiling | **110** (OT3-589). | Retail script rewards raise a base past 100; the per-skill raise budget still paces any climb. |
| 6 | Peer ignores a phase-tagged ref's own Enable/Disable (OT3-607) | **Accepted.** | The server's phase view decides who sees the ref; a self-toggle against the peer's dummy journal hid quest creatures. |
| 7 | Levelled loot level (OT3-599) | **Lowest level among the avatars present**, the same rule as creatures (OT3-598). Per-opener level for per-character containers is a possible later refinement. | Consistent with creature spawns; no high-level player inflates a newcomer's loot. |
| 8 | Soak gate "peer frame p99 < 50 ms" (OT3-587) | **100 ms.** | The peer is paced at exactly 50 ms a frame, so 50 ms can never pass; 100 ms still catches a struggling peer. |
| 9 | `maxPlayers` and the capacity valve (OT3-308) | **128** with the Christmas release (maintainer, 2026-12-24: "xmas server should allow 128 people"); before that 256 (maintainer, 2026-12-22; the live file was found back at 30 that day, and the config check now warns below 256). Before: 100 (was 30 at the first deploy; raised 2026-11-16 19:05 UTC at the maintainer's objection, "30 is not good"), with `admitHeldCellsPerPeer = 72` and `admitMinSimReal = 0.8` **on**. One peer, cluster off. | Measured (docs/CAPACITY-2026-11-16.md): the wall is held AREAS, not players: ~0.0085 core per avatar vs ~0.008 core per held cell (a 3x3 area is 9 cells); 30 players in one town ran at sim/real 1.00, 30 on 20 separate areas at 0.61. The valve guards the cell budget (72 = ~8 separate areas) by queueing entries that would load a new area; entries into held cells always get in. So the player cap only bounds avatar cost: 100 avatars is ~0.6 core more than 30. Not measured above 30 players: watch sim/real and the valve's refusals on the dashboard; `/live maxPlayers <n>` changes it without a restart. |
| 10 | Keep the setup-wizard step in the first-run gate (s170/s241) | **Keep.** | An empty data dir still needs the operator's first setup; the gate proves it. |
| 11 | Ally aid on a fork (OT3-553) / a forked companion's follow (OT3-563) | **Vanilla ally aid on** (`[phases] forkAllies = true`); an abandoned fight does **not** restore the follow. | Vanilla behaviour in both cases. |
| 12 | Phase tables in harness sweeps | **On for triage and for the formal gate** (`HARNESS_PHASE_TABLES=auto`). | Production always runs with tables; sweeps without them tested a different world (s472, s486). |
| 13 | `[rules] fineGuardCheck` | **Stays observe.** | Enforce would refuse Thieves Guild fines and Karrod's jail (OT3-593). |
| 14 | G3: every player shares one client address behind the CDN and edge (sign-in caps would refuse everybody) | **Option (b)**: `[limits] cdnClientIpHeader = "cf-connecting-ip"`, `cdnRanges = <the CDN's published ranges>`, `trustedProxies = ["172.18.0.0/16"]`, and `MP_STRIP_CDN_HEADER=X-Omw-Unused` on the engine container. The shared edge Caddy is not touched. | The edge's global `servers` block applies to the other sites on the box; (b) changes only OpenTES3. Verified after deploy by two different public addresses in `conn.open`. |
| 15 | First-night value of `[simPeer] admitMinSimReal` (amends row 9) | **0.8** (the 72-cell budget stays). Raise to 0.9 once a night of metrics shows no false refusals. | At 0.9 a 30-second dip refuses every new-area entry, logins into unheld cells included (release review 2026-11-16). |
| 16 | Harness rendering | **The Intel Arc A750 by default** (`HARNESS_GPU=auto`, OT3-639): measured 59.8 fps on two clients against 0.25-0.5 fps on SwiftShader. | Timing scenarios failed for the renderer, not the code. |

## OT3-700 Invite code required to create an account; hosted files for invited accounts (2026-11-16)

**OT3-40 is reversed at the maintainer's request.** OT3-40 (b0861b3c, 2026-11-02) deleted v1's
invite code as a private-world concept. On 2026-11-16 the maintainer asked, for the live server:
"make sure we have our opentes3 server setup to require a invite code to play like we use to have
on our v1 server", "with our invite code we currently serve the files like we currently have with
our v1 morrowind server", and "the invite code generated when we setup the server via the wizard,
user to sign up require invite code".

**Decision.**
- `[login] requireInvite = true`: a NEW account (the first SSO sign-in of an identity) must present
  the invite code once. Existing accounts are never asked; players already signed in are not
  affected. `allowRegistration = false` still closes sign-up outright.
- The code is **generated by the server**, never typed: the setup wizard's "Only with an invite
  code" answer makes one, and a server that has `requireInvite` on and no code (the live server,
  set up before this) makes one at boot and logs only that it did. It lives in
  `config.dashboard.toml` (`[login] inviteCode`). Owners see it, with the invite link
  `/play?invite=<code>`, on the dashboard overview, and rotate it there ("New code"); it is never
  logged and never sent to any other client. The settings page offers no text box for it.
- Guesses are rate-limited per address, per identity and server-wide (5 tries then one every 12
  minutes per caller; 20 an hour server-wide); a sign-in with no code spends nothing; the compare
  is constant-time over a hash and ignores case, spaces, dashes and 0/O 1/I/L.
- An account records the invite (`invitedAt`): at sign-up, by an existing account signing in
  through an invite link, or by an owner's "mark invited" on the Accounts page. Accounts made
  before OT3-700 are not invited.
- **Hosted files to invited accounts, behind `[content] serveToInvited`, default OFF.** When on,
  an invited account reads the server's own Data Files (`/mwdata`, the copy the sim peer runs)
  without uploading its three ESMs, and the game page skips the upload wizard. Checked on every
  request. Accounts that uploaded their ESMs work exactly as before; an anonymous visitor still
  gets 404. Handing out the game has legal weight (docs/LEGAL.md); the operator turns it on.

**Implies.** The engine image carries the game page's change (play/index.html), so it ships with
the next engine bake; the server change ships with the next peer build. Operator steps on the live
config: `[login] requireInvite = true` and, when wanted, `[content] serveToInvited = true`.

- **UAT server (maintainer, 2026-11-17):** play.opentes3.com is a UAT server for the maintainer's
  own testing. It requires the invite code (`[login] requireInvite = true`) AND serves the hosted
  files to invited accounts (`[content] serveToInvited = true`), so a tester signing in from a new
  account or device never uploads the game files. Both are set in the live config and in
  `deploy/config.playtest.example.toml`; a deploy reads the live config and never rewrites it.
  The public site's "you need your own Morrowind" copy states the ownership requirement; on this
  server the invite is the gate.

## OT3-161 / OT3-1011 Open beta: no invite, hosted files for every signed-in account (2026-11-30)

**Superseded for the 2026-11-30 release by OT3-1058 (2026-12-01), below: the server stays
invite-only.** The `serveToAll` switch described here is built and ships, switched off.

**Decision (maintainer, 2026-11-30).** The beta is uncapped with no invite code
(`[login] requireInvite = false`), and every signed-in account gets the hosted retail game files
with no upload ("Everyone, no upload"). This supersedes the UAT note above for play.opentes3.com.

- **Its own switch: `[content] serveToAll`, default OFF.** When on, every account that exists and
  is not banned reads the server's own Data Files (`/mwdata`) without uploading its ESMs, and the
  game page skips the upload wizard (`/locker/needed` answers `owned: true, grant: "all"`). It is
  NOT derived from `requireInvite = false`: who may sign up and who is handed the game are
  separate answers, the second has legal weight (docs/LEGAL.md), and "closed" registration also
  has `requireInvite` off. Read on every request, like `serveToInvited`.
- The upload path stays available, never required; accounts that uploaded work as before. An
  anonymous visitor still gets 404; a deleted account (sessions revoked, no document) and a banned
  one hold no grant. Google/Discord sign-in and the stated 13+ minimum age (OT3-425) are unchanged.
- `serveToInvited` keeps its meaning (invite links already out still mark accounts invited).
- The config check WARNs (`content.serve_all`) on open sign-up without `serveToAll`: with
  `requireInvite` off a new account is never marked invited, so every new player would be sent to
  the upload. Open registration itself is now INFO for the playtest profile too.
- `/auth/providers` advertises `hostedFiles` (`all` | `invited` | `none`); the `/play` front door's
  "What you need" and the launcher's arrivals notice read it, so they say "no invite, no upload"
  on an open server and "bring your invite" on an invite-only one.

**Implies.** Peer build (server) and engine bake (play/ pages). Live config at the release deploy,
with the maintainer's confirmation: `[login] requireInvite = false` and `[content] serveToAll = true`
(`serveToInvited = true` may stay). Both are in `deploy/config.playtest.example.toml`.

## OT3-1058 Invite-only at the 2.0 release; the sign-in page points to the Discord (2026-12-01)

**Decision (maintainer, 2026-12-01).** Keep invite-only at this release instead of opening
sign-up. This supersedes the 2026-11-30 open-beta decision (OT3-161 / OT3-1011, above) for this
release; opening sign-up is a later decision of the maintainer's.

- `[login] requireInvite = true` stays: a new account needs the invite code once (OT3-700).
  The 2.0 announcement on the Discord gives the code to players. The code is never written into
  a tracked file, a ticket or a log; owners read and rotate it on the dashboard overview.
- `[content] serveToInvited = true` stays: invited accounts play from the server's hosted Data
  Files with nothing to install or upload.
- `[content] serveToAll` is **not set** (off). The code (OT3-1011) ships dormant.
- New: `[login] inviteHelpUrl = "https://discord.gg/PzFfDkbSue"`. When the help link is a Discord
  invite, the invite screen says "Need an invite code? Join our Discord and ask there." (`ff7a4478`,
  server/web/play.js; any other https link keeps "Get an invite code here.").
- The maxPlayers 30, probationHours 24 and appealContact (the Discord link) answers of
  2026-11-30 stand.
- The landing site (opentes3.com, branch `faq-2026-11-30`) says the same: an invite code from the
  Discord, Google or Discord sign-in, 13+, nothing to install or upload.

**Implies.** No new build beyond the release (`ff7a4478` is in it). Live config at the release
deploy, with the maintainer's confirmation: add `inviteHelpUrl`, leave `requireInvite` and
`serveToInvited` as they are, keep `serveToAll` unset (docs/RELEASE-2026-11-30.md section 3). The
example configs (`deploy/config.playtest.example.toml`, `deploy/config.production.example.toml`)
and `server/test/playtest-profile.test.ts` still carry the open-beta values; they are not the
live config, and a deploy never rewrites the live config from them.

## OT3-640 A merchant's fixed stock in a shared world (2026-11-16, delegated)

**Decision.** A merchant's own first-seen stock that is not a restocking entry comes back on a
per-item timer: `[economy] fixedStockRestockHours`, default **72 game hours** on the world clock
(three game days, about 2.4 real hours at scale 30), counted from the sale that first left the item
short. Only the shortfall returns, never more than the first-seen count, so an item sold back
before the timer ends is not doubled. Three things never return:
- quest items and bound items (the notable list, quest-reward artifacts): the unique set is OT3-410's,
  unchanged, and such an item in a merchant's pack stays sold once for the world;
- anything players sold in (it is not first-seen stock; OT3-367 still expires it);
- gold (the purse keeps its own per-character rule, OT3-411).

The record's restocking entries come back after 24 game hours (OT3-126). That is this server's rule, not
vanilla's: there only the merchant's gold waits 24 hours (`fBarterGoldResetDelay`), and a sale never uses up
a restocking entry (`containeritemmodel.cpp`). `0` turns the fixed-stock rule off.

**Why.** Vanilla sells fixed stock once because every player has a private world. Morrowind.esm has
351 bartering NPCs, 236 of them with more than three fixed-count entries in their own pack (1,725
fixed entries against 1,427 restocking ones): in one world the first buyers strip them for good.
A per-character view of the stock was the other option; it would let every character buy every
merchant's whole stock at once and needs a second copy of each merchant row per character, where a
timer keeps one shared shop, keeps scarcity for three game days and costs one small map per
merchant. 72 hours is vanilla's own "the world refreshes" figure (fCorpseRespawnDelay). The stock a
merchant keeps in the crates and on the shelves it owns is not part of this: those are per character
already (OT3-82, OT3-165).

**Implies.** Built: `restockFixedStock` / `noteStockShort` (`server/src/core/worldstate.ts`), the
`fixedOutAt` stamps on the merchant row, `omwmp_merchant_fixed_restocked_total`. Not proven in a
harness scenario (no Seyda Neen merchant carries fixed stock in its own pack).

## OT3-641 Respawn pace in a shared world (2026-11-16, delegated)

**Decision.** Within OT3-420 (respawn runs on the shared world clock; rest never moves it) and
OT3-270 (what comes back at all), the delay now depends on how many characters use the cell:
- A cell one character uses keeps vanilla's **72 game hours**. Every further character that entered
  the cell (outdoors: it or a neighbouring cell) within `[respawn] windowHours` (24), or stands
  there now, shortens it in a straight line down to `busyHours` (**12**, about 24 real minutes at
  scale 30) at `busyVisitors` (**6**): 72, 60, 48, 36, 24, 12 hours for 1 to 6 characters.
- Paced: content actors that come back anyway and matter to no quest: Respawn-flagged ones (guards,
  some creatures) and open-world hostiles (cave bandits, tomb guardians).
- Not paced: quest kill targets and story-relevant actors keep their 2 hours and their witnesses'
  `dead` fact (OT3-270, OT3-511); named actors on the content table's unique list and quest-item
  carriers keep 72; a death whose record the holder did not name keeps 72. Nothing that stayed dead
  before comes back now.
- Never on top of its killer: a due respawn waits while a character that landed a blow on the actor
  has not left the cell, for at most `killerHoldHours` (24) past its due time. A killer who left and
  comes back is an entrant like any other, as in vanilla.
- Nor beside anybody else (finding 1145, 2026-12-22): a due respawn also waits while somebody who has been in the place for 10 s or
  more stands within 1,500 units of the body or of the actor's own place, for at most `killerHoldHours` from the first time it had to wait.
- When such a death is forgotten the server asks the sim peer to stand the actor up (the OT3-634
  path; for a Respawn-flagged actor only when it is forgotten before 72 hours, since the engine's
  own respawn waits the full 72 and at 72 it stays the engine's, as before).

**Why.** One player skipped the 72 hours by resting; a crowd cannot, and loot is per character but
the things to fight are not. A fixed short delay would turn every cave into a faucet for a solo
player too, so the vanilla delay stays wherever one character plays alone and the shortening is
bounded (1 to 72 hours at load, a WARN under 4). Traffic is memory only: after a restart every cell
is quiet until players walk through it again, which errs toward vanilla.

**Levelled-list spawns (OT3-664, 2026-11-17).** 5,082 of the 5,415 outdoor creature placements in
Morrowind.esm (56 of 58 around Seyda Neen) are levelled lists. The peer's engine re-rolls a list
only when it loads the cell, 72 hours after the death, so a busy area it never unloads stayed
empty. Now the holder flags the death of a list's spawn (ActorDeath `lev`: the engine finds the
list whose spawned actor it is, so a summon or a script-placed creature is never flagged); the row
is paced like an open-world mob's (same exclusions: a named record or a quest-item carrier keeps
72 h), never forgotten while its killer stands in the cell, and when the server forgets it, paced or
at 72 h, it asks the holder to re-roll the list (ActorReroll, `mp.rerollLevelled`): the corpse is
deleted and a fresh creature is rolled at the lowest level around it (OT3-663) and named like any
list spawn. A summon's or a PlaceAt's death keeps the old rules.

**Implies.** Built: `server/src/core/respawnpace.ts`, `liveDeaths` in `worldstate.ts`, the `paced`
flag on a death row, `omwmp_actor_deaths_shared_total`, `omwmp_actor_respawns_total{kind,pace}`,
`omwmp_actor_respawn_held_total`. Server only. The early revive of a Respawn-flagged actor on the
peer is unproven until a sweep runs it (open-world actors use the OT3-634 path as it is).

## OT3-682 A voice line on silent audio ends on time (2026-11-17, delegated)

**Decision.** The engine side, not a page prompt. While the browser's audio output is suspended
(no click or key press on the game page yet), a voice line counts as finished once its nominal
length has passed (8 s when the file does not say), so `SayDone` and everything waiting on it go
on: Jiub asks the name, the escort and the dock guard speak and move on. The line is then dropped,
so it does not start late over the next ones once the page resumes audio. With audio running
nothing changes.

**Why.** A "click to begin" prompt would still leave the game stalled until the player found it,
and any other path to a suspended context (a reload, a bookmark, a browser that does not carry the
launcher's click over) would hang the opening the same way. The scripts must not depend on the
output device; silent lines that run their length keep the opening's pacing.

**Implies.** `openmw/apps/openmw/mwsound/soundmanagerimp.cpp` (web build only; it reads the page's
`window.__omwAudioCtxs`). Needs an engine rebake; s590 proves it.

## OT3-654 The chargen ceiling binds in the real client's order, observed first (2026-11-17, delegated)

**Decision.** A new character's first attributes and skills after ChargenComplete (the shipped
client's order: it stays silent until creation ends) are checked against the most its race, class
and sign can give, once per field, in that session only. One mode covers this and the older OT3-9
check at the ChargenComplete edge: `[limits] chargenCeilingCheck`, **observe** by default (the
excess is counted as `chargen_over` and stored as declared), **enforce** clamps.

**Why.** The OT3-9 clamp had only ever been exercised in an order the client does not use, so in
practice it has never run against real new characters; a content-table misreading (a custom class,
a birthsign) would cut an honest character's stats for good. OT3-421: a check is enforced only after
a playtest shows no false refusals. The counter says when to switch.

**Implies.** `server/src/core/playerstate.ts` (`clampToChargenCeiling`, `handleNumberMap`),
`Player.chargenCeilingDue`, `[limits] chargenCeilingCheck` (config, configcheck's mode table,
PLAYTEST-OPS "Checks"). Server only.
## OT3-651 Teleporting and levitation switches are each player's engine's (2026-11-17, delegated)

**Context.** Vanilla keeps one teleporting flag and one levitation flag in the engine's World.
Scripts that test where the player is switch them: TribunalMain (a startup script, every frame:
levitation off in "Mournhold...", both off in "Sotha Sil,...", both on elsewhere), BloodmoonMain
(Mortrag Glacier, on a change of cell), Dagoth Ur's welcome (DisableTeleporting once) and the
Facility Cavern's `enable_teleport` activator.

**Decision.**
- Each player's own engine runs those scripts (they are client class, or everything runs
  everywhere with `[sharing] scriptClasses` off) and keeps its own flags.
- The sim peer never applies the four opcodes. Its player is a dummy that stands beside whichever
  real player anchors a cell, so with classes off TribunalMain there switched levitation off for
  every avatar the peer simulates (npc.cpp / creature.cpp fly only while it is on).
- The flags are **not** added to the character record. TribunalMain re-applies the rule every
  frame, so a relog inside Mournhold or Sotha Sil is back under the rule within a frame. That
  same per-frame `EnableTeleporting` also overrides Dagoth Ur's one-shot DisableTeleporting and
  BloodmoonMain's Mortrag Glacier switch in vanilla with all three ESMs loaded, and we keep that
  vanilla behaviour.
- `enable_teleport` (classed world) is moot for the same reason and is left as classed.
- Asked again as OT3-3763 (27 December): Recall and the Interventions work beside the Heart in spite of what Dagoth Ur says.
  Read in the three files again: so they do in the original with Tribunal installed, and nobody is hurt or shut in by it. No rule
  of our own (Hircine's maze has one, finding 808, because nothing leads back in there).

**Implies.** Built: the peer no-op in `mwscript/miscextensions.cpp`, which logs
`[mp] world flag: <op> from script '<id>' not applied on the sim peer`; the
`types.Player.isLevitationEnabled` binding; the `worldflags:` test hook; and scenario s700.
Revisit if content without Tribunal is supported, or if a mod sets a flag once and relies on the
save keeping it: then the flags belong in the character record (vanilla saves them as TELE/LEVT).
## OT3-663 Levelled roll level in the cells around a player (2026-11-17, delegated)

**Decision.** A levelled list (creature or item) rolls at, in order: the **lowest** level among the
avatars in its own cell (OT3-97, OT3-598, unchanged); else the **lowest** level among the avatars
in the 3x3 of exterior cells around it (the ring whose load rolled it); else the nearest avatar
anywhere; else the peer's dummy (level 1, now logged as such). Avatars are read from the peer's
avatar registry, so a body moved into a cell the peer has not inserted yet counts.

**Why.** OT3-419 said "nearest avatar solo, the party anchor for parties" and the release table
(row 7) and OT3-97 say "lowest present". Most lists roll as a NEIGHBOUR of the player's cell, where
"present" was empty and "nearest" was whoever the peer's actor list held: another player three
cells away, the dummy's level 1, or for a group the member who happened to be nearer. The lowest in
the ring extends the release rule to the cells a player's arrival loads, so a newcomer next to a
veteran meets newcomer spawns and a level-30 player arriving alone meets their own level.

**Implies.** Engine C++ (`mwmechanics/actors.cpp` nearestAvatarLevel, `mwmp/puppets` avatarRefs,
`mwclass/creaturelevlist.cpp` logging): engine rebake and peer rebuild. s199's last hop asserts it.
## OT3-643 Localized copies prove ownership; the world stays the server's (2026-11-17, delegated)

**Decision.** A genuine localized Morrowind (so far: GOG's French and German GOTY, and GOG's
English copy, whose Tribunal.esm differs from the maintainer's) is accepted as **ownership proof
only**, by default (`[locker] acceptKnownEditions = true`). Its owner plays on the server's own
English data, exactly like an English owner; nothing of their copy is loaded. The upload wizard
says so before the upload ("Any genuine English, French or German Game of the Year copy proves you
own the game. Your files are only the proof: the world and its text are in English..."), and a
refused master names every accepted edition by name and size.

**How.** `server/src/core/editions.ts` catalogues each edition's sizes and hashes. GOG's public
depot manifests give MD5s, not SHA-256s, so the locker also hashes the uploaded bytes with MD5 and
accepts a catalogued MD5 at its catalogued size (a second preimage of MD5 is out of reach; only
collisions are cheap, and a collision does not help anyone match a published file). An operator can
add `"<Name>.esm:md5:<md5>:<size>"` to `[locker] esmHashes` the same way.

**Not changed.** The own-files route (`[content] enforce`) still compares sizes against the world's
edition, so a mixed load order stays refused under `sizes`/`hashes` (OT3-492). Editions GOG does not
sell (Spanish, Italian, Polish, Russian, Czech, the 2002 disc) stay unaccepted until a genuine copy
or a public manifest gives their hashes (docs/DATA-RELEASE.md "Collected hashes").

## OT3-668 A service fee is held to the payer's pack (2026-11-17, delegated)

**Problem.** A purse RISE no BarterDone paid for, beyond the merchant's starting purse, was noted as
a `merchant_gold_delta` anomaly. A service fee (travel fare, training, spell, repair) is exactly
that, and every travel NPC in Morrowind.esm starts with 0 barter gold, so every honest strider,
boat or guild guide trip added a note to the traveller's account.

**Decision (option b of the ticket).** The fee is excused when the server sees the payer's own
pack gold fall by at least as much within **30 s** (`FEE_PAIR_MS`, `server/src/core/feepair.ts`),
in either order: the purse op leaves at the window's close, the declaration showing the payment on
the 2 s inventory beat. It is noted:
- at once, when the fee is more than any gold the server has seen in the pack (held now, or the
  OT3-539 peak; no pack doc = none seen);
- otherwise once the 30 s have passed unpaid: at the payer's next declaration, next purse op, or
  the 5 s server sweep of players in the world.

A purchase (the part a BarterDone explains) soaks up its own fall too, so a purchase's fall cannot
excuse a later fake fee. Falls and fees are paired by amount, not by merchant.

**Rejected.** (a) excusing a fee up to the gold the pack holds: a modified client could raise a
purse unnoted by up to its own gold, again on every op; (c) a fixed fee floor: either too low for a
long boat trip or a costly trainer, or high enough to hide real abuse.

**Known gaps.** A pack fall that went somewhere else (gold dropped or put in a chest) inside the
window can pay for a fee. A payer who disconnects inside the window is not noted (they are no
longer swept). It is a moderation note either way: nothing is refused, as before.

## OT3-179 Which chests are personal stashes (2026-11-17, delegated)

**Decision.** Every rented room's own chest is a personal stash, derived from the content files
(no hand list): for each bed that a `rent_*` global lets the player use (the ACTI ref's BNAM, the
global the publican sets when renting the room), the nearest container in the same cell within
**300 units** of the bed whose record holds no items (no NPCO), does not refill (not Organic or
Respawns) and is not locked or keyed. `tools/scan-quests.mjs stashChests` writes it as
`stash-chests.json` with the phase tables; the server re-keys it into the world's content list like
every scanner table and adds the operator's own `stashes` list to it.

On the retail data that is 10 rooms: Ald-ruhn Ald Skar Inn; Balmora Council Club and Lucky Lockup;
Caldera Shenk's Shovel; Maar Gan Andus Tradehouse; Pelagiad Halfway Tavern; Sadrith Mora Gateway
Inn; Tel Mora The Covenant; Vivec Black Shalk Cornerclub and The Lizard's Head. Left out by the
rule: Balmora Eight Plates and Ghostgate (the nearest empty chest is 593 and 359 units from the
bed, outside the room's reach), Vivec Flowers of Gold (the room's chest is locked at 25), Balmora
South Wall, Ebonheart Six Fishes, Sadrith Mora Fara's and Mournhold Winged Guar (no empty
container by the bed).

- The room is reached as in vanilla: rent it (or pick its door). The stash itself is always the
  character's own: each character sees only what they put in, it survives restarts and cell resets.
- The server marks a stash's ContainerState `stash`, and the client forgets the chest's owner (the
  innkeeper), so taking back what you stored is not theft.
- A chest that was already opened as an ordinary one before this shipped becomes a stash at its
  next open when it holds nothing shared (`world.stash_adopted`); one holding shared items stays
  shared (`world.stash_not_adopted`, once per process).

**Guild strongboxes: none.** Morrowind has no guild strongbox object. Faction-owned empty
containers exist in only a handful of halls (three chests in the Ald-ruhn Fighters Guild; NPC
desks and sacks elsewhere), and the full guild chests hold the guild's supplies, which a stash
would empty. A guild stash needs a new placed container per hall: a follow-up ticket. (Settled by
OT3-716 below: the faction-owned empty containers are the member stashes, and nothing is placed.)
## OT3-644 A story actor dies for whoever kills it, in their own world (2026-11-17, delegated)

**Decision.** A player's blow on a protected story actor (content-table `storyActors`: Vivec,
Caius, Divayth Fyr, Yagrum Bagarn, Fargoth, ...) that no quest stage of theirs licenses forks the
fight into that player's own world, exactly as a licensed blow does (OT3-269), instead of being
spared (OT3-164). `[phases] storyUnlicensedFork = true` is the default; `false` restores the spare.

**Why.** Vanilla lets one player kill any of them at a price ("the thread of prophecy is
severed"), and the main quest's back path needs it: Vivec's Wraithguard taken to Yagrum Bagarn
(CX_BackPath). OT3-164 protected these actors because a kill in the shared world ended the story
for everyone. Since OT3-269/270 a fork is private: the copy, its death, its corpse and the
consequences belong to the attacker (and the party members who share the fork), the original
stands untouched for everyone else, so the protection has nothing left to protect. A licence still
matters for who joins a fork as a sharer (fork.ts defaultForkSharers).

**Implies.** The server sends the peer's StoryLicense with `open = true`; forkrule.lua forks an
unlicensed blow when it is set (melee in companion.lua, spells and siders in combat.lua); fork.ts
admits it (`omwmp_phase_forks_total{result="story_unlicensed"}`). s200 pins the old rule with the
flag off; s660 drives the Vivec kill. Not proven yet: that Wraithguard reaches the killer as
quest corpse loot (the generated content table must list it as a quest item vivec_god carries),
and CX_BackPath end to end.
## OT3-715 A forced greeting from a fought actor is its fighters' (2026-11-17, delegated)

**Decision.** While an actor's fight is remembered (6 h after the last blow a player landed on it),
its scripted `ForceGreeting` opens only on the screens of the characters who fought it. Every other
client that sees the cell blocks it in the engine before the window opens. An actor nobody fought
is unchanged, so a greeting that a player's approach triggers is still each approaching player's own.
A bystander who later fights the actor becomes one of its fighters, so their own run of the beat greets
them.

**Why.** Yield scripts (Tribunal's dandrasScript and karrodScript, the vanilla brawl and yield
scripts) are client-class and read the actor's health, which comes from the peer and is the same on
every screen. A bystander's copy saw someone else beat the actor and opened its greeting. Dandras's
greeting has no journal filter: its results (SetHealth 0, Journal TR_DBHunt 100) ran on the bystander.
The dialogue lock arrives after the window opens. It can close the window, but it cannot undo what the
greeting already ran. So the window must not open at all. The memory is as long as a fought death's
owners (killeffects REPLAY_MS): the bystander's engine keeps the beaten state in the script's local
and would greet them the moment the block lifted.

**Implies.** The peer reports `ActorFought` (who landed a blow on a scripted actor, once a minute per
player). A relayed spell hit counts too. The server keeps the fighters (`core/greetowners.ts`) and
sends `ForcedGreeting {mine}` live and again with the cell state. The engine has
`mp.blockForcedGreeting` and a check in OpForceGreeting. It needs an engine rebake and a peer rebuild.
Not covered: a bystander's copy still runs the script's other lines. Those are the KarrodBeaten story
global for a bystander at the same duel stage, and resurrect or StopCombat orders. They are a
follow-up ticket.

## OT3-719 Player-made record names are masked, not refused (2026-11-17, delegated)

**Decision.** The name of a player-made spell, potion, enchantment or item, and the text of a
player-made book, go through the public-channel chat filter (`[limits] chatFilterWords`,
`chatFilterLinks`) at RecordCreate. A match is masked with asterisks in the stored record, which is
the copy every other player and the sim peer build. The record is not refused. The author is told by
a server line. A name also loses control and bidi characters, as a chat line does. Every minted
record's texts are kept as typed in moderation.db (`record_texts`), and staff list an account's with
`/records <account>` (rank 1, a read, so no outrank check).

**Why.** The author's engine has already made the item and charged for it (spellmaker or enchanter
gold, potion ingredients). A refusal would leave it on their screen with no server id, so it could
not be traded, dropped or shown. This is the same reasoning as the value clamp on RecordCreate. The
masked copy is what others see, so the filter does its job. Party chat and whispers are exempt
from the chat filter because the people in them chose each other. A record can reach anyone, so it
is filtered like a public line.

**Implies.** The author's own engine shows the name as typed until their next join, which builds
from the stored, masked copy. The log keeps the newest 2,000 rows per account, and a book's text is
cut to 4,096 characters with its full length kept. It is not pruned by age, because an item outlives
the chat retention. Erasure deletes the account's rows. With an empty word list, only links are
masked (`chatFilterLinks` defaults to on).

## OT3-716 Guild member stashes are the containers the content gives a faction (2026-11-17, delegated)

**Decision.** A guild member stash is any container in an interior cell that the content files give
to a faction and that a member could already use freely in vanilla. The ref names an owner faction
(CNAM) and a rank (INDX). Its record holds no items, it does not refill, it is not locked or keyed,
and no script names its id. Each one is a personal stash as in OT3-179: every character sees only
what they put in, it survives restarts and cell resets, and the client forgets its owner. Only
members of that faction at that rank or above, and not expelled, may put things in (the server
refuses anyone else with `members`). Taking needs no check, because anyone else's copy is empty. The
scanner (`tools/scan-quests.mjs guildStashes`) writes these into `stash-chests.json` as
`{id, faction, rank}`. A rented room's chest, a plain record id, wins a ref that both rules pick.
Nothing is placed, and no hall gets a hand-chosen container.

On the retail data that is 44 containers in 17 cells:
- Ald-ruhn Fighters Guild: the 3 barracks chests.
- Balmora Mages Guild: 2 desks.
- Balmora Morag Tong: 4 desks, rank 3.
- Caldera Mages Guild: 4 sacks.
- Gnisis Barracks: 4 sacks. Fort Darius: 4 chests. Both Imperial Legion, rank 6.
- The Great House strongholds: Rethan Manor (Hlaalu), Indarys Manor and its services (Redoran) and
  two Tel Uvirith houses (Telvanni), rank 2.
- The Vivec Hlaalu, Redoran and Telvanni plazas: their empty crates, rank 0.
- The Raven Rock storehouses: East Empire Company, rank 6.

The Temple, the Imperial Cult, the Thieves Guild and the other Fighters and Mages halls get none:
their content gives the faction no empty container. A rented room (OT3-179) is everyone's storage
in those towns.

**Why.** Vanilla already answers the ticket's question: a faction-owned container is the faction's
own, and a member at its rank uses it without a crime. The empty ones are member storage (the
barracks chest at the foot of each bed, the members' desks, the strongholds' closets). A placed
container per hall would be a hand list with hand-picked positions, which nothing could check
without a harness run per hall. A full guild chest stays the guild's supplies, shared as before.
Any player may enter a guild hall, so a stash open to anyone there would be a free bank in every
hall. The membership gate is what makes it the guild's.

**Implies.** The rank is the character's declared faction standing (`FactionUpdate`, under the
OT3-278 plausibility check). The engine's 1-based rank must be at least the content rank + 1. An
expelled member keeps what they stored and can take it back, but cannot add to it. Client Lua words
the `members` refusal, so it needs an engine rebake (a client without it says "That would not go
in."). The peer rebuild regenerates the tables. s770 proves it in the Ald-ruhn barracks.
## OT3-713 Functional names move to OpenTES3 behind aliases; saves and the wire keep theirs (2026-11-17, delegated)

**Decision.** The operator environment variables, the metric prefix and the localStorage /
sessionStorage keys are renamed to OpenTES3 names, and every old name keeps working: the server
and the entrypoint read `OPENTES3_<NAME>` and then `OMW_<NAME>`; `/metrics` carries every family as
`opentes3_*` and again as `omwmp_*`; the pages use `opentes3*` storage keys and
`play/storagealias.js` reads the old key on a miss, mirrors each write to it and deletes both. The
page bridge gets `window.opentes3` as an accessor beside `window.omw`, which stays. IndexedDB
(`/omwsp/*` saves), OPFS (`omw-sp-mods`), Web Locks, cookies, the WebSocket subprotocol, the internal
headers, the test-only switches and the engine contract (`OPENMW_MP_*`) keep their names.

**Why.** The ticket asks for each functional identifier under the new name with an alias, and for
nothing to break for live players or the live compose files. RENAME-OPENTES3.md had put the storage
keys and `window.omw` on the "never" list because a missed migration loses data on the player's
machine. A two-way alias on `Storage` avoids that: nothing is moved, nothing old is deleted, and
whichever spelling a reader uses (the page, the engine's `omwmp:resume`, a harness scenario, a tab of
the previous build) gets the same value. Saves, mods and cookies cannot be aliased that way (an
IndexedDB mount path is inside every row and in `openmw.cfg`), so they stay.

**Implies.** The removal of each alias has its own conditions, written in RENAME-OPENTES3.md
section 9: the env names after a host edit, a pre-flight check and two releases; the `omwmp_`
metrics after the rules, tools and scenarios move; the storage mirror after the engine writes
`opentes3:resume` and one release has passed; the storage read fallback is best kept.
## OT3-718 A bystander's engine holds a fought actor's local script (2026-11-17, delegated)

**Decision.** The OT3-715 block covers the whole local script, not just its `ForceGreeting`. While
the server says a client is a bystander of a fight with an actor (`ForcedGreeting {mine:false}`),
that client's engine does not run the actor's local script (engine.cpp executeLocalScripts,
`MWMP::fightBystanderScriptHeld`). The peer and the fighters run it as before. The script's locals
stay where they were. When the bystander fights the actor, they become a fighter, the block lifts,
and the script plays the beat for them.

**Why.** Every line of a yield script reads the same peer health that the greeting did. A bystander's
copy wrote karrodScript's per-character story global `KarrodBeaten = 1`, so their own duel never
yielded. It kept dandrasScript's `deathbed = 1`, and so ordered Dandras's resurrect and `ModHealth 100`
when he died. It also sent StopCombat, SetFight and SetDisposition orders for a fight it did not fight.
Judging each of these on the server would need the server to know which script wrote a global, and a
global write does not carry that. Holding the script on the bystander's engine stops all of them at
once. It also means the bystander's script never records a beaten state that would greet them later.

**Implies.** This changes only the engine (C++), so it needs an engine rebake. The set of held actors is
the OT3-715 set: actors with a local script that some player fought, held on every other client that
sees the cell, for the server's 6 h memory or until a relog. A held actor's script does no non-fight per-character
work on the bystander's screen while the hold lasts. That is accepted, because the actors that report
fights are the scripted actors someone fought.

## OT3-720 A fork's notes are its phase's (2026-11-17, delegated)

**Decision.** The sim peer's notes about a fork's copy are sent as the copy's original plus `vphase`,
the same address its bars, death and fight already use. That covers a scripted Say, a combat voice,
AI-done, the holder's travel, and the copy's disposition and Fight/Flee/Alarm. The server relays
each note to the copy's phase only, without `vphase`. It never takes the copy's disposition or AI
settings as the original's shared base. A crime or script-combat claim from a phase member that names
the original is already routed to the copy (OT3-268). A ScriptDisposition note is already filed on
the character who made it.

**Why.** A copy has no content ref and no net id, so these notes were silently dropped. On the phase's
screens the copy's lines were never heard, a GetAiPackageDone poller waited forever, and a world
script's SetDisposition or SetFight on the copy stayed on the peer. "Applies to the fork's owner
only" means the copy's phase: its members share the copy, the same way they share its death and loot.

**Implies.** The copy's disposition and AI settings ride its beat only while they differ from the
original's, plus one more time when they agree again. So a phase screen goes back to the original's
values when a script resets them, and the original's own beats are not repeated as the copy's. This
needs an engine rebake and a peer rebuild, because the change is in the peer's Lua.

## OT3-717 Which writer of a shared stage made its enable (2026-11-17, delegated)

**Decision.** The scanner now lists the writers of each journal stage. The server derives a stage's
enable only for a write whose writer makes that enable. The server cannot name the writer of a
client's journal write, only its kind:
- A write made while the character talks (their dialogue lock is held, or was let go within 5 s) is
  a dialogue result's.
- Any other write is a script's.

So the enable is derived when every listed writer of that kind makes it. At join the kind is not
known, so every listed writer must make it. If no writer of that kind is listed, or the table has no
writers at all, the old rule applies. In the retail data this decides exactly one stage enable:
HH_GuardMerchant 50 and Drarel Andus. Ralen Tilvur's greeting enables the placed Drarel, but
ringDrarelSummoning places its own Drarel, so the placed one is not stood up for the ring's write.

A global script's journal-gated enable is also the character's while that script runs for them
(their running scripts). It is applied on the journal write that opens the gate, when the script
starts while the gate already holds, and at join. The retail data has 13 such listings, in 5
client-run global scripts: bonescript, scrollsales, colonyassassin, colonyguards and werechangescript.

**Not done here** (OT3-723): gates that read globals, timers or distances, and option (a), which
mirrors the character's phase view into the client's engine.

## OT3-801: players in different phases do not meet on the sim peer (2026-11-18)

A base-phase player's avatar is now tagged `base` on the peer (it used to go untagged, and an untagged
body meets every phase, so another character's phased NPCs could attack it, s723). Consequence, accepted:
two players in different phases no longer reach each other on the peer, which includes PvP across phases.
Two players in the same phase (both base, or the same fact set) still meet as before. Phase isolation wins
over cross-phase PvP (coordinator decision; product calls delegated by the maintainer).

## OT3-862: only a peer's own fault counts against the players in flight (2026-11-27, delegated)

**Decision.** The OT3-278 crash quarantine (and the OT3-391 poison signatures) count a peer death
only when the peer died of a fault: a fatal signal it raised itself (SIGSEGV, SIGABRT, SIGBUS, SIGFPE,
SIGILL, ...) or a non-zero exit code. A peer killed from outside strikes nobody: SIGKILL (the kernel
or a cgroup OOM killer, an operator, a harness), SIGTERM/SIGINT/SIGHUP (a stop), a wrapper's 137/143,
or a spawn that never ran. `peer.crash_unattributed` logs who was in flight instead. Fault exits keep
the existing rule unchanged: one crash never acts, and an account (or a signature) in flight at two
fault crashes inside `peerCrashWindowMin` is disconnected and flagged (or poisoned), a lone sender
included. A kill between two faults neither counts nor resets the strikes.

**Why.** A player alone on a peer is in flight at every death, so two unrelated kills in 30 minutes
kicked them (s865: two scripted SIGKILLs 18 s apart kicked bot-a). Being in flight is evidence only when
the peer died on something it parsed, and an outside kill is not that. Of the ticket's options this is
the one that removes the false kick without weakening the case the quarantine exists for (a crafted
input that crashes the peer on demand ends in a segfault or an abort, which still counts). "Two
distinct implicated senders" would never catch a lone attacker; "the same sender across peers" needs
more than one peer, and production runs one.

**Accepted gap.** An input that makes the peer allocate until the OOM killer fires is not attributed.
The supervisor's crash-loop backoff and the bounded inbound schemas (OT3-278/OT3-391) still apply.
A lone player in flight at two genuine fault crashes (an engine bug, not their input) is still kicked
and flagged; staff can lift the flag (`/admin` quarantine), and the anomaly names the evidence.

## OT3-900 An ash vampire's death weakens its owners' Dagoth Ur (2026-11-27, delegated)

**Decision.** Each ash vampire a character kills weakens Dagoth Ur for that character, and for no
one else. The server derives the weakening from the character's facts and the actor never
accumulates it:
- **The count.** A character's count is the number of ash-vampire refs they hold a `dead` fact on.
  These are the refs phase-refs.json lists for the records `ashvampire` is attached to. A storied
  shared death files `dead` on its owners: the fighters and their party (OT3-812, the same
  attribution as OT3-292's OnDeath credit). A fork's death files it on the fork's members. So each
  vampire counts once per character. A bystander's count never moves, and a vampire killed again
  after its 2 h reset counts for the new killer only.
- **The shared Dagoth Ur (`dagoth_ur_2`, Fight 100).** He fights in the shared world (OT3-270), so
  the one actor is held at the smallest count among the humans fighting him now. A fighter is
  someone who landed a blow on him in the last 90 s, the OT3-902 fighter set. With nobody fighting
  he is unweakened. The count is recomputed on every fighter report and again when the fight
  lapses.
- **A fork's copy (`dagoth_ur_1`, Fight 40, always fought in a fork).** The copy is stood up at the
  smallest count among the fork's members. The count rides the variant row.
- **What one vampire takes.** The script's step, as OpenMW runs it:
  - Both forms lose 5 Strength, 5 Willpower and 5 Speed.
  - `dagoth_ur_2` also loses 50 Health, 50 Fatigue and 250 Magicka, base and current.
  - `dagoth_ur_1` loses only the attributes. OpenMW ignores a remote dynamic mod on him outside
    his cell ("Compensating for broken script"), and no vampire shares his cell.
- **The peer and the clients.** The peer no longer runs `ashvampire` (default
  `[sharing] peerClientScripts`). With the class table on, a client's order from it is dropped
  (`server_computed`).

**Why.** On the peer, every vampire death took 5 points off the ONE shared Dagoth Ur for
everyone. That held for anyone's kill, and again after each reset, with no limit. So a bystander,
or a player who arrived later, fought a Dagoth Ur weakened by other people's kills. Only the
killer's own client ran a copy of the script, and it changed only that client's puppet, which the
peer's stream overwrites. Neither is the per-character story that phases promise.

Facts already say which vampires a character killed, and they survive relogs and restarts. So
the weakening needs no new stored state, and it cannot be farmed.

For the shared fight, the smallest count means no fighter faces a Dagoth Ur weaker than their own
story made him. A helper who killed no vampires makes the fight harder for a veteran beside them,
not easier for themselves. This follows OT3-902 and OT3-670: the shared actor runs on its
fighters' story, never on a bystander's.

**Rejected:**
- **The largest count.** A veteran would carry a fresh character through a weakened fight their
  own story never earned.
- **The first fighter's count.** It depends on order, and a later fighter could inherit someone
  else's story.
- **Forking `dagoth_ur_2` per character.** This reverses OT3-270 for one actor. It also costs a
  phase slot per fight in the one chamber where the whole server converges.
- **Letting the script run and be "attributed".** A mod has no owner, and the actor is shared.

**Implies.**
- **The mechanism.** The server sends the holder a `ScriptOrder {kind: 'weaken'}` with no `by`,
  carrying absolute offsets from the record. The actor's own script (`companion.lua` applyWeaken)
  applies only the difference from what it already took and saves that, so a repeat changes
  nothing and a smaller count gives the points back.
- **A fork's copy takes only the attributes.** Its bars are copied from the original, or from the
  peer's last report of the copy, which already carry whatever they carry.
- **The dynamic part is nearly moot, as in vanilla.** DagothUrCreature2 resets health and magicka,
  and lowering fatigue base and current together keeps its ratio.
- **No tables, no weakening.** Without the tables no vampire death is storied and none is counted,
  so he is never weakened.
- **The vampires' `SetHealth 0` branch.** It runs once the character's C3_DestroyDagoth reaches 50,
  and it no longer runs on the peer, where it would have killed them for everyone (as OT3-901 did
  for EndGame).
- **Needs** a peer rebuild (server, peer Lua and config) and an engine rebake for the client Lua
  baked into openmw.data.
- **Tests and the scenario.** server/test/deathweakens.test.ts and the Lua runner cover it. s964
  drives it (written without a run).

## OT3-948 A scripted quest transport moves only the character who asked (2026-11-27, delegated)

**Decision.** The party follow (OT3-79/OT3-434) stays armed by the Travel window only. A dialogue
result that moves the asker by script (Asciene Rane's "transport to Mournhold", MHTransportScript's
`PositionCell`) is personal: it also writes the asker's own quest state (TR_DBAttack 60), and a
member pulled along would land in Mournhold without that state. Each member asks her themselves.

**Rejected.** Offering the follow for any scripted `PositionCell` out of a conversation at fare 0:
it would move members past quest gates the script checks for the asker alone.

## OT3-943 A scripted water level is the character's who pulled the lever (2026-11-27, delegated)

**Decision.** `SetWaterLevel` / `ModWaterLevel` from a lever is a quest effect, so it belongs to
the character who pulled it, like every other quest effect in v2 (module 18). Tribunal's two water
levers are `changeWater_-550_400` (the two cranks in Old Mournhold: Forgotten Sewer: 0, then 400,
then -550) and `torch_lever` (Temple Sewers West: -1500 rising to 850, which floods the Black Dart
gang). Both now run on the puller's own client (`server/tools/script-class-overrides.json`:
client), and that client's water moves. Nobody else's water moves, and the sim peer's shared copy
of the cell keeps the content's level.

The owner's game and the peer's body must agree on that water, because the peer's hp is the
player's. So:
- The client says what its own interior's water stands at (`scripts/mp/ownwater.lua`,
  `CellWater`). It does so on a change, on entering a wet interior, and every 10 s.
- The server checks the claim (a human, its own current cell, an interior the cell-water table
  lists as wet, a finite level) and hands it to the peer that holds the cell. It goes to that
  peer only, for that player only (`core/ownwater.ts`, `AvatarWater`).
- The peer applies the level to that one avatar (`mp.setAvatarWater`). It sets the body's
  drowning, swimming and wading (`World::isUnderwater`), the swim level its movement uses
  (`PhysicsSystem::prepareSimulation`), and OT3-916's "owner is dry" test. Every other actor
  keeps the cell's level.

The cell-targeting bug is fixed whatever the level's owner. The three water commands act on the
cell of the running script's own object (`waterplane.hpp scriptWaterCell`), not on the cell of
the peer's player. A global script still uses the player's cell, as vanilla does.

**Why.** On the peer, the commands moved whichever cell the peer's own player was parked in, or
none at all. With the class table off (the default), the lever ran on the puller's client, so
only that client's water moved. The peer's body stayed under the content's water. A player
standing on the floor the crank drained (s943: the door landing at z -431, the content's water at
0) drowned on the peer. OT3-916's hold-dry compared the owner's feet with the cell's water, so it
could not save that body. A per-character level held by the owner's own engine matches what each
player sees. The owner's word is enough here, the same trust OT3-916 already gives declared feet
under the WoW model. A false level changes only the liar's own body's water, never anyone else's,
the shared cell's or an NPC's.

**Rejected:**
- **A shared level per cell, run by the peer and pushed to every client in it.** One player's
  crank would drain or flood the sewer for strangers mid-swim. A newcomer would find the puzzle
  already solved, or undone. That is the shared-world story phases were built to end.
- **A phase fact (the level in the phase key, one water plane per phase).** A fact is per ref and
  a level is per cell. A level in the key would split every phase in the cell for a puzzle state,
  and the peer's planes are per room, not per phase (OT3-913). For each body the per-avatar level
  gives the same result at no phase cost.
- **Persisting the level.** It lives as long as the client's cell state. A relog starts from the
  content's level, just as the lever's own locals do (the crank's direction, the torch lever's
  "stuck" state), so the puzzle can be played again and never jams.

**Implies.**
- **What stays shared.** An NPC in the cell (the Black Dart gang) meets the content's water on the
  peer. The torch lever's `SetHealth 25` on them reaches the peer as a client-class dynamic-stat
  order (OT3-291), as before. The room's physics plane (water walking, projectiles meeting the
  surface, OT3-913) also stays at the content's level, for everyone.
- **Needs** an engine rebake (engine C++ and the client Lua baked into openmw.data) and a peer
  rebuild (engine C++, the server, and the class table rebuilt with the overrides).
- **Tests and the scenario.** Covered by `testwaterplane.cpp`, `server/test/ownwater.test.ts`
  and the Lua runner. s943 drives it (written without a run).

## OT3-954 No fsync on the world's event loop (2026-11-27, delegated)

**Decision.** The persist layer never syncs the disk on the event loop. Every fsync it needs runs on
one worker thread per process, the disk worker in `server/src/persist/sqlite.ts`. Item moves stay
atomic across world.db and players.db, including across a power cut.

**Why.** In s463 a drop's `commitTogether` held the world's loop for about 14 s (OT3-953), and every
client and the sim peer timed out at once. In production that disconnects the whole world. The
cause was step 1 of the intent journal, which committed world.db with `synchronous = FULL`: one
fsync on the loop per item move. It was not the only one. Measured with an LD_PRELOAD shim that
makes every fsync take 400 ms (`server/test/persiststall.test.ts`), the old code made 15 fsyncs on
the main thread in eight item moves and one pair of sweeps. The loop ran up to 1.6 s late, and
`persist.slow_commit` logged 0.8-1.2 s commits. The sources were:
- the FULL intent commit, once per move;
- the `wal_checkpoint(TRUNCATE)` at the end of every store's flush (45 s sweeps; it syncs the -wal
  and the .db);
- the WAL header sync that SQLite does on the first commit after each such truncation;
- `wal_autocheckpoint`, which ran a checkpoint inside whichever commit crossed 1000 pages.

With the change, the same workload makes no fsync on the main thread, and the loop is at most a few
milliseconds late.

**How.**
- **Item moves: a write-ahead record on both sides, not an fsync between them.**
  - Step 1 commits world.db: the cells plus the intent row. It is synchronous NORMAL now.
  - Step 2 commits players.db, in one transaction: the character writes plus a `cell_redo` row that
    holds the cell rows step 1 wrote. Its key is the world.db's new `ident` and the intent id.
  - At boot, an intent replays the character side, as before. A redo row above world.db's intent
    high-water (`sqlite_sequence`) writes the cell rows back. A WAL file loses only a suffix, so
    if world.db lost step 1, it also lost everything after it. The redo row also raises the netId
    ceiling past every id it holds.
  - Both records are deleted only after the disk worker has fdatasync'ed both files (`Atomic.durable`).
    One sync covers every move written before it started. A failed sync keeps the records, and
    the boot replay of a leftover record is a no-op (rev-guarded, below the high-water).
  - The old step 3 deleted the intent right after a NORMAL players.db commit. A power cut could
    keep that delete and lose the character write. The new test reproduces the loss on the old
    code.
- **Checkpoints.**
  - `openDb` sets `wal_autocheckpoint = 0`, and a store's sweep calls `checkpointSoon`.
  - The disk worker checkpoints every database the process opened, PASSIVE, once its -wal passes
    4 MB (it polls every 30 s), or when asked with `force`.
  - PASSIVE never takes the write lock, so a commit on the loop never waits for it. The worker's
    connection is NORMAL, so it syncs the -wal before copying and the .db before letting the WAL
    restart.
  - A store's `close()` (shutdown) still folds the WAL back synchronously, so a stopped world
    leaves one .db per database. The tools open the files exclusively (`openExclusive`) and would
    otherwise meet a live -wal.
  - Backups need no checkpoint: `tools/backup-sqlite.mjs` uses VACUUM INTO.

**What still syncs on the loop.**
- When the WAL restarts after a complete checkpoint, SQLite syncs the new WAL header on the
  committing connection. Only `synchronous = OFF` skips that sync, and OFF can corrupt the file on
  a power cut (sqlite.org ticket ff5be73dee). This is one in-place, one-page datasync per 4 MB of
  writes per database, instead of one per move plus four per sweep.
- At boot (the replay) and at shutdown (`close()`), syncs run on the loop. No player is
  connected then.
- The operator's export (`net/admin/ops.ts`) still runs a TRUNCATE checkpoint.

**Rejected:**
- **A worker thread that does the FULL commit.** Its fsync would hold world.db's write lock, and
  the loop's next commit would wait on `busy_timeout`. That is the same stall.
- **Deferring the character side until world.db is synced.** A trade or a layer handoff of that
  character would have to wait or be refused, and a kill -9 in the gap would lose writes that are
  on disk today.
- **`synchronous = OFF` on the loop's connections.** It risks corruption on a power cut.
- **Making the clients' liveness tolerate a slow server.** That only bounds the damage. The stall
  would still freeze every socket.

**Needs** a peer (tier2) rebuild (server TS). There is no engine change. The players.db migration
`007-cell-redo` and the world.db migration `005-ident` are additive.

## OT3-255 A WebGPU failure while running sends the tab to WebGL2 at once (2026-11-27, delegated)

**Decision.** Once the page has chosen WebGPU, any failure of the running engine reloads the tab
onto WebGL2, and the tab stays on WebGL2 until it is closed or the player picks a renderer again
in settings. The failures are: the device is lost; 30 uncaptured WebGPU errors arrive within 10 s;
the engine's own adapter, device or surface request fails after the page's probe said yes; or
`_omw_webgpu_start` refuses. The first device loss already falls back. Before this change, the
first loss retried WebGPU and only the second fell back.

**Why.** WebGPU is the experimental renderer and WebGL2 is the proven one. A reload onto the
renderer that just failed risks a second interruption in the same play session, and in online
play every reload is a reconnect. Each failure kind used to end badly: an error burst drew a black
frame forever (an invalid bind group fails every frame, as bake #7 showed), and a failed engine
start left `#canvas` to a WebGPU surface that never presented. The threshold of 30 errors in 10 s
is half a second of per-frame failure at 60 fps. A one-off warm-up error does not come near it.

**How.** `play/index.html` `omwWebGpuFail(why)` marks the tab (`sessionStorage
opentes3.gpuFallback`), syncs saves, logs one err line (`[renderer] webgpu failed: <why>`, which
reaches /clientlog), shows the overlay and reloads. The reload resumes the game: single player
from the synced saves, online play through the tab's boot fragment and resume ticket, as an F5
does. The engine reports to the page from `omw_webgpu.cpp`: `omwWebGpuDeviceLost`,
`omwWebGpuError` and `omwWebGpuStartFailed`. A WebGL2 boot ignores all three. Tests are in
`server/test/renderer-select.test.ts`. Rejected: a live swap to the hidden WebGL2 canvas without a
reload. The hidden context has been "quiet" (OT3-920: 1x1 textures, no uploads) since the first
WebGPU frame, so it has nothing left to draw the world with.

## OT3-258 The WebGPU rollout is server config with a live kill switch; WebGL2 stays the default (2026-11-27, delegated)

**Decision.**
- The server states the rollout in config.toml `[renderer]`:
  - `webgpu = "off" | "opt-in" | "default"`;
  - `webgpuFor = [browser families]`.
- It ships `"opt-in"` with no family, so WebGL2 is everyone's renderer for the playtest and
  until a flip. The production engine has no WebGPU anyway (`build-prod.sh` never passes
  `OMW_WEBGPU`).
- A file named `webgpu-off` next to config.toml is the live kill switch:
  - every browser is told "off" from its next page load, with no restart;
  - "off" overrules a player's saved WebGPU choice and every family default;
  - `?renderer=webgpu` still works, for support, QA and the harness.
- The Settings tab shows a "Renderer" row (Automatic / WebGL2 / WebGPU (experimental)), only when
  the served engine has WebGPU or the boot asked for it.

**Why.**
- The ticket asks that a flip can be reversed "by config without a rebake". The policy used to be
  JSON baked into index.html between markers, so changing it meant rebuilding the engine image.
- A restart of the gateway drains every game, which is too slow and too costly for a kill switch.
  A file checked per request is instant.
- Leaving `?renderer=webgpu` open under "off" keeps the one way to reproduce a WebGPU bug while it
  is switched off for players.
- Hiding the row on an engine without WebGPU keeps the playtest page unchanged: a switch to a
  renderer that cannot run is worse than none.

**How.**
- GET /worlds carries `renderer` (`gateway/directory.ts rendererPolicy`). The chooser and the
  engine page cache it in localStorage.
- A boot that would be WebGL2 decides from the cache, still synchronously, and refreshes the
  cache 20 s later.
- A boot that wants WebGPU from a setting or a family default re-reads /worlds while the adapter
  is probed (2.5 s timeout). So a kill switch or an un-flip holds from the next load, even in a
  browser whose cache says otherwise.
- `webgpuFor` accepts only the families the page reports (`RENDERER_FAMILIES`, kept equal to
  `omwBrowserFamily` by a test). A typo would otherwise flip nobody, silently.
- The stages are in docs/WEBGPU.md WG16. Tests are in `renderer-select.test.ts`,
  `renderer-rollout.test.ts`, `chooser.test.ts` and `mphealth.test.ts`.

## OT3-955 to OT3-958 The four look calls from the s990 A/B (2026-11-28, delegated)

**Evidence.** s990-look-ab on 01d9ab99 (images h01d9ab9, Arc A750, WebGL2), 16 boots, 51 shots
(`logs/s990-01d9ab99.out`, `harness-out/look-ab/`). Every view is a fixed absolute pose read
back on every boot (pose spread 0 on all views), first person, the idle camera off, each shot
taken after the streamed loads and paging went quiet (all 51 settled, 6-16 s), every clock at
noon (hour spread 0). Judged by eye by Claude, with each shot's frame p50/p95.

- **OT3-955 composite maps / vertex LOD: keep the live defaults.** complevel=1,
  compres=1024, vlod=0 and all three together draw the same frame as each other on the grazing
  and both hill views and cost the same (p50 17.8-21.5 ms, within noise). The base shots differ
  only by a hazier distance, and that is boot 1 (the shared high baseline, cold caches, p50
  20.5 ms against the 20 ms target): the dynamic view distance stepped down, not the setting.
- **OT3-956 shadows: no change.** Object shadows ground the buildings and the fence visibly at
  no measurable cost (high street p50 22.25 vs 22.3 ms; mid 18.4 vs 18.7). Standing still they
  add no swim (1 s still pair: 1.41% vs 1.24% of pixels change on high, less than base on mid).
  But they were turned off for the swim *while the camera moves* (the single cascade refits as
  casters enter view), which a standing pair cannot show, so they stay off until a turning/walking
  pair measures it (follow-up ticket). low's 768 shadow distance shows nothing different from
  512 on the ground view.
- **OT3-957 water reflections: keep the live default (sky only).** refldetail 2/3 cost
  +2.5-5 ms p50 on the bay and shore views (high 23.5 -> 26.0/28.3; shore 26.3 -> 29.0/30.4)
  and change a few posts in a small strip of water.
- **OT3-958 land fog reference: 24576 (was 16384), every tier.** In Foggy at Seyda Neen,
  16384 washes out a tree ~15 m away and the NPCs beside it; 40960 barely reads as fog; 24576
  keeps the weather and the near world readable. Same cost. Clear weather is unchanged: the
  engine clips the reference to the view distance (webfog.hpp) either way; Foggy, ashstorm,
  blight and blizzard see 1.5x as far (ashstorm 1638 -> 2458 units).
  Confirmed by the maintainer's delegation of 2026-11-30 (the middle ground between the web's
  16384 and upstream's 40960). Fog ends at the reference, unclipped (upstream's in brackets):
  Foggy 3441 (5734), about 48 m at Seyda Neen, was 2294 (about 32 m); Ashstorm 2458 (4096);
  Blight 1966 (3277); Blizzard 1180 (1966). The lighter weathers move too, all by 1.5x up to the
  view distance: Rain 11059, Thunderstorm 9830 and Snow 7373 now end inside the vista of mid and
  high, while Cloudy (22118) and Overcast (17203) are now clipped to it on every tier, like Clear.
  Interaction with the dynamic view distance (OT3-212/978/986; OT3-1008's `vdpin:` holds it): a
  weather whose fog ends past the controller's floor (max(4096, ceiling / 2)) follows the distance
  it picks. The four thick weathers end under 4096 and never move with it. Overcast, Rain and
  Thunderstorm now follow it on high, as Clear and Cloudy already did, so a step down there also
  pulls their fog in (OT3-986's backoff limits how often). OT3-1009's Ashstorm/Blight fallbacks
  do not touch this: the land fog uses weather.cpp's fixed factors, not the `Land_Fog_*_Depth`
  fallbacks (those apply only with `?modernfog=0`); the fallbacks let a transition into those
  weathers finish, so their fog reaches 2458/1966 instead of stalling in the transition.
  Tests: `server/test/webgfxsettings.test.ts`.

## OT3-978 The dynamic view distance steps down only over the target by more than 10% (2026-11-28, delegated)

**Decision.** The dynamic view distance (OT3-212, `scripts/mp/viewdistctl.lua`) steps DOWN only
when its frame estimate is over the 20 ms target by more than 10%: over 22 ms (`DOWN_LINE`,
`DOWN_OVER = 0.10`) for `DOWN_HOLD_S`. Frames between 20 and 22 ms hold the distance where it is.
Everything else is unchanged: it climbs under the target (or the headroom line) as before, a
climb that ends over 20 ms is still undone, and the futility verdict and its backoff (OT3-986)
are the same. A box well over 22 ms still lowers the distance.

**Why.** s994-far-shore on 644b6c49 (Arc, 1 lane, idle box: load 2.6): high stepped down once at
+16 s on a 20.6 ms estimate, the frames then eased to ~18.4 ms at 15360, and the cost the step
had taught (~2 ms) kept the climb back over target, so the far shore across the Seyda Neen bay
(the last few thousand units of high's 16384) was gone for the rest of the visit. That trade is
48 fps instead of 50 for the view the high tier exists for; it is not worth it. 10% is about one
step's cost on these runs, so the band also keeps a box sitting on the target from stepping down
and back.

**How.** `viewdistctl.lua` arms `slowSince` only over `DOWN_LINE`; the Lua runner's OT3-978 band
block replays the run (20.6 ms at the ceiling holds it for a minute; 23 ms still steps down once
and holds there; a climb ending at 21 ms is still undone). s994's verdict uses the same 22 ms
line: a step down on frames over it is a capacity verdict, one over 20 ms but inside the band is
the pre-band controller's edge (rebake), and only a lowering at or under 20 ms is the
controller's fault.

## OT3-985 Object shadows on for mid and high (2026-11-28, delegated)

**Evidence.** s993-shadow-swim on 644b6c49 (images h644b6c4, Arc A750, WebGL2, 1 lane, idle), high and
mid, street and ground views, base (no object shadows) against `?objshadow=1`: a 60 deg turn out and
back in 5 deg steps, a 6 m walk and back, and 1 s standing still, each frame diffed on a ground mask
with the turn undone. Every reading on both tiers: objshadow **not worse** than base (all deltas under
0.001 of the mask; logs/s993-644b6c49.out). By eye (harness-out/shadow-swim/*-street-before.png, the
same pose): with object shadows the house casts its shadow over the bank and the fence posts theirs;
without them the town floats. s990 (OT3-956) found no measurable frame cost on either tier.

**Decision.** `TIER.objShadow`: on for mid and high, off for low (its 512-unit shadow range and frame
budget do not change). `?objshadow=0|1` overrides it (QA). This reverses the "swim-free wins" call:
the texel-snapped single cascade holds steady with every object casting. s993's bases now pass
`objshadow=0` explicitly so it keeps measuring off against on.

## OT3-1102 A new account sells and drops from its first minute; its sales are watched (2026-12-01, delegated)

**Decided.** The blanket H2 probation block (OT3-535 B) on a new account's drops, container puts
into shared rows (every sale to a merchant) and player trades is lifted. Probation keeps only its
chat limits (no global chat, one line per 5 s, `[limits] probationHours`). In place of the block,
a new account's merchant sales are **watched, observe only**: for the first
`[economy] newAccountSalesHours` (default 24) of account age, every sale logs
`world.new_account_sale` with the account's running total and counts on
`opentes3_new_account_sales_total{result}` (and `_gold_total`); a total past
`[economy] newAccountSalesNoteGold` (default 50,000 gold, generous on purpose) is noted once on the
moderation ledger (`new_account_sales`) with a `world.new_account_sales_high` warn line. Nothing is
refused. 0 turns either off.

**Why.** Honest new players hit the block on day one: selling loot to buy gear is how Morrowind
starts, and dropping a heavy item is vanilla's answer to being overencumbered (OT3-1063 finding
009; findings 030/033 and s1336 on the live log of release 3c: 26 puts refused for one new
player). The mule path the block guarded is already bounded where it matters: merchants' real
purses are enforced (`merchantGoldCheck = enforce`), so selling cannot mint more gold than the
merchants hold, and `refuseUnownedPuts` still refuses a put of an item the server never saw arrive.
Quarantine (impossible declarations) still contains an account exactly as before. The watch keeps
first-day farming visible to the operator without refusing anyone.

**What changed.** `server/src/core/worldstate.ts` (`contained()` is quarantine only;
`noteNewAccountSale` in `merchantGold`), `Player.accountCreatedAt` (set at login with
`probationUntil`), `[economy] newAccountSalesHours`/`newAccountSalesNoteGold` (config.ts,
config.default.toml), the metrics, the configcheck and dashboard wording, the deploy examples'
comments, and the `srv.contain.probation*` strings (now unused, removed from the l10n tables).
Tests: `server/test/probation.test.ts` (a probation account drops, sells into a merchant, its
sales are observed then noted past the threshold, never refused; hours = 0 turns the watch off),
`trade-put.test.ts` (a probation account trades), `configcheck.test.ts`. s1336 (renamed
`s1336-new-account-guide-and-sale.mjs`) now asserts the sale lands and is watched. The totals are
kept in memory: a restart starts them again, which can only make a note later.

## OT3-1067, OT3-1092 Our server code is AGPL-3.0-or-later; the game-data notice says what the service does (2026-12-01, delegated)

**Decided.** The licence change held on `ot3-fan-license` (e2fbc8b5) is merged: our own server
code in `server/` is AGPL-3.0-or-later (`server/LICENSE`, `server/package.json`, every SPDX header
in `server/`), except the five files that port OpenMW code or tables, which stay
GPL-3.0-or-later and say so in their headers; the engine, the client Lua and the rest of the
repository stay GPL-3.0-or-later. `NOTICE` carries the licensing map, the GPLv3/AGPLv3 section 7
terms on Virtastic's material (7b keep the notices and the "OpenTES3 by Virtastic" credit; 7c mark
modified versions, use another name, never present the work as one's own; 7e no trademark rights),
a trademark policy and the AGPL network-use statement; the README has "License and use".

OT3-1092 (the game-data wording): Bethesda's game data is not covered by our licences and belongs
to Bethesda. The notice now states what the official service does: during the current
invite-only closed test, play.opentes3.com streams a hosted copy to invited testers
(`[content] serveToInvited`); the open service streams it only to players who prove they own the
game by uploading their own `.esm` files. Nobody else may host, stream or redistribute Bethesda's
data through this software without Bethesda's permission.

**Why.** The maintainer's intent: no one may sell this, host the files or claim it as their own
work. The licences let us enforce what can be enforced: the game data (never ours to license, so
never licensed to anyone), the names (trademarks, 7e), attribution and origin (7b, 7c), and the
source of any modified server offered over a network (AGPL). Selling copies of GPL software, or
charging for a self-hosted modified version under these terms, cannot be forbidden (GPLv3 section
7 calls such a term a "further restriction" anyone may remove), and the README says so plainly
rather than promise a ban it cannot hold. The earlier wording ("hosting the data needs Bethesda's
permission") read as if our own closed test broke it; the notice now describes the service as it
runs. Not legal advice: a lawyer's review of the trademark policy and the hosted-test position is
still recommended.

**What changed.** e2fbc8b5 cherry-picked (conflicts in two test headers resolved to AGPL), the 48
server files added since that branch was cut moved to AGPL as well (none ports OpenMW code),
`NOTICE` section 4 and the README's "Game data and trademarks", "License and use" and hosted-copy
bullet reworded. Licence text and comments only: no behaviour change.
## OT3-1096 Resting moves the character's own clock (2026-12-01, delegated)

**Problem.** In the shared world a Wait or a Rest could not bring the night or the next hour
(OT3-1063 finding 003). OT3-108 made a rest personal (the character's `timeOffsetHours`, never
the world's clock), and OT3-278 (`[rules] restSky = "shared"`) let only whole days of it reach
the rester's engine clock, so the clock slewed back to the shared hour. Every quest step gated on
the hour therefore needed a real-time wait of up to 40 minutes: Fargoth's lookout
(`lookoutScript`, 22:00 to 4:00), the Sleepers (`sleeperScript`, 18:00 to 6:00), Taren Andoren,
the Raven Rock conspirators (20:00 to 22:00), the lycanthrope's change, Barenziah's assassin and
any dialogue filter on the `GameHour` global.

**Decision.** A rest or a wait moves the resting character's **own clock** in full, for
everything that character's scripts and dialogue see: `GameHour`, `Day`, `Month`, `Year` and
`DaysPassed` on their engine, and the engine's own TimeStamp (powers, disease, restocks on that
client). The clock keeps running from there. The **drawn sky** (sun, moons, sky colours, the
night/day lighting, torches outdoors, the sun percentage) stays on the world's hour, which is what
the friend beside you sees and what the sim peer burns a vampire by. Other players' clocks never
move.

**How.**
- Server (`m7.ts offsetBody`): `TimeOffset` is `{hours, sky, clock, split}`. `sky` is as before
  (whole days under `restSky = "shared"`). `clock` = all of `hours` under the new
  `[rules] restClock = "character"` (default; configcheck ships `character`), `sky` under
  `"sky"` (the OT3-278 behaviour, kept as an operator fallback without a rebake). `split: true`
  when the two differ.
- Client (`world.lua MP_TimeOffset`): the engine clock is kept at the world's clock plus `clock`
  (the slew no longer pulls it back), and the engine is told to draw its sky `clock - sky` hours
  behind it (`mp.setSkyLagHours`). After the first split answer, a later rest holds the sky back
  at once (before the round trip); a refused rest drops the hold. Leaving the world resets it.
- Engine (`DateTimeManager::getSkyTimeStamp`, the lag): `World::updateWeather`, `useTorches`,
  `getSunPercentage` and the post-processing game hour read the sky stamp; scripts, dialogue and
  everything else read the clock. Lag 0 (single player, the sim peer, `restSky = "personal"`) is
  the old behaviour exactly.

**Persistence and drift.** The offset is the character's `timeOffsetHours` in players.db: it only
grows (OT3-278 made it unbounded and monotonic), so the character's clock is never behind the
world's and never goes back. On relog the join's `TimeOffset` hands the whole clock back before
the world's clock is adopted: the character comes back at their own hour under the shared sky.

**Party.** A member's rest moves **only that member's clock** (the offset is per character, not
per party; the party anchor's view of weather overrides, OT3-273, does not touch the clock). No
surprises for friends: nobody is fast-forwarded by someone else's nap. Two friends who want the
same night each wait for it.

**Limits (accepted).**
- The sky does not show the rester's hour: a character can be at 22:00 for their quests under a
  noon sky. That is the point of the split (one sun for everyone).
- A character who has never rested learns that the sky is split only from the first answer, so
  their first rest's sky may show the rested hour for one round trip before it settles back.
- What a time-gated script does to the **shared** world still happens for everyone, as with
  `restSky = "personal"`: Fargoth's lookout walk (a client-class script; the holder walks him) is
  seen by all, at the hour of the character who triggered it.
- World-class scripts on the sim peer read the world's clock: `HolamayanCover` (the shrine's
  dawn/dusk doors) and the werewolf on-death scripts. They make shared, visible world effects, so
  they stay on the shared clock. The scanner shows every other `GameHour` reader in Morrowind,
  Tribunal and Bloodmoon is client class (runs on the character's own engine).
- The lycanthrope's change (`werechangeScript`, client class) follows the character's own night;
  the vampire's sun damage follows the shared sky (the peer's), as the sky the vampire sees.

**Proof.** Lua runner (OT3-1096 block, 10 checks that fail on the old code), server tests
(`worldtime.test.ts`: the split, the relog, `restClock = "sky"`), and s1096 (written, not run):
A waits 13 h to 22:00 and Dralas Gilu's sleeper greeting writes A's A1_SleepersAwake 1 while B,
beside her at the world's 09:00, is not greeted; both skies read 09:00; A's relog keeps 22:00.
Needs an engine bake (C++ and client Lua) and a peer build (server TS).
## OT3-1093 The player sees the peer's hit roll, not its own (2026-12-01, delegated)

**Evidence.** Live 2026-12-01: 125 of 127 connecting avatar blows missed, and players reported "my
hits do nothing". s1313 (OT3-1085) proved the peer rolls at the character's own numbers by
vanilla's formula (21-35% for a fresh acrobat against Seyda Neen's marks; about 2% for Hand-to-hand
5 against a guard), so the misses are Morrowind's dice. Every swing was rolled twice, though: by the
owner's engine against its puppet (hit prediction, OT3-289, on by default, played a connect from
that roll) and by the avatar on the peer, whose roll is the only one that lands. A miss had no cue
at all, because the puppet intercept cancelled vanilla's `miss` sound with the local chain.

**Decision.** The ticket's options 2 and 3 together. Hit prediction is off by default
(`[rules] hitPrediction`, which can still be turned on). The peer reports every avatar blow it
rolls (`AvatarBlow` -> `SelfBlow {ok}`, owner only). A miss plays vanilla's `miss` cue on the body
the player's own swing met. A hit keeps its feel from the bar drop, about one round trip later. The
engine no longer voices a punch from its own roll on a puppet. Option 1, one shared roll per swing
through a seed, would be instant, but it needs a swing index on PlayerInput, whose 12 bytes are all
in use. It stays a follow-up if one round trip proves too slow in play.
## Finding 056 A dialogue-started calm is the shared NPCs' (2026-12-01, delegated)

**Context.** PrisonSafe (the Temple's pass into the Ministry of Truth prison), CorprusBeastSafe, fightStopOrdinators,
fightStopWitches and ColonyAssassin calm named NPCs (StopCombat, SetFight 10) for the one player of vanilla. Here the
NPCs are the shared world's (docs/sp-with-friends/056-ministry-guards-stay-hostile.md).

**Decision.** A CALMING line (StopCombat; SetFight below 80) of a script a dialogue result starts reaches the shared
NPCs, with or without the class table: once one character earns the pass, the guards are calm for everyone, the
friends with them included. A HOSTILE line from such a script (SetFight 80 or more) is never shared; it stays the
talker's (a per-character hostility is OT3-358's fork).

**Why.** It is what the class-table path already did; friends who go in together are not split; a stranger loses a
fight, never a quest; a per-character calm would fork whole prisons into copies for a setting.

**Finding 620 (2026-12-22):** a calm on an NPC of a cell the talker is not in is the character's own and their party's, not
the shared NPC's. `ShishiOdirniranFights` calms one house's people and leaves the rival's hostile, so a shared calm would let
one Telvanni pacify Shishi for every Redoran. An NPC in sight keeps the rule above.

## Finding 025 Recall and the Interventions leave the followers behind (2026-12-01, delegated)

**Decision.** The vanilla rule. A teleport the engine makes without followers (Recall, Almsivi and Divine
Intervention, COC/COE, the void reset) leaves every follower and escort where it stood; doors and travel services
carry them. **Why.** It is the single-player game's rule; an escort quest is walked, never teleported to its goal;
the companion keeps its Follow package and is fetched as in vanilla
(docs/sp-with-friends/025-followers-carried-by-recall.md).


## Finding 060 A world item picked up with a window open is taken at once and asked for afterwards (2026-12-01, delegated)

**Decision.** A click on a loose item in the world with the inventory or a container window open stays the engine's
native pickup: the item lands on the cursor at once, as in vanilla. The client asks the server for the take right
after (as it asks for a book window's Take, OT3-600), and a refused take (someone else's won the race; a phase) takes
the copy back out of the pack. **Why.** Turning the click into an activation that waits for the server would delay
every loot-gathering click by a round trip and change books (an activation reads a book; the click picks it up); a
lost race is rare, and it is settled the way the book's Take already settles it
(docs/sp-with-friends/060-window-pickup-never-asked.md).

## Finding 061 The script-class table goes on in production, after a proof run (2026-12-01, delegated)

**Decision.** `[sharing] scriptClasses` is turned ON on play.opentes3.com once a proof run with it on (the list and
the command in docs/sp-with-friends/061-raven-rock-falco-attack-never-runs.md) passes on the images being shipped.
The code's default stays off (every server test and the off-mode scenarios are written against it); the deploy
templates carry `scriptClasses = true` and the config check WARNs while it is off. The table-off fallback of finding
061 (ordering ColonyAssassin's lines as 055/056 do) is not built. **Why.** The table is the root fix for findings
053, 055, 056 and 061 alike: a client-class quest script runs only on its character's client and its NPC lines reach
the sim peer as checked orders, instead of running on the peer for everyone or on one client's AI-off puppets; a
per-script patch for each quest that sets NPCs on each other would never be finished. It has never been run as a
whole suite, so it ships only on a passing proof run (coordinator's choice of option 1, delegated).

## Finding 063 A dead body declares no attributes or skills (2026-12-01, delegated)

**Decision.** The client does not declare its attributes and skills while dead, nor for a few frames after the
respawn; the last declaration made alive stands. The declared base keeps the abilities' fortify in it, as every
stored character already does. Characters stored lowered by a tab closed during a death wait are not repaired.
**Why.** A death takes a birthsign ability's points off the base until the respawn (the engine clears the active
spells of a corpse), so the corpse's base was stored as a loss and the respawn logged as an implausible raise;
subtracting the abilities instead would change what every stored record means. A repair would need to know which
characters were hit, which nothing records (docs/sp-with-friends/063-death-lowers-ability-attributes.md).

## Finding 063 follow-up: lowered characters are judged at login, repaired only when provable, off until the maintainer says (2026-12-01, delegated)

**Decision.** This supersedes "not repaired" above. At login the stored base attributes are judged against what
creation gives (race, class and birthsign from the content table) and the one retail script that lowers a player's
base (the Bittercup, -20 once): `[persist] abilityRepair` is `"report"` by default (logs `players.ability_repair`,
changes nothing), `"apply"` writes the repair, `"off"` does neither. Applied only in two shapes: a level-1
character whose unfortified attributes are exactly creation's and whose fortified ones are short by a whole number
of the ability's points (repaired to creation), or a character at any level with a fortified attribute more than
20 below creation (repaired by the smallest whole number of lost abilities that explains it, which can never exceed
the true value). Everything else (a vampire's extra ability, an unfortified attribute far below creation, more than
four losses, a race the table lacks) is reported only. Skills are not touched. **Why.** Creation is deterministic
and a player's base only rises afterwards in the retail data (every other `Mod<Attribute> -n` in the three masters
is an NPC's), so the stored values themselves say which characters were hit, which the earlier entry thought nothing
recorded. Switching `"apply"` on changes stored characters: a data operation for the maintainer, after a backup and
a `"report"` run's log (docs/sp-with-friends/063-death-lowers-ability-attributes.md, core/abilityrepair.ts).

## Finding 064 An ordered StopCombat ends the NPC fights too (2026-12-01, delegated)

**Decision.** A client-class script's StopCombat, carried out on the sim peer, ends the actor's fight with the
reporting player and every fight it has with an NPC or a creature; a fight with another player goes on (OT3-291's
rule, kept for players). **Why.** Raven Rock's ColonyAssassin stops Falco, the guards and Baslod after the fight it
started; ending only the reporter's fight left them fighting each other and Baslod never fled. A fight between NPCs
is no other player's story (docs/sp-with-friends/064-ordered-stopcombat-left-npc-fights.md).

## Finding 065 A quest script's attribute and skill writes reach the shared actor (2026-12-01, delegated)

**Decision.** A client-class script's Set/Mod<Attribute> or Set/Mod<Skill> on a shared NPC is ordered to the sim peer
like its health, spells and AI settings (OT3-291), within OT3-902's story-conflict rule. **Why.** karrodScript's
bribe, ColonyAssassin's Falco and mastriusScript's curse changed only the player's puppet once the class table is on;
the actor that fights kept its stats (docs/sp-with-friends/065-script-attribute-changes-stay-on-puppet.md).

## Finding 066 A dead actor's OnDeath runs only for characters whose own world had it (2026-12-01, delegated)

**Decision.** A party follower credited with a death (a fighter, or the party sharing it) is granted the actor's
client-class OnDeath only when their own character's fact about the actor matches the anchor's; the kill's credit,
tally and party sharing are unchanged. **Why.** Hircine's aspect exists only in the hunter's world; a friend who
helped kill it ran aspect1Script and got BM_WildHunt 92 in their own journal
(docs/sp-with-friends/066-friend-kills-hunters-aspect-gets-the-stage.md).


## Finding 067 An object only the anchor's world has writes no journal stage for a follower (2026-12-01, delegated)

**Decision.** A party follower (or stronghold guest) may use, read and open everything in the anchor's world, but a
journal stage their engine reports within 3 s of using an object their own world does not have (the anchor's facts
enabled it, or took it away) is refused and their engine put back to their character's stage; a stage written in a
conversation is never refused this way. **Why.** The Note to Amaya exists only after the anchor's Caius dialogue;
a friend reading it beside them ran AmayaJournal and got A2_4_MiloGone 10 in their own journal
(docs/sp-with-friends/067-friend-reads-anchors-note-gets-the-stage.md). Same rule as finding 066's OnDeath, for a use.

## Finding 068 A cell's last holder may report an actor leaving it for 5 s after the revoke (2026-12-01, delegated)

**Decision.** For 5 s after the sim peer is revoked from a cell, and only while nobody holds that cell, the server accepts
the peer's ActorCellChange for it under the epoch it last held. It accepts no other actor event that way. **Why.** The
server revokes an interior as soon as the peer's avatar walks out, and the companion crosses on the avatar's landing a
frame later. Its crossing was never reported, so the world kept the companion filed in the house: it did not follow its
player back out (s1337), and a friend's copy stayed frozen indoors (s1338)
(docs/sp-with-friends/068-companion-left-behind-by-revoked-house.md). Keeping the interior held for a grace would also
have worked, but that changes authority for every cell, and this fix touches only the one event.

## Finding 069 Each killer of a private fight loots their own copy of the body (2026-12-01, delegated)

**Decision.** When a fork's copy dies, the sim peer is asked for its body before the killers' `dead` fact takes the copy
away. Its contents, minus the quest items already paid to the killers (OT3-337/758), become a corpse row that only the
fork's members open, each from their own copy (OT3-82). Nobody else ever sees it; the original's own row is untouched.
If the peer does not answer within 8 s, or nothing is left after the quest items, the body leaves the killers' screens as
OT3-758 already did. The row lasts 6 h, at most 32 per cell. As long as it lasts the body lies where it fell whenever a
member loads the cell (finding 1140, 2026-12-22; before that it went at their next load of the cell).
**Why.** Three party members killed Thavere Vedrano in a private fight on release 7, and all 19 of their opens and
takes of her body were refused "not here in the story you are in"
(docs/sp-with-friends/069-forked-kill-corpse-unlootable.md). DECISIONS OT3-644 says the corpse of a private fight belongs
to its killers, and in vanilla you loot whoever you kill. The coordinator chose this option over just hiding the body.

## OT3-1413 The server's copy of the game goes only to signed-in players (2026-12-01, maintainer)

**Decision.** "Do not serve single player WHO do not sign in the files; if you do sign in with invite code its fine."
The retail game data (`/mwdata/*`, `/mwdata-manifest.json`, `/mwdata-mods.json`) is served only to a request carrying
a live sign-in session (the locker token, as a Bearer header or the `omw_mw` cookie) whose account has proven it owns
the game or holds the hosted-files grant (an invited account under `[content] serveToInvited`, every account under
`[content] serveToAll`). Anyone else gets a `404` with `no-store`. A signed-in invited player may still play the
server's copy in single player; a player who is not signed in plays the free demo or their own Data Files.
**Proof.** `server/test/mwdata-signin.test.ts` drives every route (GET, HEAD, Range) through the real gate with no
credential, unknown or empty tokens, a Basic header and stray cookies (all `404 no-store`, even with both switches on),
and shows an invited session gets the data. The audit found no other route that streams retail data: the static site
(`client-routes.ts`) refuses `mwdata/`, the engine image carries only the free demo, locker blobs need a signed
capability, and the dashboard is owner-only. Two things stay outside the gate and are the operator's to keep closed:
`[content] dataOrigin` (a bucket or CDN serving the bulk bytes must not be public), and `serveToAll` (it makes any
signed-in account, invited or not, a reader).
**Wording.** The chooser and the game page say the server's copy needs a sign-in with an invite.

## OT3-1103 A named NPC's corpse keeps its unique items, one copy per killer (2026-12-02, delegated)

**Context.** Finding 010 (docs/sp-with-friends/archive/010-unique-corpses-stripped.md): under `[economy] noDrop` the
body of a `uniqueActors` record (the gods, Dagoth Ur, Caius, ...) kept only quest items. The rule was written for a
world that resets ("a named NPC is an infinite loot faucet"), but in v2 a story kill is per character: a licensed fight,
or OT3-644's unlicensed one, forks into the killer's world and each character can kill the actor once. The killers'
own copy of the body (finding 069, `forkCorpses`) was still emptied for such a record (`unique ? []` in
`forkCorpseAnswered`), so Vivec's Muatra (and Almalexia's Hopesfire, and every other named actor's gear) never
reached the character whose kill it was.
**Decision.** The maintainer: "do what's recommended" (option 2, the story-kill exemption). Played as single player
does: a fork kill's body holds the actor's real inventory, minus the quest items questloot.ts already paid, and each
member of the fork (the characters who earned the kill) loots their own copy of it once (`containerView`, OT3-82).
A bystander is no member and gets nothing; the original's shared row is untouched; the row is persisted with the
cell, so a relog or a restart serves the same, already-looted copy.
**Unchanged.** A unique actor's death in the shared world (no fork: a guard, a fall, a creature) is still stripped for
everyone (`ActorStripLoot`), and so is a relocated copy's corpse (OT3-678): neither is a character's story kill.
**Proof.** `server/test/phasefork.test.ts` 'OT3-1103 wired' x2 (fail on the old code); scenario s1480 (Trebonius Artorius; OT3-1455: Vivec carries only the Wraithguard quest item, and no Muatra record exists).

## Finding 1306 Nothing hurts a character while a story movie plays for them (2026-12-22, maintainer)

**Context.** The original stops the world while a movie plays. Here it goes on, and an NPC could kill a character whose
player was watching (worst: the werewolf change, outdoors at nightfall).
**Decision.** The maintainer: "yes protect players while story movies play". Only movies a quest script starts, only out of
combat, two minutes at most, over when the movie is over, skipped, or the page closes. Friends beside them are not
protected, and nothing is shown on the screen.
**Unchanged.** A window the player opens is still no protection (OT3-535 decision 4).
**How.** The revive's protection, decided by the server: docs/sp-with-friends/1306-hurt-while-a-movie-plays.md.

## Finding 184 Script classes ship ON with the Christmas release (2026-12-23, maintainer)

**Decision.** `[sharing] scriptClasses = true` on play.opentes3.com from the release of 2026-12-25 on. This confirms finding 061's
decision of 2026-12-01, whose proof run was never made. The condition stays: the release head passes its gate, the quest matrix
and the crowd runs with it on; a failure that comes only with it on means the release ships with it off.
**Why.** With it off, `CO_10`, `BM_WolfGiver` and `BM_Smugglers` stop (the first and the last were played on 1152f3dc on
2026-12-23), and 212 player scripts give orders to people that go nowhere (docs/quest-audit/script-orders.md).
**Way back.** One config line and a restart; nothing stored is read differently.

## January 2026-12-24 Twenty-three open questions, answered in one go (maintainer)

**Decision.** The maintainer took the advice on every one. A yes means: build it and test it in the game. Switching it on for
players is asked separately, ticket by ticket.
**Build and test.** OT3-2380 part B (`partyTarget = "story"`: friends still find the people their own quest needs), OT3-2032
(friends together, away from the leader, share a world), OT3-2360 (65 handed-out quest items cannot be dropped, sold or traded),
OT3-3321 (two Bloodmoon steps wait until a friend has done the other quest), OT3-2058 (death as a werewolf ends the night),
OT3-2383 (the calendar stands still while a player is logged out), OT3-2972 (an enemy led to a town goes home), OT3-3184
(`[respawn] busyHours = 6`), OT3-3029 (the helper's gold once per quest step), OT3-3342 (30 seconds of peace after a respawn, over
with the player's own first blow), OT3-3381 (where both friends are on the quest, the bad end is the killer's alone), OT3-3468
(`CO_Estate` back to 20 where the choice is lost), OT3-2295 (36 fps as the low tier's aim), OT3-2804 (Sneak on C for who starts
in the browser for the first time; widened the same evening to everybody, stored keys moved once).
**Build and measure, not shipped before the legal review of docs/LEGAL.md.** OT3-2208 (the hosted archives in play order).
**No, or not now.** OT3-3126 and OT3-2206 (the shield during a loading screen goes on if more than 1 load in 100 costs health, or
anyone dies), OT3-3242 (after 2380 B has been played), OT3-3176, OT3-3198 and part C of OT3-2380 (as they are), OT3-2195 (no expiry
of dropped items), OT3-3170 (12,288 stays; ask again after about 43 outdoor starts without a hang), OT3-2989 (accepted).

## January 2026-12-24 Seven more questions, answered in one go (maintainer)

**Decision.** The maintainer took the advice on every one. A yes means again: build it and test it in the game, off by default;
switching it on for players is asked separately.
**Build and test.** OT3-2058 (death in the wolf form of the Ring of Hircine ends that form too, by the ring's own end time),
OT3-3430 (a friend who was away is not credited `IC27_Oracle_A` 40 to 50 before Lalatia has sent them; the switch of OT3-3321),
OT3-3346 (what is laid down in a stronghold or the factor's estate is seen by its owner and their guests only; the host may take
what a guest leaves; what lies there now goes to whoever laid it down; a passer-by may still lay things down, in their own world;
the limit of 2000 counts for each world; a guest always sees everything they laid down there, in their own world as well and in any
such home they can enter; whoever has no such home and finds no host with one does not get in, as today), OT3-3286 (a purchase leaves a trader's restocking goods on the shelf, as in the original;
one-of stock and thefts as today). This last one changes OT3-640 where its switch is on.
**As it is.** OT3-2848 (a bribe's gold stays gone), OT3-3306 (the centurions of Hearthfire Hall stand again on the way back;
accepted).
**Closed once its test has passed.** OT3-1928 (a duplicate of OT3-1937).

## January 2026-12-24 Two things the maintainer met while playing (maintainer)

**Decision.** OT3-2804: in the browser Sneak is on C for everybody, and keys stored with it on the left Ctrl are moved once; whoever
puts it back keeps it. OT3-3477: "Looking for a party? Press O to open Social." is gone; only somebody who is really waiting is named.
**Way back.** OT3-2804 needs an engine build; OT3-3477 is the page only.

## Finding 2430 A death ends the fight (2026-12-27, maintainer)

**Context.** On 26 December one assassin killed the same player four times, its first blow 10 to 11 seconds after each respawn. The answer
so far was a time of peace (OT3-3342: `respawnGraceSeconds`, 5, and 30 to be decided).
**Decision.** No timer. An enemy that was fighting a player when that player died is done with that player. It begins no fight with them by
itself until they attack it, or have gone away from it (another room, or outdoors out of range) and come back, or it has died. On for
everybody with the release of 1 January: `[rules] deathEndsAggro = true`.
**Unchanged.** `respawnGraceSeconds = 5` against all others. The same enemy fights everybody else. Duels, arrests, and fights that a script, a
line of talk or a crime begins. Whoever is struck strikes back.
**With it.** Striking an enemy that is done with the player is no crime, for they were in a fight; paying the fine ends that. A guard who
killed somebody with a bounty of 5000 or more does not attack them again on sight until they have been apart.
**How.** The simulator keeps it for the enemy and the character; a restarted simulator has forgotten it
(docs/sp-with-friends/2430-killed-again-at-the-respawn-point.md).
**Way back.** One config line and a restart.
