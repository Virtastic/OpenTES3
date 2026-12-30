// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#include "materials.hpp"

#include <algorithm>
#include <cctype>
#include <stdexcept>

#include <yaml-cpp/yaml.h>

namespace Resource
{
    namespace
    {
        std::string lower(std::string_view s)
        {
            std::string out(s);
            for (char& c : out)
                c = static_cast<char>(std::tolower(static_cast<unsigned char>(c)));
            return out;
        }

        std::optional<NormalGen::MaterialClass> normalClassOf(std::string_view name)
        {
            using C = NormalGen::MaterialClass;
            static const std::pair<std::string_view, C> names[] = { { "off", C::Off }, { "stone", C::Stone },
                { "wood", C::Wood }, { "terrain", C::Terrain }, { "plaster", C::Plaster }, { "metal", C::Metal },
                { "dwemer", C::Dwemer }, { "cloth", C::Cloth }, { "default", C::Default } };
            for (const auto& [n, c] : names)
                if (n == name)
                    return c;
            return std::nullopt;
        }

        float readUnit(const YAML::Node& node, const std::string& where)
        {
            const float v = node.as<float>();
            if (!(v >= 0.f && v <= 1.f))
                throw std::runtime_error(where + ": " + std::to_string(v) + " is outside 0..1");
            return v;
        }

        void readMaterial(const YAML::Node& n, Material& m, const std::string& where)
        {
            if (!n.IsMap())
                throw std::runtime_error(where + ": not a map");
            for (const auto& kv : n)
            {
                const std::string key = kv.first.as<std::string>();
                const YAML::Node& v = kv.second;
                if (key == "f0")
                {
                    if (v.IsSequence())
                    {
                        if (v.size() != 3)
                            throw std::runtime_error(where + ": f0 needs one value or three");
                        for (int i = 0; i < 3; ++i)
                            m.mF0[i] = readUnit(v[i], where + " f0");
                    }
                    else
                        m.mF0[0] = m.mF0[1] = m.mF0[2] = readUnit(v, where + " f0");
                }
                else if (key == "roughness")
                    m.mRoughness = readUnit(v, where + " roughness");
                else if (key == "metal")
                    m.mMetal = readUnit(v, where + " metal");
                else if (key == "painted")
                    m.mPainted = readUnit(v, where + " painted");
                else if (key == "wet")
                    m.mWet = v.as<bool>();
                else if (key == "glass")
                    m.mGlass = v.as<bool>();
                else if (key == "normal")
                {
                    const auto c = normalClassOf(lower(v.as<std::string>()));
                    if (!c)
                        throw std::runtime_error(where + ": unknown normal class " + v.as<std::string>());
                    m.mNormal = c;
                }
                else if (key == "see-through")
                    ; // OT3-1252 (G3), reserved: not read yet
                else
                    throw std::runtime_error(where + ": unknown field " + key);
            }
        }

        std::vector<std::string> readNames(const YAML::Node& n, const std::string& where)
        {
            std::vector<std::string> out;
            if (!n)
                return out;
            if (!n.IsSequence())
                throw std::runtime_error(where + ": not a list");
            for (std::size_t i = 0; i < n.size(); ++i)
                out.push_back(lower(n[i].as<std::string>()));
            return out;
        }
    }

    float effectiveRoughness(const Material& m, bool painted)
    {
        float r = m.mRoughness;
        if (m.mGrit)
            r = std::max(r, kGritRoughness);
        if (painted)
            r += 0.15f * (1.f - m.mPainted) / 0.65f;
        return std::clamp(r, 0.02f, 1.f);
    }

    bool MaterialTable::globMatch(std::string_view glob, std::string_view name)
    {
        // Iterative wildcard match with one backtrack point (the last '*').
        std::size_t g = 0, n = 0, star = std::string_view::npos, mark = 0;
        while (n < name.size())
        {
            if (g < glob.size() && glob[g] == '*')
            {
                star = g++;
                mark = n;
            }
            else if (g < glob.size() && glob[g] == name[n])
            {
                ++g;
                ++n;
            }
            else if (star != std::string_view::npos)
            {
                g = star + 1;
                n = ++mark;
            }
            else
                return false;
        }
        while (g < glob.size() && glob[g] == '*')
            ++g;
        return g == glob.size();
    }

    std::string MaterialTable::baseName(std::string_view path)
    {
        if (const auto slash = path.find_last_of("/\\"); slash != std::string_view::npos)
            path = path.substr(slash + 1);
        if (const auto dot = path.rfind('.'); dot != std::string_view::npos)
            path = path.substr(0, dot);
        return lower(path);
    }

