#ifndef OPENMW_COMPONENTS_VFS_ASSETPACK_H
#define OPENMW_COMPONENTS_VFS_ASSETPACK_H

#include <array>
#include <cstddef>
#include <memory>
#include <string>
#include <string_view>
#include <utility>

#include "archive.hpp"
#include "filemap.hpp"
#include "pathutil.hpp"

namespace VFS
{
    /// OT3-3309 (web build): our repairs of the original's models (meshfixes/meshfixes.yaml) go by the original file's
    /// hash, and the asset pack brings its own copy of 262 of them. In most of those the fault is gone; these are the ones
    /// in which a player can still see it. They come from the original's archive, pack or not, and get our repair there.
    /// play/streamfs.js has the same list (OWN_MODELS), for what it fetches ahead.
    inline constexpr std::string_view sAssetPackName = "openmw-web-assets.bsa";
    inline constexpr std::array<std::string_view, 24> sNotFromAssetPack = {
        // see through from behind
        "meshes/i/in_hlaalu_hall_stairsl.nif",
        "meshes/i/in_hlaalu_hall_stairsr.nif",
        // textures drawn out into streaks
        "meshes/i/in_dae_hall_l_staircurve1.nif",
        "meshes/x/ex_dae_buttress_ruin_01.nif",
        "meshes/x/ex_dae_ruin_03.nif",
        "meshes/x/ex_dae_ruin_04_skew_01.nif",
        // a magenta cube under the bubbles
        "meshes/f/active_bubbles00.nif",
        // two faces in one place, which flicker
        "meshes/i/in_c_plain_r_cwin_rec_01.nif",
        "meshes/i/in_c_plain_r_cwin_rec_02.nif",
        "meshes/i/in_c_plain_r_cwin_rec_03.nif",
        "meshes/i/in_c_plain_r_cwin_rec_04.nif",
        "meshes/i/in_c_plain_r_cwin_tri_01.nif",
        "meshes/i/in_c_plain_r_cwin_tri_02.nif",
        "meshes/i/in_c_plain_r_swin_rec_01.nif",
        "meshes/i/in_c_plain_r_swin_tri_01.nif",
        "meshes/i/in_c_rich_r_cwin_tri_01.nif",
        "meshes/i/in_c_rich_r_cwin_tri_02.nif",
        "meshes/i/in_c_stair_rich_pend_01.nif",
        "meshes/i/in_c_stair_rich_pend_02.nif",
        "meshes/i/in_c_stair_thatch_pend_01.nif",
        "meshes/i/in_c_stair_thatch_pend_02.nif",
        "meshes/i/bm_colony_bar-inn01.nif",
        "meshes/i/bm_colony_playerhome01.nif",
        "meshes/i/bm_colony_sop02.nif",
    };

    /// The pack without them, as far as an archive before it has them. What comes after the pack (a mod, a loose file)
    /// goes over both, as ever.
    class AssetPackArchive final : public Archive
    {
    public:
        explicit AssetPackArchive(std::unique_ptr<Archive>&& pack)
            : mPack(std::move(pack))
        {
        }

        void listResources(FileMap& out) override
        {
            for (std::size_t i = 0; i < sNotFromAssetPack.size(); ++i)
            {
                const auto found = out.find(sNotFromAssetPack[i]);
                mEarlier[i] = found == out.end() ? nullptr : found->second;
            }
            mPack->listResources(out);
            for (std::size_t i = 0; i < sNotFromAssetPack.size(); ++i)
                if (mEarlier[i] != nullptr)
                    out.find(sNotFromAssetPack[i])->second = mEarlier[i];
        }

        bool contains(Path::NormalizedView file) const override
        {
            for (std::size_t i = 0; i < sNotFromAssetPack.size(); ++i)
                if (mEarlier[i] != nullptr && file.value() == sNotFromAssetPack[i])
                    return false;
            return mPack->contains(file);
        }

        std::string getDescription() const override { return mPack->getDescription(); }

    private:
        std::unique_ptr<Archive> mPack;
        std::array<File*, sNotFromAssetPack.size()> mEarlier{};
    };
}

#endif
