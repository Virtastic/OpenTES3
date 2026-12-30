// Modified by Virtastic (https://virtastic.app) for OpenTES3, 2025-2026.
// See WASM_ADAPTATIONS.md at the repository root for details of the changes.
#include "statemanagerimp.hpp"

#include "../mwmp/netmanager.hpp"

#include <cstdlib>
#include <filesystem>
#include <optional>
#include <string>
#include <string_view>
#include <utility>
#include <vector>

#ifdef __EMSCRIPTEN__
#include <emscripten.h>
#endif

#include <SDL_clipboard.h>

#include <components/debug/debuglog.hpp>

#include <components/esm3/actoridconverter.hpp>
#include <components/esm3/esmreader.hpp>
#include <components/esm3/esmwriter.hpp>
#include <components/esm3/loadcell.hpp>
#include <components/esm3/loadclas.hpp>

#include <components/l10n/manager.hpp>

#include <components/loadinglistener/loadinglistener.hpp>

#include <components/files/conversion.hpp>
#include <components/misc/algorithm.hpp>
#include <components/settings/values.hpp>

#include <osg/Image>

#include <osgDB/Registry>

#include "../mwbase/dialoguemanager.hpp"
#include "../mwbase/environment.hpp"
#include "../mwbase/inputmanager.hpp"
#include "../mwbase/journal.hpp"
#include "../mwbase/luamanager.hpp"
#include "../mwbase/mechanicsmanager.hpp"
#include "../mwbase/scriptmanager.hpp"
#include "../mwbase/soundmanager.hpp"
#include "../mwbase/windowmanager.hpp"
#include "../mwbase/world.hpp"

#include "../mwworld/cellstore.hpp"
#include "../mwworld/class.hpp"
#include "../mwworld/datetimemanager.hpp"
#include "../mwworld/esmstore.hpp"
#include "../mwworld/globals.hpp"
#include "../mwworld/scene.hpp"
#include "../mwworld/worldmodel.hpp"

#include "../mwmechanics/actorutil.hpp"
#include "../mwmechanics/npcstats.hpp"

#include "../mwscript/globalscripts.hpp"

#include "quicksavemanager.hpp"

namespace
{
    // OT3-310: the engine already prompts for MISSING content files (confirmLoading). This covers
    // the case upstream accepts silently: every file is present but the load order differs, which
    // can change which plugin wins a record. Extra files active now are named in the same prompt
    // but never prompt on their own (upstream deliberately tolerates them). Single player only:
    // the caller has already returned for a joined MP client, and a headless peer never prompts.
    // loadOrderPrompt is the question (nothing when the save loads without asking); confirmLoadOrder
    // puts it up. They are two steps because the web shows the box a frame later (OT3-608).
    std::optional<std::string> loadOrderPrompt(
        const std::vector<std::string>& saved, const std::vector<std::string>& current)
    {
        if (std::getenv("OPENMW_HEADLESS") != nullptr)
            return std::nullopt;
        if (MWMP::NetManager::instance().state() != MWMP::NetManager::State::Offline)
            return std::nullopt;

        constexpr size_t displayLimit = 12;

        // Files active now that the save did not have, and the current order restricted to the
        // files the save did have.
        std::vector<std::string> extra;
        std::vector<std::string> currentCommon;
        for (const std::string& file : current)
        {
            bool inSave = false;
            for (const std::string& savedFile : saved)
                if (Misc::StringUtils::ciEqual(file, savedFile))
                {
                    inSave = true;
                    break;
                }
            if (inSave)
                currentCommon.push_back(file);
            else
                extra.push_back(file);
        }

        // Callers only get here with no missing files, so the sizes match; guard anyway.
        size_t firstDiff = saved.size();
        for (size_t i = 0; i < saved.size() && i < currentCommon.size(); ++i)
            if (!Misc::StringUtils::ciEqual(saved[i], currentCommon[i]))
            {
                firstDiff = i;
                break;
            }

        if (firstDiff == saved.size())
        {
            if (!extra.empty())
                Log(Debug::Info) << "Saved game was made without " << extra.size()
                                 << " content file(s) active now; loading anyway";
            return std::nullopt;
        }

        Log(Debug::Warning) << "Warning: Saved game load order differs at position " << (firstDiff + 1) << ": was "
                            << saved[firstDiff] << ", now " << currentCommon[firstDiff];

        std::string message = "Mods differ: reordered.\nThis save was made with a different load order.\n\nAt position ";
        message += std::to_string(firstDiff + 1);
        message += " the save had ";
        message += saved[firstDiff];
        message += ", now ";
        message += currentCommon[firstDiff];
        message += ".";
        if (!extra.empty())
        {
            message += "\n\nMods differ: added (";
            message += std::to_string(extra.size());
            message += "):\n";
            for (size_t i = 0; i < extra.size() && i < displayLimit; ++i)
            {
                message += extra[i];
                message += "\n";
            }
            if (extra.size() > displayLimit)
                message += "...\n";
        }
        else
            message += "\n";
        message += "\nLoad anyway?";
        return message;
    }

    // Returns false when the player cancels. On the web the box does not block
    // (WindowManager::interactiveMessageBox), so this returns false with the box still up and
    // StateManager::update reads the answer.
    bool confirmLoadOrder(const std::string& message)
    {
        std::vector<std::string> buttons;
        buttons.emplace_back("#{Interface:Yes}");
        buttons.emplace_back("#{Interface:No}");

        auto windowManager = MWBase::Environment::get().getWindowManager();
        // Yes is the default key focus by index, not by caption: the caption match falls back on
        // the sYes GMST, which a game without Morrowind's settings (the free demo) does not have,
        // and Enter then pressed nothing (OT3-608).
        windowManager->interactiveMessageBox(message, buttons, true, 0);
        return windowManager->readPressedButton() == 0;
    }
}

