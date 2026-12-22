# 096: Party-credited stage items could be duplicated

- **Where:** `server/src/core/quests.ts` (`creditParty`, `creditLocals`, `mirrorLocal`), `server/src/persist/playerstore.ts`
  (`creditedItems`), `server/tools/scan-quests.mjs` (phase-quests.json `creditLocals`), `server/src/phase/effectcheck.ts` (`stageLocals`).
- **Background:** finding 095 hands a credited member the items the stage's dialogue gives. This is the abuse and edge-case
  audit of that change (OT3-1550).
- **Checked, no defect:**
  - A stage is credited once per character: credit needs the member behind the stage (`have < idx`). After that, their
    own journal is at the stage and the writer's `Journal` echo writes nothing.
  - Of the 436 item stages, 147 writer lines are closed by the member's journal once credited. Many more are shadowed by an
    earlier line in the same topic, or reachable only through a Choice from a journal-gated parent. Lines gated on story
    globals (TR_Blade 35, Karrod's `kgaveblade`) are closed by 087's global credit.
  - Unique artifacts (Wraithguard, Keening, Sunder, the Hortator gear): one copy per character is intended. Nothing in the
    server assumes a single copy in the world. All of them are notable items or reward artifacts (binding.ts): bound to
    the character, so they cannot be dropped, traded, put in a container or sold. A friend's copy cannot be farmed for gold.
    The Heart fight (OT3-670), the quest corpse loot (questloot.ts) and the Wraithguard shock (OT3-835) are all per character.
- **Holes found (fixed):**
  1. *One line, two stages.* Athyn Sarethi's Hortator package writes B5_RedoranHort 50 **and** B8_MeetVivec 1 (also 60).
     Both stages listed the package, so a member credited both got two Hortator rings.
  2. *A journal that moves back.* A quest whose journal may regress (`regressAllowed`) credited the same stage and its
     item again: a duplicate for each loop.
  3. *Lines gated on the speaker's own local.* Baladas Demnevanni's reward for the last Dwemer law book (HT_DwemerLaw
     110/120/130) wants his local `givenReward == 0`, and its result sets it to 1. The same holds for Cunius Pelelius's
     `givenKey` (HR_CalderaCorrupt 30). Locals are per character (OT3-113), so the credited member's copy stayed 0: handing in
     their own book played the line again, a second reward set (Amulet of Admonition, Second Barrier belt, Ondusi's key,
     the shoes).
- **Severity:** low-medium (an item duplicate; needs a party, and for hole 3 the member's own copy of the book).
- **Fix (OT3-1550):** a ledger on the character (`creditedItems`, `<writer>|<item>`, the writer being the stage's
  `info:`/`script:` source, or the stage itself when the table names none). Each line's item is credited once, whichever of
  its stages credits it, and never again after a regress. The scanner lists per stage the speaker locals that gate an
  item-giving writer and that its result sets (`creditLocals`, retail: the two quests above). Party credit mirrors the
  writer's own write of those locals onto the member (filed on their doc, and sent live when they can see the cell), whether
  the result's Set lands before or after its Journal (5 s window). No other local is mirrored.
- **Proof:** `server/test/questcredit.test.ts` "a stage item is credited once per line..." and "party credit mirrors the
  speaker local..." (both fail on the old code). Needs a peer rebuild (phase tables).
- **Open lead:** an AdminGive lost because the member's socket dropped in the instant after credit is not paid again
  (the ledger marks it as given). The window is tiny: the member must have had input in the last few seconds.
