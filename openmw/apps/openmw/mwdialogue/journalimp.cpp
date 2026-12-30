#include "journalimp.hpp"

#include <algorithm>
#include <functional>
#include <iterator>
#include <stdexcept>

#include <components/esm3/esmreader.hpp>
#include <components/esm3/esmwriter.hpp>
#include <components/esm3/journalentry.hpp>
#include <components/esm3/loadclas.hpp>
#include <components/esm3/loaddial.hpp>
#include <components/esm3/loadfact.hpp>
#include <components/esm3/loadinfo.hpp>
#include <components/esm3/loadnpc.hpp>
#include <components/esm3/loadrace.hpp>
#include <components/esm3/queststate.hpp>

#include <components/interpreter/defines.hpp>
#include <components/misc/strings/algorithm.hpp>

#include "../mwmp/speakerdefines.hpp"
#include "../mwscript/interpretercontext.hpp"
#include "../mwmechanics/npcstats.hpp"
#include "../mwworld/class.hpp"
#include "../mwworld/esmstore.hpp"
#include "../mwworld/globals.hpp"

#include "../mwbase/environment.hpp"
#include "../mwbase/windowmanager.hpp"
#include "../mwbase/world.hpp"

namespace MWDialogue
{
    Quest& Journal::getOrStartQuest(const ESM::RefId& id)
    {
        TQuestContainer::iterator iter = mQuests.find(id);

        if (iter == mQuests.end())
            iter = mQuests.emplace(id, Quest(id)).first;

        return iter->second;
    }

    Quest* Journal::getQuestOrNull(const ESM::RefId& id)
    {
        TQuestContainer::iterator iter = mQuests.find(id);
        if (iter == mQuests.end())
        {
            return nullptr;
        }

        return &(iter->second);
    }

    Topic& Journal::getTopic(const ESM::RefId& id)
    {
        TTopicContainer::iterator iter = mTopics.find(id);

        if (iter == mTopics.end())
        {
            std::pair<TTopicContainer::iterator, bool> result = mTopics.insert(std::make_pair(id, Topic(id)));

            iter = result.first;
        }

        return iter->second;
    }

    bool Journal::isThere(const ESM::RefId& topicId, const ESM::RefId& infoId) const
    {
        if (const ESM::Dialogue* dialogue
            = MWBase::Environment::get().getESMStore()->get<ESM::Dialogue>().search(topicId))
        {
            if (infoId.empty())
                return true;

            for (const ESM::DialInfo& info : dialogue->mInfo)
                if (info.mId == infoId)
                    return true;
        }

        return false;
    }

    Journal::Journal() {}

    void Journal::clear()
    {
        mJournal.clear();
        mQuests.clear();
        mTopics.clear();
    }

    void Journal::stash()
    {
        if (mStashed)
            return; // never clobber the real stash with a borrowed one
        mStashedJournal = std::move(mJournal);
        mStashedQuests = std::move(mQuests);
        mStashedTopics = std::move(mTopics);
        mJournal.clear();
        mQuests.clear();
        mTopics.clear();
        mStashed = true;
    }

    void Journal::unstash()
    {
        if (!mStashed)
            return;
        // The borrowed campaign is discarded wholesale; the originals move back as the very
        // same objects, so the restore is exact rather than a reconstruction.
        mJournal = std::move(mStashedJournal);
        mQuests = std::move(mStashedQuests);
        mTopics = std::move(mStashedTopics);
        mStashedJournal.clear();
        mStashedQuests.clear();
        mStashedTopics.clear();
        mStashed = false;
    }

    void Journal::addEntry(const ESM::RefId& id, int index, const MWWorld::Ptr& actor)
    {
        addEntryStamped(id, index, [&] {
            StampedJournalEntry entry = StampedJournalEntry::makeFromQuest(id, index, actor);
            // OT3-1063 (finding 011): WHO WROTE IT. A dialogue result's `Journal` runs with the
            // speaker as its actor, and %Name in the text is the speaker's name. Kept on the entry
            // (the journal window shows a quest entry's text only), so a multiplayer session can
            // send it with the stage and rebuild the same text after a relog (addEntryNamed). A
            // global script's entry has the player as its actor: nothing to keep.
            if (!actor.isEmpty() && actor != MWBase::Environment::get().getWorld()->getPlayerPtr())
                entry.mActorName = actor.getClass().getName(actor);
            return entry;
        });
    }

