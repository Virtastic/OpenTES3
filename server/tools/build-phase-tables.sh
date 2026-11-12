#!/bin/sh
# Copyright (C) 2025-2026 Virtastic - https://virtastic.app
# SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
#
# OT3-14: the old name of tools/build-tables.sh (OT3-278 tables), which now builds EVERY table
# (phase tables, content-table.json, the stamp) from one content list. Kept as a thin alias for
# scripts and docs that still call it.
#   build-phase-tables.sh <Data Files dir> <out dir> [build-tables.sh options]
exec sh "$(dirname "$0")/build-tables.sh" "$@"
