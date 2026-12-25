#!/usr/bin/env python3
# Copyright (C) 2025-2026 Virtastic - https://virtastic.app
# SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
"""What must not leave with a push to the public repository (OT3-2127). Read-only.

    deploy/ops/scan-before-push.py 502cad277..HEAD
    deploy/ops/scan-before-push.py 502cad277..HEAD --live ovh-vps --data /opt/opentes3-mp/data

Reads every line and every commit message the range ADDS, also lines a later commit took out again: history is
pushed too. It looks for keys and tokens, addresses, e-mails, game files, databases, and files over 1 MB.
--live also reads the secrets, the player names and the player addresses of the running server (over ssh, through
sudo, into memory only) and looks for exactly those.

It never prints what it found, only the kind and the place, so its output can be kept. STOP lines end it with 1.
LOOK lines are for a person: open the place and judge. Nothing is written, here or on the server.
"""
import argparse, collections, ipaddress, re, subprocess, sys

STOP = {
    'private key': r'-----BEGIN [A-Z ]*PRIVATE KEY',
    'GitHub token': r'\b(gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})',
    'Google key or OAuth secret': r'\b(AIza[0-9A-Za-z_-]{30,}|GOCSPX-[0-9A-Za-z_-]{20,}|\d{8,}-[a-z0-9]{20,}\.apps\.googleusercontent\.com)',
    'Discord webhook or bot token': r'discord(app)?\.com/api/webhooks/\d+/|\b[MN][A-Za-z\d]{23}\.[\w-]{6}\.[\w-]{27}',
    'cloud or AI key': r'\b(AKIA[0-9A-Z]{16}|xox[abprs]-[0-9A-Za-z-]{10,}|sk-ant-[A-Za-z0-9_-]{20,}|sk-[A-Za-z0-9]{32,})',
    'signed token (JWT)': r'\beyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{15,}\.',
}
LOOK = {
    'secret-like assignment': r'(?i)\b(client_?secret|password|api_?token|api_?key|secret|invite_?code)["\']?\s*[:=]\s*["\'][^"\'\s$<{]{12,}["\']',
    'e-mail address': r'\b[A-Za-z0-9._%+-]+@(?!(?:[\w-]+\.)*(?:example\.(?:com|org|net)|users\.noreply\.github\.com))[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.(?:com|org|net|gr|io|dev|app|eu|me)\b',
}
GAME = re.compile(r'\.(esm|esp|ess|omwsave|bsa|nif|kf|bik|db|sqlite|pem|key|p12|env)$', re.I)
BIG = 1 << 20
IPV4 = re.compile(r'(?<![\d.])(\d{1,3}(?:\.\d{1,3}){3})(?![\d.])')
NAME_COLUMNS = {'logins': ['character'], 'chat_lines': ['name'], 'usernames': ['username'], 'accounts': ['name'],
                'characters': ['name']}

ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
ap.add_argument('range')
ap.add_argument('--repo', default='.')
ap.add_argument('--live', metavar='SSH_ALIAS')
ap.add_argument('--data', default='/opt/opentes3-mp/data')
a = ap.parse_args()


