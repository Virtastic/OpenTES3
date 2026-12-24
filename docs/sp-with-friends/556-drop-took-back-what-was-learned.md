# 556: a dropped connection took back what the player had just learned, not what they paid

- **Where:** client Lua `identity.lua` (applyRecord, applyPhase2), `global.lua` (restoreTick).
- **What:** when a connection dies without closing, the client notices after 12 seconds. Until then the game goes on, an open conversation included; after that the page holds the controls. At the reconnect the client keeps its own pack, because it is newer than the server's copy. But it rebuilt the character sheet from the server's older record:
  - a skill point from a trainer, a skill book or practice was gone, the gold stayed spent;
  - a level-up was undone (the player could rest again for it);
  - a bought or self-made spell left the spellbook until the next login;
  - a disease cured by a potion or a temple came back, the potion or the gold stayed spent;
  - a new Mark was forgotten for the old one.
- **Reproduce:** pull the network cable, train a skill within 12 seconds, plug it in again.
- **Who:** anyone whose link dies silently (a Wi-Fi change, a router timeout) while they play. A server restart closes the link at once, so little can happen unseen there. A reloaded page is not affected by this fix: it only has the server's record.
- **Severity:** high when it hits (paid progress lost, nothing said). Not seen live: no such reconnect of a player in play in 13 days.
- **Fix:** a page that already held this character keeps its own skills, attributes, level, level progress, spells and Mark, and declares them again. The server judges that declaration by its usual checks. A spell the server gave meanwhile still arrives. The record is still used as it is after a reload, for a corpse, for a werewolf, and when the link dropped in the middle of a restore. A level-up's extra health is kept; the bars themselves come from the server as before.
- **Left:** worn equipment, the selected spell, quick keys, read skill books and used daily powers still came from the record: fixed in [598](598-reconnect-older-gear-and-keys.md). A staff change to a skill made while the player's link is down would be overwritten.
- **Proof:** Lua runner, "a reconnect in the same page keeps what was learned meanwhile": five checks failed first (skill 30 for 31, level 4 for 5, no bought spell, nothing declared). On the wire, a throwaway test resumed a session and declared a level-up, a skill point, a new spell and a cured disease: the server stored all four. In a browser: s1801 passed on `65b8c54f`, 24 December, 11:04 UTC: a skill point; a level-up, a spell and a cure are not in it. Engine rebake (client Lua). OT3-2023.
