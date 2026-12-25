# 1415: after a long game, scripts forgot again what they had done

- **Where:** `server/src/phase/viewmirror.ts` `MAX_MEMBER_REPLAY`, `memberReplay`.
- **What:** since finding 1390 the login gives a new page what 186 scripts remember of this character, so that they do not start from
  zero. It stopped after 1,024 values. A character may keep 4,000 (`MAX_CHAR_MEMBER_VARS`). Past the bound:
  - whatever was filed last was left out, so the places visited last did their first scene again at each login;
  - what findings 117 and 130 bring back (Therdon at the smithy) had to share the same room and could fall out as well;
  - one object got part of its memory, a state its script never had.
- **Who:** a character who has seen about half of the places in question. The retail files have 723 such objects in 142 cells with 2,024 values.
  Nobody yet: finding 1390 is not live. **Severity:** medium.
- **Fix:** the bound is 4,096, more than a character can have.
- **What the login weighs with it:** 16 KB for a third of those cells, 47 KB if every value of all of them were filed (before compression). The
  page applies four cells a frame. The time that takes was not measured.
- **A character of the live build** has next to none of this memory: with script classes off that build filed the inn rooms (`pub_*`) and what
  changed within six seconds of a conversation. Nothing is sent for the rest, so such a script starts from zero once more, as at each login
  until now, and the page then files what it did, if it files that script at all. **With script classes off it files 10 of the 186.** The other
  176 repeat themselves at each login as they do today; with script classes on all 186 are watched and filed.
- **Proof:** "finding 1415" in `server/test/viewmirror.test.ts`: 128 of 500 cells came back before. The numbers come from a scan of the retail
  files. Read, not played: the page's side.
- **Needs:** a server rebuild. **Ticket:** OT3-2605.
