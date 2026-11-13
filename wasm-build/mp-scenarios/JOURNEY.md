# Player-journey scenarios

Scenarios written from the audit's list of missing end-to-end journeys
(`player-journey-and-test-coverage.md`, "25 most valuable missing end-to-end scenarios") and
from the audit tickets that ask for a scenario by name. One line per scenario, keyed by id.
"Run" says whether the scenario has ever been run: every line starts as `never` and is edited
by whoever runs it first.

| id | file | proves | ticket / audit item | needs | run |
|---|---|---|---|---|---|
| s400 | s400-dungeon-together.mjs | a party of two walks into Addamasartus (held by the server's own peer as a room anchor), both fight the first smuggler with real swings, both get the kill on their own tally, and each takes the same stack from their own copy of a never-opened crate | OT3-428, journey #11 | retail, managed peer, TEST_HOOKS; `respawnCellKey = ""` | never |
| s401 | s401-buy-equip-mudcrab.mjs | two partied players each buy a blade from the same peer-held smith (Fort Pelagiad: Seyda Neen's merchant carries no weapon the buy hook can reach), equip the item they bought, kill Seyda Neen's mudcrab with real swings, both get the tally, and each loots their own copy of the corpse; the price is not covered (the hook does not charge the buyer) | OT3-430 (fight half), journey #6 | retail, managed peer, TEST_HOOKS; `respawnCellKey = ""` | never |
| s405 | s405-two-chargens-at-once.mjs | two new characters are created at the same time with real window input (name typed, race / class / sign clicked), each ends up their own; both leave the ship still creating and stay private; one finishes while the other still creates beside them; both join the peer's town, see each other and walk unpinned | OT3-429, journey #3 | retail, managed peer, TEST_HOOKS; window 1280x720 | never |
| s406 | s406-party-ahead-and-behind.mjs | in a party on MS_Lookout (stages 10, 20, 30, 40, 100) a member two stages behind is NOT moved up (quest.party_credit_gap, told in chat, paid as a helper); after catching up alone the next step is credited to their own journal and not paid | OT3-432, journey #12 | retail; real phase tables (OMW_PHASE_TABLES); `[rules] partyCredit = "adjacent"` | never |
| s407 | s407-party-strider-follow.mjs | the party leader takes the silt strider by a real click; a member is offered to follow as a toast (no Social panel, no UI mode), follows on the same fare and stays beside the leader; a member who misses the prompt is refused cleanly once the 60 s offer has expired, unmoved, uncharged, still in the party | OT3-434 (OT3-79), journey #8 | retail, TEST_HOOKS | never |
| s242 | s242-facts-survive-relog-and-restart.mjs | B kills a peaceful Seyda Neen townsperson privately; the dead fact is B's alone and stays true across B's relog and a SIGTERM server restart (both clients rejoin by themselves): gone for B, standing for A, still listed for B and absent for A in the staff facts view | OT3-278 gate line "relog and server restart keep facts" | retail, managed peer, TEST_HOOKS | never |
