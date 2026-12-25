#include "puppets.hpp"
#include "arrestprompt.hpp"
#include "awaitedrecord.hpp" // finding 1412
#include "chaserange.hpp"
#include "clientnavmesh.hpp" // finding 1467: isChargenCell
#include "deferredorders.hpp"
#include "playersides.hpp"
#include "itemscript.hpp"
#include "openeddoors.hpp" // finding 524
#include "ownbar.hpp" // findings 1786, 1787
#include "pagefight.hpp" // finding 1433
#include "personaldisposition.hpp"
#include "roomexit.hpp"
#include "steadyroll.hpp" // finding 1525
#include "viewhold.hpp"

#include <algorithm>
#include <atomic>
#include <chrono>
#include <cmath>
#include <cstdlib>
#include <map>

#include <components/debug/debuglog.hpp>
#include <components/esm/esm3exteriorcellrefid.hpp>
#include <components/esm3/loaddoor.hpp>
#include <components/misc/strings/algorithm.hpp>
#include <components/misc/strings/lower.hpp>
#include <components/settings/values.hpp>

#include "../mwbase/environment.hpp"
#include "../mwbase/scriptmanager.hpp"
#include "../mwbase/windowmanager.hpp"
#include "../mwbase/world.hpp"

#include "../mwmechanics/actorutil.hpp"
#include "../mwworld/cell.hpp"
#include "../mwworld/cellref.hpp"
#include "../mwworld/cellstore.hpp"
#include "../mwworld/class.hpp"
#include "../mwworld/containerstore.hpp"
#include "../mwworld/esmstore.hpp"
#include "../mwworld/globals.hpp"
#include "../mwworld/inventorystore.hpp"
#include "../mwworld/ptr.hpp"
#include "../mwworld/refdata.hpp"
#include "../mwworld/scene.hpp"

#include "../mwscript/globalscripts.hpp"

#include <unordered_map>
#include <unordered_set>
#include <deque>
#include <utility>
#include <vector>

namespace
{
    struct RefNumHash
    {
        std::size_t operator()(const ESM::RefNum& r) const noexcept
        {
            return std::hash<uint64_t>()((static_cast<uint64_t>(r.mContentFile) << 32) ^ r.mIndex);
        }
    };
    struct RefNumEq
    {
        bool operator()(const ESM::RefNum& a, const ESM::RefNum& b) const noexcept
        {
            return a.mIndex == b.mIndex && a.mContentFile == b.mContentFile;
        }
    };

    std::unordered_set<ESM::RefNum, RefNumHash, RefNumEq>& puppets()
    {
        static std::unordered_set<ESM::RefNum, RefNumHash, RefNumEq> sPuppets;
        return sPuppets;
    }

    // ref -> the player id the body stands in for (0 when puppet.lua did not say).
    std::unordered_map<ESM::RefNum, int, RefNumHash, RefNumEq>& playerPuppets()
    {
        static std::unordered_map<ESM::RefNum, int, RefNumHash, RefNumEq> sPlayerPuppets;
        return sPlayerPuppets;
    }

    // refnum -> bounty. Presence in the map IS the "this is an avatar" flag, so a body with no
    // bounty yet is still known to be a player's, which is what the pursuit check needs.
    std::unordered_map<ESM::RefNum, int, RefNumHash, RefNumEq>& avatars()
    {
        static std::unordered_map<ESM::RefNum, int, RefNumHash, RefNumEq> sAvatars;
        return sAvatars;
    }
    std::uint64_t sAvatarGeneration = 1; // finding 613: moves with the KEYS of avatars()

    std::vector<MWMP::MagicHit>& pending()
    {
        static std::vector<MWMP::MagicHit> sPending;
        return sPending;
    }

    // A cell full of puppets standing in a fire field generates one of these per effect tick per
    // actor. Lua drains every frame, so this only ever fills if the script side has stopped, or
    // with hits on bodies that never get puppet.lua (finding 1327): then the oldest one goes.
    constexpr std::size_t sMaxPending = 256;
}

namespace MWMP
{
    namespace
    {
        struct PuppetAiState
        {
            int mPackage = -1;
            std::string mTarget;
            bool mCompanion = false; // finding 1233
            bool mChasing = false; // finding 1752
        };
        std::unordered_map<ESM::RefNum, PuppetAiState, RefNumHash, RefNumEq>& puppetAi()
        {
            static std::unordered_map<ESM::RefNum, PuppetAiState, RefNumHash, RefNumEq> s;
            return s;
        }
        // Finding 577: friend's copy -> the take-off speed of its friend's last jump.
        std::unordered_map<ESM::RefNum, float, RefNumHash, RefNumEq>& puppetJumps()
        {
            static std::unordered_map<ESM::RefNum, float, RefNumHash, RefNumEq> s;
            return s;
        }
    }

    namespace
    {
        std::unordered_set<ESM::RefNum, RefNumHash, RefNumEq>& standsReady()
        {
            static std::unordered_set<ESM::RefNum, RefNumHash, RefNumEq> s;
            return s;
        }
    }

    void noteStandsReady(ESM::RefNum ref)
    {
        if (isPuppet(ref))
            standsReady().insert(ref);
    }

    bool takeStandsReady(ESM::RefNum ref)
    {
        return !standsReady().empty() && standsReady().erase(ref) != 0;
    }

    void setPuppet(ESM::RefNum ref, bool on)
    {
        if (on)
        {
            puppets().insert(ref);
            flushDeferredOrders(ref); // finding 147: what a client script did before the mark
        }
        else
        {
            puppets().erase(ref);
            playerPuppets().erase(ref);
            puppetJumps().erase(ref);
            puppetAi().erase(ref);
            standsReady().erase(ref);
        }
    }

    void setPuppetAiState(ESM::RefNum ref, int package, std::string target)
    {
        if (!isPuppet(ref))
            return;
        PuppetAiState& state = puppetAi()[ref];
        state.mPackage = package;
        state.mTarget = std::move(target);
    }

    bool puppetAiState(ESM::RefNum ref, int& package, std::string& target)
    {
        if (puppetAi().empty())
            return false;
        const auto it = puppetAi().find(ref);
        if (it == puppetAi().end())
            return false;
        package = it->second.mPackage;
        target = it->second.mTarget;
        return true;
    }

    void setPuppetCompanion(ESM::RefNum ref, bool on)
    {
        // Beside setPuppetAiState, which makes the entry: a mark alone would read as "no package" (puppetAiState).
        if (const auto it = puppetAi().find(ref); it != puppetAi().end())
            it->second.mCompanion = on;
    }

    bool isPuppetCompanion(ESM::RefNum ref)
    {
        const auto it = puppetAi().find(ref);
        return it != puppetAi().end() && it->second.mCompanion;
    }

    void setPuppetChasing(ESM::RefNum ref, bool on)
    {
        if (const auto it = puppetAi().find(ref); it != puppetAi().end())
            it->second.mChasing = on;
    }

    bool isPuppetBusy(ESM::RefNum ref)
    {
        const auto it = puppetAi().find(ref);
        return it != puppetAi().end() && (it->second.mCompanion || it->second.mChasing);
    }

    bool doingsUnheard(const MWWorld::Ptr& actor)
    {
        return isHurtElsewhere(actor) && puppetAi().find(actor.getCellRef().getRefNum()) == puppetAi().end();
    }

    namespace
    {
        using HeldUpClock = std::chrono::steady_clock;
        std::unordered_map<ESM::RefNum, HeldUpClock::time_point, RefNumHash, RefNumEq>& heldUp()
        {
            static std::unordered_map<ESM::RefNum, HeldUpClock::time_point, RefNumHash, RefNumEq> s;
            return s;
        }
    }

    void noteHeldUp(ESM::RefNum ref)
    {
        const auto now = HeldUpClock::now();
        if (heldUp().size() >= 64)
            std::erase_if(heldUp(), [&](const auto& e) { return e.second <= now; });
        heldUp()[ref] = now + std::chrono::seconds(1);
    }

    bool isHeldUp(ESM::RefNum ref)
    {
        const auto it = heldUp().find(ref);
        if (it == heldUp().end())
            return false;
        if (it->second > HeldUpClock::now())
            return true;
        heldUp().erase(it);
        return false;
    }

    bool isPuppet(ESM::RefNum ref)
    {
        return !puppets().empty() && puppets().find(ref) != puppets().end();
    }

    namespace
    {
        bool isCreating()
        {
            return MWBase::Environment::get().getWorld()->getGlobalInt(MWWorld::Globals::sCharGenState) != -1;
        }

        bool isInOpeningRoom(const MWWorld::Ptr& ptr)
        {
            const MWWorld::CellStore* cell = ptr.isInCell() ? ptr.getCell() : nullptr;
            return cell != nullptr && !cell->isExterior() && isChargenCell(cell->getCell()->getNameId());
        }
    }

    bool isHurtElsewhere(const MWWorld::Ptr& target)
    {
        if (target.isEmpty())
            return false;
        if (isPuppet(target.getCellRef().getRefNum()))
            return true;
        if (!isClient() || !peerRulesBody()) // nearly every other question ends here: single player, the simulator
            return false;
        return hurtElsewhere(true, false, target == MWMechanics::getPlayer(), true, isCreating(), isInOpeningRoom(target));
    }

    bool isOnlyShown(const MWWorld::Ptr& actor)
    {
        if (actor.isEmpty())
            return false;
        const bool puppet = isPuppet(actor.getCellRef().getRefNum());
        if (puppet || !isClient())
            return puppet;
        return onlyShown(true, false, actor == MWMechanics::getPlayer(), isCreating(), isInOpeningRoom(actor));
    }

    namespace
    {
        OwnFights<ESM::RefNum, RefNumHash, RefNumEq>& ownFights()
        {
            static OwnFights<ESM::RefNum, RefNumHash, RefNumEq> s;
            return s;
        }
    }

    bool judgesItsFights(const MWWorld::Ptr& actor)
    {
        return !isClient() || !isHurtElsewhere(actor); // judgesOwnFights: the same question for anybody but our player
    }

    void noteOwnFight(ESM::RefNum ref)
    {
        if (isClient() && !isPuppet(ref))
            ownFights().note(ref);
    }

    void forgetOwnFight(ESM::RefNum ref)
    {
        ownFights().forget(ref);
    }

    bool becomesCopy(ESM::RefNum ref)
    {
        return isClient() && !isPuppet(ref) && ownFights().take(ref);
    }

    void setPlayerPuppet(ESM::RefNum ref, bool on, int playerId)
    {
        if (on)
        {
            puppets().insert(ref);
            playerPuppets()[ref] = playerId > 0 ? playerId : 0;
        }
        else
            playerPuppets().erase(ref);
    }

    int playerOfPuppet(ESM::RefNum ref)
    {
        const auto it = playerPuppets().find(ref);
        return it == playerPuppets().end() ? 0 : it->second;
    }

    namespace
    {
        int& localPlayerId()
        {
            static int id = 0;
            return id;
        }
    }

    void setLocalPlayer(int playerId)
    {
        localPlayerId() = playerId > 0 ? playerId : 0;
    }

    int localPlayer()
    {
        return localPlayerId();
    }

    void setPuppetJump(ESM::RefNum ref, float speed)
    {
        // 4096: the most the pose's byte can say (shared.lua hopCode).
        if (speed > 0.f && isPlayerPuppet(ref))
            puppetJumps()[ref] = std::min(speed, 4096.f);
        else
            puppetJumps().erase(ref);
    }

    float puppetJump(ESM::RefNum ref)
    {
        const auto it = puppetJumps().find(ref);
        return it == puppetJumps().end() ? 0.f : it->second;
    }

    bool isPlayerPuppet(ESM::RefNum ref)
    {
        return !playerPuppets().empty() && playerPuppets().find(ref) != playerPuppets().end();
    }

    bool isOthersItem(const MWWorld::Ptr& item)
    {
        if (!isClient() || playerPuppets().empty() || item.isEmpty())
            return false;
        const MWWorld::ContainerStore* store = item.getContainerStore();
        if (store == nullptr)
            return false;
        const MWWorld::Ptr& holder = store->getPtr();
        return !holder.isEmpty() && !itemScriptRunsHere(true, isPlayerPuppet(holder.getCellRef().getRefNum()));
    }

    namespace
    {
        unsigned wornMarkOf(const ESM::RefId& script)
        {
            // Compared as ids: no string is made, whatever the script is.
            static const auto marks = [] {
                std::vector<std::pair<ESM::RefId, unsigned>> v;
                for (const WornMark& m : sWornMarks)
                    v.emplace_back(ESM::RefId::stringRefId(m.mScript), m.mMark);
                return v;
            }();
            for (const auto& [id, mark] : marks)
                if (id == script)
                    return mark;
            return 0;
        }
    }

