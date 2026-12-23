# 2096: a friend killed somebody, and my quest asks after that death only one step back

**Open, low. Ticket OT3-3199, Backlog.**

- **Where:** `story-kills.json` has the least stage at which somebody asks after a death (`asks`), not the last; `storyGoesOnWith` in `server/src/core/content-table.ts` reads it.
- **What:** Falco asks after Gamin Girith's death at CO_3 10 and at no other stage. A friend at 20 needs Gamin himself (30). The rule sees "asked for from 10 on" and shares the death. The friend has no way on.
  Hecerinde the same: Habasi asks after the death at TG_BalmoraDefenses 5 and from 50 on, and a friend at 10 or 20 needs Hecerinde's own word (50).
- **In the original:** the same dead end for one player, by their own hand.
- **Who:** the friend beside the killer; a friend elsewhere and a stranger keep the person. Only when somebody kills a quest's speaker without an order, on a quest both have (decision C on OT3-2380).
  **Severity:** low (rare; the journal of that quest stops).
- **How found:** the rule asked over the tables for all 214 people who both die for a quest and speak in one, then the conditions of the source read. 11 rows of unordered deaths came out; these two were read to the end.
  Tul (MV_FakeSlave 55) is the third, known from [1856](1856-the-friend-on-the-other-road.md). The other eight were not read.
- **Cure:** a field `until` in the scanner (the last stage at which the line or script still asks) and one condition beside `asks` in the rule. Not before the release: it changes the rule.
