# 562: expelled from the guild without a word

- **Where:** `scripts/mp/global.lua` `MP_PlayerCrime`.
- **What the player sees:** you hit or kill a member of your own guild. In the original game a message says
  "You have been expelled from Fighters Guild". Online nothing was said: the player found out when the guild
  refused them, perhaps hours later.
- **Who:** anyone who attacks a guildmate, on purpose or by a stray blow that is reported. **Severity:** low.
- **Root cause:** assault and murder are judged on the sim peer, so the owner's client expels itself with
  `types.NPC.expel`, which is the engine's silent form (`expell(faction, false)`). Vanilla's `commitCrime` uses
  the form with the message. Theft and pickpocketing are judged on the client's own engine and did say it.
- **Fix:** the same words, from the game's own `sExpelledMessage` and the guild's name, in the game's own
  message box; once, and only for a guild the player is in.
- **Proof:** Lua runner, the `finding 562` checks run the real handler (3 failed first). Needs an engine
  rebake. Plane OT3-1939.
