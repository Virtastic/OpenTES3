// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-295: the raw command line gains quoting; an unquoted line parses exactly as before.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { parseCommandLine, quoteArg } from '../src/core/cmdline';

const args = (line: string) => {
  const r = parseCommandLine(line);
  assert.ok(r.ok, `parse failed: ${line}`);
  return r.args;
};

test('unquoted lines parse exactly as split(/\\s+/) did', () => {
  for (const line of [
    'kick Bob spamming trade', '  unstick   bob#1   fell  through ', 'console Victim print("hi there")',
    'console Bob x=\'a b\' y\\z', 'facts Bob clear Balmora, Guild of Mages c:1:0 -- why not', 'ban Ra\'Virr 7d grief',
    'give Bob gold_001 5 Ñ prize', 'motd a"b"c',
  ]) {
    assert.deepEqual(args(line), line.trim().split(/\s+/), line);
  }
  assert.deepEqual(args(''), []);
  assert.deepEqual(args('   '), []);
});

test('a double quote at the start of a token groups words; \\" and \\\\ escape inside', () => {
  assert.deepEqual(args('unstick "Ra\'Virr Ñamo" fell through'), ['unstick', 'Ra\'Virr Ñamo', 'fell', 'through']);
  assert.deepEqual(args('rename "Jo \\"Q\\" Ëlle" Clean Name -- rude'), ['rename', 'Jo "Q" Ëlle', 'Clean', 'Name', '--', 'rude']);
  assert.deepEqual(args('x "a\\\\b" "c\\d"'), ['x', 'a\\b', 'c\\d'], 'only \\" and \\\\ are escapes');
  assert.deepEqual(args('x "" y'), ['x', '', 'y'], 'empty argument');
  assert.deepEqual(args('x "a b"c d'), ['x', 'a bc', 'd'], 'text after the closing quote continues the argument');
  assert.deepEqual(args('x "a b""c d"'), ['x', 'a bc d']);
  assert.deepEqual(args('x\t"tab\tkept"'), ['x', 'tab\tkept']);
});

test('an unterminated quote is an error, not a guess', () => {
  const r = parseCommandLine('unstick "Ra Virr fell');
  assert.equal(r.ok, false);
  srcMatch((r as { error: string }).error, /unterminated quote/);
  assert.equal(parseCommandLine('x "a\\"').ok, false, 'an escaped quote does not close');
});

test('quoteArg round-trips through the parser', () => {
  const tricky = ['plain', 'two words', 'Jo "Q" Ëlle', 'back\\slash', '"lead', '', 'a\\"b', 'tab\there'];
  const line = tricky.map(quoteArg).join(' ');
  assert.deepEqual(args(line), tricky);
  assert.equal(quoteArg('Bob'), 'Bob');
});
