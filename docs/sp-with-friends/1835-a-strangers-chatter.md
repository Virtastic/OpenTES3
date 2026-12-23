# 1835: one stranger could fill your chat with whispers, spoken lines and emotes

- **Where:** `server/src/core/chat.ts` (`deliverWhisper`, the near-by lines).
- **What:** the only limit was the connection's: five lines a second, without end. Channels that everybody hears have had their
  own limit since OT3-583; a whisper to one person, a line spoken beside them and an emote had none. The person's own chat
  (friends, party) scrolled away under it until they found Mute or Block.
- **Who is affected:** anybody, once their name can be read over their head. **Severity:** high.
- **Reproduce:** whisper 60 lines in a minute to a stranger; all 60 arrive.
- **Fix (OT3-3013):** a whisper to somebody who is no friend, shares no party or fellowship and has not whispered back in the last
  ten minutes: six, then one in 20 seconds, counted over all such people together. One answer lifts it. Spoken lines and
  emotes near by: 20 at once (a pasted paragraph), then one in two seconds. A refused line comes back into the field with the
  words the server already had for it. A block or a mute gives the sender the same answers as before, so neither is given away.
- **Not covered:** whispers between two layers of the world (switched off).
- **Proof:** `strangerlines1835.test.ts` (failed before the fix), `chattiers.test.ts`, `whisper.test.ts`. Not played.
- **Needs:** server rebuild only. The live build 8093645c has the fault.
