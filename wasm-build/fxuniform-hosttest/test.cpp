// OT3-1063: a uniform that is set to the value it already holds, as PostProcessor::update does every frame in the browser,
// must not leave anything behind in the shader settings (yaml-cpp keeps every node that was ever assigned).
// Built from the real components/fx/types.hpp and components/settings/shadermanager.hpp; stubs/ has the little OSG they name.
#include <components/fx/types.hpp>

#include <cstdio>
#include <cstdlib>
#include <malloc.h>
#include <new>

static long sLive = 0; // bytes in use
void* operator new(std::size_t n) { void* p = std::malloc(n); if (!p) throw std::bad_alloc(); sLive += static_cast<long>(malloc_usable_size(p)); return p; }
void operator delete(void* p) noexcept { if (p) sLive -= static_cast<long>(malloc_usable_size(p)); std::free(p); }
void operator delete(void* p, std::size_t) noexcept { operator delete(p); }

Debug::Level Log::sMinDebugLevel = Debug::Warning;
bool Log::sWriteLevel = false;
Log::Log(Debug::Level) : mShouldLog(false) {}
Log::~Log() = default;
Log& Log::operator<<(const std::filesystem::path&) { return *this; }

using Fx::Types::Uniform;
using Fx::Types::UniformBase;

template <class T>
static UniformBase uniform(const char* technique, const char* name)
{
    UniformBase u;
    u.mName = name;
    u.mTechniqueName = technique;
    u.mStatic = false;
    u.mData = Uniform<T>();
    return u;
}

static int sFailed = 0;
static void check(bool ok, const char* what, double got)
{
    std::printf("%s %s (%g)\n", ok ? "ok  " : "FAIL", what, got);
    sFailed += !ok;
}

int main(int, char** argv)
{
    auto& settings = Settings::ShaderManager::get();
    check(settings.load(argv[1]), "the shader settings load", 0);
    const auto stored = [&](const char* name) { return settings.getValue<float>("adjustments", name).value_or(-1.f); };
    const auto drawn = [](UniformBase& u) { osg::Uniform out; u.setUniform(&out); return out.mFloat; };

    UniformBase gamma = uniform<float>("adjustments", "uGamma"), white = uniform<float>("adjustments", "uWhite");
    UniformBase flag = uniform<bool>("adjustments", "uFlag"), tint = uniform<osg::Vec3f>("adjustments", "uTint");
    const osg::Vec3f colour(0.1f, 0.2f, 0.3f);
    const auto frame = [&](float g) { gamma.setValue(g); white.setValue(0.8f); flag.setValue(true); tint.setValue(colour); };

    frame(1.1f);
    check(stored("uGamma") == 1.1f && drawn(gamma) == 1.1f, "the first value arrives in the settings and in the picture", stored("uGamma"));
    long before = sLive;
    for (int i = 0; i < 10000; ++i)
        frame(1.1f);
    check(sLive == before, "10,000 frames of the same values leave nothing behind, bytes", static_cast<double>(sLive - before));

    frame(1.4f);
    check(stored("uGamma") == 1.4f && drawn(gamma) == 1.4f, "a changed value arrives in both", stored("uGamma"));
    frame(1.1f);
    check(stored("uGamma") == 1.1f && drawn(gamma) == 1.1f, "and so does the change back", stored("uGamma"));

    // The default of a uniform is not a value it was given: it still has to be written down.
    UniformBase zero = uniform<float>("adjustments", "uZero");
    zero.setValue(0.f);
    check(stored("uZero") == 0.f, "a first value equal to the default is stored", stored("uZero"));

    // A technique compiled again starts with empty uniforms, while the settings and the old one have the value.
    UniformBase again = uniform<float>("adjustments", "uGamma");
    again.setValue(1.1f);
    check(drawn(again) == 1.1f, "a recompiled technique gets the value the old one had", drawn(again));

    settings.getValue<float>("adjustments", "uMissing");
    before = sLive;
    for (int i = 0; i < 10000; ++i)
        settings.getValue<float>("adjustments", "uMissing"), settings.getValue<float>("adjustments", "uGamma");
    check(sLive == before, "10,000 reads leave nothing behind, bytes", static_cast<double>(sLive - before));

    check(settings.save() && settings.load(argv[1]) && stored("uGamma") == 1.1f, "saved and loaded again", stored("uGamma"));
    return sFailed ? 1 : 0;
}
