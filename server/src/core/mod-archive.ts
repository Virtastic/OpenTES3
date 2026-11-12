// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// Finding the game data inside a mod archive.
//
// THIS IS THE STEP EVERY OTHER TOOL HANDS TO A HUMAN. Nexus has no packaging standard for
// Morrowind: the data folder may be at the archive root, or under "00 Core", or under the mod's
// own name, and an archive routinely carries several — a core install, optional textures, a
// compatibility patch. Every guide says "find the folder with Meshes and Textures in it". So
// this does the finding, and where the answer is genuinely ambiguous it presents the options
// rather than guessing: installing the wrong variant produces a game that starts and then breaks
// somewhere far from here.
//
// Nothing is extracted. This reads the central directory's path list only.

// The detection itself is src/modlib/roots.ts, shared with the browser's mod manager (which
// runs it over a dropped folder or a zip listing). Re-exported here for the install path.
export { findDataFolders, slugify, type Candidate } from '../modlib';