    unsigned ownWornMarks()
    {
        if (!isClient())
            return 0;
        const MWWorld::Ptr player = MWBase::Environment::get().getWorld()->getPlayerPtr();
        const MWWorld::InventoryStore& worn = player.getClass().getInventoryStore(player);
        unsigned marks = 0;
        for (int slot = 0; slot < MWWorld::InventoryStore::Slots; ++slot)
        {
            const auto it = worn.getSlot(slot);
            if (it == worn.end())
                continue;
            const ESM::RefId& script = it->getClass().getScript(*it);
            if (!script.empty())
                marks |= wornMarkOf(script);
        }
        return marks;
    }

    bool clearsOwnWornMark(unsigned wornMarks, const ESM::RefId& script, const MWWorld::Ptr& item)
    {
        const unsigned mark = wornMarkOf(script);
        if ((mark & wornMarks) == 0)
            return false;
        const MWWorld::Ptr player = MWBase::Environment::get().getWorld()->getPlayerPtr();
        MWWorld::InventoryStore& worn = player.getClass().getInventoryStore(player);
        return markIsHeldByWorn(mark, item.getContainerStore() == &worn && worn.isEquipped(item), wornMarks);
    }

    bool isOwnerEffectMirror(bool puppet, bool casterIsTarget, bool luaAdded)
    {
        return puppet && casterIsTarget && luaAdded;
    }

    bool isOwnLastingFade(bool puppet, bool casterIsTarget, bool fromSpellBook, bool fades)
    {
        return puppet && casterIsTarget && fromSpellBook && fades;
    }

    bool curesOwnCopy(bool byLocalPlayer, bool playerPuppet)
    {
        return byLocalPlayer && !playerPuppet;
    }

    namespace
    {
        std::unordered_map<ESM::RefNum, int, RefNumHash, RefNumEq>& servedPlayers()
        {
            static std::unordered_map<ESM::RefNum, int, RefNumHash, RefNumEq> m;
            return m;
        }
    }

    void clearPuppets()
    {
        puppets().clear();
        playerPuppets().clear();
        puppetJumps().clear();
        puppetAi().clear();
        standsReady().clear(); // finding 1902: or the next body with this number has a weapon in hand without drawing it
        servedPlayers().clear(); // finding 1146
        ownFights().clear();
        pending().clear();
    }

    namespace
    {
        std::unordered_set<ESM::RefNum, RefNumHash, RefNumEq>& busyAvatars()
        {
            static std::unordered_set<ESM::RefNum, RefNumHash, RefNumEq> s;
            return s;
        }
    }

    void setAvatarBusy(ESM::RefNum ref, bool busy)
    {
        if (busy && avatars().find(ref) != avatars().end())
            busyAvatars().insert(ref);
        else
            busyAvatars().erase(ref);
    }

    bool isAvatarBusy(ESM::RefNum ref)
    {
        return !busyAvatars().empty() && busyAvatars().find(ref) != busyAvatars().end();
    }

    namespace
    {
        struct AvatarHit
        {
            ESM::RefNum mAvatar;
            std::chrono::steady_clock::time_point mAt;
        };
        std::unordered_map<ESM::RefNum, AvatarHit, RefNumHash, RefNumEq>& avatarHits()
        {
            static std::unordered_map<ESM::RefNum, AvatarHit, RefNumHash, RefNumEq> m;
            return m;
        }
    }

    bool idleStandsOnPeer()
    {
        static const bool on = [] {
            const char* v = std::getenv("OPENMW_MP_IDLE_STANDS");
            return v == nullptr || std::string_view(v) != "0";
        }();
        return on && isSimPeer();
    }

    bool threatRuleOn()
    {
        static const bool on = [] {
            if (std::getenv("OPENMW_MP_SYSTEM") == nullptr)
                return false;
            const char* v = std::getenv("OPENMW_MP_THREAT");
            return v == nullptr || std::string_view(v) != "0";
        }();
        return on;
    }

    void noteAvatarHit(ESM::RefNum victim, ESM::RefNum avatar)
    {
        if (!threatRuleOn() || !victim.isSet() || !avatar.isSet())
            return;
        auto& m = avatarHits();
        if (m.size() >= 4096 && m.find(victim) == m.end())
            m.clear(); // bounded: a busy region forgets old grudges, never grows without end
        m[victim] = AvatarHit{ avatar, std::chrono::steady_clock::now() };
    }

    ESM::RefNum lastAvatarAttacker(ESM::RefNum victim, float maxAgeSec)
    {
        const auto& m = avatarHits();
        const auto it = m.find(victim);
        if (it == m.end())
            return {};
        const std::chrono::duration<float> age = std::chrono::steady_clock::now() - it->second.mAt;
        return age.count() <= maxAgeSec ? it->second.mAvatar : ESM::RefNum{};
    }

    namespace
    {
        std::unordered_set<ESM::RefNum, RefNumHash, RefNumEq>& unharmedAvatars()
        {
            static std::unordered_set<ESM::RefNum, RefNumHash, RefNumEq> s;
            return s;
        }
    }

    void setAvatarUnharmed(ESM::RefNum ref, bool on)
    {
        if (on && avatars().find(ref) != avatars().end())
            unharmedAvatars().insert(ref);
        else
            unharmedAvatars().erase(ref);
    }

    bool isAvatarUnharmed(ESM::RefNum ref)
    {
        return !unharmedAvatars().empty() && unharmedAvatars().find(ref) != unharmedAvatars().end();
    }

    namespace
    {
        std::unordered_set<ESM::RefNum, RefNumHash, RefNumEq>& dryAvatars()
        {
            static std::unordered_set<ESM::RefNum, RefNumHash, RefNumEq> s;
            return s;
        }
    }

    void setAvatarDry(ESM::RefNum ref, bool on)
    {
        if (on && avatars().find(ref) != avatars().end())
            dryAvatars().insert(ref);
        else
            dryAvatars().erase(ref);
    }

    bool isAvatarDry(ESM::RefNum ref)
    {
        return !dryAvatars().empty() && dryAvatars().find(ref) != dryAvatars().end();
    }

    namespace
    {
        struct OwnWater
        {
            ESM::RefId mCell;
            float mLevel = 0.f;
        };
        std::unordered_map<ESM::RefNum, OwnWater, RefNumHash, RefNumEq>& ownWaterAvatars()
        {
            static std::unordered_map<ESM::RefNum, OwnWater, RefNumHash, RefNumEq> m;
            return m;
        }
    }

    void setAvatarWater(ESM::RefNum ref, const ESM::RefId& cell, std::optional<float> level)
    {
        if (level.has_value() && std::isfinite(*level) && avatars().find(ref) != avatars().end())
            ownWaterAvatars()[ref] = OwnWater{ cell, *level };
        else
            ownWaterAvatars().erase(ref);
    }

    std::optional<float> avatarOwnWater(ESM::RefNum ref, const ESM::RefId& cell)
    {
        if (ownWaterAvatars().empty())
            return std::nullopt;
        const auto it = ownWaterAvatars().find(ref);
        if (it == ownWaterAvatars().end() || it->second.mCell != cell)
            return std::nullopt;
        return it->second.mLevel;
    }

    namespace
    {
        std::unordered_set<ESM::RefNum, RefNumHash, RefNumEq>& knownWerewolfAvatars()
        {
            static std::unordered_set<ESM::RefNum, RefNumHash, RefNumEq> s;
            return s;
        }
        std::unordered_map<ESM::RefNum, float, RefNumHash, RefNumEq>& avatarClaws() // finding 596
        {
            static std::unordered_map<ESM::RefNum, float, RefNumHash, RefNumEq> m;
            return m;
        }
    }

    void setAvatarClawMult(ESM::RefNum ref, std::optional<float> mult)
    {
        if (mult && avatars().find(ref) != avatars().end())
            avatarClaws()[ref] = *mult;
        else
            avatarClaws().erase(ref);
    }

    std::optional<float> avatarClawMult(ESM::RefNum ref)
    {
        const auto it = avatarClaws().find(ref);
        if (it == avatarClaws().end())
            return std::nullopt;
        return it->second;
    }

    void setAvatarKnownWerewolf(ESM::RefNum ref, bool on)
    {
        if (on && avatars().find(ref) != avatars().end())
            knownWerewolfAvatars().insert(ref);
        else
            knownWerewolfAvatars().erase(ref);
    }

    bool isAvatarKnownWerewolf(ESM::RefNum ref)
    {
        return !knownWerewolfAvatars().empty() && knownWerewolfAvatars().find(ref) != knownWerewolfAvatars().end();
    }

    namespace
    {
        bool sWolfFormRestoring = false; // finding 1781
    }

    WolfFormRestore::WolfFormRestore(bool on)
    {
        sWolfFormRestoring = on;
    }

    WolfFormRestore::~WolfFormRestore()
    {
        sWolfFormRestoring = false;
    }

    bool isWolfFormRestoring()
    {
        return sWolfFormRestoring;
    }

    namespace
    {
        std::unordered_map<ESM::RefNum, std::map<ESM::RefId, int>, RefNumHash, RefNumEq>& calmsOfAvatars()
        {
            static std::unordered_map<ESM::RefNum, std::map<ESM::RefId, int>, RefNumHash, RefNumEq> s;
            return s;
        }
    }

    void setAvatarCalms(ESM::RefNum avatar, std::map<ESM::RefId, int> calms)
    {
        // Finding 1434: a page keeps its own player's, who is no avatar there.
        if (calms.empty() || (!isClient() && avatars().find(avatar) == avatars().end()))
            calmsOfAvatars().erase(avatar);
        else
            calmsOfAvatars()[avatar] = std::move(calms);
    }

    std::optional<int> avatarCalm(ESM::RefNum avatar, const ESM::RefId& actor)
    {
        if (calmsOfAvatars().empty())
            return std::nullopt;
        const auto it = calmsOfAvatars().find(avatar);
        if (it == calmsOfAvatars().end())
            return std::nullopt;
        const auto calm = it->second.find(actor);
        return calm == it->second.end() ? std::nullopt : std::optional<int>(calm->second);
    }

    std::uint64_t avatarGeneration()
    {
        return sAvatarGeneration;
    }

    void setAvatar(ESM::RefNum ref, bool on)
    {
        ++sAvatarGeneration;
        if (on)
            avatars().emplace(ref, 0);
        else
        {
            avatars().erase(ref);
            busyAvatars().erase(ref);
            unharmedAvatars().erase(ref);
            dryAvatars().erase(ref); // OT3-916
            ownWaterAvatars().erase(ref); // OT3-943
            knownWerewolfAvatars().erase(ref);
            calmsOfAvatars().erase(ref); // finding 620
            avatarClaws().erase(ref); // finding 596
            setWornRolls(ref, {}); // finding 916
        }
        Log(Debug::Info) << "[mp] avatar registry " << ref.mIndex << (on ? " +" : " -")
                         << " (now " << avatars().size() << ")";
    }

    bool isAvatar(ESM::RefNum ref)
    {
        return avatars().find(ref) != avatars().end();
    }

    std::vector<ESM::RefNum> avatarRefs()
    {
        std::vector<ESM::RefNum> out;
        out.reserve(avatars().size());
        for (const auto& [ref, _] : avatars())
            out.push_back(ref);
        return out;
    }

    namespace
    {
        bool sAvatarsPlaced = false;
    }

    void setAvatarsPlaced(bool placed)
    {
        sAvatarsPlaced = placed;
    }

    bool avatarsPlaced()
    {
        return sAvatarsPlaced;
    }

    namespace
    {
        int sPartyLevel = 0;
    }

    void setPartyLevel(int level)
    {
        sPartyLevel = level > 0 ? level : 0;
    }

    int partyLevel()
    {
        return sPartyLevel;
    }

    int avatarBounty(ESM::RefNum ref)
    {
        const auto it = avatars().find(ref);
        return it == avatars().end() ? 0 : it->second;
    }

    namespace
    {
        ArrestForwards<ESM::RefNum>& arrestForwards()
        {
            static ArrestForwards<ESM::RefNum> f;
            return f;
        }
    }

    void setAvatarBounty(ESM::RefNum ref, int bounty)
    {
        // Only for a KNOWN avatar: a bounty arriving for a body that has not been marked yet
        // (or has just been detached) must not resurrect it as a pursuit target.
        const auto it = avatars().find(ref);
        if (it == avatars().end() || it->second == bounty)
            return;
        it->second = bounty;
        if (bounty <= 0)
            arrestForwards().paid(ref); // finding 1865: the next crime is an arrest again, however soon
        // Logged because it is the far end of a long chain -- the owner's crime level, their
        // client's CrimeUpdate, the server relay, and this registry -- and when a guard fails to
        // react it is the one place that says whether the bounty ever arrived at all.
        Log(Debug::Info) << "[mp] avatar bounty " << ref.mIndex << " = " << bounty;
    }

