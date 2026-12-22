// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (finding 026): the post-processing technique lexer (openmw/components/fx/lexer.cpp)
// skipped comments only inside a shader body (jump()). Between and inside the other blocks a '/'
// was "unexpected token", so shaders/edgeaa.omwfx, which opens with the licence header, failed at
// "Line 1 Col 0" on every live client of release 3c ("Failed parsing technique 'edgeaa'") and the
// default game ran with no edge anti-aliasing (OT3-1068). These compile the real lexer on the host
// and walk every shipped technique the way Technique::parse does (a shader block's body through
// jump(), everything else token by token), plus comments in the places the parser meets them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const COMPONENTS = join(ROOT, 'openmw', 'components');
const LEXER = join(COMPONENTS, 'fx', 'lexer.cpp');
const SHADERS = [join(ROOT, 'openmw', 'files', 'data', 'shaders'), join(ROOT, 'fsroot', 'resources', 'vfs', 'shaders')];
const CXX = process.env.CXX || 'c++';
const haveCxx = spawnSync(CXX, ['--version'], { encoding: 'utf8' }).status === 0;
const opts = !existsSync(LEXER)
  ? { skip: 'openmw/ is not part of the server image' }
  : !haveCxx ? { skip: `no host C++ compiler (${CXX})` } : {};

// Technique::parse's walk: a shared/vertex/fragment/compute block's body is taken whole by
// jump(); every other token is scanned. Prints "OK <file>" or "ERR <file> <message>".
const DRIVER = `
#include "fx/lexer.hpp"
#include <cstdio>
#include <fstream>
#include <sstream>
#include <variant>
using namespace Fx::Lexer;
static void walk(const std::string& src)
{
    Lexer lx(src);
    for (Token t = lx.next(); !std::holds_alternative<Eof>(t); t = lx.next())
    {
        const bool shader = std::holds_alternative<Vertex>(t) || std::holds_alternative<Fragment>(t)
            || std::holds_alternative<Compute>(t);
        if (!shader && !std::holds_alternative<Shared>(t))
            continue;
        if (shader && !std::holds_alternative<Literal>(lx.next()))
            throw LexerException("shader block without a name");
        Token open = lx.next();
        if (std::holds_alternative<Open_Parenthesis>(open)) // a header: fragment name(target=...)
        {
            for (Token h = lx.next(); !std::holds_alternative<Close_Parenthesis>(h); h = lx.next())
                if (std::holds_alternative<Eof>(h))
                    throw LexerException("unterminated block header");
            open = lx.next();
        }
        if (!std::holds_alternative<Open_bracket>(open))
            throw LexerException("shader block without '{'");
        if (!lx.jump())
            throw LexerException("unterminated shader block");
        if (!std::holds_alternative<Close_bracket>(lx.next()))
            throw LexerException("shader block without '}'");
    }
}
int main(int argc, char** argv)
{
    int bad = 0;
    for (int i = 1; i < argc; ++i)
    {
        std::ifstream f(argv[i], std::ios::binary);
        std::stringstream ss;
        ss << f.rdbuf();
        try
        {
            walk(ss.str());
            std::printf("OK %s\\n", argv[i]);
        }
        catch (const std::exception& e)
        {
            ++bad;
            std::printf("ERR %s %s\\n", argv[i], e.what());
        }
    }
    return bad == 0 ? 0 : 1;
}
`;

let built: { dir: string; bin: string } | undefined;
function lexerBin(): string {
  if (built) return built.bin;
  const dir = mkdtempSync(join(tmpdir(), 'fxlexer-'));
  writeFileSync(join(dir, 'main.cpp'), DRIVER);
  const bin = join(dir, 'fxlexer');
  const cc = spawnSync(CXX, ['-std=c++20', '-I', COMPONENTS, '-I', join(ROOT, 'openmw'), join(dir, 'main.cpp'), LEXER, '-o', bin], { encoding: 'utf8' });
  assert.equal(cc.status, 0, `compile failed:\n${cc.stderr}`);
  built = { dir, bin };
  return bin;
}
function lex(files: string[]): { status: number | null; out: string } {
  const r = spawnSync(lexerBin(), files, { encoding: 'utf8' });
  return { status: r.status, out: r.stdout + r.stderr };
}
function lexText(name: string, text: string): string {
  lexerBin();
  const p = join(built!.dir, name);
  writeFileSync(p, text);
  return lex([p]).out.trim();
}

test.after(() => { if (built) rmSync(built.dir, { recursive: true, force: true }); });

test('finding 026: every shipped technique lexes as the engine walks it (edgeaa.omwfx opens with the licence header)', opts, () => {
  const files = SHADERS.filter((d) => existsSync(d))
    .flatMap((d) => readdirSync(d).filter((f) => f.endsWith('.omwfx')).map((f) => join(d, f)));
  assert.ok(files.some((f) => f.endsWith('edgeaa.omwfx')), 'edgeaa.omwfx is shipped');
  const r = lex(files);
  assert.equal(r.status, 0, r.out);
  assert.equal(r.out.trim().split('\n').filter((l) => l.startsWith('OK ')).length, files.length, r.out);
});

test('finding 026: line and block comments before, between and inside the blocks are skipped', opts, () => {
  const fx = [
    '// a header',
    '/* a block',
    '   over two lines */',
    'uniform_float uX { // after the brace',
    '    default = 1.0; /* inline */ step = 0.1;',
    '    // a whole line',
    '}',
    '/**/',
    'fragment main {',
    '    // inside the body (jump() already did these)',
    '    void main() { omw_FragColor = vec4(1.0 / 2.0); }',
    '}',
    'technique { passes = main; } // trailing, no newline at the end',
  ].join('\n');
  srcMatch(lexText('ok.omwfx', fx), /^OK /);
});

test('finding 026: a slash that is not a comment is still an error, and lines after a block comment count', opts, () => {
  srcMatch(lexText('slash.omwfx', 'uniform_float uX / {}'), /unexpected token <\/>/);
  srcMatch(lexText('unterminated.omwfx', 'uniform_float uX { /* never closed'), /unterminated comment/);
  // The error is on line 4: the three lines of the comment are counted.
  srcMatch(lexText('line.omwfx', '/* one\ntwo\nthree */\n@'), /Line 4 Col \d+\. unexpected token <@>/);
});
