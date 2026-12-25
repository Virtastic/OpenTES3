# 2232: the hide a werewolf wears could be given away

- **Where:** the trade and letter card (`packRows` in `openmw/files/data/scripts/mp/social.lua`); `mayTrade` in `server/src/core/binding.ts`.
- **What:** the engine dresses a werewolf in a hide, takes it off at dawn, and shows it in no inventory window. The card you trade and write letters
  from lists everything in the pack, so it stood there as well, and the server let it go. The wolf was left without its fur, and the other had a thing of
  weight 1 that no window shows them, with no way to drop it.
- **Who:** a werewolf who offers it, and whoever accepts. **Severity:** low: only by picking it from the list.
- **Fix (OT3-3332):** the server refuses it, in a trade and in a letter, as it refuses a quest item. The card still lists it.
- **Proof:** `server/test/binding.test.ts` for the rule. What it does to the two characters is by reading, not played.
- **Ships with:** a peer image build (server only). The live build 8093645c has the fault.
