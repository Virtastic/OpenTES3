// OT3-2211: the handles Lua gets for a game object or a cell are kept and handed out again (upstream !5506).
// This runs the engine's own objectcache.cpp, object.hpp, ptr.cpp, ptr.hpp and object registry against a handle
// made fresh at every push: whatever the registry does in between, both must answer the same, now and later.
// Lua, sol and the rest of the engine are the small stand-ins in stubs/, so it needs nothing but this repository
// and a compiler. server/test/objectcache2211.test.ts puts the files together, builds and runs it. Not covered: the
// real sol and the real collector, which only the game itself uses together with this code.
#include <cstdio>
#include <memory>
#include <random>
#include <string>
#include <vector>

#include <sol/sol.hpp>

#include "apps/openmw/mwbase/environment.hpp"
#include "apps/openmw/mwlua/object.hpp"
#include "apps/openmw/mwworld/worldmodel.hpp"

using MWLua::GCell;
using MWLua::GObject;
using MWLua::LCell;
using MWLua::LObject;

std::string ESM::FormId::toString(std::string_view prefix) const
{
    return std::string(prefix) + std::to_string(mIndex) + ":" + std::to_string(mContentFile);
}

static int failed = 0;
static void check(const char* what, bool ok)
{
    std::printf("%s %s\n", ok ? "ok" : "FAIL", what);
    failed += ok ? 0 : 1;
}

using Handle = std::shared_ptr<FakeBox>; // what a script holds
static Handle take(lua_State* L)
{
    Handle h = L->mStack.back().mUser;
    lua_pop(L, 1);
    return h;
}
template <class T>
static Handle push(lua_State* L, const T& v)
{
    sol::stack::push(L, v);
    return take(L);
}
// As it was before: a new userdata at every push.
template <class T>
static Handle pushFresh(lua_State* L, const T& v)
{
    sol::stack::push<sol::detail::as_value_tag<T>>(L, v);
    return take(L);
}
template <class T>
static const T* as(const Handle& h)
{
    const auto* box = dynamic_cast<const FakeBoxOf<T>*>(h.get());
    return box ? &box->mValue : nullptr;
}

static bool same(const MWWorld::SafePtr& a, const MWWorld::SafePtr& b)
{
    const MWWorld::Ptr &p = a.ptrOrEmpty(), &q = b.ptrOrEmpty();
    return a.id() == b.id() && p.mRef == q.mRef && p.mCell == q.mCell && p.mContainerStore == q.mContainerStore;
}

int main()
{
    MWWorld::WorldModel model;
    MWBase::Environment::get().setWorldModel(model);
    lua_State state;
    lua_State* const L = &state;
    using Ref = MWWorld::LiveCellRefBase;
    MWWorld::CellStore* const cells[3]
        = { nullptr, reinterpret_cast<MWWorld::CellStore*>(64), reinterpret_cast<MWWorld::CellStore*>(128) };

    {
        Ref a, b;
        const MWWorld::Ptr pa(&a, cells[1]), pb(&b, cells[1]);
        const Handle x = push(L, GObject(pa)), y = push(L, GObject(pb));
        check("two objects without an id never share a handle",
            x != y && as<GObject>(x)->ptrOrEmpty().mRef == &a && as<GObject>(y)->ptrOrEmpty().mRef == &b);
        model.registerPtr(pa);
        model.registerPtr(pb);
        const Handle o = push(L, GObject(pa)), other = push(L, GObject(pb)), l = push(L, LObject(pa));
        check("the same object is the same handle, asked for by pointer or by id",
            o == push(L, GObject(MWLua::getId(pa))) && o != other);
        check("a local script's handle is its own kind", as<LObject>(l) && !as<GObject>(l) && l == push(L, LObject(pa)));
        const Handle moved = push(L, GObject(MWWorld::Ptr(&a, cells[2])));
        check("a caller that knows a newer place is believed", as<GObject>(moved)->ptrOrEmpty().mCell == cells[2]);
        const Handle c1 = push(L, LCell{ cells[1] }), c2 = push(L, LCell{ cells[1] }), c3 = push(L, LCell{ cells[2] }),
                     g1 = push(L, GCell{ cells[1] });
        check("a cell too, for each kind of script", c1 == c2 && c1 != c3 && as<LCell>(c1) && as<GCell>(g1));
        MWLua::clearObjectCaches(L);
        check("a cleared cache starts anew", push(L, GObject(pb)) != other && push(L, LCell{ cells[1] }) != c1);
        std::weak_ptr<FakeBox> let = push(L, GObject(pb));
        check("the cache itself keeps no handle alive", let.expired());
        check("nothing is left on the stack", lua_gettop(L) == 0);
    }

    // Random lives: objects appear, move, vanish and come back under the same id, while handles are pushed by id and
    // by pointer and kept for a while; each beside a fresh one.
    std::mt19937 rng(7);
    const auto pick = [&](std::size_t n) { return static_cast<std::size_t>(rng() % n); };
    std::vector<std::unique_ptr<Ref>> refs(200);
    std::vector<ESM::RefNum> ids(200);
    std::vector<MWWorld::Ptr> at(200);
    for (std::size_t i = 0; i < refs.size(); ++i)
    {
        refs[i] = std::make_unique<Ref>();
        at[i] = MWWorld::Ptr(refs[i].get(), cells[1]);
        model.registerPtr(at[i]);
        ids[i] = MWLua::getId(at[i]);
    }
    std::vector<std::pair<Handle, Handle>> held(400);
    long compared = 0, wrong = 0, reused = 0, pushed = 0;
    for (int step = 0; step < 200000; ++step)
    {
        const std::size_t i = pick(refs.size());
        switch (pick(12))
        {
            case 0: // gone
                refs[i].reset();
                break;
            case 1: // back, or another body under the same id
            {
                auto r = std::make_unique<Ref>();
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
                const GObject v = refs[i] && pick(2) ? GObject(at[i]) : GObject(ids[i]);
                const Handle kept = push(L, v), again = push(L, v), fresh = pushFresh(L, v);
                ++pushed;
                reused += kept == again;
                ++compared;
                wrong += !same(*as<GObject>(kept), *as<GObject>(fresh));
                held[pick(held.size())] = { kept, fresh };
            }
        }
        const auto& [k, f] = held[pick(held.size())]; // one kept from before
        if (k)
        {
            ++compared;
            wrong += !same(*as<GObject>(k), *as<GObject>(f));
        }
    }
    std::printf("%ld comparisons, %ld differ; pushed again at once, %ld of %ld are the same handle\n", compared, wrong, reused, pushed);
    check("a kept handle answers as a fresh one, now and later", wrong == 0 && compared > 200000);
    check("and is really reused", reused == pushed);
    held.clear();
    refs.clear(); // before the world model they leave
    return failed != 0;
}
