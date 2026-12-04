// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1538 (s1581): a peer-held NPC's own Invisibility and Light must reach both watchers' puppets
// (MagicEffects and the drawn alpha). The verdicts and the order of the steps, pinned without a browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = join(process.cwd(), '..');
const FILE = join(ROOT, 'wasm-build', 'mp-scenarios', 's1581-npc-own-fade-and-light.mjs');
const LUA = join(ROOT, 'openmw', 'files', 'data', 'scripts', 'mp', 'actors.lua');
const skip = existsSync(FILE) && existsSync(LUA) ? false : 'wasm-build/ is not in this build context';
type Row = Record<string, number | boolean | undefined> | null;
type Checks = Record<'before' | 'invis' | 'expired' | 'light', (r: Row) => string | null>;

test('s1581: the verdicts read the puppet state, not the relay', { skip }, async () => {
  const { CHECKS } = await import(pathToFileURL(FILE).href) as { CHECKS: Checks };
  assert.equal(CHECKS.before({ inv: 0, alpha: 1 }), null);
  srcMatch(String(CHECKS.invis(null)), /no row/);
  // The bug b756c7363 fixed: nothing in the NPC puppet's MagicEffects, drawn solid.
  srcMatch(String(CHECKS.invis({ inv: 0, alpha: 1 })), /never reached/);
  srcMatch(String(CHECKS.invis({ inv: 100 })), /no alpha/);
  srcMatch(String(CHECKS.invis({ inv: 100, alpha: 1 })), /not drawn faded/);
  assert.equal(CHECKS.invis({ inv: 100, alpha: 0.05 }), null);
  assert.equal(CHECKS.expired({ inv: 0, alpha: 1 }), null);
  srcMatch(String(CHECKS.expired({ inv: 0, alpha: 0.05 })), /stuck/);
  srcMatch(String(CHECKS.light({ light: 0 })), /never reached/);
  assert.equal(CHECKS.light({ light: 20 }), null);
});

test('s1581: both watchers are checked after each order, invisibility before light', { skip }, () => {
  const src = readFileSync(FILE, 'utf8');
  const body = src.slice(src.indexOf('export default async function run'));
  const oi = body.indexOf('order(ctx, a, SPELLS.invis)'), si = body.indexOf("see(ctx, c, 'invis'");
  const ol = body.indexOf('order(ctx, a, SPELLS.light)'), sl = body.indexOf("see(ctx, c, 'light'");
  assert.ok(oi > 0 && si > oi && ol > si && sl > ol, 'order, then both rows, for each spell');
  srcMatch(body, /for \(const c of \[a, b\]\) await see\(ctx, c, 'invis'/);
  srcMatch(src, /ExplodeSpell/);
});

test('s1581: the probe row carries light and the drawn alpha (test hooks only)', { skip }, () => {
  const lua = readFileSync(LUA, 'utf8');
  const hook = lua.slice(lua.indexOf('OT3-1453: what draws it see-through'), lua.indexOf('-- @testhook end', lua.indexOf('OT3-1453: what draws it see-through')));
  srcMatch(hook, /row\.light = /);
  srcMatch(hook, /mp\.testActorFade\(obj\)/);
  srcMatch(hook, /row\.alpha = /);
});

test('s1581 (proof 16cdd7c5): the order runs with [sharing] scriptClasses on and the class table applied', { skip }, async () => {
  const m = await import(pathToFileURL(FILE).href) as { serverRules?: string; serverEnv?: unknown };
  assert.match(String(m.serverRules ?? ''), /\[sharing\]\s*\nscriptClasses = true/);
  assert.equal(typeof m.serverEnv, 'function');
  const s = readFileSync(FILE, 'utf8');
  assert.ok(s.indexOf('waitClasses(c)') > 0 && s.indexOf('waitClasses(c)') < s.indexOf('await order(ctx, a'), 'both clients applied the class table before the first order');
});
