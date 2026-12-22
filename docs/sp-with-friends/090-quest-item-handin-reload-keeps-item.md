# 090: a quest item handed in by dialogue came back after a reload within 2 s (OT3-1536)

- **Where:** `openmw/files/data/scripts/mp/identity.lua`, the acquisition pass (`identity.inventory`)
  and the early declaration of OT3-669 (`usedNow`).
- **What:** a topic's result script that takes a quest item (`RemoveItem`: Hasphat Antabolis's Dwemer
  puzzle box, a delivery, a ring handed back) usually gives a reward in the same frame (`AddItem`, gold)
  and writes a journal stage. The reward is an acquisition and goes out at once (`PlayerItemAcquired`),
  and the stage within a second. The item taken went out only with the 2 s `PlayerInventory` beat, because
  only used-up kinds (potions, books, ingredients, tools, gold since finding 040) declare a fall at once.
  Nothing is sent when the tab closes, so a reload, a closed tab or a dead socket inside that beat stored
  the reward and the stage over a pack that still held the quest item.
- **How to reproduce:** in Balmora, hand Hasphat the puzzle box and reload the page within 2 s. The box
  is back in the pack, the stage is done and the reward is kept. Hasphat no longer asks for the box, so it
  can be sold.
- **Who / severity (low):** anyone who reloads within 2 s of a hand-in. It duplicates a quest item, which
  can be worth a lot (Dwemer artifacts). It needs no friend, but it is a browser-only gap: vanilla saves
  nothing mid-dialogue.
- **Root cause:** a fall of any kind other than the used-up ones waited for the beat. In dialogue the
  player cannot drop, put or sell, so any fall there is a script's take.
- **Fix (unbaked, engine: client Lua):** a fall of any record while the UI mode is `Dialogue` sets
  `usedNow`, so the declaration goes out from the next acquisition pass (0.25 s), spaced by
  `USED_MIN_GAP`. Outside dialogue nothing changes: drops, puts and volleys still wait for the beat, so the
  declaration cannot overtake a put or drop op (findings 080/081).
- **Proof:** the Lua runner, 4185/0. The new "finding 090" checks fail on the old `identity.lua`: no
  declaration by 0.3 s after the hand-in. A misc fall outside dialogue still waits for the beat.
