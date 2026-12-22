// OT3-2211: the handles Lua gets for a game object or a cell are kept and handed out again
// (upstream !5506). This runs the engine's own objectcache.cpp, ptr.cpp and object registry against
// a handle made fresh at every push: whatever the registry does in between, both must answer the
// same, now and later. Then what a push costs both ways. Build and run: see the Makefile here.
#include <chrono>
#include <cstdio>
#include <memory>
#include <random>
#include <vector>

#include <sol/sol.hpp>

#include <components/esm3/loadmisc.hpp>
#include <components/esm3/readerscache.hpp>
#include <components/settings/parser.hpp>
#include <components/settings/values.hpp>

#include "apps/openmw/mwbase/environment.hpp"
#include "apps/openmw/mwlua/object.hpp"
#include "apps/openmw/mwworld/class.hpp"
#include "apps/openmw/mwworld/esmstore.hpp"
#include "apps/openmw/mwworld/livecellref.hpp"
#include "apps/openmw/mwworld/worldmodel.hpp"

using MWLua::GObject;
using MWLua::LObject;

// Scripts are no part of this.
namespace MWScript
{
    Locals::Locals()
        : mInitialised(false)
    {
    }
}

struct AnyClass final : MWWorld::Class
{
    AnyClass()
        : Class(ESM::REC_MISC)
    {
    }
    std::string_view getName(const MWWorld::ConstPtr&) const override { return "thing"; }
};

static int failed = 0;
static void check(const char* what, bool ok)
{
    std::printf("  %s %s\n", ok ? "ok  " : "FAIL", what);
    failed += ok ? 0 : 1;
}

// A handle as it was before: a new userdata at every push.
template <class T>
static int pushFresh(lua_State* L, const T& v)
{
    return sol::stack::push<sol::detail::as_value_tag<T>>(L, v);
}

static bool same(const MWWorld::SafePtr& a, const MWWorld::SafePtr& b)
{
    const MWWorld::Ptr &p = a.ptrOrEmpty(), &q = b.ptrOrEmpty();
    return a.id() == b.id() && p.mRef == q.mRef && p.mCell == q.mCell && p.mContainerStore == q.mContainerStore;
}

