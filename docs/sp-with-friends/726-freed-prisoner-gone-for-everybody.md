# 726: a prisoner one player freed was gone for everybody

- **Where:** `server/tools/scan-quests.mjs` (`memberGates`); retail script `prisonerScript`, on 12 prisoners: Rulfim
  gra-Ogdub and Eldil Bradyn (Buckmoth), Morbash gro-Shagdub and New-Shoes Bragor (Pelagiad), five in the Ministry of
  Truth, Dro'zharim (Tel Vos), Ralyn Farothran and Femer Veralor (Vivec's prison cells).
- **What:** you have the key, you tell a prisoner "Yes, I will free you", and he is gone the next time you come. He was
  then gone for every other player too, for good: nobody else could free him (disposition +25). That holds for eleven of
  the twelve. New-Shoes Bragor was already in the phase tables (Habasi's line hides him, `TG_BrotherBragor` 100), so the
  peer's Disable hid him from nobody: he was still in his cell for the player who had freed him.
- **When:** with `[sharing] scriptClasses` on or off: off, the peer runs every script as well (read, not run). The tables
  mend both.
- **How to reproduce:** A frees Eldil Bradyn at Buckmoth and leaves; B goes to the cell with the key.
- **Who:** strangers and friends. **Severity:** medium (permanent and shared; no quest is blocked).
- **Root cause:** the choice sets `prisonerFreed`, and the script Disables its own actor on the next cell change. That is
  the pattern of finding 116 (Ilnori, Therdon), where the script belongs to the character's own client. The scanner
  counted a bare `Set prisonerFreed to 1` only in a line that names the prisoner as its speaker. This line names nobody:
  its filter is the cell and the key. So no writer was found and the script stayed with the sim peer. The server hands
  the peer the value the first player set, and the peer's own Disable is the world's, stored for everybody.
- **Fix (OT3-2247):** a line without a speaker counts as the player's word about the object's own local. The script runs
  on the character's client, and the other eleven prisoners become phase refs too: gone for the one who freed
  them, there for the others.
  In the three retail files this moves `prisonerScript` and nothing else.
- **Follows from it, as for the slaves of 641:** a prisoner killed by a player is that player's own death too.
- **Not covered:** a prisoner already gone in a saved world stays gone. Staff can enable him.
- **Proof:** `questscan.test.ts` "finding 726" and the retail check in `peermemberwrites.test.ts` (no script of the peer's
  may act on a local that a line sets); both fail without the fix. A throwaway test on the real server showed the damage:
  the peer was handed `prisonerfreed` 1, and its Disable hid the prisoner from the other player (from nobody, when the
  tables list him already). The way a client's own Disable is kept is covered by `freedslave.test.ts`. **Only read, not run:** that the peer's engine reaches its Disable
  (`CellChanged` is 1 there for a frame whenever the exteriors it holds change, `scene.cpp`). Not played.
- **Needs:** a peer image rebuild (tables).