    namespace
    {
        struct CrimeMarks
        {
            int mLast = -1; // the newest crime id noted for this character
            int mPaid = -1;
        };
        using Grudges = std::unordered_map<ESM::RefNum, int, RefNumHash, RefNumEq>; // witness -> fight
        std::unordered_map<int, std::string>& crimeOffenders()
        {
            static std::unordered_map<int, std::string> sOffenders;
            return sOffenders;
        }
        std::unordered_map<std::string, CrimeMarks>& crimeMarks()
        {
            static std::unordered_map<std::string, CrimeMarks> sMarks;
            return sMarks;
        }
        std::unordered_map<ESM::RefNum, std::string, RefNumHash, RefNumEq>& avatarKeys()
        {
            static std::unordered_map<ESM::RefNum, std::string, RefNumHash, RefNumEq> sKeys;
            return sKeys;
        }
        std::unordered_map<std::string, ESM::RefNum>& keyBodies()
        {
            static std::unordered_map<std::string, ESM::RefNum> sBodies;
            return sBodies;
        }
        std::unordered_map<std::string, Grudges>& grudges()
        {
            static std::unordered_map<std::string, Grudges> sGrudges;
            return sGrudges;
        }
        struct WitnessCrime
        {
            int mCrimeId = -1; // the newest unpaid crime id; -1 once paid
            int mDisposition = 0; // undone when paid (vanilla's crime disposition modifier)
            int mPermanent = 0; // kept (vanilla's setBaseDisposition for a victim)
        };
        using WitnessCrimes = std::unordered_map<std::string, WitnessCrime>; // character -> crime
        std::unordered_map<ESM::RefNum, WitnessCrimes, RefNumHash, RefNumEq>& witnessCrimes()
        {
            static std::unordered_map<ESM::RefNum, WitnessCrimes, RefNumHash, RefNumEq> sCrimes;
            return sCrimes;
        }
        const WitnessCrime* findWitnessCrime(ESM::RefNum witness, const std::string& character)
        {
            const auto w = witnessCrimes().find(witness);
            if (w == witnessCrimes().end())
                return nullptr;
            const auto it = w->second.find(character);
            return it == w->second.end() ? nullptr : &it->second;
        }
        std::unordered_map<ESM::RefNum, std::vector<ESM::RefNum>, RefNumHash, RefNumEq>& settled()
        {
            static std::unordered_map<ESM::RefNum, std::vector<ESM::RefNum>, RefNumHash, RefNumEq> sSettled;
            return sSettled;
        }
        PersonalDispositions<ESM::RefNum>& personalDispositions()
        {
            static PersonalDispositions<ESM::RefNum> sPersonal;
            return sPersonal;
        }
        PersonalDispositions<ESM::RefNum>& avatarDreads() // finding 983: the same store, for Flee
        {
            static PersonalDispositions<ESM::RefNum> sDreads;
            return sDreads;
        }
        OpenedDoors<ESM::RefNum>& openedDoors() // finding 524
        {
            static OpenedDoors<ESM::RefNum> sOpened;
            return sOpened;
        }
        std::string keyOf(ESM::RefNum avatar)
        {
            const auto it = avatarKeys().find(avatar);
            if (it != avatarKeys().end())
                return it->second;
            return "#" + std::to_string(avatar.mContentFile) + ":" + std::to_string(avatar.mIndex);
        }
    }

    void noteDoorOpened(ESM::RefNum door, ESM::RefNum avatar, int lockLevel)
    {
        openedDoors().note(door, keyOf(avatar), lockLevel);
    }

    bool doorOpenedBy(ESM::RefNum door, ESM::RefNum actor, int lockLevel)
    {
        return !openedDoors().empty() && isAvatar(actor) && openedDoors().opened(door, keyOf(actor), lockLevel);
    }

    namespace
    {
        std::string& ownCharacter()
        {
            static std::string sCharacter;
            return sCharacter;
        }
    }

    void setOwnCharacter(const std::string& character)
    {
        ownCharacter() = character;
    }

    namespace
    {
        struct ServerClock // finding 1525
        {
            bool mKnown = false;
            double mMs = 0;
            std::chrono::steady_clock::time_point mAt;
        };

        ServerClock& serverClock()
        {
            static ServerClock sClock;
            return sClock;
        }
    }

    void setServerClock(double ms)
    {
        serverClock() = { true, ms, std::chrono::steady_clock::now() };
    }

    int sharedAwarenessRoll(std::string_view observerRecord)
    {
        const ServerClock& clock = serverClock();
        if (!clock.mKnown)
            return -1;
        const std::chrono::duration<double, std::milli> since = std::chrono::steady_clock::now() - clock.mAt;
        return awarenessRoll(observerRecord, static_cast<std::int64_t>(clock.mMs + since.count()));
    }

    std::string characterOf(ESM::RefNum actor, bool localPlayer)
    {
        if (localPlayer)
            return ownCharacter();
        const auto it = avatarKeys().find(actor);
        return it == avatarKeys().end() ? std::string() : it->second;
    }

    namespace
    {
        std::map<ESM::RefNum, std::vector<WornRoll>>& wornRolls() // finding 916
        {
            static std::map<ESM::RefNum, std::vector<WornRoll>> sRolls;
            return sRolls;
        }
    }

    void setWornRolls(ESM::RefNum actor, std::vector<WornRoll> rolls)
    {
        if (rolls.empty())
            wornRolls().erase(actor);
        else
            wornRolls()[actor] = std::move(rolls);
    }

    const std::vector<WornRoll>* wornRollsOf(ESM::RefNum actor)
    {
        const auto it = wornRolls().find(actor);
        return it == wornRolls().end() ? nullptr : &it->second;
    }

    void setAvatarKey(ESM::RefNum avatar, const std::string& character)
    {
        if (character.empty())
            return;
        // Marks and grudges filed under the body's fallback key before the character was known
        // move to the character, or its CrimeCleared would miss them.
        const std::string old = keyOf(avatar);
        avatarKeys()[avatar] = character;
        keyBodies()[character] = avatar;
        if (old == character)
            return;
        keyBodies().erase(old);
        personalDispositions().rename(old, character);
        avatarDreads().rename(old, character);
        openedDoors().rename(old, character);
        if (const auto m = crimeMarks().find(old); m != crimeMarks().end())
        {
            const CrimeMarks moved = m->second;
            crimeMarks().erase(m);
            CrimeMarks& to = crimeMarks()[character];
            to.mLast = std::max(to.mLast, moved.mLast);
            to.mPaid = std::max(to.mPaid, moved.mPaid);
        }
        for (auto& entry : crimeOffenders())
            if (entry.second == old)
                entry.second = character;
        if (const auto g = grudges().find(old); g != grudges().end())
        {
            const Grudges moved = std::move(g->second);
            grudges().erase(g);
            Grudges& to = grudges()[character];
            for (const auto& [witness, fight] : moved)
            {
                int& f = to[witness];
                f = std::max(f, fight);
            }
        }
        for (auto& [witness, crimes] : witnessCrimes())
        {
            const auto c = crimes.find(old);
            if (c == crimes.end())
                continue;
            const WitnessCrime moved = c->second;
            crimes.erase(c);
            WitnessCrime& to = crimes[character];
            to.mCrimeId = std::max(to.mCrimeId, moved.mCrimeId);
            to.mDisposition += moved.mDisposition;
            to.mPermanent += moved.mPermanent;
        }
    }

    ESM::RefNum avatarBodyOf(const std::string& character)
    {
        const auto it = keyBodies().find(character);
        return it == keyBodies().end() ? ESM::RefNum() : it->second;
    }

    void noteCrimeOffender(int crimeId, ESM::RefNum offender)
    {
        // ponytail: one entry per witnessed crime, freed only on clearAvatars; ids are tiny
        // and a session sees hundreds, not millions.
        const std::string key = keyOf(offender);
        keyBodies().try_emplace(key, offender); // a fallback key's body, for avatarBodyOf
        crimeOffenders()[crimeId] = key;
        CrimeMarks& m = crimeMarks()[key];
        m.mLast = std::max(m.mLast, crimeId);
    }

    std::string crimeOffender(int crimeId)
    {
        const auto it = crimeOffenders().find(crimeId);
        return it == crimeOffenders().end() ? std::string() : it->second;
    }

    int avatarPaidCrimeId(const std::string& character)
    {
        const auto it = crimeMarks().find(character);
        return it == crimeMarks().end() ? -1 : it->second.mPaid;
    }

    void recordCharacterCrimePaid(const std::string& character)
    {
        const auto it = crimeMarks().find(character);
        if (it != crimeMarks().end())
            it->second.mPaid = it->second.mLast;
        const auto g = grudges().find(character);
        if (g == grudges().end())
            return;
        const ESM::RefNum body = avatarBodyOf(character);
        if (body.isSet())
            for (const auto& entry : g->second)
                settled()[entry.first].push_back(body);
        grudges().erase(g);
    }

    void recordAvatarCrimePaid(ESM::RefNum avatar)
    {
        recordCharacterCrimePaid(keyOf(avatar));
    }

    void addAvatarGrudge(ESM::RefNum witness, ESM::RefNum avatar, int fight)
    {
        const std::string key = keyOf(avatar);
        keyBodies().try_emplace(key, avatar); // a fallback key's body, for avatarBodyOf
        int& g = grudges()[key][witness];
        g = std::max(g, fight);
    }

    void forgiveAvatarGrudge(ESM::RefNum witness, const std::string& character)
    {
        const auto g = grudges().find(character);
        if (g == grudges().end())
            return;
        g->second.erase(witness);
        if (g->second.empty())
            grudges().erase(g);
    }

    int avatarGrudge(ESM::RefNum witness, ESM::RefNum avatar)
    {
        if (grudges().empty())
            return 0;
        const auto g = grudges().find(keyOf(avatar));
        if (g == grudges().end())
            return 0;
        const auto it = g->second.find(witness);
        return it == g->second.end() ? 0 : it->second;
    }

    std::vector<ESM::RefNum> takeSettledGrudges(ESM::RefNum witness)
    {
        std::vector<ESM::RefNum> out;
        if (settled().empty())
            return out;
        const auto it = settled().find(witness);
        if (it == settled().end())
            return out;
        out.swap(it->second);
        settled().erase(it);
        return out;
    }

    void noteWitnessCrime(ESM::RefNum witness, ESM::RefNum avatar, int crimeId, int disposition, int permanent)
    {
        if (!witness.isSet() || !avatar.isSet())
            return;
        const std::string key = keyOf(avatar);
        keyBodies().try_emplace(key, avatar); // a fallback key's body, for avatarBodyOf
        auto& all = witnessCrimes();
        // ponytail: bounded like noteAvatarHit; a region with 4096 alarmed witnesses forgets.
        if (all.size() >= 4096 && all.find(witness) == all.end())
            all.clear();
        WitnessCrimes& crimes = all[witness];
        WitnessCrime& c = crimes[key];
        // Once per (witness, criminal) crime, not per frame (a guard's pursuit re-notes it).
        if (c.mCrimeId == -1)
            Log(Debug::Info) << "[mp] witness " << witness.mIndex << " remembers a crime of avatar "
                             << avatar.mIndex << " (" << crimes.size() << " criminal(s))";
        c.mCrimeId = std::max(c.mCrimeId, crimeId);
        c.mDisposition += disposition;
        c.mPermanent += permanent;
    }

    int witnessCrimeId(ESM::RefNum witness, ESM::RefNum avatar)
    {
        if (witnessCrimes().empty())
            return -1;
        const WitnessCrime* c = findWitnessCrime(witness, keyOf(avatar));
        return c ? c->mCrimeId : -1;
    }

    int witnessCrimeDisposition(ESM::RefNum witness, ESM::RefNum avatar)
    {
        if (witnessCrimes().empty())
            return 0;
        const WitnessCrime* c = findWitnessCrime(witness, keyOf(avatar));
        return c ? c->mDisposition + c->mPermanent : 0;
    }

    void setPersonalDisposition(ESM::RefNum npc, ESM::RefNum avatar, int modifier)
    {
        if (npc.isSet() && avatar.isSet())
            personalDispositions().set(npc, keyOf(avatar), modifier);
    }

    int personalDisposition(ESM::RefNum npc, ESM::RefNum avatar)
    {
        return personalDispositions().knows(npc) ? personalDispositions().get(npc, keyOf(avatar)) : 0;
    }

    void setAvatarDread(ESM::RefNum npc, ESM::RefNum avatar, int flee)
    {
        if (npc.isSet() && avatar.isSet())
            avatarDreads().set(npc, keyOf(avatar), std::max(0, flee));
    }

    int avatarDread(ESM::RefNum npc, ESM::RefNum avatar)
    {
        return avatarDreads().knows(npc) ? avatarDreads().get(npc, keyOf(avatar)) : 0;
    }

