// OT3-3703: the dialogue manager's functions of today against those of before, over a whole game of talk (server/test/
// topicsonce3703.test.ts cuts them out and writes the game: an invented one, and the retail one where it is there). Both play the same
// conversations in a world of their own. After every step the list, the look of every topic, what the player knows, what was
// said, the choices and the world must be the same; and today's asks once less. The types are the least they need.
#include <algorithm>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <exception>
#include <fstream>
#include <list>
#include <map>
#include <optional>
#include <random>
#include <set>
#include <sstream>
#include <string>
#include <string_view>
#include <utility>
#include <vector>

static std::vector<std::string> split(const std::string& s, char by)
{
    std::vector<std::string> out(1);
    for (const char c : s)
        if (c == by)
            out.emplace_back();
        else
            out.back() += c;
    return out;
}

namespace ESM
{
    struct RefId
    {
        std::string mValue;
        static RefId stringRefId(std::string_view v)
        {
            RefId id{ std::string(v) };
            for (char& c : id.mValue)
                c = c >= 'A' && c <= 'Z' ? static_cast<char>(c + 32) : c; // an id has no case
            return id;
        }
        bool empty() const { return mValue.empty(); }
        const std::string& getRefIdString() const { return mValue; }
        const std::string& toString() const { return mValue; }
        auto operator<=>(const RefId&) const = default;
    };
    struct Select
    {
        char mType = 0;
        std::string mFunction, mName;
        char mCompare = '0';
        double mValue = 0;
    };
    struct DialInfo
    {
        RefId mId, mActor, mRace, mClass, mFaction;
        int mGender = -1, mDisposition = 0;
        std::string mSound, mResponse, mResultScript;
        std::vector<Select> mSelects;
    };
    struct Dialogue
    {
        enum Type { Topic = 0, Voice = 1, Greeting = 2, Persuasion = 3, Journal = 4 };
        RefId mId;
        std::string mStringId;
        int mType = Topic;
        std::vector<DialInfo> mInfo;
    };
    struct Variant
    {
        std::string mText;
        const std::string& getString() const { return mText; }
    };
    struct GameSetting
    {
        Variant mValue;
    };
    struct Skill
    {
        enum { Speechcraft, Speechcraft_Success, Speechcraft_Fail };
    };
}

struct Speaker
{
    ESM::RefId mId, mRace, mClass, mFaction;
    int mGender = 0, mDisposition = 50;
};

/** The game's records: the same for both. */
static std::vector<ESM::Dialogue> sDialogues;
static std::map<ESM::RefId, std::size_t> sByName;
static std::vector<Speaker> sSpeakers;

namespace MWDialogue
{
    struct Entry
    {
        ESM::RefId mInfoId;
    };
}

/** The world one of the two plays in. */
struct State
{
    std::map<std::string, int> mJournal, mItems;
    std::map<ESM::RefId, std::vector<MWDialogue::Entry>> mSaid; // topic -> the infos in the journal
    int mDisposition = 50, mGold = 0;
    bool mTalked = false;
    unsigned mStamp = 0; // moves with everything a script does: conditions this test does not know hang on it
    int mWalks = 0; // World::updateDialogueGlobals: once in a greeting's beginning, else once an asking
    std::set<ESM::RefId>* mKnown = nullptr;
    std::vector<std::pair<std::string, int>>* mChoices = nullptr;
    bool *mInChoice = nullptr, *mGoodbye = nullptr;
    std::string mLog;
};
static State* W = nullptr;