void MWState::StateManager::cleanup(bool force)
{
    if (mState != State_NoGame || force)
    {
        MWBase::Environment::get().getSoundManager()->clear();
        MWBase::Environment::get().getDialogueManager()->clear();
        MWBase::Environment::get().getJournal()->clear();
        MWBase::Environment::get().getScriptManager()->clear();
        MWBase::Environment::get().getWindowManager()->clear();
        MWBase::Environment::get().getWorld()->clear();
        MWBase::Environment::get().getInputManager()->clear();
        MWBase::Environment::get().getMechanicsManager()->clear();

        mCharacterManager.setCurrentCharacter(nullptr);
        mTimePlayed = 0;
        mTimeSaved = 0;
        mLastSavegame.clear();

        mState = State_NoGame;
        MWBase::Environment::get().getLuaManager()->noGame();
    }
    else
    {
        // TODO: do we need this cleanup?
        MWBase::Environment::get().getLuaManager()->clear();
    }
}

std::map<int, int> MWState::StateManager::buildContentFileIndexMap(const ESM::ESMReader& reader) const
{
    const std::vector<std::string>& current = MWBase::Environment::get().getWorld()->getContentFiles();

    const std::vector<ESM::Header::MasterData>& prev = reader.getGameFiles();

    std::map<int, int> map;

    for (int iPrev = 0; iPrev < static_cast<int>(prev.size()); ++iPrev)
    {
        for (int iCurrent = 0; iCurrent < static_cast<int>(current.size()); ++iCurrent)
            if (Misc::StringUtils::ciEqual(prev[iPrev].name, current[iCurrent]))
            {
                map.insert(std::make_pair(iPrev, iCurrent));
                break;
            }
    }

    return map;
}

MWState::StateManager::StateManager(const std::filesystem::path& saves, const std::vector<std::string>& contentFiles)
    : mQuitRequest(false)
    , mAskLoadRecent(false)
    , mState(State_NoGame)
    , mCharacterManager(saves, contentFiles)
    , mTimePlayed(0)
{
}

void MWState::StateManager::requestQuit()
{
    mQuitRequest = true;
}

bool MWState::StateManager::hasQuitRequest() const
{
    return mQuitRequest;
}

namespace
{
    // OT3-1643: an online boot (index.html sets OPENMW_MP_URL only for ?mp=), whatever the socket's
    // state. The headless sim peer is online too and never saves or loads.
    bool isOnlineSession()
    {
        return std::getenv("OPENMW_MP_URL") != nullptr;
    }
}

void MWState::StateManager::askLoadRecent()
{
    if (MWBase::Environment::get().getWindowManager()->getMode() == MWGui::GM_MainMenu)
        return;
    // OT3-294: in multiplayer the server answers a death (respawn, or downed until a revive or
    // a bleed-out), never a save. With no save this pushed the MAIN MENU over a downed player
    // once the death animation ended (~5 s), for the rest of the down. mp.resurrect still pops
    // one that is already up (luabindings.cpp), e.g. on an engine without this check.
    // OT3-1643: a death during a reconnect window is the server's too.
    if (isOnlineSession())
        return;

    if (!mAskLoadRecent)
    {
        if (mLastSavegame.empty()) // no saves
        {
            MWBase::Environment::get().getWindowManager()->pushGuiMode(MWGui::GM_MainMenu);
        }
        else
        {
            std::string saveName = Files::pathToUnicodeString(mLastSavegame.filename());
            // Assume the last saved game belongs to the current character's slot list.
            const Character* character = getCurrentCharacter();
            if (character)
            {
                for (const auto& slot : *character)
                {
                    if (slot.mPath == mLastSavegame)
                    {
                        saveName = slot.mProfile.mDescription;
                        break;
                    }
                }
            }

            std::vector<std::string> buttons;
            buttons.emplace_back("#{Interface:Yes}");
            buttons.emplace_back("#{Interface:No}");
            auto l10n = MWBase::Environment::get().getL10nManager()->getContext("OMWEngine");
            std::string message = l10n->formatMessage("AskLoadLastSave", { "save" }, { L10n::toUnicode(saveName) });
            MWBase::Environment::get().getWindowManager()->interactiveMessageBox(message, buttons);
            mAskLoadRecent = true;
        }
    }
}

MWState::StateManager::State MWState::StateManager::getState() const
{
    return mState;
}

void MWState::StateManager::newGame(bool bypass)
{
    cleanup();

    if (!bypass)
        MWBase::Environment::get().getWindowManager()->setNewGame(true);

    try
    {
        Log(Debug::Info) << "Starting a new game";
        MWBase::Environment::get().getScriptManager()->getGlobalScripts().addStartup();
        MWBase::Environment::get().getWorld()->startNewGame(bypass);

        mState = State_Running;
        MWBase::Environment::get().getLuaManager()->gameLoaded();

#ifndef __EMSCRIPTEN__
        // Desktop: startNewGame() already blocked on the intro video, so these fades run after it.
        // Emscripten: the intro is cooperative and still playing here (started last in startNewGame),
        // so an instant fade-to-black over it would blank the movie. Its own updateVideoPlayback
        // teardown reveals the running game when the intro ends/skips, so skip the pre-fade.
        MWBase::Environment::get().getWindowManager()->fadeScreenOut(0);
        MWBase::Environment::get().getWindowManager()->fadeScreenIn(1);
#endif
    }
    catch (std::exception& e)
    {
        std::stringstream error;
        error << "Failed to start new game: " << e.what();

        Log(Debug::Error) << error.str();
        cleanup(true);

        MWBase::Environment::get().getWindowManager()->pushGuiMode(MWGui::GM_MainMenu);

        std::vector<std::string> buttons;
        buttons.emplace_back("#{Interface:OK}");
        MWBase::Environment::get().getWindowManager()->interactiveMessageBox(error.str(), buttons);
    }
}

void MWState::StateManager::endGame()
{
    mState = State_Ended;
    MWBase::Environment::get().getLuaManager()->gameEnded();
}

void MWState::StateManager::resumeGame()
{
    mState = State_Running;
    MWBase::Environment::get().getLuaManager()->gameLoaded();
}

