// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_MWMP_LEVELLEDPREFETCH_H
#define OPENMW_MWMP_LEVELLEDPREFETCH_H

// OT3-1089: WHAT A LEVELLED CREATURE REF CAN BECOME, pure (no engine headers), so the host
// compiler tests it (server/test/levelledprefetch.test.ts).
//
// The cell prefetch (Scene::collectCellFiles) names the models of a cell's refs before the cell
// is entered, so their chunks are in the store when the load reads them. A levelled creature ref
// has no model of its own: what stands there is rolled when the cell loads (on the sim peer, which
// spawns it, and then on every client as a puppet). Seyda Neen's 5x5 alone holds 132 such refs
// (rats, mudcrabs, slaughterfish, kwama foragers, cliff racers, nix-hounds, dreugh, netch...), so
// their meshes were never named: live 2026-12-01 03:38:17, stepping off the Imperial Prison Ship,
// the arrival read Morrowind.bsa@70MB (r/xrust rat, r/xslaughterfish) and @92MB (r/babelfish, the
// small slaughterfish) as blocking misses of 0.8 s each, both unnamed (pf=0).
//
// forEachLevelledLeaf walks a list into its sublists and calls `leaf` once for every record it can
// roll that is not itself a list, whatever its level (the roll's level is the peer's, not known
// here, and a list holds few distinct creatures). `children(id, visit)` returns false when `id` is
// not a list, else calls visit(child) for each entry and returns true. Cycles and depth are bounded.
#include <functional>
#include <set>

namespace MWMP
{
    constexpr int kLevelledPrefetchDepth = 4;

    template <class Id, class Children, class Leaf>
    void forEachLevelledLeaf(const Id& root, Children&& children, Leaf&& leaf, int maxDepth = kLevelledPrefetchDepth)
    {
        std::set<Id> seen;
        std::function<void(const Id&, int)> walk = [&](const Id& id, int depth) {
            if (!seen.insert(id).second)
                return;
            const bool isList = children(id, [&](const Id& child) {
                if (depth < maxDepth)
                    walk(child, depth + 1);
            });
            if (!isList && depth > 0)
                leaf(id);
        };
        walk(root, 0);
    }
}

#endif
