// Added by Virtastic (https://virtastic.app) for OpenTES3, 2026.
// See WASM_ADAPTATIONS.md at the repository root for details.
//
// OT3-745: a small coverage-guided fuzz driver for hosts without clang/libFuzzer. It links the
// same LLVMFuzzerTestOneInput as the libFuzzer build (fuzz_inbound.cpp) and takes its coverage
// from GCC's -fsanitize-coverage=trace-pc,trace-cmp on the instrumented files (fuzz_inbound.cpp,
// inbounddecode.cpp, components/lua/serialization.cpp; this file is NOT instrumented):
//   - trace-pc: an edge map (previous block xor this block, 64 Ki 8-bit counters, bucketed as
//     libFuzzer does), an input that reaches a new edge or bucket joins the corpus;
//   - trace-cmp: the operands of recent comparisons, which the mutator writes into inputs (the
//     frame types, sizes and tags the decoder compares against).
// It is built with ASan and UBSan; a sanitizer report, an abort (an ORACLE FAILED line) or a hang
// writes the input to <artifact_prefix>crash-<hash> (or timeout-<hash>) before the process dies.
//
// Usage (the flags mirror libFuzzer's so the README commands read the same):
//   mwmp_fuzz_gcc [-max_total_time=S] [-runs=N] [-seed=N] [-max_len=N] [-timeout=S]
//                 [-artifact_prefix=DIR/] [-print_every=S] CORPUS_DIR [SEED_DIR...]
//   mwmp_fuzz_gcc FILE...        replays files once (no fuzzing), as libFuzzer does
// New inputs are written to CORPUS_DIR; every directory is read at start.
// Build: host-gcc.sh in this directory.

#include <algorithm>
#include <atomic>
#include <chrono>
#include <csignal>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <filesystem>
#include <fstream>
#include <random>
#include <string>
#include <unistd.h>
#include <vector>

extern "C" int LLVMFuzzerTestOneInput(const uint8_t* data, size_t size);
extern "C" void __sanitizer_set_death_callback(void (*callback)(void));

namespace
{
    constexpr size_t sMapSize = 1 << 16;
    uint8_t sMap[sMapSize];
    uintptr_t sPrev = 0;

    // Comparison operands (trace-cmp): a small ring the mutator samples from.
    constexpr size_t sTorcSize = 512;
    struct CmpValue
    {
        uint64_t mValue;
        uint8_t mSize;
    };
    CmpValue sTorc[sTorcSize];
    size_t sTorcPos = 0;

    inline void noteCmp(uint64_t a, uint64_t b, uint8_t size)
    {
        if (a == b)
            return;
        sTorc[sTorcPos++ % sTorcSize] = { a, size };
        sTorc[sTorcPos++ % sTorcSize] = { b, size };
    }

    // The input being executed, for the death callback and the signal handlers.
    const std::string* sCurrent = nullptr;
    std::string sArtifactPrefix = "./";
    std::atomic<int64_t> sExecStartMs{ 0 };
    int sTimeoutS = 10;

    uint64_t fnv1a(const std::string& s)
    {
        uint64_t h = 1469598103934665603ULL;
        for (unsigned char c : s)
            h = (h ^ c) * 1099511628211ULL;
        return h;
    }

    std::string hexName(const std::string& s)
    {
        char buf[17];
        std::snprintf(buf, sizeof(buf), "%016llx", static_cast<unsigned long long>(fnv1a(s)));
        return buf;
    }

    // Async-signal-safe enough for a dying process: open/write/close only.
    void dumpCurrent(const char* kind)
    {
        if (!sCurrent)
            return;
        std::string path = sArtifactPrefix + kind + "-" + hexName(*sCurrent);
        FILE* f = std::fopen(path.c_str(), "wb");
        if (f)
        {
            std::fwrite(sCurrent->data(), 1, sCurrent->size(), f);
            std::fclose(f);
            std::fprintf(stderr, "mwmp_fuzz_gcc: input written to %s (%zu bytes)\n", path.c_str(), sCurrent->size());
        }
    }

    void onDeath()
    {
        dumpCurrent("crash");
    }

