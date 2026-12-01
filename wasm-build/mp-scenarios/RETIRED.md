# Retired scenarios

Scenarios deleted because they only tested behavior that v2 (OpenTES3) removed on purpose.
The removing commits are on the OpenTES3 branch (`git log --grep 'OT3-31'`, etc.):

- OT3-31 `cf438205`: one world, own campaigns; world modes, browser and owner semantics dropped
  (`WorldList`, `WorldCreate`, `JoinFriend`, `SetWorldMode`, `WorldKick`, `WorldMode`, `WorldClosed`).
- OT3-58 `604d46c7`: one world; world switching, the where-row, join-friend and the launcher's
  private boot dropped (client Lua, page and launcher).
- OT3-49 `e5e2e97c`: the per-world `[worlds]` config table is gone.
- OT3-108 `fabb3ec2`: rest and wait move a personal clock offset; the shared sky never skips.
- OT3-51 `acac47b7`: journal, globals, factions, bounty and topics are per character, never relayed.
- OT3-82 `4ebc7ffa`: corpse and container loot is per character (each looter takes from their own copy).
- OT3-155 `69fbaf4d`: a conversation is not a lock; any number of players talk to one NPC.
- OT3-296: the in-play HUD (party frame, compass, revive HUD) is the engine's own GUI; the page's
  HTML versions are removed.
- OT3-1033: the Controls window (Social's header) and the corner key reminder above the HUD
  bars (both OT3-763) are removed, the maintainer's call.

| scenario | what it tested | removed by |
|---|---|---|
| s47-worlds-ui | the Worlds tab in the Social hub: list, create a session, join it | OT3-31, OT3-58 |
| s48-switch-reconnect | a reconnect redials the world you switched TO (private session) | OT3-58 (no world switching) |
| s57-world-revival | a reaped private own-world revives on its owner's dial home from a friend's party | OT3-31, OT3-58 (no private/own worlds; server-side revive of the one world is still unit-tested) |
| s63-guest-journal | the guest sees and writes the HOST's quest log; their own journal is stashed (`borrowed`) for the visit | OT3-31 (`borrowed` is always false; journals are per character, OT3-51) |
| s95-play-with-friends | befriend, host flips Party, guest `joinfriend`s into the host's world, then chats | OT3-31, OT3-58 (no world to join; friend list and chat stay covered by s94, s03, s100) |
| s102-owner-goes-solo | host flips Party back to Solo; guests inside get WorldClosed and are sent home | OT3-31 (WorldMode/WorldClosed) |
| s129-host-vanishes | host's tab closes: 90 s `owner_left` grace, then guests are sent home | OT3-31 (no owner) |
| s139-host-blocks-guest | host blocks a guest already inside: that guest is told why and sent home | OT3-31, OT3-58 (no host-leads-the-world gate). The block itself (friendship ends) is still covered by s97 |
| s140-refused-at-the-door | host flips private while a guest is mid-join; the guest goes home and is told why | OT3-31, OT3-58 |
| s141-host-sends-guest-home | `WorldKick`: host sends ONE guest home with a reason, friendship and open door kept | OT3-31 (WorldKick removed; a party `PartyKick` is a different thing, OT3-106) |
| s142-join-from-launcher | launcher boots straight into a friend's world via `/auth/friends-playing` | OT3-58 (friends-playing removed) |
| s143-leader-level-scales-spawns | the party/world leader's level scales levelled spawns around a low-level guest | OT3-31, OT3-58 (nothing feeds `setPartyLevel` any more; spawns roll on the nearest avatar) |
| s180-guest-leaves | a guest presses Leave / `where:home` and lands in their own world | OT3-58 (no own world to go home to) |
| s195-party-roundtrip | Solo -> a friend's party -> home, and a friend who follows the join across worlds | OT3-31, OT3-58 |
| s60-journal | A's journal stage is relayed to B's engine journal (shared log), echo guard, monotonic-max across players | OT3-51 (journals are per character and never relayed). Replaced by s197-own-journals; per-character survival on relog by s203 |
| s60b-journal-off | `[sharing] journal = false` stops the relay | OT3-51 (nothing relays a journal whatever the key says; the key is no longer read). Covered by s197 without any rule |
| s61-dialogue-lock | one player at a time may talk to an NPC; the second is refused and told who holds it | OT3-155 (every requester is granted). Replaced by s202-three-talk-to-fargoth |
| s111-loot-the-kill | a corpse is ONE shared container: A's put is seen by B, both race a take and exactly one wins | OT3-82 (each character loots its own copy). Replaced by the own-loot steps of s198-party-kill-credit |
| s872-party-compass-html | the page's HTML compass strip (#omw-compass): on for a party, each member at its bearing, pinned to the edge behind, no mark for another cell | OT3-296 (the HTML compass is gone). The engine compass's bearing, pins and downed pings are unit-tested in the Lua runner (partyui.lua); s873 and s874 see it drawn |
| s910-controls-and-key-hint | Social > Controls lists the multiplayer keys; the corner reminder "Enter chat · O social" bottom left, fading as Enter and O are used; Controls > "Show the tour again" | OT3-1033 (both removed; Enter and O themselves stay covered by s99, s94, s655, s991) |
