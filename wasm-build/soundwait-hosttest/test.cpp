// OT3-1124: the sound manager's own functions (impl.inc, cut out of soundmanagerimp.cpp by
// server/test/soundwait.test.ts) with a fake page, output and world: what a voice line does while its file is
// still on the network. The types below are the least those functions need.
#include <cstdio>
#include <map>
#include <memory>
#include <optional>
#include <set>
#include <string>
#include <vector>

#include "pendingsays.hpp"
#include "pendingsounds.hpp"

#define __EMSCRIPTEN__ 1

namespace osg
{
    struct Vec3f
    {
    };
}
namespace ESM
{
    using RefId = std::string;
}
namespace VFS::Path
{
    struct Normalized
    {
        std::string mValue;
        Normalized() = default;
        Normalized(const char* v) : mValue(v) {}
        explicit Normalized(const std::string& v) : mValue(v) {}
        const std::string& value() const { return mValue; }
    };
    using NormalizedView = const Normalized&;
}
namespace MWMechanics
{
    struct CreatureStats
    {
        bool mDead = false;
        bool isDead() const { return mDead; }
    };
}
namespace MWWorld
{
    struct CellStore
    {
    };
    struct RefData
    {
        const void* mNode = nullptr;
        const void* getBaseNode() const { return mNode; }
    };
    struct LiveCellRefBase
    {
        std::string mName;
        bool mActor = true;
        RefData mData = {};
        MWMechanics::CreatureStats mStats = {};
    };
    struct Class;
    template <class R, class C>
    struct PtrBase
    {
        R* mRef = nullptr;
        C* mCell = nullptr;
        PtrBase() = default;
        PtrBase(R* ref, C* cell) : mRef(ref), mCell(cell) {}
        bool isEmpty() const { return mRef == nullptr; }
        bool operator==(const PtrBase& o) const { return mRef == o.mRef; }
        const RefData& getRefData() const { return mRef->mData; }
        Class getClass() const;
    };
    using Ptr = PtrBase<LiveCellRefBase, CellStore>;
    using ConstPtr = PtrBase<const LiveCellRefBase, const CellStore>;
    struct Class
    {
        const LiveCellRefBase* mRef;
        bool isActor() const { return mRef->mActor; }
        const MWMechanics::CreatureStats& getCreatureStats(const Ptr& p) const { return p.mRef->mStats; }
    };
    template <class R, class C>
    Class PtrBase<R, C>::getClass() const
    {
        return { mRef };
    }
}

static MWWorld::CellStore sCell, sOther;
static MWWorld::LiveCellRefBase sPlayer{ "player" };
namespace MWMechanics
{
    MWWorld::ConstPtr getPlayer() { return { &sPlayer, &sCell }; }
}
namespace MWBase
{
    struct Transform
    {
        osg::Vec3f getTrans() const { return {}; }
    };
    struct World
    {
        Transform getActorHeadTransform(const MWWorld::ConstPtr&) { return {}; }
    };
    struct Environment
    {
        World mWorld;
        static Environment& get()
        {
            static Environment e;
            return e;
        }
        World* getWorld() { return &mWorld; }
    };
}