void MWState::StateManager::saveGame(std::string_view description, const Slot* slot)
{
    // MP (Phase 5): THE SERVER KEEPS THE SAVE. A client-side savegame of a server-owned
    // world is a fork the server will never honour — loading it would rewind quests,
    // inventory and position that live authoritatively in the world's PlayerDoc. One guard
    // at this chokepoint covers the menu, quicksave, autosave, the wait dialog and the
    // console. Solo is an MP session too (a private world on the server); only the non-MP
    // local game keeps saves.
    // OT3-1643 (finding 169): the test is the online BOOT (OPENMW_MP_URL), not the socket being
    // Joined. A drop or a server restart ("you will be reconnected where you stand") leaves the
    // player in the world with the session Offline/Connecting for seconds to minutes; the old
    // test let F5 write a local save then and F9 load it in the next such window, rewinding the
    // character (and re-declaring items already given away) under the server's nose.
    if (isOnlineSession())
    {
        MWBase::Environment::get().getWindowManager()->messageBox(
            "Saving is disabled in multiplayer. Your character is saved on the server, continuously.");
        return;
    }

    MWBase::Environment::get().getLuaManager()->applyDelayedActions();

    MWState::Character* character = getCurrentCharacter();

    try
    {
        const auto start = std::chrono::steady_clock::now();
        // OT3-3697: what the time went on, for the log line at the end (finding 2754). part(): since the last part.
        auto partStart = start;
        const auto part = [&partStart] {
            const auto from = std::exchange(partStart, std::chrono::steady_clock::now());
            return std::chrono::duration_cast<std::chrono::milliseconds>(partStart - from).count();
        };

        MWBase::Environment::get().getWindowManager()->asyncPrepareSaveMap();

        if (!character)
        {
            MWWorld::ConstPtr player = MWMechanics::getPlayer();
            const std::string& name = player.get<ESM::NPC>()->mBase->mName;

            character = mCharacterManager.createCharacter(name);
            mCharacterManager.setCurrentCharacter(character);
        }

        ESM::SavedGame profile;

        MWBase::World& world = *MWBase::Environment::get().getWorld();

        MWWorld::Ptr player = world.getPlayerPtr();

        profile.mContentFiles = world.getContentFiles();

        profile.mPlayerName = player.get<ESM::NPC>()->mBase->mName;
        profile.mPlayerLevel = player.getClass().getNpcStats(player).getLevel();

        const ESM::RefId& classId = player.get<ESM::NPC>()->mBase->mClass;
        if (world.getStore().get<ESM::Class>().isDynamic(classId))
            profile.mPlayerClassName = world.getStore().get<ESM::Class>().find(classId)->mName;
        else
            profile.mPlayerClassId = classId;

        const MWMechanics::CreatureStats& stats = player.getClass().getCreatureStats(player);

        profile.mPlayerCellName = world.getCellName();
        profile.mInGameTime = world.getTimeManager()->getEpochTimeStamp();
        profile.mTimePlayed = mTimePlayed;
        profile.mDescription = description;
        profile.mCurrentDay = world.getTimeManager()->getTimeStamp().getDay();
        profile.mCurrentHealth = stats.getHealth().getCurrent();
        profile.mMaximumHealth = stats.getHealth().getModified();

        const auto beginMs = part();
        if (!mRescueSave)
        {
            Log(Debug::Info) << "Making a screenshot for saved game '" << description << "'";
            writeScreenshot(profile.mScreenshot);
        }
        const auto pictureMs = part();

        if (!slot)
            slot = character->createSlot(profile);
        else
            slot = character->updateSlot(slot, profile);

        // Make sure the animation state held by references is up to date before saving the game.
        MWBase::Environment::get().getMechanicsManager()->persistAnimationStates();

        Log(Debug::Info) << "Writing saved game '" << description << "' for character '" << profile.mPlayerName << "'";

        // Write to a memory stream first. If there is an exception during the save process, we don't want to trash the
        // existing save file we are overwriting.
        std::stringstream stream;

        ESM::ESMWriter writer;

        for (const std::string& contentFile : MWBase::Environment::get().getWorld()->getContentFiles())
            writer.addMaster(contentFile, 0); // not using the size information anyway -> use value of 0

        writer.setFormatVersion(ESM::CurrentSaveGameFormatVersion);

        // all unused
        writer.setVersion(0);
        writer.setType(0);
        writer.setAuthor("");
        writer.setDescription("");

        size_t recordCount = 1 // saved game header
            + MWBase::Environment::get().getJournal()->countSavedGameRecords()
            + MWBase::Environment::get().getLuaManager()->countSavedGameRecords()
            + MWBase::Environment::get().getWorld()->countSavedGameRecords()
            + MWBase::Environment::get().getScriptManager()->getGlobalScripts().countSavedGameRecords()
            + MWBase::Environment::get().getDialogueManager()->countSavedGameRecords()
            + MWBase::Environment::get().getMechanicsManager()->countSavedGameRecords()
            + MWBase::Environment::get().getInputManager()->countSavedGameRecords()
            + MWBase::Environment::get().getWindowManager()->countSavedGameRecords();
        writer.setRecordCount(static_cast<int>(recordCount));

        writer.save(stream);

        Loading::Listener noScreen;
        Loading::Listener& listener
            = mRescueSave ? noScreen : *MWBase::Environment::get().getWindowManager()->getLoadingScreen();
        // Using only Cells for progress information, since they typically have the largest records by far
        listener.setProgressRange(MWBase::Environment::get().getWorld()->countSavedGameCells());
        listener.setLabel("#{OMWEngine:SavingInProgress}", true);

        Loading::ScopedLoad load(&listener);

        writer.startRecord(ESM::REC_SAVE);
        slot->mProfile.save(writer);
        writer.endRecord(ESM::REC_SAVE);

        MWBase::Environment::get().getJournal()->write(writer, listener);
        MWBase::Environment::get().getDialogueManager()->write(writer, listener);
        // LuaManager::write should be called before World::write because world also saves
        // local scripts that depend on LuaManager.
        MWBase::Environment::get().getLuaManager()->write(writer, listener);
        MWBase::Environment::get().getWorld()->write(writer, listener);
        MWBase::Environment::get().getScriptManager()->getGlobalScripts().write(writer, listener);
        MWBase::Environment::get().getMechanicsManager()->write(writer, listener);
        MWBase::Environment::get().getInputManager()->write(writer, listener);
        MWBase::Environment::get().getWindowManager()->write(writer, listener);

        // Ensure we have written the number of records that was estimated
        if (static_cast<size_t>(writer.getRecordCount()) != recordCount + 1) // 1 extra for TES3 record
            Log(Debug::Warning) << "Warning: number of written savegame records does not match. Estimated: "
                                << recordCount + 1 << ", written: " << writer.getRecordCount();

        writer.close();

        if (stream.fail())
            throw std::runtime_error(
                "Write operation failed (memory stream): " + std::generic_category().message(errno));

        const auto collectMs = part();

        // All good, write to file. Finding 1089: beside the save it replaces, which stays whole until the new one is.
        // The browser can refuse the memory for the file half way (and the engine stops there), and the page
        // stores what is in the files, so half a save took the place of the last good one. The size is compared
        // because the stream reports no error when only a part could be written.
        stream.seekp(0, std::ios::end);
        const std::streamoff size = stream.tellp();
        std::filesystem::path partial = slot->mPath;
        partial += Character::sPartialExtension;
        std::ofstream filestream(partial, std::ios::binary);
        filestream << stream.rdbuf();
        filestream.close();

        std::error_code ignored;
        if (filestream.fail() || std::filesystem::file_size(partial, ignored) != static_cast<std::uintmax_t>(size))
        {
            const std::string reason = std::generic_category().message(errno);
            std::filesystem::remove(partial, ignored);
            throw std::runtime_error("Write operation failed (file stream): " + reason);
        }
        std::filesystem::rename(partial, slot->mPath);

        Settings::saves().mCharacter.set(Files::pathToUnicodeString(slot->mPath.parent_path().filename()));
        mLastSavegame = slot->mPath;
        mTimeSaved = mTimePlayed;
        mAwaySaves.erase(slot->mPath);
        const auto fileMs = part();

#ifdef __EMSCRIPTEN__
        // The save landed in MEMFS-backed IDBFS (/userdata); flush it to IndexedDB NOW so a
        // crash/close right after saving cannot lose it (the JS harness only syncs on a timer).
        EM_ASM({
            try
            {
                // Route through the serialized guard (index.html) so overlapping saves
                // don't race the IDBFS reconciliation and drop writes; fall back to raw.
                if (typeof window !== 'undefined' && globalThis.__omwSyncfs)
                    globalThis.__omwSyncfs();
                else if (typeof FS !== 'undefined' && FS.syncfs)
                    FS.syncfs(false, function() {});
            }
            catch (e)
            {
            }
        });
#endif

        const auto finish = std::chrono::steady_clock::now();

        Log(Debug::Info) << '\'' << description << "' is saved in "
                         << std::chrono::duration_cast<std::chrono::duration<float, std::milli>>(finish - start).count()
                         << "ms (begin " << beginMs << ", menu picture " << pictureMs << ", collect " << collectMs
                         << ", file " << fileMs << ")";
    }
    catch (const std::exception& e)
    {
        std::stringstream error;
        error << "Failed to save game: " << e.what();

        Log(Debug::Error) << error.str();

        if (!mAwaySaving)
        {
            std::vector<std::string> buttons;
            buttons.emplace_back("#{Interface:OK}");
            MWBase::Environment::get().getWindowManager()->interactiveMessageBox(error.str(), buttons);
        }

        // If no file was written, clean up the slot
        if (character && slot && !std::filesystem::exists(slot->mPath))
        {
            character->deleteSlot(slot);
            character->cleanup();
        }
    }
}

