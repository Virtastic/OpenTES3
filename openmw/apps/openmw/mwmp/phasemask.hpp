#ifndef OPENMW_MWMP_PHASEMASK_H
#define OPENMW_MWMP_PHASEMASK_H

#include <array>
#include <atomic>
#include <cstddef>
#include <cstdint>

namespace MWMP
{
    // OT3-1858 (finding 511): the phases an object is present in, one bit per phase key the sim
    // peer holds (phases.hpp). It was one 64-bit word, so one peer could tell at most 64
    // characters' worlds apart, and one peer runs the whole world. An empty mask is "untagged": it
    // meets everything.
    class PhaseMask
    {
    public:
        static constexpr std::size_t sWords = 4;
        static constexpr int sBits = static_cast<int>(sWords * 64);

        constexpr PhaseMask() = default;

        constexpr void set(int bit) { mWords[static_cast<std::size_t>(bit) / 64] |= std::uint64_t(1) << (bit % 64); }

        constexpr bool any() const
        {
            std::uint64_t all = 0;
            for (const std::uint64_t w : mWords)
                all |= w;
            return all != 0;
        }

        /** Do the two share a phase? False when either is empty. */
        constexpr bool intersects(const PhaseMask& other) const
        {
            std::uint64_t common = 0;
            for (std::size_t i = 0; i < sWords; ++i)
                common |= mWords[i] & other.mWords[i];
            return common != 0;
        }

        friend constexpr bool operator==(const PhaseMask& a, const PhaseMask& b)
        {
            for (std::size_t i = 0; i < sWords; ++i)
                if (a.mWords[i] != b.mWords[i])
                    return false;
            return true;
        }

        friend constexpr bool operator!=(const PhaseMask& a, const PhaseMask& b) { return !(a == b); }

    private:
        friend class AtomicPhaseMask;
        std::array<std::uint64_t, sWords> mWords{};
    };

    // The copy a physics object carries: set on the main thread, read by the physics workers with
    // no lock. The words are stored one by one, so a worker can read half a retag. It must never
    // read "no phase at all" from a tagged object (that meets everything): a retag stores the union
    // of old and new first, so for one contact test the object may be in both, and a reader that
    // still saw nothing (a whole retag between two of its loads) reads again. An untagged object,
    // which is every object of an unphased world, costs the reader one load, as before.
    class AtomicPhaseMask
    {
    public:
        void store(const PhaseMask& mask)
        {
            const PhaseMask old = words();
            if (!mask.any())
            {
                mTagged.store(false, std::memory_order_release);
                put(mask);
                return;
            }
            if (old.any())
            {
                PhaseMask both = old;
                for (std::size_t i = 0; i < PhaseMask::sWords; ++i)
                    both.mWords[i] |= mask.mWords[i];
                put(both);
            }
            put(mask);
            mTagged.store(true, std::memory_order_release);
        }

        bool any() const { return mTagged.load(std::memory_order_acquire); }

        PhaseMask load() const
        {
            PhaseMask res;
            for (int tries = 0; tries < 8 && any() && !res.any(); ++tries)
                res = words();
            return res;
        }

    private:
        PhaseMask words() const
        {
            PhaseMask res;
            for (std::size_t i = 0; i < PhaseMask::sWords; ++i)
                res.mWords[i] = mWords[i].load(std::memory_order_acquire);
            return res;
        }

        void put(const PhaseMask& mask)
        {
            for (std::size_t i = 0; i < PhaseMask::sWords; ++i)
                mWords[i].store(mask.mWords[i], std::memory_order_release);
        }

        std::array<std::atomic<std::uint64_t>, PhaseMask::sWords> mWords{};
        std::atomic<bool> mTagged{ false };
    };
}

#endif
