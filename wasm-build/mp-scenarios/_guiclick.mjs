// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// CLICKS INSIDE THE ENGINE'S OWN WINDOWS, given in interface units from the middle of the picture (its windows and the main menu are centred).
// Since OT3-2956 (928142c8a, mwgui/webguiscale.hpp) the interface is drawn smaller in a picture with less than 640 x 550 CSS pixels, and the harness
// window is 640 x 360 (a picture of 640 x 273): a point given in pixels or as a share of the picture then misses. s2147 took a missed Exit for a broken one
// (65b8c54f, 2026-12-23). guiclick.test.ts holds the two numbers to the engine's.
export const GUI_MIN = { w: 640, h: 550 };
/** CSS pixels per interface unit in a picture of w x h CSS pixels. */
export const unitPx = (w, h) => Math.min(1, w / (GUI_MIN.w + 0.5), h / (GUI_MIN.h + 0.5));
/** The page point `dx`, `dy` units from the middle of `box` (the canvas: l, t, w, h in CSS pixels). */
export const pointAt = (box, dx, dy) => { const k = unitPx(box.w, box.h); return { x: box.l + box.w / 2 + dx * k, y: box.t + box.h / 2 + dy * k }; };

/** The main menu in the online game: Return, Options, Exit, 48 units each. The middle of Exit, and Yes of its question (measured in s174;
 *  both played at 640 x 273 on 65b8c54f, 12-23 20:45: the first click on each left the game). */
export const EXIT = [0, 48], EXIT_YES = [-29, 10.5];
/** The travel window is 500 x 250: a line of its list, tried from the top down, 5 units at a time (0 to 11). */
export const travelRow = (attempt) => [0, -125 + 40 + 5 * attempt];

const boxOf = async (c) => JSON.parse(await c.eval("(function(){ var r = document.getElementById('canvas').getBoundingClientRect(); return JSON.stringify({ l: r.left, t: r.top, w: r.width, h: r.height, W: innerWidth, H: innerHeight }); })()"));

/** A real click there. Says where, for the log. */
export async function clickGui(c, [dx, dy]) {
  const box = await boxOf(c), at = pointAt(box, dx, dy);
  await c.clickAt(at.x, at.y);
  return { x: Math.round(at.x), y: Math.round(at.y), picture: `${Math.round(box.w)}x${Math.round(box.h)}`, scale: Number(unitPx(box.w, box.h).toFixed(3)) };
}

/** A big dark window (Options) came over the menu: a place inside it and outside the menu and its question lost most of its light. uiMode does not tell: it
 *  stays MainMenu. In a room that is dark anyway nobody can say, and this says no. */
export const covered = (before, after) => before > 12 && after < before * 0.5;
/** Clicks Exit in the open main menu. Throws if that opened another window instead of the question. */
export async function clickExit(c, wait = 1_500) {
  const b = await boxOf(c), p = pointAt(b, -240, 60), k = unitPx(b.w, b.h);
  const light = async () => (await c.frameStats({ x: p.x / b.W, y: p.y / b.H, w: 90 * k / b.W, h: 150 * k / b.H })).meanLum;
  const before = await light(), at = await clickGui(c, EXIT);
  await new Promise((r) => setTimeout(r, wait));
  const after = await light();
  if (covered(before, after)) throw new Error(`nothing was tested: the click at ${JSON.stringify(at)} opened another window over the menu (light ${before.toFixed(0)} -> ${after.toFixed(0)})`);
  return { ...at, light: `${before.toFixed(0)} -> ${after.toFixed(0)}` };
}
