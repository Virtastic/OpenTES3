// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1505: drives OSG's real GLBufferObjectManager (src/osg/BufferObject.cpp) on the host, without GL. It is built twice by
// server/test/osgbufferwalk.test.ts: with the file as OSG ships it and with ours, wasm-build/patches/osg-emscripten.patch.
// Only the public interface is used, so both builds run the same frames; standard output says which buffers each frame deleted
// and must be the same in both, standard error how many mutexes a flush locked (OSG locks one per set it visits).
#include <osg/BufferObject>
#include <osg/GLExtensions>
#include <osg/Notify>
#include <osg/Timer>

#include <atomic>
#include <cstdio>
#include <cstdlib>
#include <mutex>
#include <random>
#include <thread>
#include <vector>

// ---- what stands in for libOpenThreads, the GL and the clock -----------------------------------------------------------
static std::atomic<unsigned long> sLocks{0};
static unsigned long long sNow = 1; // ticks of a millisecond: only a deletion and each reading of the clock take time
static std::vector<unsigned> sDeleted;
static unsigned sNextId = 0;

namespace OpenThreads
{
    Mutex::Mutex(MutexType type) : _prvData(new std::recursive_mutex), _mutexType(type) {}
    Mutex::~Mutex() { delete static_cast<std::recursive_mutex*>(_prvData); }
    int Mutex::lock() { ++sLocks; static_cast<std::recursive_mutex*>(_prvData)->lock(); return 0; }
    int Mutex::unlock() { static_cast<std::recursive_mutex*>(_prvData)->unlock(); return 0; }
    int Mutex::trylock() { return static_cast<std::recursive_mutex*>(_prvData)->try_lock() ? 0 : 1; }
}

namespace osg
{
    Timer::Timer() : _startTick(0), _secsPerTick(1e-3) {}
    Timer* Timer::instance() { static Timer timer; return &timer; }
    Timer_t Timer::tick() const { return sNow; }

    bool isNotifyEnabled(NotifySeverity) { return false; }
    std::ostream& notify(const NotifySeverity) { std::abort(); }

    GraphicsObject::GraphicsObject() {}
    GraphicsObject::~GraphicsObject() {}
    GraphicsObjectManager::GraphicsObjectManager(const std::string& name, unsigned int contextID) : _name(name), _contextID(contextID) {}
    GraphicsObjectManager::~GraphicsObjectManager() {}

    GLExtensions* GLExtensions::Get(unsigned int, bool)
    {
        static GLExtensions* ext = nullptr;
        if (!ext)
        {
            ext = static_cast<GLExtensions*>(std::calloc(1, sizeof(GLExtensions)));
            ext->glGenBuffers = [](GLsizei n, GLuint* ids) { while (n-- > 0) *ids++ = ++sNextId; };
            ext->glDeleteBuffers = [](GLsizei n, const GLuint* ids) { for (; n-- > 0; ++sNow) sDeleted.push_back(*ids++); };
        }
        return ext;
    }
}

// ---- the frames ----------------------------------------------------------------------------------------------------------
using Buffers = std::vector<osg::ref_ptr<osg::GLBufferObject>>;
struct Manager : osg::GLBufferObjectManager
{
    Manager() : osg::GLBufferObjectManager(0) {}
    osg::ref_ptr<osg::GLBufferObject> make(unsigned size, GLenum target = GL_ARRAY_BUFFER_ARB)
    {
        return getGLBufferObjectSet(osg::BufferObjectProfile(target, GL_STATIC_DRAW_ARB, size))->takeOrGenerate(nullptr);
    }
    void state(const char* what)
    {
        std::printf("%s: deleted", what);
        for (unsigned id : sDeleted) std::printf(" %u", id);
        std::printf("; active %u orphans %u bytes %u deletions %u\n", getNumberActiveGLBufferObjects(),
            getNumberOrphanedGLBufferObjects(), getCurrGLBufferObjectPoolSize(), getNumberDeleted());
        sDeleted.clear();
    }
    unsigned long flush(double seconds)
    {
        const unsigned long before = sLocks;
        flushDeletedGLObjects(0.0, seconds);
        return sLocks - before;
    }
};