void MWState::StateManager::quickSave(std::string name)
{
    if (!(mState == State_Running
            && MWBase::Environment::get().getWorld()->getGlobalInt(MWWorld::Globals::sCharGenState) == -1 // char gen
            && (mRescueSave || MWBase::Environment::get().getWindowManager()->isSavingAllowed())))
    {
        // You can not save your game right now
        MWBase::Environment::get().getWindowManager()->messageBox("#{OMWEngine:SaveGameDenied}");
        return;
    }

    Character* currentCharacter = getCurrentCharacter(); // Get current character
    QuickSaveManager saveFinder(name, Settings::saves().mMaxQuicksaves);

    if (currentCharacter)
    {
        for (auto& save : *currentCharacter)
        {
            // Visiting slots allows the quicksave finder to find the oldest quicksave
            saveFinder.visitSave(&save);
        }
    }

    // Once all the saves have been visited, the save finder can tell us which
    // one to replace (or create)
    saveGame(name, saveFinder.getNextQuickSaveSlot());
}

// Finding 1086: the browser took the graphics card away (a driver reset, a laptop that slept) and the page
// has to reload. The game itself is whole, so it is saved first, under the rule and the name of the save
// before a rest. Nothing is drawn: no picture for the save, no loading screen.
// Finding 1677: also with the inventory, a container, a shop, a book or a conversation open. The page goes away, so the
// window is simply not there afterwards: nothing in it changes the world before its button is pressed. Not while something
// waits for the player's answer (a script's message box, a choice in a conversation): the answer could never be given in the
// loaded game; nor in a level-up, jail, character creation or a loading screen.
namespace
{
    bool rescueWouldLoseAnAnswer()
    {
        const MWBase::WindowManager& windows = *MWBase::Environment::get().getWindowManager();
        if (windows.isInteractiveMessageBoxActive()
            || (windows.containsMode(MWGui::GM_Dialogue) && MWBase::Environment::get().getDialogueManager()->isInChoice()))
            return true;
        for (int mode = MWGui::GM_Levelup; mode <= MWGui::GM_Jail; ++mode)
            if (windows.containsMode(static_cast<MWGui::GuiMode>(mode)))
                return true;
        return false;
    }
}

