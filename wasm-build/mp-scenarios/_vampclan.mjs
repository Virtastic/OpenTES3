// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1039: A VAMPIRE CLAN'S FIRST CONTRACT FOR TWO PLAYERS. Shared by s1722 (Quarra), s1723 (Berne) and s1724 (Aundae),
// on _guildline.mjs. A clan has no faction to join: a member is a character whose PCVampire is 1, whose VampClan is the
// clan's number and who carries "Vampire <Clan> Specials" (the clan's leader speaks to nobody else, and the lair's
// vampires spare nobody else: mwmp/clanlair.hpp). s728 plays the infection, the three days and the cure; here the last
// step of that road is run at once, by the game's own script:
//   SEAM  Vampire_<Clan>_PC through mwscript: (VampireCheck starts it when the third day's sleeper wakes).
// Checked per character: turning A makes no vampire of B; the clan survives a relog and is in the stored record.
// Library, not a scenario (leading underscore). WRITTEN WITHOUT A RUN.
import { STEP, hasExpr, mirror, pick } from './_journey.mjs';
import { clearWindows } from './_dialogue.mjs';
import { MARKS, seam, stored } from './_trib.mjs';

export const CLANS = { aundae: 1, berne: 2, quarra: 3 };
export const SHOP = "seyda neen, arrille's tradehouse";
export const SHOP_CELL = { name: "Seyda Neen, Arrille's Tradehouse", interior: true, via: 'arrille', viaPos: [-257, -261, 135] };
export const START = { cell: SHOP_CELL.name, rec: 'arrille' };

const globalOf = async (c, name) => Number(pick(await mirror(c, 'globalVars'), name) ?? 0);

/** spec.prepare: make `c` a vampire of `clan` with the script the game itself ends the disease with. */
export const turnInto = (clan) => async (ctx, c) => {
  const was = await globalOf(c, 'pcvampire');
  if (was !== 0) throw new Error(`${c.name} is already a vampire (PCVampire ${was}) before its own turn: the other character's change reached it`);
  const script = `Vampire_${clan[0].toUpperCase()}${clan.slice(1)}_PC`;
  seam(ctx, c, `StartScript ${script} (the bite and the three days of the disease are s728's)`);
  await c.cmd(`mwscript:arrille:StartScript ${script}`);
  await c.waitFor(hasExpr('globalVars', 'pcvampire', 1), STEP, `${c.name}: PCVampire never became 1 (${script})`);
  await c.waitFor(hasExpr('globalVars', 'vampclan', CLANS[clan]), STEP, `${c.name}: VampClan never became ${CLANS[clan]} (${script})`);
  await clearWindows(ctx, c, `after ${script}`).catch(() => {});
};

/** spec.afterRelog: both characters are still of the clan, on their engine and in the stored record. */
export const stillOf = (clan) => async ({ ctx, a, b, f }) => {
  for (const [c, mark] of [[a, MARKS.a], [b, MARKS.b]]) {
    const live = [await globalOf(c, 'pcvampire'), await globalOf(c, 'vampclan')];
    if (live[0] !== 1 || live[1] !== CLANS[clan]) f.add(`${c.name} came back with PCVampire ${live[0]}, VampClan ${live[1]}, not a ${clan} vampire`);
    const d = await stored(ctx, mark);
    const kept = [Number(pick(d?.globals ?? {}, 'pcvampire') ?? 0), Number(pick(d?.globals ?? {}, 'vampclan') ?? 0)];
    if (kept[0] !== 1 || kept[1] !== CLANS[clan]) f.add(`${c.name}'s stored record holds PCVampire ${kept[0]}, VampClan ${kept[1]}`);
    const spells = (d?.spells ?? []).map((s) => String(s).toLowerCase());
    if (!spells.includes(`vampire ${clan} specials`)) f.add(`${c.name}'s stored spells lack "vampire ${clan} specials"`);
  }
};