    void Journal::addEntryAt(
        const ESM::RefId& id, int index, const MWWorld::Ptr& actor, int day, int month, int dayOfMonth)
    {
        addEntryStamped(id, index, [&] {
            return StampedJournalEntry(id, JournalEntry::idFromIndex(id, index), day, month, dayOfMonth, actor);
        });
    }

    void Journal::addEntryStamped(
        const ESM::RefId& id, int index, const std::function<StampedJournalEntry()>& make, bool quiet)
    {
        // bail out if we already have heard this...
        const ESM::RefId& infoId = JournalEntry::idFromIndex(id, index);
        for (const JournalEntry& entry : mJournal)
            if (entry.mTopic == id && entry.mInfoId == infoId)
            {
                if (getJournalIndex(id) < index)
                {
                    setJournalIndex(id, index);
                    if (!quiet)
                        MWBase::Environment::get().getWindowManager()->messageBox("#{sJournalEntry}");
                }
                return;
            }

        StampedJournalEntry entry = make();

        Quest& quest = getOrStartQuest(id);
        if (quest.addEntry(entry)) // we are doing slicing on purpose here
        {
            // Restart all "other" quests with the same name as well
            std::string_view name = quest.getName();
            for (auto& it : mQuests)
            {
                if (it.second.isFinished() && Misc::StringUtils::ciEqual(it.second.getName(), name))
                    it.second.setFinished(false);
            }
        }

        // there is no need to show empty entries in journal
        if (!entry.getText().empty())
        {
            mJournal.push_back(std::move(entry));
            if (!quiet)
                MWBase::Environment::get().getWindowManager()->messageBox("#{sJournalEntry}");
        }
    }

    void Journal::setJournalIndex(const ESM::RefId& id, int index)
    {
        Quest& quest = getOrStartQuest(id);

        quest.setIndex(index);
    }

    void Journal::addTopic(const ESM::RefId& topicId, const ESM::RefId& infoId, const MWWorld::Ptr& actor)
    {
        Topic& topic = getTopic(topicId);

        JournalEntry entry(topicId, infoId, actor);
        entry.mActorName = actor.getClass().getName(actor);
        topic.addEntry(entry);
    }

    // OT3-1088: THE SPEAKER IS NOT HERE to answer the escapes that name them, so their facts
    // come from their NPC record: the INFO's own speaker, else the record with the stored
    // name. Filled first; the engine's pass then fills the player's and the globals' with no
    // actor and no longer throws "no implicit reference" for each (mwmp/speakerdefines.hpp).
    // OT3-1063 (finding 011): shared by the Topics tab and the quest journal's rebuild.
    static MWMP::SpeakerFacts speakerFacts(const ESM::DialInfo& info, std::string_view actorName)
    {
        const MWWorld::ESMStore& store = *MWBase::Environment::get().getESMStore();
        MWMP::SpeakerFacts facts;
        facts.name = std::string(actorName);
        const ESM::NPC* npc = info.mActor.empty() ? nullptr : store.get<ESM::NPC>().search(info.mActor);
        if (npc == nullptr && !actorName.empty())
        {
            for (const ESM::NPC& candidate : store.get<ESM::NPC>())
                if (Misc::StringUtils::ciEqual(candidate.mName, actorName))
                {
                    npc = &candidate;
                    break;
                }
        }
        if (npc != nullptr)
        {
            if (facts.name.empty())
                facts.name = npc->mName;
            if (const ESM::Race* race = store.get<ESM::Race>().search(npc->mRace))
                facts.race = race->mName;
            if (const ESM::Class* cls = store.get<ESM::Class>().search(npc->mClass))
                facts.cls = cls->mName;
        }
        // Finding 421: the player's rank in the speaker's faction (%PCRank, 286 topic responses)
        // comes from the speaker too. A record without a faction leaves the response's own filter,
        // which the speaker passed; none at all reads "%", as InterpreterContext answers.
        const ESM::RefId factionId = npc != nullptr && !npc->mFaction.empty() ? npc->mFaction : info.mFaction;
        facts.faction = facts.rank = facts.pcRank = facts.nextPcRank = "%";
        if (const ESM::Faction* faction = factionId.empty() ? nullptr : store.get<ESM::Faction>().search(factionId))
        {
            facts.faction = faction->mName;
            const int rank = npc != nullptr && npc->mFaction == factionId ? npc->mNpdt.mRank : -1;
            if (rank >= 0 && rank <= 9)
                facts.rank = faction->mRanks[rank];
            const MWWorld::Ptr player = MWBase::Environment::get().getWorld()->getPlayerPtr();
            const auto& ranks = player.getClass().getNpcStats(player).getFactionRanks();
            const auto it = ranks.find(factionId);
            // As getPCRank and getPCNextRank: no member reads the first rank, and the top rank has no next.
            const int current = it == ranks.end() ? -1 : it->second;
            facts.pcRank = faction->mRanks[std::clamp(current, 0, 9)];
            facts.nextPcRank = faction->mRanks[std::clamp(current + 1, 0, 9)];
        }
        return facts;
    }