int main(int argc, char** argv)
{
    if (argc < 2)
        return std::puts("objectcache_test <settings-default.cfg>"), 2;
    Settings::SettingsFileParser parser;
    parser.loadSettingsFile(argv[1], Settings::Manager::mDefaultSettings, false, false);
    Settings::StaticValues::initDefaults();
    Settings::Manager::mUserSettings = Settings::Manager::mDefaultSettings;
    Settings::StaticValues::init();
    MWWorld::Class::registerClass(*new AnyClass);
    MWBase::Environment env;
    MWWorld::ESMStore store;
    ESM::ReadersCache readers;
    MWWorld::WorldModel model(store, readers);
    env.setWorldModel(model);

    sol::state lua;
    lua.open_libraries();
    lua_State* L = lua;
    lua.new_usertype<GObject>("G", sol::meta_function::equal_to, [](const GObject& a, const GObject& b) { return a.id() == b.id(); });
    lua.new_usertype<LObject>("L", sol::meta_function::equal_to, [](const LObject& a, const LObject& b) { return a.id() == b.id(); });
    lua.new_usertype<MWLua::LCell>("LC");
    lua.new_usertype<MWLua::GCell>("GC");

    ESM::Miscellaneous rec;
    rec.blank();
    using Ref = MWWorld::LiveCellRef<ESM::Miscellaneous>;
    const auto make = [&] {
        ESM::CellRef r;
        r.blank();
        return std::make_unique<Ref>(r, &rec);
    };
    MWWorld::CellStore* const cells[3] = { nullptr, reinterpret_cast<MWWorld::CellStore*>(64), reinterpret_cast<MWWorld::CellStore*>(128) };

    {
        auto a = make(), b = make();
        MWWorld::Ptr pa(a.get(), cells[1]), pb(b.get(), cells[1]);
        sol::object x = sol::make_object(L, GObject(pa)), y = sol::make_object(L, GObject(pb));
        check("two objects without an id never share a handle", x.as<GObject&>().ptrOrEmpty().mRef == a.get() && y.as<GObject&>().ptrOrEmpty().mRef == b.get());
        model.registerPtr(pa);
        model.registerPtr(pb);
        lua["o"] = GObject(pa);
        lua["o2"] = GObject(MWLua::getId(pa));
        lua["l"] = LObject(pa);
        lua["other"] = GObject(pb);
        check("the same object is the same handle", lua.script("return rawequal(o, o2) and not rawequal(o, other) and o ~= other").get<bool>());
        check("a local script's handle is its own kind", lua["l"].get<sol::object>().is<LObject>() && !lua["l"].get<sol::object>().is<GObject>());
        const MWWorld::Ptr moved(a.get(), cells[2]);
        lua["o3"] = GObject(moved);
        check("a caller that knows a newer place is believed", lua["o3"].get<GObject&>().ptrOrEmpty().mCell == cells[2]);
        lua["c1"] = MWLua::LCell{ cells[1] };
        lua["c2"] = MWLua::LCell{ cells[1] };
        lua["c3"] = MWLua::LCell{ cells[2] };
        lua["g1"] = MWLua::GCell{ cells[1] };
        check("a cell too, for each kind of script", lua.script("return rawequal(c1, c2) and not rawequal(c1, c3) and not rawequal(c1, g1)").get<bool>());
        MWLua::clearObjectCaches(L);
        lua["o4"] = GObject(MWLua::getId(pb));
        check("a cleared cache starts anew", !lua.script("return rawequal(o4, other)").get<bool>() && lua.script("return o4 == other").get<bool>());
        lua.script("o, o2, o3, o4, l, other, c1, c2, c3, g1 = nil");
    }

    // Random lives: objects appear, move, are carried, vanish and come back under the same id, while
    // handles are pushed by id and by pointer and kept for a while; each beside a fresh one.
    std::mt19937 rng(7);
    const auto pick = [&](std::size_t n) { return std::size_t(rng() % n); };
    std::vector<std::unique_ptr<Ref>> refs(200);
    std::vector<ESM::RefNum> ids(200);
    std::vector<MWWorld::Ptr> at(200);
    for (std::size_t i = 0; i < refs.size(); ++i)
    {
        refs[i] = make();
        at[i] = MWWorld::Ptr(refs[i].get(), cells[1]);
        model.registerPtr(at[i]);
        ids[i] = MWLua::getId(at[i]);
    }
    std::vector<std::pair<sol::object, sol::object>> held(400);
    long compared = 0, wrong = 0, reused = 0, pushed = 0;
    for (int step = 0; step < 1000000; ++step)
    {
        const std::size_t i = pick(refs.size());
        switch (pick(12))
        {
            case 0: // gone
                refs[i].reset();
                break;
            case 1: // back, or another body under the same id
            {
                auto r = make();
                r->mRef.setRefNum(ids[i]);
                refs[i] = std::move(r);
                at[i] = MWWorld::Ptr(refs[i].get(), cells[pick(3)]);
                if (pick(4))
                    model.registerPtr(at[i]);
                break;
            }
            case 2: // moved, and the registry told now or not yet
                if (refs[i])
                {
                    at[i] = MWWorld::Ptr(refs[i].get(), cells[pick(3)]);
                    if (pick(2))
                        model.registerPtr(at[i]);
                }
                break;
            default:
            {
                const bool byPtr = refs[i] && pick(2);
                const GObject v = byPtr ? GObject(at[i]) : GObject(ids[i]);
                const void* before = nullptr;
                sol::stack::push(L, v);
                sol::object kept(L, -1);
                before = lua_topointer(L, -1);
                lua_pop(L, 1);
                sol::stack::push(L, v);
                reused += lua_topointer(L, -1) == before;
                lua_pop(L, 1);
                pushFresh(L, v);
                sol::object fresh(L, -1);
                lua_pop(L, 1);
                ++pushed;
                wrong += !same(kept.as<GObject&>(), fresh.as<GObject&>());
                ++compared;
                held[pick(held.size())] = { kept, fresh };
            }
        }
        const auto& [k, f] = held[pick(held.size())]; // one kept from before
        if (k.valid() && k.get_type() == sol::type::userdata)
        {
            wrong += !same(k.as<GObject&>(), f.as<GObject&>());
            ++compared;
        }
    }
    std::printf("  %ld comparisons, %ld differ; pushed again at once, %ld of %ld are the same handle\n", compared, wrong, reused, pushed);
    check("a kept handle answers as a fresh one, now and later", wrong == 0 && compared > 1000000);
    check("...and is really reused", reused == pushed);

    // The cost of a push: 100 objects, each asked for again and again as a frame's scripts do.
    held.clear();
    for (std::size_t i = 0; i < refs.size(); ++i)
        if (!refs[i])
        {
            refs[i] = make();
            refs[i]->mRef.setRefNum(ids[i]);
            model.registerPtr(MWWorld::Ptr(refs[i].get(), cells[1]));
        }
    const auto run = [&](const char* name, auto push) {
        lua_gc(L, LUA_GCCOLLECT, 0);
        lua_newtable(L); // the handles the scripts themselves keep
        for (int i = 0; i < 100; ++i)
        {
            push(GObject(ids[i]));
            lua_rawseti(L, -2, i + 1);
        }
        lua_gc(L, LUA_GCSTOP, 0);
        const int k0 = lua_gc(L, LUA_GCCOUNT, 0);
        double best = 1e9;
        for (int rep = 0; rep < 20; ++rep)
        {
            const auto t0 = std::chrono::steady_clock::now();
            for (int n = 0; n < 10000; ++n)
            {
                push(GObject(ids[n % 100]));
                (void)sol::stack::get<GObject&>(L, -1).ptrOrEmpty().mRef;
                lua_pop(L, 1);
            }
            best = std::min(best, std::chrono::duration<double, std::nano>(std::chrono::steady_clock::now() - t0).count() / 10000);
        }
        const int k1 = lua_gc(L, LUA_GCCOUNT, 0);
        lua_gc(L, LUA_GCRESTART, 0);
        const auto t0 = std::chrono::steady_clock::now();
        lua_gc(L, LUA_GCCOLLECT, 0);
        const double gc = std::chrono::duration<double, std::nano>(std::chrono::steady_clock::now() - t0).count() / 200000;
        std::printf("  %s: %.0f ns a push and first use, %.0f bytes of garbage, %.0f ns to collect it\n", name, best, (k1 - k0) * 1024.0 / 200000, gc);
        lua_pop(L, 1);
    };
    run("fresh ", [&](const GObject& o) { pushFresh(L, o); });
    run("cached", [&](const GObject& o) { sol::stack::push(L, o); });
    std::printf("%s\n", failed ? "FAILED" : "PASSED");
    std::fflush(stdout);
    std::_Exit(failed != 0);
}
