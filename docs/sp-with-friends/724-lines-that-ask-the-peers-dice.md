# 724: Galms Seles's shells fell the same way at every bet, and two people had lost a line of theirs

- **Where:** `server/tools/scan-quests.mjs` (which engine runs a script); retail scripts `galmsScript` (Tribunal),
  `dancingGirlScript`, `barenAlenScript`, `scampScript` (Morrowind).
- **When:** with `[sharing] scriptClasses` on, the setting the release ships with. Live runs with it off, where every
  engine runs every script and nothing of this shows.
- **What:** four scripts only keep a variable that their own NPC's dialogue lines ask about. They read nothing of the
  player, so the scanner gave them to the sim peer. The line is judged in the player's engine.
  - **Galms Seles** (Mournhold, the Winged Guar) rolls `gamble` every frame; 33 or less wins and pays double. The
    server took the first rolls after a bet for the peer's answer to that player and filed them as the character's
    own, and a character's own value is never overwritten. So the last roll of those 3 seconds stood for good:
    every further bet of the same stake won, 1000 gold at a time without end, or every one lost.
  - **The Breton dancer in Desele's House** (Suran) sets `dancingGirl` on her script's first frame. The peer's watch
    starts from the values it finds, so that one never left the peer, and her six greetings were never said.
  - **Baren Alen** (Hlaalu Vaults, Vivec) notes on his first frame that he has the land deed: the same. "Yes, I have
    the land deed for the abandoned Rethan Manor" was never offered on the way to a Hlaalu stronghold. He still
    sold it.
  - **Creeper**'s fifth greeting starts the round again a second late.
- **How to reproduce:** script classes on; ask Galms for a game of shells and stake 100 gold ten times in a row.
- **Who:** everyone, alone or with friends. **Severity:** medium (endless gold for whoever notices; the rest is
  small).
- **Root cause:** a line that asks a variable of its speaker's script is judged by the player's engine, but the
  scanner looked only at what the script itself reads.
- **Fix (OT3-2216):** a script on an actor that writes nothing but its own variables, reads nothing only the peer
  knows (AI, health, a death, a cell change, another object) and has a variable one of its actor's lines filters on
  is client class (`talk-local`). In the three retail files that is these four and no other. The day counters
  ("come back tomorrow") keep their own switch (OT3-777).
- **Left on the peer:** `MehraMiloScript`. `travelDone` is the end of a walk that only the peer sees; it is set once,
  long after the first frame, and is passed on.
- **Proof:** `peermemberwrites.test.ts` "finding 724": the retail scan finds no peer-only script that keeps a
  variable its own actor's lines ask about (it named these four before), and the rule leaves alone a script that
  watches AI, health, a death, a cell, the clock or somebody else. The other two halves were seen in
  throwaway runs of the shipped code: `quests.ts` passed on the first three rolls after a stake and none of the
  next five, and `quests.lua` (`armCellWatches`) sent nothing for a value set before its first scan. The scanner's
  other tables are unchanged. **Not proved:** no browser run.
- **Needs:** a peer image rebuild (tables).