    bool hasWitnessCrimes(ESM::RefNum witness)
    {
        if (witnessCrimes().empty())
            return false;
        const auto w = witnessCrimes().find(witness);
        if (w == witnessCrimes().end())
            return false;
        for (const auto& entry : w->second)
            if (entry.second.mCrimeId != -1)
                return true;
        return false;
    }

    std::vector<std::string> witnessCrimeCharacters(ESM::RefNum witness)
    {
        std::vector<std::string> out;
        if (witnessCrimes().empty())
            return out;
        const auto w = witnessCrimes().find(witness);
        if (w == witnessCrimes().end())
            return out;
        for (const auto& entry : w->second)
            if (entry.second.mCrimeId != -1)
                out.push_back(entry.first);
        return out;
    }

    std::vector<std::string> takePaidWitnessCrimes(ESM::RefNum witness, int sharedPaidCrimeId)
    {
        std::vector<std::string> out;
        if (witnessCrimes().empty())
            return out;
        const auto w = witnessCrimes().find(witness);
        if (w == witnessCrimes().end())
            return out;
        for (auto it = w->second.begin(); it != w->second.end();)
        {
            WitnessCrime& c = it->second;
            if (c.mCrimeId != -1 && c.mCrimeId <= std::max(sharedPaidCrimeId, avatarPaidCrimeId(it->first)))
            {
                out.push_back(it->first);
                c.mCrimeId = -1;
                c.mDisposition = 0; // restore the disposition toward THIS character only
            }
            if (c.mCrimeId == -1 && c.mPermanent == 0)
                it = w->second.erase(it);
            else
                ++it;
        }
        if (w->second.empty())
            witnessCrimes().erase(w);
        return out;
    }

    void clearAvatars()
    {
        ++sAvatarGeneration;
        avatars().clear();
        unharmedAvatars().clear();
        knownWerewolfAvatars().clear();
        calmsOfAvatars().clear(); // finding 620
        avatarClaws().clear(); // finding 596
        crimeOffenders().clear();
        crimeMarks().clear();
        avatarKeys().clear();
        wornRolls().clear(); // finding 916
        keyBodies().clear();
        grudges().clear();
        settled().clear();
        witnessCrimes().clear();
        personalDispositions().clear();
        avatarDreads().clear();
        openedDoors().clear();
    }

    void recordMagicHit(const MagicHit& hit)
    {
        keepNewest(pending(), hit, sMaxPending); // finding 1327
    }

    namespace
    {
        struct Arrest
        {
            ESM::RefNum mAvatar;
            ESM::RefNum mGuard;
        };
        std::vector<Arrest>& arrests()
        {
            static std::vector<Arrest> v;
            return v;
        }
    }

    namespace
    {
        ArrestPrompts<ESM::RefNum>& arrestPrompts()
        {
            static ArrestPrompts<ESM::RefNum> p;
            return p;
        }
        double promptClock()
        {
            return std::chrono::duration<double>(std::chrono::steady_clock::now().time_since_epoch()).count();
        }
    }

    bool arrestPromptPending(ESM::RefNum avatar, ESM::RefNum guard)
    {
        return arrestPrompts().pending(avatar, guard, promptClock(), avatarBounty(avatar));
    }

    void recordArrest(ESM::RefNum avatar, ESM::RefNum guard)
    {
        // OT3-1083: every arrival opens the guard's prompt window, the rate-limited forward or
        // not -- in single player the arrival IS the dialogue, so no blow lands before it.
        arrestPrompts().reached(avatar, guard, promptClock());
        if (!arrestForwards().due(avatar, promptClock()))
            return;
        if (arrests().size() >= sMaxPending)
            return;
        arrests().push_back({ avatar, guard });
        Log(Debug::Info) << "[mp] guard " << guard.mIndex << " reached wanted avatar " << avatar.mIndex;
    }

    std::vector<ESM::RefNum> takeArrestsFor(ESM::RefNum avatar)
    {
        std::vector<ESM::RefNum> out;
        auto& q = arrests();
        for (auto it = q.begin(); it != q.end();)
        {
            if (it->mAvatar == avatar)
            {
                out.push_back(it->mGuard);
                it = q.erase(it);
            }
            else
                ++it;
        }
        return out;
    }

    namespace
    {
        std::vector<Crime>& crimes()
        {
            static std::vector<Crime> v;
            return v;
        }
        struct Murder
        {
            ESM::RefNum mAvatar;
            ESM::RefNum mVictim;
        };
        std::vector<Murder>& murders()
        {
            static std::vector<Murder> v;
            return v;
        }
    }

    void recordMurder(ESM::RefNum avatar, ESM::RefNum victim)
    {
        if (!avatar.isSet() || !victim.isSet())
            return;
        if (murders().size() >= sMaxPending)
            return;
        murders().push_back({ avatar, victim });
        Log(Debug::Info) << "[mp] avatar " << avatar.mIndex << " murdered " << victim.toString();
    }

    namespace
    {
        std::vector<ESM::RefNum>& knockouts()
        {
            static std::vector<ESM::RefNum> v;
            return v;
        }
    }

    void recordKnockout(ESM::RefNum actor)
    {
        if (!actor.isSet() || knockouts().size() >= sMaxPending)
            return;
        knockouts().push_back(actor);
    }

    std::vector<ESM::RefNum> takeKnockouts()
    {
        std::vector<ESM::RefNum> out;
        out.swap(knockouts());
        return out;
    }

    namespace
    {
        struct PendingStuckArrow
        {
            ESM::RefNum mAvatar;
            StuckArrow mArrow;
        };
        std::vector<PendingStuckArrow>& stuckArrows()
        {
            static std::vector<PendingStuckArrow> v;
            return v;
        }
    }

    void recordStuckArrow(ESM::RefNum avatar, ESM::RefNum victim, std::string item)
    {
        if (!avatar.isSet() || !victim.isSet() || item.empty())
            return;
        if (stuckArrows().size() >= sMaxPending)
            return;
        stuckArrows().push_back({ avatar, { victim, std::move(item) } });
    }

    namespace
    {
        std::vector<std::pair<ESM::RefNum, MagicNews>>& avatarMagic()
        {
            static std::vector<std::pair<ESM::RefNum, MagicNews>> v;
            return v;
        }
    }

    void noteAvatarMagic(ESM::RefNum avatar, MagicNews news)
    {
        auto& q = avatarMagic();
        if (q.size() >= sMaxPending) // nobody took them: a body without its player
            q.erase(q.begin());
        q.emplace_back(avatar, std::move(news));
    }

    std::vector<MagicNews> takeAvatarMagic(ESM::RefNum avatar)
    {
        std::vector<MagicNews> out;
        auto& q = avatarMagic();
        for (auto it = q.begin(); it != q.end();)
        {
            if (it->first == avatar)
            {
                out.push_back(std::move(it->second));
                it = q.erase(it);
            }
            else
                ++it;
        }
        return out;
    }

    namespace
    {
        struct CriticalBlow
        {
            ESM::RefNum mAvatar;
            ESM::RefNum mVictim;
            int mCues;
        };
        std::vector<CriticalBlow>& criticalBlows()
        {
            static std::vector<CriticalBlow> v;
            return v;
        }
    }

    void noteCriticalBlow(ESM::RefNum avatar, ESM::RefNum victim, int cues)
    {
        auto& q = criticalBlows();
        if (q.size() >= 64) // nobody took them: a victim without the script
            q.erase(q.begin());
        q.push_back({ avatar, victim, cues });
    }

    int takeCriticalBlow(ESM::RefNum avatar, ESM::RefNum victim)
    {
        auto& q = criticalBlows();
        for (auto it = q.begin(); it != q.end(); ++it)
        {
            if (it->mAvatar != avatar || it->mVictim != victim)
                continue;
            const int cues = it->mCues;
            q.erase(it);
            return cues;
        }
        return 0;
    }

    std::vector<StuckArrow> takeStuckArrowsFor(ESM::RefNum avatar)
    {
        std::vector<StuckArrow> out;
        auto& q = stuckArrows();
        for (auto it = q.begin(); it != q.end();)
        {
            if (it->mAvatar == avatar)
            {
                out.push_back(std::move(it->mArrow));
                it = q.erase(it);
            }
            else
                ++it;
        }
        return out;
    }

    namespace
    {
        std::vector<std::pair<ESM::RefNum, HeldStrike>>& heldStrikes()
        {
            static std::vector<std::pair<ESM::RefNum, HeldStrike>> v;
            return v;
        }
    }

    void recordHeldStrike(ESM::RefNum avatar, HeldStrike strike)
    {
        if (!avatar.isSet() || !strike.mVictim.isSet()
            || (!strike.mIndirect && (strike.mItem.empty() || strike.mIndexes.empty()))
            || heldStrikes().size() >= sMaxPending)
            return;
        heldStrikes().emplace_back(avatar, std::move(strike));
    }

    std::vector<HeldStrike> takeHeldStrikesFor(ESM::RefNum avatar)
    {
        std::vector<HeldStrike> out;
        auto& q = heldStrikes();
        for (auto it = q.begin(); it != q.end();)
        {
            if (it->first == avatar)
            {
                out.push_back(std::move(it->second));
                it = q.erase(it);
            }
            else
                ++it;
        }
        return out;
    }

    std::vector<ESM::RefNum> takeMurdersFor(ESM::RefNum avatar)
    {
        std::vector<ESM::RefNum> out;
        auto& q = murders();
        for (auto it = q.begin(); it != q.end();)
        {
            if (it->mAvatar == avatar)
            {
                out.push_back(it->mVictim);
                it = q.erase(it);
            }
            else
                ++it;
        }
        return out;
    }

    namespace
    {
        constexpr std::size_t sMaxForkAssaults = 256;
        std::vector<std::pair<ESM::RefNum, ESM::RefNum>>& forkAssaults()
        {
            static std::vector<std::pair<ESM::RefNum, ESM::RefNum>> v;
            return v;
        }
    }

    void noteForkAssault(ESM::RefNum variant, ESM::RefNum avatar)
    {
        if (!variant.isSet() || !avatar.isSet() || forkAssaulted(variant, avatar))
            return;
        auto& v = forkAssaults();
        if (v.size() >= sMaxForkAssaults)
            v.erase(v.begin());
        v.emplace_back(variant, avatar);
        Log(Debug::Info) << "[mp] fork assault: avatar " << avatar.mIndex << " struck " << variant.toString()
                         << " first";
    }

    bool forkAssaulted(ESM::RefNum variant, ESM::RefNum avatar)
    {
        const auto& v = forkAssaults();
        return std::find(v.begin(), v.end(), std::make_pair(variant, avatar)) != v.end();
    }

    namespace
    {
        std::unordered_map<ESM::RefNum, ESM::RefNum, RefNumHash, RefNumEq>& summoners()
        {
            static std::unordered_map<ESM::RefNum, ESM::RefNum, RefNumHash, RefNumEq> m;
            return m;
        }
    }

    void noteSummon(ESM::RefNum creature, ESM::RefNum summoner)
    {
        auto& m = summoners();
        if (m.size() > 4096)
            m.clear(); // a session's worth of summons; never a leak
        m[creature] = summoner;
    }

    ESM::RefNum summonerOf(ESM::RefNum creature)
    {
        const auto it = summoners().find(creature);
        return it == summoners().end() ? ESM::RefNum{} : it->second;
    }

    void setServedPlayer(ESM::RefNum creature, int player)
    {
        auto& m = servedPlayers();
        if (player <= 0)
        {
            m.erase(creature);
            return;
        }
        if (m.size() > 4096)
            m.clear(); // expired summons, as in noteSummon; the living are noted again within a second
        m[creature] = player;
    }

    int servedPlayer(ESM::RefNum creature)
    {
        const auto& m = servedPlayers();
        if (m.empty())
            return 0;
        const auto it = m.find(creature);
        return it == m.end() ? 0 : it->second;
    }

    void recordCrime(ESM::RefNum avatar, int bounty, std::string kind, std::string faction)
    {
        auto& av = avatars();
        const auto it = av.find(avatar);
        if (it == av.end())
            return;
        it->second = std::max(0, it->second + bounty);
        if (crimes().size() >= sMaxPending)
            return;
        crimes().push_back({ avatar, bounty, std::move(kind), std::move(faction) });
        Log(Debug::Info) << "[mp] avatar " << avatar.mIndex << " committed " << crimes().back().mKind << " bounty +" << bounty;
    }

    std::vector<Crime> takeCrimesFor(ESM::RefNum avatar)
    {
        std::vector<Crime> out;
        auto& q = crimes();
        for (auto it = q.begin(); it != q.end();)
        {
            if (it->mAvatar == avatar)
            {
                out.push_back(*it);
                it = q.erase(it);
            }
            else
                ++it;
        }
        return out;
    }