namespace MWMechanics
{
    struct Stats
    {
        bool isDead() const { return false; }
        bool hasTalkedToPlayer() const { return W->mTalked; }
        void talkedToPlayer() { W->mTalked = true; }
        int getBaseDisposition() const { return W->mDisposition; }
        void setBaseDisposition(int v) { W->mDisposition = v; }
    };
    using CreatureStats = Stats;
}
namespace MWWorld
{
    struct SafePtr
    {
        template <class T>
        explicit SafePtr(const T&) {}
    };
    struct ContainerStore
    {
        static constexpr int sGoldId = 0;
        bool mPlayer;
        void remove(int, int n) { if (mPlayer) W->mGold -= n; ++W->mStamp; }
        void add(int, int n) { if (mPlayer) W->mGold += n; ++W->mStamp; }
    };
    struct Ptr;
    struct Class
    {
        const Speaker* mOf;
        bool isNpc() const { return !mOf || !mOf->mRace.empty(); }
        MWMechanics::Stats& getNpcStats(const Ptr&) const { static MWMechanics::Stats s; return s; }
        MWMechanics::Stats& getCreatureStats(const Ptr& p) const { return getNpcStats(p); }
        ContainerStore& getContainerStore(const Ptr&) const { static ContainerStore s[2]{ { false }, { true } }; return s[mOf ? 0 : 1]; }
        void skillUsageSucceeded(const Ptr&, int, int) const {}
    };
    struct CellRef
    {
        ESM::RefId mId;
        const ESM::RefId& getRefId() const { return mId; }
    };
    struct RefData
    {
        int mLocals = 0;
        int& getLocals() { return mLocals; }
    };
    struct Ptr
    {
        const Speaker* mOf = nullptr;
        Class getClass() const { return { mOf }; }
        CellRef getCellRef() const { return { mOf->mId }; }
        RefData& getRefData() const { static RefData d; return d; }
    };
    template <class T>
    struct Store;
    template <>
    struct Store<ESM::Dialogue>
    {
        auto begin() const { return sDialogues.cbegin(); }
        auto end() const { return sDialogues.cend(); }
        bool getKeywordSearchModFlag() const { return false; }
        const ESM::Dialogue* search(const ESM::RefId& id) const
        {
            const auto at = sByName.find(id);
            return at == sByName.end() ? nullptr : &sDialogues[at->second];
        }
        const ESM::Dialogue* find(const ESM::RefId& id) const
        {
            const ESM::Dialogue* found = search(id);
            if (found == nullptr)
            {
                std::printf("no dialogue \"%s\" in the game\n", id.mValue.c_str());
                std::exit(1);
            }
            return found;
        }
    };
    template <>
    struct Store<ESM::GameSetting>
    {
        const ESM::GameSetting* find(const std::string& name) const
        {
            static ESM::GameSetting s;
            s.mValue.mText = name;
            return &s;
        }
    };
    struct ESMStore
    {
        template <class T>
        const Store<T>& get() const { static const Store<T> s{}; return s; }
    };
}
namespace MWMechanics
{
    MWWorld::Ptr getPlayer() { return {}; }
}
namespace MWBase
{
    struct DialogueManager
    {
        enum TopicType { Specific = 1, Exhausted = 2 };
        enum ServiceType { Any = -1, Barter = 1, Travel = 6 };
    };
    struct Journal
    {
        const auto& getTopics() { return W->mSaid; }
        void addTopic(const ESM::RefId& topic, const ESM::RefId& info, const MWWorld::Ptr&)
        {
            std::vector<MWDialogue::Entry>& said = W->mSaid[topic];
            if (std::none_of(said.begin(), said.end(), [&](const MWDialogue::Entry& e) { return e.mInfoId == info; }))
                said.push_back({ info });
        }
    };
    struct LuaManager
    {
        void onDialogueResponse(const MWWorld::Ptr&, const ESM::DialInfo& info, const ESM::Dialogue&) { W->mLog += "event " + info.mId.mValue + ";"; }
    };
    struct World
    {
        void updateDialogueGlobals() { ++W->mWalks; }
    };
    struct MechanicsManager
    {
        enum PersuasionType { PT_Admire, PT_Intimidate, PT_Taunt, PT_Bribe10, PT_Bribe100, PT_Bribe1000 };
        void getPersuasionDispositionChange(const MWWorld::Ptr&, PersuasionType type, bool& success, int& temp, int& perm)
        {
            success = (W->mStamp + type) % 3 != 0;
            temp = success ? 12 : -9;
            perm = success ? 4 : -3;
            ++W->mStamp;
        }
    };
    struct Environment
    {
        Journal mJournal;
        LuaManager mLua;
        World mWorld;
        MechanicsManager mMechanics;
        MWWorld::ESMStore mStore;
        static Environment& get() { static Environment e; return e; }
        Journal* getJournal() { return &mJournal; }
        LuaManager* getLuaManager() { return &mLua; }
        World* getWorld() { return &mWorld; }
        MechanicsManager* getMechanicsManager() { return &mMechanics; }
        MWWorld::ESMStore* getESMStore() { return &mStore; }
    };
}
namespace Translation
{
    struct Storage
    {
        std::string_view topicKeyword(std::string_view topic) const { return topic; }
    };
}
namespace Misc::StringUtils
{
    bool ciLess(const std::string& a, const std::string& b) { return ESM::RefId::stringRefId(a) < ESM::RefId::stringRefId(b); }
}
struct Log
{
    template <class T>
    Log& operator<<(const T&) { return *this; }
};
#define Log(x) Log()
namespace MWScript
{
    struct InterpreterContext
    {
        InterpreterContext(int*, const MWWorld::Ptr&) {}
    };
    template <class T>
    void installOpcodes(T&) {}
}
namespace MWMP
{
    struct ScriptRunScope
    {
        explicit ScriptRunScope(const std::string&) {}
    };
}
namespace Interpreter
{
    using Program = std::string;
    std::string fixDefinesDialog(const std::string& text, const MWScript::InterpreterContext&) { return text; }

