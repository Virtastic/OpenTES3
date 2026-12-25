# 960: a friend's heal or buff lasted one frame

**Where:** `openmw/files/data/scripts/mp/avatar.lua` (`pvp.sweep`), on the sim peer. Plane OT3-2131.

**What a player sees.** A friend casts Heal Companion on you: the hit shows, and your health rises by a point at most
instead of 6 to 15. Great Heal Companion, a Restore Attribute, and any Water Breathing, Fortify, Shield or Levitate
made for a friend are gone before they do anything. Cures are not affected: they work in the moment they land.

**Who is affected:** everyone who heals or buffs another player, party or not, always. High.

**Cause.** A spell on another player is put on their body on the peer with the helper's body as its caster. Every frame
that body takes off whatever was cast by a player who may not hurt it, so that a refused blow's enchantment does not
burn on. It did not ask whether the spell was harm. Friends may not hurt each other, so their help was taken off too.
Only in a duel did the opponent's heal last.

**Evidence.** Heal Companion is Restore Health 6 to 15 for one second (Morrowind.esm). s144 (a helper heals a friend)
passed in all 60 logged runs, each time at 35 -> 37 after three to five casts: its bar was "more than one point".

**Fix.** Only a spell with a harmful effect is taken off. One that heals and burns counts as harm, and so does one whose
effects cannot be read.

**Proof.** Lua runner, "finding 960", the real avatar.lua: two of five checks failed first (the heal and the buffs were
taken off), 5191 of 5191 pass after. s144 now asks for one whole heal from one cast; it has not run since.

**Needs** a peer rebuild (the script runs on the peer) and the engine bake that carries the same scripts.
