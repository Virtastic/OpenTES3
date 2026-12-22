# 907: an item enchanted with the soul of Vivec or Almalexia was gone at the next login

- **Where:** `server/src/core/recordschema.ts` (`MAX_CHARGE`).
- **What:** an enchantment that is cast (on use or on strike) holds the soul's charge. The server accepted at most 400, a
  Golden Saint's soul. Vivec's is 1000 and Almalexia's 1500, and Azura's Star takes both. The enchantment was refused
  as "beyond caps", so the item that names it was never sent either.
- **Result:** the item worked until the player left. After the next login the item, the soul and the gold paid
  were gone. Nobody else could see or receive it.
- **How to reproduce:** kill Vivec or Almalexia under Soul Trap with an empty Azura's Star, enchant a ring "when used".
- **Who:** a player late in the game. A constant effect has no charge and was never affected. **Severity:** medium.
- **Fix (OT3-2303):** the limit is the largest soul in the three game files (1500; read from the creature records).
- **Proof:** `server/test/recordschema.test.ts` "finding 907", seen failing before. Server rebuild.
