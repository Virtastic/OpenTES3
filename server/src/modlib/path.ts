// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// Forward-slash path helpers for the shared mod module. No node:path: this file runs in the
// browser too, and every path it sees is an archive/VFS path, never an OS one.

/** Backslashes to slashes, duplicate and trailing slashes dropped, `.` segments removed.
 *  `..` is kept verbatim: resolving it is the caller's security decision, not a normalisation. */
export function normalisePath(p: string): string {
  return p.replace(/\\/g, '/').split('/').filter((s) => s !== '' && s !== '.').join('/');
}

/** Join segments with `/` and normalise. A leading slash on the first segment is kept. */
export function joinPath(...parts: string[]): string {
  const abs = parts.length > 0 && parts[0]!.startsWith('/');
  const out = normalisePath(parts.filter((s) => s !== '').join('/'));
  return abs ? `/${out}` : out;
}

/** Parent directory; '' for a top-level name. */
export const dirOf = (p: string): string => {
  const i = p.lastIndexOf('/');
  return i < 0 ? '' : p.slice(0, i);
};

/** Last segment. */
export const baseOf = (p: string): string => p.slice(p.lastIndexOf('/') + 1);

/** The key OpenMW's VFS looks a file up by: case-folded. The server's conflict report has
 *  always used plain toLowerCase() on the stored path, so this is exactly that. */
export const vfsKey = (p: string): string => p.toLowerCase();
