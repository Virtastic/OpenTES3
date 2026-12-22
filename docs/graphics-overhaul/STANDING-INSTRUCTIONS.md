# OT3-1065 standing instructions (dated, exact rules)

Every instruction that governs this ticket, oldest first, with the rules kept word for word.
Instructions that came in as plain comments on OT3-1065 were moved here (and the comments
deleted) under the md-only rule at the end of this file. Times are UTC.

---

## 2026-12-01 03:56: standing instruction from the maintainer (was a comment on OT3-1065)

**Standing instruction from the maintainer (2026-12-01):** keep agents running on this ticket
continuously.

**When the maintainer says so** (not before), turn every note into a ticket:

- each improvement in docs/graphics-overhaul/*.md becomes its own Plane ticket, in Backlog, with
  its P0 to P3 priority, cost, risk and "how", linked to the note file, with parent OT3-1065;
- notes that already have a ticket get a comment on that ticket instead.

Then clear the notes off this ticket: hide or delete the summary comments, and archive the note
files under docs/graphics-overhaul/archive/ with the INDEX pointing to the new tickets. After
that, this ticket keeps collecting new notes from a clean slate.

---

## 2026-12-01: no tickets from notes (through the coordinator)

"Do NOT file any Plane tickets from your notes. Notes become tickets only when the maintainer
says so. Keep everything in docs/graphics-overhaul/ and in summary comments on OT3-1065."

Later narrowed by the md-only rule below: no summary comments, only 📎 file comments.

---

## 2026-12-01: every md note attached to OT3-1065 (through the coordinator)

"Every md note must be attached to OT3-1065. Plane can only upload attachments from a public
URL, and our repo is private, so do it with comments. For EACH file in docs/graphics-overhaul/,
post one comment on OT3-1065 that carries the file's full content (the heading '📎 <filename>'
then the markdown rendered as HTML, or inside <pre>). Keep a map of filename to comment id in
docs/graphics-overhaul/.plane-comments.json. When a file changes, UPDATE that same comment
instead of posting a new one."

---

## 2026-12-01: realism direction (through the coordinator)

"the graphics overhaul should also make the game look MORE REALISTIC, not only cleaner and
faster. Add a realism track to your notes and rank it in INDEX.md. Keep Morrowind's art
direction recognisable (its architecture, palette and mood), but push the rendering toward
modern realism: physically based lighting and materials (normal, specular and roughness maps;
the OpenMW auto-normal and specular workflow); HDR with a filmic tone map and eye adaptation;
SSAO or GTAO, and soft contact shadows; volumetric or aerial fog and god rays; realistic water
(reflections, refraction, foam at the shore, depth colour); better sky and clouds; grass and
groundcover density; higher-resolution textures, either upscaled by us with licence-clean tools
or from packs whose licences allow re-hosting; character skin and hair shading. For each, note
what the browser budget allows per tier, and what OpenMW upstream and community shader packs
(MOMW, Zesterer's volumetric shaders, Wareya's, MGE XE's look) already do that we can port, with
licences. Still notes only; no tickets."

---

## 2026-12-01: how-to direction (through the coordinator)

"one thing we want is graphics overhaul where possible and how-tos in that ticket."

Every note must end in a concrete HOW-TO: the exact files and shaders to change, the settings,
the steps in order, how to test it (which scenario and frames), and the cost per tier. The full
note, how-to included, goes on OT3-1065 as its "📎 filename" comment, updated in place. Aim for
the overhaul being executable straight from those how-tos.

---

## 2026-12-01 04:20: maintainer's goal restated (was a comment on OT3-1065)

**Maintainer, 2026-12-01:** the goal is a real graphics overhaul wherever possible, with the
how-tos in this ticket, and the game should also look more realistic. Each note carries a
concrete step-by-step how-to (files, shaders, settings, cost per tier, licences).

The realism track is added and ranked in INDEX.md:

- physically based lighting and materials (normal, specular and roughness);
- HDR with a filmic tone map and eye adaptation;
- SSAO or GTAO, and contact shadows;
- volumetric or aerial fog and god rays;
- realistic water;
- sky and clouds;
- groundcover density;
- higher-resolution textures, upscaled with clean licences or from packs that allow re-hosting;
- skin and hair shading.

Morrowind's art direction stays recognisable. Every note is mirrored here as a full-content
comment ("📎 filename"), updated in place.

---

## 2026-12-01: md-only rule (through the coordinator)

"every comment on the ticket must be an md-file comment ('📎 <filename>' plus the full file
content)."

Non-md comments are moved into files (standing instructions here, pass summaries into
SESSION-LOG.md), posted as 📎 comments, then deleted.

"From now on, never post a non-md comment on OT3-1065. Updates go into the files, and their 📎
comments get updated."

---

## 2026-12-01: "convert now" (the maintainer, through the coordinator)

"THE MAINTAINER SAYS CONVERT NOW. This is the trigger in STANDING-INSTRUCTIONS."

1. "Every improvement in docs/graphics-overhaul/*.md (each 'Improvement N' in each note, the
   realism track included) becomes its own Plane ticket: parent = OT3-1065; Backlog; its
   priority: P0=urgent, P1=high, P2=medium, P3=low; the name is the improvement's title; the
   description_html is the note's relevant content: the current state, the how-to, cost, risks,
   licensing (the repo is private, so the content goes into the ticket itself). DO NOT duplicate
   improvements that already have a ticket (OT3-1068 to 1075, OT3-1048, OT3-1049, OT3-1093,
   OT3-1094, OT3-1029 and others named in the notes): set their parent to OT3-1065 and append the
   how-to to that ticket's description instead."
2. "Move the note files to docs/graphics-overhaul/archive/. Make INDEX.md the ranked list ->
   ticket id. Commit."
3. "DELETE EVERY COMMENT on OT3-1065: all of them, the 📎 ones and the plain ones, the
   maintainer's instructions included (they stay in STANDING-INSTRUCTIONS.md)."
4. "Then post fresh: one 📎 STANDING-INSTRUCTIONS.md and one 📎 INDEX.md, and from now on a 📎
   comment per new note. Reset .plane-comments.json."
5. "Then continue the research (the realism track and the how-tos) as before."

After the conversion the ticket starts from a clean slate: new notes go in
docs/graphics-overhaul/ (not archive/), each with its own 📎 comment, and INDEX.md keeps the ranked
list of tickets plus any new notes.