// Finding 2790: a single-player tab that stays hidden can be thrown away by the browser when memory runs short, and
// everything since the last save with it. The page asks once per hiding. Under F5's own rule (no window but the menu or the
// rest window), so no conversation is ended by it, and not while a scene has taken the controls. The player goes on in the
// same game when the tab is still there, so F9 and the question after a death keep meaning the save they made themselves.
bool MWState::StateManager::awaySave()
{
    if (isOnlineSession() || mState != State_Running || mLoadRequest.has_value()
        || MWBase::Environment::get().getWorld()->getGlobalInt(MWWorld::Globals::sCharGenState) != -1
        || !MWBase::Environment::get().getWindowManager()->isSavingAllowed()
        || !MWBase::Environment::get().getInputManager()->getControlSwitch("playercontrols"))
        return false;
    const MWWorld::Ptr player = MWMechanics::getPlayer();
    if (player.getClass().getCreatureStats(player).isDead() || mTimePlayed - mTimeSaved < 30)
        return false;

    // Where it takes the place of the save F9 means now, F9 means this one: the older ones are not what the player played on from.
    const Character* character = getCurrentCharacter();
    const std::filesystem::path own = character != nullptr ? getQuickLoadPath(*character) : std::filesystem::path();
    const std::filesystem::path last = std::exchange(mLastSavegame, {});
    mRescueSave = mAwaySaving = true;
    try
    {
        quickSave("Autosave");
    }
    catch (const std::exception& e) // the game goes on after this one, so nothing may stay switched over
    {
        Log(Debug::Error) << "The save of the hidden tab failed: " << e.what();
    }
    mRescueSave = mAwaySaving = false;
    const std::filesystem::path written = mLastSavegame;
    if (written.empty() || !last.empty())
        mLastSavegame = last;
    if (written.empty())
        return false;
    if (written != own)
        mAwaySaves.insert(written);
    return true;
}

bool MWState::StateManager::rescueSave()
{
    if (isOnlineSession() || mState != State_Running
        || MWBase::Environment::get().getWorld()->getGlobalInt(MWWorld::Globals::sCharGenState) != -1
        || rescueWouldLoseAnAnswer())
        return false;
    const MWWorld::Ptr player = MWMechanics::getPlayer();
    if (player.getClass().getCreatureStats(player).isDead())
        return false;

    // What a goodbye does: bribes and flattery count for this conversation only, up to their permanent part.
    if (MWBase::Environment::get().getWindowManager()->containsMode(MWGui::GM_Dialogue))
        MWBase::Environment::get().getDialogueManager()->goodbyeSelected();

    // saveGame names the save it wrote here, and tells the player of one it could not write.
    const std::filesystem::path last = std::exchange(mLastSavegame, {});
    mRescueSave = true;
    quickSave("Autosave");
    mRescueSave = false;
    if (!mLastSavegame.empty())
        return true;
    mLastSavegame = last;
    return false;
}

void MWState::StateManager::loadGame(const std::filesystem::path& filepath)
{
    for (const auto& character : mCharacterManager)
    {
        for (const auto& slot : character)
        {
            if (std::filesystem::equivalent(slot.mPath, filepath))
            {
                loadGame(&character, slot.mPath);
                return;
            }
        }
    }

    MWState::Character* character = getCurrentCharacter();
    loadGame(character, filepath);
}

struct SaveFormatVersionError : public std::exception
{
    using std::exception::exception;

    SaveFormatVersionError(ESM::FormatVersion savegameFormat, const std::string& message)
        : mSavegameFormat(savegameFormat)
        , mErrorMessage(message)
    {
    }

    const char* what() const noexcept override { return mErrorMessage.c_str(); }
    ESM::FormatVersion getFormatVersion() const { return mSavegameFormat; }

protected:
    ESM::FormatVersion mSavegameFormat = ESM::DefaultFormatVersion;
    std::string mErrorMessage;
};

struct SaveVersionTooOldError : SaveFormatVersionError
{
    SaveVersionTooOldError(ESM::FormatVersion savegameFormat)
        : SaveFormatVersionError(savegameFormat, "format version " + std::to_string(savegameFormat) + " is too old")
    {
    }
};

struct SaveVersionTooNewError : SaveFormatVersionError
{
    SaveVersionTooNewError(ESM::FormatVersion savegameFormat)
        : SaveFormatVersionError(savegameFormat, "format version " + std::to_string(savegameFormat) + " is too new")
    {
    }
};