    void onAbort(int sig)
    {
        dumpCurrent("crash");
        std::signal(sig, SIG_DFL);
        std::raise(sig);
    }

    int64_t nowMs()
    {
        return std::chrono::duration_cast<std::chrono::milliseconds>(
            std::chrono::steady_clock::now().time_since_epoch())
            .count();
    }

    void onAlarm(int)
    {
        const int64_t start = sExecStartMs.load();
        if (start != 0 && nowMs() - start > int64_t(sTimeoutS) * 1000)
        {
            std::fprintf(stderr, "mwmp_fuzz_gcc: TIMEOUT: one input ran more than %d s\n", sTimeoutS);
            dumpCurrent("timeout");
            _exit(70);
        }
        alarm(1);
    }

    uint8_t bucket(uint8_t n)
    {
        if (n == 0)
            return 0;
        if (n <= 3)
            return n;
        if (n <= 7)
            return 4;
        if (n <= 15)
            return 5;
        if (n <= 31)
            return 6;
        if (n <= 127)
            return 7;
        return 8;
    }

    struct Fuzzer
    {
        std::vector<std::string> mCorpus;
        uint8_t mSeen[sMapSize] = {}; // per edge: bit mask of the buckets already seen
        size_t mEdges = 0;
        std::mt19937_64 mRng;
        size_t mMaxLen = 4096;
        std::string mOutDir;

        explicit Fuzzer(uint64_t seed)
            : mRng(seed)
        {
        }

        size_t rnd(size_t n) { return n ? static_cast<size_t>(mRng() % n) : 0; }

        // Runs one input; true when it reached a new edge or a new hit-count bucket.
        bool run(const std::string& input)
        {
            std::memset(sMap, 0, sizeof(sMap));
            sPrev = 0;
            sCurrent = &input;
            sExecStartMs.store(nowMs());
            LLVMFuzzerTestOneInput(reinterpret_cast<const uint8_t*>(input.data()), input.size());
            sExecStartMs.store(0);
            bool fresh = false;
            for (size_t i = 0; i < sMapSize; ++i)
            {
                if (!sMap[i])
                    continue;
                const uint8_t b = static_cast<uint8_t>(1u << (bucket(sMap[i]) - 1));
                if (!(mSeen[i] & b))
                {
                    if (!mSeen[i])
                        ++mEdges;
                    mSeen[i] |= b;
                    fresh = true;
                }
            }
            return fresh;
        }

        void keep(const std::string& input)
        {
            mCorpus.push_back(input);
            if (mOutDir.empty())
                return;
            std::ofstream(mOutDir + "/" + hexName(input), std::ios::binary) << input;
        }

        uint64_t interesting()
        {
            static const uint64_t values[] = { 0, 1, 2, 0x7f, 0x80, 0xff, 0x100, 0x7fff, 0x8000, 0xffff, 0x10000,
                0x7fffffff, 0x80000000, 0xffffffff, 0xfffffffe, 0x7ff8000000000000ULL /* NaN */,
                0x7ff0000000000000ULL /* +inf */, 0xfff0000000000000ULL, 0x8000000000000000ULL,
                0xffffffffffffffffULL, 0x3ff0000000000000ULL /* 1.0 */ };
            return values[rnd(sizeof(values) / sizeof(values[0]))];
        }

        void writeLE(std::string& s, size_t pos, uint64_t v, size_t width)
        {
            for (size_t i = 0; i < width && pos + i < s.size(); ++i)
                s[pos + i] = static_cast<char>((v >> (8 * i)) & 0xff);
        }

        void insertLE(std::string& s, size_t pos, uint64_t v, size_t width)
        {
            std::string bytes(width, '\0');
            writeLE(bytes, 0, v, width);
            s.insert(pos, bytes);
        }