    /** The words of a line of script, quotes kept together. */
    std::vector<std::string> words(const std::string& line)
    {
        std::vector<std::string> out;
        for (std::size_t i = 0; i < line.size();)
            if (line[i] == ';')
                break;
            else if (line[i] == '"')
            {
                const std::size_t to = std::min(line.find('"', i + 1), line.size());
                out.push_back(line.substr(i + 1, to - i - 1));
                i = to + 1;
            }
            else if (std::string_view(" \t,()").find(line[i]) != std::string_view::npos)
                ++i;
            else
            {
                const std::size_t to = std::min(line.find_first_of(" \t,()\"", i), line.size());
                out.push_back(ESM::RefId::stringRefId(line.substr(i, to - i)).mValue);
                i = to;
            }
        return out;
    }

    struct Interpreter
    {
        // What the results of the game do that a condition may ask for; every other line moves the stamp.
        void run(const Program& program, MWScript::InterpreterContext&)
        {
            for (const std::string& line : split(program, '\x01'))
            {
                const std::vector<std::string> w = words(line);
                if (w.empty())
                    continue;
                W->mLog += "ran " + w[0] + ";";
                ++W->mStamp;
                const auto number = [&](std::size_t i) { return i < w.size() ? std::atoi(w[i].c_str()) : 0; };
                const auto lower = [&](std::size_t i) { return i < w.size() ? ESM::RefId::stringRefId(w[i]).mValue : std::string(); };
                if (w[0] == "journal" || w[0] == "setjournalindex")
                    W->mJournal[lower(1)] = number(2);
                else if (w[0] == "addtopic")
                    W->mKnown->insert(ESM::RefId::stringRefId(lower(1)));
                else if (w[0] == "moddisposition")
                    W->mDisposition += number(1);
                else if (w[0] == "player->additem")
                    W->mItems[lower(1)] += number(2);
                else if (w[0] == "player->removeitem")
                    W->mItems[lower(1)] -= number(2);
                else if (w[0] == "goodbye")
                {
                    *W->mInChoice = false;
                    *W->mGoodbye = true;
                }
                else if (w[0] == "choice")
                    for (std::size_t i = 1; i + 1 < w.size(); i += 2)
                    {
                        *W->mInChoice = true;
                        W->mChoices->emplace_back(w[i], number(i + 1));
                    }
            }
        }
    };
}

namespace MWDialogue
{
    // Longest topic first at the start of each word, as keywordsearch.cpp; nothing here hangs on the difference between the two.
    class KeywordSearch
    {
        std::set<std::string, std::less<>> mWords;
        std::size_t mLongest = 0;

    public:
        struct Match
        {
            std::string mTopicId;
        };
        void clear() { mWords.clear(); }
        void seed(std::string_view word, std::string_view)
        {
            mWords.insert(ESM::RefId::stringRefId(word).mValue);
            mLongest = std::max(mLongest, word.size());
        }
        std::vector<Match> parseHyperText(const std::string& raw, const Translation::Storage&) const
        {
            const std::string text = ESM::RefId::stringRefId(raw).mValue;
            std::vector<Match> out;
            for (std::size_t i = 0; i < text.size(); ++i)
            {
                if (i > 0 && std::string_view("\n\r \t'\"([").find(text[i - 1]) == std::string_view::npos)
                    continue;
                for (std::size_t n = std::min(mLongest, text.size() - i); n > 0; --n)
                    if (mWords.count(std::string_view(text).substr(i, n)))
                    {
                        out.push_back({ text.substr(i, n) });
                        i += n - 1;
                        break;
                    }
            }
            return out;
        }
    };

    // As filter.cpp where it matters: an answer hangs on the speaker, the choice and the state of the world, and on nothing else.
    class Filter
    {
        const Speaker& mActor;
        int mChoice;
        bool mTalked;