    void Journal::addEntryNamed(
        const ESM::RefId& id, int index, std::string_view actorName, int day, int month, int dayOfMonth, bool quiet)
    {
        if (actorName.empty())
        {
            const MWWorld::Ptr player = MWBase::Environment::get().getWorld()->getPlayerPtr();
            if (day < 0)
                addEntry(id, index, player);
            else
                addEntryStamped(
                    id, index,
                    [&] {
                        return StampedJournalEntry(
                            id, JournalEntry::idFromIndex(id, index), day, month, dayOfMonth, player);
                    },
                    quiet);
            return;
        }
        addEntryStamped(id, index, [&] {
            const ESM::RefId& infoId = JournalEntry::idFromIndex(id, index);
            const ESM::Dialogue* dialogue = MWBase::Environment::get().getESMStore()->get<ESM::Dialogue>().find(id);
            const ESM::DialInfo* info = nullptr;
            for (const ESM::DialInfo& candidate : dialogue->mInfo)
                if (candidate.mId == infoId)
                    info = &candidate;
            if (info == nullptr)
                throw std::runtime_error("unknown info ID " + infoId.toDebugString() + " for topic " + id.toDebugString());
            // The speaker's escapes from their record, then the player's and the globals' with no
            // actor: what the speaker's own dialogue wrote (finding 011: "I showed %Name my
            // Wizard's Staff." read the player's name after every relog).
            const MWMP::SpeakerFacts facts = speakerFacts(*info, actorName);
            MWScript::InterpreterContext interpreterContext(nullptr, MWWorld::Ptr());
            ESM::JournalEntry record;
            record.mType = ESM::JournalEntry::Type_Journal;
            record.mTopic = id;
            record.mInfo = infoId;
            record.mActorName = facts.name;
            record.mText
                = Interpreter::fixDefinesDialog(MWMP::fillSpeakerDefines(info->mResponse, facts), interpreterContext);
            MWBase::World* world = MWBase::Environment::get().getWorld();
            record.mDay = day >= 0 ? day : world->getGlobalInt(MWWorld::Globals::sDaysPassed);
            record.mMonth = day >= 0 ? month : world->getGlobalInt(MWWorld::Globals::sMonth);
            record.mDayOfMonth = day >= 0 ? dayOfMonth : world->getGlobalInt(MWWorld::Globals::sDay);
            return StampedJournalEntry(record);
        }, quiet);
    }

    void Journal::addTopicEntry(const ESM::RefId& topicId, const ESM::RefId& infoId, std::string_view actorName)
    {
        // Same guard a save game load applies (readRecord): content that no longer has the
        // topic or the response is skipped, not thrown on.
        if (infoId.empty() || !isThere(topicId, infoId))
            return;

        const MWWorld::ESMStore& store = *MWBase::Environment::get().getESMStore();
        const ESM::Dialogue* dialogue = store.get<ESM::Dialogue>().find(topicId);
        const ESM::DialInfo* info = nullptr;
        for (const ESM::DialInfo& candidate : dialogue->mInfo)
            if (candidate.mId == infoId)
                info = &candidate;
        if (info == nullptr)
            return;

        // OT3-1088: THE SPEAKER IS NOT HERE to answer the escapes that name them (speakerFacts).
        const MWMP::SpeakerFacts facts = speakerFacts(*info, actorName);
        MWScript::InterpreterContext interpreterContext(nullptr, MWWorld::Ptr());
        ESM::JournalEntry record;
        record.mTopic = topicId;
        record.mInfo = infoId;
        record.mActorName = facts.name;
        record.mText = Interpreter::fixDefinesDialog(MWMP::fillSpeakerDefines(info->mResponse, facts), interpreterContext);
        getTopic(topicId).addEntry(JournalEntry(record));
    }

