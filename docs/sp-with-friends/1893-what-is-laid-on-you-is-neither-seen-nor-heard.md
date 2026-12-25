# 1893: a spell that somebody lays on you made no light and no sound on your own screen

- **Where:** `global.lua` `MP_SelfActiveSpells`, `effectfx.lua`, `player.lua`, on the page.
- **What:** in the original every spell that lands flashes and sounds on the body it strikes. Online the simulator decides what lands on a player, and
  the page puts it on from a script, for which the engine shows nothing. An enemy's Paralyze or Drain by touch, the poison of a blade:
  only the small icon appeared. A friend's healing hand showed nothing at all: a Restore Health is left out there, since the bars
  carry it. The caster saw it, and so did (since finding 012) the others for a bolt.
- **Who:** everybody online, in every fight with somebody who casts, and every party with a healer. **Severity:** medium (looks and sounds only,
  but it is how one learns what is happening).
- **Fix (OT3-2990):** the page tells the player's script what landed, each effect once, before the bars' share is left out, and the script plays the
  original's own flash and sound. A bolt burst where it struck already; of those only what lasts is shown (a body on fire).
- **Kept:** it comes with the icon, up to a second after the touch. Whoever stands in a blast without being struck by the bolt itself hears nothing
  extra, as before.
- **Proof:** Lua runner, five "finding 1893" checks (failed before). Not played.
- **Needs:** engine rebake (client Lua). The live build 8093645c has the fault.