        bool selected(const ESM::Select& s) const
        {
            const std::string name = ESM::RefId::stringRefId(s.mName).mValue;
            double value = 0;
            if (s.mType == '1' && s.mFunction == "50")
            {
                if (mChoice == -1)
                    return false;
                value = mChoice;
            }
            else if (s.mType == 'T')
                value = mTalked;
            else if (s.mType == '4')
                value = W->mJournal.count(name) ? W->mJournal.at(name) : 0;
            else if (s.mType == '5')
                value = W->mItems.count(name) ? W->mItems.at(name) : 0;
            else if (s.mType == '6')
                value = 0;
            else if (s.mType >= '7' && s.mType <= 'B')
                return name != (s.mType == '7' ? mActor.mId : s.mType == '8' ? mActor.mFaction : s.mType == '9' ? mActor.mClass : mActor.mRace).mValue;
            else // whatever else it asks for: something of this moment
            {
                unsigned h = W->mStamp * 2654435761u + static_cast<unsigned>(s.mType);
                for (const char c : s.mFunction + name)
                    h = h * 31 + static_cast<unsigned char>(c);
                value = (h >> 7) % 3;
            }
            switch (s.mCompare)
            {
                case '1': return value != s.mValue;
                case '2': return value > s.mValue;
                case '3': return value >= s.mValue;
                case '4': return value < s.mValue;
                case '5': return value <= s.mValue;
                default: return value == s.mValue;
            }
        }
        bool fits(const ESM::DialInfo& i) const
        {
            if (!i.mActor.empty() ? i.mActor != mActor.mId : mActor.mRace.empty())
                return false;
            if ((!i.mRace.empty() && i.mRace != mActor.mRace) || (!i.mClass.empty() && i.mClass != mActor.mClass)
                || (!i.mFaction.empty() && i.mFaction != mActor.mFaction) || (i.mGender != -1 && i.mGender != mActor.mGender))
                return false;
            return std::all_of(i.mSelects.begin(), i.mSelects.end(), [&](const ESM::Select& s) { return selected(s); });
        }

    public:
        using Response = std::pair<const ESM::Dialogue*, const ESM::DialInfo*>;
        Filter(const MWWorld::Ptr& actor, int choice, bool talked) : mActor(*actor.mOf), mChoice(choice), mTalked(talked) {}
        std::vector<Response> list(const ESM::Dialogue& dialogue, bool refusal, bool, bool invert = false) const
        {
            bool disliked = false;
            for (const ESM::DialInfo& i : dialogue.mInfo)
                if (fits(i))
                {
                    if (mActor.mRace.empty() || (invert ? i.mDisposition == 0 || W->mDisposition < i.mDisposition : W->mDisposition >= i.mDisposition))
                        return { { &dialogue, &i } };
                    disliked = true;
                }
            if (disliked && refusal)
                if (const auto at = sByName.find(ESM::RefId::stringRefId("Info Refusal")); at != sByName.end())
                    return list(sDialogues[at->second], false, false);
            return {};
        }
        Response search(const ESM::Dialogue& dialogue, bool refusal) const
        {
            const std::vector<Response> found = list(dialogue, refusal, false);
            return found.empty() ? Response{} : found[0];
        }
    };
}
struct ResponseCallback
{
    void addResponse(std::string_view title, std::string_view text) { W->mLog += std::string(title) + ": " + std::string(text) + ";"; }
};

#define NS Now
#define IMPL "now.inc"
#define MORE , bool listFollows = true
#include "manager.inc"
#undef NS
#undef IMPL
#undef MORE
#define NS Before
#define IMPL "before.inc"
#define MORE
#include "manager.inc"

/** One of the two: its manager, its world and what its window shows. */
template <class Manager>
struct Side
{
    State mWorld;
    Manager mTalk;
    std::list<std::string> mShown;
    ResponseCallback mSays;

