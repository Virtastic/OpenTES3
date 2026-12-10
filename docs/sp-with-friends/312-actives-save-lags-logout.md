# 312: a Levitate cast just before a logout was not saved; the character came back mid-air without it

- **Where:** `openmw/files/data/scripts/mp/identity.lua`, step `identity.activesSave`. The server side is `handleActivesSave` in `server/src/core/playerstate.ts`, which is unchanged.
- **What:** the record's running effects (`doc.actives`, which the login restore puts back) were saved every 10 s. The logout pose is the live one (the resume ticket's or the last declared pose). If you cast Levitate, rose, and closed the tab or dropped within 10 s, you came back at the mid-air spot with no Levitate and fell. With Water Breathing you came back underwater with no Water Breathing and drowned. An effect that ended just before logout came back too, because the end was not saved either.
- **Repro:** cast Levitate, rise 1000 u, close the tab within 10 s, then log in again.
- **Who:** any player who logs out, reloads or drops while flying or underwater on a fresh effect. Severity: medium (it can kill the character).
- **Root cause:** a 10 s save pace, with nothing that sends the save sooner when the set of effects changes.
- **Fix:** once the first scheduled save has gone, the set is checked every second. A changed set (record ids plus effect indexes, ignoring `elapsed`) is saved at once. The first save still waits one interval after the baseline, so the restore's own re-adds land before anything is saved (OT3-278/820).
- **Proof:** Lua runner block "finding 312" (cast saved within about 1 s, saved once, end saved, first-save guard). Client Lua, so it needs an engine rebake. Plane OT3-1764.
