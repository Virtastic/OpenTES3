# 482: an item an NPC's own death script puts on the body never reached the killers

- **Where:** `server/src/phase/capture.ts` (`nextFact`), `server/src/core/worldstate.ts` (`handleScriptEffect`, fork corpses).
- **What:** a client-class script's `OnDeath` block runs on each killer's engine after the server wrote their `dead` fact.
  Its `AddItem` on the body would be an `invDelta` fact, and a ref has one fact, so it was refused as a conflict. The
  client's own put of the item was then answered as the echo of that effect and changed nothing. The killers' copy of
  the body (finding 069) never held the item.
- **Reproduce:** kill `giras indaram` in the HR_BillCollect duel (stage 70) and open the body: no 2000 gold.
- **Who:** every killer, alone or with friends.
  - `girasscript`: the 2000 gold HR_BillCollect 100 asks for (the player had to pay it from their own purse).
  - `enohlaaluscript`: the Sanguine items handed in to `eno hlaalu`, and his own amulet.
  - `staceyscript`: `skeleton_key`. Finding 056 called this one "no defect"; it checked the script's `doneKey`, not the body.
  - By the same rule: `rabinna_death`, `dravilscript`, `nunciuskeyscript` (read only).
- **Severity:** medium: rewards and quest gold lost; no stage is blocked for good.
- **Fix:** the item goes on that killer's own copy of the body, or waits for the holder's answer when the script ran
  first. One gift per item, killer and body, because `OnDeath` runs once; a bystander gets nothing.
- **Not covered:** a body everybody shares (AI Fight 80 or more, for example the vampires' `ingred_vampire_dust_01`): mended by
  [1621](1621-a-slain-vampire-left-no-dust.md).
- **Proof:** `server/test/phasefork.test.ts` "finding 482 wired", both orders: 2 fail before, pass after; the file is 66/66.
  Not played yet. Needs a server rebuild.
- **Ticket:** OT3-1877.
