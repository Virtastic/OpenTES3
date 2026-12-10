# Graphics performance budget (maintainer, 2026-12-01: "they have to pass the performance tests, don't bog people down")

A graphics feature may be ON BY DEFAULT for a tier only if the frame-time cost of all new features
together, measured with s989/s990 (frame p50 and p95 per view, same bake, the feature off against on,
Intel Arc A750 harness at the tier's resolution), stays within:
- high: +2.0 ms p50, +3.0 ms p95
- mid:  +1.0 ms p50, +1.5 ms p95
- low:  +0 (only zero-cost or cost-saving changes are on by default)
A feature over budget for a tier stays off by default on that tier; players can still opt in through
its setting or page switch. Each feature gets a per-tier default table and an s989/s990 entry that
records the cost.

---
**Source (pass 288).** This file is the in-repo copy of `~/opentes3-work/perf-budget.md` (identical rule text, 11
lines, 2026-12-01), and the one file every note cites for the per-tier frame budget. It is the gate rule.
`archive/budget-realism-per-tier-combined.md` is a different document: per-item cost *estimates* per tier and GPU
class, checked against live frames. It holds no gate numbers and does not contradict these. The hotfix 15 proof
(`~/opentes3-work/hotfix15-graphics-proof.txt` PASS line, `~/opentes3-work/gfx-proof-verdicts.md` rows 1-4) uses
exactly these numbers: per view, ON minus OFF, same bake, s989, Arc A750, both renderers.
