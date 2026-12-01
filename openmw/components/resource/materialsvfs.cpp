// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1181: the engine's one copy of materials/materials.yaml (materials.hpp). Kept apart from
// materials.cpp so the host test builds the parser without the VFS.
#include "materials.hpp"

#include <iterator>
#include <mutex>

#include <components/debug/debuglog.hpp>
#include <components/vfs/manager.hpp>
#include <components/vfs/pathutil.hpp>

namespace Resource
{
    const MaterialTable& sharedMaterials(const VFS::Manager* vfs)
    {
        static MaterialTable table = MaterialTable::parse("");
        static std::once_flag once;
        std::call_once(once, [vfs] {
            static constexpr const char* path = "materials/materials.yaml";
            const VFS::Path::NormalizedView view(path);
            if (vfs == nullptr || !vfs->exists(view))
            {
                Log(Debug::Info) << "Material table " << path << " absent: every texture shades as today";
                return;
            }
            try
            {
                Files::IStreamPtr stream = vfs->get(view);
                const std::string text((std::istreambuf_iterator<char>(*stream)), std::istreambuf_iterator<char>());
                table = MaterialTable::parse(text);
                Log(Debug::Info) << "Material table: " << table.classCount() << " classes, " << table.ruleCount()
                                 << " rules";
            }
            catch (const std::exception& e)
            {
                Log(Debug::Error) << "Material table " << path << " ignored: " << e.what();
                table = MaterialTable::parse("");
            }
        });
        return table;
    }
}