static void release(osg::ref_ptr<osg::GLBufferObject>& buffer)
{
    buffer->release();
    buffer = nullptr;
}

int main()
{
    // 1. A long walk through the world: 5,000 sizes, all in use. Then one of them goes. Then all.
    {
        osg::ref_ptr<Manager> m = new Manager;
        Buffers live;
        for (unsigned i = 1; i <= 5000; ++i) live.push_back(m->make(i * 4));
        std::fprintf(stderr, "locks, nothing to delete: %lu\n", m->flush(1.0));
        m->state("idle");
        release(live[2500]);
        std::fprintf(stderr, "locks, one buffer to delete: %lu\n", m->flush(1.0));
        m->state("one");
        std::fprintf(stderr, "locks, the frame after: %lu\n", m->flush(1.0));
        m->state("after");
        live[2500] = m->make(2501 * 4);
        for (auto& buffer : live) release(buffer);
        m->flush(100.0);
        m->state("all");
        std::fprintf(stderr, "locks, every size known and none in use: %lu\n", m->flush(1.0));
    }

    // 2. Three thousand frames of buffers that come and go, with a time budget that is often too short or zero, a pool limit
    //    in part of them (then orphans are kept for reuse), and the rare calls that empty everything.
    std::mt19937 random(1505);
    const auto below = [&](unsigned n) { return static_cast<unsigned>(random() % n); };
    osg::ref_ptr<Manager> m = new Manager;
    Buffers live;
    for (unsigned frame = 0; frame < 3000; ++frame)
    {
        for (unsigned n = below(12); n > 0; --n) live.push_back(m->make((1 + below(60)) * 16, below(3) ? GL_ARRAY_BUFFER_ARB : GL_ELEMENT_ARRAY_BUFFER_ARB));
        for (unsigned n = below(12); n > 0 && !live.empty(); --n)
        {
            std::swap(live[below(live.size())], live.back());
            release(live.back());
            live.pop_back();
        }
        if (frame % 500 == 200) m->setMaxGLBufferObjectPoolSize(m->getCurrGLBufferObjectPoolSize() * 3 / 4);
        if (frame % 500 == 400) m->setMaxGLBufferObjectPoolSize(0);
        if (frame % 700 == 650) m->flushAllDeletedGLObjects();
        if (frame % 700 == 680) m->discardAllDeletedGLObjects();
        if (frame % 700 == 690) m->makeSpace(500);
        m->flush(below(4) * 0.0015);
        char what[32];
        std::snprintf(what, sizeof(what), "frame %u", frame);
        m->state(what);
    }
    m->setMaxGLBufferObjectPoolSize(0);
    for (auto& buffer : live) release(buffer);
    live.clear();
    m->flush(1000.0);
    m->state("end");

    // 3. The loading thread lets go of buffers while the drawing thread flushes: none may be forgotten.
    for (unsigned i = 0; i < 20000; ++i) live.push_back(m->make((1 + i % 300) * 4));
    std::thread loader([&] { for (auto& buffer : live) release(buffer); });
    for (unsigned i = 0; i < 200; ++i) m->flush(1000.0);
    loader.join();
    m->flush(1000.0);
    sDeleted.clear(); // their order depends on the threads
    m->state("threads");

    // 4. The context goes: everything is deleted, orphans and buffers in use alike.
    for (unsigned i = 0; i < 100; ++i) live[i] = m->make((1 + i) * 4);
    for (unsigned i = 0; i < 50; ++i) release(live[i]);
    m->deleteAllGLObjects();
    m->state("context");
    m->flush(1.0);
    m->state("closed");
}
