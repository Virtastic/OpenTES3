// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-2513: host test of the generated maps' thread (openmw/components/resource/mapworker.cpp). Built and run
// by server/test/mapworker.test.ts. One line per check; the exit code is the number of failures.
#include <components/resource/mapworker.hpp>

#include <chrono>
#include <cmath>
#include <cstdio>
#include <map>
#include <thread>

using namespace Resource;

static int failures = 0;
static void check(bool ok, const char* name)
{
    std::printf("%s %s\n", ok ? "ok  " : "FAIL", name);
    failures += !ok;
}

static MapJob wall(int i, MapPixels pixels = MapPixels::Rgba)
{
    MapJob job;
    job.mName = "textures/w" + std::to_string(i) + ".dds";
    job.mPixels = pixels;
    job.mWidth = job.mHeight = 128;
    const int channels = pixels == MapPixels::Rgb || pixels == MapPixels::Bgr ? 3 : 4;
    job.mRowStep = 128 * channels + 4; // padded rows
    job.mBytes.assign(job.mRowStep * 128, 255);
    const int period = 8 + i % 5;
    for (int y = 0; y < 128; ++y)
        for (int x = 0; x < 128; ++x)
            for (int c = 0; c < 3; ++c)
                job.mBytes[y * job.mRowStep + x * channels + c] = static_cast<std::uint8_t>(120 + 60 * std::sin(x * 6.2832 / period));
    job.mOptions.mClass = NormalGen::MaterialClass::Stone;
    job.mOptions.mDownscale = 1;
    job.mOptions.mGloss = true;
    return job;
}

static bool same(const NormalGen::Result& a, const NormalGen::Result& b)
{
    if (a.mNormal.size() != b.mNormal.size() || a.mGloss.size() != b.mGloss.size())
        return false;
    for (std::size_t i = 0; i < a.mNormal.size(); ++i)
        if (a.mNormal[i].mData != b.mNormal[i].mData)
            return false;
    for (std::size_t i = 0; i < a.mGloss.size(); ++i)
        if (a.mGloss[i].mData != b.mGloss[i].mData)
            return false;
    return true;
}

int main()
{
    std::map<std::string, MapDone> got;
    {
        MapWorker worker;
        check(worker.inFlight() == 0, "nothing in flight at first");
        int sent = 0;
        // As the engine's frames do: at most four with the worker, collect, never wait.
        for (long frame = 0; got.size() < 40 && frame < 2000000; ++frame)
        {
            std::vector<MapDone> done;
            worker.collect(done);
            for (MapDone& d : done)
                got.emplace(d.mName, std::move(d));
            if (sent < 40 && worker.inFlight() < 4)
            {
                MapJob job = sent == 7 ? MapJob{} : wall(sent);
                if (sent == 7)
                    job.mName = "textures/w7.dds";
                if (worker.submit(job))
                    ++sent;
                else if (job.mName.empty())
                    check(false, "a refused job is untouched");
            }
            std::this_thread::sleep_for(std::chrono::microseconds(100));
        }
        check(worker.threaded(), "the maps are made on a thread");
        check(got.size() == 40 && worker.inFlight() == 0, "every job comes back once");
    }
    bool equal = true;
    for (int i = 0; i < 40; ++i)
        if (i != 7)
        {
            const MapDone& d = got["textures/w" + std::to_string(i) + ".dds"];
            equal = equal && d.mMade && same(d.mResult, runMapJob(wall(i)).mResult);
        }
    check(equal, "the thread's maps are the ones made in place");
    check(!got["textures/w7.dds"].mMade, "a job without bytes gives no map");
    check(same(runMapJob(wall(3, MapPixels::Rgb)).mResult, runMapJob(wall(3, MapPixels::Bgra)).mResult),
        "RGB and BGRA with padded rows read alike");
    MapJob old = wall(1);
    old.mOldRelief = true;
    check(runMapJob(old).mMade && !same(runMapJob(old).mResult, runMapJob(wall(1)).mResult), "?relief=old takes the other generator");
    MapJob cut = wall(1);
    cut.mBytes.resize(cut.mBytes.size() / 2);
    check(!runMapJob(cut).mMade, "half the bytes give no map, not a read past the end");
    MapJob dxt = wall(1);
    dxt.mPixels = MapPixels::Dxt5;
    dxt.mBytes.resize(100);
    check(!runMapJob(dxt).mMade, "a short DXT gives no map");
    {
        MapWorker worker;
        for (int i = 0; i < 3; ++i)
        {
            MapJob job = wall(i);
            worker.submit(job);
        }
    }
    check(true, "ending with jobs open does not wait or crash");
    std::this_thread::sleep_for(std::chrono::milliseconds(50));
    std::printf("%d failure(s)\n", failures);
    return failures;
}