        // An LSER token (components/lua/serialization.cpp): table start/end, a number, a short or
        // long string, a boolean, a vector, a RefNum ("o") in compact or full form.
        std::string lserToken()
        {
            std::string t;
            switch (rnd(10))
            {
                case 0:
                    t.push_back(0x03);
                    break;
                case 1:
                    t.push_back(0x04);
                    break;
                case 2:
                    t.push_back(0x00);
                    insertLE(t, 1, rnd(2) ? interesting() : mRng(), 8);
                    break;
                case 3:
                {
                    const size_t n = rnd(32);
                    t.push_back(static_cast<char>(0x20 | n));
                    t.append(n, 'a' + static_cast<char>(rnd(26)));
                    break;
                }
                case 4:
                    t.push_back(0x01);
                    insertLE(t, 1, rnd(2) ? interesting() : rnd(64), 4);
                    break;
                case 5:
                    t.push_back(0x02);
                    t.push_back(static_cast<char>(rnd(2)));
                    break;
                case 6:
                    t.push_back(static_cast<char>(0x10 + rnd(6)));
                    break;
                case 7:
                    t.push_back(static_cast<char>(0x80 | (8 << 3)));
                    t.push_back('o');
                    insertLE(t, 2, mRng(), 8);
                    break;
                case 8:
                    t.push_back(static_cast<char>(0x40 | rnd(64)));
                    insertLE(t, 1, rnd(2) ? interesting() : rnd(16), 4);
                    t.push_back('o');
                    break;
                default:
                    t.append(1 + rnd(8), 0x03);
                    break;
            }
            return t;
        }

        void mutateOnce(std::string& s)
        {
            const size_t n = s.size();
            switch (rnd(13))
            {
                case 0: // flip a bit
                    if (n)
                        s[rnd(n)] ^= static_cast<char>(1u << rnd(8));
                    break;
                case 1: // random byte
                    if (n)
                        s[rnd(n)] = static_cast<char>(mRng());
                    break;
                case 2: // insert random bytes
                {
                    const size_t k = 1 + rnd(8);
                    std::string bytes;
                    for (size_t i = 0; i < k; ++i)
                        bytes.push_back(static_cast<char>(mRng()));
                    s.insert(rnd(n + 1), bytes);
                    break;
                }
                case 3: // erase a range
                    if (n > 1)
                    {
                        const size_t pos = rnd(n);
                        s.erase(pos, 1 + rnd(std::min<size_t>(n - pos, 32)));
                    }
                    break;
                case 4: // duplicate a range
                    if (n)
                    {
                        const size_t pos = rnd(n);
                        const size_t len = 1 + rnd(std::min<size_t>(n - pos, 64));
                        s.insert(rnd(n + 1), s.substr(pos, len));
                    }
                    break;
                case 5: // overwrite with an interesting value
                    if (n)
                        writeLE(s, rnd(n), interesting(), size_t(1) << rnd(4));
                    break;
                case 6: // insert an interesting value
                    insertLE(s, rnd(n + 1), interesting(), size_t(1) << rnd(4));
                    break;
                case 7: // a comparison operand, overwritten or inserted
                case 8:
                {
                    const CmpValue c = sTorc[rnd(std::min(sTorcPos, sTorcSize))];
                    if (c.mSize == 0)
                        break;
                    if (rnd(2) && n)
                        writeLE(s, rnd(n), c.mValue, c.mSize);
                    else
                        insertLE(s, rnd(n + 1), c.mValue, c.mSize);
                    break;
                }
                case 9: // insert an LSER token
                case 10:
                    s.insert(std::max<size_t>(std::min<size_t>(n, 5), rnd(n + 1)), lserToken());
                    break;
                case 11: // splice with another corpus input
                    if (!mCorpus.empty())
                    {
                        const std::string& other = mCorpus[rnd(mCorpus.size())];
                        if (!other.empty())
                        {
                            const size_t cut = rnd(n + 1);
                            const size_t from = rnd(other.size());
                            s = s.substr(0, cut) + other.substr(from);
                        }
                    }
                    break;
                default: // add or subtract a small amount from a byte
                    if (n)
                        s[rnd(n)] += static_cast<char>(rnd(33)) - 16;
                    break;
            }
        }

        std::string mutate(const std::string& base)
        {
            std::string s = base;
            const size_t k = 1 + rnd(5);
            for (size_t i = 0; i < k; ++i)
                mutateOnce(s);
            if (s.size() > mMaxLen)
                s.resize(mMaxLen);
            return s;
        }
    };