namespace MWSound
{
    struct Stream
    {
        std::string mFile;
        bool mPlaying = true;
        bool mFadingOut = false;
        float mFade = 0.f;
        void setFadeout(float t)
        {
            mFadingOut = true;
            mFade = t;
        }
        bool updateFade(float duration) { return !mFadingOut || (mFade -= duration) > 0.f; }
    };
    using StreamPtr = std::shared_ptr<Stream>;
    using Sound = Stream;
    struct SoundBuffer
    {
        std::string mId;
        bool mLoaded = false;
    };
    using SoundBufferRefPair = std::pair<StreamPtr, SoundBuffer*>;
    using DecoderPtr = std::shared_ptr<std::string>;
    enum class Type
    {
        Sfx = 1 << 5,
        Foot = 1 << 7
    };
    enum class PlayMode
    {
        Normal = 0,
        Loop = 1 << 0,
        RemoveAtDistance = 1 << 2,
        MayComeLate = 1 << 10,
        LoopMayComeLate = Loop | MayComeLate,
        LoopRemoveAtDistance = Loop | RemoveAtDistance
    };
    inline int operator&(PlayMode a, PlayMode b)
    {
        return static_cast<int>(a) & static_cast<int>(b);
    }
    enum class MusicType
    {
        Normal,
        MWScript
    };
    struct Output
    {
        bool isInitialized() const { return true; }
        bool isStreamPlaying(const Stream* s) const { return s->mPlaying; }
        void finishStream(Stream* s) { s->mPlaying = false; }
        void finishSound(Stream* s) { s->mPlaying = false; }
        bool isSoundPlaying(const Stream* s) const { return s->mPlaying; }
        void updateStream(Stream*) {}
        float getStreamLoudness(const Stream*) const { return 0.5f; }
    };

    struct SoundManager
    {
        struct SaySound
        {
            const MWWorld::CellStore* mCell;
            StreamPtr mStream;
            double mLength = -1.0;
        };
        struct Listed
        {
            const MWWorld::CellStore* mCell;
            std::vector<SoundBufferRefPair> mList;
        };
        typedef std::map<const MWWorld::LiveCellRefBase*, SaySound> SaySoundMap;
        typedef std::map<const MWWorld::LiveCellRefBase*, Listed> SoundMap;
        std::shared_ptr<Output> mOutput = std::make_shared<Output>();
        SoundMap mActiveSounds;
        SaySoundMap mSaySoundsQueue, mActiveSaySounds;
        std::map<const MWWorld::LiveCellRefBase*, int> mSilentSays;
        PendingSays<MWWorld::ConstPtr, VFS::Path::Normalized> mPendingSays;
        struct SoundAsk
        {
            float mVolume;
            float mPitch;
            Type mType;
            PlayMode mMode;
            float mOffset;
            std::optional<osg::Vec3f> mAt = std::nullopt;
        };
        PendingSounds<MWWorld::ConstPtr, std::string, SoundAsk> mPendingSounds;
        void updatePendingSounds(float duration);
#ifdef SFX
#include "sfx-members.inc"
#endif
        StreamPtr mMusic;
        MusicType mMusicType = MusicType::Normal;
        VFS::Path::Normalized mNextMusic, mMusicOnItsWay;
        float mMusicOnItsWayFade = 1.f;

        // the page and the files
        std::map<std::string, int> mPage; // what pageHas answers; 1 when not listed
        std::vector<std::string> mStarted; // every file opened, in order
        std::vector<std::string> mFroze; // opened while the page did not have it: the game stood still
        int pageHas(VFS::Path::NormalizedView f) const
        {
            const auto it = mPage.find(f.value());
            return it == mPage.end() ? 1 : it->second;
        }
        DecoderPtr loadVoice(VFS::Path::NormalizedView f)
        {
            if (pageHas(f) != 1)
                mFroze.push_back(f.value());
            if (f.value() == "missing.mp3")
                return nullptr;
            return std::make_shared<std::string>(f.value());
        }
        StreamPtr playVoice(DecoderPtr d, const osg::Vec3f&, bool)
        {
            mStarted.push_back(*d);
            return std::make_shared<Stream>(Stream{ *d });
        }
        void streamMusicFull(VFS::Path::NormalizedView f) // the engine's opens the file and plays it
        {
            stopMusic();
            if (f.value().empty())
                return;
            if (pageHas(f) != 1)
                mFroze.push_back(f.value());
            mStarted.push_back(f.value());
            mMusic = std::make_shared<Stream>(Stream{ f.value() });
        }
        static double voiceLength(const DecoderPtr&) { return 1.0; }
        bool sayExpired(const SaySound&) const { return false; }
        void saySilently(const void*, VFS::Path::NormalizedView) {}
        bool silentSayRunning(const void*) const { return false; }

