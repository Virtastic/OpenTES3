# 1285: locked out of your own stronghold while a friend without one led the party

- **Where:** server `src/plugins/builtin/strongholds.ts` (`onCellView`, `siteAt`), `src/server.ts` (`world.viewAs`).
- **What the player sees:** you have built Rethan Manor, Indarys Manor or Tel Uvirith and follow a friend who has not, or who
  is some building stages behind. On the hill where your house stands there is what the leader built: nothing, or
  scaffolds. No walls, no staff, no door in: locked out of your own house until you leave the party. If you were inside,
  the people you had hired were gone too, and you came out into an empty field.
- **Who:** every party with a stronghold owner who does not lead it. "Come and see my house" is enough.
  **Severity:** high for them; nothing is lost for good.
- **Reproduce:** A with HH_Stronghold 100, B without. B invites A, both stand on Odai Plateau: A's manor goes.
- **Root cause:** a party sees its leader's world (OT3-273). A stronghold was meant to be the exception (OT3-198, OT3-422): a
  guest sees the owner's, an owner or a second builder their own. Only the guest's half was written. For whoever had the
  quest the plugin answered "no guest", and no answer means the leader's world. The site outside (cells -5,-5, -5,9 and
  10,1, 407 of the 431 objects that follow the building stage) was in no rule at all.
- **Fix:** in the three houses and on the three sites a party member who has the house quest is in their own world. A guest
  indoors still sees the owner's; a guest on the site sees whoever they follow, so a friend who follows the owner sees the house
  and can go in. The rule for a rival sent to kill the lord (finding 624) is unchanged.
- **Friends at different stages:** each builder sees and enters what they have built themselves. Read from the scripts: indoors only
  staff and three hall pieces in Tel Uvirith follow the stage, no way out does.
- **Proof:** `strongholdsite1285.test.ts`, a real server and two clients: the three sites and three interiors, with a leader who has
  no house and one at an earlier stage; all nine failed before the fix. Also a guest who follows the owner, and an ordinary
  field, where the party still shares the leader's world. `strongholds.test.ts` holds the rule itself. Not played: s2127 (never run) plays it in the browser, and s1703
  (never run) checks two builders at different stages on the site.
- **Open, for the maintainer:** a leader without a house sees no house, so they can visit only when the owner leads.
- **Needs:** a server rebuild. Plane OT3-2526.