    namespace
    {
        bool& localSummons()
        {
            // OFF FROM THE FIRST FRAME ON A MULTIPLAYER CLIENT. The Lua side used to switch this
            // off once the server said "this world is simulated" -- but the starting cells load
            // (and their levelled lists roll) while the socket is still connecting, so every
            // client began the game with a private, unhittable copy of each wild creature near
            // the spawn point, standing beside the peer's real one. The sim peer (OPENMW_MP_SYSTEM)
            // is the process that rolls them; singleplayer has no URL and keeps vanilla.
            static bool v = !(std::getenv("OPENMW_MP_URL") != nullptr && std::getenv("OPENMW_MP_SYSTEM") == nullptr);
            return v;
        }
    }

    void setLocalSummons(bool enabled)
    {
        localSummons() = enabled;
    }

    bool localSummonsEnabled()
    {
        return localSummons();
    }

    namespace
    {
        bool sDifficultySet = false;
        int sDifficulty = 0;
    }

    namespace
    {
        std::atomic<bool> sPlayerCollision{ true };
    }

    void setPlayerCollision(bool on)
    {
        sPlayerCollision.store(on, std::memory_order_relaxed);
    }

    bool playerCollision()
    {
        return sPlayerCollision.load(std::memory_order_relaxed);
    }

    void setDifficultyOverride(int difficulty)
    {
        // Same range the settings sanitizer clamps the slider to.
        sDifficulty = std::clamp(difficulty, -500, 500);
        sDifficultySet = true;
    }

    int effectiveDifficulty(int local)
    {
        return sDifficultySet ? sDifficulty : local;
    }

    namespace
    {
        float sFallOwed = 0.f;
        bool sFallKnockdown = false;
    }

    void recordFallKnockdown()
    {
        sFallKnockdown = true;
    }

    bool takeFallKnockdown()
    {
        const bool kd = sFallKnockdown;
        sFallKnockdown = false;
        return kd;
    }

    namespace
    {
        std::map<ESM::RefNum, std::chrono::steady_clock::time_point> sForgivenFalls; // finding 2382: until when
    }

    void forgiveFall(ESM::RefNum ref)
    {
        const auto now = std::chrono::steady_clock::now();
        std::erase_if(sForgivenFalls, [&](const auto& f) { return f.second <= now; });
        if (isSimPeer())
            sForgivenFalls[ref] = now + std::chrono::seconds(10);
    }

    bool takeForgivenFall(ESM::RefNum ref)
    {
        const auto it = sForgivenFalls.find(ref);
        if (it == sForgivenFalls.end())
            return false;
        const bool free = it->second > std::chrono::steady_clock::now();
        sForgivenFalls.erase(it);
        return free;
    }

    void recordFall(float healthLost)
    {
        if (healthLost > 0.f)
            sFallOwed += healthLost;
    }

    float takeFall()
    {
        const float owed = sFallOwed;
        sFallOwed = 0.f;
        return owed;
    }

    namespace
    {
        float sSelfScriptLoss[3] = { 0.f, 0.f, 0.f }; // OT3-622: health, (magicka), fatigue
    }

    void recordSelfScriptLoss(int index, float loss)
    {
        if (index >= 0 && index < 3 && loss > 0.f && std::isfinite(loss))
            sSelfScriptLoss[index] += loss;
    }

    float takeSelfScriptLoss(int index)
    {
        if (index < 0 || index >= 3)
            return 0.f;
        const float owed = sSelfScriptLoss[index];
        sSelfScriptLoss[index] = 0.f;
        return owed;
    }

    namespace
    {
        float sSelfScriptLossShown[3] = { 0.f, 0.f, 0.f }; // OT3-1031: applied locally as well
    }

    void recordSelfScriptLossShown(int index, float shown)
    {
        if (index >= 0 && index < 3 && shown > 0.f && std::isfinite(shown))
            sSelfScriptLossShown[index] += shown;
    }

    float takeSelfScriptLossShown(int index)
    {
        if (index < 0 || index >= 3)
            return 0.f;
        const float shown = sSelfScriptLossShown[index];
        sSelfScriptLossShown[index] = 0.f;
        return shown;
    }

    float claimOwnLoss(int index, float current, float after)
    {
        // Health stops at zero; fatigue may go below it (a knockdown), but the claim is a loss
        // off the avatar's bar, which the server clamps at 0 too.
        const float loss = index == 0 ? current - std::max(after, 0.f) : current - after;
        recordSelfScriptLoss(index, loss);
        const float shown = ownLossShown(index, current, after);
        if (shown != current)
            recordSelfScriptLossShown(index, loss);
        return shown;
    }

    namespace
    {
        std::vector<ProjectileLaunch> sProjectileLaunches;
    }

    void noteProjectileLaunch(
        std::string kind, std::string id, float px, float py, float pz, float dx, float dy, float dz, float speed,
        ESM::RefNum actor)
    {
        if (sProjectileLaunches.size() >= kMaxProjectileLaunches)
            sProjectileLaunches.erase(sProjectileLaunches.begin());
        ProjectileLaunch l;
        l.mActor = actor;
        l.mKind = std::move(kind);
        l.mId = std::move(id);
        l.mPos[0] = px;
        l.mPos[1] = py;
        l.mPos[2] = pz;
        l.mDir[0] = dx;
        l.mDir[1] = dy;
        l.mDir[2] = dz;
        l.mSpeed = speed;
        sProjectileLaunches.push_back(std::move(l));
    }

    std::vector<ProjectileLaunch> takeProjectileLaunches()
    {
        std::vector<ProjectileLaunch> out;
        out.swap(sProjectileLaunches);
        return out;
    }

    bool isClient()
    {
        static const bool v = std::getenv("OPENMW_MP_URL") != nullptr && std::getenv("OPENMW_MP_SYSTEM") == nullptr;
        return v;
    }

    bool isSimPeer()
    {
        static const bool v = std::getenv("OPENMW_MP_URL") != nullptr && std::getenv("OPENMW_MP_SYSTEM") != nullptr;
        return v;
    }

    namespace
    {
        ViewHolds<ESM::RefNum>& viewHolds()
        {
            static ViewHolds<ESM::RefNum> v;
            return v;
        }
    }

    void holdView(ESM::RefNum ref, bool own)
    {
        if (isClient() && ref.isSet())
            viewHolds().hold(ref, own);
    }

    std::optional<bool> releaseView(ESM::RefNum ref)
    {
        return viewHolds().release(ref);
    }

    bool viewHeldToggle(const MWWorld::Ptr& ptr, bool on)
    {
        if (!viewHolds().any() || ptr.isEmpty() || !ptr.isInCell())
            return false;
        const ESM::RefNum ref = ptr.getCellRef().getRefNum();
        const auto what = viewHolds().toggle(ref, on);
        if (what == ViewHolds<ESM::RefNum>::Toggle::Free)
            return false;
        if (what == ViewHolds<ESM::RefNum>::Toggle::Changed)
        {
            ScriptNote note{ "enable", ref, on, {}, 1, cellKeyOf(*ptr.getCell()) };
            note.mHeld = true;
            recordScriptNote(std::move(note));
        }
        return true;
    }

    const bool* viewHeldState(const MWWorld::Ptr& ptr)
    {
        if (!viewHolds().any() || ptr.isEmpty())
            return nullptr;
        return viewHolds().own(ptr.getCellRef().getRefNum());
    }

    bool keepsWayOut(const MWWorld::Ptr& ptr)
    {
        if (!isClient() || ptr.isEmpty() || !ptr.isInCell() || ptr.getType() != ESM::Door::sRecordId)
            return false;
        const MWWorld::CellStore* const cell = ptr.getCell();
        const MWWorld::Ptr player = MWBase::Environment::get().getWorld()->getPlayerPtr();
        if (cell->isExterior() || !player.isInCell() || player.getCell() != cell)
            return false;
        std::vector<RoomDoor> doors;
        std::size_t which = static_cast<std::size_t>(-1);
        for (const MWWorld::LiveCellRef<ESM::Door>& door : cell->getReadOnlyDoors().mList)
        {
            if (!door.mRef.getTeleport() || door.isDeleted())
                continue;
            const ESM::RefNum ref = door.mRef.getRefNum();
            if (ref == ptr.getCellRef().getRefNum())
                which = doors.size();
            const bool* const own = viewHolds().own(ref);
            doors.push_back({ door.mRef.getDestCell().is<ESM::ESM3ExteriorCellRefId>(),
                own != nullptr ? *own : door.mData.isEnabled() });
        }
        return lastWayOut(doors, which);
    }

    namespace
    {
        // OT3-875: the interior a ptr stands in, nullptr for the exterior's one room (and a ptr in
        // no cell), as physicssystem.cpp roomOfCell gives the exterior room 0.
        const MWWorld::CellStore* roomCellOf(const MWWorld::Ptr& ptr)
        {
            if (ptr.isEmpty() || !ptr.isInCell())
                return nullptr;
            const MWWorld::CellStore* cell = ptr.getCell();
            return cell->isExterior() ? nullptr : cell;
        }
    }

    bool roomsMeet(const MWWorld::Ptr& a, const MWWorld::Ptr& b)
    {
        if (!isSimPeer())
            return true;
        return roomCellOf(a) == roomCellOf(b);
    }

    namespace
    {
        bool chaseOutdoors(const MWWorld::Ptr& actor, const MWWorld::Ptr& target)
        {
            return isSimPeer() && isAvatar(target.getCellRef().getRefNum()) && actor.isInCell() && target.isInCell()
                && roomCellOf(actor) == nullptr && roomCellOf(target) == nullptr;
        }

        float distSqr(const MWWorld::Ptr& a, const MWWorld::Ptr& b)
        {
            return (a.getRefData().getPosition().asVec3() - b.getRefData().getPosition().asVec3()).length2();
        }
    }

    bool chaseLost(const MWWorld::Ptr& actor, const MWWorld::Ptr& target)
    {
        return chaseOutdoors(actor, target)
            && chaseLost(distSqr(actor, target), static_cast<float>(Settings::game().mActorsProcessingRange));
    }

    bool chasePicks(const MWWorld::Ptr& actor, const MWWorld::Ptr& target)
    {
        return !chaseOutdoors(actor, target)
            || chasePicks(distSqr(actor, target), static_cast<float>(Settings::game().mActorsProcessingRange));
    }

    namespace
    {
        int sHookSleep = 0; // OT3-714: 0 off, 1 sleeping, 2 woken by WakeUpPC
    }

    void setHookSleep(bool on)
    {
        sHookSleep = on ? 1 : 0;
    }

    int hookSleepState()
    {
        return sHookSleep;
    }

    bool wakeHookSleep()
    {
        if (sHookSleep != 1)
            return false;
        sHookSleep = 2;
        return true;
    }

    namespace
    {
        double sSleptHours = 0;
    }

    void noteSleptHours(double hours)
    {
        if (isClient() && hours > 0)
            sSleptHours += hours;
    }

    double takeSleptHours()
    {
        return std::exchange(sSleptHours, 0.0);
    }

    static std::vector<ESM::RefId> sRolledRegions;

    void setRolledRegions(std::vector<ESM::RefId> regions)
    {
        sRolledRegions = std::move(regions);
    }

    bool keepsToldWeather(const ESM::RefId& region)
    {
        return isClient() && std::find(sRolledRegions.begin(), sRolledRegions.end(), region) == sRolledRegions.end();
    }
    // end rolled regions

    namespace
    {
        std::vector<ScriptNote>& scriptNotes()
        {
            static std::vector<ScriptNote> v;
            return v;
        }
    }

    namespace
    {
        std::vector<ESM::RefNum>& scriptPlaced()
        {
            static std::vector<ESM::RefNum> v;
            return v;
        }
    }

    void markScriptPlaced(ESM::RefNum ref)
    {
        auto& v = scriptPlaced();
        if (v.size() >= 256)
            v.erase(v.begin());
        v.push_back(ref);
    }

    namespace
    {
        std::vector<ESM::RefNum>& disposedRefs()
        {
            static std::vector<ESM::RefNum> v;
            return v;
        }
    }

    void markDisposed(ESM::RefNum ref)
    {
        auto& v = disposedRefs();
        if (v.size() >= 64)
            v.erase(v.begin());
        v.push_back(ref);
    }

    std::vector<ESM::RefNum> takeDisposed()
    {
        std::vector<ESM::RefNum> out;
        out.swap(disposedRefs());
        return out;
    }

    bool takeScriptPlaced(ESM::RefNum ref)
    {
        auto& v = scriptPlaced();
        for (auto it = v.begin(); it != v.end(); ++it)
            if (*it == ref)
            {
                v.erase(it);
                return true;
            }
        return false;
    }

    namespace
    {
        constexpr std::size_t sMaxEffectNotes = 512;
    }
    bool isEffectKind(std::string_view kind);

