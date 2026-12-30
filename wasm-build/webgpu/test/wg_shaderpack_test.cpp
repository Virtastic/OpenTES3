// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1865: a module read from the pack is byte for byte the file that went in, or it is not handed out at all:
// every single byte of a small pack changed, and every length it can be cut to. (Against the real packer,
// wgsl-pack.mjs: server/test/wgsl-pack1865.test.ts.)

#include "../wg_shaderpack.hpp"
#include "check.hpp"

#include <map>
#include <string>
#include <vector>

using namespace omw::wg::shaderpack;

namespace
{
    std::string u32(std::uint32_t v)
    {
        std::string s;
        for (int i = 0; i < 4; ++i)
            s += static_cast<char>(v >> (8 * i) & 255);
        return s;
    }

    std::string varint(std::uint64_t v)
    {
        std::string s;
        for (; v > 127; v >>= 7)
            s += static_cast<char>((v & 127) | 128);
        return s + static_cast<char>(v);
    }

    std::string pack(const std::map<std::string, std::string>& files)
    {
        std::map<std::string, std::int64_t> numbers;
        std::string names = "\n", text, records;
        for (const auto& [name, body] : files)
        {
            names += name + "\n";
            std::string refs;
            std::int64_t next = 0;
            for (std::size_t from = 0;;)
            {
                const std::size_t to = body.find('\n', from);
                const std::string line = body.substr(from, to == std::string::npos ? to : to - from);
                const auto [it, fresh] = numbers.emplace(line, static_cast<std::int64_t>(numbers.size()));
                if (fresh)
                    text += line + "\n";
                const std::int64_t d = it->second - next;
                refs += varint(static_cast<std::uint64_t>(d >= 0 ? d * 2 : -d * 2 - 1));
                next = it->second + 1;
                if (to == std::string::npos)
                    break;
                from = to + 1;
            }
            Sums s;
            s.add(name + std::string(1, '\0') + body);
            records += varint(body.size()) + u32(s.a) + u32(s.b) + varint(refs.size()) + refs;
        }
        return std::string(kMagic) + u32(static_cast<std::uint32_t>(files.size())) + u32(static_cast<std::uint32_t>(numbers.size()))
            + u32(static_cast<std::uint32_t>(names.size())) + u32(static_cast<std::uint32_t>(text.size()))
            + u32(static_cast<std::uint32_t>(records.size())) + names + text + records;
    }

    // Each module is what it was, or missing or damaged and then empty. Returns how many are whole.
    std::size_t whole(const ShaderPack& p, const std::map<std::string, std::string>& files, bool& wrong)
    {
        std::size_t n = 0;
        for (const auto& [name, body] : files)
        {
            std::string out = "left over";
            if (p.read(name, out) == Read::Ok)
            {
                ++n;
                wrong = wrong || out != body;
            }
            else
                wrong = wrong || !out.empty();
        }
        return n;
    }
}

int main()
{
    std::map<std::string, std::string> files = {
        { "00aa.frag.wgsl", "fn a() {\n}\nfn b() {\n}\n\n\nlast\n" }, // the same line twice, empty lines
        { "00aa.frag.wgsl.reflect", "omw-wgsl-reflect 1\nstage fragment\n" },
        { "00bb.vert.clip.wgsl", "fn a() {\n}\nno newline at the end" },
        { "00bb.vert.wgsl", "fn b() {\n}\nfn a() {\n}\n" }, // the lines of another, in another order
        { "00cc.frag.wgsl", "" },
        { "00dd.frag.wgsl", "\n" },
        { "00ee.frag.wgsl", "one line" },
        { "00ff.frag.wgsl", std::string("\r\n\xc3\xa9\xff\0x\n", 8) },
    };
    std::string longer; // line numbers of more than one byte, forwards and back
    for (int i = 0; i < 300; ++i)
        longer += "let v" + std::to_string(i) + " = 1;\n";
    files["10aa.vert.wgsl"] = longer;
    files["10bb.vert.wgsl"] = "let v299 = 1;\nlet v0 = 1;\nlet v299 = 1;";

    ShaderPack p;
    std::string out = "x";
    CHECK(p.read("00aa.frag.wgsl", out) == Read::Absent && out.empty());
    const std::string good = pack(files);
    CHECK(p.load(good).empty());
    CHECK(p.modules() == files.size());
    CHECK(p.bytes() == good.size());
    bool wrong = false;
    CHECK(whole(p, files, wrong) == files.size());
    CHECK(!wrong);
    for (const char* name : { "", "00aa", "00aa.frag", "00aa.frag.wgs", "00aa.frag.wgsl.reflect2", "zz", "templates/compatibility/gui.frag.wgsl" })
        CHECK(p.read(name, out) == Read::Absent);

    // A bad file after a good one leaves nothing of the good one.
    CHECK(!p.load("nonsense").empty());
    CHECK(p.modules() == 0 && p.read("00aa.frag.wgsl", out) == Read::Absent);
    CHECK(!p.load("").empty());
    CHECK(p.load(pack({})).empty() && p.modules() == 0);

    std::size_t refused = 0, damaged = 0, unnoticed = 0;
    for (std::size_t i = 0; i < good.size(); ++i)
        for (const int by : { 1, 0x80, 0xff })
        {
            std::string bad = good;
            bad[i] = static_cast<char>(bad[i] ^ by);
            if (!p.load(bad).empty())
                ++refused;
            else if (whole(p, files, wrong) < files.size())
                ++damaged;
            else
                ++unnoticed;
        }
    CHECK(!wrong); // never another text than the one that went in
    CHECK(refused > 0 && damaged > 0);
    CHECK(unnoticed == 0);
    for (std::size_t n = 0; n < good.size(); ++n)
        if (p.load(good.substr(0, n)).empty())
            wrong = true;
    CHECK(!wrong);
    CHECK(!p.load(good + "x").empty());

    // Two names swapped: the texts belong to other shaders now.
    std::string swapped = good;
    const std::size_t a = swapped.find("\n00cc.") + 1, b = swapped.find("\n00dd.") + 1;
    swapped.replace(a, 4, "00c1");
    swapped.replace(b, 4, "00cc");
    CHECK(p.load(swapped).empty());
    CHECK(p.read("00cc.frag.wgsl", out) == Read::Damaged && out.empty());
    return CHECK_DONE();
}