    void Journal::removeLastAddedTopicResponse(const ESM::RefId& topicId, std::string_view actorName)
    {
        Topic& topic = getTopic(topicId);

        topic.removeLastAddedResponse(actorName);

        if (topic.begin() == topic.end())
            mTopics.erase(mTopics.find(topicId)); // All responses removed -> remove topic
    }

    int Journal::getJournalIndex(const ESM::RefId& id) const
    {
        TQuestContainer::const_iterator iter = mQuests.find(id);

        if (iter == mQuests.end())
            return 0;

        return iter->second.getIndex();
    }

    size_t Journal::countSavedGameRecords() const
    {
        std::size_t count = mQuests.size();

        for (const auto& [_, quest] : mQuests)
            count += quest.size();

        count += mJournal.size();

        for (const auto& [_, topic] : mTopics)
            count += topic.size();

        return count;
    }

    void Journal::write(ESM::ESMWriter& writer, Loading::Listener& progress) const
    {
        for (const auto& [_, quest] : mQuests)
        {
            ESM::QuestState state;
            quest.write(state);
            writer.startRecord(ESM::REC_QUES);
            state.save(writer);
            writer.endRecord(ESM::REC_QUES);

            for (const Entry& questEntry : quest)
            {
                ESM::JournalEntry entry;
                entry.mType = ESM::JournalEntry::Type_Quest;
                entry.mTopic = quest.getTopic();
                questEntry.write(entry);
                writer.startRecord(ESM::REC_JOUR);
                entry.save(writer);
                writer.endRecord(ESM::REC_JOUR);
            }
        }

        for (const StampedJournalEntry& journalEntry : mJournal)
        {
            ESM::JournalEntry entry;
            entry.mType = ESM::JournalEntry::Type_Journal;
            journalEntry.write(entry);
            writer.startRecord(ESM::REC_JOUR);
            entry.save(writer);
            writer.endRecord(ESM::REC_JOUR);
        }

        for (const auto& [_, topic] : mTopics)
        {
            for (const Entry& topicEntry : topic)
            {
                ESM::JournalEntry entry;
                entry.mType = ESM::JournalEntry::Type_Topic;
                entry.mTopic = topic.getTopic();
                topicEntry.write(entry);
                writer.startRecord(ESM::REC_JOUR);
                entry.save(writer);
                writer.endRecord(ESM::REC_JOUR);
            }
        }
    }

    void Journal::readRecord(ESM::ESMReader& reader, uint32_t type)
    {
        if (type == ESM::REC_JOUR)
        {
            ESM::JournalEntry record;
            record.load(reader);

            if (isThere(record.mTopic, record.mInfo))
                switch (record.mType)
                {
                    case ESM::JournalEntry::Type_Quest:

                        getOrStartQuest(record.mTopic).insertEntry(record);
                        break;

                    case ESM::JournalEntry::Type_Journal:

                        mJournal.push_back(record);
                        break;

                    case ESM::JournalEntry::Type_Topic:

                        getTopic(record.mTopic).insertEntry(record);
                        break;
                }
        }
        else if (type == ESM::REC_QUES)
        {
            ESM::QuestState record;
            record.load(reader);

            if (isThere(record.mTopic))
            {
                std::pair<TQuestContainer::iterator, bool> result
                    = mQuests.insert(std::make_pair(record.mTopic, record));
                // reapply quest index, this is to handle users upgrading from only
                // Morrowind.esm (no quest states) to Morrowind.esm + Tribunal.esm
                result.first->second.setIndex(record.mState);
            }
        }
    }
}
