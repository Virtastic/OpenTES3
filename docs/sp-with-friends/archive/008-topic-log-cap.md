# 008: The journal's Topics tab keeps only the last 2,000 responses across a relog

| | |
|---|---|
| Category | persistence (relog); UI (the journal) |
| Severity | low: a long game loses its oldest Topics-tab text after a relog. The topics stay known, and quests are not affected |
| Who | anyone, solo or with friends, past about 2,000 distinct topic responses heard. The retail masters hold 17,015 topic INFOs, and a thorough player who asks "background", "latest rumors" and "little secret" of every NPC gets there |
| Status | open (the fix needs JournalSync chunking first) |
| Ticket | OT3-1063 |

## Where

- `server/src/core/quests.ts` `topics()`: `doc.topicLog = log.slice(-MAX_TOPIC_LOG)`, where
  `MAX_TOPIC_LOG = 2000` (OT3-278 state F4).
- `sendJournalSync`: the whole log is replayed in **one** `JournalSync` frame, alongside the
  journal (`MAX_JOURNAL_LOG = 5000`), the quest map, the known topics and the faction reactions.

## What

In single player, the journal's Topics tab keeps every response ever heard. Here the server keeps
the newest 2,000 (topic, INFO) references. On a relog the oldest are not replayed, so the Topics
entries from the start of the game (the main quest's first leads, Seyda Neen and Balmora gossip)
are gone from the journal.

## Why it is capped

The JournalSync frame must stay under the LSER ceiling of 65,536 nodes (`proto/lser.ts`):
- a journal entry is about 12 nodes;
- a topic entry is about 8 nodes;
- a known topic is 2 nodes.

A vanilla completionist (about 2,500-3,000 journal entries, 1,500 topics, 2,000 topic entries and
700 quests) already reaches about 50,000-56,000 nodes. Raising `MAX_TOPIC_LOG` alone could push a
long game's sync past the ceiling. The decoder would then throw `NODES`, and the whole journal
would fail to arrive.

## Proposed fix

1. Chunk `JournalSync`, as `RecordsSync` is chunked: a head frame (quests, epoch, oseq), then log
   pages, with the client's `MP_JournalSync` merging pages until a final marker. The existing
   comment at `MAX_JOURNAL_LOG` already names this as owed.
2. Then raise `MAX_TOPIC_LOG` to cover the masters (about 8,000; under 600 KB on the doc).
3. Test: a doc with 5,000 journal entries, 4,000 topics and 8,000 topic entries syncs to a
   client, each frame under `LSER_MAX_NODES`.

Needs a peer rebuild and a client Lua change (an engine rebake).

## Proof

Read from the code. The INFO counts come from the retail masters (Morrowind, Tribunal and
Bloodmoon: 3,358 journal texts and 17,015 topic INFOs).
