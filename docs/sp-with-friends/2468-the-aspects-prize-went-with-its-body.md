# 2468: the prize of Hircine's aspect went with its body

- **Where:** `server/src/core/questloot.ts` (`payDue`), `server/src/core/content-table.ts` (`questItemsCarriedBy`, `paidWith`).
- **What the player notices:** they kill the aspect of Hircine at the end of Bloodmoon (`BM_WildHunt` 92, 93 or 94), have the key of the last gate at once, and the body is gone
  1.5 seconds later. The prize that was on it is gone too: the amulet of Strength, the amulet of Speed, or the hunter's spear.
- **Who:** everybody who kills an aspect, alone or with friends, unless they open the body within that time. The quest itself goes on. **Severity:** medium: a unique reward is lost for good.
- **How to reproduce:** kill the aspect and do not touch the body for two seconds.
- **Root cause:** `aspect1Script` to `aspect3Script` disable the body 1.5 s after the player has `key_hircine3`. In the original the key comes from that body, so the prize lies in the
  same open window. The server pays the key to each who is credited at the death itself (OT3-799), so the script counts from there.
- **Fix (OT3-3464):** the prize is paid together with the key, for these three bodies only, by the same record (once per character and body). The body is given to its killers without either of
  them, whenever the simulator's answer comes. A prize taken by hand from a body everybody shares is noted, so it is not paid again. Who had the key already, from an earlier version
  or by hand, is paid no prize: a take of it was not noted until now.
- **Characters who lost it before:** nothing is mended by itself. Staff can put the item back on a character with the restitution command, after a look at whether they have it.
- **Other bodies of this kind:** none. In all scripts of the three files only these three remove their own body because the player holds an item it carries. `beastbearScript` and
  `treesriekScript` ask for such an item too, but it only writes the journal; their Disable goes by the journal (before the quest begins, or after a later quest).
- **Seen:** `s2063`, two friends, 24 December, 14:39 UTC, e3469d9b.
- **Proof:** `server/test/aspectprize2468.test.ts` (the real server, a stand-in simulator; all three aspects, paid first and the body read later).
  Played with the fix: `s2063` on cafd3f71b, 24 December, 15:33 UTC, PASS: the aspect of Strength, one amulet for each friend, also after a relog
  (`rc-cafd3f71/z0bm2b-on.out` 108 to 114). The aspects of Speed and of the Hunt are not played, and
  neither is a player who takes the prize from the body by hand (the first friend reached for it at once and the answer was "no-corpse"): that no second one comes from the body rests on the server test.
- **Related:** 1841 (what they were handed is off their copy of the body), 1722, 1389, 780.