void MWState::StateManager::loadGame(const Character* character, const std::filesystem::path& filepath)
{
    // MP (Phase 5): same rule as saveGame above — the one save is the server's (OT3-1643:
    // the whole online session, a reconnect window included).
    if (isOnlineSession())
    {
        MWBase::Environment::get().getWindowManager()->messageBox(
            "Loading is disabled in multiplayer. Your character is saved on the server, continuously.");
        return;
    }

    try
    {
        cleanup();

        Log(Debug::Info) << "Reading save file " << filepath.filename();

        ESM::ESMReader reader;
        reader.open(filepath);

        ESM::FormatVersion version = reader.getFormatVersion();
        if (version > ESM::CurrentSaveGameFormatVersion)
            throw SaveVersionTooNewError(version);
        else if (version < ESM::MinSupportedSaveGameFormatVersion)
            throw SaveVersionTooOldError(version);

        std::map<int, int> contentFileMap = buildContentFileIndexMap(reader);
        reader.setContentFileMapping(&contentFileMap);
        MWBase::Environment::get().getLuaManager()->setContentFileMapping(contentFileMap);

        ESM::ActorIdConverter actorIdConverter;
        if (version <= ESM::MaxActorIdSaveGameFormatVersion)
            reader.mActorIdConverter = &actorIdConverter;

        Loading::Listener& listener = *MWBase::Environment::get().getWindowManager()->getLoadingScreen();

        listener.setProgressRange(100);
        listener.setLabel("#{OMWEngine:LoadingInProgress}");

        Loading::ScopedLoad load(&listener);

        bool firstPersonCam = false;

        size_t total = reader.getFileSize();
        int currentPercent = 0;
        while (reader.hasMoreRecs())
        {
            ESM::NAME n = reader.getRecName();
            reader.getRecHeader();

            switch (n.toInt())
            {
                case ESM::REC_SAVE:
                {
                    ESM::SavedGame profile;
                    profile.load(reader);
                    const auto& selectedContentFiles = MWBase::Environment::get().getWorld()->getContentFiles();
                    auto missingFiles = profile.getMissingContentFiles(selectedContentFiles);
                    // OT3-608: a load the player already said Yes to (web, see update()) skips the prompt.
                    const bool confirmed = !mConfirmedLoadPath.empty() && mConfirmedLoadPath == filepath;
                    mConfirmedLoadPath.clear();
                    std::optional<std::string> orderPrompt;
                    if (!confirmed && missingFiles.empty())
                        orderPrompt = loadOrderPrompt(profile.mContentFiles, selectedContentFiles);
                    if (!confirmed && (!missingFiles.empty() || orderPrompt.has_value()))
                    {
#ifdef __EMSCRIPTEN__
                        // THE WEB CANNOT ASK HERE. Its message box does not block
                        // (WindowManager::interactiveMessageBox), so the answer is not known yet, and
                        // a box put up now does not live to be answered: giving the load up runs
                        // cleanup(true) -> WindowManager::clear -> MessageBoxManager::clear, which
                        // destroys it. The player was left at the main menu with no prompt, and
                        // every Load ended the same way (s304 on 34ad269c and fa334381). The load and
                        // its question are kept instead; update() puts the box up on the next frame,
                        // after this cleanup and the loading screen, and finishes the load on Yes.
                        PendingLoadPrompt pending;
                        pending.mCharacter = character;
                        pending.mPath = filepath;
                        for (std::string_view file : missingFiles)
                            pending.mMissingFiles.emplace_back(file);
                        if (orderPrompt.has_value())
                            pending.mOrderMessage = *orderPrompt;
                        cleanup(true);
                        MWBase::Environment::get().getWindowManager()->pushGuiMode(MWGui::GM_MainMenu);
                        mPendingLoadPrompt = std::move(pending);
                        return;
#else
                        const bool loadAnyway
                            = orderPrompt.has_value() ? confirmLoadOrder(*orderPrompt) : confirmLoading(missingFiles);
                        if (!loadAnyway)
                        {
                            cleanup(true);
                            MWBase::Environment::get().getWindowManager()->pushGuiMode(MWGui::GM_MainMenu);
                            return;
                        }
#endif
                    }
                    mTimePlayed = profile.mTimePlayed;
                    mTimeSaved = mTimePlayed;
                    Log(Debug::Info) << "Loading saved game '" << profile.mDescription << "' for character '"
                                     << profile.mPlayerName << "'";
                }
                break;

                case ESM::REC_JOUR:
                case ESM::REC_QUES:

                    MWBase::Environment::get().getJournal()->readRecord(reader, n.toInt());
                    break;

                case ESM::REC_DIAS:

                    MWBase::Environment::get().getDialogueManager()->readRecord(reader, n.toInt());
                    break;

                case ESM::REC_ALCH:
                case ESM::REC_MISC:
                case ESM::REC_ACTI:
                case ESM::REC_ARMO:
                case ESM::REC_BOOK:
                case ESM::REC_CLAS:
                case ESM::REC_CLOT:
                case ESM::REC_ENCH:
                case ESM::REC_NPC_:
                case ESM::REC_SPEL:
                case ESM::REC_WEAP:
                case ESM::REC_GLOB:
                case ESM::REC_PLAY:
                case ESM::REC_CSTA:
                case ESM::REC_WTHR:
                case ESM::REC_DYNA:
                case ESM::REC_ACTC:
                case ESM::REC_PROJ:
                case ESM::REC_MPRJ:
                case ESM::REC_ENAB:
                case ESM::REC_LEVC:
                case ESM::REC_LEVI:
                case ESM::REC_LIGH:
                case ESM::REC_CREA:
                case ESM::REC_CONT:
                case ESM::REC_RAND:
                case ESM::REC_STAT:
                case ESM::REC_DOOR:
                case ESM::REC_PROB:
                case ESM::REC_INGR:
                    MWBase::Environment::get().getWorld()->readRecord(reader, n.toInt());
                    break;

                case ESM::REC_CAM_:
                    reader.getHNT(firstPersonCam, "FIRS");
                    break;

                case ESM::REC_GSCR:

                    MWBase::Environment::get().getScriptManager()->getGlobalScripts().readRecord(reader, n.toInt());
                    break;

                case ESM::REC_GMAP:
                case ESM::REC_KEYS:
                case ESM::REC_ASPL:
                case ESM::REC_MARK:

                    MWBase::Environment::get().getWindowManager()->readRecord(reader, n.toInt());
                    break;

                case ESM::REC_DCOU:
                case ESM::REC_STLN:

                    MWBase::Environment::get().getMechanicsManager()->readRecord(reader, n.toInt());
                    break;

                case ESM::REC_INPU:
                    MWBase::Environment::get().getInputManager()->readRecord(reader, n.toInt());
                    break;

                case ESM::REC_LUAM:
                    MWBase::Environment::get().getLuaManager()->readRecord(reader, n.toInt());
                    break;

                default:

                    // ignore invalid records
                    Log(Debug::Warning) << "Warning: Ignoring unknown record: " << n.toStringView();
                    reader.skipRecord();
            }
            int progressPercent = static_cast<int>(float(reader.getFileOffset()) / total * 100);
            if (progressPercent > currentPercent)
            {
                listener.increaseProgress(progressPercent - currentPercent);
                currentPercent = progressPercent;
            }
        }
        mCharacterManager.setCurrentCharacter(character);

        mState = State_Running;

        if (character)
            Settings::saves().mCharacter.set(Files::pathToUnicodeString(character->getPath().filename()));
        mLastSavegame = filepath;
        mAwaySaves.erase(filepath);

        MWBase::Environment::get().getWindowManager()->setNewGame(false);
        MWBase::Environment::get().getWorld()->saveLoaded(reader);
        actorIdConverter.apply();
        MWBase::Environment::get().getWorld()->setupPlayer();
        MWBase::Environment::get().getWorld()->renderPlayer();
        MWBase::Environment::get().getWindowManager()->updatePlayer();
        MWBase::Environment::get().getMechanicsManager()->playerLoaded();
        MWBase::Environment::get().getWorld()->toggleVanityMode(false);

        if (firstPersonCam != MWBase::Environment::get().getWorld()->isFirstPerson())
            MWBase::Environment::get().getWorld()->togglePOV();

        MWWorld::ConstPtr ptr = MWMechanics::getPlayer();

        if (ptr.isInCell())
        {
            const ESM::RefId cellId = ptr.getCell()->getCell()->getId();

            // Use detectWorldSpaceChange=false, otherwise some of the data we just loaded would be cleared again
            MWBase::Environment::get().getWorld()->changeToCell(cellId, ptr.getRefData().getPosition(), false, false);
        }
        else
        {
            // Cell no longer exists (i.e. changed game files), choose a default cell
            Log(Debug::Warning) << "Player character's cell no longer exists, changing to the default cell";
            ESM::ExteriorCellLocation cellIndex(0, 0, ESM::Cell::sDefaultWorldspaceId);
            MWWorld::CellStore& cell = MWBase::Environment::get().getWorldModel()->getExterior(cellIndex);
            const osg::Vec2f posFromIndex = ESM::indexToPosition(cellIndex, false);
            ESM::Position pos;
            pos.pos[0] = posFromIndex.x();
            pos.pos[1] = posFromIndex.y();
            pos.pos[2] = 0; // should be adjusted automatically (adjustPlayerPos=true)
            pos.rot[0] = 0;
            pos.rot[1] = 0;
            pos.rot[2] = 0;
            MWBase::Environment::get().getWorld()->changeToCell(cell.getCell()->getId(), pos, true, false);
        }

        MWBase::Environment::get().getWorld()->updateProjectilesCasters();

        // Vanilla MW will restart startup scripts when a save game is loaded. This is unintuitive,
        // but some mods may be using it as a reload detector.
        MWBase::Environment::get().getScriptManager()->getGlobalScripts().addStartup();

        // Since we passed "changeEvent=false" to changeCell, we shouldn't have triggered the cell change flag.
        // But make sure the flag is cleared anyway in case it was set from an earlier game.
        MWBase::Environment::get().getWorldScene()->markCellAsUnchanged();

        MWBase::Environment::get().getLuaManager()->gameLoaded();
        for (int actorId : actorIdConverter.mGraveyard)
        {
            auto mapped = actorIdConverter.mMappings.find(actorId);
            if (mapped != actorIdConverter.mMappings.end())
                MWBase::Environment::get().getMechanicsManager()->cleanupSummonedCreature(mapped->second);
        }
    }
    catch (const SaveVersionTooNewError& e)
    {
        std::string error = "#{OMWEngine:LoadingRequiresNewVersionError}";
        printSavegameFormatError(e.what(), error);
    }
    catch (const SaveVersionTooOldError& e)
    {
        const char* release;
        // Report the last version still capable of reading this save
        if (e.getFormatVersion() < ESM::OpenMW0_49MinSaveGameFormatVersion)
            release = "OpenMW 0.48.0";
        else
        {
            // Insert additional else if statements above to cover future releases
            static_assert(ESM::MinSupportedSaveGameFormatVersion <= ESM::OpenMW0_49MinSaveGameFormatVersion);
            release = "OpenMW 0.52.0";
        }
        auto l10n = MWBase::Environment::get().getL10nManager()->getContext("OMWEngine");
        std::string error = l10n->formatMessage("LoadingRequiresOldVersionError", { "version" }, { release });
        printSavegameFormatError(e.what(), error);
    }
    catch (const std::exception& e)
    {
        std::string error = "#{OMWEngine:LoadingFailed}: " + std::string(e.what());
        printSavegameFormatError(e.what(), error);
    }
}

