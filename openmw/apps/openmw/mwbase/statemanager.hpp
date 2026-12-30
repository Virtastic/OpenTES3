#ifndef GAME_MWSTATE_STATEMANAGER_H
#define GAME_MWSTATE_STATEMANAGER_H

#include <filesystem>
#include <list>
#include <string>

namespace MWState
{
    struct Slot;
    class Character;
}

namespace MWBase
{
    /// \brief Interface for game state manager (implemented in MWState)
    class StateManager
    {
    public:
        enum State
        {
            State_NoGame,
            State_Ended,
            State_Running
        };

        typedef std::list<MWState::Character>::const_iterator CharacterIterator;

    private:
        StateManager(const StateManager&);
        ///< not implemented

        StateManager& operator=(const StateManager&);
        ///< not implemented

    public:
        StateManager() {}

        virtual ~StateManager() {}

        virtual void requestQuit() = 0;

        virtual bool hasQuitRequest() const = 0;

        virtual void askLoadRecent() = 0;

        virtual void requestNewGame() = 0;
        virtual void requestLoad(const MWState::Character* character, const std::filesystem::path& filepath) = 0;

        virtual State getState() const = 0;

        virtual void newGame(bool bypass = false) = 0;
        ///< Start a new game.
        ///
        /// \param bypass Skip new game mechanics.

        virtual void resumeGame() = 0;

        virtual void deleteGame(const MWState::Character* character, const MWState::Slot* slot) = 0;

        virtual void saveGame(std::string_view description, const MWState::Slot* slot = nullptr) = 0;
        ///< Write a saved game to \a slot or create a new slot if \a slot == 0.
        ///
        /// \note Slot must belong to the current character.

        virtual void loadGame(const std::filesystem::path& filepath) = 0;
        ///< Load a saved game directly from the given file path. This will search the CharacterManager
        /// for a Character containing this save file, and set this Character current if one was found.
        /// Otherwise, a new Character will be created.

        virtual void loadGame(const MWState::Character* character, const std::filesystem::path& filepath) = 0;
        ///< Load a saved game file belonging to the given character.

        /// Simple saver, writes over the file if already existing
        /** Used for quick save and autosave **/
        virtual void quickSave(std::string = "Quicksave") = 0;

        virtual bool awaySave() = 0;
        ///< Finding 2790 (web, single player): the tab has been hidden for a while, and the browser may throw it away. Writes
        /// an "Autosave" where F5 would be allowed, without a picture, a loading screen or a message.
        /// @return Whether a save was written; false also when next to nothing was played since the last one.

        virtual bool rescueSave() = 0;
        ///< Finding 1086 (web, single player): the page is about to reload because the graphics card is gone.
        /// Writes an "Autosave" without drawing anything.
        /// @return Whether the save was written.

        /// Simple loader, loads the last saved file
        /** Used for quickload **/
        virtual void quickLoad() = 0;

        virtual MWState::Character* getCurrentCharacter() = 0;
        ///< @note May return null.

        virtual CharacterIterator characterBegin() = 0;
        ///< Any call to SaveGame and getCurrentCharacter can invalidate the returned
        /// iterator.

        virtual CharacterIterator characterEnd() = 0;
    };
}

#endif
