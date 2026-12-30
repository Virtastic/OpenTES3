#ifndef OPENMW_COMPONENTS_SETTINGS_CATEGORIES_MODELS_H
#define OPENMW_COMPONENTS_SETTINGS_CATEGORIES_MODELS_H

#include <components/settings/settingvalue.hpp>
#include <components/vfs/pathutil.hpp>

namespace Settings
{
    struct ModelsCategory : WithIndex
    {
        using WithIndex::WithIndex;

        SettingValue<bool> mLoadUnsupportedNifFiles{ mIndex, "Models", "load unsupported nif files" };
        SettingValue<bool> mMeshCleanup{ mIndex, "Models", "mesh cleanup" };
        SettingValue<bool> mTextureAtlas{ mIndex, "Models", "texture atlas" };
        SettingValue<bool> mMeshFixAlpha{ mIndex, "Models", "mesh fix alpha" };
        SettingValue<bool> mMeshFixCollision{ mIndex, "Models", "mesh fix collision" };
        SettingValue<bool> mMeshFixHair{ mIndex, "Models", "mesh fix hair" };
        SettingValue<bool> mMeshFallSpeed{ mIndex, "Models", "mesh fall speed" };
        SettingValue<bool> mMeshMergeNodes{ mIndex, "Models", "mesh merge nodes" };
        SettingValue<bool> mMeshRepair{ mIndex, "Models", "mesh repair" };
        SettingValue<bool> mMeshFoliageNormals{ mIndex, "Models", "mesh foliage normals" };
        SettingValue<bool> mMeshSmoothNormals{ mIndex, "Models", "mesh smooth normals" };
        SettingValue<bool> mMeshFaceNormals{ mIndex, "Models", "mesh face normals" };
        SettingValue<bool> mMeshRoundOutlines{ mIndex, "Models", "mesh round outlines" };
        SettingValue<bool> mWeaponCloseUp{ mIndex, "Models", "weapon close up" };
        SettingValue<VFS::Path::Normalized> mXbaseanim{ mIndex, "Models", "xbaseanim" };
        SettingValue<VFS::Path::Normalized> mBaseanim{ mIndex, "Models", "baseanim" };
        SettingValue<VFS::Path::Normalized> mXbaseanim1st{ mIndex, "Models", "xbaseanim1st" };
        SettingValue<VFS::Path::Normalized> mBaseanimkna{ mIndex, "Models", "baseanimkna" };
        SettingValue<VFS::Path::Normalized> mBaseanimkna1st{ mIndex, "Models", "baseanimkna1st" };
        SettingValue<VFS::Path::Normalized> mXbaseanimfemale{ mIndex, "Models", "xbaseanimfemale" };
        SettingValue<VFS::Path::Normalized> mBaseanimfemale{ mIndex, "Models", "baseanimfemale" };
        SettingValue<VFS::Path::Normalized> mBaseanimfemale1st{ mIndex, "Models", "baseanimfemale1st" };
        SettingValue<VFS::Path::Normalized> mWolfskin{ mIndex, "Models", "wolfskin" };
        SettingValue<VFS::Path::Normalized> mWolfskin1st{ mIndex, "Models", "wolfskin1st" };
        SettingValue<VFS::Path::Normalized> mXargonianswimkna{ mIndex, "Models", "xargonianswimkna" };
        SettingValue<VFS::Path::Normalized> mXbaseanimkf{ mIndex, "Models", "xbaseanimkf" };
        SettingValue<VFS::Path::Normalized> mXbaseanim1stkf{ mIndex, "Models", "xbaseanim1stkf" };
        SettingValue<VFS::Path::Normalized> mXbaseanimfemalekf{ mIndex, "Models", "xbaseanimfemalekf" };
        SettingValue<VFS::Path::Normalized> mXargonianswimknakf{ mIndex, "Models", "xargonianswimknakf" };
        SettingValue<VFS::Path::Normalized> mSkyatmosphere{ mIndex, "Models", "skyatmosphere" };
        SettingValue<VFS::Path::Normalized> mSkyclouds{ mIndex, "Models", "skyclouds" };
        SettingValue<VFS::Path::Normalized> mSkynight01{ mIndex, "Models", "skynight01" };
        SettingValue<VFS::Path::Normalized> mSkynight02{ mIndex, "Models", "skynight02" };
        SettingValue<VFS::Path::Normalized> mWeatherashcloud{ mIndex, "Models", "weatherashcloud" };
        SettingValue<VFS::Path::Normalized> mWeatherblightcloud{ mIndex, "Models", "weatherblightcloud" };
        SettingValue<VFS::Path::Normalized> mWeathersnow{ mIndex, "Models", "weathersnow" };
        SettingValue<VFS::Path::Normalized> mWeatherblizzard{ mIndex, "Models", "weatherblizzard" };
    };
}

#endif
