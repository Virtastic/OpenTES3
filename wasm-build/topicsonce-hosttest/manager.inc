// The dialogue manager's own functions (IMPL) inside namespace NS: test.cpp includes this twice, once with the engine's
// functions of today and once with those of before (before.inc). What neither changed comes from today's source (same.inc).
namespace NS
{
    using namespace MWDialogue;
    class DialogueManager
    {
    public:
        struct ActorKnownTopicInfo
        {
            int mFlags;
            const ESM::DialInfo* mInfo;
        };
        using ServiceType = MWBase::DialogueManager::ServiceType;
        std::set<ESM::RefId> mKnownTopics;
        std::map<ESM::RefId, ActorKnownTopicInfo> mActorKnownTopics;
        Translation::Storage mTranslationDataStorage;
        mutable bool mKeywordSearchInitialized = false;
        mutable KeywordSearch mKeywordSearch;
        MWWorld::Ptr mActor;
        struct { template <class T> void operator=(const T&) {} } mPartner; // OT3-3275, before anybody is asked
        void settlePartner(const MWWorld::Ptr&) {} // it ends the talk before, where there was one: no topic is asked in it
        bool mTalkedTo = false;
        int mChoice = -1;
        ESM::RefId mLastTopic;
        bool mIsInChoice = false;
        bool mGoodbye = false;
        std::vector<std::pair<std::string, int>> mChoices;
        int mOriginalDisposition = 0, mCurrentDisposition = 0, mPermanentDispositionChange = 0;

        const KeywordSearch& getKeywordSearch() const;
        std::vector<ESM::RefId> parseTopicIdsFromText(const std::string& text) const;
        void addTopicsFromText(const std::string& text MORE);
        bool mAsked = false;
        void askActor();
        void markExhausted();
        void updateActorKnownTopics();
        void updateGlobals();
        std::optional<Interpreter::Program> compile(const std::string& cmd, const MWWorld::Ptr&) { return cmd; }
        void executeScript(const std::string& script, const MWWorld::Ptr& actor, const std::string& scope = {});
        bool reopenMenu(ResponseCallback*) { return false; } // the same steps in the same order: read in topicsonce3703.test.ts
        void executeTopic(const ESM::RefId& topic, ResponseCallback* callback);
        const ESM::Dialogue* searchDialogue(const ESM::RefId& id);
        void updateOriginalDisposition();
        bool startDialogue(const MWWorld::Ptr& actor, ResponseCallback* callback);
        std::list<std::string> getAvailableTopics();
        int getTopicFlag(const ESM::RefId& topicId) const;
        bool inJournal(const ESM::RefId& topicId, const ESM::RefId& infoId) const;
        bool checkServiceRefused(ResponseCallback* callback, ServiceType service = ServiceType::Any);
        void keywordSelected(std::string_view keyword, ResponseCallback* callback);
        void questionAnswered(int answer, ResponseCallback* callback);
        void persuade(int type, ResponseCallback* callback);
    };
#include IMPL
#include "same.inc"
}
