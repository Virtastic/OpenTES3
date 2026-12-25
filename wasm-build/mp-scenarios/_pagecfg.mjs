// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// A SETTING OF THE ENGINE THE PAGE HAS NO SWITCH FOR, set for one client of one scenario. The page builds /settings.cfg and
// lays over it what StreamFS.engineOpts() makes of its address: this adds rows to that answer, before the page's own scripts
// run (launchClient's newDocScript). Nothing of the page is changed. Library, not a scenario (leading underscore).

/** Runs IN THE PAGE. `rows`: [[section, key, value], ...]. */
export function addRows(win, rows) {
  let fs;
  Object.defineProperty(win, 'StreamFS', { configurable: true, get: () => fs, set(v) {
    const own = v.engineOpts;
    v.engineOpts = (search) => [...own.call(v, search), ...rows];
    fs = v;
  } });
}
/** For launchClient(name, query, { newDocScript }). */
export const settingsScript = (rows) => `(${addRows})(window, ${JSON.stringify(rows)});`;

const READ = "(function(){try{var fs=(typeof FS!=='undefined')?FS:(window.Module&&Module.FS);return fs?fs.readFile('/settings.cfg',{encoding:'utf8'}):''}catch(e){return ''}})()";
/** The value the engine was given, or undefined. */
export async function settingOf(c, key) {
  const line = String(await c.eval(READ)).split('\n').find((l) => l.split('=')[0].trim().toLowerCase() === key.toLowerCase());
  return line?.slice(line.indexOf('=') + 1).trim();
}
