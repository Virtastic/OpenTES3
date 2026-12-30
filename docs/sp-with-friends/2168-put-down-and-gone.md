# 2168: a quest thing the player tried to put down can be gone after a reload

- **What the player notices:** things a quest needs, artifacts and other things of which there is only one cannot be put on the ground; they go straight back into the pack.
  If the line fails in that very moment and the page is then loaded anew, the thing is in no place: not in the pack and not on the ground.
- **Who:** whoever tries to put such a thing down on a failing line. **Severity:** high, rare: a quest that asks for the thing cannot go on until staff have given it back.
- **Without a reload:** the thing still lies where they put it down, and can be picked up again (by reading, not tried in a browser).
- **Root cause:** the page takes the thing out of the pack first and puts it back when the server refuses. The pack told in between has no such thing in it, and the server believed it, without knowing whether the page had
  heard the refusal. The same root as [2163](2163-a-refused-take-whose-refusal-was-not-heard.md).
- **Mend (OT3-3293):** `server/src/core/refusalheard.ts`: until the page has shown that it heard the refusal, what was refused stays on the record. The same page back on a new line gets it into the pack, and
  what it had laid down goes (finding [2500](2500-laid-down-as-the-line-died.md), client Lua).
- **From the review (ot3-january):** the mend above needed one more pack from the page. When the line failed before that, the same page came back with its own count, and the thing was in no place after all. The
  refusal itself now marks the thing as the server's to count. And a refusal gives back what that very drop or put had taken off the record, no more: another one of the kind used up just before stays used up.
- **Left:** two or more of a kind in the pack, the pack told in the moment before its own drop reached the server, the drop refused and the page never told: one is missing on the record until the page tells its pack again.
- **What staff can do** on a build without the mend: `docs/OPERATOR-GUIDE.md`, "When something is wrong". It takes a minute, and they can go on playing.
- **On the live server (8093645c):** the loss, by reading.
- **Proof:** `server/test/refusalheard2168.test.ts` (drop and put, four ways back) and `refuseddrop2168.test.ts` (with the staff's lines). Not played. **Needs:** the server image; 2500 an engine bake.
