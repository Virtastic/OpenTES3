# 1793: a fellowship could be called "OpenTES3 Staff"

- **Where:** `server/src/core/social.ts` (`fellowshipName`), `server/src/core/accounts.ts` (`groupReadsAsStaff`).
- **What:** a handle or a character that reads as staff is refused (findings 657 and 1791). A fellowship's name was only checked for
  its letters and for foul words, and it stands on the invitation a stranger reads: "OpenTES3 Staff", "Moderators",
  "Game Masters". A Cyrillic letter in a Latin word made any name look like another.
- **Who is affected:** newcomers who trust the invitation. **Severity:** medium.
- **Fix:** such names answer "that name cannot be used" as before for foul ones. Narrower than for a person: "Staff of Magnus" and
  "Mod Squad" stay free. Names in Cyrillic or Greek are free, a word of mixed letters is not. A fellowship that has such a name
  keeps it.
- **Not covered:** words for staff in other languages.
- **Proof:** `server/test/lookalike1791.test.ts` "finding 1793" (failed before the fix). Not played.
- **Needs:** server rebuild only. The live server has the fault. OT3-2937.