    void begin()
    {
        W = &mWorld;
        mWorld.mKnown = &mTalk.mKnownTopics;
        mWorld.mChoices = &mTalk.mChoices;
        mWorld.mInChoice = &mTalk.mIsInChoice;
        mWorld.mGoodbye = &mTalk.mGoodbye;
        mWorld.mWalks = 0;
        mWorld.mLog.clear();
    }
    /** DialogueWindow::updateTopics. */
    void list() { mShown = mTalk.getAvailableTopics(); }
    /** Everything a player can see or a later step can hang on. */
    std::vector<std::string> all() const
    {
        std::vector<std::string> out{ "said " + mWorld.mLog, "stamp " + std::to_string(mWorld.mStamp), "disposition " + std::to_string(mWorld.mDisposition) };
        for (const std::string& t : mShown)
            out.push_back("shown " + t);
        for (const ESM::Dialogue& d : sDialogues)
            if (const int flag = mTalk.getTopicFlag(d.mId))
                out.push_back("look of " + d.mId.mValue + " " + std::to_string(flag));
        for (const ESM::RefId& t : mTalk.mKnownTopics)
            out.push_back("knows " + t.mValue);
        for (const auto& [text, value] : mTalk.mChoices)
            out.push_back("choice " + text + " " + std::to_string(value));
        for (const auto& [quest, index] : mWorld.mJournal)
            out.push_back("journal " + quest + " " + std::to_string(index));
        for (const auto& [topic, infos] : mWorld.mSaid)
            out.push_back("heard " + topic.mValue + " " + std::to_string(infos.size()));
        return out;
    }
};

static void load(const char* path)
{
    std::ifstream in(path);
    for (std::string line; std::getline(in, line);)
    {
        const std::vector<std::string> f = split(line, '\t');
        const auto id = [&](std::size_t i) { return ESM::RefId::stringRefId(f.at(i)); };
        if (f[0] == "D")
        {
            sByName.emplace(id(2), sDialogues.size());
            sDialogues.push_back({ id(2), f[2], std::atoi(f[1].c_str()), {} });
        }
        else if (f[0] == "I")
        {
            ESM::DialInfo i;
            i.mId = id(1), i.mActor = id(2), i.mRace = id(3), i.mClass = id(4), i.mFaction = id(5);
            i.mGender = std::atoi(f.at(6).c_str()), i.mDisposition = std::atoi(f.at(7).c_str());
            i.mResponse = f.at(8), i.mResultScript = f.at(9);
            for (std::size_t s = 10; s < f.size(); ++s)
            {
                const std::vector<std::string> p = split(f[s], '\x02');
                i.mSelects.push_back({ p.at(0)[0], p.at(1), p.at(3), p.at(2)[0], std::atof(p.at(4).c_str()) });
            }
            sDialogues.back().mInfo.push_back(std::move(i));
        }
        else if (f[0] == "N")
            sSpeakers.push_back({ id(1), id(2), id(3), id(4), std::atoi(f.at(5).c_str()), std::atoi(f.at(6).c_str()) });
    }
}

