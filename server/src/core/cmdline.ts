// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-295: THE TEXT COMMAND LINE -> argument list. Used by the dashboard's raw command box
// (POST /admin/api/command {line}); the dashboard's forms send structured {cmd, args} and never
// come through here.
//
// Before this, a line was split on whitespace and quotes meant nothing, so `/unstick "Ra Virr"
// fell` targeted `"Ra`. The rules now:
//   - whitespace separates arguments, exactly as before; an unquoted token is taken literally,
//     backslashes and quotes inside it included (a /console script keeps its `print("x")`);
//   - a double quote at the START of a token opens a quoted argument that runs to the next
//     unescaped double quote, whitespace kept; inside it `\"` is a quote and `\\` a backslash
//     (any other backslash is kept as is); text straight after the closing quote continues the
//     same argument (`"a b"c` -> `a bc`);
//   - `""` is an empty argument;
//   - an unterminated quote is an error, never a guess.
// So every line that has no token starting with `"` parses exactly as `split(/\s+/)` did.

export type ParsedLine = { ok: true; args: string[] } | { ok: false; error: string };

const WS = /\s/;

export function parseCommandLine(line: string): ParsedLine {
  const args: string[] = [];
  let i = 0;
  const n = line.length;
  while (i < n) {
    while (i < n && WS.test(line[i]!)) i++;
    if (i >= n) break;
    let tok = '';
    if (line[i] === '"') {
      // Quoted runs; after each closing quote, more quoted runs or plain text may follow.
      while (i < n && !WS.test(line[i]!)) {
        if (line[i] === '"') {
          i++;
          let closed = false;
          while (i < n) {
            const c = line[i]!;
            if (c === '\\' && (line[i + 1] === '"' || line[i + 1] === '\\')) { tok += line[i + 1]; i += 2; continue; }
            if (c === '"') { closed = true; i++; break; }
            tok += c;
            i++;
          }
          if (!closed) return { ok: false, error: 'unterminated quote: close it with " (write \\" for a quote inside one)' };
        } else {
          tok += line[i];
          i++;
        }
      }
    } else {
      while (i < n && !WS.test(line[i]!)) { tok += line[i]; i++; }
    }
    args.push(tok);
  }
  return { ok: true, args };
}

/** The inverse, for showing a structured command as a line someone could paste (audit, help). */
export function quoteArg(s: string): string {
  return s === '' || WS.test(s) || s.startsWith('"') ? `"${s.replace(/[\\"]/g, (c) => `\\${c}`)}"` : s;
}
