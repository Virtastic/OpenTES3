# 1861: Loot handed to a friend through a shared companion's pack came out clean

- **Where:** `server/src/core/worldstate.ts` (the container request, `packMarks`), `server/src/phase/followerpack.ts` (`stolen` on the pack).
- **Who:** friends on one walk who use the same companion's pack (finding 740). Alone nothing was wrong. **Severity:** low.
- **Ticket:** OT3-3045.

## What the player sees

You steal a bowl and put it in the companion's pack; your friend takes it out. The merchant it belongs to does not know it in your friend's hands, and still
holds it against you, who no longer have it. Dropped on the floor, sent or traded, the same bowl takes its mark along (OT3-505, findings 195 and 1302).

## Cause

The marks move where the server moves a thing from one player to another. The shared pack came later and moved the thing alone.

## Fix

As on the floor: what is put in stays marked for the one who put it in, and the pack remembers whose it was. Whoever else takes it out takes the mark with it, and both games
are told. One's own things back move nothing. Of several alike the stolen ones go first, as in a trade, so nothing is washed clean this way. The pack forgets the
marks when the last one is out, and keeps at most 64 of them. When the companion dies, the marks stay on the body of the one whose companion it was.

## Proof

- **Server suite:** `companionstolen1861.test.ts` (three bowls, two of them stolen, two friends), failing before.
- **By reading only:** the body after the companion's death. Not played.
- Server only. A companion's pack filled before the update holds no marks: what lies in it comes out as before.