// arguments: the game, how many speakers, how many states of the world for each, how many steps a talk
int main(int argc, char** argv)
{
    if (argc != 5)
        return 2;
    load(argv[1]);
    const std::size_t speakers = std::atoi(argv[2]), states = std::atoi(argv[3]), steps = std::atoi(argv[4]);
    // The quests and things the conditions ask for, with the values they ask for: a state is a draw of these.
    std::vector<ESM::Select> asked;
    for (const ESM::Dialogue& d : sDialogues)
        for (const ESM::DialInfo& i : d.mInfo)
            for (const ESM::Select& s : i.mSelects)
                if (s.mType == '4' || s.mType == '5')
                    asked.push_back(s);
    std::mt19937 dice(3703);
    const auto draw = [&](std::size_t n) { return n ? dice() % n : 0; };
    std::map<std::string, int> done, listed;
    int talks = 0;
    for (std::size_t n = 0; n < std::min(speakers, sSpeakers.size()); ++n)
        for (std::size_t s = 0; s < states; ++s)
        {
            const Speaker& who = sSpeakers[speakers >= sSpeakers.size() ? n : draw(sSpeakers.size())];
            Side<Now::DialogueManager> now;
            Side<Before::DialogueManager> before;
            const auto both = [&](const auto& f) { now.begin(); f(now); before.begin(); f(before); };
            // A friend's credit, a quest gone on elsewhere, an hour later.
            const auto elsewhere = [&](std::size_t many) {
                for (std::size_t i = 0; i < many && !asked.empty(); ++i)
                {
                    const ESM::Select& a = asked[draw(asked.size())];
                    const int value = static_cast<int>(a.mValue) + static_cast<int>(draw(3));
                    both([&](auto& side) { (a.mType == '4' ? side.mWorld.mJournal : side.mWorld.mItems)[ESM::RefId::stringRefId(a.mName).mValue] = value; ++side.mWorld.mStamp; });
                }
            };
            elsewhere(s * asked.size() / 4); // the first is a new game
            const int disposition = who.mDisposition + static_cast<int>(draw(61)) - 30;
            const std::size_t knows = s * sDialogues.size() / 5;
            both([&](auto& side) { side.mWorld.mDisposition = disposition; });
            for (std::size_t i = 0; i < knows; ++i)
            {
                const ESM::RefId topic = sDialogues[draw(sDialogues.size())].mId;
                both([&](auto& side) { side.mTalk.mKnownTopics.insert(topic); });
            }
            ++talks;
            bool open = false;
            for (std::size_t step = 0; step < steps; ++step)
            {
                std::string what;
                int less = 0; // askings today's saves
                if (!open)
                {
                    bool greeted[2] = {};
                    int at = 0;
                    both([&](auto& side) {
                        if ((greeted[at++] = side.mTalk.startDialogue(MWWorld::Ptr{ &who }, &side.mSays)))
                            side.list();
                    });
                    what = greeted[0] ? "greeting" : "no greeting";
                    if (greeted[0] != greeted[1])
                    {
                        std::printf("%s: greeted by one only\n", who.mId.mValue.c_str());
                        return 1;
                    }
                    open = greeted[0];
                    less = open ? 1 : 0;
                    if (!open)
                        step = steps;
                }
                else if (const auto& choices = before.mTalk.mChoices; before.mTalk.mIsInChoice && !choices.empty())
                {
                    const int answer = draw(8) ? choices[draw(choices.size())].second : 77; // 77: nobody has a line for it
                    what = "answer";
                    less = 1;
                    both([&](auto& side) { side.mTalk.questionAnswered(answer, &side.mSays); side.list(); });
                }
                else if (const std::size_t kind = draw(12); kind < 7 && !before.mShown.empty())
                {
                    const std::string topic = *std::next(before.mShown.begin(), draw(before.mShown.size()));
                    both([&](auto& side) { side.mTalk.keywordSelected(topic, &side.mSays); side.list(); });
                    // A friend may have changed what the list was made from: then there is no answer, and nothing is saved.
                    const bool answered = !before.mWorld.mLog.empty();
                    what = answered ? "topic" : "topic without an answer";
                    less = answered ? 1 : 0;
                }
                else if (kind < 9)
                {
                    const int type = static_cast<int>(draw(6));
                    both([&](auto& side) { side.mTalk.persuade(type, &side.mSays); side.list(); });
                    const bool answered = !before.mWorld.mLog.empty();
                    what = answered ? "persuasion" : "persuasion without an answer";
                    less = answered ? 1 : 0;
                }
                else if (kind == 9)
                {
                    what = "service"; // the window asks for the list only after the general refusal
                    both([&](auto& side) { if (side.mTalk.checkServiceRefused(&side.mSays)) side.list(); });
                }
                else if (kind == 10)
                {
                    what = "one service";
                    both([&](auto& side) { side.mTalk.checkServiceRefused(&side.mSays, MWBase::DialogueManager::Barter); });
                }
                else
                {
                    what = "elsewhere, and the list again";
                    elsewhere(1 + draw(5));
                    both([&](auto& side) { side.list(); });
                }
                ++done[what];
                const std::vector<std::string> a = now.all(), b = before.all();
                if (a != b)
                {
                    const std::size_t at = std::mismatch(a.begin(), a.begin() + std::min(a.size(), b.size()), b.begin()).first - a.begin();
                    std::printf("%s, state %zu, step %zu (%s) differs: today \"%.150s\", before \"%.150s\"\n", who.mId.mValue.c_str(), s, step, what.c_str(),
                        at < a.size() ? a[at].c_str() : "-", at < b.size() ? b[at].c_str() : "-");
                    return 1;
                }
                if (now.mWorld.mWalks != before.mWorld.mWalks - less)
                {
                    std::printf("%s, step %zu (%s): %d askings, %d before\n", who.mId.mValue.c_str(), step, what.c_str(), now.mWorld.mWalks, before.mWorld.mWalks);
                    return 1;
                }
                listed[what] += static_cast<int>(before.mShown.size());
                if (*before.mWorld.mGoodbye)
                    open = false;
            }
        }
    for (const auto& [what, n] : done)
        std::printf("%s: %d times, %d topics shown\n", what.c_str(), n, listed[what]);
    std::printf("%d talks the same\n", talks);
}
