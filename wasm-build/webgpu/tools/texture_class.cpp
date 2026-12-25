// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// OT3-1833: which textures get a generated normal map, answered by the engine's own code
// (GeneratedMaps::normalClassOf: materials.yaml's `normal:` field, else NormalGen::classify), for
// tools/nif-scan.mjs. Usage: texture_class <materials.yaml> < names; one VFS path a line, prints "1" (a map
// is generated from it) or "0" a line.
#include <components/resource/materials.hpp>
#include <components/resource/normalgen.hpp>

#include <fstream>
#include <iostream>
#include <iterator>
#include <string>

int main(int argc, char** argv)
{
    if (argc < 2)
        return 2;
    std::ifstream in(argv[1]);
    const std::string text((std::istreambuf_iterator<char>(in)), std::istreambuf_iterator<char>());
    const Resource::MaterialTable table = Resource::MaterialTable::parse(text);
    std::string path;
    while (std::getline(std::cin, path))
    {
        const auto cls = table.lookup(path).mNormal.value_or(Resource::NormalGen::classify(path));
        std::cout << (cls == Resource::NormalGen::MaterialClass::Off ? "0\n" : "1\n");
    }
    return 0;
}