        void say(const MWWorld::ConstPtr& ptr, VFS::Path::NormalizedView filename);
        void say(VFS::Path::NormalizedView filename);
        void sayNow(const MWWorld::ConstPtr& ptr, VFS::Path::NormalizedView filename);
        void sayNow(VFS::Path::NormalizedView filename);
        static Speaker speakerNow(const MWWorld::ConstPtr& ptr);
        bool deferSay(const MWWorld::ConstPtr& ptr, VFS::Path::NormalizedView filename);
        void updatePendingSays(float duration);
        bool sayDone(const MWWorld::ConstPtr& ptr = {}) const;
        bool sayActive(const MWWorld::ConstPtr& ptr = {}) const;
        void stopSay(const MWWorld::ConstPtr& ptr = {});
        float getSaySoundLoudness(const MWWorld::ConstPtr& ptr) const;
        void stopSound(const MWWorld::CellStore* cell);
        void updatePtr(const MWWorld::ConstPtr& old, const MWWorld::ConstPtr& updated);
        void updateSounds(float duration); // its first part: the lines, up to the sound update's interval
        void stopMusic();
#ifdef MUSIC
        void advanceMusic(VFS::Path::NormalizedView filename, float fadeOut = 1.f);
        bool isMusicPlaying();
        void streamMusic(VFS::Path::NormalizedView filename, MusicType type, float fade);
        void updateMusic(float duration);
#endif
    };

#include "impl.inc"
}

