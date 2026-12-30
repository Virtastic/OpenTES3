// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1865: the engine's reader over a pack of wgsl-pack.mjs, for server/test/wgsl-pack1865.test.ts.
//   packcat <modules.pack> <out dir>  reads module names, writes the text of each to <out dir>/<name> and prints
//   "ok", "absent" or "damaged" per name; a pack refused as a whole prints "refused: <why>" and exits 3.
#include "../wg_shaderpack.hpp"

#include <fstream>
#include <iostream>
#include <iterator>

int main(int argc, char** argv)
{
    if (argc != 3)
        return 2;
    std::ifstream f(argv[1], std::ios::binary);
    omw::wg::shaderpack::ShaderPack pack;
    if (const std::string why = pack.load(std::string(std::istreambuf_iterator<char>(f), {})); !why.empty())
    {
        std::cout << "refused: " << why << "\n";
        return 3;
    }
    std::string text;
    for (std::string name; std::getline(std::cin, name);)
    {
        const auto r = pack.read(name, text);
        if (r == omw::wg::shaderpack::Read::Ok)
            std::ofstream(std::string(argv[2]) + "/" + name, std::ios::binary) << text;
        std::cout << (r == omw::wg::shaderpack::Read::Ok ? "ok" : r == omw::wg::shaderpack::Read::Absent ? "absent" : "damaged") << "\n";
    }
}
