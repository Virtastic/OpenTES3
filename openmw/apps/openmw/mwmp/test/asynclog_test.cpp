// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-3461, run by server/test/simlog3461.test.ts: the queue of components/debug/asynclog.hpp by itself.
#include <cstdio>
#include <vector>

#include <components/debug/asynclog.hpp>

using namespace std::chrono_literals;

int main()
{
    // Four threads, a small queue and a slow target: nothing lost, nothing twice, each thread's lines in order.
    std::string got;
    Debug::AsyncLog log(
        [&](const char* data, std::size_t size) {
            std::this_thread::sleep_for(100us);
            got.append(data, size);
        },
        1000);
    std::vector<std::thread> threads;
    for (int t = 0; t < 4; ++t)
        threads.emplace_back([&log, t] {
            for (int i = 0; i < 5000; ++i)
                log.push(std::to_string(t) + ' ' + std::to_string(i) + '\n');
        });
    for (std::thread& t : threads)
        t.join();
    std::printf("finished: %d\n", log.finish(20000));
    log.push("4 0\n"); // written at once from here on
    int next[5] = {}, bad = 0, lines = 0, thread = 0, number = 0, used = 0;
    for (const char* p = got.c_str(); std::sscanf(p, "%d %d\n%n", &thread, &number, &used) == 2; p += used, ++lines)
        bad += number != next[thread]++;
    std::printf("lines: %d, out of order: %d\n", lines, bad);

    // A target that never takes anything: push() does not wait while there is room, and nobody waits for it for ever.
    Debug::AsyncLog& stuck = *new Debug::AsyncLog([](const char*, std::size_t) { std::this_thread::sleep_for(1h); });
    const auto start = std::chrono::steady_clock::now();
    for (int i = 0; i < 1000; ++i)
        stuck.push("a line\n");
    std::printf("stuck, pushed at once: %d\n", std::chrono::steady_clock::now() - start < 500ms);
    std::printf("stuck, written: %d %d\n", stuck.drained(50), stuck.finish(50));
    std::fflush(stdout);
    std::_Exit(0);
}
