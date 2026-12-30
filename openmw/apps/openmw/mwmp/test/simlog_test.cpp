// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-3461, run by server/test/simlog3461.test.ts: the engine's own logging and crash handler with a log file that does
// not take anything for a while (a FIFO nobody empties), as a slow disk. simlog_test <dir> <stall ms> run|exit|crash
#include <chrono>
#include <csignal>
#include <cstdlib>
#include <filesystem>
#include <fstream>
#include <string>
#include <thread>

#include <fcntl.h>
#include <sys/stat.h>
#include <unistd.h>

#include <components/debug/debugging.hpp>

using Clock = std::chrono::steady_clock;
static int stallMs;
static std::string dir, mode;

static double ms(Clock::duration d)
{
    return std::chrono::duration<double, std::milli>(d).count();
}

static int inner(int, char**)
{
    const std::string fifo = dir + "/simlog.log";
    if (mkfifo(fifo.c_str(), 0600) != 0)
        return 3;
    const int in = open(fifo.c_str(), O_RDONLY | O_NONBLOCK);
    fcntl(in, F_SETPIPE_SZ, 4096);
    fcntl(in, F_SETFL, 0);
    Debug::setupLogging(dir, "simlog");
    // The disk: takes nothing for stallMs, then everything.
    std::thread([in] {
        std::this_thread::sleep_for(std::chrono::milliseconds(stallMs));
        const int out = open((dir + "/arrived").c_str(), O_WRONLY | O_CREAT | O_TRUNC, 0600);
        char buf[65536];
        for (ssize_t n; (n = read(in, buf, sizeof buf)) > 0;)
            if (write(out, buf, static_cast<std::size_t>(n)) != n)
                break;
    }).detach();

    double worst = 0;
    const auto start = Clock::now();
    for (int i = 0; i < 400; ++i)
    {
        const auto t = Clock::now();
        Log(Debug::Info) << "[mp] line " << i << ' ' << std::string(100, 'x');
        worst = std::max(worst, ms(Clock::now() - t));
        std::this_thread::sleep_for(std::chrono::microseconds(500));
    }
    std::ofstream(dir + "/timing") << worst << ' ' << ms(Clock::now() - start) << '\n';
    Log(Debug::Info) << "[mp] last words";
    if (mode == "crash")
        std::raise(SIGSEGV);
    if (mode == "exit")
        std::exit(0);
    return 0;
}

int main(int argc, char** argv)
{
    if (argc == 4)
    {
        dir = argv[1];
        stallMs = std::atoi(argv[2]);
        mode = argv[3];
    }
    const int ret = Debug::wrapApplication(inner, argc, argv, "simlog");
    if (mode == "run")
        std::this_thread::sleep_for(std::chrono::milliseconds(100)); // the stand-in disk empties the FIFO
    return ret;
}