    void recordScriptNote(ScriptNote note)
    {
        // Singleplayer has nobody to tell and nothing draining the queue. Larger than the other
        // queues: Startup alone disables ~100 refs before the socket has joined and drained once.
        constexpr std::size_t sMaxNotes = 2048;
        static const bool mp = std::getenv("OPENMW_MP_URL") != nullptr;
        if (!mp || scriptNotes().size() >= sMaxNotes)
            return;
        // OT3-987: an object being placed (a Lua teleport out of the draft cell or a container)
        // is enabled by its placement, not toggled by a script: nothing to relay.
        if (note.mKind == "enable" && placing())
            return;
        // A package completion is a level, not a count (backlog 221/413): a wanderer whose
        // package ends every few seconds must not fill the queue with the same ref while nothing
        // has drained it -- one pending aidone per actor is all the poller on the other side reads.
        if (note.mKind == "aidone")
        {
            for (const ScriptNote& pending : scriptNotes())
                if (pending.mKind == "aidone" && pending.mRef == note.mRef)
                    return;
        }
        // OT3-286/283: which script, and for whom. Stamped here so no producer has to know.
        if (note.mScript.empty())
            note.mScript = runningScript();
        if (note.mBy == 0)
            note.mBy = currentCauser();
        // OT3-307: a pose is a level as well (Rotate / Move run every frame): one pending pose
        // per ref, the latest. A loop sound restarted every frame (a headless GetSoundPlaying)
        // is one pending note per (ref, sound).
        if (note.mKind == "pose" || note.mKind == "soundloop")
        {
            for (ScriptNote& pending : scriptNotes())
                if (pending.mKind == note.mKind && pending.mRef == note.mRef && pending.mRecordId == note.mRecordId)
                {
                    pending = std::move(note);
                    return;
                }
        }
        // OT3-286: a script effect is a level per (kind, ref, item), not a count of calls: a
        // script that runs AddItem / MoveWorld / AiWander every frame leaves ONE pending note
        // (counts summed for items, the latest args otherwise) until the queue drains. And the
        // effects share a smaller cap, so a flood of them never starves the enable notes.
        if (isEffectKind(note.mKind))
        {
            std::size_t effects = 0;
            for (ScriptNote& pending : scriptNotes())
            {
                if (!isEffectKind(pending.mKind))
                    continue;
                ++effects;
                if (pending.mKind == note.mKind && pending.mRef == note.mRef && pending.mRecordId == note.mRecordId
                    && pending.mBy == note.mBy)
                {
                    // OT3-291: a relative order (ModFight, ModHealth) accumulates like an item count.
                    const bool relative = note.mRecordId.rfind("mod", 0) == 0
                        && (note.mKind == "aisetting" || note.mKind == "stat");
                    const int count = (note.mKind == "additem" || note.mKind == "removeitem" || relative)
                        ? pending.mCount + note.mCount
                        : note.mCount;
                    const float value = relative ? pending.mValue + note.mValue : note.mValue;
                    pending = std::move(note);
                    pending.mCount = count;
                    pending.mValue = value;
                    return;
                }
            }
            if (effects >= sMaxEffectNotes)
                return;
        }
        scriptNotes().push_back(std::move(note));
    }

    bool isEffectKind(std::string_view kind)
    {
        return kind == "additem" || kind == "removeitem" || kind == "setdelete" || kind == "lock" || kind == "unlock"
            || kind == "kill" || kind == "move" || kind == "ai" || kind == "combat"
            // OT3-291: order-only kinds (ordersPuppet)
            || kind == "aisetting" || kind == "cast" || kind == "spell" || kind == "stat" || kind == "resurrect"
            || kind == "werewolf" // OT3-1652
            || kind == "drop" // OT3-1659
            || kind == "arm"; // OT3-1665
    }

    bool ordersPuppet(const MWWorld::Ptr& target)
    {
        if (!isClient() || target.isEmpty() || !target.isInCell())
            return false;
        const ESM::RefNum ref = target.getCellRef().getRefNum();
        if (!isPuppet(ref) || isPlayerPuppet(ref))
            return false;
        const std::string& script = runningScript();
        if (script.empty() || script[0] == '@') // outside a script, a dialogue result, "@activate"
            return false;
        return scriptClassOf(script) == ScriptClass::Client;
    }

    // OT3-1063 finding 147 (deferredorders.hpp): the orders a client-class script made on an
    // actor before the holder's stream marked it a puppet, kept for that mark.
    namespace
    {
        DeferredOrders<ESM::RefNum, ScriptNote, RefNumHash, RefNumEq>& deferredOrders()
        {
            static DeferredOrders<ESM::RefNum, ScriptNote, RefNumHash, RefNumEq> s;
            return s;
        }
    }

    bool defersOrder(const MWWorld::Ptr& target)
    {
        if (target.isEmpty() || !target.isInCell())
            return false;
        const ESM::RefNum ref = target.getCellRef().getRefNum();
        const std::string& script = runningScript();
        // Outside a script or in a dialogue result ("@..."): never an order (ordersPuppet's rule).
        const ScriptClass cls
            = (script.empty() || script[0] == '@') ? ScriptClass::Unclassified : scriptClassOf(script);
        // An empty table classifies nothing (Unclassified): the class table is off or not here yet.
        // A content ref only: a runtime actor's RefNum is this engine's own number (a holder's
        // spawn is marked as it is made), and a later object could reuse it.
        return defersOrderWhen(isClient(), cls != ScriptClass::Unclassified, cls == ScriptClass::Client, true,
            ref.hasContentFile() && target.getClass().isActor(), isPuppet(ref), isPlayerPuppet(ref) || isAvatar(ref));
    }

    void deferOrder(ScriptNote note, bool latestOnly)
    {
        note.mOrder = true;
        // Stamped now: the flush runs inside whatever Lua call marks the puppet.
        if (note.mScript.empty())
            note.mScript = runningScript();
        if (note.mBy == 0)
            note.mBy = currentCauser();
        const ESM::RefNum ref = note.mRef;
        if (latestOnly)
            deferredOrders().addLatest(ref, std::move(note), [](const ScriptNote& a, const ScriptNote& b) {
                return a.mKind == b.mKind && a.mRecordId == b.mRecordId;
            });
        else
            deferredOrders().add(ref, std::move(note));
    }

    void flushDeferredOrders(ESM::RefNum ref)
    {
        if (deferredOrders().size() == 0)
            return;
        for (ScriptNote& note : deferredOrders().take(ref))
            recordScriptNote(std::move(note));
    }

    bool dialogueOrdersFight(const MWWorld::Ptr& actor, const MWWorld::Ptr& target)
    {
        if (!isClient() || actor.isEmpty() || !actor.isInCell() || target.isEmpty())
            return false;
        const ESM::RefNum ref = actor.getCellRef().getRefNum();
        if (!isPuppet(ref) || isPlayerPuppet(ref))
            return false;
        if (target == MWBase::Environment::get().getWorld()->getPlayerPtr())
            return false;
        if (target.isInCell())
        {
            const ESM::RefNum t = target.getCellRef().getRefNum();
            if (isPlayerPuppet(t) || isAvatar(t))
                return false;
        }
        return runningScript().rfind("@dialogue:", 0) == 0;
    }

    bool dialogueOrdersCast(const MWWorld::Ptr& actor, const ESM::RefId& target)
    {
        if (!isClient() || actor.isEmpty() || !actor.isInCell() || target != "Player")
            return false;
        const ESM::RefNum ref = actor.getCellRef().getRefNum();
        return isPuppet(ref) && !isPlayerPuppet(ref) && runningScript().rfind("@dialogue:", 0) == 0;
    }

    bool worldScriptRunning()
    {
        if (!isSimPeer())
            return false;
        const std::string& script = runningScript();
        if (script.empty() || script[0] == '@') // outside a script, a dialogue result, "@activate"
            return false;
        return scriptClassOf(script) == ScriptClass::World;
    }

    bool notesWorldEffect(const MWWorld::Ptr& target)
    {
        return worldScriptRunning() && notesEffectOn(target);
    }

    bool notesEffectOn(const MWWorld::Ptr& target)
    {
        static const bool mp = std::getenv("OPENMW_MP_URL") != nullptr;
        if (!mp || target.isEmpty() || !target.isInCell())
            return false;
        if (target == MWBase::Environment::get().getWorld()->getPlayerPtr())
            return false;
        const ESM::RefNum ref = target.getCellRef().getRefNum();
        return !isAvatar(ref) && !isPlayerPuppet(ref);
    }

    ScriptNote effectNote(std::string kind, const MWWorld::Ptr& target)
    {
        ScriptNote note;
        note.mKind = std::move(kind);
        note.mRef = target.getCellRef().getRefNum();
        if (target.isInCell())
            note.mCellKey = cellKeyOf(*target.getCell());
        return note;
    }

    namespace
    {
        std::string sRunningScript;
        int sCauser = 0;

        // Pending causes (puppets.hpp CauseTrigger), keyed by ref and trigger.
        struct PendingCause
        {
            ESM::RefNum mRef;
            CauseTrigger mTrigger;
            int mPlayer;
            std::chrono::steady_clock::time_point mAt;
            unsigned mTraced = 0; // s214: trace points already logged for this grant
        };
        constexpr std::size_t sMaxCauses = 256;
        constexpr int sCauseTtlSeconds = 30;
        std::vector<PendingCause>& causes()
        {
            static std::vector<PendingCause> v;
            return v;
        }

        std::unordered_map<ESM::RefNum, int, RefNumHash, RefNumEq>& avatarPlayers()
        {
            static std::unordered_map<ESM::RefNum, int, RefNumHash, RefNumEq> v;
            return v;
        }

        std::deque<std::pair<ESM::RefNum, int>>& formerAvatars()
        {
            static std::deque<std::pair<ESM::RefNum, int>> v;
            return v;
        }

        std::unordered_map<std::string, int>& globalCausers()
        {
            static std::unordered_map<std::string, int> v;
            return v;
        }
    }

    ScriptRunScope::ScriptRunScope(std::string scriptId, int causer)
        : mPrevScript(std::move(sRunningScript))
        , mPrevCauser(sCauser)
    {
        sRunningScript = std::move(scriptId);
        if (causer >= 0)
            sCauser = causer;
    }

    ScriptRunScope::~ScriptRunScope()
    {
        sRunningScript = std::move(mPrevScript);
        sCauser = mPrevCauser;
    }

    namespace
    {
        int sPlacing = 0; // OT3-987: live PlacementScopes
    }

    PlacementScope::PlacementScope(bool on)
        : mOn(on)
    {
        if (mOn)
            ++sPlacing;
    }

    PlacementScope::~PlacementScope()
    {
        if (mOn)
            --sPlacing;
    }

    bool placing()
    {
        return sPlacing > 0;
    }

    const std::string& runningScript()
    {
        return sRunningScript;
    }

    int currentCauser()
    {
        return sCauser;
    }

    void noteRefCause(ESM::RefNum ref, CauseTrigger trigger, int playerId)
    {
        if (playerId <= 0 || !ref.isSet())
            return;
        auto& v = causes();
        const auto now = std::chrono::steady_clock::now();
        // Expired ones go, and so does an older cause on the same (ref, trigger): the latest wins.
        v.erase(std::remove_if(v.begin(), v.end(),
                    [&](const PendingCause& c) {
                        return (c.mRef == ref && c.mTrigger == trigger)
                            || now - c.mAt > std::chrono::seconds(sCauseTtlSeconds);
                    }),
            v.end());
        if (v.size() >= sMaxCauses)
            v.erase(v.begin());
        v.push_back(PendingCause{ ref, trigger, playerId, now });
    }

    bool consumeRefCause(ESM::RefNum ref, CauseTrigger trigger)
    {
        auto& v = causes();
        if (v.empty())
            return false;
        const auto now = std::chrono::steady_clock::now();
        for (auto it = v.begin(); it != v.end(); ++it)
        {
            if (it->mRef == ref && it->mTrigger == trigger)
            {
                const bool fresh = now - it->mAt <= std::chrono::seconds(sCauseTtlSeconds);
                const int player = it->mPlayer;
                v.erase(it);
                if (!fresh)
                    return false;
                sCauser = player; // until the enclosing ScriptRunScope ends
                // OT3-278: one line per forwarded activation a script's OnActivate took (s211
                // asserts it once). At most 4 a second, like the other [mp] narration.
                if (trigger == CauseTrigger::Activate)
                {
                    static std::chrono::steady_clock::time_point lastLine{};
                    static int burst = 0;
                    if (now - lastLine > std::chrono::seconds(1))
                    {
                        lastLine = now;
                        burst = 0;
                    }
                    if (++burst <= 4)
                        Log(Debug::Info) << "[mp] script activate consumed: " << sRunningScript << " ref "
                                         << ref.mIndex << " by " << player;
                }
                return true;
            }
        }
        return false;
    }