    MaterialTable MaterialTable::parse(std::string_view yaml, bool agedIron)
    {
        MaterialTable t;
        t.mHash = 2166136261u; // FNV-1a
        for (const char c : yaml)
            t.mHash = (t.mHash ^ static_cast<unsigned char>(c)) * 16777619u;
        if (agedIron) // another table: the generated gloss maps carry its roughness
            t.mHash = (t.mHash ^ 1u) * 16777619u;
        t.mDefault.mWet = true; // built-in default: today's look, and it wets
        const YAML::Node root = YAML::Load(std::string(yaml));
        if (!root || root.IsNull())
            return t;
        if (const YAML::Node version = root["version"]; !version || version.as<int>() != 1)
            throw std::runtime_error("materials: version must be 1");

        if (const YAML::Node d = root["default"])
            readMaterial(d, t.mDefault, "default");
        t.mDefault.mClass = "default";

        if (const YAML::Node classes = root["classes"])
        {
            if (!classes.IsMap())
                throw std::runtime_error("materials: classes is not a map");
            for (const auto& kv : classes)
            {
                const std::string name = lower(kv.first.as<std::string>());
                Material m = t.mDefault; // a class inherits what it does not say
                m.mNormal.reset();
                readMaterial(kv.second, m, "class " + name);
                m.mClass = name;
                t.mClasses[name] = m;
            }
        }
        auto known = [&](const std::string& c, const std::string& where) {
            if (c != "default" && !t.mClasses.contains(c))
                throw std::runtime_error(where + ": unknown class " + c);
        };

        auto readRule = [&](const YAML::Node& r, const std::string& where) {
            if (!r["class"] || !r["match"])
                throw std::runtime_error(where + ": needs class and match");
            Rule rule{ lower(r["class"].as<std::string>()), readNames(r["match"], where + " match") };
            known(rule.mClass, where);
            if (rule.mGlobs.empty())
                throw std::runtime_error(where + ": empty match");
            return rule;
        };
        if (const YAML::Node aged = root["aged-iron"]) // OT3-3645: read and checked always, counted with the switch
        {
            Rule rule = readRule(aged, "aged-iron");
            if (agedIron)
                t.mRules.push_back(std::move(rule));
        }
        if (const YAML::Node rules = root["rules"])
        {
            if (!rules.IsSequence())
                throw std::runtime_error("materials: rules is not a list");
            for (std::size_t i = 0; i < rules.size(); ++i)
                t.mRules.push_back(readRule(rules[i], "rule " + std::to_string(i)));
        }
        t.mPaintedExcept = readNames(root["painted-except"], "painted-except");
        t.mGrit = readNames(root["grit"], "grit");
        for (std::string& name : readNames(root["grain"], "grain"))
            t.mGrain.insert(std::move(name));
        t.mLightJoints = readNames(root["light-joints"], "light-joints");

        if (const YAML::Node fb = root["fallback"])
        {
            if (!fb.IsMap())
                throw std::runtime_error("materials: fallback is not a map");
            for (const auto& kv : fb)
            {
                const std::string from = lower(kv.first.as<std::string>());
                const auto c = normalClassOf(from);
                if (!c)
                    throw std::runtime_error("fallback: unknown name class " + from);
                const std::string to = lower(kv.second.as<std::string>());
                known(to, "fallback " + from);
                t.mFallback[*c] = to;
            }
        }
        return t;
    }

    Material MaterialTable::lookup(std::string_view path) const
    {
        const std::string name = baseName(path);
        Material m;
        bool found = false;
        for (const Rule& r : mRules)
        {
            for (const std::string& g : r.mGlobs)
                if (globMatch(g, name))
                {
                    found = true;
                    break;
                }
            if (found)
            {
                const auto it = mClasses.find(r.mClass);
                m = it != mClasses.end() ? it->second : mDefault;
                m.mMatched = true;
                break;
            }
        }
        if (!found)
        {
            // The name heuristic of the generated normal maps (OT3-1157) as the fallback, so both
            // features agree on every name the curated rules leave out.
            std::string full = "textures/" + name + ".dds";
            const NormalGen::MaterialClass nc = NormalGen::classify(full);
            const auto fb = mFallback.find(nc);
            const auto it = fb != mFallback.end() ? mClasses.find(fb->second) : mClasses.end();
            m = it != mClasses.end() ? it->second : mDefault;
            m.mNormal = nc;
        }
        for (const std::string& g : mPaintedExcept)
            if (globMatch(g, name))
            {
                m.mPainted = 1.f;
                break;
            }
        for (const std::string& g : mLightJoints)
            if (globMatch(g, name))
            {
                m.mLightJoints = true;
                break;
            }
        if (m.mMetal > 0.f)
            for (const std::string& g : mGrit)
                if (globMatch(g, name))
                {
                    m.mGrit = true;
                    break;
                }
        return m;
    }
}
