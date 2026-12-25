// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2070 (OT3-2239): round the island on the low tier, on WebGL2, and home again: the memory of the places left
// behind does not stay. Everything is in _grandtour.mjs. 10 minutes; MEASURE_TOUR_MIN=60 for the gate.
import { grandTour, TOUR_MIN } from './_grandtour.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const windowSize = '1920,1080';
export const timeoutMs = (TOUR_MIN + 30) * 60_000;
export default (ctx) => grandTour(ctx, 'webgl2');