static int sFailed = 0;
#define CHECK(x) \
    do \
    { \
        if (!(x)) \
        { \
            std::printf("line %d: %s\n", __LINE__, #x); \
            ++sFailed; \
        } \
    } while (0)

using MWSound::SoundManager;
using List = std::vector<std::string>;
static int sNode;
struct Npc : MWWorld::LiveCellRefBase
{
    explicit Npc(const char* name) : LiveCellRefBase{ name } { mData.mNode = &sNode; }
    MWWorld::ConstPtr in(const MWWorld::CellStore* cell = &sCell) const { return { this, cell }; }
};
constexpr float sFrame = 0.05f;

#ifndef MUSIC
void MWSound::SoundManager::stopMusic() {}
#endif
#ifndef SFX
void MWSound::SoundManager::updatePendingSounds(float) {}
#endif

int main()
{
    {
        // The file is here: as it always was.
        SoundManager s;
        Npc jiub("jiub");
        s.say(jiub.in(), "a.mp3");
        CHECK(s.mStarted == List{ "a.mp3" });
        CHECK(s.sayActive(jiub.in()));
        CHECK(s.sayDone(jiub.in())); // the same script frame
        s.updateSounds(sFrame);
        CHECK(!s.sayDone(jiub.in()));
        s.mActiveSaySounds.at(&jiub).mStream->mPlaying = false;
        CHECK(s.sayDone(jiub.in()) && !s.sayActive(jiub.in()));
    }
    {
        // The file is on the network: the game never waits, SayDone reads as with sound, in every frame.
        SoundManager s;
        Npc jiub("jiub");
        s.mPage["a.mp3"] = 0;
        s.say(jiub.in(), "a.mp3");
        CHECK(s.mStarted.empty());
        CHECK(s.sayActive(jiub.in()));
        CHECK(s.sayDone(jiub.in()));
        for (int i = 0; i < 11; ++i)
        {
            s.updateSounds(sFrame);
            CHECK(!s.sayDone(jiub.in()) && s.sayActive(jiub.in()));
            CHECK(s.getSaySoundLoudness(jiub.in()) == 0.f); // the lips do not move before the voice
        }
        s.mPage["a.mp3"] = 1;
        s.updateSounds(sFrame);
        CHECK(s.mStarted == List{ "a.mp3" } && s.mFroze.empty());
        CHECK(!s.sayDone(jiub.in()) && s.sayActive(jiub.in())); // no gap between waiting and playing
        CHECK(s.getSaySoundLoudness(jiub.in()) == 0.5f); // and now they move
        s.mActiveSaySounds.at(&jiub).mStream->mPlaying = false;
        CHECK(s.sayDone(jiub.in()));
    }
    {
        // A line nobody speaks, and the player's own (no node, never "gone").
        SoundManager s;
        s.mPage["n.mp3"] = s.mPage["p.mp3"] = 0;
        s.say("n.mp3");
        s.say(MWMechanics::getPlayer(), "p.mp3");
        s.updateSounds(sFrame);
        CHECK(s.mStarted.empty() && s.mFroze.empty());
        CHECK(!s.sayDone() && s.sayActive() && !s.sayDone(MWMechanics::getPlayer()));
        s.stopSound(&sCell); // the player leaves: their own lines go with them
        s.mPage.clear();
        s.updateSounds(sFrame);
        CHECK((s.mStarted == List{ "n.mp3", "p.mp3" }) && !s.sayDone() && !s.sayDone(MWMechanics::getPlayer()));
    }
    {
        // The speaker left the scene, or has been dead for a while: nothing starts and SayDone is 1.
        SoundManager s;
        Npc dead("dead"), gone("gone"), stays("stays"), corpse("corpse");
        MWWorld::LiveCellRefBase statue{ "statue", false };
        statue.mData.mNode = &sNode;
        corpse.mStats.mDead = true;
        for (const MWWorld::LiveCellRefBase* r :
            std::vector<const MWWorld::LiveCellRefBase*>{ &dead, &gone, &stays, &corpse, &statue })
        {
            s.mPage[r->mName] = 0;
            s.say({ r, &sCell }, VFS::Path::Normalized(r->mName));
        }
        s.updateSounds(sFrame);
        dead.mStats.mDead = true;
        gone.mData.mNode = nullptr;
        for (int i = 0; i < 41; ++i) // 2 s
            s.updateSounds(sFrame);
        CHECK(s.sayDone(dead.in()) && !s.sayActive(dead.in()));
        CHECK(s.sayDone(gone.in()) && !s.sayActive(gone.in()));
        CHECK(!s.sayDone(stays.in()));
        s.mPage.clear();
        s.updateSounds(sFrame);
        CHECK((std::set<std::string>(s.mStarted.begin(), s.mStarted.end())
            == std::set<std::string>{ "stays", "corpse", "statue" })); // dead when the script spoke: a script's choice
    }
    {
        // Dying words. The sim peer's reach a friend just before the death does: still heard, as a line that plays
        // goes on past the speaker's death. And one's own (DialogueManager::say, which skips a speaker mid-line) are
        // not held off by a taunt that waits.
        SoundManager s;
        Npc a("a"), b("b");
        s.mPage["hit.mp3"] = s.mPage["taunt.mp3"] = s.mPage["dying.mp3"] = 0;
        s.say(a.in(), "hit.mp3");
        s.say(b.in(), "taunt.mp3");
        s.updateSounds(sFrame);
        a.mStats.mDead = b.mStats.mDead = true;
        CHECK(!s.sayActive(b.in()));
        s.say(b.in(), "dying.mp3");
        for (int i = 0; i < 12; ++i)
            s.updateSounds(sFrame);
        s.mPage.clear();
        s.updateSounds(sFrame);
        CHECK((std::set<std::string>(s.mStarted.begin(), s.mStarted.end())
            == std::set<std::string>{ "hit.mp3", "dying.mp3" }));
    }
    {
        // The cell is unloaded; a speaker who walked to the next loaded cell keeps the line.
        SoundManager s;
        Npc a("a"), b("b");
        s.mPage["a.mp3"] = s.mPage["b.mp3"] = 0;
        s.say(a.in(), "a.mp3");
        s.say(b.in(), "b.mp3");
        s.updatePtr(b.in(), b.in(&sOther));
        s.stopSound(&sCell);
        s.mPage.clear();
        s.updateSounds(sFrame);
        CHECK(s.mStarted == List{ "b.mp3" });
        CHECK(s.sayDone(a.in()) && !s.sayDone(b.in()));
        CHECK(s.mActiveSaySounds.at(&b).mCell == &sOther);
    }
    {
        // One speaker, two lines: the later one wins, the earlier never plays over it; stopSay ends a waiting one.
        SoundManager s;
        Npc a("a");
        s.say(a.in(), "old.mp3");
        s.updateSounds(sFrame);
        const auto old = s.mActiveSaySounds.at(&a).mStream;
        s.mPage["one.mp3"] = s.mPage["two.mp3"] = 0;
        s.say(a.in(), "one.mp3");
        // The line before goes on until the new one is here (a peer's speech, line after line, lost its last words),
        // but a script that said the new one waits for it from the next update on, as ever.
        CHECK(old->mPlaying && s.sayDone(a.in()) && s.sayActive(a.in()));
        s.updateSounds(sFrame);
        CHECK(old->mPlaying && !s.sayDone(a.in()) && s.getSaySoundLoudness(a.in()) == 0.5f);
        s.say(a.in(), "two.mp3");
        s.mPage.clear();
        s.updateSounds(sFrame);
        CHECK((s.mStarted == List{ "old.mp3", "two.mp3" }));
        CHECK(!old->mPlaying); // one voice at a time
        s.mPage["three.mp3"] = 0;
        s.say(a.in(), "three.mp3");
        s.stopSay(a.in());
        s.mPage.clear();
        s.updateSounds(sFrame);
        CHECK(s.mStarted.size() == 2 && s.sayDone(a.in()));
        // A line that is here replaces one that still waits.
        s.mPage["slow.mp3"] = 0;
        s.say(a.in(), "slow.mp3");
        s.say(a.in(), "now.mp3");
        s.mPage.clear();
        s.updateSounds(sFrame);
        CHECK(s.mStarted.back() == "now.mp3" && s.mStarted.size() == 3);
    }
    {
        // A slow line: the line waits as long as its bytes are coming, and is never lost. A fetch that failed (the
        // connection is gone, as during a reconnect) or never answers is a line that cannot be loaded: done, and the
        // game does not stand still to find that out again.
        SoundManager s;
        Npc a("a"), b("b"), c("c"), d("d");
        s.mPage["a.mp3"] = s.mPage["b.mp3"] = s.mPage["c.mp3"] = 0;
        s.say(a.in(), "a.mp3");
        s.say(b.in(), "b.mp3");
        s.say(c.in(), "c.mp3");
        s.updateSounds(sFrame);
        s.mPage["b.mp3"] = 2;
        s.updateSounds(sFrame);
        CHECK(s.sayDone(b.in()) && !s.sayActive(b.in()));
        s.say(b.in(), "b.mp3"); // again, while the page still says so
        CHECK(s.sayDone(b.in()) && !s.sayActive(b.in()));
        for (int i = 0; i < 600; ++i) // 30 s
            s.updateSounds(sFrame);
        CHECK(!s.sayDone(a.in()));
        s.mPage["a.mp3"] = 1;
        s.updateSounds(sFrame);
        CHECK(s.mStarted == List{ "a.mp3" });
        for (int i = 0; i < 620; ++i) // past a minute
            s.updateSounds(sFrame);
        CHECK(s.sayDone(c.in()) && !s.sayActive(c.in()));
        s.say(d.in(), "missing.mp3");
        CHECK(s.sayDone(d.in()));
        CHECK(s.mFroze.empty() && s.mStarted.size() == 1);
    }
#ifdef MUSIC
#include "music.inc"
#endif
#ifdef SFX
#include "sfx.inc"
#endif
    if (sFailed)
        return 1;
    std::puts("ok");
    return 0;
}
