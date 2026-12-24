// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2467: WHAT THE LIVE VERSION OF 9 DECEMBER 2026 (8093645c) WROTE ITSELF. Its server code, with the tables of the retail files and
// test clients, went through the steps of movedpeople2467.test.ts for one player alone; these are the facts after each step, as they were stored.
import type { CellFacts } from '../src/phase/facts';

export const LIVE_RECORDS: Record<string, Record<string, CellFacts>[]> = {
  "Gidar Verothan": [
    { "-22,16": { "c:8290:2": { t: 'moved', cell: "-25,19", pos: [-200000, 161000, 1000], rot: [0, 0, 0] } } },
    { "-22,16": { "c:8290:2": { t: 'moved', cell: "-25,19", pos: [-200000, 161000, 1000], rot: [0, 0, 0] } }, "-25,19": { "c:8290:2": { t: 'moved', cell: "-25,19", pos: [-199611.578, 160405.984, 997.603], rot: [0, 0, 0] } } },
    { "-22,16": { "c:8290:2": { t: 'moved', cell: "-25,19", pos: [-200000, 161000, 1000], rot: [0, 0, 0] } }, "-25,19": { "c:8290:2": { t: 'moved', cell: "raven rock, gidar verothan's house", pos: [-195.465, -9.815, 137.121], rot: [0, 0, 0] } } },
  ],
  "Gamin Girith": [
    { "-22,16": { "c:8291:2": { t: 'moved', cell: "-25,20", pos: [-200000, 165000, 1000], rot: [0, 0, 0] } } },
    { "-22,16": { "c:8291:2": { t: 'moved', cell: "-25,20", pos: [-200000, 165000, 1000], rot: [0, 0, 0] } } },
    { "-22,16": { "c:8291:2": { t: 'moved', cell: "-25,20", pos: [-200000, 165000, 1000], rot: [0, 0, 0] } }, "-25,19": { "c:8291:2": { t: 'moved', cell: "raven rock, mine entrance", pos: [327.068, -25, 135.6], rot: [0, 0, 0] } } },
  ],
  "Sabinus Oranius": [
    { "-22,16": { "c:8292:2": { t: 'moved', cell: "-24,20", pos: [-196000, 165000, 1000], rot: [0, 0, 0] } } },
    { "-22,16": { "c:8292:2": { t: 'moved', cell: "-24,20", pos: [-196000, 165000, 1000], rot: [0, 0, 0] } } },
    { "-22,16": { "c:8292:2": { t: 'moved', cell: "-24,20", pos: [-196000, 165000, 1000], rot: [0, 0, 0] } }, "-25,19": { "c:8292:2": { t: 'moved', cell: "raven rock, sabinus oranius' house", pos: [-91.973, -66.313, 164.14], rot: [0, 0, 0] } } },
  ],
  "Apronia Alfena": [
    { "-27,21": { "c:9097:2": { t: 'moved', cell: "-25,19", pos: [-200100, 161100, 1000], rot: [0, 0, 0] } } },
    { "-27,21": { "c:9097:2": { t: 'moved', cell: "-25,19", pos: [-200100, 161100, 1000], rot: [0, 0, 0] } } },
  ],
  "Aldam Berendus": [
    { "raven rock, mine": { "c:11405:2": { t: 'enabled' } } },
    { "raven rock, mine": { "c:11405:2": { t: 'enabled' } } },
  ],
  "Unel Lloran": [
    { "raven rock, bar": { "c:33348:2": { t: 'enabled' } } },
  ],
  "Afer Flaccus, guard": [
    { "-25,19": { "c:29541:2": { t: 'enabled' } } },
    { "-25,19": { "c:29541:2": { t: 'enabled' } } },
    { "-25,19": { "c:29541:2": { t: 'enabled' } } },
  ],
  "Garnas Uvalen, guard": [
    { "-25,19": { "c:25964:2": { t: 'enabled' } } },
    { "-25,19": { "c:25964:2": { t: 'enabled' } } },
    { "-25,19": { "c:25964:2": { t: 'enabled' } } },
  ],
  "Gratian Caerellius, guard": [
    { "-25,19": { "c:25965:2": { t: 'enabled' } } },
    { "-25,19": { "c:25965:2": { t: 'enabled' } } },
  ],
  "Korst Wind-Eye": [
    { "skaal village, shaman's hut": { "c:11561:2": { t: 'moved', cell: "-20,23", pos: [-158513, 195175, 90], rot: [0, 0, 0] } } },
    { "-20,23": { "c:11561:2": { t: 'moved', cell: "-20,25", pos: [-159017, 212262, 2949], rot: [0, 0, 0] } }, "skaal village, shaman's hut": { "c:11561:2": { t: 'moved', cell: "-20,23", pos: [-158513, 195175, 90], rot: [0, 0, 0] } } },
  ],
  "Carnius Magius (Brodir Grove)": [
    { "fort frostmoth, imperial cult shrine": { "c:25972:2": { t: 'moved', cell: "-23,20", pos: [-182810.047, 170592.203, 999.986], rot: [0, 0, 0] } } },
    { "-23,20": { "c:25972:2": { t: 'moved', cell: "fort frostmoth, imperial cult shrine", pos: [3514.625, 4643.781, 16470.652], rot: [0, 0, 0] } }, "fort frostmoth, imperial cult shrine": { "c:25972:2": { t: 'moved', cell: "-23,20", pos: [-182810.047, 170592.203, 999.986], rot: [0, 0, 0] } } },
  ],
  "Carnius Magius (Hirstaang Forest)": [
    { "fort frostmoth, imperial cult shrine": { "c:25972:2": { t: 'moved', cell: "-27,21", pos: [-215704.859, 178240.875, 455.276], rot: [0, 0, 0] } } },
    { "-27,21": { "c:25972:2": { t: 'moved', cell: "fort frostmoth, imperial cult shrine", pos: [3514.625, 4643.781, 16470.652], rot: [0, 0, 0] } }, "fort frostmoth, imperial cult shrine": { "c:25972:2": { t: 'moved', cell: "-27,21", pos: [-215704.859, 178240.875, 455.276], rot: [0, 0, 0] } } },
  ],
  "Carnius Magius (Isinfier Plains)": [
    { "fort frostmoth, imperial cult shrine": { "c:25972:2": { t: 'moved', cell: "-19,20", pos: [-151707.906, 164880.609, 205.601], rot: [0, 0, 0] } } },
    { "-19,20": { "c:25972:2": { t: 'moved', cell: "fort frostmoth, imperial cult shrine", pos: [3514.625, 4643.781, 16470.652], rot: [0, 0, 0] } }, "fort frostmoth, imperial cult shrine": { "c:25972:2": { t: 'moved', cell: "-19,20", pos: [-151707.906, 164880.609, 205.601], rot: [0, 0, 0] } } },
  ],
  "Fons Beren": [
    { "mournhold, great bazaar": { "c:13785:1": { t: 'moved', cell: "mournhold, godsreach", pos: [700.13, -1140.73, 284.33], rot: [0, 0, 0] } } },
    { "mournhold, godsreach": { "c:13785:1": { t: 'moved', cell: "mournhold, great bazaar", pos: [2958.76, 581.12, 336.79], rot: [0, 0, 0] } }, "mournhold, great bazaar": { "c:13785:1": { t: 'moved', cell: "mournhold, godsreach", pos: [700.13, -1140.73, 284.33], rot: [0, 0, 0] } } },
  ],
  "Sunel Hlas": [
    { "mournhold, trader": { "c:13788:1": { t: 'moved', cell: "mournhold, godsreach", pos: [700.13, -1140.73, 284.33], rot: [0, 0, 0] } } },
    { "mournhold, godsreach": { "c:13788:1": { t: 'moved', cell: "mournhold, trader", pos: [5.56, 430.66, -306.69], rot: [0, 0, 0] } }, "mournhold, trader": { "c:13788:1": { t: 'moved', cell: "mournhold, godsreach", pos: [700.13, -1140.73, 284.33], rot: [0, 0, 0] } } },
  ],
  "Goval Ralen": [
    { "mournhold, temple courtyard": { "c:13787:1": { t: 'moved', cell: "mournhold, godsreach", pos: [700.13, -1140.73, 284.33], rot: [0, 0, 0] } } },
    { "mournhold, godsreach": { "c:13787:1": { t: 'moved', cell: "mournhold, temple courtyard", pos: [-3731.789, -1848.759, 248.15], rot: [0, 0, 0] } }, "mournhold, temple courtyard": { "c:13787:1": { t: 'moved', cell: "mournhold, godsreach", pos: [700.13, -1140.73, 284.33], rot: [0, 0, 0] } } },
  ],
  "Marena Gilnith (home)": [
    { "mournhold, great bazaar": { "c:13786:1": { t: 'moved', cell: "mournhold, godsreach", pos: [620.13, -1160.73, 284.33], rot: [0, 0, 0] } } },
    { "mournhold, godsreach": { "c:13786:1": { t: 'moved', cell: "mournhold, great bazaar", pos: [-3328.02, 280.33, 85.97], rot: [0, 0, 0] } }, "mournhold, great bazaar": { "c:13786:1": { t: 'moved', cell: "mournhold, godsreach", pos: [620.13, -1160.73, 284.33], rot: [0, 0, 0] } } },
  ],
  "Marena Gilnith (by the trader)": [
    { "mournhold, great bazaar": { "c:13786:1": { t: 'moved', cell: "mournhold, godsreach", pos: [620.13, -1160.73, 284.33], rot: [0, 0, 0] } } },
    { "mournhold, godsreach": { "c:13786:1": { t: 'moved', cell: "mournhold, trader", pos: [141.978, 343.881, -34.29], rot: [0, 0, 0] } }, "mournhold, great bazaar": { "c:13786:1": { t: 'moved', cell: "mournhold, godsreach", pos: [620.13, -1160.73, 284.33], rot: [0, 0, 0] } } },
    { "mournhold, godsreach": { "c:13786:1": { t: 'moved', cell: "mournhold, trader", pos: [141.978, 343.881, -34.29], rot: [0, 0, 0] } }, "mournhold, great bazaar": { "c:13786:1": { t: 'moved', cell: "mournhold, godsreach", pos: [620.13, -1160.73, 284.33], rot: [0, 0, 0] } }, "mournhold, trader": { "c:13786:1": { t: 'moved', cell: "mournhold, great bazaar", pos: [-3328.02, 280.33, 85.97], rot: [0, 0, 0] } } },
  ],
  "Karrod": [
    { "mournhold, royal palace throne room": { "c:21611:1": { t: 'moved', cell: "mournhold, the winged guar", pos: [-37.431, 180.252, 134.399], rot: [0, 0, 0] } } },
    { "mournhold, royal palace throne room": { "c:21611:1": { t: 'moved', cell: "mournhold, the winged guar", pos: [-37.431, 180.252, 134.399], rot: [0, 0, 0] } }, "mournhold, the winged guar": { "c:21611:1": { t: 'moved', cell: "mournhold, royal palace throne room", pos: [111.062, -76.603, -68.484], rot: [0, 0, 0] } } },
  ],
  "Mehra Milo": [
    { "vivec, library of vivec": { "c:294923:0": { t: 'moved', cell: "ministry of truth, holding cells", pos: [-680, -363, 88], rot: [0, 0, 0] } } },
    { "vivec, library of vivec": { "c:294923:0": { t: 'moved', cell: "ministry of truth, holding cells", pos: [-680, -363, 88], rot: [0, 0, 0] } }, "ministry of truth, holding cells": { "c:294923:0": { t: 'moved', cell: "holamayan monastery", pos: [1207, 372, -592], rot: [0, 0, 0] } } },
  ],
  "Garding": [
    { "vivec, st. olms haunted manor": { "c:241626:0": { t: 'moved', cell: "vivec, arena pit", pos: [1, 1, -325], rot: [0, 0, 0] } } },
    { "vivec, st. olms haunted manor": { "c:241626:0": { t: 'moved', cell: "vivec, arena pit", pos: [1, 1, -325], rot: [0, 0, 0] } }, "vivec, arena pit": { "c:241626:0": { t: 'moved', cell: "vivec, st. olms haunted manor", pos: [8090, 698, -500], rot: [0, 0, 0] } } },
  ],
  "Brallion": [
    { "17,4": { "c:359946:0": { t: 'moved', cell: "sadrith mora, fara's hole in the wall", pos: [80, 100, 140], rot: [0, 0, 0] } } },
    { "17,4": { "c:359946:0": { t: 'moved', cell: "sadrith mora, fara's hole in the wall", pos: [80, 100, 140], rot: [0, 0, 0] } }, "sadrith mora, fara's hole in the wall": { "c:359946:0": { t: 'moved', cell: "17,4", pos: [145980.75, 38996.141, 911.657], rot: [0, 0, 0] } } },
  ],
};
