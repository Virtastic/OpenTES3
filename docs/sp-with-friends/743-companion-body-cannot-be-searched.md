# 743: the body of a companion or an escorted NPC refused everybody

- **Where:** `server/src/server.ts` (`onVariantDeath`), `server/src/phase/followerpack.ts` (`bury`, `gift`),
  `server/src/core/worldstate.ts` (`containerOpen`, `scriptEffect`).
- **What:** an NPC who walks with a character is that character's copy. When a copy made for a fight dies, the sim peer is
  asked for its body (069), and so it is for an NPC a quest put somewhere else (OT3-678). For the copy that walks with
  you nobody asked, and every open of the body was refused as "not in your world":
  - Everything you had given a companion was lost with it.
  - "Rabinna's Inner Beauty": her own script puts 20 moon sugar on her body when she dies on the way, and the quest goes
    on with it. It could not be taken.
- **Reproduce:** `server/test/companioncorpse743.test.ts`.
- **Who:** anyone whose companion or escort dies. **Severity:** high (loss, one quest branch closed).
- **Fix:** what the NPC carried stays with the character it followed (`followerPacks`, finding 740), marked with where it
  fell. It opens on the body there and, after the next load, on the body at the NPC's own place. If nobody had looked
  into it before, the sim peer is asked for the body, as for a fork. A friend who walked along finds the NPC's own gear on
  it, one copy each as on any body, less what its owner had taken out. What the owner gave it is the owner's (what the friend gave it: finding
  [2558](2558-a-friends-thing-on-the-dead-companion.md)). A friend
  who only came along, without the quest (496), gets nothing. If the NPC is alive again in that character's world, the
  old body counts no more.
- **One rule with 645 and 646:** finding 645 mended the same body at the same time, with a row in the cell as a private
  fight's body has (`forkCorpses`). Two rules for one body could not stay. **What stands is this one**: the body of an NPC
  who walked with somebody is kept with the character, survives a logout and does not end after six hours. From 645 it
  took whose body it is (`escorts.walkersOf`), the quest items paid at the death as for a fight's kill, and the engine's
  own second report of the death script's item, which is no deposit. From 646 it took that the item is on the body once
  when the sim peer ran the script too. The cell row of an escort (`home` on `forkCorpses`) is gone;
  `escortBodyHome` reads the character's pack.
- **Not covered:** a companion's armour that was changed on the way is right in the list; what the body wears on screen is
  whatever the engine shows.
- **Proof:** eight tests on a real server; the three about the body fail before (the other five were written with the
  fix). The three tests of 645 and the two of 646 pass on this code. In a browser: s2033, passed on `65b8c54f`, 24 December, 11:42 UTC. Server rebuild. OT3-2125.
