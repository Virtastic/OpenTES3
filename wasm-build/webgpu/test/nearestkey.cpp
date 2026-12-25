// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// Finding 1354: the bridge's nearest-key choice over a whole fallback.idx, for server/test/webgpu-keyfallback.test.ts.
//   nearestkey <fallback.idx> <set>  reads lines "<vertex key>\t<fragment key>[\t<fragment hash to leave out>]" and
//   writes "<defines of the pair chosen>", or "-".
#include "../scene_logic.cpp"

#include <fstream>
#include <iostream>

int main(int argc, char** argv)
{
    if (argc != 3)
        return 2;
    std::ifstream f(argv[1]);
    std::stringstream all;
    all << f.rdbuf();
    const std::string text = all.str();
    const int set = std::atoi(argv[2]);
    OmwWgpu::FallbackIndex whole;
    whole.parse(text);
    for (std::string line; std::getline(std::cin, line);)
    {
        const std::size_t a = line.find('\t'), b = line.find('\t', a + 1);
        const std::string vert = line.substr(0, a), frag = line.substr(a + 1, b == std::string::npos ? b : b - a - 1);
        OmwWgpu::FallbackIndex part;
        if (b != std::string::npos)
        {
            const std::string without = "\t" + line.substr(b + 1) + "\t";
            std::string kept;
            std::istringstream lines(text);
            for (std::string l; std::getline(lines, l);)
                if (l.find(without) == std::string::npos)
                    kept += l + "\n";
            part.parse(kept);
        }
        const auto c = (b == std::string::npos ? whole : part).choose(vert, frag, set);
        std::cout << (c ? c->defines : "-") << "\n";
    }
}