    void setAvatarPlayer(ESM::RefNum ref, int playerId)
    {
        if (playerId > 0)
        {
            avatarPlayers()[ref] = playerId;
            return;
        }
        const auto it = avatarPlayers().find(ref);
        if (it == avatarPlayers().end())
            return;
        // Finding 973: bodies of the last while; a RefNum is never given out twice in a session.
        constexpr std::size_t sMaxFormer = 256;
        formerAvatars().emplace_back(ref, it->second);
        if (formerAvatars().size() > sMaxFormer)
            formerAvatars().pop_front();
        avatarPlayers().erase(it);
    }

    int avatarPlayerOnce(ESM::RefNum ref)
    {
        if (const int player = avatarPlayer(ref); player > 0)
            return player;
        const auto& former = formerAvatars();
        for (auto it = former.rbegin(); it != former.rend(); ++it)
            if (it->first == ref)
                return it->second;
        return 0;
    }

    int avatarPlayer(ESM::RefNum ref)
    {
        auto it = avatarPlayers().find(ref);
        return it == avatarPlayers().end() ? 0 : it->second;
    }

    ESM::RefNum avatarOfPlayer(int player)
    {
        for (const auto& [ref, id] : avatarPlayers())
            if (id == player)
                return ref;
        return {};
    }

    namespace
    {
        std::map<int, int>& playerParties()
        {
            static std::map<int, int> parties;
            return parties;
        }
    }

    void setPlayerParties(std::map<int, int> parties)
    {
        playerParties() = std::move(parties);
    }

    int partyOfPlayer(int playerId)
    {
        const auto it = playerParties().find(playerId);
        return it == playerParties().end() ? 0 : it->second;
    }

    namespace
    {
        PvpPairTable& pvpPairTable()
        {
            static PvpPairTable table;
            return table;
        }
    }

    void setPvpPairs(std::map<int, std::set<int>> attackersOf)
    {
        pvpPairTable().set(std::move(attackersOf));
    }

    bool pvpPairAllowed(int attacker, int victim)
    {
        return pvpPairTable().allowed(attacker, victim);
    }

    void setGlobalScriptCauser(std::string_view scriptId, int playerId)
    {
        std::string key = Misc::StringUtils::lowerCase(scriptId);
        if (playerId > 0)
            globalCausers()[std::move(key)] = playerId;
        else
            globalCausers().erase(key);
    }

    int globalScriptCauser(std::string_view scriptId)
    {
        if (globalCausers().empty())
            return 0;
        auto it = globalCausers().find(Misc::StringUtils::lowerCase(scriptId));
        return it == globalCausers().end() ? 0 : it->second;
    }

    void forgetGlobalScriptCauser(std::string_view scriptId)
    {
        if (globalCausers().empty())
            return;
        globalCausers().erase(Misc::StringUtils::lowerCase(scriptId));
    }

    std::vector<ScriptNote> takeScriptNotes()
    {
        std::vector<ScriptNote> out;
        out.swap(scriptNotes());
        return out;
    }

    namespace
    {
        std::vector<WindowPickup>& windowPickups()
        {
            static std::vector<WindowPickup> v;
            return v;
        }
    }

    void recordWindowPickup(WindowPickup pickup)
    {
        // Finding 060. A player picks up a few items per window at most; 64 undrained is a
        // session that never joined, and the oldest is the one that no longer matters.
        static const bool mp = std::getenv("OPENMW_MP_URL") != nullptr;
        if (!mp)
            return;
        auto& v = windowPickups();
        if (v.size() >= 64)
            v.erase(v.begin());
        v.push_back(std::move(pickup));
    }

    std::vector<WindowPickup> takeWindowPickups()
    {
        std::vector<WindowPickup> out;
        out.swap(windowPickups());
        return out;
    }

    namespace
    {
        std::unordered_map<std::string, ScriptClass>& scriptClasses()
        {
            static std::unordered_map<std::string, ScriptClass> v;
            return v;
        }
        struct Unclassified
        {
            std::unordered_set<std::string> mSeen; // reported once per id per session
            std::vector<std::string> mPending;
        };
        Unclassified& unclassified()
        {
            static Unclassified v;
            return v;
        }
        std::unordered_set<std::string>& onActivateScripts()
        {
            static std::unordered_set<std::string> v;
            return v;
        }
        std::unordered_set<std::string>& selfGateScripts()
        {
            static std::unordered_set<std::string> v;
            return v;
        }
        std::unordered_set<std::string>& refGatePairs()
        {
            static std::unordered_set<std::string> v;
            return v;
        }
        struct DeathGrant
        {
            ESM::RefNum mRef;
            std::chrono::steady_clock::time_point mAt;
            unsigned mTraced = 0; // s214 diagnostics: which trace points already logged (onDeathTraceOnce)
        };
        constexpr std::size_t sMaxDeathGrants = 256;
        constexpr int sDeathGrantTtlSeconds = 60;
        std::vector<DeathGrant>& deathGrants()
        {
            static std::vector<DeathGrant> v;
            return v;
        }
        struct KnockoutGrant
        {
            ESM::RefNum mRef;
            std::chrono::steady_clock::time_point mAt;
        };
        constexpr std::size_t sMaxKnockoutGrants = 64;
        constexpr int sKnockoutGrantTtlSeconds = 5;
        std::vector<KnockoutGrant>& knockoutGrants()
        {
            static std::vector<KnockoutGrant> v;
            return v;
        }
        constexpr std::size_t sMaxMurderGrants = 64;
        std::vector<ESM::RefNum>& murderGrants()
        {
            static std::vector<ESM::RefNum> v;
            return v;
        }
        constexpr std::size_t sMaxMutedDeaths = 1024;
        std::vector<ESM::RefNum>& mutedDeaths()
        {
            static std::vector<ESM::RefNum> v;
            return v;
        }
    }

    void muteOnDeath(ESM::RefNum ref, bool mute)
    {
        if (!ref.isSet())
            return;
        auto& v = mutedDeaths();
        v.erase(std::remove(v.begin(), v.end(), ref), v.end());
        if (!mute)
            return;
        if (v.size() >= sMaxMutedDeaths)
            v.erase(v.begin());
        v.push_back(ref);
        Log(Debug::Info) << "[mp] OnDeath muted (a recorded death): " << ref.toString();
    }

    bool onDeathMuted(ESM::RefNum ref)
    {
        const auto& v = mutedDeaths();
        return std::find(v.begin(), v.end(), ref) != v.end();
    }

    void grantOnMurder(ESM::RefNum ref)
    {
        if (!ref.isSet())
            return;
        auto& v = murderGrants();
        v.erase(std::remove(v.begin(), v.end(), ref), v.end());
        if (v.size() >= sMaxMurderGrants)
            v.erase(v.begin());
        v.push_back(ref);
        Log(Debug::Info) << "[mp] OnMurder grant stored: " << ref.toString();
    }

    void grantOnKnockout(ESM::RefNum ref)
    {
        if (!ref.isSet())
            return;
        auto& v = knockoutGrants();
        const auto now = std::chrono::steady_clock::now();
        v.erase(std::remove_if(v.begin(), v.end(),
                    [&](const KnockoutGrant& g) {
                        return g.mRef == ref || now - g.mAt > std::chrono::seconds(sKnockoutGrantTtlSeconds);
                    }),
            v.end());
        if (v.size() >= sMaxKnockoutGrants)
            v.erase(v.begin());
        v.push_back(KnockoutGrant{ ref, now });
        Log(Debug::Info) << "[mp] OnKnockout grant stored: " << ref.toString();
    }

    namespace
    {
        struct GreetingBlock
        {
            ESM::RefNum mRef;
            bool mLogged = false;
            bool mScriptLogged = false; // OT3-718
        };
        constexpr std::size_t sMaxGreetingBlocks = 1024;
        std::vector<GreetingBlock>& greetingBlocks()
        {
            static std::vector<GreetingBlock> v;
            return v;
        }
    }

    void blockForcedGreeting(ESM::RefNum ref, bool block)
    {
        if (!ref.isSet())
            return;
        auto& v = greetingBlocks();
        const auto it = std::find_if(v.begin(), v.end(), [&](const GreetingBlock& b) { return b.mRef == ref; });
        if (!block)
        {
            if (it != v.end())
            {
                v.erase(it);
                Log(Debug::Info) << "[mp] forced greeting unblocked (this character fought it): " << ref.toString();
            }
            return;
        }
        if (it != v.end())
            return;
        if (v.size() >= sMaxGreetingBlocks)
            v.erase(v.begin());
        v.push_back(GreetingBlock{ ref });
        Log(Debug::Info) << "[mp] forced greeting blocked (fought by others): " << ref.toString();
    }

    bool forcedGreetingBlocked(ESM::RefNum ref)
    {
        auto& v = greetingBlocks();
        for (GreetingBlock& b : v)
        {
            if (!(b.mRef == ref))
                continue;
            if (!b.mLogged)
            {
                b.mLogged = true;
                Log(Debug::Info) << "[mp] ForceGreeting refused: a bystander of the fight with " << ref.toString();
            }
            return true;
        }
        return false;
    }

    bool fightBystanderScriptHeld(ESM::RefNum ref)
    {
        if (!ref.isSet())
            return false;
        for (GreetingBlock& b : greetingBlocks())
        {
            if (!(b.mRef == ref))
                continue;
            if (!b.mScriptLogged)
            {
                b.mScriptLogged = true;
                Log(Debug::Info) << "[mp] local script held: a bystander of the fight with " << ref.toString();
            }
            return true;
        }
        return false;
    }

    bool takeOnKnockoutGrant(ESM::RefNum ref)
    {
        auto& v = knockoutGrants();
        const auto now = std::chrono::steady_clock::now();
        for (auto it = v.begin(); it != v.end(); ++it)
        {
            if (it->mRef == ref)
            {
                const bool fresh = now - it->mAt <= std::chrono::seconds(sKnockoutGrantTtlSeconds);
                v.erase(it);
                return fresh;
            }
        }
        return false;
    }

    bool takeOnMurderGrant(ESM::RefNum ref)
    {
        auto& v = murderGrants();
        const auto it = std::find(v.begin(), v.end(), ref);
        if (it == v.end())
            return false;
        v.erase(it);
        return true;
    }

    void setScriptUsesOnActivate(std::string_view scriptId)
    {
        onActivateScripts().insert(Misc::StringUtils::lowerCase(scriptId));
    }

    bool scriptUsesOnActivate(std::string_view scriptId)
    {
        const auto& set = onActivateScripts();
        // An empty set is a table without the list (an older server): forward every world
        // script, as before -- the peer bounces a default action back (defaultactivate).
        return set.empty() || set.count(Misc::StringUtils::lowerCase(scriptId)) > 0;
    }

    void setScriptGatesSelf(std::string_view scriptId)
    {
        selfGateScripts().insert(Misc::StringUtils::lowerCase(scriptId));
    }

    bool scriptGatesSelf(std::string_view scriptId)
    {
        const auto& set = selfGateScripts();
        return !set.empty() && !scriptId.empty() && set.count(Misc::StringUtils::lowerCase(scriptId)) > 0;
    }

    void setScriptGatesRef(std::string_view pair)
    {
        if (pair.find('|') == std::string_view::npos)
            return;
        refGatePairs().insert(Misc::StringUtils::lowerCase(pair));
    }

    bool scriptGatesRef(std::string_view scriptId, std::string_view targetId)
    {
        const auto& set = refGatePairs();
        if (set.empty() || scriptId.empty() || targetId.empty())
            return false;
        std::string key = Misc::StringUtils::lowerCase(scriptId);
        key += '|';
        key += Misc::StringUtils::lowerCase(targetId);
        return set.count(key) > 0;
    }

    void grantOnDeath(ESM::RefNum ref)
    {
        if (!ref.isSet())
            return;
        auto& v = deathGrants();
        const auto now = std::chrono::steady_clock::now();
        v.erase(std::remove_if(v.begin(), v.end(),
                    [&](const DeathGrant& g) {
                        return g.mRef == ref || now - g.mAt > std::chrono::seconds(sDeathGrantTtlSeconds);
                    }),
            v.end());
        if (v.size() >= sMaxDeathGrants)
            v.erase(v.begin());
        v.push_back(DeathGrant{ ref, now, 0 });
        Log(Debug::Info) << "[mp] OnDeath grant stored: " << ref.toString(); // s214
    }

    bool hasOnDeathGrant(ESM::RefNum ref)
    {
        for (const DeathGrant& g : deathGrants())
            if (g.mRef == ref)
                return true;
        return false;
    }

    bool onDeathTraceOnce(ESM::RefNum ref, unsigned bit)
    {
        for (DeathGrant& g : deathGrants())
        {
            if (!(g.mRef == ref))
                continue;
            if (g.mTraced & bit)
                return false;
            g.mTraced |= bit;
            return true;
        }
        return false;
    }

