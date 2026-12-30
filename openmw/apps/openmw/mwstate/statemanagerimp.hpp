#ifndef GAME_STATE_STATEMANAGER_H
#define GAME_STATE_STATEMANAGER_H

#include <filesystem>
#include <map>
#include <optional>
#include <set>
#include <string>
#include <utility>
#include <vector>

#include "../mwbase/statemanager.hpp"

#include "charactermanager.hpp"

namespace MWState
{
    // OT3-608 (web): the browser build's interactive message box does not block, and a box put up
    // inside loadGame is destroyed by that load's own cleanup. So a load that has to ask the player
    // first (missing or reordered content files) is kept with its question; StateManager::update
    // shows the box on the next frame and finishes the load when it is answered Yes.
    struct PendingLoadPrompt
    {
        const Character* mCharacter = nullptr;
        std::filesystem::path mPath;
        std::vector<std::string> mMissingFiles; // the missing-files prompt (it has a Copy button)
        std::string mOrderMessage; // else the load-order prompt's text
        bool mShown = false;
    };

    class StateManager : public MWBase::StateManager
    {
        bool mQuitRequest;
        bool mAskLoadRecent;
        bool mNewGameRequest = false;
        std::optional<std::pair<const Character*, std::filesystem::path>> mLoadRequest;
        // OT3-608 (web): see PendingLoadPrompt. mConfirmedLoadPath lets the one load the player
        // said Yes to past the prompt it already passed.
        std::optional<PendingLoadPrompt> mPendingLoadPrompt;
        std::filesystem::path mConfirmedLoadPath;
        bool mRescueSave = false; // saveGame draws nothing: the graphics card is gone (rescueSave)
        bool mAwaySaving = false; // saveGame tells nobody of a failure either (awaySave)
        std::set<std::filesystem::path> mAwaySaves; // made while the tab was hidden: F9 means the player's own
        State mState;
        CharacterManager mCharacterManager;
        double mTimePlayed;
        double mTimeSaved = 0; // mTimePlayed at the last save or load
        std::filesystem::path mLastSavegame;

    private:
        void cleanup(bool force = false);

        void printSavegameFormatError(const std::string& exceptionText, const std::string& messageBoxText);

        bool confirmLoading(const std::vector<std::string_view>& missingFiles) const;

        void writeScreenshot(std::vector<char>& imageData) const;

        std::filesystem::path getQuickLoadPath(const Character& character) const;
        ///< The newest save, but not one made while the tab was hidden (mAwaySaves), unless there is no other.

        std::map<int, int> buildContentFileIndexMap(const ESM::ESMReader& reader) const;

    public:
        StateManager(const std::filesystem::path& saves, const std::vector<std::string>& contentFiles);

        void requestQuit() override;

        bool hasQuitRequest() const override;

        void askLoadRecent() override;

        void requestNewGame() override { mNewGameRequest = true; }
        void requestLoad(const Character* character, const std::filesystem::path& filepath) override
        {
            mLoadRequest.emplace(character, filepath);
        }

        State getState() const override;

        void newGame(bool bypass = false) override;
        ///< Start a new game.
        ///
        /// \param bypass Skip new game mechanics.

        void endGame();

        void resumeGame() override;

        void deleteGame(const MWState::Character* character, const MWState::Slot* slot) override;
        ///< Delete a saved game slot from this character. If all save slots are deleted, the character will be deleted
        ///< too.

        void saveGame(std::string_view description, const Slot* slot = nullptr) override;
        ///< Write a saved game to \a slot or create a new slot if \a slot == 0.
        ///
        /// \note Slot must belong to the current character.

        /// Saves a file, using supplied filename, overwritting if needed
        /** This is mostly used for quicksaving and autosaving, for they use the same name over and over again
            \param name Name of save, defaults to "Quicksave"**/
        void quickSave(std::string name = "Quicksave") override;

        bool awaySave() override;
        ///< Finding 2790: see MWBase::StateManager.

        bool rescueSave() override;
        ///< Finding 1086: see MWBase::StateManager.

        /// Loads the last saved file
        /** Used for quickload **/
        void quickLoad() override;

        void loadGame(const std::filesystem::path& filepath) override;
        ///< Load a saved game directly from the given file path. This will search the CharacterManager
        /// for a Character containing this save file, and set this Character current if one was found.
        /// Otherwise, a new Character will be created.

        void loadGame(const Character* character, const std::filesystem::path& filepath) override;
        ///< Load a saved game file belonging to the given character.

        Character* getCurrentCharacter() override;
        ///< @note May return null.

        CharacterIterator characterBegin() override;
        ///< Any call to SaveGame and getCurrentCharacter can invalidate the returned
        /// iterator.

        CharacterIterator characterEnd() override;

        void update(float duration);
    };
}

#endif
