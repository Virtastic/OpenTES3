# OT3-1063 standing instructions

The maintainer's and the coordinator's standing rules for the OT3-1063 defect log, kept word for
word and dated. Every agent on OT3-1063 reads this file first. New rules are added at the end with
their date; old ones are never rewritten.

## 2026-12-01: keep agents running; convert findings to tickets only when told

(Maintainer, posted on OT3-1063 at 2026-12-01 03:55 UTC as comment 0515ad23-fcd0-49dd-9b69-3af464eef21a, moved here.)

> Standing instruction from the maintainer (2026-12-01): keep agents running on this ticket continuously.
>
> When the maintainer says so (not before), convert every finding into its own Plane ticket:
>
> one ticket per entry in docs/sp-with-friends/INDEX.md, in the right module, with its priority, linked to its detail file and with parent OT3-1063;
>
> fixed findings carry their commit and go to Awaiting Bake/Sweep;
>
> open ones go to Ready or Backlog;
>
> "decision" ones are flagged for the maintainer.
>
> Then clear the notes off this ticket: hide or delete the finding comments, and archive the per-finding files under docs/sp-with-friends/archive/ with the INDEX pointing to the new tickets. After that, this ticket keeps logging new findings from a clean slate.

## 2026-12-01: notes only, one file per finding, every file attached (maintainer, via the coordinator)

- **Notes only, never tickets.** Findings stay as notes. Do NOT create Plane tickets yourself;
  notes become tickets only when the maintainer says so. Existing tickets you are given are fine
  to work on.
- **One file per finding:** docs/sp-with-friends/<nnn>-<slug>.md with where, what, how to
  reproduce, who is affected, severity, root cause, fix or proposed fix, and proof, plus the
  INDEX.md line.
- **Attach every md file to OT3-1063.** Plane needs public URLs for attachments, so for each file
  post ONE comment on OT3-1063 with the heading "📎 <filename>" and the full file content. Keep
  the filename-to-comment-id map in docs/sp-with-friends/.plane-comments.json, and UPDATE that
  comment in place when the file changes.
- **Fix at the root, with tests that fail on the old code.** One commit per fix,
  `CL (OT3-1063): ...` or the existing ticket's id. No Co-Authored-By lines. Never add HUD
  elements.
- **Tests and builds:** every test goes through `<worktree>/ci/capped.sh`, one file at a time. No
  harness and no docker builds: the coordinator bakes. No pushes. Never touch the VPS (read-only
  docker logs are fine).

## 2026-12-01: every comment on OT3-1063 is an md-file comment (maintainer, via the coordinator)

1. List all comments on OT3-1063.
2. Every comment that is NOT a "📎 <filename>" comment (summaries, status notes, the
   coordinator's notes, the maintainer's standing instructions) has its content moved into an md
   file under docs/sp-with-friends/. The maintainer's standing instructions and coordinator notes
   go into this STANDING-INSTRUCTIONS.md, exact rules kept, dated. Summaries go into the matching
   finding file, or into SESSION-LOG.md.
3. Each new or changed file is posted as its "📎 filename" comment (or the existing one updated in
   place), and recorded in .plane-comments.json.
4. Only after the content is safely in a file and posted is the converted non-md comment deleted.
5. From now on, never post a non-md comment on OT3-1063. Updates go into the files, and their 📎
   comments get updated.