    bool readFile(const std::filesystem::path& p, std::string& out)
    {
        std::ifstream in(p, std::ios::binary);
        if (!in)
            return false;
        out.assign(std::istreambuf_iterator<char>(in), std::istreambuf_iterator<char>());
        return true;
    }

    bool flag(const char* arg, const char* name, std::string& value)
    {
        const size_t len = std::strlen(name);
        if (std::strncmp(arg, name, len) != 0 || arg[len] != '=')
            return false;
        value = arg + len + 1;
        return true;
    }
}

extern "C"
{
    // GCC -fsanitize-coverage=trace-pc: called at every basic block of an instrumented file.
    void __sanitizer_cov_trace_pc()
    {
        const uintptr_t pc = reinterpret_cast<uintptr_t>(__builtin_return_address(0));
        const size_t idx = (pc ^ sPrev) & (sMapSize - 1);
        if (sMap[idx] != 255)
            ++sMap[idx];
        sPrev = pc >> 1;
    }

    // GCC -fsanitize-coverage=trace-cmp.
    void __sanitizer_cov_trace_cmp1(uint8_t a, uint8_t b) { noteCmp(a, b, 1); }
    void __sanitizer_cov_trace_cmp2(uint16_t a, uint16_t b) { noteCmp(a, b, 2); }
    void __sanitizer_cov_trace_cmp4(uint32_t a, uint32_t b) { noteCmp(a, b, 4); }
    void __sanitizer_cov_trace_cmp8(uint64_t a, uint64_t b) { noteCmp(a, b, 8); }
    void __sanitizer_cov_trace_const_cmp1(uint8_t a, uint8_t b) { noteCmp(a, b, 1); }
    void __sanitizer_cov_trace_const_cmp2(uint16_t a, uint16_t b) { noteCmp(a, b, 2); }
    void __sanitizer_cov_trace_const_cmp4(uint32_t a, uint32_t b) { noteCmp(a, b, 4); }
    void __sanitizer_cov_trace_const_cmp8(uint64_t a, uint64_t b) { noteCmp(a, b, 8); }
    void __sanitizer_cov_trace_cmpf(float, float) {}
    void __sanitizer_cov_trace_cmpd(double, double) {}
    void __sanitizer_cov_trace_switch(uint64_t value, uint64_t* cases)
    {
        // cases[0] = number of cases, cases[1] = operand width in bits, then the case values.
        const uint8_t size = static_cast<uint8_t>(std::max<uint64_t>(cases[1] / 8, 1));
        for (uint64_t i = 0; i < cases[0] && i < 16; ++i)
            noteCmp(value, cases[2 + i], size);
    }
}

