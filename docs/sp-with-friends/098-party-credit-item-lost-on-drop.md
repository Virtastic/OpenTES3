# 098: A party-credited stage item was lost when the member's connection dropped before a declaration

- **Where:** `server/src/server.ts` (`creditItem`), `server/src/core/owedgives.ts` (new), `server/src/core/playerstate.ts`
  (`handleInventory`), `server/src/net/connection.ts` (logout flush).
- **What:** party credit (095) gives the stage's item by AdminGive. The member's journal (written 'now') and the
  creditedItems ledger (096) say it was given at once, but the doc holds the item only once the client's 1-2 s inventory
  declaration counts it. A drop in between (the event never applied, or applied and never declared) lost it for good:
  the journal is past the line that gives it and the ledger refuses a second copy. For B8_MeetVivec 50 that is
  Wraithguard, so the main quest could not be finished.
- **How to reproduce:** in a party, A is given Wraithguard by Vivec; B is credited and closes the tab within about a second.
  On relog B has B8_MeetVivec 50 and no Wraithguard.
- **Severity:** medium (rare window, quest-blocking item).
- **Fix (OT3-1552):** the give is owed on the session until an accepted declaration shows the id's count at the doc's count
  at the give plus the give, or until a declaration arrives 5 s after it (in-order socket: the client applied it; this also covers
  gold spent meanwhile). The logout flush folds what is still owed into the doc and marks the ids `invSrv`, so a cold
  relog or a warm resume restores it, once.
- **Proof:** `server/test/owedgives.test.ts`. Peer rebuild needed. No client change.