void MWState::StateManager::printSavegameFormatError(
    const std::string& exceptionText, const std::string& messageBoxText)
{
    Log(Debug::Error) << "Failed to load saved game: " << exceptionText;

    cleanup(true);

    MWBase::Environment::get().getWindowManager()->pushGuiMode(MWGui::GM_MainMenu);

    std::vector<std::string> buttons;
    buttons.emplace_back("#{Interface:OK}");

    MWBase::Environment::get().getWindowManager()->interactiveMessageBox(messageBoxText, buttons);
}

std::filesystem::path MWState::StateManager::getQuickLoadPath(const Character& character) const
{
    for (const Slot& save : character)
        if (!mAwaySaves.contains(save.mPath))
            return save.mPath;
    return character.begin() != character.end() ? character.begin()->mPath : std::filesystem::path();
}

void MWState::StateManager::quickLoad()
{
    if (Character* currentCharacter = getCurrentCharacter())
    {
        if (currentCharacter->begin() != currentCharacter->end())
        {
            // use requestLoad, otherwise we can crash by loading during the wrong part of the frame
            requestLoad(currentCharacter, getQuickLoadPath(*currentCharacter));
            return;
        }
    }

#ifdef __EMSCRIPTEN__
    // QoL fallback: at the main menu there is no current character/slot, so desktop quickLoad is a
    // no-op. On Emscripten, F9 instead loads the most-recently-written save across all characters,
    // so the browser player can resume with a single keypress. Desktop behavior is unchanged.
    const Character* newestCharacter = nullptr;
    const Slot* newestSlot = nullptr;
    for (auto characterIt = mCharacterManager.begin(); characterIt != mCharacterManager.end(); ++characterIt)
    {
        // Slots are sorted ascending by timestamp, and Character::begin() is a reverse iterator,
        // so begin() is the newest slot for this character.
        if (characterIt->begin() == characterIt->end())
            continue;
        const Slot& candidate = *characterIt->begin();
        if (newestSlot == nullptr || newestSlot->mTimeStamp < candidate.mTimeStamp)
        {
            newestSlot = &candidate;
            newestCharacter = &*characterIt;
        }
    }
    if (newestCharacter != nullptr && newestSlot != nullptr)
        requestLoad(newestCharacter, newestSlot->mPath);
#endif
}

void MWState::StateManager::deleteGame(const MWState::Character* character, const MWState::Slot* slot)
{
    const std::filesystem::path savePath = slot->mPath;
    mCharacterManager.deleteSlot(slot, character);
    if (mLastSavegame == savePath)
    {
        if (character != nullptr)
            mLastSavegame = character->begin()->mPath;
        else
            mLastSavegame.clear();
    }
}

MWState::Character* MWState::StateManager::getCurrentCharacter()
{
    return mCharacterManager.getCurrentCharacter();
}

MWState::StateManager::CharacterIterator MWState::StateManager::characterBegin()
{
    return mCharacterManager.begin();
}

MWState::StateManager::CharacterIterator MWState::StateManager::characterEnd()
{
    return mCharacterManager.end();
}

