# 421: after a relog the journal's Topics tab reads "%PCRank" literally

- **Where:** `openmw/apps/openmw/mwmp/speakerdefines.hpp` and `speakerFacts` in
  `openmw/apps/openmw/mwdialogue/journalimp.cpp` (the Topics-tab entries rebuilt at login).
- **What:** the server keeps a topic entry as (topic, response, speaker's name) and the client writes
  its text again at each login, with nobody there to speak. OT3-1088 filled the escapes that name the
  speaker, but took `%PCRank` for one of the player's own. The engine reads it from the speaker: it is
  the player's rank in the *speaker's* faction (`InterpreterContext::getPCRank`), so with no speaker it
  threw and the escape stayed in the text.
- **Live:** 8 x "Failed to replace escape character, with the following error: no implicit reference",
  one per login of one character, 2026-12-20/21, right after "Joined". That this entry's escape is
  `%PCRank` is inferred (the log line carries no text): of the escapes that need the speaker it is the
  only one left unfilled.
- **What the player sees:** "Oh? Let me see these books, %PCRank." in the journal after any relog; the
  first time, in the session where the line was spoken, it reads right.
- **Reproduce:** speak to a faction member whose answer uses your rank (286 topic responses in the
  masters: Fighters Guild, Mages Guild, Legion, ...), relog, open the Topics tab.
- **Who:** every player in a faction. **Severity:** medium (no crash, broken text in the journal).
- **Fix:** the speaker's facts carry the player's rank in their faction (first rank for a non-member,
  as the engine answers) and the text pass fills it. A speaker with no faction reads "%", as single
  player does, instead of throwing; a speaker known only by name falls back to the response's own
  faction filter. The rank is the player's rank at login, not on the day of the conversation: the
  server does not store that (as for `%NextPCRank` since OT3-1088).
- **Proof:** `server/test/speakerdefines.test.ts` (host c++ on retail lines; failed first: no such
  fact), `journalspeaker.test.ts`: 5 pass; syntax gate ok, g++ and clang. The faction ranks are
  restored from the welcome record before JournalSync (read, not run). Needs an engine rebake.
  OT3-1828.
