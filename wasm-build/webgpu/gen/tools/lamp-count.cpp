// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// The counting half of lamp-count.mjs: the places come in on stdin, the grid as arguments. A host program, in no build.
#include "../gen_lights_cluster.hpp"
#include "../world_lights.hpp"

#include <array>
#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <iostream>
#include <sstream>

using namespace omw::gen;

namespace
{
    struct Point
    {
        double at[3];
        Sphere group;
    };
    struct Place
    {
        std::string name;
        std::vector<LightReach> lamps;
        std::vector<Point> points;
        std::vector<std::array<double, 3>> eyes;
    };

    void count(const Place& place, const CellGrid& grid)
    {
        const double f = 1 / std::tan(30 * 3.14159265358979 / 180); // 60 degrees high, 16:9
        double p[16] = { f * 9 / 16, 0, 0, 0, 0, f, 0, 0, 0, 0, -1.0001, -1, 0, 0, -2, 0 };
        double points = 0, listed = 0, longest = 0, offered = 0, reached = 0, lost = 0, few = 0, best = 0;
        std::uint32_t most = 0;
        std::vector<double> entries, took;
        LightChooser chooser;
        chooser.newFrame(place.lamps);
        std::vector<GpuGroupLights> lists(place.points.size());
        std::vector<std::uint32_t> touching(place.points.size());
        for (std::size_t i = 0; i < place.points.size(); ++i)
        {
            chooser.choose(i, place.points[i].group, kNone, lists[i]);
            for (const LightReach& l : place.lamps)
                touching[i] += touches(place.points[i].group, l.x, l.y, l.z, l.reach);
        }
        for (const auto& eye : place.eyes)
            for (int yaw = 0; yaw < 360; yaw += 45)
            {
                const double c = std::cos(yaw * 3.14159265358979 / 180), s = std::sin(yaw * 3.14159265358979 / 180);
                const auto see = [&](double x, double y, double z, float (&out)[3]) {
                    x -= eye[0], y -= eye[1], z -= eye[2];
                    out[0] = float(c * x + s * y), out[1] = float(z), out[2] = float(-(-s * x + c * y));
                };
                std::vector<GpuLight> lamps(place.lamps.size());
                for (std::size_t i = 0; i < lamps.size(); ++i)
                {
                    see(place.lamps[i].x, place.lamps[i].y, place.lamps[i].z, lamps[i].position);
                    lamps[i].radius = place.lamps[i].reach;
                }
                LampCells cells;
                double quickest = 1e9;
                for (int k = 0; k < 20; ++k)
                {
                    const auto t = std::chrono::steady_clock::now();
                    cells.build(p, lamps, place.lamps, grid);
                    quickest = std::min(quickest, std::chrono::duration<double, std::micro>(std::chrono::steady_clock::now() - t).count());
                }
                took.push_back(quickest);
                entries.push_back(cells.entries());
                best += cells.isWhole();
                for (std::size_t i = 0; i < place.points.size(); ++i)
                {
                    float q[3];
                    see(place.points[i].at[0], place.points[i].at[1], place.points[i].at[2], q);
                    const double depth = -q[2];
                    if (depth < 10 || depth > 8192 || std::abs(q[0] / depth * p[0]) > 1 || std::abs(q[1] / depth * p[5]) > 1)
                        continue;
                    std::uint32_t n = 0, near = 0;
                    cells.at(q[0], q[1], q[2], [&](std::uint32_t) { ++n; });
                    for (const GpuLight& l : lamps)
                        near += std::hypot(l.position[0] - q[0], l.position[1] - q[1], l.position[2] - q[2]) <= l.radius;
                    ++points;
                    listed += lists[i].count;
                    longest = std::max(longest, double(lists[i].count));
                    few += lists[i].count <= kFewLamps;
                    lost += touching[i] > lists[i].count;
                    offered += n;
                    most = std::max(most, n);
                    reached += near;
                }
            }
        std::sort(entries.begin(), entries.end());
        std::sort(took.begin(), took.end());
        const auto median = [](const std::vector<double>& v) { return v.empty() ? 0 : v[v.size() / 2]; };
        std::printf("%-36s lamps %3zu | a point: list %5.1f (most %2.0f), cell %4.2f (most %2u), reached by %4.2f | short lists %3.0f%%, lists that lost lamps %3.0f%% | "
                    "entries median %5.0f most %5.0f, KB %4.1f | us median %4.0f most %4.0f | one cell: %.0f of %zu\n",
            place.name.c_str(), place.lamps.size(), listed / points, longest, offered / points, most, reached / points, 100 * few / points, 100 * lost / points,
            median(entries), entries.empty() ? 0 : entries.back(), (64 + grid.columns * grid.rows * grid.slices * 4 + median(entries) * 2) / 1024, median(took),
            took.empty() ? 0 : took.back(), best, took.size());
    }
}

int main(int argc, char** argv)
{
    CellGrid grid;
    if (argc == 4)
        grid = { std::uint32_t(std::atoi(argv[1])), std::uint32_t(std::atoi(argv[2])), std::uint32_t(std::atoi(argv[3])) };
    std::printf("grid %u x %u x %u\n", grid.columns, grid.rows, grid.slices);
    std::vector<Place> places;
    for (std::string line; std::getline(std::cin, line);)
    {
        std::istringstream in(line);
        std::string what;
        in >> what;
        if (what == "place")
            places.push_back({ line.substr(6), {}, {}, {} });
        else if (what == "lamp")
        {
            LightReach l;
            in >> l.x >> l.y >> l.z >> l.reach;
            l.id = int(places.back().lamps.size());
            l.slot = l.id;
            if (l.slot < kMaxLights)
                places.back().lamps.push_back(l);
        }
        else if (what == "point")
        {
            Point p;
            in >> p.at[0] >> p.at[1] >> p.at[2] >> p.group.x >> p.group.y >> p.group.z >> p.group.r;
            places.back().points.push_back(p);
        }
        else if (what == "eye")
        {
            std::array<double, 3> e;
            in >> e[0] >> e[1] >> e[2];
            places.back().eyes.push_back(e);
        }
    }
    for (const Place& p : places)
        count(p, grid);
}
