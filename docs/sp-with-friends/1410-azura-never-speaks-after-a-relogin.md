# 1410: Azura never speaks after a relogin: the main quest and Tribunal have no ending

**Where:** Dagoth Ur, Facility Cavern (`azura spirit`, script `AzuraEnd`); Mournhold, Temple Courtyard (`azura spirit_trib`,
script `TribEnd`). Also the riekling of BM_Trees (`treesriekscript`).

**What the player sees:** Dagoth Ur is dead. The player signs out (or the page is loaded again) before Azura has spoken. When
they come back she stands there and nothing happens: no movie, no words, no ring. The quest stays at 20 for good.

**Root cause:** `AzuraEnd` begins the ending in one place: it finds its object hidden with C3_DestroyDagoth at 20, shows it, and
sets `state` to 2. The movie, stage 50 and the ring all follow from that state. Since OT3-681 (78bbddfa8) the server writes "she
is shown" for the character at stage 20. A page that walked through the cavern before still has her hidden and begins on its
next frame. A page that starts later is told she is shown, with a script that knows nothing, and waits for ever. With script
classes off, `state` was not filed either, so a relogin after she appeared had the same end.

**Who:** a character who signs in again between the death of Dagoth Ur (or Almalexia) and Azura's words, script classes on or
off; also one who gets the stage without having been in the room, once others have been there. With script classes on, also one
who gets the stage before anyone has been there. Live has this since 2026-11-17.

**Severity:** critical (the end of the story, for good).

**Fix:** the scanner names scripts whose story begins when they show their own object (`analysis.wakesOnShow`). The server
does not show such an object at a stage or for a friend's report. Until the character's own page has filed that it began, the
state of the room says the object is hidden, whatever fact is stored. The script's memory is kept with script classes off too.
A character who is stuck today is cured by walking to her; no command is needed.

**Kept:** everything OT3-681 shows at a stage for other scripts (`test/stageenable.test.ts`).

**Since finding 1647** (7f7ee0632) the server shows a person at their stage also in a room nobody has a record of. With the tables of
before this finding the ending would then be lost in more ways (the test plays those too, as "as it was"); with the tables that ship
every way plays. Every script of the game whose carrier hides itself at the start (95) was played at its stage, once found hidden and
once found shown: only the three in `wakesOnShow` lose their story. `ColonySpriggan1` loses its StartCombat, but has Fight 100 anyway.

**Proof:** `server/test/azurawakes1410.test.ts` plays the retail text of both scripts against a real server: five ways to reach
her, script classes on and off, with the tables as they were (blocked where said above) and as they are (all play), and
characters stored as live has them. The page and the sim peer are modelled. Played: s1108 passed on 1152f3dc in the browser (WebGPU)
on 2026-12-23, with script classes on (204.8 s) and off (217.6 s).

**Needs:** server and phase tables. No engine rebake.

**Plane:** OT3-2636