def git(*args, data=None):
    r = subprocess.run(['git', '-C', a.repo, *args], input=data, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    if r.returncode:
        sys.exit('git %s failed: %s' % (args[0], r.stderr.decode('utf8', 'replace').strip()[:200]))
    return r.stdout.decode('utf8', 'replace')


def added():
    """(place, text) of every added line and every commit message."""
    out, where, line, commit = [], None, 0, ''
    # -m --first-parent would miss what a merge itself wrote; -c shows only lines that differ from every parent.
    for l in git('log', '-p', '-c', '--no-color', '--format=%x00%h', '-U0', a.range).split('\n'):
        if l.startswith('\0'):
            commit = l[1:]
        elif l.startswith('+++ '):
            where = l[6:] if l.startswith('+++ b/') else l[4:]
        elif l.startswith('@@'):
            m = re.search(r'\+(\d+)', l)
            line = int(m[1]) if m else 0
        elif l.startswith('+'):
            out.append(('%s %s:%d' % (commit, where, line), l.lstrip('+')))
            line += 1
    for rec in git('log', '--format=%h%x01%B%x02', a.range).split('\x02'):
        if '\x01' in rec:
            h, body = rec.strip().split('\x01', 1)
            out.append((h + ' (commit message)', body))
    return out


stop, look = collections.defaultdict(list), collections.defaultdict(list)
lines = added()
for place, text in lines:
    for kind, rx in STOP.items():
        if re.search(rx, text):
            stop[kind].append(place)
    for kind, rx in LOOK.items():
        if re.search(rx, text):
            look[kind].append(place)
    for ip in IPV4.findall(text):
        try:
            if ipaddress.ip_address(ip).is_global:
                look['public address (or a version number)'].append(place)
        except ValueError:
            pass

objects = git('rev-list', '--objects', a.range)
sizes = git('cat-file', '--batch-check=%(objecttype) %(objectsize) %(rest)', data=objects.encode())
big = {}
for l in sizes.split('\n'):
    p = l.split(' ', 2)
    if len(p) == 3 and p[0] == 'blob':
        if GAME.search(p[2]):
            stop['game file, database or key file'].append(p[2])
        if int(p[1]) > BIG:
            big[p[2]] = max(big.get(p[2], 0), int(p[1]))
for f, n in big.items():
    look['file over 1 MB'].append('%s (%.1f MB)' % (f, n / BIG))

if a.live:
    def host(cmd, data=None):
        r = subprocess.run(['ssh', '-o', 'BatchMode=yes', a.live, cmd], input=data, text=True, stdout=subprocess.PIPE,
                           stderr=subprocess.DEVNULL)
        if r.returncode or not r.stdout:
            sys.exit('the live server could not be read (ssh or sudo): the comparison was NOT made')
        return r.stdout
    # 1. secrets, by key name: any place is a stop.
    cfg = host('sudo -n sh -c "cat %s/config.toml; cat %s/config.dashboard.toml 2>/dev/null || true"' % (a.data, a.data))
    n = 0
    for key, val in re.findall(r'(?m)^\s*(\w*(?:secret|password|token|invitecode|clientid|owners|webhook)\w*)\s*=\s*(.+)$', cfg, re.I):
        for s in re.findall(r'"([^"]{6,})"', val):
            n += 1
            stop['live value of ' + key] += [p for p, t in lines if s in t]
    # 2. players' names and addresses.
    got = host('sudo -n python3 -', r'''
import sqlite3, glob
want = %r
seen = set()
for p in glob.glob(%r + "/**/*.db", recursive=True):
    d = sqlite3.connect("file:%%s?mode=ro" %% p, uri=True)
    d.text_factory = lambda b: b.decode("utf8", "replace")
    for (t,) in d.execute("select name from sqlite_master where type='table'").fetchall():
        cols = [c[1] for c in d.execute('pragma table_info("%%s")' %% t)]
        for c in cols:
            if c in want.get(t, []) or c == "ip":
                for (v,) in d.execute('select distinct "%%s" from "%%s"' %% (c, t)):
                    if isinstance(v, str) and len(v) > 3:
                        seen.add(("ip" if c == "ip" else "name") + "\t" + v.replace("\n", " "))
print("end\t")
for x in seen: print(x)
''' % (NAME_COLUMNS, a.data))
    low = [(p, t.lower()) for p, t in lines]
    blob = '\n'.join(t for _, t in low)
    base = a.range.split('..')[0]
    names = 0
    for l in got.split('\n'):
        kind, _, v = l.partition('\t')
        v = v.strip().lower()
        if kind not in ('ip', 'name') or len(v) < 4:
            continue
        names += 1
        if v not in blob:
            continue
        rx = re.compile(r'(?<![a-z0-9])' + re.escape(v) + r'(?![a-z0-9])')
        at = [p for p, t in low if v in t and rx.search(t)]
        if kind == 'ip':
            stop['address of a player'] += at
        elif at:
            # A name that is an everyday word of the code ("control") says nothing.
            r = subprocess.run(['git', '-C', a.repo, 'grep', '-iwFc', '-e', v, base], stdout=subprocess.PIPE)
            old = sum(int(x.rsplit(':', 1)[1]) for x in r.stdout.decode('utf8', 'replace').split('\n') if ':' in x)
            (look['a player\'s name that is also a common word here'] if old > 20 else stop['name of a player']).extend(at)
    print('compared with the live server: %d secret values, %d names and addresses' % (n, names))

print('%s: %d added lines and messages read' % (a.range, len(lines)))
for label, found in (('STOP', stop), ('LOOK', look)):
    for kind, places in sorted(found.items()):
        if places:
            print('%s  %s: %d' % (label, kind, len(places)))
            for p in places[:12]:
                print('        ' + p)
            if len(places) > 12:
                print('        ... and %d more' % (len(places) - 12))
bad = sum(len(v) for v in stop.values())
print('result: %s' % ('%d places must go before a push' % bad if bad else 'nothing that forbids a push'))
sys.exit(1 if bad else 0)
