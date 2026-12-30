#include "phases.hpp"

#include <algorithm>
#include <array>
#include <functional>
#include <unordered_map>
#include <utility>

namespace
{
    constexpr int sBits = MWMP::PhaseMask::sBits;

    struct Interned
    {
        int mBit = 0;
        std::size_t mRefs = 0; // how many tagged refs list this key
    };

    struct Registry
    {
        std::unordered_map<std::string, Interned> mKeys;
        std::array<std::size_t, sBits> mBitUsers{}; // keys mapped to each bit
        std::unordered_map<ESM::RefNum, std::vector<std::string>> mRefs;
        std::unordered_map<ESM::RefNum, MWMP::PhaseMask> mMasks;
        std::size_t mMostKeys = 0; // since takeMostPhaseKeys was last asked
    };

    Registry& registry()
    {
        static Registry sRegistry;
        return sRegistry;
    }

    // OT3-562: variant body -> its original and the players whose fight it is.
    struct VariantEntry
    {
        ESM::RefNum mOriginal;
        std::vector<int> mPlayers;
    };

    std::unordered_map<ESM::RefNum, VariantEntry>& variantRegistry()
    {
        static std::unordered_map<ESM::RefNum, VariantEntry> sVariants;
        return sVariants;
    }

    int acquire(Registry& r, const std::string& key)
    {
        auto it = r.mKeys.find(key);
        if (it == r.mKeys.end())
        {
            int bit = -1;
            for (int i = 0; i < sBits; ++i)
                if (r.mBitUsers[i] == 0)
                {
                    bit = i;
                    break;
                }
            if (bit < 0) // full: share a bit (those two phases collide, as today)
                bit = static_cast<int>(std::hash<std::string>()(key) % sBits);
            ++r.mBitUsers[bit];
            it = r.mKeys.emplace(key, Interned{ bit, 0 }).first;
        }
        ++it->second.mRefs;
        return it->second.mBit;
    }

    void release(Registry& r, const std::string& key)
    {
        auto it = r.mKeys.find(key);
        if (it == r.mKeys.end())
            return;
        if (--it->second.mRefs == 0)
        {
            --r.mBitUsers[it->second.mBit];
            r.mKeys.erase(it);
        }
    }
}

namespace MWMP
{
    PhaseMask setRefPhases(ESM::RefNum ref, const std::vector<std::string>& keys)
    {
        Registry& r = registry();
        std::vector<std::string> sorted;
        for (const std::string& k : keys)
            if (!k.empty())
                sorted.push_back(k);
        std::sort(sorted.begin(), sorted.end());
        sorted.erase(std::unique(sorted.begin(), sorted.end()), sorted.end());

        // Acquire the new keys before releasing the old, so a key kept across the change keeps
        // its bit (a cached physics mask stays valid until it is refreshed).
        PhaseMask mask;
        for (const std::string& k : sorted)
            mask.set(acquire(r, k));
        if (auto old = r.mRefs.find(ref); old != r.mRefs.end())
        {
            for (const std::string& k : old->second)
                release(r, k);
            r.mRefs.erase(old);
            r.mMasks.erase(ref);
        }
        if (sorted.empty())
            return PhaseMask();
        r.mRefs.emplace(ref, std::move(sorted));
        r.mMasks.emplace(ref, mask);
        r.mMostKeys = std::max(r.mMostKeys, r.mKeys.size());
        return mask;
    }

    std::vector<std::string> refPhases(ESM::RefNum ref)
    {
        const Registry& r = registry();
        auto it = r.mRefs.find(ref);
        return it == r.mRefs.end() ? std::vector<std::string>() : it->second;
    }

    bool isGhostRef(ESM::RefNum ref)
    {
        static const std::string key("\0ghost", 6);
        const Registry& r = registry();
        const auto it = r.mRefs.find(ref);
        return it != r.mRefs.end() && std::binary_search(it->second.begin(), it->second.end(), key);
    }

    PhaseMask phaseMaskOf(ESM::RefNum ref)
    {
        const Registry& r = registry();
        if (r.mMasks.empty())
            return PhaseMask();
        auto it = r.mMasks.find(ref);
        return it == r.mMasks.end() ? PhaseMask() : it->second;
    }

    bool phasesMeet(ESM::RefNum a, ESM::RefNum b)
    {
        return phaseMasksMeet(phaseMaskOf(a), phaseMaskOf(b));
    }

    std::size_t phasedRefCount()
    {
        return registry().mRefs.size();
    }

    std::size_t takeMostPhaseKeys()
    {
        Registry& r = registry();
        return std::exchange(r.mMostKeys, r.mKeys.size());
    }

    void setVariantOf(ESM::RefNum variant, ESM::RefNum original, const std::vector<int>& players)
    {
        if (!variant.isSet() || !original.isSet() || variant == original)
            return;
        std::vector<int> list;
        for (int p : players)
            if (p > 0 && std::find(list.begin(), list.end(), p) == list.end())
                list.push_back(p);
        variantRegistry()[variant] = VariantEntry{ original, std::move(list) };
    }

    void forgetVariant(ESM::RefNum variant)
    {
        variantRegistry().erase(variant);
    }

    bool hasVariants()
    {
        return !variantRegistry().empty();
    }

    ESM::RefNum variantOriginal(ESM::RefNum ref)
    {
        const auto& v = variantRegistry();
        auto it = v.find(ref);
        return it == v.end() ? ESM::RefNum() : it->second.mOriginal;
    }

    ESM::RefNum variantForPlayer(ESM::RefNum original, int playerId)
    {
        if (playerId <= 0)
            return ESM::RefNum();
        for (const auto& [variant, entry] : variantRegistry())
            if (entry.mOriginal == original
                && std::find(entry.mPlayers.begin(), entry.mPlayers.end(), playerId) != entry.mPlayers.end())
                return variant;
        return ESM::RefNum();
    }

    std::vector<ESM::RefNum> variantsOf(ESM::RefNum original)
    {
        std::vector<ESM::RefNum> out;
        for (const auto& [variant, entry] : variantRegistry())
            if (entry.mOriginal == original)
                out.push_back(variant);
        std::sort(out.begin(), out.end());
        return out;
    }

    ESM::RefNum variantInPhaseOf(ESM::RefNum original, ESM::RefNum reader)
    {
        if (!reader.isSet() || !original.isSet() || variantRegistry().empty())
            return ESM::RefNum();
        const PhaseMask rm = phaseMaskOf(reader);
        const PhaseMask om = phaseMaskOf(original);
        // An untagged reader is in every phase, and an untagged original is seen by all of them:
        // the shared original. A reader whose phase still holds the original reads it too.
        if (phaseMasksMeet(rm, om))
            return ESM::RefNum();
        for (const auto& [variant, entry] : variantRegistry())
        {
            if (!(entry.mOriginal == original))
                continue;
            const PhaseMask vm = phaseMaskOf(variant);
            if (vm.intersects(rm))
                return variant;
        }
        return ESM::RefNum();
    }

    void clearPhases()
    {
        registry() = Registry();
        variantRegistry().clear();
    }
}
