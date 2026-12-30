# 2743: a friend murders a Telvanni councilor, and the mouth your errand has to go back to is gone for you too

- **Where:** `storyGoesOnWith` in `server/src/core/content-table.ts` (finding [1180](1180-friend-lost-the-giver-my-quest-killed.md)).
- **State:** mended (OT3-3729), in the build of 1 January; the tests are green; not played. By reading, the live release has it. Read by a second pair of eyes.
- **What happens:** each Telvanni councilor has a mouth, who gives and ends errands. The mouth's script switches them off at the next change of cell once the councilor is dead in that character's own count. A friend beside the killer keeps
  the councilor if the councilor still has a word for them. Nobody asks about the mouth. So the councilor is dead for the friend, the mouth is gone, and the friend's errand can never be handed in.
- **How to reproduce:** two friends in a party. B has the votes of the Telvanni and Neloth's own quest behind them and stands at `HT_SloadSoap` 10. A murders Neloth, B strikes no blow. B goes for the soap, comes back to Sadrith Mora, and
  Arara Uvulas is not there.
- **When, exactly:** the friend has begun an errand of the mouth, and the councilor's death is shared with them. It is shared
  - when the councilor has nothing left to say to the friend;
  - when both are on a quest in which the councilor still has a word for both (for example both at `HT_DrakePride` 10 with Neloth): a murder among friends on one quest;
  - when both have an order for this death: `MG_KillTelvanni` (Aryon, Dratha, Gothren, Neloth, Therana) or a writ (Baladas, Therana). That is the likeliest reason to kill a councilor at all;
  - when they are together on some quest and the councilor carries a quest key: Therana (`key_abebaalslaves_01`) and Baladas (`key_arvs-drelen_cell`).
- **Who:** House Telvanni, in a party, late. **Severity:** low: rare, but then the errand is lost for good. In the original one's own hand does the same; here it is somebody else's.
- **Which:**

| Mouth | Goes with | Errands lost if open |
|---|---|---|
| Arara Uvulas | Neloth | `HT_SilverDawn`, `HT_SloadSoap` |
| Raven Omayn | Dratha | `HT_BlackJinx`, `HT_Muck`, `HT_RecruitEddie` 30, `VA_Rimintil`, `VA_VampBlood2` |
| Felisa Ulessen | Therana | `HT_SlaveRebellion`, `HT_TheranaClothes` 100 |
| Galos Mathendis | Aryon | `HT_CureBlight`, `HT_DaedraSkin`, `HT_FyrMessage` |
| Enar Releth | Baladas Demnevanni | `HT_RecruitEddie` 30 |
| Mallam Ryon | Gothren | `HT_NchuleftKey`, `HT_SpyBaladas`: weighed and accepted in [2466](2466-gothrens-vote-is-his-death.md), for his death is the vote |

- **Nobody else:** every script of the three games that switches somebody off after a death was searched. Thrud goes with Dilborn only while `MS_BarbarianBook` has not begun; the blighted animals of the Hlaalu egg mine go with their queen and have no word to say.
- **Fix:** the scanner lists who vanishes with whom (`story-mouths.json`). In `storyGoesOnWith` an open errand of the mouth keeps the councilor, and so the mouth, for the friend who struck no blow, also when the killer is on the same errand: with the mouth
  gone for both, neither could hand it in. Whoever struck a blow gets what the original gives.
- **Not changed:** if the friend's own quest under way asks for the death (the third case above), the death is theirs too, as in the original. With `[rules] partyKill = "needed"` the errand wins there as well. Gothren stays as in 2466.
- **Keeps a little more than it must:** `HT_RecruitEddie` 10 to 29 can be told to two mouths and keeps both councilors, and `Town_Sadrith` 1 to 9 keeps Neloth. The friend can still strike them down personally.
- **While the killer leads the party** the friend sees the leader's world: councilor and mouth are gone there. Both are back when the friend goes alone (as in 2466).
- **Does not bring back** an errand already lost: whoever has the councilor in their count today stays without the mouth.
- **Proof, green:** `server/test/mouthstays2743.test.ts` (the rule, two friends on the server, and every errand of the six mouths over the retail files).
- **Needs:** server image with new tables, no engine rebake.
