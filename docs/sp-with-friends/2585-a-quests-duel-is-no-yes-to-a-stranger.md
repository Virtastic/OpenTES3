# 2585: with player fights on, whoever came to the Arena for a quest could be killed by a stranger

- **Where:** `server/src/core/pvp-consent.ts` (`consent`), `server/src/core/quests.ts` (`arenaCause`, `ARENA_STAGES`).
- **What:** with `[rules] pvp` on, standing in Vivec's Arena Pit is the yes to be struck by anybody who stands there too. Six quests have
  their fight in that pit: Bolvyn Venim (B5_VenimHort 30, HR_Archmaster 50), Trebonius (MG_Guildmaster 50), Varus Vatinius
  (IL_Grandmaster 10), Garding (HH_BeroSupport 50), and Rothis Nethan against Brethas Deras (HR_CowardDisgrace 50). Who comes for one of them
  has no other place to go, and a stranger could wait there. **Severity:** none as we ship it: `pvp` is off (1795).
- **Rule (OT3-2855):** whoever walks into the pit while one of these steps is theirs has not said yes to a fight with players, until they
  walk out. It counts both ways: they cannot strike players either.
- **Why it is no shield to hide behind:**
  - It is read once, at the door, as the game's own script does. A step that comes later, in the middle of a fight, changes nothing.
  - Nobody strikes from behind it.
  - A duel both accepted and the player flag count in the pit as everywhere, so nobody runs in there from a fight they agreed to.
  - It holds after the opponent has fallen, as long as they stay: they are wounded and his things lie there.
  - **From the review:** a line that drops in the pit and comes back lost it: the page names the same cell again, so the door was not asked, and
    after the win the journal would no longer say so either. It goes along with the session's ticket now (`resume.ts`), in both ways a session is taken up again.
- **The other places where a quest brings a player into a fight or holds them still.** Read in the scripts and lines of the three masters:
  - *Set on the player by a script*, some 60 scripts: Karrod, Helseth and Almalexia in Tribunal; the assassins of the Dark Brotherhood; the
    writs; Raven Rock, the hunt and the ritual in Bloodmoon; guards and slavers. By a line of talk: some 300 lines.
  - *Held still*: the start of the game, Azura's cavern, the theatre in Mournhold, Sotha Sil's and Tribunal's end, the werewolf's change, Hircine's hunt.
  - None of these places is taken as a yes to anything. A player is struck there only in a duel, or when both wear the flag, and the flag is put
    on by hand, in a town. So they need no rule. With `pvpZone = "wilderness"` flagged players are safe in every interior as well.
- **Left, on purpose:**
  - A friend who only came along to help stands in the pit like anybody else. If the rule covered friends too, a duellist could take somebody out of a losing fight by inviting them.
  - Whoever killed the opponent somewhere else and stays at that step cannot fight players in the pit without a duel.
- **Proof:** `server/test/arenaquest2585.test.ts` (the rule; the real server with player fights on; the six steps against the game's own script).
  Not run yet, not played. **Needs:** server image. Nothing changes while `pvp` is off.
