# 299: a causer's write to a forked actor's variable is lost when the fork retires (audit: no quest strands)

- **Where:** `openmw/apps/openmw/mwscript/ref.cpp` (`phaseView`, causer branch: `variantForPlayer`),
  `interpretercontext.cpp` (`getMemberLocals`, write overload), `server/src/phase/fork.ts` (`release`).
- **What (the open choice of pass 176):** a script run WITH a causer (a player activating an item,
  opening a container, a dialogue result) that writes `set "X".var` or runs `"X"->...` resolves X to
  that player's fork copy while they fight X. A copy is created fresh from the record
  (variants.lua `createObject`) and retired with the fork; `release` carries only the `dead` /
  cleared fact, never locals. So such a write is lost when the fork disengages (on a kill X is
  `dead` for that character and its variables no longer matter to them).
- **Audit (retail Morrowind + Tribunal + Bloodmoon, every SCPT text and INFO result):** 208
  `set X.var` and 1256 `"X"->` lines target an NPC/creature; 1220 of them target an actor that can
  fork (Fight < 80, not Respawn). Excluding the target's own script, the member WRITES fall into:
  1. *recomputed every frame* (self-healing once the fork ends): galbedirdesk (ajira.gemInDesk),
     landdeedchest (odral helvi.replacedDocs), sirilonwechest (edwinna elbert.bookInBox),
     frelenecelldoor (frelene acques.doorLocked), theranaskirtscript (therana.wearingClothes),
     tarenenablescript, trackerscript, the cellcheck globals (finding 131's set);
  2. *an order to X to fight the causer* (attack, follownow, fightstart: moot while the causer
     already fights X): drathas nerus/thug scripts, jsaddhascript, playscript;
  3. *one-shot flags*: dialogue results whose speaker is X (factorestate, picks, stalhrimgiven,
     botfix ...) cannot run during the fight (a fighting copy will not talk); results spoken by
     someone else about X (savile imayn -> slaves' slaveStatus, galms seles -> hession.hessKnown,
     drathas nerus "owe me money" -> alam merys.attack / dilborn.attacked) need the player to fight
     X and talk to the speaker at once; hircinechestscript re-sets fangTalk on the next open;
     colonyrugtrap runs causer-less (GetStandingPC). The only OnActivate one-shot is the Mournhold
     museum (museum* item scripts: `set "Torasa Aram".<artifact> to 3` when the display is taken):
     taken while fighting Torasa, her copy holds the 3 and the original keeps 2, so after the fork
     she still says the artifact is on display. No journal stage, no item duplication (the display
     ref was picked up), and the museum is not a quest.
  The `"X"->` actions in the same contexts (Disable, PositionCell, AddItem ...) on a copy follow
  the fork's design (nothing of a dropped fight survives; the original stands whole).
- **Verdict:** pass 176's claim holds: no retail case strands a quest. Not a defect; no code change.
  Carrying a copy's locals to the original at retire would be wrong (its own fight state, e.g.
  attack flags, would leak to everyone), and mirroring every causer write to the original would
  make the original's script react (StartCombat on a player already fighting the copy).
- **Who / severity:** a player who fights X and drives a script that writes X's variable at the
  same moment, then walks away. **None** for quests; cosmetic for the museum curator's line.
- **Proof:** the audit script (ESM scan, kept in the session scratch; method above), no test (no
  code). Plane OT3-1780.