void MWState::StateManager::update(float duration)
{
    mTimePlayed += duration;

    // Note: It would be nicer to trigger this from InputManager, i.e. the very beginning of the frame update.
    if (mAskLoadRecent)
    {
        int iButton = MWBase::Environment::get().getWindowManager()->readPressedButton();
        MWState::Character* curCharacter = getCurrentCharacter();
        if (iButton == 0 && curCharacter)
        {
            mAskLoadRecent = false;
            // Load last saved game for current character
            // loadGame resets the game state along with mLastSavegame so we want to preserve it
            const std::filesystem::path filePath = std::move(mLastSavegame);
            loadGame(curCharacter, filePath);
        }
        else if (iButton == 1)
        {
            mAskLoadRecent = false;
            MWBase::Environment::get().getWindowManager()->pushGuiMode(MWGui::GM_MainMenu);
        }
    }

    // OT3-608 (web): a load's prompt (see loadGame). The box goes up here, on the frame after the
    // load gave up, so nothing of that load can clear it. Yes loads that save, past the prompt;
    // Copy (missing files only) copies the list and asks again, as the desktop loop does; No leaves
    // the player at the main menu, where loadGame already put them. A box that went away unanswered
    // (another load or a new game cleared the windows) takes its question with it, so a later box's
    // answer is never taken for this one.
    if (mPendingLoadPrompt)
    {
        auto windowManager = MWBase::Environment::get().getWindowManager();
        if (!mPendingLoadPrompt->mShown)
        {
            mPendingLoadPrompt->mShown = true;
            if (mPendingLoadPrompt->mMissingFiles.empty())
                confirmLoadOrder(mPendingLoadPrompt->mOrderMessage);
            else
            {
                std::vector<std::string_view> missing;
                for (const std::string& file : mPendingLoadPrompt->mMissingFiles)
                    missing.push_back(file);
                confirmLoading(missing);
            }
        }
        else
        {
            const int iButton = windowManager->readPressedButton();
            if (iButton == -1)
            {
                if (!windowManager->isInteractiveMessageBoxActive())
                    mPendingLoadPrompt.reset();
            }
            else
            {
                PendingLoadPrompt pending = std::move(*mPendingLoadPrompt);
                mPendingLoadPrompt.reset();
                if (iButton == 0)
                {
                    mConfirmedLoadPath = pending.mPath;
                    mLoadRequest.emplace(pending.mCharacter, pending.mPath);
                }
                else if (iButton == 1 && !pending.mMissingFiles.empty())
                {
                    std::string copyText;
                    for (const std::string& file : pending.mMissingFiles)
                    {
                        if (!copyText.empty())
                            copyText += "\n";
                        copyText += file;
                    }
                    SDL_SetClipboardText(copyText.c_str());
                    pending.mShown = false;
                    mPendingLoadPrompt = std::move(pending);
                }
            }
        }
    }

    if (mNewGameRequest)
    {
        MWBase::Environment::get().getWindowManager()->removeGuiMode(MWGui::GM_MainMenu);
        newGame();
        mNewGameRequest = false;
    }

    if (mLoadRequest)
    {
        MWBase::Environment::get().getWindowManager()->removeGuiMode(MWGui::GM_MainMenu);
        const Character* character = mLoadRequest->first;
        // The character may have been deleted after the request was made
        const bool validCharacter = std::ranges::find_if(mCharacterManager, [=](const Character& c) {
            return &c == character;
        }) != mCharacterManager.end();
        if (!validCharacter)
            character = getCurrentCharacter();
        loadGame(character, mLoadRequest->second);
        mLoadRequest = std::nullopt;
    }
}

bool MWState::StateManager::confirmLoading(const std::vector<std::string_view>& missingFiles) const
{
    std::ostringstream stream;
    for (auto& contentFile : missingFiles)
    {
        Log(Debug::Warning) << "Warning: Saved game dependency " << contentFile << " is missing.";
        stream << contentFile << "\n";
    }

    auto fullList = stream.str();
    if (!fullList.empty())
        fullList.pop_back();

    constexpr size_t missingPluginsDisplayLimit = 12;

    std::vector<std::string> buttons;
    buttons.emplace_back("#{Interface:Yes}");
    buttons.emplace_back("#{Interface:Copy}");
    buttons.emplace_back("#{Interface:No}");
    std::string message = "#{OMWEngine:MissingContentFilesConfirmation}";

    auto l10n = MWBase::Environment::get().getL10nManager()->getContext("OMWEngine");
    message += l10n->formatMessage("MissingContentFilesList", { "files" }, { static_cast<int>(missingFiles.size()) });
    auto cappedSize = std::min(missingFiles.size(), missingPluginsDisplayLimit);
    if (cappedSize == missingFiles.size())
    {
        message += fullList;
    }
    else
    {
        for (size_t i = 0; i < cappedSize - 1; ++i)
        {
            message += missingFiles[i];
            message += "\n";
        }

        message += "...";
    }

    message
        += l10n->formatMessage("MissingContentFilesListCopy", { "files" }, { static_cast<int>(missingFiles.size()) });

    int selectedButton = -1;
    while (true)
    {
        auto windowManager = MWBase::Environment::get().getWindowManager();
        windowManager->interactiveMessageBox(message, buttons, true, selectedButton);
        selectedButton = windowManager->readPressedButton();
        if (selectedButton == 0)
            break;

        if (selectedButton == 1)
        {
            SDL_SetClipboardText(fullList.c_str());
            continue;
        }

        return false;
    }

    return true;
}

void MWState::StateManager::writeScreenshot(std::vector<char>& imageData) const
{
    int screenshotW = 259 * 2, screenshotH = 133 * 2; // *2 to get some nice antialiasing

    osg::ref_ptr<osg::Image> screenshot(new osg::Image);

    MWBase::Environment::get().getWorld()->screenshot(screenshot.get(), screenshotW, screenshotH);

    osgDB::ReaderWriter* readerwriter = osgDB::Registry::instance()->getReaderWriterForExtension("jpg");
    if (!readerwriter)
    {
        Log(Debug::Error) << "Error: Unable to write screenshot, can't find a jpg ReaderWriter";
        return;
    }

    std::ostringstream ostream;
    osgDB::ReaderWriter::WriteResult result = readerwriter->writeImage(*screenshot, ostream);
    if (!result.success())
    {
        Log(Debug::Error) << "Error: Unable to write screenshot: " << result.message() << " code " << result.status();
        return;
    }

    std::string data = ostream.str();
    imageData = std::vector<char>(data.begin(), data.end());
}