    bool takeOnDeathGrant(ESM::RefNum ref)
    {
        auto& v = deathGrants();
        const auto now = std::chrono::steady_clock::now();
        for (auto it = v.begin(); it != v.end(); ++it)
        {
            if (it->mRef == ref)
            {
                const bool fresh = now - it->mAt <= std::chrono::seconds(sDeathGrantTtlSeconds);
                v.erase(it);
                return fresh;
            }
        }
        return false;
    }

    void setScriptClass(std::string_view scriptId, ScriptClass cls)
    {
        scriptClasses()[Misc::StringUtils::lowerCase(scriptId)] = cls;
    }

    void clearScriptClasses()
    {
        scriptClasses().clear();
        onActivateScripts().clear();
        selfGateScripts().clear();
        refGatePairs().clear();
    }

    ScriptClass scriptClassOf(std::string_view scriptId)
    {
        const auto& table = scriptClasses();
        if (table.empty())
            return ScriptClass::Unclassified;
        const auto it = table.find(Misc::StringUtils::lowerCase(scriptId));
        return it == table.end() ? ScriptClass::Unclassified : it->second;
    }

    bool scriptRunsHere(std::string_view scriptId)
    {
        static const bool mp = std::getenv("OPENMW_MP_URL") != nullptr;
        if (!mp || scriptClasses().empty())
            return true;
        switch (scriptClassOf(scriptId))
        {
            case ScriptClass::World:
                return !isClient();
            case ScriptClass::Client:
                return isClient();
            case ScriptClass::Both:
                return true;
            case ScriptClass::Unclassified:
            default:
            {
                Unclassified& u = unclassified();
                std::string id = Misc::StringUtils::lowerCase(scriptId);
                if (u.mSeen.size() < 4096 && u.mSeen.insert(id).second)
                    u.mPending.push_back(std::move(id));
                return true; // a hole in the table must not break the game; the sweep reports it
            }
        }
    }

    bool globalScriptOrdersPuppet(const MWWorld::Ptr& target)
    {
        // With a class table ordersPuppet decides (a client-class script orders; a world-class one
        // runs on the peer itself, OT3-95's startscript note).
        if (!isClient() || target.isEmpty() || !target.isInCell() || !scriptClasses().empty())
            return false;
        const ESM::RefNum ref = target.getCellRef().getRefNum();
        if (!isPuppet(ref) || isPlayerPuppet(ref))
            return false;
        const std::string& script = runningScript();
        if (script.empty() || script[0] == '@') // outside a script, a dialogue result, "@activate"
            return false;
        return MWBase::Environment::get().getScriptManager()->getGlobalScripts().isRunning(
            ESM::RefId::stringRefId(script));
    }

    bool scriptCalmsFarActor(const MWWorld::Ptr& target)
    {
        if (!isClient() || target.isEmpty() || !target.isInCell())
            return false;
        const ESM::RefNum ref = target.getCellRef().getRefNum();
        if (!ref.hasContentFile() || isPuppet(ref) || isPlayerPuppet(ref))
            return false;
        const std::string& script = runningScript();
        if (script.empty() || MWBase::Environment::get().getWorldScene()->isCellActive(*target.getCell()))
            return false;
        // The result's own line counts too (Eno Hlaalu calms Carecalmo).
        if (script.rfind("@dialogue:", 0) == 0)
            return true;
        if (script[0] == '@') // "@activate"
            return false;
        if (!scriptClasses().empty())
            return scriptClassOf(script) == ScriptClass::Client;
        return MWBase::Environment::get().getScriptManager()->getGlobalScripts().isRunning(
            ESM::RefId::stringRefId(script));
    }

    bool lineSwaysAnother(const MWWorld::Ptr& target)
    {
        if (scriptCalmsFarActor(target))
            return true;
        if (!isClient() || target.isEmpty() || !target.isInCell())
            return false;
        const ESM::RefNum ref = target.getCellRef().getRefNum();
        if (!ref.hasContentFile() || isPlayerPuppet(ref))
            return false;
        constexpr std::string_view line = "@dialogue:";
        const std::string& script = runningScript();
        return script.rfind(line, 0) == 0
            && !Misc::StringUtils::ciEqual(
                std::string_view(script).substr(line.size()), target.getCellRef().getRefId().toString());
    }

    std::vector<std::string> takeUnclassifiedScripts()
    {
        std::vector<std::string> out;
        out.swap(unclassified().mPending);
        return out;
    }

    namespace
    {
        // OT3-451: script id -> causer-less runs since the last take. Never shrinks (a taken id
        // keeps its slot at 0), so the bound holds for the session.
        std::unordered_map<std::string, unsigned>& scriptRuns()
        {
            static std::unordered_map<std::string, unsigned> v;
            return v;
        }
        constexpr std::size_t sMaxScriptRunIds = 2048;
    }

    void noteScriptRun()
    {
        if (!isSimPeer() || sCauser != 0 || sRunningScript.empty())
            return;
        auto& runs = scriptRuns();
        const auto it = runs.find(sRunningScript);
        if (it != runs.end())
            ++it->second;
        else if (runs.size() < sMaxScriptRunIds)
            runs.emplace(sRunningScript, 1u);
    }

    void showMapPlaces(std::string_view name)
    {
        // "Will match complete or partial cells, so ShowMap, "Vivec" will show cells Vivec and Vivec, Fred's
        // House as well." http://www.uesp.net/wiki/Tes3Mod:ShowMap
        const MWWorld::Store<ESM::Cell>& cells = MWBase::Environment::get().getESMStore()->get<ESM::Cell>();
        MWBase::WindowManager* winMgr = MWBase::Environment::get().getWindowManager();
        for (auto it = cells.extBegin(); it != cells.extEnd(); ++it)
        {
            if (Misc::StringUtils::ciStartsWith(it->mName, name))
                winMgr->addVisitedLocation(it->mName, it->getGridX(), it->getGridY());
        }
    }

    namespace
    {
        std::vector<std::string>& mapShown()
        {
            static std::vector<std::string> v;
            return v;
        }
        constexpr std::size_t sMaxMapShown = 512; // between two takes; retail names 77 places
    }

    void noteMapShown(std::string_view name)
    {
        if (!isClient() || name.empty() || mapShown().size() >= sMaxMapShown)
            return;
        std::string id = Misc::StringUtils::lowerCase(name);
        if (std::find(mapShown().begin(), mapShown().end(), id) == mapShown().end())
            mapShown().push_back(std::move(id));
    }

    std::vector<std::string> takeMapShown()
    {
        std::vector<std::string> out;
        out.swap(mapShown());
        return out;
    }

    std::vector<std::pair<std::string, unsigned>> takeScriptRuns()
    {
        std::vector<std::pair<std::string, unsigned>> out;
        for (auto& [id, n] : scriptRuns())
        {
            if (n == 0)
                continue;
            out.emplace_back(id, n);
            n = 0;
        }
        return out;
    }

    std::string cellKeyOf(const MWWorld::CellStore& cell)
    {
        const MWWorld::Cell* c = cell.getCell();
        if (c->isExterior())
            return std::to_string(c->getGridX()) + "," + std::to_string(c->getGridY());
        return Misc::StringUtils::lowerCase(c->getNameId());
    }

    namespace
    {
        AwaitedRecords<const MWWorld::CellStore*>& awaitedRecords()
        {
            static AwaitedRecords<const MWWorld::CellStore*> sAwaited;
            return sAwaited;
        }
    }

    void peerCellLoaded(const MWWorld::CellStore& cell)
    {
        if (isSimPeer())
            awaitedRecords().loaded(&cell, cellKeyOf(cell), std::chrono::steady_clock::now());
    }

    void peerCellUnloaded(const MWWorld::CellStore& cell)
    {
        if (isSimPeer())
            awaitedRecords().gone(&cell);
    }

    std::vector<std::string> takePeerLoadedCells()
    {
        return awaitedRecords().take(std::chrono::steady_clock::now());
    }

    void peerCellRecorded(std::string_view cellKey)
    {
        awaitedRecords().arrived(cellKey);
    }

    bool awaitsRecord(const MWWorld::CellStore* cell)
    {
        return cell != nullptr && isSimPeer() && awaitedRecords().waits(cell, std::chrono::steady_clock::now());
    }

    namespace
    {
        struct NotedBlock
        {
            std::string mSound;
            std::chrono::steady_clock::time_point mAt;
        };
        constexpr std::size_t sMaxBlocks = 512;
        constexpr std::chrono::seconds sBlockIsNews{ 2 };

        std::unordered_map<ESM::RefNum, NotedBlock, RefNumHash, RefNumEq>& blocks()
        {
            static std::unordered_map<ESM::RefNum, NotedBlock, RefNumHash, RefNumEq> sBlocks;
            return sBlocks;
        }
    }

    void noteBlock(ESM::RefNum blocker, std::string sound)
    {
        // Finding 1978: everybody's on the simulator, not only the players': an enemy's shield is seen and heard too.
        if (!isAvatar(blocker) && !isSimPeer())
            return;
        if (blocks().size() >= sMaxBlocks)
            blocks().clear();
        blocks()[blocker] = NotedBlock{ std::move(sound), std::chrono::steady_clock::now() };
    }

    std::string takeBlockFor(ESM::RefNum blocker)
    {
        auto it = blocks().find(blocker);
        if (it == blocks().end())
            return {};
        std::string out;
        if (std::chrono::steady_clock::now() - it->second.mAt <= sBlockIsNews)
            out = std::move(it->second.mSound);
        blocks().erase(it);
        return out;
    }

    namespace
    {
        std::unordered_map<ESM::RefNum, int, RefNumHash, RefNumEq>& resisted()
        {
            static std::unordered_map<ESM::RefNum, int, RefNumHash, RefNumEq> sResisted; // 1 = self, 2 = target
            return sResisted;
        }
    }

    void noteResisted(ESM::RefNum target, ESM::RefNum caster)
    {
        if (isAvatar(target))
            resisted()[target] |= 1;
        if (isAvatar(caster))
            resisted()[caster] |= 2;
    }

    std::string takeResistedFor(ESM::RefNum avatar)
    {
        auto it = resisted().find(avatar);
        if (it == resisted().end())
            return {};
        const int what = it->second;
        resisted().erase(it);
        return what == 3 ? "both" : what == 2 ? "target" : "self";
    }

    bool hasMagicHitsFor(ESM::RefNum target)
    {
        for (const MagicHit& hit : pending())
            if (hit.mTarget.mIndex == target.mIndex && hit.mTarget.mContentFile == target.mContentFile)
                return true;
        return false;
    }

    std::vector<MagicHit> takeMagicHitsFor(ESM::RefNum target)
    {
        std::vector<MagicHit> out;
        auto& q = pending();
        for (auto it = q.begin(); it != q.end();)
        {
            if (it->mTarget.mIndex == target.mIndex && it->mTarget.mContentFile == target.mContentFile)
            {
                out.push_back(*it);
                it = q.erase(it);
            }
            else
                ++it;
        }
        return out;
    }

    namespace
    {
        SelfScriptMove sSelfScriptMove;
        SelfScriptMove sSelfTeleport; // findings 025, 1881
    }

    void noteSelfScriptMove(const MWWorld::Ptr& player)
    {
        if (!isClient() || player.isEmpty() || !player.isInCell())
            return;
        const ESM::Position& pos = player.getRefData().getPosition();
        sSelfScriptMove.mSet = true;
        sSelfScriptMove.mScript = runningScript();
        sSelfScriptMove.mCellKey = cellKeyOf(*player.getCell());
        sSelfScriptMove.mPos[0] = pos.pos[0];
        sSelfScriptMove.mPos[1] = pos.pos[1];
        sSelfScriptMove.mPos[2] = pos.pos[2];
    }

    SelfScriptMove takeSelfScriptMove()
    {
        SelfScriptMove out = sSelfScriptMove;
        sSelfScriptMove = SelfScriptMove();
        return out;
    }

    void noteSelfTeleport(const MWWorld::Ptr& player, bool carries)
    {
        if (!isClient() || player.isEmpty() || !player.isInCell())
            return;
        const ESM::Position& pos = player.getRefData().getPosition();
        sSelfTeleport.mSet = true;
        sSelfTeleport.mCarries = carries;
        sSelfTeleport.mCellKey = cellKeyOf(*player.getCell());
        sSelfTeleport.mPos[0] = pos.pos[0];
        sSelfTeleport.mPos[1] = pos.pos[1];
        sSelfTeleport.mPos[2] = pos.pos[2];
    }

    SelfScriptMove takeSelfTeleport()
    {
        SelfScriptMove out = sSelfTeleport;
        sSelfTeleport = SelfScriptMove();
        return out;
    }
}