int main(int argc, char** argv)
{
    std::string value;
    double maxTotalTime = 0;
    uint64_t runs = 0;
    uint64_t seed = static_cast<uint64_t>(std::chrono::steady_clock::now().time_since_epoch().count());
    double printEvery = 30;
    size_t maxLen = 4096;
    std::vector<std::string> paths;
    for (int i = 1; i < argc; ++i)
    {
        if (flag(argv[i], "-max_total_time", value))
            maxTotalTime = std::atof(value.c_str());
        else if (flag(argv[i], "-runs", value))
            runs = std::strtoull(value.c_str(), nullptr, 10);
        else if (flag(argv[i], "-seed", value))
            seed = std::strtoull(value.c_str(), nullptr, 10);
        else if (flag(argv[i], "-max_len", value))
            maxLen = std::strtoull(value.c_str(), nullptr, 10);
        else if (flag(argv[i], "-timeout", value))
            sTimeoutS = std::atoi(value.c_str());
        else if (flag(argv[i], "-artifact_prefix", value))
            sArtifactPrefix = value;
        else if (flag(argv[i], "-print_every", value))
            printEvery = std::atof(value.c_str());
        else if (argv[i][0] == '-')
        {
            std::fprintf(stderr, "mwmp_fuzz_gcc: unknown flag %s\n", argv[i]);
            return 2;
        }
        else
            paths.push_back(argv[i]);
    }
    if (paths.empty())
    {
        std::fprintf(stderr, "usage: %s [flags] CORPUS_DIR [SEED_DIR...] | FILE...\n", argv[0]);
        return 2;
    }

    __sanitizer_set_death_callback(onDeath);
    std::signal(SIGABRT, onAbort);
    std::signal(SIGALRM, onAlarm);
    alarm(1);

    // Files only: replay each once, as libFuzzer does with file arguments.
    if (std::none_of(paths.begin(), paths.end(), [](const std::string& p) { return std::filesystem::is_directory(p); }))
    {
        for (const std::string& p : paths)
        {
            std::string input;
            if (!readFile(p, input))
            {
                std::fprintf(stderr, "mwmp_fuzz_gcc: cannot read %s\n", p.c_str());
                return 2;
            }
            sCurrent = &input;
            sExecStartMs.store(nowMs());
            LLVMFuzzerTestOneInput(reinterpret_cast<const uint8_t*>(input.data()), input.size());
            sExecStartMs.store(0);
            sCurrent = nullptr;
        }
        std::printf("mwmp_fuzz_gcc: replayed %zu input(s), no finding\n", paths.size());
        return 0;
    }

    Fuzzer fz(seed);
    fz.mMaxLen = maxLen;
    fz.mOutDir = paths[0];
    std::filesystem::create_directories(fz.mOutDir);

    // Load every directory; each input runs once (the corpus keeps those that add coverage).
    size_t loaded = 0;
    for (const std::string& dir : paths)
    {
        if (!std::filesystem::is_directory(dir))
            continue;
        std::vector<std::filesystem::path> files;
        for (const auto& e : std::filesystem::directory_iterator(dir))
            if (e.is_regular_file())
                files.push_back(e.path());
        std::sort(files.begin(), files.end());
        for (const auto& f : files)
        {
            std::string input;
            if (!readFile(f, input))
                continue;
            ++loaded;
            if (fz.run(input) || fz.mCorpus.empty())
                fz.mCorpus.push_back(input); // already on disk: not written again
        }
    }
    if (fz.mCorpus.empty())
        fz.mCorpus.push_back(std::string(5, '\0'));
    std::printf("mwmp_fuzz_gcc: seed %llu, loaded %zu input(s), corpus %zu, edges %zu\n",
        static_cast<unsigned long long>(seed), loaded, fz.mCorpus.size(), fz.mEdges);
    std::fflush(stdout);

    const auto start = std::chrono::steady_clock::now();
    auto lastPrint = start;
    uint64_t execs = 0;
    for (;;)
    {
        const auto now = std::chrono::steady_clock::now();
        const double elapsed = std::chrono::duration<double>(now - start).count();
        if ((maxTotalTime > 0 && elapsed >= maxTotalTime) || (runs > 0 && execs >= runs))
            break;
        if (std::chrono::duration<double>(now - lastPrint).count() >= printEvery)
        {
            lastPrint = now;
            std::printf("#%llu\t%.0fs\tcov: %zu\tcorp: %zu\texec/s: %.0f\n", static_cast<unsigned long long>(execs),
                elapsed, fz.mEdges, fz.mCorpus.size(), execs / std::max(elapsed, 1e-9));
            std::fflush(stdout);
        }
        // Favour recent finds a little, as they are the frontier.
        const size_t n = fz.mCorpus.size();
        const size_t pick = fz.rnd(4) == 0 ? n - 1 - fz.rnd(std::min<size_t>(n, 16)) : fz.rnd(n);
        std::string input = fz.mutate(fz.mCorpus[pick]);
        ++execs;
        if (fz.run(input))
            fz.keep(input);
    }
    const double elapsed = std::chrono::duration<double>(std::chrono::steady_clock::now() - start).count();
    std::printf("mwmp_fuzz_gcc: DONE %llu execs in %.0f s (%.0f exec/s), cov %zu, corpus %zu, no finding\n",
        static_cast<unsigned long long>(execs), elapsed, execs / std::max(elapsed, 1e-9), fz.mEdges,
        fz.mCorpus.size());
    return 0;
}
