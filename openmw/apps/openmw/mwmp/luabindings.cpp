// Added by Virtastic (https://virtastic.app) for OpenTES3, 2026.
// See WASM_ADAPTATIONS.md at the repository root for details.
#include "luabindings.hpp"
#include "heldclick.hpp" // finding 785
#include "partymarkers.hpp"
#include "phases.hpp"
#include "puppetmotion.hpp"
#include "puppets.hpp"
#include "puppetgait.hpp" // OT3-1082
#include "stride.hpp" // OT3-3165
#include "puppetpace.hpp" // findings 1971, 1972
#include "samefall.hpp" // finding 1975
#include "streamstamp.hpp"
#include "worldlabel.hpp" // OT3-3644

#include <algorithm>
#include <cmath>
#include <cstdlib>
#include <functional>
#include <set>
#include <tuple>
#include <vector>

#include <osg/Vec2i>
#include <osg/Vec3f>
#include <filesystem>
#include <fstream>

#ifdef __EMSCRIPTEN__
#include <emscripten.h>
#endif

#include "../../../extern/Base64/Base64.h" // OT3-2104: mp.setWorldMapTiles

#include <components/debug/debuglog.hpp>
#include <components/esm/attr.hpp>
#include <components/esm/defs.hpp> // mp.cellWatch
#include <components/esm/refid.hpp>
#include <components/esm3/loadbsgn.hpp>
#include <components/esm3/loadclas.hpp>
#include <components/esm3/loadcrea.hpp> // OT3-826: resetToRecord (mAiData)
#include <components/esm3/loadfact.hpp>
#include <components/esm3/loadnpc.hpp> // OT3-826: resetToRecord (mAiData)
#include <components/esm3/loadrace.hpp>
#include <components/esm3/loadscpt.hpp> // finding 785: mp.releaseItemActivations
#include <components/lua/luastate.hpp>
#include <components/lua/serialization.hpp>
#include <components/misc/constants.hpp> // finding 2662
#include <components/misc/mathutil.hpp> // mp.puppetState
#include <components/sceneutil/positionattitudetransform.hpp> // mp.testActorFade
#include <components/settings/values.hpp>

#include "../mwbase/dialoguemanager.hpp"
#include "../mwbase/soundmanager.hpp" // OT3-880: mp.say cut
#include "../mwdialogue/topic.hpp" // mp.topicStamp
#ifdef OMW_TEST_HOOKS
#include "../mwdialogue/dialoguemanagerimp.hpp" // OT3-278: mp.testRunResult
// OT3-404: mp.testDialogue
#include <MyGUI_Button.h>
#include <MyGUI_Gui.h>
#include <components/esm3/loadskil.hpp>
#include <components/misc/strings/algorithm.hpp>
#include "../mwgui/bookwindow.hpp"
#include "../mwgui/alchemywindow.hpp" // finding 913, s2022: mp.testDialogue "brew"
#include "../mwgui/container.hpp"
#include "../mwgui/countdialog.hpp"
#include "../mwgui/dialogue.hpp"
#include "../mwgui/enchantingdialog.hpp"
#include "../mwgui/inventorywindow.hpp"
#include "../mwgui/messagebox.hpp"
#include "../mwgui/scrollwindow.hpp"
#include "../mwgui/sortfilteritemmodel.hpp"
#include "../mwgui/spellcreationdialog.hpp"
#include "../mwgui/tradewindow.hpp"
#include "../mwgui/windowmanagerimp.hpp"
#include "../mwworld/cellref.hpp"
#include "../mwworld/cellstore.hpp" // mp.cellWatch
#include "../mwworld/containerstore.hpp"
#endif
#include "../mwworld/containerstore.hpp" // OT3-1659: mp.dropItem (every build)
#include "../mwworld/inventorystore.hpp" // OT3-1659
#include <components/esm3/loadweap.hpp> // OT3-1665: mp.armItem
#include "../mwclass/creaturelevlist.hpp" // OT3-664: mp.rerollLevelled (peer and every build, not a test hook)
#include "../mwbase/environment.hpp"
#include "../mwbase/inputmanager.hpp"
#include "../mwbase/journal.hpp"
#include "../mwbase/mechanicsmanager.hpp"
#include "../mwmechanics/threat.hpp"
#include "../mwphysics/collisiontype.hpp" // mp.footing
#include "../mwphysics/raycasting.hpp"
#include "playersides.hpp" // finding 1615: fightExcusesBlow
#include "../mwmechanics/actorutil.hpp"
#include "../mwworld/actionteleport.hpp"
#include "../mwmechanics/mechanicsmanagerimp.hpp" // OT3-451: mp.noteForkAssault
#include "../mwbase/scriptmanager.hpp"
#include "../mwbase/statemanager.hpp"
#include "../mwbase/windowmanager.hpp"
#include "../mwscript/globalscripts.hpp"
#include "../mwgui/inventorywindow.hpp" // finding 669: mp.applyChargen (every build)
#include "../mwgui/mode.hpp"
#include "../mwbase/world.hpp"
#include "../mwworld/datetimemanager.hpp" // OT3-1096
#include "../mwworld/timestamp.hpp"
#include "../mwrender/animation.hpp" // OT3-1082: mp.gaitSpeedScale
#include "../mwrender/renderingmanager.hpp" // OT3-2695: mp.standDoor
#include "../mwworld/worldmodel.hpp"

#include "../mwlua/luaevents.hpp" // finding 1406: sendPose
#include "../mwlua/context.hpp"
#include "../mwlua/luamanagerimp.hpp"
#include "../mwlua/object.hpp"

#include "../mwinput/actions.hpp"

#include "../mwmechanics/activespells.hpp"
#include "../mwmechanics/aicast.hpp"
#include "../mwmechanics/aiface.hpp" // finding 2681
#include "../mwmechanics/aisequence.hpp"
#include "../mwmechanics/aiwander.hpp" // mp.wanderHome
#include "../mwmechanics/combat.hpp" // finding 2653
#include "../mwmechanics/spellcasting.hpp"
#include "../mwmechanics/spelleffects.hpp" // finding 916
#include <components/esm3/loadspel.hpp>
#include "../mwmechanics/creaturestats.hpp"
#include "../mwmechanics/npcstats.hpp"
#include "../mwmechanics/magiceffects.hpp"
#include <components/esm3/loadmgef.hpp>

#include "../mwworld/action.hpp"
#include "../mwworld/class.hpp"
#include "../mwworld/localscripts.hpp"
#include "../mwworld/refdata.hpp" // OT3-548: mp.forkFirstBlow (OnPCHitMe)
#include "../mwscript/locals.hpp"
#include "../mwworld/scene.hpp"
#include "../mwworld/esmstore.hpp"
#include "../mwworld/player.hpp"

#include "netmanager.hpp"
#include "openmenu.hpp"

namespace MWMP
{
    namespace
    {
#ifdef OMW_TEST_HOOKS
        // OT3-404 (test builds only; release builds compile this out): what mp.testDialogue last
        // did and what the dialogue and service windows offer now. Written on the main thread by
        // the queued action, read by mp.testDialogueState on the next Lua update.
        struct TestDialogueState
        {
            int mSeq = 0;
            std::string mOp;
            std::string mResult;
            bool mDialogue = false;
            bool mBarter = false;
            bool mInChoice = false;
            bool mGoodbye = false;
            int mBalance = 0;
            int mPrice = 0; // OT3-1063 finding 033: the spellmaking / enchanting price the window showed at Buy
            std::vector<std::string> mTopics;
            std::vector<int> mChoices;
            std::vector<std::string> mDestinations; // "<price>:<cell name>"
            std::vector<std::string> mTrainings; // skill names
            // OT3-626: a script's interactive message box (MessageBox "..." "Yes" "No"), if one is
            // up and not yet answered: its text and its buttons, numbered as GetButtonPressed reads them.
            bool mMsgBox = false;
            bool mQuestion = false; // finding 914: a question box about a window (Persuasion, a count, yes / no) is up
            std::string mMsgBoxText;
            std::vector<std::string> mMsgBoxButtons;
        };
        TestDialogueState sTestDialogue;

        void testCollectButtons(MyGUI::Widget* widget, std::vector<MyGUI::Button*>& out)
        {
            if (widget == nullptr || !widget->getInheritedVisible())
                return;
            if (MyGUI::Button* button = widget->castType<MyGUI::Button>(false))
                out.push_back(button);
            for (size_t i = 0; i < widget->getChildCount(); ++i)
                testCollectButtons(widget->getChildAt(i), out);
        }

        // OT3-626: the interactive message box on screen, or null (none, or answered and closing).
        const MWGui::InteractiveMessageBox* testOpenMessageBox(MWGui::WindowManager* wm)
        {
            MWGui::MessageBoxManager* boxes = wm->testMessageBoxManager();
            const MWGui::InteractiveMessageBox* box = boxes != nullptr ? boxes->getInteractiveMessageBox() : nullptr;
            return box != nullptr && !box->mMarkedToDelete ? box : nullptr;
        }

        // One step of a conversation or a service, through the handler the window's own widget
        // calls on a click (dialogue.hpp / tradewindow.hpp / inventorywindow.hpp test forwarders,
        // a MyGUI button's eventMouseButtonClick). Only the mouse hit-test is skipped.
        void testDialogueRun(const std::string& op, const std::string& arg, int count)
        {
            MWBase::WindowManager* base = &*MWBase::Environment::get().getWindowManager();
            MWGui::WindowManager* wm = static_cast<MWGui::WindowManager*>(base);
            MWBase::DialogueManager* dm = &*MWBase::Environment::get().getDialogueManager();
            MWGui::DialogueWindow* dialogue = wm->testDialogueWindow();
            MWGui::TradeWindow* trade = base->getTradeWindow();
            const bool talking = dialogue != nullptr && base->getMode() == MWGui::GM_Dialogue;
            const bool trading = trade != nullptr && base->getMode() == MWGui::GM_Barter;

            std::vector<MyGUI::Button*> buttons;
            if (op == "travel" || op == "train" || op == "spellbuy")
            {
                MyGUI::EnumeratorWidgetPtr roots = MyGUI::Gui::getInstance().getEnumerator();
                while (roots.next())
                    testCollectButtons(roots.current(), buttons);
            }

            std::string result = "ok";
            int price = 0;
            if (op == "sync")
            {
            }
            else if (op == "spellmake" || op == "enchant")
            {
                // OT3-1063 finding 033: fill a Spellmaking or Enchanting window and press Buy, through
                // the window's own handlers. arg = "<effect id>|<spell name>" (spellmake) or
                // "<item record id>|<soul gem record id>|<effect id>|<item name>" (enchant); count =
                // the magnitude (duration 10 s, no area); "|<least magnitude>|<seconds>" after a
                // spell's name makes a range (finding 1690). "ok": the window closed on the purchase;
                // "refused": it stayed open (its own message: gold, name, points, the chance).
                std::vector<std::string> parts;
                for (size_t from = 0;;)
                {
                    const size_t bar = arg.find('|', from);
                    parts.push_back(arg.substr(from, bar == std::string::npos ? std::string::npos : bar - from));
                    if (bar == std::string::npos)
                        break;
                    from = bar + 1;
                }
                const bool spellmaking = op == "spellmake";
                const MWGui::GuiMode mode = spellmaking ? MWGui::GM_SpellCreation : MWGui::GM_Enchanting;
                const MWWorld::Ptr player = MWMechanics::getPlayer();
                // The first stack of the record in the player's inventory (a gem: the first holding a soul).
                auto carried = [&](const std::string& id, bool souled) {
                    MWWorld::ContainerStore& store = player.getClass().getContainerStore(player);
                    const ESM::RefId ref = ESM::RefId::deserializeText(id);
                    for (auto it = store.begin(); it != store.end(); ++it)
                        if (it->getCellRef().getRefId() == ref && (!souled || !it->getCellRef().getSoul().empty()))
                            return *it;
                    return MWWorld::Ptr();
                };
                if (base->getMode() != mode)
                    result = spellmaking ? "no-spellmaking" : "no-enchanting";
                else if ((parts.size() != 4u && !(spellmaking && parts.size() == 2u)) || parts.back().empty())
                    result = "bad-arg";
                else if (spellmaking)
                {
                    MWGui::SpellCreationDialog* window = wm->testSpellCreationDialog();
                    const bool range = parts.size() == 4u;
                    const int least = range ? std::atoi(parts[2].c_str()) : count;
                    const int seconds = range ? std::atoi(parts[3].c_str()) : 10;
                    if (!window->testAddKnownEffect(ESM::RefId::deserializeText(parts[0]), count, seconds, least))
                        result = "effect-unknown";
                    else
                    {
                        window->testSetName(parts[1]);
                        price = window->testPrice();
                        window->testBuy();
                        if (base->containsMode(MWGui::GM_SpellCreation))
                            result = "refused";
                    }
                }
                else
                {
                    MWGui::EnchantingDialog* window = wm->testEnchantingDialog();
                    const MWWorld::Ptr item = carried(parts[0], false);
                    const MWWorld::Ptr gem = carried(parts[1], true);
                    if (item.isEmpty())
                        result = "no-item";
                    else if (gem.isEmpty())
                        result = "no-soul";
                    else
                    {
                        window->testSelectItem(item);
                        if (!window->testSelectSoul(gem))
                            result = "no-soul";
                        else if (!window->testAddKnownEffect(ESM::RefId::deserializeText(parts[2]), count, 10))
                            result = "effect-unknown";
                        else
                        {
                            window->testSetName(parts[3]);
                            price = window->testPrice();
                            window->testBuy();
                            if (base->containsMode(MWGui::GM_Enchanting))
                                result = "refused";
                        }
                    }
                }
            }
            else if (op == "select" || op == "service")
            {
                if (!talking)
                    result = "no-dialogue";
                else if (dm->isGoodbye())
                    result = "goodbye-only";
                else if (dm->isInChoice())
                    result = "in-choice";
                else if (op == "service")
                    dialogue->testSelect(arg);
                else
                {
                    std::string keyword;
                    for (const std::string& k : dialogue->testKeywords())
                        if (Misc::StringUtils::ciEqual(k, arg))
                            keyword = k;
                    if (keyword.empty())
                        result = "not-offered";
                    else
                        dialogue->testSelect(keyword);
                }
            }
            else if (op == "choice")
            {
                bool offered = false;
                for (const std::pair<std::string, int>& choice : dm->getChoices())
                    offered = offered || choice.second == count;
                if (!talking)
                    result = "no-dialogue";
                else if (dm->isGoodbye())
                    result = "goodbye-only";
                else if (!offered)
                    result = "no-such-choice";
                else
                    dialogue->testChoice(count);
            }
            else if (op == "bye")
            {
                if (!talking)
                    result = "no-dialogue";
                else if (dm->isGoodbye())
                    dialogue->testGoodbyeLink();
                else if (dm->isInChoice())
                    result = "in-choice";
                else
                    dialogue->testBye();
            }
            else if (op == "buy" || op == "sell")
            {
                if (!trading)
                    result = "no-barter";
                else
                {
                    MWGui::InventoryWindow* inventory = base->getInventoryWindow();
                    MWGui::SortFilterItemModel* model
                        = op == "buy" ? trade->testSortModel() : inventory->getSortFilterModel();
                    const ESM::RefId id = ESM::RefId::deserializeText(arg);
                    int index = -1;
                    size_t have = 0;
                    for (size_t i = 0; i < model->getItemCount() && index < 0; ++i)
                    {
                        const MWGui::ItemStack stack = model->getItem(static_cast<MWGui::ItemModel::ModelIndex>(i));
                        if (stack.mType != MWGui::ItemStack::Type_Barter && stack.mBase.getCellRef().getRefId() == id)
                        {
                            index = static_cast<int>(i);
                            have = stack.mCount;
                        }
                    }
                    if (index < 0)
                        result = "no-item";
                    else if (count < 1 || static_cast<size_t>(count) > have)
                        result = "not-enough:" + std::to_string(have);
                    else
                    {
                        if (op == "buy")
                            trade->testClickItem(index);
                        else
                            inventory->testClickItem(index);
                        // A stack asks how many (CountDialog): answer as its OK button does.
                        MWGui::CountDialog* dialog = base->getCountDialog();
                        if (dialog->isVisible())
                        {
                            dialog->setVisible(false);
                            dialog->eventOkClicked(nullptr, static_cast<std::size_t>(count));
                        }
                        else if (count != 1 && have != static_cast<size_t>(count))
                            result = "no-count-dialog";
                    }
                }
            }
            else if (op == "offer")
            {
                if (!trading)
                    result = "no-barter";
                else
                {
                    trade->testOffer();
                    if (base->getMode() == MWGui::GM_Barter)
                        result = "refused";
                }
            }
            else if (op == "travel")
            {
                MyGUI::Button* target = nullptr;
                int nth = 0;
                for (MyGUI::Button* button : buttons)
                {
                    if (!button->isUserString("Destination"))
                        continue;
                    ++nth;
                    if (target == nullptr
                        && (arg.empty() ? nth == count
                                        : Misc::StringUtils::ciEqual(button->getUserString("Destination"), arg)))
                        target = button;
                }
                if (base->getMode() != MWGui::GM_Travel)
                    result = "no-travel";
                else if (target == nullptr)
                    result = "no-destination";
                else if (!target->getInheritedEnabled())
                    result = "cannot-afford";
                else
                    target->eventMouseButtonClick(target);
            }
            else if (op == "train")
            {
                MyGUI::Button* target = nullptr;
                for (MyGUI::Button* button : buttons)
                {
                    const ESM::Skill* const* skill = button->getUserData<const ESM::Skill*>(false);
                    if (target == nullptr && skill != nullptr && *skill != nullptr
                        && Misc::StringUtils::ciEqual((*skill)->mName, arg))
                        target = button;
                }
                if (base->getMode() != MWGui::GM_Training)
                    result = "no-training";
                else if (target == nullptr)
                    result = "not-offered";
                else
                    target->eventMouseButtonClick(target);
            }
            else if (op == "spellbuy")
            {
                // OT3-1063 (finding 220's proof, s1640): buy one spell in the Spells window by its
                // record id, through the row's own click (SpellBuyingWindow::onSpellButtonClick:
                // the spell, the gold and the merchant's purse; the window stays open).
                MyGUI::Button* target = nullptr;
                for (MyGUI::Button* button : buttons)
                {
                    if (target == nullptr && button->getUserString("SpellCost") == "true"
                        && ESM::RefId::deserialize(button->getUserString("Spell")) == ESM::RefId::stringRefId(arg))
                        target = button;
                }
                if (base->getMode() != MWGui::GM_SpellBuying)
                    result = "no-spells";
                else if (target == nullptr)
                    result = "not-offered";
                else
                {
                    const int* cost = target->getUserData<int>(false);
                    price = cost != nullptr ? *cost : 0;
                    const MWWorld::Ptr player = MWMechanics::getPlayer();
                    if (price > player.getClass().getContainerStore(player).count(MWWorld::ContainerStore::sGoldId))
                        result = "cannot-afford";
                    else
                        target->eventMouseButtonClick(target);
                }
            }
            else if (op == "brew")
            {
                // Finding 913 (s2022): one potion in the open Alchemy window, through the ingredient list's
                // own click and the Create button's. arg = "<ingredient id>|<ingredient id>[|...]".
                std::vector<std::string> ingredients;
                for (size_t from = 0; from <= arg.size();)
                {
                    const size_t bar = std::min(arg.find('|', from), arg.size());
                    ingredients.push_back(arg.substr(from, bar - from));
                    from = bar + 1;
                }
                if (base->getMode() != MWGui::GM_Alchemy)
                    result = "no-alchemy";
                else
                    result = wm->testAlchemyWindow()->testBrew(ingredients);
            }
            else if (op == "take")
            {
                // OT3-619: the Take button of the scroll or book that is open to read, through the
                // button's own click event (ScrollWindow / BookWindow::onTakeButtonClicked: the
                // engine's ActionTake, then the window closes). Those windows live in the scaled
                // JournalBooks layer (600x520, fitted to the screen), so the button is not where the
                // window's own coordinates put it: s590 missed it five times.
                const MWGui::GuiMode mode = base->getMode();
                if (mode != MWGui::GM_Scroll && mode != MWGui::GM_Book)
                    result = "no-book";
                else if (!(mode == MWGui::GM_Scroll ? wm->testScrollWindow()->testTake() : wm->testBookWindow()->testTake()))
                    result = "no-take-button";
            }
            else if (op == "msgbox")
            {
                // OT3-626: press button `count` (0 = the first, GetButtonPressed's numbering) of the
                // script message box: the button's own eventMouseButtonClick, which is what a mouse
                // click on it fires (InteractiveMessageBox::mousePressed -> buttonActivated).
                const MWGui::InteractiveMessageBox* box = testOpenMessageBox(wm);
                if (box == nullptr)
                    result = "no-msgbox";
                else if (count < 0 || static_cast<size_t>(count) >= box->testButtons().size())
                    result = "no-such-button";
                else
                {
                    MyGUI::Button* button = box->testButtons()[static_cast<size_t>(count)];
                    button->eventMouseButtonClick(button);
                }
            }
            else
                result = "bad-op";

            // What the windows offer after the step (the step may have closed or opened one).
            TestDialogueState& s = sTestDialogue;
            ++s.mSeq;
            s.mOp = op;
            s.mResult = result;
            s.mDialogue = dialogue != nullptr && base->containsMode(MWGui::GM_Dialogue);
            s.mBarter = trade != nullptr && base->getMode() == MWGui::GM_Barter;
            s.mInChoice = dm->isInChoice();
            s.mGoodbye = dm->isGoodbye();
            s.mBalance = s.mBarter ? trade->testBalance() : 0;
            s.mPrice = price;
            s.mTopics.clear();
            s.mChoices.clear();
            s.mDestinations.clear();
            s.mTrainings.clear();
            s.mMsgBoxButtons.clear();
            const MWGui::InteractiveMessageBox* openBox = testOpenMessageBox(wm);
            s.mMsgBox = openBox != nullptr;
            s.mQuestion = wm->testQuestionOpen();
            s.mMsgBoxText = openBox != nullptr ? openBox->testMessage() : std::string();
            if (openBox != nullptr)
                for (MyGUI::Button* button : openBox->testButtons())
                    s.mMsgBoxButtons.push_back(button->getCaption().asUTF8());
            if (s.mDialogue)
            {
                for (const std::string& k : dialogue->testKeywords())
                    s.mTopics.push_back(k);
                for (const std::pair<std::string, int>& choice : dm->getChoices())
                    s.mChoices.push_back(choice.second);
            }
            if (base->getMode() == MWGui::GM_Travel || base->getMode() == MWGui::GM_Training)
            {
                buttons.clear();
                MyGUI::EnumeratorWidgetPtr roots = MyGUI::Gui::getInstance().getEnumerator();
                while (roots.next())
                    testCollectButtons(roots.current(), buttons);
                for (MyGUI::Button* button : buttons)
                {
                    if (button->isUserString("Destination"))
                        s.mDestinations.push_back(std::string(button->getUserString("price")) + ":"
                            + std::string(button->getUserString("Destination")));
                    const ESM::Skill* const* skill = button->getUserData<const ESM::Skill*>(false);
                    if (skill != nullptr && *skill != nullptr)
                        s.mTrainings.push_back((*skill)->mName);
                }
            }
        }
#endif

        std::string getEnvString(const char* name)
        {
            const char* value = std::getenv(name);
            return value ? value : "";
        }

        // The engine's own revive; true when the body was dead. OT3-1063 (finding 882): THE BODY MAY BE
        // GONE. A cell load deletes a corpse 72 hours old by this engine's clock (CellStore::clearCorpse),
        // and a rest moves that clock for one player alone (OT3-1096). Resurrected only, the deleted
        // reference was alive and fighting on its holder and drawn nowhere here until the page was
        // reloaded. Alive first, then back into the world, so its new physics and animation are a
        // living actor's. `cleared`: deleted already when the revive was asked for; count 0 is also a
        // Lua teleport under way (objectbindings.cpp), which gives the count back itself.
        bool reviveBody(const MWWorld::Ptr& ptr, bool cleared)
        {
            const bool wasDead = ptr.getClass().getCreatureStats(ptr).isDead();
            MWBase::Environment::get().getMechanicsManager()->resurrect(ptr);
            if (wasDead && cleared && ptr.mRef->isDeleted())
            {
                MWBase::Environment::get().getWorld()->undeleteObject(ptr);
                Log(Debug::Info) << "[mp] revive: the engine had cleared the body of "
                                 << ptr.getCellRef().getRefId().serializeText();
            }
            return wasDead;
        }

        // OT3-826: mp.resurrect(obj, { fresh = true }). The revived actor's AI settings back to its
        // record (as Npc/Creature::ensureCustomData set them), its fight state dropped, and its
        // local script's variables zeroed (what Locals::configure gives a new instance).
        template <class T>
        void resetAiToRecord(const MWWorld::Ptr& ptr, MWMechanics::CreatureStats& stats)
        {
            const auto& ai = ptr.get<T>()->mBase->mAiData;
            stats.setAiSetting(MWMechanics::AiSetting::Hello, ai.mHello);
            stats.setAiSetting(MWMechanics::AiSetting::Fight, ai.mFight);
            stats.setAiSetting(MWMechanics::AiSetting::Flee, ai.mFlee);
            stats.setAiSetting(MWMechanics::AiSetting::Alarm, ai.mAlarm);
        }

        // Returns how many locals were zeroed.
        std::size_t resetLocals(const MWWorld::Ptr& ptr)
        {
            MWScript::Locals& locals = ptr.getRefData().getLocals();
            std::fill(locals.mShorts.begin(), locals.mShorts.end(), 0);
            std::fill(locals.mLongs.begin(), locals.mLongs.end(), 0);
            std::fill(locals.mFloats.begin(), locals.mFloats.end(), 0.f);
            return locals.mShorts.size() + locals.mLongs.size() + locals.mFloats.size();
        }

        void resetToRecord(const MWWorld::Ptr& ptr)
        {
            MWMechanics::CreatureStats& stats = ptr.getClass().getCreatureStats(ptr);
            if (ptr.getType() == ESM::NPC::sRecordId)
                resetAiToRecord<ESM::NPC>(ptr, stats);
            else if (ptr.getType() == ESM::Creature::sRecordId)
                resetAiToRecord<ESM::Creature>(ptr, stats);
            stats.getAiSequence().stopCombat();
            stats.setAttacked(false);
            stats.setAlarmed(false);
            stats.resetFriendlyHits();
            const std::size_t n = resetLocals(ptr);
            Log(Debug::Info) << "[mp] revive fresh: " << ptr.getCellRef().getRefId().serializeText() << " fight="
                             << stats.getAiSetting(MWMechanics::AiSetting::Fight).getModified() << " locals=" << n;
        }

        std::string base64Encode(std::string_view data)
        {
            static constexpr char table[] = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
            std::string out;
            out.reserve((data.size() + 2) / 3 * 4);
            size_t i = 0;
            for (; i + 2 < data.size(); i += 3)
            {
                uint32_t v = (static_cast<uint8_t>(data[i]) << 16) | (static_cast<uint8_t>(data[i + 1]) << 8)
                    | static_cast<uint8_t>(data[i + 2]);
                out.push_back(table[(v >> 18) & 63]);
                out.push_back(table[(v >> 12) & 63]);
                out.push_back(table[(v >> 6) & 63]);
                out.push_back(table[v & 63]);
            }
            if (i + 1 == data.size())
            {
                uint32_t v = static_cast<uint8_t>(data[i]) << 16;
                out.push_back(table[(v >> 18) & 63]);
                out.push_back(table[(v >> 12) & 63]);
                out.append("==");
            }
            else if (i + 2 == data.size())
            {
                uint32_t v = (static_cast<uint8_t>(data[i]) << 16) | (static_cast<uint8_t>(data[i + 1]) << 8);
                out.push_back(table[(v >> 18) & 63]);
                out.push_back(table[(v >> 12) & 63]);
                out.push_back(table[(v >> 6) & 63]);
                out.push_back('=');
            }
            return out;
        }

        // What ActorDisposition says about an actor, read once for the bindings that build it
        // (combatMemory, aiState) and for the stamp that says whether it moved (actorStamp).
        /// The players in the world now whose unpaid crimes this witness remembers (finding 015).
        std::vector<int> alarmedAboutPlayers(const MWWorld::Ptr& witness)
        {
            std::vector<int> out;
            for (const std::string& character : witnessCrimeCharacters(witness.getCellRef().getRefNum()))
            {
                const ESM::RefNum body = avatarBodyOf(character);
                const int player = body.isSet() ? avatarPlayer(body) : 0;
                if (player > 0)
                    out.push_back(player);
            }
            return out;
        }

        struct RunningPackage
        {
            int mType = -1;
            bool mWithPlayer = false; ///< finding 1233: it follows or escorts a player
            int mChasesPlayer = 0; ///< finding 1752: a guard on its way to arrest this player
            int mTargetPlayer = 0; ///< combat target: an avatar's player id...
            ESM::RefId mTarget; ///< ...or else the target's record
        };
        RunningPackage runningPackageOf(const MWWorld::Ptr& ptr, const MWMechanics::CreatureStats& stats)
        {
            RunningPackage out;
            out.mWithPlayer = MWMechanics::walksWithPlayer(ptr);
            out.mType = static_cast<int>(stats.getAiSequence().getLastRunTypeId());
            const MWMechanics::AiSequence& seq = stats.getAiSequence();
            if (!seq.isEmpty() && seq.getActivePackage().getTypeId() == MWMechanics::AiPackageTypeId::Pursue)
                if (const MWWorld::Ptr culprit = seq.getActivePackage().getTarget(); !culprit.isEmpty())
                    out.mChasesPlayer = std::max(0, avatarPlayer(culprit.getCellRef().getRefNum()));
            MWWorld::Ptr target;
            if (stats.getAiSequence().getCombatTarget(target) && !target.isEmpty())
            {
                out.mTargetPlayer = std::max(0, avatarPlayer(target.getCellRef().getRefNum()));
                if (out.mTargetPlayer == 0)
                    out.mTarget = target.getCellRef().getRefId();
            }
            return out;
        }

        // An actor's rotation as obj.rotation gives it (objectbindings.cpp toQuat): x = pitch, z = yaw.
        osg::Vec3f actorAnglesXZ(const ESM::Position& pos)
        {
            return Misc::toEulerAnglesXZ(
                osg::Quat(pos.rot[0], osg::Vec3(-1, 0, 0)) * osg::Quat(pos.rot[2], osg::Vec3(0, 0, -1)));
        }

        // The package an actor wanders by, nullptr: none, or it stays on its spot.
        MWMechanics::AiWander* wanderOf(const MWWorld::Ptr& ptr)
        {
            if (ptr.isEmpty() || !ptr.getClass().isActor())
                return nullptr;
            for (const auto& package : ptr.getClass().getCreatureStats(ptr).getAiSequence())
                if (package->getTypeId() == MWMechanics::AiPackageTypeId::Wander)
                {
                    auto* wander = static_cast<MWMechanics::AiWander*>(package.get());
                    return wander->isStationary() ? nullptr : wander;
                }
            return nullptr;
        }

        /// Finding 2901: does it stand on one spot, with nothing else to do now? Its only orders are to stay
        /// (AiWander 0), or to go back to where it stayed when a fight took it away: no other walk, no fight.
        bool keepsSpot(const MWWorld::Ptr& ptr)
        {
            if (ptr.isEmpty() || !ptr.getClass().isActor())
                return false;
            bool stays = false;
            for (const auto& package : ptr.getClass().getCreatureStats(ptr).getAiSequence())
            {
                if (package->getTypeId() == MWMechanics::AiPackageTypeId::InternalTravel)
                    continue;
                if (package->getTypeId() != MWMechanics::AiPackageTypeId::Wander
                    || !static_cast<const MWMechanics::AiWander*>(package.get())->isStationary())
                    return false;
                stays = true;
            }
            return stays;
        }

        // 1 chop, 2 slash, 3 thrust, 0 none of them
        int attackKindOf(const MWMechanics::CreatureStats& stats)
        {
            const std::string_view type = stats.getAttackType();
            return type == "chop" ? 1 : type == "slash" ? 2 : type == "thrust" ? 3 : 0;
        }

        // mp.actorStamp below: has anything the holder's change-only events say about this actor moved?
        std::tuple<double, double, double> streamStamps(const MWWorld::Ptr& ptr)
        {
            const MWWorld::Class& cls = ptr.getClass();
            const MWMechanics::CreatureStats& stats = cls.getCreatureStats(ptr);
            StreamStamp bars;
            for (int i = 0; i < 3; ++i)
                bars.addBar(stats.getDynamic(i).getCurrent());

            StreamStamp gear;
            if (cls.hasInventoryStore(ptr))
            {
                MWWorld::InventoryStore& store = cls.getInventoryStore(ptr);
                for (int slot = 0; slot < MWWorld::InventoryStore::Slots; ++slot)
                {
                    const auto it = store.getSlot(slot);
                    if (it == store.end())
                        continue;
                    gear.add(static_cast<std::uint64_t>(slot) + 1);
                    gear.add(std::hash<ESM::RefId>{}(it->getCellRef().getRefId()));
                }
            }
            gear.add(static_cast<std::uint64_t>(servedPlayer(ptr.getCellRef().getRefNum()))); // finding 1146
            gear.add(servedByCommand(ptr.getCellRef().getRefNum()) ? 1 : 0); // OT3-3566
            if (!cls.isNpc())
                return { bars.value(), gear.value(), -1 };
            const MWMechanics::NpcStats& npc = cls.getNpcStats(ptr);
            gear.add(npc.isWerewolf() ? 1 : 0);

            StreamStamp mind;
            const auto addInt = [&mind](int v) { mind.add(static_cast<std::uint64_t>(static_cast<std::int64_t>(v))); };
            addInt(npc.getBaseDisposition());
            for (const auto setting :
                { MWMechanics::AiSetting::Fight, MWMechanics::AiSetting::Flee, MWMechanics::AiSetting::Alarm })
                addInt(stats.getAiSetting(setting).getBase());
            addInt(std::min(stats.getFriendlyHits(), 4));
            addInt((stats.getAttacked() ? 1 : 0) + (stats.isAlarmed() ? 2 : 0));
            for (const int player : alarmedAboutPlayers(ptr))
                addInt(player);
            const RunningPackage running = runningPackageOf(ptr, stats);
            addInt(running.mType);
            addInt(running.mWithPlayer ? 1 : 0);
            addInt(running.mChasesPlayer);
            addInt(running.mTargetPlayer);
            mind.add(std::hash<ESM::RefId>{}(running.mTarget));
            return { bars.value(), gear.value(), mind.value() };
        }

        using StreamBody = std::tuple<sol::optional<double>, int, int, int, int, float, float, float, float, float, float,
            float, bool, int, bool, int, double, double, double, float>;
    }

    sol::table initMPPackage(const MWLua::Context& context)
    {
        sol::state_view lua = context.sol();
        sol::table api(lua, sol::create);

        api["connect"] = [](std::string_view url) { return NetManager::instance().connect(std::string(url)); };
        api["disconnect"] = []() { NetManager::instance().disconnect(); };
        api["status"] = [](sol::this_state state) {
            const NetManager& net = NetManager::instance();
            const NetManager::Stats& stats = net.stats();
            sol::table res(state, sol::create);
            res["state"] = net.stateName();
            res["bytesIn"] = stats.mBytesIn;
            res["bytesOut"] = stats.mBytesOut;
            res["msgsIn"] = stats.mMsgsIn;
            res["msgsOut"] = stats.mMsgsOut;
            res["droppedInbound"] = stats.mDroppedInbound;
            res["oldPoses"] = stats.mOldPoses;
            res["malformed"] = stats.mMalformed;
            res["buffered"] = net.bufferedAmount();
            res["closeCode"] = net.lastCloseCode();
            res["closeReason"] = net.lastCloseReason();
            return res;
        };
        api["sendEvent"] = [serializer = context.mSerializer](std::string_view name, const sol::object& data) {
            return NetManager::instance().sendEvent(name, LuaUtil::serialize(data, serializer));
        };
        api["sendJson"] = [](std::string_view json) { return NetManager::instance().sendJson(std::string(json)); };
        // OT3-764: mp.takePongArrival() -> { arrivalMs, waitMs } (steady-clock ms, the clock of
        // core.getRealTime() * 1000) for the oldest SessionPong not yet taken, or nil.
        api["takePongArrival"] = [](sol::this_state state) -> sol::object {
            double arrivalMs = 0, waitMs = 0;
            if (!NetManager::instance().takePongArrival(arrivalMs, waitMs))
                return sol::nil;
            sol::table res(state, sol::create);
            res["arrivalMs"] = arrivalMs;
            res["waitMs"] = waitMs;
            return res;
        };
        // OT3-1063 finding 430: the vanilla red flash of a blow ([GUI] hit fader), for one that landed on the
        // sim peer. `false`: a flash still fading is left alone (a fall or a spell already showed it here).
        api["hitFlash"] = []() { MWBase::Environment::get().getWindowManager()->activateHitOverlay(false); };
        // OT3-3644: the id of whom the game's own label names now (nothing: no label, [Game] web one name is off, or the
        // HUD is off: the label is worked out then too, but nobody sees it, and the plate is the only name left).
        api["labelled"] = []() -> sol::optional<std::string> {
            if (!Settings::game().mWebOneName || !worldLabel().isSet()
                || !MWBase::Environment::get().getWindowManager()->isHudVisible())
                return sol::nullopt;
            return worldLabel().toString();
        };
        // OT3-1063 finding 429: the player's own "Always Use Best Attack" (player.lua tells the avatar).
        api["bestAttack"] = []() -> bool { return Settings::game().mBestAttack; };
        // Phase 3 input tier: mp.sendInput{seq=,move=,side=,yaw=,pitch=,flags=} -> 0x0102.
        // The player's raw intent; the peer steers the avatar from it (avatar.lua).
        api["sendInput"] = [](const sol::table& t) {
            return NetManager::instance().sendInput(t.get_or("seq", 0u), t.get_or("move", 0.f),
                t.get_or("side", 0.f), t.get_or("yaw", 0.f), t.get_or("pitch", 0.f),
                static_cast<uint8_t>(t.get_or("flags", 0)),
                static_cast<uint16_t>(std::clamp(t.get_or("simMs", 0), 0, 65535)));
        };

        // Phase 3, peer only: mp.sendAvatarMoveBatch(array of {id=,lastInputSeq=,x=,y=,z=,
        // yaw=,pitch=,flags=,animVel=}) -> 0x0105. The authoritative result of simulating
        // the avatars; the server fans it out (0x0101 to everyone, 0x0103 to each owner).
        api["sendAvatarMoveBatch"] = [](const sol::table& entries) {
            std::vector<NetManager::AvatarMoveEntry> out;
            out.reserve(entries.size());
            for (std::size_t i = 1; i <= entries.size(); ++i)
            {
                const sol::optional<sol::table> e = entries[i];
                if (!e)
                    continue;
                NetManager::AvatarMoveEntry entry;
                entry.mId = static_cast<uint16_t>((*e).get_or("id", 0));
                entry.mLastInputSeq = (*e).get_or("lastInputSeq", 0u);
                entry.mX = (*e).get_or("x", 0.f);
                entry.mY = (*e).get_or("y", 0.f);
                entry.mZ = (*e).get_or("z", 0.f);
                entry.mYaw = (*e).get_or("yaw", 0.f);
                entry.mPitch = (*e).get_or("pitch", 0.f);
                entry.mFlags = static_cast<uint8_t>((*e).get_or("flags", 0));
                entry.mAnimVel = (*e).get_or("animVel", 0.f);
                out.push_back(entry);
            }
            return NetManager::instance().sendAvatarMoveBatch(out);
        };

        // Movement tier (M1): mp.sendMove{x=,y=,z=,yaw=,pitch=,flags=,animVel=} -> 0x0100.
        api["sendMove"] = [](const sol::table& t) {
            return NetManager::instance().sendMove(t.get_or("x", 0.f), t.get_or("y", 0.f), t.get_or("z", 0.f),
                t.get_or("yaw", 0.f), t.get_or("pitch", 0.f),
                static_cast<uint8_t>(t.get_or("flags", 0)), t.get_or("animVel", 0.f));
        };
        // Actor authority tier (M4): mp.sendActorMoveBatch(epoch, {{obj=,x=,y=,z=,yaw=,pitch=,
        // flags=,animVel=,stride=}, ...}) -> 0x0200. `obj` is a GObject; its RefNum is the wire ref.
        api["sendActorMoveBatch"] = [](uint32_t epoch, const sol::table& list) {
            std::vector<NetManager::ActorMoveEntry> entries;
            entries.reserve(list.size());
            for (auto& [_, value] : list)
            {
                sol::table e = value.as<sol::table>();
                sol::object obj = e["obj"];
                ESM::RefNum ref;
                if (obj.is<MWLua::Object>())
                    ref = obj.as<MWLua::Object>().id();
                else if (e["net"].is<double>())
                {
                    // A runtime-spawned actor has no content RefNum anyone else shares; it is
                    // addressed by the server's net id, marked with contentFile -2 on the wire
                    // (netmanager.cpp decodes it back to `net`). -1 is the engine's own "dynamic".
                    ref.mIndex = static_cast<uint32_t>(e["net"].get<double>());
                    ref.mContentFile = -2;
                }
                else
                    continue;
                entries.push_back({ ref.mIndex, ref.mContentFile, e.get_or("x", 0.f), e.get_or("y", 0.f),
                    e.get_or("z", 0.f), e.get_or("yaw", 0.f), e.get_or("pitch", 0.f), e.get_or("animVel", 0.f),
                    static_cast<uint8_t>(e.get_or("flags", 0)), e.get_or("stride", -1.f) });
            }
            return NetManager::instance().sendActorMoveBatch(epoch, entries);
        };
        // Shared kill tally (M4 WorldKillCount; also M6 quest gates): mirror the engine's
        // per-record death counter across clients so GetDeadCount is consistent for everyone.
        // stringRefId, NOT deserializeText: Lua hands us a plain record id ("fargoth"), while
        // deserializeText parses the *serialized* RefId form and so never matched a real
        // record — every lookup silently returned 0. Same constructor mwlua/contentbindings
        // uses for record ids.
        api["getDeadCount"] = [](std::string_view recordId) {
            return MWBase::Environment::get().getMechanicsManager()->countDeaths(
                ESM::RefId::stringRefId(recordId));
        };
        api["setDeadCount"] = [luaManager = context.mLuaManager](std::string_view recordId, int count) {
            ESM::RefId id = ESM::RefId::stringRefId(recordId);
            luaManager->addAction(
                [id, count] { MWBase::Environment::get().getMechanicsManager()->setDeaths(id, count); },
                "MPSetDeadCount");
        };
        // Finding 1465: the server's number holds the death of this body (Actors::deathCounted). Queued like the number.
        api["deathCounted"] = [luaManager = context.mLuaManager](const sol::object& who) {
            if (!who.is<MWLua::Object>())
                return;
            const MWWorld::Ptr body = who.as<MWLua::Object>().ptrOrEmpty();
            if (body.isEmpty() || !body.getClass().isActor() || body == MWMechanics::getPlayer())
                return;
            luaManager->addAction(
                [body] { MWBase::Environment::get().getMechanicsManager()->deathCounted(body); }, "MPDeathCounted");
        };
        // OT3-505: the STOLEN-ITEMS registry (MechanicsManager::mStolenItems: item id -> owner
        // -> count), which only a save game carried: after a relog an owner no longer knew
        // their goods, and a traded stolen item was clean. An array of {item=, owner=,
        // faction=bool (owner is a faction id), count=}; ids as obj.recordId gives them.
        // setStolenItems replaces the whole registry (queued, like setDeadCount).
        api["getStolenItems"] = [](sol::this_state state) {
            sol::table out(state, sol::create);
            int i = 1;
            for (const MWBase::MechanicsManager::StolenItem& entry :
                MWBase::Environment::get().getMechanicsManager()->getStolenItems())
            {
                sol::table e(state, sol::create);
                e["item"] = entry.mItem;
                e["owner"] = entry.mOwner;
                e["faction"] = entry.mFaction;
                e["count"] = entry.mCount;
                out[i++] = e;
            }
            return out;
        };
        api["setStolenItems"] = [luaManager = context.mLuaManager](const sol::table& list) {
            std::vector<MWBase::MechanicsManager::StolenItem> items;
            for (size_t i = 1; i <= list.size(); ++i)
            {
                sol::optional<sol::table> e = list[i];
                if (!e)
                    continue;
                MWBase::MechanicsManager::StolenItem entry;
                entry.mItem = (*e).get_or<std::string>("item", "");
                entry.mOwner = (*e).get_or<std::string>("owner", "");
                entry.mFaction = (*e).get_or("faction", false);
                entry.mCount = (*e).get_or("count", 0);
                items.push_back(entry);
            }
            luaManager->addAction(
                [items = std::move(items)] {
                    MWBase::Environment::get().getMechanicsManager()->setStolenItems(items);
                },
                "MPSetStolenItems");
        };
        // OT3-744: party members on the map (partymarkers.hpp). list = { {name, x, y, cell, exterior} };
        // the whole set is replaced, on the main thread (the map views read it there).
        api["setPartyMarkers"] = [luaManager = context.mLuaManager](const sol::table& list) {
            std::vector<PartyMarker> markers;
            for (size_t i = 1; i <= list.size(); ++i)
            {
                sol::optional<sol::table> e = list[i];
                if (!e)
                    continue;
                PartyMarker m;
                m.name = (*e).get_or<std::string>("name", "");
                m.cell = (*e).get_or<std::string>("cell", "");
                m.exterior = (*e).get_or("exterior", false);
                m.x = (*e).get_or("x", 0.f);
                m.y = (*e).get_or("y", 0.f);
                markers.push_back(std::move(m));
            }
            luaManager->addAction(
                [markers = std::move(markers)]() mutable { setPartyMarkers(std::move(markers)); }, "MPSetPartyMarkers");
        };
        // What a map view ('map', 'minimap', 'global') last drew: { cellPx = n, {name, dx, dy}... },
        // dx/dy the marker's centre minus the player arrow's in pixels; nil if it never drew.
        api["partyMarkersDrawn"] = [](sol::this_state state, std::string_view view) -> sol::object {
            std::vector<PartyMarkerDrawn> drawn;
            float cellPx = 0.f;
            if (!partyMarkersDrawn(view, drawn, cellPx))
                return sol::nil;
            sol::table out(state, sol::create);
            out["cellPx"] = cellPx;
            int i = 1;
            for (const PartyMarkerDrawn& d : drawn)
            {
                sol::table e(state, sol::create);
                e["name"] = d.name;
                e["dx"] = d.dx;
                e["dy"] = d.dy;
                out[i++] = e;
            }
            return out;
        };
        // PUPPET REGISTRY (see puppets.hpp). Lua knows which actors a remote peer simulates;
        // the C++ magic-damage site needs that answer synchronously, because it applies damage
        // itself and there is no Lua veto on that path the way there is for melee.
        api["setPuppet"] = [](const sol::object& obj, bool on) {
            if (!obj.is<MWLua::Object>())
                return;
            const ESM::RefNum id = obj.as<MWLua::Object>().id();
            // Finding 1433: what this page had begun by itself is no fight of the simulator's.
            const bool picked = on && becomesCopy(id);
            setPuppet(id, on);
            if (!picked)
                return;
            const MWWorld::Ptr ptr = obj.as<MWLua::Object>().ptrOrEmpty();
            if (!ptr.isEmpty() && ptr.getClass().isActor())
                ptr.getClass().getCreatureStats(ptr).getAiSequence().removePackagesById(
                    MWMechanics::AiPackageTypeId::Combat);
        };
        // Finding 2785: a player's body that is no Player object: the avatar on the sim peer. For the difficulty of a blow.
        api["isAvatar"] = [](const sol::object& obj) -> bool {
            return obj.is<MWLua::Object>() && isAvatar(obj.as<MWLua::Object>().id());
        };
        // Findings 1466, 1467: the game's own weapon handler (omw/combat/local.lua) asks before it hurts anybody.
        api["isHurtElsewhere"] = [](const sol::object& obj) -> bool {
            return obj.is<MWLua::Object>() && isHurtElsewhere(obj.as<MWLua::Object>().ptrOrEmpty());
        };
        // Finding 1433: the simulator says a fight our copy already shows: it is no longer only ours.
        api["fightSaid"] = [](const sol::object& obj) {
            if (obj.is<MWLua::Object>())
                forgetOwnFight(obj.as<MWLua::Object>().id());
        };
        // Finding 1902: said once, by a copy's first pose, right before its stance is set.
        api["standReady"] = [](const sol::object& obj) {
            if (obj.is<MWLua::Object>())
                noteStandsReady(obj.as<MWLua::Object>().id());
        };
        // Finding 1433: the server has granted a talk, so the simulator's actor does not fight us; our copy
        // stops too, or Npc::activate refuses ("in combat"). True when it held such a fight. A page's only.
        api["endFightWithUs"] = [](const sol::object& obj) -> bool {
            if (!isClient() || !obj.is<MWLua::Object>())
                return false;
            const MWWorld::Ptr ptr = obj.as<MWLua::Object>().ptrOrEmpty();
            if (ptr.isEmpty() || !ptr.getClass().isActor() || !isPuppet(obj.as<MWLua::Object>().id()))
                return false;
            const MWWorld::Ptr player = MWMechanics::getPlayer();
            MWMechanics::AiSequence& sequence = ptr.getClass().getCreatureStats(ptr).getAiSequence();
            if (!sequence.isInCombat(player))
                return false;
            sequence.erasePackagesIf([&](const auto& package) {
                return package->getTypeId() == MWMechanics::AiPackageTypeId::Combat && package->targetIs(player);
            });
            return true;
        };
        // Finding 3845: an ordered StopCombat has ended this actor's fight with `foe` (and, with `npcs`, with everybody who is
        // no player). Whom it remembers striking goes with it, as in Actors::endFightWithSide: while it fights somebody else
        // the memory is kept, and engageCombat, whose allies of an actor hold the actor itself, begins the fight again.
        api["forgetStruck"] = [](const sol::object& obj, const sol::object& foe, bool npcs) -> bool {
            if (!obj.is<MWLua::Object>())
                return false;
            const MWWorld::Ptr ptr = obj.as<MWLua::Object>().ptrOrEmpty();
            if (ptr.isEmpty() || !ptr.getClass().isActor())
                return false;
            MWMechanics::CreatureStats& stats = ptr.getClass().getCreatureStats(ptr);
            const ESM::RefNum struck = stats.getHitAttemptActor();
            if (!struck.isSet())
                return false;
            const bool named = foe.is<MWLua::Object>() && foe.as<MWLua::Object>().id() == struck;
            const bool noPlayer = npcs && !isAvatar(struck)
                && struck != MWMechanics::getPlayer().getCellRef().getRefNum();
            if (!named && !noPlayer)
                return false;
            stats.setHitAttemptActor({});
            return true;
        };
        // Finding 2653: a talk that is over has raised this actor's Fight (a taunt, a line's SetFight or ModFight). Does it go
        // for our player now, by the original's rule (Actors::engageCombat)? Its copy never judges that itself (finding 1433).
        // False when it fights us already, and for whoever goes with a player, ours or a friend's: the original's followers and
        // escorts never start on the player or on each other. A page's only.
        api["wouldFightUs"] = [](const sol::object& obj) -> bool {
            if (!isClient() || !obj.is<MWLua::Object>())
                return false;
            const ESM::RefNum id = obj.as<MWLua::Object>().id();
            const MWWorld::Ptr ptr = obj.as<MWLua::Object>().ptrOrEmpty();
            if (ptr.isEmpty() || !ptr.getClass().isActor() || !isPuppet(id) || isPlayerPuppet(id))
                return false;
            const MWWorld::Ptr player = MWMechanics::getPlayer();
            const MWMechanics::CreatureStats& stats = ptr.getClass().getCreatureStats(ptr);
            if (stats.isDead() || player.getClass().getCreatureStats(player).isDead()
                || stats.getAiSequence().isInCombat(player))
                return false;
            // A friend's: bodyMaster. Ours: it says 0 for a companion the simulator has not named as ours (actorutil.hpp).
            if (MWMechanics::bodyMaster(ptr) != 0)
                return false;
            std::set<MWWorld::Ptr> ours;
            MWBase::Environment::get().getMechanicsManager()->getActorsSidingWith(player, ours);
            return !ours.contains(ptr) && MWMechanics::isAggressive(ptr, player);
        };
        // OT3-1082: how much faster than its formula speed a creature's gait carries it (run: the run
        // animation's velocity over the walk's, for a non-flier; mwmp/puppetgait.hpp). puppet.lua
        // steers a creature copy against formula speed x this, the speed character.cpp now moves it
        // at. 1 for an NPC, a flier, or a body with no animation yet.
        api["gaitSpeedScale"] = [](const sol::object& obj, bool run) -> float {
            if (!obj.is<MWLua::Object>())
                return 1.f;
            const MWWorld::Ptr ptr = obj.as<MWLua::Object>().ptr();
            if (ptr.isEmpty() || ptr.getType() != ESM::Creature::sRecordId)
                return 1.f;
            const MWRender::Animation* anim = MWBase::Environment::get().getWorld()->getAnimation(ptr);
            if (!anim)
                return 1.f;
            const bool flies = (ptr.get<ESM::Creature>()->mBase->mFlags & ESM::Creature::Flies) != 0;
            return creatureGaitScale(
                flies, anim->getVelocity("walkforward"), anim->getVelocity(run ? "runforward" : "walkforward"));
        };
        // Which of them are PLAYERS (backlog 342): puppet.lua knows its playerId, and passes it
        // (OT3-1063 finding 022: the party rules ask whose body it is, playerOfPuppet).
        api["setPlayerPuppet"] = [](const sol::object& obj, bool on, sol::optional<int> playerId) {
            if (!obj.is<MWLua::Object>())
                return;
            setPlayerPuppet(obj.as<MWLua::Object>().id(), on, playerId.value_or(0));
            // Finding 688: the live physics body learns it is a player's, as with setAvatar below.
            const MWWorld::Ptr ptr = obj.as<MWLua::Object>().ptrOrEmpty();
            if (!ptr.isEmpty())
                MWBase::Environment::get().getWorld()->phaseTagChanged(
                    ptr, phaseMaskOf(ptr.getCellRef().getRefNum()));
        };
        // Finding 577: how fast our own body would leave the ground now (0: it cannot jump), and the
        // speed a friend's copy is to jump with (puppet.lua, from the pose of the friend's jump).
        api["jumpSpeed"] = []() -> float {
            const MWWorld::Ptr player = MWBase::Environment::get().getWorld()->getPlayerPtr();
            return player.isEmpty() ? 0.f : player.getClass().getJump(player);
        };
        api["setPuppetJump"] = [](const sol::object& obj, float speed) {
            if (obj.is<MWLua::Object>())
                setPuppetJump(obj.as<MWLua::Object>().id(), speed);
        };
        // OT3-1063 (finding 022), client: our own player id, for getPlayer() in the party table.
        api["setLocalPlayer"] = [](int playerId) { setLocalPlayer(playerId); };
        api["clearPuppets"] = []() { clearPuppets(); };
        // AVATAR REGISTRY (see puppets.hpp). The mirror image of the puppet one: on the SIM
        // PEER these are the bodies real players drive, and engine code that reacts to "the
        // player" needs to find them, because getPlayer() there is the peer's own idle dummy.
        api["setAvatarsPlaced"] = [](bool placed) { setAvatarsPlaced(placed); };
        api["setAvatar"] = [](const sol::object& obj, bool on) {
            if (!obj.is<MWLua::Object>())
                return;
            setAvatar(obj.as<MWLua::Object>().id(), on);
            // OT3-505: the live physics body learns it is (or is no longer) an avatar through
            // the phase refresh (PhysicsSystem::setPhaseMask); one added later reads the
            // registry (PhysicsSystem::addActor).
            const MWWorld::Ptr ptr = obj.as<MWLua::Object>().ptrOrEmpty();
            if (!ptr.isEmpty())
                MWBase::Environment::get().getWorld()->phaseTagChanged(
                    ptr, phaseMaskOf(ptr.getCellRef().getRefNum()));
            // Finding 1122: its magicka maximum is a player's, not an NPC's twice as large one.
            if (!ptr.isEmpty() && ptr.getClass().isActor())
                ptr.getClass().getCreatureStats(ptr).setPlayerBody(on);
        };
        // OT3-505: the server's rule ([rules] playerCollision, world pvp) for players' bodies (the
        // peer's avatars; finding 688: ours and our friends' on a client) blocking each other. true = they block (the default, as before).
        api["setPlayerCollision"] = [](bool on) { setPlayerCollision(on); };
        // OT3-105: the avatar's player is busy (menu/dialogue) -- peer AI starts no fight with it.
        // Finding 2430: `untilBlow`: also until that body strikes or casts at somebody; avatarStruck says that it has.
        api["setAvatarBusy"] = [](const sol::object& obj, bool busy, sol::optional<bool> untilBlow) {
            if (!obj.is<MWLua::Object>())
                return;
            setAvatarBusy(obj.as<MWLua::Object>().id(), busy, untilBlow.value_or(false));
        };
        api["avatarStruck"] = [](const sol::object& obj) {
            return obj.is<MWLua::Object>() && avatarStruck(obj.as<MWLua::Object>().id());
        };
        // Finding 2430: this player died and stands up again: whoever still fights them here is done with them (those that
        // saw them lie there are already, AiCombat). Before their fights are stopped.
        api["avatarFell"] = [](const sol::object& obj) {
            if (!deathEndsAggro() || !obj.is<MWLua::Object>())
                return;
            const MWWorld::Ptr body = obj.as<MWLua::Object>().ptrOrEmpty();
            if (body.isEmpty() || !body.isInCell() || !body.getClass().isActor())
                return;
            for (const MWWorld::Ptr& foe : MWBase::Environment::get().getMechanicsManager()->getActorsFighting(body))
                MWMechanics::noteFallen(foe, body);
        };
        // OT3-294: downed / revive-protected avatar -- harmful magic does not touch it.
        api["setAvatarUnharmed"] = [](const sol::object& obj, bool on) {
            if (!obj.is<MWLua::Object>())
                return;
            setAvatarUnharmed(obj.as<MWLua::Object>().id(), on);
        };
        // OT3-916: the owner stands out of the water -- this avatar does not drown (fallheal.lua).
        api["setAvatarDry"] = [](const sol::object& obj, bool on) {
            if (!obj.is<MWLua::Object>())
                return;
            setAvatarDry(obj.as<MWLua::Object>().id(), on);
        };
        // OT3-943: the owner's own water level for the cell this avatar stands in (avatars.lua,
        // from the server's AvatarWater); nil clears it. Keyed to the body's cell now: a body that
        // moves on reads its new cell's water again.
        api["setAvatarWater"] = [](const sol::object& obj, sol::optional<float> level) {
            if (!obj.is<MWLua::Object>())
                return;
            const MWWorld::Ptr ptr = obj.as<MWLua::Object>().ptr();
            if (ptr.isEmpty() || !ptr.isInCell())
            {
                setAvatarWater(obj.as<MWLua::Object>().id(), ESM::RefId(), std::nullopt);
                return;
            }
            std::optional<float> v;
            if (level)
                v = *level;
            setAvatarWater(obj.as<MWLua::Object>().id(), ptr.getCell()->getCell()->getId(), v);
        };
        // The owning player's bounty, mirrored onto their avatar so a guard has something real
        // to react to. Bounty is player-only in the engine's own API, which is why it lives in
        // the MP registry rather than on the avatar's NpcStats.
        api["setAvatarBounty"] = [](const sol::object& obj, int bounty) {
            if (!obj.is<MWLua::Object>())
                return;
            setAvatarBounty(obj.as<MWLua::Object>().id(), bounty);
        };
        // OT3-348: the owner's PCKnownWerewolf, so the peer's NPCs treat a found-out werewolf in
        // human form as one (combat.cpp isAggressive). Only for a known avatar.
        api["setAvatarKnownWerewolf"] = [](const sol::object& obj, bool on) {
            if (!obj.is<MWLua::Object>())
                return;
            setAvatarKnownWerewolf(obj.as<MWLua::Object>().id(), on);
        };
        // Finding 2501: this player's next change back from the wolf has no witnesses (world.lua MP_TimeOffset).
        api["quietWolfTurn"] = []() { announceQuietTurn(); };
        // Finding 620: the actors this avatar's character calmed from afar, { [record id] = fight };
        // replaces the list (nil or empty clears it). Only for a known avatar.
        api["setAvatarCalms"] = [](const sol::object& obj, const sol::optional<sol::table>& list) {
            if (!obj.is<MWLua::Object>())
                return;
            std::map<ESM::RefId, int> calms;
            if (list)
                for (const auto& [k, v] : *list)
                    if (k.is<std::string>() && v.is<double>())
                        calms[ESM::RefId::stringRefId(k.as<std::string>())]
                            = std::clamp(static_cast<int>(v.as<double>()), 0, 100);
            setAvatarCalms(obj.as<MWLua::Object>().id(), std::move(calms));
        };
        // Finding 2556: whom a quest has set on this avatar's player, a list of the originals; replaces the list (nil or empty
        // clears it). Only for a known avatar.
        api["setAvatarFoes"] = [](const sol::object& obj, const sol::optional<sol::table>& list) {
            if (!obj.is<MWLua::Object>())
                return;
            std::set<ESM::RefNum> foes;
            if (list)
                for (const auto& kv : *list)
                    if (kv.second.is<MWLua::Object>())
                        foes.insert(kv.second.as<MWLua::Object>().id());
            setAvatarFoes(obj.as<MWLua::Object>().id(), std::move(foes));
        };
        // Finding 596: the claws of the owner's werewolf form (nil = the game's own).
        api["setAvatarClawMult"] = [](const sol::object& obj, sol::optional<float> mult) {
            if (!obj.is<MWLua::Object>())
                return;
            setAvatarClawMult(obj.as<MWLua::Object>().id(), mult ? std::optional<float>(*mult) : std::nullopt);
        };
        api["clearAvatars"] = []() { clearAvatars(); };
        // The character this body belongs to (AvatarState `ck`): crime marks follow it.
        api["setAvatarKey"] = [](const sol::object& obj, std::string_view character) {
            if (!obj.is<MWLua::Object>())
                return;
            setAvatarKey(obj.as<MWLua::Object>().id(), std::string(character));
        };
        // Finding 916: the sizes the owner's engine rolled for what this body wears: a list of { slot, id, effect, size }
        // (empty: none). A body that wears one with another size puts it on again.
        api["setWornRolls"] = [luaManager = context.mLuaManager](const sol::object& obj, const sol::table& list) {
            if (!obj.is<MWLua::Object>())
                return;
            std::vector<WornRoll> rolls;
            for (std::size_t i = 1; i <= std::min<std::size_t>(list.size(), 160); ++i)
            {
                const sol::optional<sol::table> r = list[i];
                if (!r)
                    continue;
                const sol::optional<int> slot = (*r)["slot"], effect = (*r)["effect"];
                const sol::optional<std::string> id = (*r)["id"];
                const sol::optional<float> size = (*r)["size"];
                if (slot && effect && id && size)
                    rolls.push_back({ *slot, *id, *effect, *size });
            }
            const ESM::RefNum actor = obj.as<MWLua::Object>().id();
            const bool told = !rolls.empty();
            setWornRolls(actor, std::move(rolls));
            if (!told)
                return;
            luaManager->addAction(
                [actor] {
                    const MWWorld::Ptr ptr = MWBase::Environment::get().getWorldModel()->getPtr(actor);
                    if (!ptr.isEmpty() && ptr.getClass().isActor())
                        MWMechanics::applyWornRolls(ptr);
                },
                "MPApplyWornRolls");
        };
        // Finding 1131, client: the character played here, for the size of its diseases (steadyroll.hpp).
        api["setOwnCharacter"] = [](std::string_view character) { setOwnCharacter(std::string(character)); };
        // Finding 1525: the server's clock now in ms (net.lua, each pong), for the roll by which a sneaking player is seen.
        api["setServerClock"] = [](double ms) {
            if (std::isfinite(ms) && ms > 0 && ms < 1e15)
                setServerClock(ms);
        };
        // Finding 524: this avatar's character has opened a door that is locked or trapped here.
        api["noteDoorOpened"] = [](const sol::object& door, const sol::object& avatar) {
            if (!door.is<MWLua::Object>() || !avatar.is<MWLua::Object>())
                return;
            const MWWorld::Ptr ptr = door.as<MWLua::Object>().ptrOrEmpty();
            if (ptr.isEmpty())
                return;
            const MWWorld::CellRef& ref = ptr.getCellRef();
            noteDoorOpened(ref.getRefNum(), avatar.as<MWLua::Object>().id(), ref.isLocked() ? ref.getLockLevel() : 0);
        };
        // Finding 564: how this NPC feels about this avatar's character, over the shared value.
        api["setPersonalDisposition"] = [](const sol::object& npc, const sol::object& avatar, int modifier) {
            if (!npc.is<MWLua::Object>() || !avatar.is<MWLua::Object>())
                return;
            setPersonalDisposition(npc.as<MWLua::Object>().id(), avatar.as<MWLua::Object>().id(), modifier);
        };
        // Finding 983: this NPC's Flee toward this avatar's character alone.
        api["setAvatarDread"] = [](const sol::object& npc, const sol::object& avatar, int flee) {
            if (npc.is<MWLua::Object>() && avatar.is<MWLua::Object>())
                setAvatarDread(npc.as<MWLua::Object>().id(), avatar.as<MWLua::Object>().id(), flee);
        };
        // Finding 812 (viewhold.hpp): this ref stands as the server says; `own`: how it stands in the
        // character's own world. releaseView ends it and gives that value back (nil = it was not held).
        api["holdView"] = [](const sol::object& obj, bool own) {
            if (obj.is<MWLua::Object>())
                holdView(obj.as<MWLua::Object>().id(), own);
        };
        api["releaseView"] = [](const sol::object& obj) -> sol::optional<bool> {
            if (!obj.is<MWLua::Object>())
                return sol::nullopt;
            const std::optional<bool> own = releaseView(obj.as<MWLua::Object>().id());
            return own ? sol::optional<bool>(*own) : sol::nullopt;
        };
        // OT3-206: PHASE TAGS (see phases.hpp). The keys this ref is present in; an empty list
        // makes it a base ref again (present in every phase), which is every ref until the
        // server sends a cell with active overlays.
        api["setRefPhases"] = [](const sol::object& obj, const sol::table& keys) {
            if (!obj.is<MWLua::Object>())
                return;
            std::vector<std::string> list;
            for (const auto& kv : keys)
                if (kv.second.is<std::string>())
                    list.push_back(kv.second.as<std::string>());
            const PhaseMask mask = setRefPhases(obj.as<MWLua::Object>().id(), list);
            // OT3-207: the live collision object picks the new mask up now; one added later
            // reads it from the registry (PhysicsSystem::addObject/addActor).
            const MWWorld::Ptr ptr = obj.as<MWLua::Object>().ptrOrEmpty();
            if (!ptr.isEmpty())
                MWBase::Environment::get().getWorld()->phaseTagChanged(ptr, mask);
        };
        // Finding 2382: the next fall of this actor costs it nothing (sim peer; its leader's world, and the roof with it, went).
        api["forgiveFall"] = [](const sol::object& obj) {
            if (obj.is<MWLua::Object>())
                forgiveFall(obj.as<MWLua::Object>().id());
        };
        // Finding 518: where an actor placed beside `obj` has room (World::spotBeside), as x, y, z. For the
        // bodies the peer builds itself (global.lua mpQuestSpawn); nothing for a body that is not there.
        api["spotBeside"] = [](const sol::object& obj, int direction, float distance)
            -> std::tuple<sol::optional<float>, sol::optional<float>, sol::optional<float>> {
            const MWWorld::Ptr ptr = obj.is<MWLua::Object>() ? obj.as<MWLua::Object>().ptrOrEmpty() : MWWorld::Ptr();
            if (ptr.isEmpty() || !ptr.isInCell() || direction < 0 || direction > 3)
                return { sol::nullopt, sol::nullopt, sol::nullopt };
            const osg::Vec3f at = MWBase::Environment::get().getWorld()->spotBeside(ptr, direction, distance);
            return { at.x(), at.y(), at.z() };
        };
        // Findings 519, 520: WHAT CARRIES A BODY THE ENGINE MOVES -> is there anything below it (it stands,
        // or a ray straight down meets something), does it swim. Nothing for a body that is not simulated
        // now (out of every player's range, no collision): it does not fall. For the holder's checks:
        // types.Actor.isOnGround and isSwimming take a local object only, and no global script has rays.
        api["footing"] = [](const sol::object& obj) -> std::tuple<sol::optional<bool>, bool> {
            const MWWorld::Ptr ptr = obj.is<MWLua::Object>() ? obj.as<MWLua::Object>().ptrOrEmpty() : MWWorld::Ptr();
            MWBase::World* world = MWBase::Environment::get().getWorld();
            if (ptr.isEmpty() || !ptr.isInCell() || !ptr.getClass().isActor() || !world->isActorCollisionEnabled(ptr)
                || !MWMechanics::inSimProcessingRange(ptr))
                return { sol::nullopt, false };
            bool carried = world->isOnGround(ptr);
            if (!carried)
            {
                const osg::Vec3f from = ptr.getRefData().getPosition().asVec3() + osg::Vec3f(0.f, 0.f, 20.f);
                carried = world->getRayCasting()
                              ->castRay(from, from - osg::Vec3f(0.f, 0.f, 100000.f), { ptr }, {},
                                  MWPhysics::CollisionType_World | MWPhysics::CollisionType_Door
                                      | MWPhysics::CollisionType_HeightMap)
                              .mHit;
            }
            return { carried, world->isSwimming(ptr) };
        };
        // OT3-562 (phases.hpp setVariantOf): variants.lua registers a fork body with its original
        // and the player ids whose fight it is, so an explicit "X"-> read made for one of them
        // resolves to it (mwscript/ref.cpp). A non-object original forgets the body.
        api["setVariantOf"] = [](const sol::object& variant, const sol::object& original, sol::optional<sol::table> players) {
            if (!variant.is<MWLua::Object>())
                return;
            const ESM::RefNum body = variant.as<MWLua::Object>().id();
            if (!original.is<MWLua::Object>())
            {
                forgetVariant(body);
                return;
            }
            std::vector<int> list;
            if (players)
                for (const auto& kv : *players)
                    if (kv.second.get_type() == sol::type::number)
                        list.push_back(static_cast<int>(kv.second.as<double>()));
            setVariantOf(body, original.as<MWLua::Object>().id(), list);
        };
        api["refPhases"] = [](sol::this_state state, const sol::object& obj) {
            sol::table res(state, sol::create);
            if (!obj.is<MWLua::Object>())
                return res;
            int i = 1;
            for (const std::string& k : refPhases(obj.as<MWLua::Object>().id()))
                res[i++] = k;
            return res;
        };
        api["phasedRefCount"] = []() { return phasedRefCount(); };
        // Finding 2533: the most phase keys in use at one time since the last call, and how many bits there are for them.
        api["takePhaseMarks"] = []() -> std::tuple<int, int> {
            return { static_cast<int>(takeMostPhaseKeys()), PhaseMask::sBits };
        };
        // Backlog 145: the owner's faction ranks on their avatar, so an NPC's disposition toward
        // it (getDerivedDisposition with the avatar as "player") sees the same memberships the
        // owner's own engine does. Lua's joinFaction/setFactionRank are player-only. Entries
        // {{id, rank (1-based, as types.NPC.getFactionRank), reputation, expelled}, ...}.
        api["setAvatarFactions"] = [luaManager = context.mLuaManager](const sol::object& obj, const sol::table& list) {
            if (!obj.is<MWLua::Object>())
                return;
            MWWorld::Ptr ptr = obj.as<MWLua::Object>().ptrOrEmpty();
            if (ptr.isEmpty() || !ptr.getClass().isNpc())
                return;
            struct Entry { ESM::RefId mId; int mRank; int mRep; bool mExpelled; };
            std::vector<Entry> entries;
            for (size_t i = 1; i <= list.size(); ++i)
            {
                sol::optional<sol::table> e = list[i];
                sol::optional<std::string> id = e ? (*e).get<sol::optional<std::string>>("id") : sol::nullopt;
                if (!id)
                    continue;
                entries.push_back({ ESM::RefId::stringRefId(*id), (*e).get_or("rank", 1), (*e).get_or("reputation", 0),
                    (*e).get_or("expelled", false) });
            }
            luaManager->addAction(
                [ptr, entries = std::move(entries)] {
                    MWMechanics::NpcStats& stats = ptr.getClass().getNpcStats(ptr);
                    for (const Entry& e : entries)
                    {
                        if (!MWBase::Environment::get().getESMStore()->get<ESM::Faction>().search(e.mId))
                            continue;
                        if (!stats.isInFaction(e.mId))
                            stats.joinFaction(e.mId);
                        stats.setFactionRank(e.mId, std::max(0, e.mRank - 1));
                        stats.setFactionReputation(e.mId, e.mRep);
                        if (e.mExpelled)
                            stats.expell(e.mId, false);
                        else
                            stats.clearExpelled(e.mId);
                    }
                },
                "MPAvatarFactions");
        };
        // Backlog 140: paying a fine only calmed the owner's witnesses. The engine records the
        // paid crime id from Player.setCrimeLevel(0), which the peer never calls (avatar
        // bounties live in the registry above), so its guards kept pursuing. Same call the
        // owner's client makes; the peer's player is the reference the witness check in
        // actors.cpp compares against anyway.
        // With an avatar: THAT player's crimes are paid (witnesses of others' stay hostile).
        // Without: the shared mark, every crime so far (a party-wide fine; singleplayer).
        // A string: that CHARACTER's crimes (the server's CrimeCleared; marks follow the
        // character across bodies, puppets.hpp setAvatarKey).
        api["recordCrimePaid"] = [](sol::optional<sol::object> who) {
            if (who && who->is<std::string>())
            {
                recordCharacterCrimePaid(who->as<std::string>());
                return;
            }
            if (who && who->is<MWLua::Object>())
            {
                recordAvatarCrimePaid(who->as<MWLua::Object>().id());
                return;
            }
            MWBase::Environment::get().getWorld()->getPlayer().recordCrimeId();
        };
        // Finding 1866: a fight over a crime the thief's own page judged (theft, trespass, a pickpocket) is filed with
        // that player like one judged here, so their paid fine ends it on both sides (Actors::endFightWithSide).
        api["noteCrimeFight"] = [](const MWLua::Object& witness, const MWLua::Object& avatar, sol::optional<bool> seen) {
            if (!isAvatar(avatar.id()))
                return;
            addAvatarGrudge(witness.id(), avatar.id(), 0);
            // Finding 1868: and as a crime this one saw, like every crime judged here: killing them is murder (actorKilled),
            // and a private copy of them takes it over (forkFirstBlow). Only when the page said that this one saw it.
            if (!seen.value_or(false))
                return;
            const int id = MWBase::Environment::get().getWorld()->getPlayer().getNewCrimeId();
            noteCrimeOffender(id, avatar.id());
            noteWitnessCrime(witness.id(), avatar.id(), id, 0, 0);
        };
        // The player's Mark (backlog 155). NpcStats keeps just the cell id and the position,
        // which is what the doc carries: {cell=<serialized cell id, '' when none>, x, y, z}.
        // setMark takes the same id back (an interior name, '#x,y' for an exterior); a cell this
        // world lacks never resolves in Player::getMarkedPosition, so Recall does nothing, as vanilla.
        api["getMark"] = [](sol::this_state state) {
            sol::table res(state, sol::create);
            const MWWorld::Ptr player = MWMechanics::getPlayer();
            const MWMechanics::NpcStats& stats = player.getClass().getNpcStats(player);
            res["cell"] = stats.getMarkedCell().empty() ? std::string() : stats.getMarkedCell().serializeText();
            res["x"] = stats.getMarkedPosition().pos[0];
            res["y"] = stats.getMarkedPosition().pos[1];
            res["z"] = stats.getMarkedPosition().pos[2];
            // Finding 091: the facing too, or Recall after a relog faced north.
            res["rz"] = stats.getMarkedPosition().rot[2];
            return res;
        };
        api["setMark"] = [](std::string_view cell, float x, float y, float z, sol::optional<float> rz) {
            const MWWorld::Ptr player = MWMechanics::getPlayer();
            MWMechanics::NpcStats& stats = player.getClass().getNpcStats(player);
            if (cell.empty())
            {
                stats.clearMarkedPosition();
                return;
            }
            ESM::Position pos{};
            pos.pos[0] = x;
            pos.pos[1] = y;
            pos.pos[2] = z;
            pos.rot[2] = rz.value_or(0.f);
            stats.setMarkedPosition(ESM::RefId::deserializeText(cell), pos);
        };
        // OT3-1697: this player may soon be brought there (the party leader took a strider): have it read ahead.
        // `cell` is an interior's name, or '' for the exterior at x, y.
        api["prefetchPlace"] = [](std::string_view cell, float x, float y, float z) {
            MWWorld::WorldModel& model = *MWBase::Environment::get().getWorldModel();
            const MWWorld::CellStore* store = cell.empty()
                ? &model.getExterior(ESM::positionToExteriorCellLocation(x, y))
                : model.findCell(cell, false);
            if (store != nullptr)
                MWBase::Environment::get().getWorld()->prefetchDestination(
                    store->getCell()->getId(), osg::Vec3f(x, y, z), true);
        };
        // OT3-2220: a returning character is about to be put there: name it all to the page, urgently
        // (`cell` as above); arrived(): are its bytes here? Always, where no page streams the game files.
        api["prefetchArrival"] = [](std::string_view cell, float x, float y, float z) {
            MWWorld::WorldModel& model = *MWBase::Environment::get().getWorldModel();
            const MWWorld::CellStore* store = cell.empty()
                ? &model.getExterior(ESM::positionToExteriorCellLocation(x, y))
                : model.findCell(cell, false);
            if (store != nullptr)
                MWBase::Environment::get().getWorld()->prefetchArrival(store->getCell()->getId(), osg::Vec3f(x, y, z));
        };
        // Finding 2788: the teleport that follows is a login's way home, not a visit (mwworld/loginarrival.hpp).
        api["goesHome"] = [] {
            if (isClient())
                MWBase::Environment::get().getWorldScene()->announceLoginArrival();
        };
        api["arrived"] = [] {
#ifdef __EMSCRIPTEN__
            return EM_ASM_INT({ return Module.__omwArrived ? Module.__omwArrived() : 1; }) != 0;
#else
            return true;
#endif
        };
        // OT3-2279 (bodywait.lua): name the files of a player's body, or of new gear on it, to the page; bodyHere(key):
        // are they here? Always, where no page streams the game files.
        api["prefetchBody"] = [](const std::string& key, std::string_view look, const sol::table& worn) {
            std::vector<ESM::RefId> items;
            for (const auto& [_, v] : worn)
                if (v.is<std::string>())
                    items.push_back(ESM::RefId::deserializeText(v.as<std::string>()));
            MWBase::Environment::get().getWorld()->prefetchBodies({ ESM::RefId::deserializeText(look) }, items, key);
        };
        api["bodyHere"] = []([[maybe_unused]] const std::string& key) {
#ifdef __EMSCRIPTEN__
            // OT3-3712: and its meshes made of them, which asking does a few at a time.
            return MWBase::Environment::get().getWorld()->bodyMade(key);
#else
            return true;
#endif
        };
        // The skill books this character has read (OT3-16). NpcStats only, so every relog let
        // each book raise its skill again. usedIds hands out the set; markUsed puts one back.
        api["usedIds"] = [](sol::this_state state) {
            sol::table out(state, sol::create);
            const MWWorld::Ptr player = MWMechanics::getPlayer();
            int i = 1;
            for (const ESM::RefId& id : player.getClass().getNpcStats(player).getUsedIds())
                out[i++] = id.serializeText();
            return out;
        };
        api["markUsed"] = [](std::string_view id) {
            const MWWorld::Ptr player = MWMechanics::getPlayer();
            player.getClass().getNpcStats(player).flagAsUsed(ESM::RefId::deserializeText(id));
        };
        // Finding 411: replaces the whole set (an empty list clears the last character's on this
        // engine: a character switch in one tab kept it, and its books taught the new one nothing).
        api["setUsedIds"] = [](const sol::table& list) {
            const MWWorld::Ptr player = MWMechanics::getPlayer();
            MWMechanics::NpcStats& stats = player.getClass().getNpcStats(player);
            stats.clearUsedIds();
            for (const auto& [_, v] : list)
                if (v.is<std::string>())
                    stats.flagAsUsed(ESM::RefId::deserializeText(v.as<std::string>()));
        };
        // OT3-1596 (finding 132): the greater powers this character has used, and when (absolute
        // game hours on its own clock: day * 24 + hour), as a save game kept them. usedPowers
        // hands out {{id=, at=}, ...}; setUsedPowers replaces the whole set (an empty list clears
        // the last character's on this engine). An id the content lacks is skipped.
        api["usedPowers"] = [](sol::this_state state) {
            sol::table out(state, sol::create);
            const MWWorld::Ptr player = MWMechanics::getPlayer();
            int i = 1;
            for (const auto& [spell, at] : player.getClass().getCreatureStats(player).getSpells().getUsedPowerHours())
            {
                sol::table e(state, sol::create);
                e["id"] = spell->mId.serializeText();
                e["at"] = at;
                out[i++] = e;
            }
            return out;
        };
        api["setUsedPowers"] = [](const sol::table& list) {
            const auto& store = MWBase::Environment::get().getESMStore()->get<ESM::Spell>();
            std::vector<std::pair<const ESM::Spell*, double>> used;
            for (const auto& [_, v] : list)
            {
                if (!v.is<sol::table>())
                    continue;
                const sol::table e = v.as<sol::table>();
                const sol::optional<std::string> id = e["id"];
                const sol::optional<double> at = e["at"];
                if (!id || !at)
                    continue;
                if (const ESM::Spell* spell = store.search(ESM::RefId::deserializeText(*id)))
                    used.emplace_back(spell, *at);
            }
            const MWWorld::Ptr player = MWMechanics::getPlayer();
            player.getClass().getCreatureStats(player).getSpells().setUsedPowerHours(used);
        };
        // OT3-1598 (finding 134): the Corprus worsenings and the next one's time (absolute game hours
        // on the character's own clock), as a save game kept them. corprusState hands out
        // {worsenings=, next=} or nil (no applied Corprus disease); setCorprusState(w, next) puts
        // them back and returns false while there is none to put them on (the caller retries).
        api["corprusState"] = [](sol::this_state state) -> sol::object {
            const MWWorld::Ptr player = MWMechanics::getPlayer();
            int worsenings = 0;
            double next = 0;
            if (!player.getClass().getCreatureStats(player).getActiveSpells().getCorprusState(worsenings, next))
                return sol::make_object(state, sol::lua_nil);
            sol::table out(state, sol::create);
            out["worsenings"] = worsenings;
            out["next"] = next;
            return out;
        };
        api["setCorprusState"] = [](int worsenings, double next) -> bool {
            const MWWorld::Ptr player = MWMechanics::getPlayer();
            return player.getClass().getCreatureStats(player).getActiveSpells().setCorprusState(
                player, worsenings, next);
        };
        // Backlog 312: the shield sound of a block the avatar made on the peer since the last
        // call ('' = none). Drained with the avatar's stats report (global.lua avatarStatsTick).
        api["takeBlock"] = [](const sol::object& obj) -> std::string {
            if (!obj.is<MWLua::Object>())
                return {};
            const MWWorld::Ptr& ptr = obj.as<MWLua::Object>().ptrOrEmpty();
            if (ptr.isEmpty())
                return {};
            return takeBlockFor(ptr.getCellRef().getRefNum());
        };
        // Finding 1373: a spell fully resisted since the last call, by this avatar ('self'), by what it cast
        // at ('target') or 'both'; '' = none. Drained with the same report.
        api["takeResisted"] = [](const sol::object& obj) -> std::string {
            if (!obj.is<MWLua::Object>())
                return {};
            const MWWorld::Ptr& ptr = obj.as<MWLua::Object>().ptrOrEmpty();
            if (ptr.isEmpty())
                return {};
            return takeResistedFor(ptr.getCellRef().getRefNum());
        };
        // NPC voice lines (#227): DialogueManager::say(actor, topic) -- the "attack"/"flee"/
        // "hit" barks the engine plays from AiCombat and the death path, which a puppet with
        // its AI off never reaches. Queued like every other state-changing MP call.
        // OT3-880: `cut` stops the actor's current line INSIDE the queued action, right before the
        // say. Cutting from Lua when the call is made (OT3-842) was too early: a crime fight
        // claimed a frame before reaches the witness's local script after the global handlers
        // of the same update (LuaEvents::callEventHandlers: global batch, then local), and
        // _startAiCombat on an avatar -> startCombat says 'attack' at once, so the line started
        // between the check and this action and DialogueManager::say skipped 'thief'.
        api["say"] = [luaManager = context.mLuaManager](
                         const sol::object& obj, std::string_view topic, sol::optional<bool> cut) {
            if (!obj.is<MWLua::Object>())
                return;
            MWWorld::Ptr ptr = obj.as<MWLua::Object>().ptrOrEmpty();
            if (ptr.isEmpty() || !ptr.getClass().isActor())
                return;
            ESM::RefId id = ESM::RefId::stringRefId(topic);
            const bool cutFirst = cut.value_or(false);
            luaManager->addAction(
                [ptr, id, cutFirst] {
                    if (cutFirst)
                    {
                        MWBase::SoundManager* snd = MWBase::Environment::get().getSoundManager();
                        if (snd->sayActive(ptr))
                        {
                            snd->stopSay(ptr);
                            Log(Debug::Info) << "[mp] say " << id.toDebugString() << ": "
                                             << ptr.getCellRef().getRefId().toDebugString()
                                             << " was mid-line, cut for it";
                        }
                    }
                    if (!MWBase::Environment::get().getDialogueManager()->say(ptr, id) && cutFirst)
                        Log(Debug::Info) << "[mp] say " << id.toDebugString() << ": "
                                         << ptr.getCellRef().getRefId().toDebugString() << " said nothing";
                },
                "MPSay");
        };
        // The fall damage this engine measured but, the peer ruling the body, did not apply
        // (character.cpp). Taken once: the next call returns 0.
        api["takeFallDamage"] = []() -> float { return MWMP::takeFall(); };
        // OT3-622: what client scripts took off the local player's health (0) / fatigue (2) and
        // the engine withheld while the peer rules the body (statsextensions.cpp). Taken once.
        api["takeSelfScriptLoss"] = [](int index) -> float { return MWMP::takeSelfScriptLoss(index); };
        // OT3-1031: the part of it the engine also applied to the local bar (non-lethal health).
        api["takeSelfScriptLossShown"] = [](int index) -> float { return MWMP::takeSelfScriptLossShown(index); };
        // OT3-349: the latest script move of the local player since the last take (puppets.hpp
        // SelfScriptMove), or nil: {script=, cellKey=, x=, y=, z=}. player.lua drains it every frame.
        api["takeSelfScriptMove"] = [](sol::this_state state) -> sol::object {
            const MWMP::SelfScriptMove move = MWMP::takeSelfScriptMove();
            if (!move.mSet)
                return sol::nil;
            sol::table out(state, sol::create);
            out["script"] = move.mScript;
            out["cellKey"] = move.mCellKey;
            out["x"] = move.mPos[0];
            out["y"] = move.mPos[1];
            out["z"] = move.mPos[2];
            return out;
        };
        // Findings 025, 1881: the latest teleport of the local player by the engine since the last take, or nil:
        // {cellKey=, x=, y=, z=, carries=}. carries: false = Recall, an Intervention; true = a load door, a paid trip.
        // player.lua drains it.
        api["takeSelfTeleport"] = [](sol::this_state state) -> sol::object {
            const MWMP::SelfScriptMove move = MWMP::takeSelfTeleport();
            if (!move.mSet)
                return sol::nil;
            sol::table out(state, sol::create);
            out["carries"] = move.mCarries;
            out["light"] = move.mLight; // OT3-2696: an Intervention
            out["cellKey"] = move.mCellKey;
            out["x"] = move.mPos[0];
            out["y"] = move.mPos[1];
            out["z"] = move.mPos[2];
            return out;
        };
        // OT3-75: true once for an object a script's PlaceItem/PlaceAt* created.
        api["takeScriptPlaced"] = [](const sol::object& obj) -> bool {
            if (!obj.is<MWLua::Object>())
                return false;
            const MWWorld::Ptr& ptr = obj.as<MWLua::Object>().ptrOrEmpty();
            return !ptr.isEmpty() && MWMP::takeScriptPlaced(ptr.getCellRef().getRefNum());
        };
        // OT3-1063 (finding 158): the corpses this client disposed since the last call (GObjects).
        api["takeDisposed"] = [](sol::this_state state) {
            sol::table out(state, sol::create);
            int i = 1;
            for (const ESM::RefNum ref : MWMP::takeDisposed())
                out[i++] = MWLua::GObject(ref);
            return out;
        };
        // Finding 158: shows a disposed corpse again, as a local toggle (no "enable" note).
        api["undispose"] = [](const sol::object& obj) -> bool {
            if (!obj.is<MWLua::Object>())
                return false;
            const MWWorld::Ptr& ptr = obj.as<MWLua::Object>().ptrOrEmpty();
            if (ptr.isEmpty() || ptr.getRefData().isEnabled())
                return false;
            MWMP::PlacementScope muted;
            MWBase::Environment::get().getWorld()->enable(ptr);
            return true;
        };
        api["takeFallKnockdown"] = []() -> bool { return MWMP::takeFallKnockdown(); };
        // The peer lays an avatar down when its owner's fall knocked the owner down (hp.kd).
        api["setKnockedDown"] = [](const sol::object& obj) {
            if (!obj.is<MWLua::Object>())
                return;
            const MWWorld::Ptr& ptr = obj.as<MWLua::Object>().ptrOrEmpty();
            if (ptr.isEmpty() || !ptr.getClass().isActor())
                return;
            ptr.getClass().getCreatureStats(ptr).setKnockedDown(true);
        };
        // Finding 2062: a script told this actor to sneak, or no longer (ForceSneak, ClearForceSneak).
        api["setForceSneak"] = [](const sol::object& obj, bool on) {
            if (!obj.is<MWLua::Object>())
                return;
            const MWWorld::Ptr& ptr = obj.as<MWLua::Object>().ptrOrEmpty();
            if (ptr.isEmpty() || !ptr.getClass().isActor())
                return;
            ptr.getClass().getCreatureStats(ptr).setMovementFlag(MWMechanics::CreatureStats::Flag_ForceSneak, on);
        };
        // Finding 2680: the same for ForceRun.
        api["setForceRun"] = [](const sol::object& obj, bool on) {
            if (!obj.is<MWLua::Object>())
                return;
            const MWWorld::Ptr& ptr = obj.as<MWLua::Object>().ptrOrEmpty();
            if (ptr.isEmpty() || !ptr.getClass().isActor())
                return;
            ptr.getClass().getCreatureStats(ptr).setMovementFlag(MWMechanics::CreatureStats::Flag_ForceRun, on);
        };
        api["isForceSneaking"] = [](const sol::object& obj) -> bool {
            if (!obj.is<MWLua::Object>())
                return false;
            const MWWorld::Ptr& ptr = obj.as<MWLua::Object>().ptrOrEmpty();
            return !ptr.isEmpty() && ptr.getClass().isActor()
                && ptr.getClass().getCreatureStats(ptr).getMovementFlag(MWMechanics::CreatureStats::Flag_ForceSneak);
        };
        // Backlog 73: knockdown is not in the Lua stats API; the peer reports it with the avatar
        // bars so the owner stops driving a body that is lying on the floor.
        api["isKnockedDown"] = [](const sol::object& obj) -> bool {
            if (!obj.is<MWLua::Object>())
                return false;
            const MWWorld::Ptr& ptr = obj.as<MWLua::Object>().ptrOrEmpty();
            if (ptr.isEmpty() || !ptr.getClass().isActor())
                return false;
            // Hit recovery counts too (backlog 309): a staggered body cannot swing, so a use
            // tap consumed then was lost, and the owner walked while the avatar stood still.
            const MWMechanics::CreatureStats& stats = ptr.getClass().getCreatureStats(ptr);
            return stats.getKnockedDown() || stats.getHitRecovery();
        };
        // OT3-1063 finding 427: on the floor, WITHOUT hit recovery. Every damaging blow sets hit recovery
        // (npc.cpp onHit), and in the engine it never stops the feet (Npc::getMaxSpeed: paralysed, knocked
        // down or dead). Whether a player may walk, and whether a friend is drawn lying down, ask this one.
        api["isFloored"] = [](const sol::object& obj) -> bool {
            if (!obj.is<MWLua::Object>())
                return false;
            const MWWorld::Ptr& ptr = obj.as<MWLua::Object>().ptrOrEmpty();
            if (ptr.isEmpty() || !ptr.getClass().isActor())
                return false;
            return ptr.getClass().getCreatureStats(ptr).getKnockedDown();
        };
        // Backlog 288: an NPC/creature's attack is not in the Lua stats API either. The holder
        // samples this into bit 3 of the actor pose (the player's use bit), and puppets swing
        // on its edges. True from AiCombat's wind-up to its release, like a held mouse button.
        api["isAttacking"] = [](const sol::object& obj) -> bool {
            if (!obj.is<MWLua::Object>())
                return false;
            const MWWorld::Ptr& ptr = obj.as<MWLua::Object>().ptrOrEmpty();
            if (ptr.isEmpty() || !ptr.getClass().isActor())
                return false;
            return ptr.getClass().getCreatureStats(ptr).getAttackingOrSpell();
        };
        // Finding 570: which melee attack that is, as AiCombat chose it: 1 chop, 2 slash, 3 thrust, 0 none
        // of them. Bits 6-7 of the actor pose; every screen drew an NPC's slashes and thrusts as chops.
        api["attackKind"] = [](const sol::object& obj) -> int {
            if (!obj.is<MWLua::Object>())
                return 0;
            const MWWorld::Ptr& ptr = obj.as<MWLua::Object>().ptrOrEmpty();
            if (ptr.isEmpty() || !ptr.getClass().isActor())
                return 0;
            return attackKindOf(ptr.getClass().getCreatureStats(ptr));
        };
        // WHERE AN ATTACK IS in the body's own state machine (#161 s118: the avatar swung once --
        // fatigue 200 -> 191 -- and every later press did nothing while the use bit flowed).
        // "windup" | "busy" (release / follow / casting) | "ready" (weapon drawn, idle) | "none".
        api["upperBody"] = [](const sol::object& obj) -> std::string {
            if (!obj.is<MWLua::Object>())
                return "none";
            const MWWorld::Ptr& ptr = obj.as<MWLua::Object>().ptrOrEmpty();
            if (ptr.isEmpty() || !ptr.getClass().isActor())
                return "none";
            const auto mm = MWBase::Environment::get().getMechanicsManager();
            if (mm->isAttackPreparing(ptr))
                return "windup";
            if (mm->isAttackingOrSpell(ptr))
                return "busy";
            if (mm->isReadyToBlock(ptr))
                return "ready";
            return "none";
        };
        // 2026-10-26: after a respawn the avatar never swung (attacking=true body=ready at every
        // press). A swing starts only from WeaponEquipped with no hit state and no scripted
        // animation (character.cpp), so the probe prints the engine's own three.
        api["animState"] = [](const sol::object& obj) -> std::string {
            if (!obj.is<MWLua::Object>())
                return "none";
            const MWWorld::Ptr& ptr = obj.as<MWLua::Object>().ptrOrEmpty();
            if (ptr.isEmpty() || !ptr.getClass().isActor())
                return "none";
            return MWBase::Environment::get().getMechanicsManager()->animStateProbe(ptr);
        };
        // Backlog 230: TalkedToPc lives on CreatureStats, per engine, and no save carries it in
        // multiplayer -- every NPC greeted a returning player as a stranger. The player script
        // reads it off the NPCs around it, persists the set, and re-applies it on relog.
        api["talkedTo"] = [](const sol::object& obj) -> bool {
            if (!obj.is<MWLua::Object>())
                return false;
            const MWWorld::Ptr& ptr = obj.as<MWLua::Object>().ptrOrEmpty();
            if (ptr.isEmpty() || !ptr.getClass().isActor())
                return false;
            return ptr.getClass().getCreatureStats(ptr).hasTalkedToPlayer();
        };
        api["setTalkedTo"] = [luaManager = context.mLuaManager](const sol::object& obj, sol::optional<bool> talked) {
            if (!obj.is<MWLua::Object>())
                return;
            MWWorld::Ptr ptr = obj.as<MWLua::Object>().ptrOrEmpty();
            if (ptr.isEmpty() || !ptr.getClass().isActor())
                return;
            luaManager->addAction([ptr, on = talked.value_or(true)] { ptr.getClass().getCreatureStats(ptr).talkedToPlayer(on); },
                "MPSetTalkedTo");
        };
        // OT3-2641: the search of this body was refused (true) or answered (false); scripts/mp/objects.lua.
        api["setBodyNotOurs"] = [luaManager = context.mLuaManager](const sol::object& obj, bool notOurs) {
            if (!obj.is<MWLua::Object>())
                return;
            MWWorld::Ptr ptr = obj.as<MWLua::Object>().ptrOrEmpty();
            if (ptr.isEmpty() || !ptr.getClass().isActor())
                return;
            luaManager->addAction(
                [ptr, notOurs] {
                    MWMechanics::CreatureStats& stats = ptr.getClass().getCreatureStats(ptr);
                    const bool was = stats.isBodyNotOurs();
                    stats.setBodyNotOurs(notOurs);
                    if (was != stats.isBodyNotOurs()) // the window may be open on it
                        MWBase::Environment::get().getWindowManager()->inventoryUpdated(ptr);
                },
                "MPSetBodyNotOurs");
        };
        // OT3-1849 (finding 436): the choice menu `npc` still has open for this character
        // (scripts/mp/cutmenu.lua); without a topic, it has none.
        api["setOpenMenu"] = [](std::string_view npc, sol::optional<std::string> topic, sol::optional<std::string> info,
                                 sol::optional<std::string> quest, sol::optional<int> stage) {
            if (topic && info)
                openMenus()[openMenuKey(npc)] = OpenMenu{ *topic, *info, quest.value_or(""), stage.value_or(0) };
            else
                openMenus().erase(openMenuKey(npc));
        };
        // Finding 2668: what a goodbye said now would leave of the talk in this NPC's base disposition. Its base itself
        // also holds the passing part of a bribe, which the goodbye takes back.
        api["talkDisposition"] = [](const sol::object& obj) -> sol::optional<int> {
            if (!obj.is<MWLua::Object>())
                return sol::nullopt;
            const MWWorld::Ptr& ptr = obj.as<MWLua::Object>().ptrOrEmpty();
            if (ptr.isEmpty())
                return sol::nullopt;
            if (const std::optional<int> d = MWBase::Environment::get().getDialogueManager()->settledDisposition(ptr))
                return *d;
            return sol::nullopt;
        };
        // OT3-505: COMBAT MEMORY for the dialogue filters FriendHit / Attacked / Alarmed
        // (mwdialogue/filter.cpp). The flags live on CreatureStats of the engine that ran the
        // fight -- the sim peer -- while the dialogue runs on the talker's client, where they
        // were always 0/false. combatMemory reads them (the holder puts them on its
        // ActorDisposition beat), setCombatMemory writes them onto the client's puppet.
        // {fh = friendly hits (0..4), att = attacked, al = alarmed}.
        api["combatMemory"] = [](sol::this_state state, const sol::object& obj) {
            sol::table out(state, sol::create);
            if (!obj.is<MWLua::Object>())
                return out;
            const MWWorld::Ptr& ptr = obj.as<MWLua::Object>().ptrOrEmpty();
            if (ptr.isEmpty() || !ptr.getClass().isActor())
                return out;
            const MWMechanics::CreatureStats& stats = ptr.getClass().getCreatureStats(ptr);
            out["fh"] = std::min(stats.getFriendlyHits(), 4);
            out["att"] = stats.getAttacked();
            out["al"] = stats.isAlarmed();
            // OT3-1063 (finding 015): WHO the witness is alarmed ABOUT. Vanilla's Alarmed is about
            // the one player; here one guard pursuing A read Alarmed for every talker, and B,
            // wanted for nothing, got "You violated the law" and the jail-or-resist choice. The
            // player ids of the characters whose unpaid crimes it remembers (in the world now);
            // the talker's client reads Alarmed as "about me".
            sol::table about(state, sol::create);
            int n = 0;
            for (const int player : alarmedAboutPlayers(ptr))
                about[++n] = player;
            out["alp"] = about;
            return out;
        };
        // OT3-356: what the holder's copy is doing, for the GetCurrentAIPackage / GetTarget a
        // client's escort script polls on its puppet. aiState (holder): {pkg=AiPackageTypeId or
        // -1, target=record id (serialized)?, targetPlayer=avatar's player id?}. setPuppetAiState
        // (client): pkg and target ("" = none, "player" = our own player) onto a puppet.
        api["aiState"] = [](sol::this_state state, const sol::object& obj) -> sol::object {
            if (!obj.is<MWLua::Object>())
                return sol::nil;
            MWWorld::Ptr ptr = obj.as<MWLua::Object>().ptrOrEmpty();
            if (ptr.isEmpty() || !ptr.getClass().isActor())
                return sol::nil;
            sol::table out(state, sol::create);
            const MWMechanics::CreatureStats& stats = ptr.getClass().getCreatureStats(ptr);
            const RunningPackage running = runningPackageOf(ptr, stats);
            out["pkg"] = running.mType;
            if (running.mWithPlayer)
                out["with"] = true;
            if (running.mChasesPlayer > 0)
                out["chases"] = running.mChasesPlayer;
            if (running.mTargetPlayer > 0)
                out["targetPlayer"] = running.mTargetPlayer;
            else if (!running.mTarget.empty())
                out["target"] = running.mTarget.serializeText();
            return out;
        };
        // Finding 610: has anything the holder's change-only events say about this actor moved?
        // Three numbers: its bars as ActorStatsDynamic rounds them, its worn records and werewolf
        // form (ActorEquip), and what ActorDisposition carries (base disposition, Fight / Flee /
        // Alarm, combatMemory and aiState above). actors.lua broadcastCell read all of that into Lua
        // for every actor of every held cell every frame to find it unchanged. The last number is -1
        // for a body that is no NPC: it has no disposition, so that event never goes out for it.
        // A field added to one of those events must be added here (streamstamp.test.ts).
        api["actorStamp"] = [](const sol::object& obj) -> std::tuple<double, double, double> {
            if (!obj.is<MWLua::Object>())
                return { 0, 0, -1 };
            const MWWorld::Ptr& ptr = obj.as<MWLua::Object>().ptrOrEmpty();
            if (ptr.isEmpty() || !ptr.getClass().isActor())
                return { 0, 0, -1 };
            return streamStamps(ptr);
        };
        // Finding 618: WHAT THE ACTOR STREAM ASKS OF AN ACTOR EVERY FRAME, IN ONE CALL (actors.lua
        // readBody). One property at a time it was 26 crossings from Lua into the engine and more, for
        // every actor of every held cell. Each value is the one the single property gives (heldcost.lua), but
        // the walk speed of a person in the water, which is their walk there (finding 1972).
        // -> a number that stands for the object (nil: it is gone), where (0 no cell, 1 interior,
        //    2 exterior), grid x, grid y, count, x, y, z, yaw, pitch, walk speed, current speed, dead,
        //    stance, attacking or casting, attack kind, actorStamp's three, and where a creature is in its stride
        //    (OT3-3165, stride.hpp; -1: in none)
        api["streamBody"] = [](const sol::object& obj) -> StreamBody {
            StreamBody none{};
            if (!obj.is<MWLua::Object>())
                return none;
            const MWLua::Object& object = obj.as<MWLua::Object>();
            const MWWorld::Ptr& ptr = object.ptrOrEmpty();
            if (ptr.isEmpty() || !ptr.getClass().isActor())
                return none;
            const MWWorld::Class& cls = ptr.getClass();
            const MWMechanics::CreatureStats& stats = cls.getCreatureStats(ptr);
            const ESM::RefNum id = object.id();
            const double number = (static_cast<double>(id.mContentFile) + 16) * 4294967296.0 + id.mIndex;
            int where = 0;
            int gridX = 0;
            int gridY = 0;
            if (ptr.isInCell() && ptr.getCell() != &MWBase::Environment::get().getWorldModel()->getDraftCell())
            {
                where = ptr.getCell()->isExterior() ? 2 : 1;
                gridX = ptr.getCell()->getCell()->getGridX();
                gridY = ptr.getCell()->getCell()->getGridY();
            }
            const ESM::Position& pos = ptr.getRefData().getPosition();
            const osg::Vec3f angles = actorAnglesXZ(pos);
            const auto [bars, gear, mind] = streamStamps(ptr);
            float walk = cls.getWalkSpeed(ptr);
            if (cls.isNpc() && MWBase::Environment::get().getWorld()->isSwimming(ptr)) // finding 1972
                walk = walkInWater(cls.getMaxSpeed(ptr), walk, cls.getRunSpeed(ptr),
                    MWBase::Environment::get().getMechanicsManager()->isRunning(ptr));
            float stride = -1.f;
            if (const MWRender::Animation* anim
                = cls.isNpc() ? nullptr : MWBase::Environment::get().getWorld()->getAnimation(ptr))
            {
                const std::string_view group = anim->getActiveGroup(MWRender::BoneGroup_LowerBody);
                float phase = 0.f;
                float length = 0.f;
                if (const int gait = strideKind(group); gait >= 0 && anim->getLoopPhase(group, phase, length))
                    stride = static_cast<float>(gait) + std::min(phase, 0.999f);
            }
            return { number, where, gridX, gridY, ptr.getCellRef().getCount(), pos.pos[0], pos.pos[1], pos.pos[2],
                angles.z(), angles.x(), walk, cls.getCurrentSpeed(ptr), stats.isDead(),
                static_cast<int>(stats.getDrawState()), stats.getAttackingOrSpell(), attackKindOf(stats), bars, gear,
                mind, stride };
        };
        // Finding 712: mp.cellWatch(cell, own) -> a number that changes when anything objects.lua's
        // enablePoll reads there changes: the locks and traps of the cell's doors and containers, and
        // with `own` (the player's cell) which objects it holds and whether each is enabled. nil for a
        // cell not loaded: the poll reads that one itself. A field read there must be added here
        // (streamstamp.test.ts).
        api["cellWatch"] = [](const sol::object& cell, bool own) -> sol::optional<double> {
            if (!cell.is<MWLua::GCell>())
                return sol::nullopt;
            const MWWorld::CellStore* store = cell.as<MWLua::GCell>().mStore;
            if (store == nullptr || store->getState() != MWWorld::CellStore::State_Loaded)
                return sol::nullopt;
            StreamStamp stamp;
            store->forEachConst([&](const MWWorld::ConstPtr& ptr) {
                const bool lockable = ptr.getType() == ESM::REC_DOOR || ptr.getType() == ESM::REC_CONT;
                if (ptr.mRef->isDeleted() || (!own && !lockable))
                    return true;
                const MWWorld::CellRef& ref = ptr.getCellRef();
                const ESM::RefNum id = ref.getRefNum();
                stamp.add((static_cast<std::uint64_t>(static_cast<std::uint32_t>(id.mContentFile)) << 32) | id.mIndex);
                if (own)
                    stamp.add(ptr.getRefData().isEnabled() ? 1 : 0);
                if (!lockable)
                    return true;
                stamp.add(ref.isLocked() ? 1 : 0);
                stamp.add(static_cast<std::uint64_t>(static_cast<std::int64_t>(ref.getLockLevel())));
                stamp.add(ref.getTrap().empty() ? 0 : std::hash<ESM::RefId>{}(ref.getTrap()));
                return true;
            });
            return stamp.value();
        };
        // OT3-3590: mp.packWatch(actor, states) -> a number that changes when what the actor carries does:
        // which stacks, in their order, and how many of each; with `states` also what types.Item.itemData
        // reads of them (condition, a light's time left, enchantment charge, soul). The page looked through
        // the player's whole pack four times a second to find it unchanged. nil: ask the pack itself. A
        // field read there must be added here (streamstamp.test.ts).
        api["packWatch"] = [](const sol::object& obj, bool states) -> sol::optional<double> {
            if (!obj.is<MWLua::Object>())
                return sol::nullopt;
            const MWWorld::Ptr& ptr = obj.as<MWLua::Object>().ptrOrEmpty();
            if (ptr.isEmpty() || !ptr.getClass().isActor())
                return sol::nullopt;
            const auto bits = [](float value) {
                std::uint32_t out = 0;
                std::memcpy(&out, &value, sizeof(out));
                return static_cast<std::uint64_t>(out);
            };
            StreamStamp stamp;
            const MWWorld::ContainerStore& store = ptr.getClass().getContainerStore(ptr);
            for (MWWorld::ConstContainerStoreIterator it = store.cbegin(); it != store.cend(); ++it)
            {
                const MWWorld::CellRef& ref = it->getCellRef();
                const ESM::RefNum id = ref.getRefNum();
                stamp.add((static_cast<std::uint64_t>(static_cast<std::uint32_t>(id.mContentFile)) << 32) | id.mIndex);
                stamp.add(std::hash<ESM::RefId>{}(ref.getRefId()));
                stamp.add(static_cast<std::uint64_t>(static_cast<std::int64_t>(ref.getCount())));
                if (!states)
                    continue;
                // A light's time left lies in the same four bytes (esm3/cellref.hpp).
                stamp.add(static_cast<std::uint64_t>(static_cast<std::int64_t>(ref.getCharge())));
                stamp.add(bits(ref.getChargeIntRemainder()));
                stamp.add(bits(ref.getEnchantmentCharge()));
                stamp.add(ref.getSoul().empty() ? 0 : std::hash<ESM::RefId>{}(ref.getSoul()));
            }
            return stamp.value();
        };
        api["setPuppetAiState"] = [](const sol::object& obj, int package, std::string_view target,
                                       sol::optional<bool> withPlayer, sol::optional<bool> chases) {
            if (!obj.is<MWLua::Object>())
                return;
            // Parsed here, where a malformed id throws to the (pcall'd) Lua caller, so the
            // GetTarget opcode reading it back never does.
            ESM::RefId::deserializeText(target);
            setPuppetAiState(obj.as<MWLua::Object>().id(), package, std::string(target));
            setPuppetCompanion(obj.as<MWLua::Object>().id(), withPlayer.value_or(false)); // finding 1233
            setPuppetChasing(obj.as<MWLua::Object>().id(), chases.value_or(false)); // finding 1752
        };
        api["setCombatMemory"] = [luaManager = context.mLuaManager](const sol::object& obj, const sol::table& t) {
            if (!obj.is<MWLua::Object>())
                return;
            MWWorld::Ptr ptr = obj.as<MWLua::Object>().ptrOrEmpty();
            if (ptr.isEmpty() || !ptr.getClass().isActor())
                return;
            const int hits = std::clamp(t.get_or("fh", 0), 0, 4);
            const bool attacked = t.get_or("att", false);
            const bool alarmed = t.get_or("al", false);
            luaManager->addAction(
                [ptr, hits, attacked, alarmed] {
                    MWMechanics::CreatureStats& stats = ptr.getClass().getCreatureStats(ptr);
                    stats.resetFriendlyHits();
                    for (int i = 0; i < hits; ++i)
                        stats.friendlyHit();
                    stats.setAttacked(attacked);
                    stats.setAlarmed(alarmed);
                },
                "MPSetCombatMemory");
        };
        // Finding 2901: stands on one spot and does nothing else now.
        api["keepsSpot"] = [](const sol::object& obj) -> bool {
            return obj.is<MWLua::Object>() && keepsSpot(obj.as<MWLua::Object>().ptrOrEmpty());
        };
        // Finding 521: THE SPOT AN ACTOR WANDERS AROUND, as x, y, z (nothing: it does not wander, or has not
        // begun). The engine takes it from where the body stands at its first AI step; a save game keeps it,
        // and the holder's ActorSnapshot does too, or every start of the peer made the last pose the home.
        api["wanderHome"] = [](const sol::object& obj)
            -> std::tuple<sol::optional<float>, sol::optional<float>, sol::optional<float>> {
            const MWMechanics::AiWander* wander
                = obj.is<MWLua::Object>() ? wanderOf(obj.as<MWLua::Object>().ptrOrEmpty()) : nullptr;
            const std::optional<osg::Vec3f> home = wander ? wander->getHome() : std::nullopt;
            if (!home)
                return { sol::nullopt, sol::nullopt, sol::nullopt };
            return { home->x(), home->y(), home->z() };
        };
        api["setWanderHome"] = [luaManager = context.mLuaManager](const sol::object& obj, float x, float y, float z) {
            if (!obj.is<MWLua::Object>())
                return;
            luaManager->addAction(
                [object = obj.as<MWLua::Object>(), home = osg::Vec3f(x, y, z)] {
                    if (MWMechanics::AiWander* wander = wanderOf(object.ptrOrEmpty()))
                        wander->setHome(home);
                },
                "MPSetWanderHome");
        };
        // Finding 905: an NPC puts on the best of what it carries, as the engine does when the share window
        // hands it armour or takes the piece it wears (InventoryStore::add / remove). Queued like Lua's own
        // moveInto and remove, so what was moved a line earlier has landed.
        api["dressActor"] = [luaManager = context.mLuaManager](const sol::object& obj) {
            if (!obj.is<MWLua::Object>())
                return;
            luaManager->addAction(
                [object = obj.as<MWLua::Object>()] {
                    const MWWorld::Ptr ptr = object.ptrOrEmpty();
                    if (ptr.isEmpty() || !ptr.getClass().isNpc() || ptr == MWMechanics::getPlayer()
                        || ptr.getClass().getCreatureStats(ptr).isDead()
                        || ptr.getClass().getNpcStats(ptr).isWerewolf())
                        return;
                    ptr.getClass().getInventoryStore(ptr).autoEquip();
                },
                "MPDressActor");
        };
        // Backlog 221: the holder's "top AI package finished", written onto a client's puppet
        // (AI off, so nothing there would ever set it) for the mwscript GetAiPackageDone pollers.
        // Finding 1064: `package`: which one it was (its AiPackageTypeId), for GetCurrentAIPackage.
        api["setAiPackageDone"] = [luaManager = context.mLuaManager](const sol::object& obj, sol::optional<int> package) {
            if (!obj.is<MWLua::Object>())
                return;
            MWWorld::Ptr ptr = obj.as<MWLua::Object>().ptrOrEmpty();
            if (ptr.isEmpty() || !ptr.getClass().isActor())
                return;
            luaManager->addAction(
                [ptr, package = package.value_or(-1)] {
                    setPuppetDonePackage(ptr.getCellRef().getRefNum(), package);
                    ptr.getClass().getCreatureStats(ptr).getAiSequence().setPackageDone(true);
                },
                "MPAiDone");
        };
        // OT3-339: THE LOCAL PLAYER STRUCK A PUPPET whose script is CLIENT-class. The blow is
        // cancelled here (puppet.lua) and resolves on the peer, so Npc/Creature::onHit never ran
        // on this engine and the only copy of the script that runs (this one) never saw
        // OnPCHitMe or HitOnMe: the Heart of Lorkhan could not be destroyed, the writ bodyguards
        // never reacted. Set what onHit would have set for the player's blow: OnPCHitMe (any
        // swing) and, for a successful one, the last-hit object (the ammo, else the weapon).
        // Only for a client-class script: a world or both-class script runs on the peer, where
        // the avatar's real blow already sets both, and running it here too would fire twice.
        api["notePcHit"] = [luaManager = context.mLuaManager](
                               const sol::object& obj, sol::optional<std::string_view> hitObject, bool successful,
                               sol::optional<bool> landedOnly) {
            if (!isClient() || !obj.is<MWLua::Object>())
                return;
            MWWorld::Ptr ptr = obj.as<MWLua::Object>().ptrOrEmpty();
            if (ptr.isEmpty() || !ptr.isInCell() || !ptr.getClass().isActor()
                || !isPuppet(ptr.getCellRef().getRefNum()))
                return;
            const ESM::RefId script = ptr.getClass().getScript(ptr);
            if (script.empty() || scriptClassOf(script.getRefIdString()) != ScriptClass::Client)
                return;
            const ESM::RefId object
                = hitObject && !hitObject->empty() ? ESM::RefId::deserializeText(*hitObject) : ESM::RefId();
            // OT3-1167: landedOnly = the peer's verdict on a blow whose OnPCHitMe was set at the swing.
            const bool setPcHit = !landedOnly.value_or(false);
            luaManager->addAction(
                [ptr, script, object, successful, setPcHit] {
                    if (setPcHit)
                        ptr.getRefData().getLocals().setVarByInt(script, "onpchitme", 1);
                    if (successful && !object.empty())
                        ptr.getClass().getCreatureStats(ptr).setLastHitObject(object);
                },
                "MPNotePcHit");
        };
        // OT3-517: the projectile launches since the last call: on a client the local player's
        // (combat.lua sends each as CombatProjectile); on the sim peer its NPCs' and creatures', with
        // `actor` (finding 537: ActorProjectile). Singleplayer records none.
        // Returns {{kind=, id=, x=, y=, z=, dx=, dy=, dz=, speed=, actor=object?}, ...}.
        api["takeProjectileLaunches"] = [](sol::this_state state) {
            sol::table out(state, sol::create);
            int i = 1;
            for (const ProjectileLaunch& l : takeProjectileLaunches())
            {
                sol::table e(state, sol::create);
                e["kind"] = l.mKind;
                e["id"] = l.mId;
                e["x"] = l.mPos[0];
                e["y"] = l.mPos[1];
                e["z"] = l.mPos[2];
                e["dx"] = l.mDir[0];
                e["dy"] = l.mDir[1];
                e["dz"] = l.mDir[2];
                e["speed"] = l.mSpeed;
                if (l.mActor.isSet())
                    e["actor"] = MWLua::GObject(l.mActor);
                out[i++] = e;
            }
            return out;
        };
        // OT3-517: fly another player's shot (or, finding 537, an NPC's) from their puppet, for the
        // eye only. The projectile is COSMETIC (ProjectileManager): it never hits, inflicts, or wakes
        // OnPCHitMe, whatever it touches. Client only, puppets only; false = refused here.
        api["launchCosmeticProjectile"] = [luaManager = context.mLuaManager](const sol::object& obj,
                                              std::string_view kind, std::string_view id, float x, float y, float z,
                                              float dx, float dy, float dz, float speed) -> bool {
            if (!isClient() || !obj.is<MWLua::Object>() || id.empty() || id.size() > 64)
                return false;
            MWWorld::Ptr ptr = obj.as<MWLua::Object>().ptrOrEmpty();
            if (ptr.isEmpty() || !ptr.isInCell() || !ptr.getClass().isActor()
                || !(isPuppet(ptr.getCellRef().getRefNum()) || isPlayerPuppet(ptr.getCellRef().getRefNum())))
                return false;
            for (const float v : { x, y, z, dx, dy, dz, speed })
                if (!std::isfinite(v))
                    return false;
            const osg::Vec3f pos(x, y, z);
            osg::Vec3f dir(dx, dy, dz);
            if (speed < 0.f || speed > 10000.f || dir.length2() < 0.25f)
                return false;
            dir.normalize();
            const bool magic = kind == "magic";
            if (!magic && kind != "arrow" && kind != "bolt" && kind != "thrown")
                return false;
            const ESM::RefId ref = ESM::RefId::deserializeText(id);
            luaManager->addAction(
                [ptr, ref, pos, dir, speed, magic] {
                    MWBase::World* world = MWBase::Environment::get().getWorld();
                    if (magic)
                        world->launchCosmeticMagicBolt(ref, ptr, pos, dir);
                    else
                        world->launchCosmeticProjectile(ptr, ref, pos, dir, speed);
                },
                "MPCosmeticProjectile");
            return true;
        };
        // OT3-3667 (peer): what showed on a body here since the last call (bodyflash.hpp), any body's:
        // { { body = GObject, by = GObject or nil, k = flashWord or nil, drawn = bool, fx = { effect ids } }, ... }.
        api["takeBodyFlashes"] = [](sol::this_state state) {
            sol::table out(state, sol::create);
            int i = 1;
            for (const BodyFlash<ESM::RefNum>& f : takeBodyFlashes())
            {
                sol::table e(state, sol::create);
                sol::table fx(state, sol::create);
                int n = 1;
                for (const std::string& id : f.mEffects)
                    fx[n++] = id;
                e["body"] = MWLua::GObject(f.mBody);
                if (f.mCaster.isSet())
                    e["by"] = MWLua::GObject(f.mCaster);
                if (const char* word = flashWord(f.mKind))
                    e["k"] = word;
                e["drawn"] = f.mDrawn;
                e["fx"] = fx;
                out[i++] = e;
            }
            return out;
        };
        // OT3-3667 (page, FlashBook): has the light of this effect on this body still to be drawn? told = by the simulator's word.
        api["flashDue"] = [](const sol::object& obj, std::string_view effect, bool told) -> bool {
            return !obj.is<MWLua::Object>() || flashDue(obj.as<MWLua::Object>().id(), std::string(effect), told);
        };
        api["setStrikesTold"] = [](bool on) { setStrikesTold(on); };
        // The server's clock now in ms, as setServerClock keeps it; -1 = not known yet.
        api["serverClock"] = []() -> double { return static_cast<double>(serverClockMs()); };
        // Drain the harmful magic effects the engine declined to apply to THIS actor, so its
        // puppet script can forward them to whoever owns it. Per-object on purpose: the puppet
        // local script already has the object and already forwards melee the same way
        // (core.sendGlobalEvent 'mpCombatHit'), so this needs no RefNum-to-object lookup in Lua.
        // Returns an array of {effectId=string, spellId=string, magnitude=number, stat=0|1|2,
        // beneficial=bool, index=int (the record's effect index, -1 unknown), reflected=bool}
        // (stat: 0 health, 1 magicka, 2 fatigue).
        api["takeMagicHits"] = [](sol::this_state state, const sol::object& obj) {
            sol::table out(state, sol::create);
            if (!obj.is<MWLua::Object>())
                return out;
            int i = 1;
            for (const MagicHit& h : takeMagicHitsFor(obj.as<MWLua::Object>().id()))
            {
                sol::table e(state, sol::create);
                e["effectId"] = h.mEffectId;
                e["spellId"] = h.mSpellId;
                e["magnitude"] = h.mMagnitude;
                e["stat"] = h.mStat;
                e["beneficial"] = h.mBeneficial;
                e["index"] = h.mEffectIndex;
                e["reflected"] = h.mReflected;
                out[i++] = e;
            }
            return out;
        };
        // OT3-2038: WHAT A COPY READS AND WRITES EVERY FRAME, IN ONE CALL EACH. puppet.lua runs on every
        // NPC and creature of the cells in view. Read one property at a time (position, its x, y and z,
        // the rotation twice, the swim and levitate checks, the stance, eight controls) a copy crossed
        // from Lua into the engine 19 times a frame standing and 37 walking, and in the browser those
        // crossings were most of its cost. The values are the ones the single properties give.
        // -> x, y, z, yaw, pitch, flying (swims, or a levitate on it), stance, magic hits waiting, the frames
        // between an order and the body showing it (puppetmotion.hpp, finding 1405)
        api["puppetState"] = [](const MWLua::SelfObject& self) {
            const MWWorld::Ptr& ptr = self.ptr();
            const ESM::Position& pos = ptr.getRefData().getPosition();
            const MWMechanics::CreatureStats& stats = ptr.getClass().getCreatureStats(ptr);
            const osg::Vec3f angles = actorAnglesXZ(pos);
            const bool flying = MWBase::Environment::get().getWorld()->isSwimming(ptr)
                || stats.getMagicEffects().getOrDefault(ESM::MagicEffect::Levitate).getMagnitude() > 0;
            return std::make_tuple(pos.pos[0], pos.pos[1], pos.pos[2], angles.z(), angles.x(), flying,
                stats.getDrawState(), hasMagicHitsFor(self.id()), puppetClock().lagFrames());
        };
        // The same fields self.controls sets, once. pitch, run and sneak left out keep their value.
        // look (OT3-3331): the owner's own pitch, for a copy whose `pitchChange` is there to move it; none: they are one.
        // stride, strideRate (OT3-3165): where in its stride the creature is, and how many a second it makes.
        api["puppetControls"] = [](MWLua::SelfObject& self, float movement, float sideMovement, float yawChange,
                                    bool jump, sol::optional<float> pitchChange, sol::optional<bool> run,
                                    sol::optional<bool> sneak, sol::optional<float> look, sol::optional<float> stride,
                                    sol::optional<float> strideRate) {
            MWBase::LuaManager::ActorControls& controls = self.mControls;
            controls.mMovement = movement;
            controls.mSideMovement = sideMovement;
            controls.mYawChange = yawChange;
            controls.mJump = jump;
            // Finding 1785: an actor that was attacking by this page's own AI when it became a copy kept the attack: the
            // engine hands the flag back to the controls every frame (actors.cpp updateLuaControls).
            controls.mUse = MWMechanics::AttackType::NoAttack;
            if (pitchChange)
                controls.mPitchChange = *pitchChange;
            if (run)
                controls.mRun = *run;
            if (sneak)
                controls.mSneak = *sneak;
            controls.mChanged = true;
            setPuppetLook(self.id(), look ? std::optional<float>(*look) : std::nullopt);
            setPuppetStride(self.id(), stride ? std::optional<float>(*stride) : std::nullopt,
                strideRate ? std::optional<float>(*strideRate) : std::nullopt);
        };
        // Finding 1406: a pose passed on to its copy, there in this frame (LuaEvents::addLocalEventThisFrame).
        // For global scripts, and for a body whose puppet script is already on it. True: sent.
        api["sendPose"] = [events = context.mLuaEvents, serializer = context.mSerializer](
                              const MWLua::GObject& dest, const sol::table& pose) {
            events->addLocalEventThisFrame({ dest.id(), "MP_Pose", LuaUtil::serialize(pose, serializer) });
            return true;
        };
        // A copy that parked: does it still stand exactly there, with no magic hit waiting?
        api["puppetAtRest"] = [](const MWLua::SelfObject& self, float x, float y, float z) {
            const ESM::Position& pos = self.ptr().getRefData().getPosition();
            return pos.pos[0] == x && pos.pos[1] == y && pos.pos[2] == z && !hasMagicHitsFor(self.id());
        };
        // Finding 2061 (peer): the cues of a critical blow of `by` on `victim` (1 the words, 2 the sound), once; 0 = none.
        api["takeCriticalBlow"] = [](const sol::object& by, const sol::object& victim) -> int {
            if (!by.is<MWLua::Object>() || !victim.is<MWLua::Object>())
                return 0;
            return takeCriticalBlow(by.as<MWLua::Object>().id(), victim.as<MWLua::Object>().id());
        };
        // OT3-1063 finding 294: an avatar's arrows stuck in actors since the last call (peer):
        // { {victim = GObject, item = record id}, ... }.
        api["takeStuckArrows"] = [](sol::this_state state, const sol::object& obj) {
            sol::table out(state, sol::create);
            if (!obj.is<MWLua::Object>())
                return out;
            int i = 1;
            for (StuckArrow& a : takeStuckArrowsFor(obj.as<MWLua::Object>().id()))
            {
                sol::table e(state, sol::create);
                e["victim"] = MWLua::GObject(a.mVictim);
                e["item"] = a.mItem;
                out[i++] = e;
            }
            return out;
        };
        // Findings 2040, 2041 (peer): { { spell, instance, index = nil or effect index, magnitude }, ... } since the last call.
        api["takeAvatarMagic"] = [](sol::this_state state, const sol::object& obj) {
            sol::table out(state, sol::create);
            if (!obj.is<MWLua::Object>())
                return out;
            int i = 1;
            for (const MagicNews& n : takeAvatarMagic(obj.as<MWLua::Object>().id()))
            {
                sol::table e(state, sol::create);
                e["spell"] = n.mSpell;
                e["instance"] = n.mInstance;
                if (n.mIndex >= 0)
                {
                    e["index"] = n.mIndex;
                    e["magnitude"] = n.mMagnitude;
                }
                out[i++] = e;
            }
            return out;
        };
        // OT3-1063 finding 532: the avatar's on-strike enchantments that wait for their blow's fork
        // verdict (strikehold.hpp), since the last call: { { victim, item = record id, indexes, splash, indirect } }.
        api["takeHeldStrikes"] = [](sol::this_state state, const sol::object& obj) {
            sol::table out(state, sol::create);
            if (!obj.is<MWLua::Object>())
                return out;
            int i = 1;
            for (const HeldStrike& s : takeHeldStrikesFor(obj.as<MWLua::Object>().id()))
            {
                sol::table e(state, sol::create);
                sol::table indexes(state, sol::create);
                int n = 1;
                for (const int index : s.mIndexes)
                    indexes[n++] = index;
                e["victim"] = MWLua::GObject(s.mVictim);
                e["item"] = s.mItem;
                e["indexes"] = indexes;
                e["splash"] = s.mSplash;
                e["indirect"] = s.mIndirect;
                out[i++] = e;
            }
            return out;
        };
        // OT3-451: the actors an avatar murdered here since the last call (GObjects; peer).
        api["takeMurders"] = [](sol::this_state state, const sol::object& obj) {
            sol::table out(state, sol::create);
            if (!obj.is<MWLua::Object>())
                return out;
            int i = 1;
            for (const ESM::RefNum victim : takeMurdersFor(obj.as<MWLua::Object>().id()))
                out[i++] = MWLua::GObject(victim);
            return out;
        };
        // Finding 2660: who thinks less of this avatar since the last call, struck by it: { victim, change }.
        api["takeResentments"] = [](sol::this_state state, const sol::object& obj) {
            sol::table out(state, sol::create);
            if (!obj.is<MWLua::Object>())
                return out;
            int i = 1;
            for (const Resentment& r : takeResentmentsFor(obj.as<MWLua::Object>().id()))
            {
                sol::table e(state, sol::create);
                e["victim"] = MWLua::GObject(r.mVictim);
                e["change"] = r.mChange;
                out[i++] = e;
            }
            return out;
        };
        // OT3-451: a fork's variant is stood up for `avatar`'s withheld first blow (variants.lua
        // copyState, before its fight starts). When that blow was a crime (canCommitCrimeAgainst,
        // read on the still-unengaged variant), the player struck first: actorKilled then counts
        // the variant's death as a murder (puppets.hpp noteForkAssault). Peer only. No bounty
        // here: the assault's report stays as the fork has it.
        api["noteForkAssault"] = [](const sol::object& victim, const sol::object& attacker) -> bool {
            if (!isSimPeer() || !victim.is<MWLua::Object>() || !attacker.is<MWLua::Object>())
                return false;
            const MWWorld::Ptr v = victim.as<MWLua::Object>().ptrOrEmpty();
            const MWWorld::Ptr a = attacker.as<MWLua::Object>().ptrOrEmpty();
            if (v.isEmpty() || a.isEmpty() || !v.getClass().isActor() || !isAvatar(a.getCellRef().getRefNum()))
                return false;
            auto* mechanics
                = dynamic_cast<MWMechanics::MechanicsManager*>(&*MWBase::Environment::get().getMechanicsManager());
            if (mechanics == nullptr || !mechanics->canCommitCrimeAgainst(v, a))
                return false;
            noteForkAssault(v.getCellRef().getRefNum(), a.getCellRef().getRefNum());
            return true;
        };
        // OT3-540 / OT3-548: THE FORK'S FIRST BLOW, REPLAYED. The blow that forked the fight was
        // withheld on the original (forkrule.lua), so Npc::onHit never ran for it: no assault, no
        // OnPCHitMe, and no vanilla decision whether the victim fights back. variants.lua calls this
        // ONCE, on the first stand-up of a variant forked by `avatar`'s blow (the server's one-shot
        // row `blow`), before anything engages the copy. It does what Npc::onHit does for a blow
        // from a player the victim is not yet fighting, minus the damage (already in the copy's
        // starting health): the fork-assault note (OT3-451), setAttacked, then
        //   crime = true:  MechanicsManager::actorAttacked -- the assault crime (canCommitCrimeAgainst;
        //                  witnesses of the copy's phase only, crime-law F6; the victim reports it, an
        //                  Alarm >= 100 witness raises iCrimeAttack for the avatar's owner) and the
        //                  fight-back rule (a Fight 0 actor with an OnPCHitMe local does not fight);
        //   crime = false: the same fight-back rule without the report ([phases] forkAssaultCrime off);
        // then OnPCHitMe on the copy's script, the hit-attempt actors and the blow's causer (OT3-283).
        // Finding 1615: `original` = the shared actor, given when it was in a fight already as it was struck. The copy
        // stands up fighting nobody, so the blow looked like the player's assault, and the death like a murder. It
        // fights on whatever its script says, and its death is a murder only as in vanilla: it had seen a crime.
        // Finding 1616: `byCreature` = the blow was a summon's or a companion's: OnPCHitMe is not set.
        // -> true when the copy now fights the avatar. Peer only.
        api["forkFirstBlow"] = [](const sol::object& victim, const sol::object& attacker, const sol::object& crimeArg,
                                   const sol::object& original, const sol::object& byCreature) -> bool {
            if (!isSimPeer() || !victim.is<MWLua::Object>() || !attacker.is<MWLua::Object>())
                return false;
            const MWWorld::Ptr v = victim.as<MWLua::Object>().ptrOrEmpty();
            const MWWorld::Ptr a = attacker.as<MWLua::Object>().ptrOrEmpty();
            if (v.isEmpty() || a.isEmpty() || !v.getClass().isActor() || !isAvatar(a.getCellRef().getRefNum()))
                return false;
            auto* mechanics
                = dynamic_cast<MWMechanics::MechanicsManager*>(&*MWBase::Environment::get().getMechanicsManager());
            if (mechanics == nullptr)
                return false;
            MWMechanics::CreatureStats& stats = v.getClass().getCreatureStats(v);
            if (stats.isDead())
                return false;
            const ESM::RefNum vRef = v.getCellRef().getRefNum();
            const ESM::RefNum aRef = a.getCellRef().getRefNum();
            const bool fought = original.is<MWLua::Object>();
            const bool crime = !fought && (crimeArg.is<bool>() ? crimeArg.as<bool>() : true);
            const int sawCrime = fought ? witnessCrimeId(original.as<MWLua::Object>().id(), aRef) : -1;
            if (sawCrime != -1)
            {
                // Finding 1867: the copy saw what the original saw: the paid fine ends its fight too.
                noteWitnessCrime(vRef, aRef, sawCrime, 0, 0);
                addAvatarGrudge(vRef, aRef, avatarGrudge(original.as<MWLua::Object>().id(), aRef));
            }
            if (fought ? sawCrime != -1 : mechanics->canCommitCrimeAgainst(v, a))
                noteForkAssault(vRef, aRef);
            bool setOnPcHitMe = !(byCreature.is<bool>() && byCreature.as<bool>());
            if (!stats.getAiSequence().isInCombat(a))
            {
                stats.setAttacked(true);
                if (crime)
                    setOnPcHitMe = mechanics->actorAttacked(v, a);
                else if (!stats.getAiSequence().isInPursuit())
                {
                    const ESM::RefId& script = v.getClass().getScript(v);
                    const bool peaceful = !fought && !script.empty() && v.getRefData().getLocals().hasVar(script, "onpchitme")
                        && stats.getAiSetting(MWMechanics::AiSetting::Fight).getModified() == 0
                        && !isDoneWith(vRef, aRef); // finding 2430
                    if (!peaceful)
                        mechanics->startCombat(v, a, nullptr);
                }
            }
            noteAvatarHit(vRef, aRef);
            // OT3-1077: the replayed blow pulls its player into the copy's own threat table.
            MWMechanics::Threat::notePull(v, a);
            if (!stats.getHitAttemptActor().isSet())
                stats.setHitAttemptActor(aRef);
            MWMechanics::CreatureStats& aStats = a.getClass().getCreatureStats(a);
            if (!aStats.getHitAttemptActor().isSet())
                aStats.setHitAttemptActor(vRef);
            if (setOnPcHitMe)
            {
                const ESM::RefId& script = v.getClass().getScript(v);
                if (!script.empty())
                    v.getRefData().getLocals().setVarByInt(script, "onpchitme", 1);
            }
            if (const int hitter = avatarPlayer(aRef))
            {
                noteRefCause(vRef, CauseTrigger::Hit, hitter);
                noteRefCause(vRef, CauseTrigger::Death, hitter);
            }
            return stats.getAiSequence().isInCombat(a);
        };
        // The guards that reached a wanted avatar since the last call (AiPursue on the peer
        // records instead of opening a dialogue nobody is there to see). Global context only:
        // the caller is global.lua's avatar tick, and the objects come back as GObjects.
        api["takeArrests"] = [](sol::this_state state, const sol::object& obj) {
            sol::table out(state, sol::create);
            if (!obj.is<MWLua::Object>())
                return out;
            int i = 1;
            for (const ESM::RefNum guard : takeArrestsFor(obj.as<MWLua::Object>().id()))
                out[i++] = MWLua::GObject(guard);
            return out;
        };
        // Crimes an avatar committed here since the last call: {bounty=<increment>, kind=<string>}.
        api["takeCrimes"] = [](sol::this_state state, const sol::object& obj) {
            sol::table out(state, sol::create);
            if (!obj.is<MWLua::Object>())
                return out;
            int i = 1;
            for (const Crime& c : takeCrimesFor(obj.as<MWLua::Object>().id()))
            {
                sol::table e(state, sol::create);
                e["bounty"] = c.mBounty;
                e["kind"] = c.mKind;
                if (!c.mFaction.empty())
                    e["faction"] = c.mFaction;
                out[i++] = e;
            }
            return out;
        };
        // Client: whether the player's own Summon effects spawn a creature HERE (see puppets.hpp).
        // The actor that summoned this creature, or nil (mwmp/puppets.hpp noteSummon).
        api["summonerOf"] = [](sol::this_state state, const sol::object& obj) -> sol::object {
            if (!obj.is<MWLua::Object>())
                return sol::nil;
            const ESM::RefNum master = summonerOf(obj.as<MWLua::Object>().id());
            if (!master.isSet())
                return sol::nil;
            return sol::make_object(state, MWLua::GObject(master));
        };
        // Finding 1146: the player this creature serves, 0 = nobody (mwmp/puppets.hpp setServedPlayer): read on the
        // sim peer, written on a client.
        api["servedPlayer"] = [](const sol::object& obj) {
            return obj.is<MWLua::Object>() ? servedPlayer(obj.as<MWLua::Object>().id()) : 0;
        };
        api["setServedPlayer"] = [](const sol::object& obj, int player, sol::optional<bool> byCommand) {
            if (obj.is<MWLua::Object>() && !isSimPeer())
                setServedPlayer(obj.as<MWLua::Object>().id(), player, byCommand.value_or(false));
        };
        // OT3-3383: does it serve that player only because a Command holds it? Sim peer only.
        api["servedByCommand"] = [](const sol::object& obj) {
            return isSimPeer() && obj.is<MWLua::Object>() && servedByCommand(obj.as<MWLua::Object>().id());
        };
        // OT3-3383: mp.setUnshownMasters({ player ids }) (puppets.hpp); an empty table: everybody is shown.
        api["setUnshownMasters"] = [](const sol::table& ids) {
            std::vector<int> players;
            for (std::size_t i = 1; i <= ids.size(); ++i)
                players.push_back(ids.get_or(i, 0));
            if (!isSimPeer())
                setUnshownMasters(std::move(players));
        };
        // What player-gated scripts did on this engine since the last call (puppets.hpp
        // ScriptNote): an array of {kind='enable'|'spawn'|'position', ref=<GObject>, on=bool,
        // recordId, count, cellKey, cellName, x, y, z}. Global context: the objects come back
        // as GObjects, and a far-cell one may not resolve (obj:isValid() false) -- its id and
        // cellKey still travel, which is all the relay needs.
        // Finding 060 (puppets.hpp WindowPickup): the world items this player picked up with the
        // inventory or a container window open, since the last call: an array of {ref=<GObject>,
        // content=bool (a content-file ref, addressed by its refnum), recordId, count, cellKey}.
        api["takeWindowPickups"] = [](sol::this_state state) {
            sol::table out(state, sol::create);
            int i = 1;
            for (const WindowPickup& p : takeWindowPickups())
            {
                sol::table e(state, sol::create);
                if (p.mRef.isSet())
                    e["ref"] = MWLua::GObject(p.mRef);
                e["content"] = p.mRef.hasContentFile();
                e["recordId"] = p.mRecordId;
                e["count"] = p.mCount;
                e["cellKey"] = p.mCellKey;
                if (!p.mOwner.empty())
                {
                    e["owner"] = p.mOwner;
                    e["ownerFaction"] = p.mOwnerFaction;
                }
                out[i++] = e;
            }
            return out;
        };
        api["takeScriptNotes"] = [](sol::this_state state) {
            sol::table out(state, sol::create);
            int i = 1;
            for (const ScriptNote& n : takeScriptNotes())
            {
                sol::table e(state, sol::create);
                e["kind"] = n.mKind;
                if (n.mRef.isSet())
                    e["ref"] = MWLua::GObject(n.mRef);
                e["on"] = n.mOn;
                if (!n.mRecordId.empty())
                    e["recordId"] = n.mRecordId;
                e["count"] = n.mCount;
                e["cellKey"] = n.mCellKey;
                e["cellName"] = n.mCellName;
                e["x"] = n.mPos[0];
                e["y"] = n.mPos[1];
                e["z"] = n.mPos[2];
                if (n.mHasRot)
                    e["rotZ"] = n.mRotZ;
                if (!n.mRegion.empty())
                    e["region"] = n.mRegion;
                if (n.mKind == "modregion")
                {
                    sol::table chances(state, sol::create);
                    for (std::size_t c = 0; c < n.mChances.size(); ++c)
                        chances[c + 1] = static_cast<int>(n.mChances[c]);
                    e["chances"] = chances;
                }
                if (n.mWeather >= 0)
                    e["weather"] = n.mWeather;
                // OT3-286 (puppets.hpp ScriptNote): effect args and the executing script.
                if (!n.mDestCellKey.empty())
                    e["destCellKey"] = n.mDestCellKey;
                if (!n.mTarget.empty())
                    e["target"] = n.mTarget;
                if (n.mKind == "lock" || n.mKind == "unlock" || n.mKind == "ai") // ai: a wander's range (OT3-291)
                    e["level"] = n.mLevel;
                if (n.mRun) // ai: a running walk (finding 2680)
                    e["run"] = true;
                if (n.mOrder) // OT3-291: not applied here; the peer must (ordersPuppet)
                    e["order"] = true;
                if (n.mKind == "stat" || n.mKind == "ai") // ai: a follow / escort / wander's duration
                    e["value"] = n.mValue;
                if (n.mKind == "disposition") // OT3-451: set | mod (recordId), its value, the value before
                {
                    e["value"] = n.mValue;
                    e["before"] = n.mLevel;
                }
                // OT3-307 (puppets.hpp ScriptNote): a world script's sound and pose on the peer.
                if (n.mKind.rfind("sound", 0) == 0)
                {
                    e["value"] = n.mValue;
                    e["pitch"] = n.mPitch;
                }
                if (n.mKind == "pose")
                {
                    e["rotX"] = n.mRotX;
                    e["rotY"] = n.mRotY;
                }
                if (!n.mScript.empty())
                    e["script"] = n.mScript;
                if (n.mBy > 0) // OT3-283: the causing player (sim peer)
                    e["by"] = n.mBy;
                if (n.mHeld) // finding 812: the ref itself did not change here
                    e["held"] = true;
                out[i++] = e;
            }
            return out;
        };
        // Backlog 219: the global scripts running here (Sleepers, VampireCheck, MoveMehra...),
        // and a way to start one. Vanilla Lua exposes neither: getGlobalScript needs a name and
        // nothing starts a script. Persisted on the campaign so a relog keeps them running.
        // OT3-83: apply a relayed ModRegion (endgame blight) WITHOUT noting it again -- the
        // opcode notes, this does not, so a relay never echoes back to the server.
        // OT3-1096: the drawn sky runs this many hours behind the character's clock (the world's
        // hour while the character's own rests have moved their clock on). See
        // DateTimeManager::getSkyTimeStamp. skyHour is what the sky shows (scenario evidence).
        api["setSkyLagHours"] = [](double hours) {
            MWBase::Environment::get().getWorld()->getTimeManager()->setSkyLagHours(hours);
        };
        // Finding 1291: the weather regions this engine rolls itself (mwmp/puppets.hpp setRolledRegions).
        api["setRolledRegions"] = [](sol::table regions) {
            std::vector<ESM::RefId> v;
            for (std::size_t i = 1; i <= regions.size(); ++i)
                if (const sol::optional<std::string> r = regions[i])
                    v.push_back(ESM::RefId::stringRefId(*r));
            MWMP::setRolledRegions(std::move(v));
        };
        api["skyLagHours"] = []() { return MWBase::Environment::get().getWorld()->getTimeManager()->getSkyLagHours(); };
        api["skyHour"] = []() {
            return static_cast<double>(MWBase::Environment::get().getWorld()->getTimeManager()->getSkyTimeStamp().getHour());
        };
        api["modRegion"] = [](std::string_view region, sol::table chances) {
            std::vector<uint8_t> v;
            for (std::size_t i = 1; i <= chances.size() && i <= 10; ++i)
                v.push_back(static_cast<uint8_t>(std::clamp(chances.get_or(i, 0), 0, 100)));
            MWBase::Environment::get().getWorld()->modRegion(ESM::RefId::stringRefId(region), v);
        };
        // OT3-95: the script-class table (scripts/mp/scriptclasses.lua). `classes` maps a class
        // name ('world' | 'client' | 'both') to an array of script ids. Replaces the table.
        api["setScriptClasses"] = [](sol::table classes) {
            clearScriptClasses();
            const std::pair<const char*, ScriptClass> names[]
                = { { "world", ScriptClass::World }, { "client", ScriptClass::Client }, { "both", ScriptClass::Both } };
            for (const auto& [name, cls] : names)
            {
                sol::optional<sol::table> ids = classes[name];
                if (!ids)
                    continue;
                for (std::size_t i = 1; i <= ids->size(); ++i)
                {
                    sol::optional<std::string> id = (*ids)[i];
                    if (id && !id->empty())
                        setScriptClass(*id, cls);
                }
            }
        };
        // OT3-290: ScriptClasses `worldOnActivate` -- the world scripts that read OnActivate,
        // whose activations a client forwards (mwlua/worldbindings.cpp). Call after
        // setScriptClasses, which clears it.
        api["setScriptsUsingOnActivate"] = [](sol::table ids) {
            for (std::size_t i = 1; i <= ids.size(); ++i)
            {
                sol::optional<std::string> id = ids[i];
                if (id && !id->empty())
                    setScriptUsesOnActivate(*id);
            }
        };
        // OT3-607: ScriptClasses `selfGates` -- the scripts whose implicit Enable / Disable the sim
        // peer skips (puppets.hpp setScriptGatesSelf). Call after setScriptClasses, which clears it.
        api["setScriptsGatingSelf"] = [](sol::table ids) {
            for (std::size_t i = 1; i <= ids.size(); ++i)
            {
                sol::optional<std::string> id = ids[i];
                if (id && !id->empty())
                    setScriptGatesSelf(*id);
            }
        };
        // OT3-665: ScriptClasses `refGates` -- "script|target" pairs whose explicit Enable / Disable
        // the sim peer skips (puppets.hpp setScriptGatesRef). Call after setScriptClasses.
        api["setScriptsGatingRefs"] = [](sol::table pairs) {
            for (std::size_t i = 1; i <= pairs.size(); ++i)
            {
                sol::optional<std::string> pair = pairs[i];
                if (pair && !pair->empty())
                    setScriptGatesRef(*pair);
            }
        };
        // OT3-290: the activating player's half of a default action a world script asked for on
        // the peer (ScriptDefaultActivate): the standard activation, run here directly, so it is
        // NOT forwarded again (the forward lives in _runStandardActivationAction) and does not
        // re-buffer OnActivate (the script that wanted it ran on the peer).
        api["runDefaultActivation"] = [luaManager = context.mLuaManager](const MWLua::GObject& object) {
            luaManager->addAction(
                [object] {
                    const MWWorld::Ptr& ptr = object.ptr();
                    MWWorld::Ptr player = MWBase::Environment::get().getWorld()->getPlayerPtr();
                    ptr.getClass().activate(ptr, player)->execute(player);
                },
                "mpRunDefaultActivation");
        };
        api["takeUnclassifiedScripts"] = [](sol::this_state state) {
            sol::table out(state, sol::create);
            int i = 1;
            for (std::string& id : takeUnclassifiedScripts())
                out[i++] = std::move(id);
            return out;
        };
        // OT3-451 (mwscript #13): the sim peer's causer-less script runs since the last take,
        // { [script id] = runs } (quests.lua reportScriptRuns -> PeerScriptRuns).
        api["takeScriptRuns"] = [](sol::this_state state) {
            sol::table out(state, sol::create);
            for (auto& [id, n] : takeScriptRuns())
                out[id] = n;
            return out;
        };
        // OT3-95: the holder's half of a forwarded activation of a world-script object. Buffers
        // OnActivate for its script exactly as a local activation would (RefData::activate); an
        // object whose script never asked for OnActivate gets the standard action instead.
        // OT3-283: `by` is the activating player's server id. The object's script consumes the
        // activation when it reads OnActivate (a later frame); the cause waits on the ref until
        // then (noteRefCause Activate) and is current for the rest of that run, no longer.
        api["activateForScript"] = [luaManager = context.mLuaManager](
                                       const MWLua::GObject& object, sol::optional<int> by) {
            const int causer = by.value_or(0);
            luaManager->addAction(
                [object, causer] {
                    const MWWorld::Ptr& ptr = object.ptr();
                    if (!ptr.getRefData().activate())
                    {
                        // OnActivate is now set; the script runs it next frame
                        noteRefCause(ptr.getCellRef().getRefNum(), CauseTrigger::Activate, causer);
                        return;
                    }
                    // OT3-290: the script did not take the activation, so it gets the default
                    // action -- but for the ACTIVATING player, on their client, never for this
                    // peer's own player (a dialogue, loot window or book pickup nobody sees, a
                    // door that teleports the peer). Noted with the causer; the server has that
                    // player's client run it (ScriptDefaultActivate).
                    ScriptRunScope scope("@activate", causer);
                    if (ptr.isInCell())
                        recordScriptNote(effectNote("defaultactivate", ptr));
                },
                "mpActivateForScript");
        };
        // OT3-2151 (finding 784): every loose item with a running script lets go of the click its script
        // holds (RefData Flag_SuppressActivate). A script that still asks OnActivate holds it again on
        // its next run; one that stopped asking leaves the item to the standard pick-up (quests.lua).
        // Finding 785: and a door, a chest or a body, when its script reads one of `quests` (lower case),
        // the ones that just moved (heldclick.hpp).
        api["releaseItemActivations"] = [luaManager = context.mLuaManager](const sol::optional<sol::table>& quests) {
            std::vector<std::string> moved;
            if (quests)
                for (std::size_t i = 1; i <= quests->size(); ++i)
                    if (const sol::optional<std::string> quest = quests->get<sol::optional<std::string>>(i))
                        moved.push_back(*quest);
            luaManager->addAction(
                [moved = std::move(moved)] {
                    const auto& texts = MWBase::Environment::get().getESMStore()->get<ESM::Script>();
                    MWWorld::LocalScripts& scripts = MWBase::Environment::get().getWorld()->getLocalScripts();
                    std::pair<ESM::RefId, MWWorld::Ptr> script;
                    scripts.startIteration();
                    while (scripts.getNext(script))
                    {
                        if (!script.second.isInCell() || !script.second.getRefData().holdsActivation())
                            continue;
                        const ESM::Script* record = moved.empty() ? nullptr : texts.search(script.first);
                        if (script.second.getClass().isItem(script.second)
                            || (record != nullptr && namesQuest(record->mScriptText, moved)))
                            script.second.getRefData().releaseActivation();
                    }
                },
                "mpReleaseItemActivations");
        };
#ifdef OMW_TEST_HOOKS
        // OT3-278 (test builds only; release builds compile this out like engine.cpp's omw_debug_*
        // exports): mp.testRunResult(obj, line) runs ONE MWScript line with `obj` as the implicit
        // ref, the same way a dialogue result with `obj` as the speaker runs (DialogueManager::
        // executeScript: obj's locals, the "@dialogue:<record>" script scope), so AddItem /
        // RemoveItem / Lock / Unlock record their real ScriptEffect notes (the mwscript: hook, s209).
        // OT3-1578: an optional third argument names the script the line runs as (see
        // DialogueManager::testRunResult): mwscriptas:<script>:<record>:<line>.
        // OT3-1629 (test builds only, s1567): the open loot window's Dispose of Corpse button, through
        // its own click handler (ContainerWindow::onDisposeCorpseButtonClicked: take all, then the MP
        // disable-and-mark of finding 158). Queued like a click; a no-op unless a corpse's window is up.
        api["testDisposeCorpse"] = [luaManager = context.mLuaManager]() {
            luaManager->addAction(
                [] {
                    MWBase::WindowManager* base = &*MWBase::Environment::get().getWindowManager();
                    if (base->getMode() != MWGui::GM_Container)
                        return;
                    for (MWGui::WindowBase* w : base->getGuiModeWindows(MWGui::GM_Container))
                    {
                        auto* cw = dynamic_cast<MWGui::ContainerWindow*>(w);
                        if (cw != nullptr && cw->testCanDispose())
                        {
                            cw->testDisposeCorpse();
                            return;
                        }
                    }
                },
                "mpTestDisposeCorpse");
        };
        // OT3-1538 (test builds only, s1545): what draws an actor see-through, read where the
        // renderer reads it: the Invisibility modifier and Chameleon magnitude in its MagicEffects
        // (CharacterController::setVisibility) and the alpha its Animation was last given.
        // "inv,cham,alpha"; alpha -1 when the actor has no animation, -2 when it is not drawn at all.
        api["testActorFade"] = [](const MWLua::GObject& object) -> std::string {
            const MWWorld::Ptr ptr = object.ptr();
            if (ptr.isEmpty() || !ptr.getClass().isActor())
                return "";
            const auto& fx = ptr.getClass().getCreatureStats(ptr).getMagicEffects();
            const float inv = fx.getOrDefault(ESM::MagicEffect::Invisibility).getModifier();
            const float cham = fx.getOrDefault(ESM::MagicEffect::Chameleon).getMagnitude();
            const MWRender::Animation* anim = MWBase::Environment::get().getWorld()->getAnimation(ptr);
            const osg::Node* base = ptr.getRefData().getBaseNode(); // OT3-3383 (s2368): there, and left out of the picture
            const float alpha = base && base->getNodeMask() == 0 ? -2.f : anim ? anim->getAlpha() : -1.f;
            return std::to_string(inv) + "," + std::to_string(cham) + "," + std::to_string(alpha);
        };
        // OT3-2475 (test builds only, s2140): the old and the new look of a ghost in one boot.
        api["testCleanGhosts"] = [](bool on) { Settings::shaders().mCleanGhosts.set(on); };
        api["testRunResult"] = [luaManager = context.mLuaManager](const MWLua::GObject& object, std::string_view line,
                                   sol::optional<std::string_view> as) {
            std::string script(line);
            std::string scope(as.value_or(std::string_view{}));
            luaManager->addAction(
                [object, script, scope] {
                    auto* dm = static_cast<MWDialogue::DialogueManager*>(
                        &*MWBase::Environment::get().getDialogueManager());
                    dm->testRunResult(script, object.ptr(), scope);
                    // OT3-356 (s862): `Set <global> to <expr>` read lines (_mwread.mjs) left the scratch
                    // global at its sentinel with no error anywhere, and nothing said whether this
                    // queued action ran or what it wrote. Say both: the line ran, and the global's
                    // value in the engine right after it (the page's mirror is a Lua cache).
                    const std::string_view line(script);
                    if (line.size() > 4 && Misc::StringUtils::ciStartsWith(line, "set "))
                    {
                        const std::string_view rest = line.substr(4);
                        const std::string name(rest.substr(0, rest.find(' ')));
                        // OT3-810: never read the value while a Log is open. Log holds debuglog's
                        // non-recursive lock for its whole lifetime, and getGlobalFloat on a name
                        // that is no global (a script local, "Strong_Build1_H.daysPassed" in s427)
                        // creates it and logs a warning: the same lock, the same thread, a deadlock
                        // of the main loop. Ask the type first (it creates nothing) and read the
                        // value into a local before logging.
                        const auto world = MWBase::Environment::get().getWorld(); // Misc::NotNullPtr
                        if (name.find('.') == std::string::npos && world->getGlobalVariableType(name) != ' ')
                        {
                            const float value = world->getGlobalFloat(name);
                            Log(Debug::Info) << "[mp] mpTestRunResult: ran; " << name << " = " << value
                                             << " in the engine after the line";
                        }
                        else
                            Log(Debug::Info) << "[mp] mpTestRunResult: ran; " << name << " is no global here";
                    }
                    else
                        Log(Debug::Info) << "[mp] mpTestRunResult: ran";
                },
                "mpTestRunResult");
        };
        // OT3-404 (test builds only): mp.testDialogue(op, arg, n) queues ONE step of a conversation
        // or a service for the main thread (testDialogueRun above): "sync", "select" <topic id>,
        // "service" <the row's caption>, "choice" <n = the choice's value>, "bye", "buy" / "sell"
        // <item record id> <n>, "offer", "travel" <cell name, or "" and n = the nth row>, "train"
        // <skill name>, "msgbox" <n = the script message box's button, 0 = the first> (OT3-626), "take" (the open scroll's or book's Take button, OT3-619), "spellmake" <effect|name> <magnitude>, "spellbuy" <spell id> (finding 220) and "enchant" <item|gem|effect|name> <magnitude> (fill the window and Buy, OT3-1063). mp.testDialogueState() is what the step answered and what the windows
        // offer after it (seq counts the steps run).
        api["testDialogue"] = [luaManager = context.mLuaManager](std::string_view op, std::string_view arg, int n) {
            std::string what(op);
            std::string text(arg);
            luaManager->addAction([what, text, n] { testDialogueRun(what, text, n); }, "mpTestDialogue");
        };
        api["testDialogueState"] = [](sol::this_state state) {
            const TestDialogueState& s = sTestDialogue;
            sol::table out(state, sol::create);
            out["seq"] = s.mSeq;
            out["op"] = s.mOp;
            out["result"] = s.mResult;
            out["dialogue"] = s.mDialogue;
            out["barter"] = s.mBarter;
            out["inChoice"] = s.mInChoice;
            out["goodbye"] = s.mGoodbye;
            out["balance"] = s.mBalance;
            out["price"] = s.mPrice;
            sol::table topics(state, sol::create);
            for (size_t i = 0; i < s.mTopics.size(); ++i)
                topics[i + 1] = s.mTopics[i];
            out["topics"] = topics;
            sol::table choices(state, sol::create);
            for (size_t i = 0; i < s.mChoices.size(); ++i)
                choices[i + 1] = s.mChoices[i];
            out["choices"] = choices;
            sol::table destinations(state, sol::create);
            for (size_t i = 0; i < s.mDestinations.size(); ++i)
                destinations[i + 1] = s.mDestinations[i];
            out["destinations"] = destinations;
            sol::table trainings(state, sol::create);
            for (size_t i = 0; i < s.mTrainings.size(); ++i)
                trainings[i + 1] = s.mTrainings[i];
            out["trainings"] = trainings;
            out["msgbox"] = s.mMsgBox;
            out["question"] = s.mQuestion;
            out["msgboxText"] = s.mMsgBoxText;
            sol::table msgboxButtons(state, sol::create);
            for (size_t i = 0; i < s.mMsgBoxButtons.size(); ++i)
                msgboxButtons[i + 1] = s.mMsgBoxButtons[i];
            out["msgboxButtons"] = msgboxButtons;
            return out;
        };
#endif
        // OT3-283: the player whose action the running script serves (0 = none / not the peer).
        // Meaningful only DURING a script run -- the engine hooks that call into Lua
        // synchronously (_onGlobalVariableChanged, onQuestUpdate) read it there.
        api["currentCauser"] = []() { return currentCauser(); };
        // OT3-283: the player id an avatar belongs to (peer), so a kill or a hit by that body
        // hands its player to the victim's script (noteRefCause Death / Hit). 0 forgets it.
        // OT3-292: the server credited this character with the death of `obj` (ActorOnDeath):
        // its client-class script may read OnDeath once (statsextensions.cpp OpOnDeath).
        api["grantOnDeath"] = [](const sol::object& obj) {
            if (!obj.is<MWLua::Object>())
                return;
            grantOnDeath(obj.as<MWLua::Object>().id());
        };
        // OT3-616: `obj` is about to be killed here to match a death the server RECORDED (the
        // cell state's list, not a death shown live): its script must not read OnDeath for it
        // (statsextensions.cpp OpOnDeath). false: a live death or a resurrection lifts it.
        api["muteOnDeath"] = [](const sol::object& obj, bool on) {
            if (!obj.is<MWLua::Object>())
                return;
            muteOnDeath(obj.as<MWLua::Object>().id(), on);
        };
        // OT3-2679: `obj` stands here alive and the server's record says it died before this player came. Dead
        // and lying in one step: CharacterController::kill then plays no fall and nobody hears a cry. Only a body
        // in the scene; any other dies by its bar as before (scripts/mp/actors.lua sends MP_Kill either way).
        api["layDead"] = [luaManager = context.mLuaManager](const sol::object& who) {
            if (!who.is<MWLua::Object>())
                return;
            const MWWorld::Ptr target = who.as<MWLua::Object>().ptrOrEmpty();
            if (target.isEmpty() || !target.getClass().isActor() || target == MWMechanics::getPlayer())
                return;
            luaManager->addAction(
                [target] {
                    MWMechanics::CreatureStats& stats = target.getClass().getCreatureStats(target);
                    if (stats.isDead() || MWBase::Environment::get().getWorld()->getAnimation(target) == nullptr)
                        return;
                    MWMechanics::DynamicStat<float> health = stats.getHealth();
                    health.setCurrent(0.f);
                    stats.setHealth(health);
                    stats.setDeathAnimationFinished(true);
                },
                "mp.layDead");
        };
        // Finding 1975 (samefall.hpp): which of its falls a dead actor plays here, nil while it has not begun one; and which
        // one a copy is to play when it dies. To be told before the kill: a body that is dead already keeps its own.
        api["deathFall"] = [](const sol::object& who) -> sol::optional<int> {
            if (!who.is<MWLua::Object>())
                return sol::nullopt;
            const MWWorld::Ptr& ptr = who.as<MWLua::Object>().ptrOrEmpty();
            if (ptr.isEmpty() || !ptr.getClass().isActor())
                return sol::nullopt;
            const MWMechanics::CreatureStats& stats = ptr.getClass().getCreatureStats(ptr);
            if (!stats.isDead() || stats.getDeathAnimation() < 0)
                return sol::nullopt;
            return static_cast<int>(stats.getDeathAnimation());
        };
        api["setDeathFall"] = [luaManager = context.mLuaManager](const sol::object& who, int fall) {
            if (!who.is<MWLua::Object>() || fall < 0 || fall >= sFalls)
                return;
            const MWWorld::Ptr target = who.as<MWLua::Object>().ptrOrEmpty();
            if (target.isEmpty() || !target.getClass().isActor() || target == MWMechanics::getPlayer())
                return;
            luaManager->addAction(
                [target, fall] {
                    MWMechanics::CreatureStats& stats = target.getClass().getCreatureStats(target);
                    if (!stats.isDead())
                        stats.setDeathAnimation(static_cast<signed char>(fall));
                },
                "mp.setDeathFall");
        };
        // OT3-2695: the server's record says `door` was left open (or shut) before this player came: it stands so,
        // as in the original. activateDoor played the swing anew, unheard, before everybody who arrived. A player in
        // reach of the leaf has it swing as before, for a swing stops at a body. Nobody else is asked: the simulator
        // holds the others where its own door, at the same angle, lets them be.
        api["standDoor"] = [luaManager = context.mLuaManager](const sol::object& door, bool open) {
            if (!door.is<MWLua::Object>())
                return;
            const MWWorld::Ptr target = door.as<MWLua::Object>().ptrOrEmpty();
            if (target.isEmpty() || !target.getClass().isDoor() || target.getCellRef().getTeleport())
                return;
            luaManager->addAction(
                [target, open] {
                    MWBase::World* world = MWBase::Environment::get().getWorld();
                    const osg::Vec3f hinge = target.getRefData().getPosition().asVec3();
                    const osg::Vec3f away = world->getPlayerPtr().getRefData().getPosition().asVec3() - hinge;
                    float reach = 128.f, foot = hinge.z(), top = hinge.z() + 256.f;
                    if (target.getRefData().getBaseNode() != nullptr)
                    {
                        const osg::BoundingBox box = world->getRenderingManager()->getCullSafeBoundingBox(target);
                        if (box.valid())
                        {
                            reach = std::hypot(std::max(hinge.x() - box.xMin(), box.xMax() - hinge.x()),
                                std::max(hinge.y() - box.yMin(), box.yMax() - hinge.y()));
                            foot = box.zMin();
                            top = box.zMax();
                        }
                    }
                    const float z = hinge.z() + away.z();
                    const bool inReach = std::hypot(away.x(), away.y()) < reach + 48.f && z < top && z + 144.f > foot; // a body
#ifdef OMW_TEST_HOOKS
                    Log(Debug::Info) << "[mp] door " << (inReach ? "swings " : "stands ") << target.getCellRef().getRefId()
                                     << (open ? " open" : " shut"); // s2187
#endif
                    if (inReach)
                    {
                        world->activateDoor(target, open ? MWWorld::DoorState::Opening : MWWorld::DoorState::Closing);
                        return;
                    }
                    if (target.getClass().getDoorState(target) != MWWorld::DoorState::Idle)
                        world->activateDoor(target, MWWorld::DoorState::Idle); // ends a swing under way
                    osg::Vec3f rotation = target.getRefData().getPosition().asRotationVec3();
                    rotation.z() = target.getCellRef().getPosition().rot[2]; // the two ends of World::rotateDoor
                    if (open)
                        rotation.z() += osg::DegreesToRadians(90.f);
                    world->rotateObject(target, rotation, MWBase::RotationFlag_none);
                },
                "mp.standDoor");
        };
        // OT3-451: the server granted this character OnMurder on `obj` (ActorOnMurder): the
        // murderer's client reads OnMurder once on its copy (statsextensions.cpp OpOnMurder).
        api["grantOnMurder"] = [](const sol::object& obj) {
            if (!obj.is<MWLua::Object>())
                return;
            grantOnMurder(obj.as<MWLua::Object>().id());
        };
        // OT3-451: the server granted this character OnKnockout on `obj` (ActorOnKnockout).
        api["grantOnKnockout"] = [](const sol::object& obj) {
            if (!obj.is<MWLua::Object>())
                return;
            grantOnKnockout(obj.as<MWLua::Object>().id());
        };
        // OT3-715: the server says whether this character fought `obj` (ForcedGreeting {mine});
        // true blocks its mwscript ForceGreeting here (dialogueextensions.cpp OpForceGreeting).
        api["blockForcedGreeting"] = [](const sol::object& obj, bool block) {
            if (!obj.is<MWLua::Object>())
                return;
            blockForcedGreeting(obj.as<MWLua::Object>().id(), block);
        };
        // OT3-451: the actors knocked out on this peer since the last call (GObjects; peer).
        api["takeKnockouts"] = [](sol::this_state state) {
            sol::table out(state, sol::create);
            int i = 1;
            for (const ESM::RefNum ref : takeKnockouts())
                out[i++] = MWLua::GObject(ref);
            return out;
        };
        // s214 diagnostics: the engine's view of a granted body, logged as one line: is its
        // script in LocalScripts (and if not, the evident reason), does it run here, the GUI
        // mode (MenuMode returns before OnDeath), the grant and the death flags.
        api["onDeathState"] = [](const sol::object& obj, std::string_view label) {
            if (!obj.is<MWLua::Object>())
                return;
            const MWWorld::Ptr ptr = obj.as<MWLua::Object>().ptrOrEmpty();
            if (ptr.isEmpty())
            {
                Log(Debug::Info) << "[mp] OnDeath state " << label << ": no object";
                return;
            }
            const ESM::RefId& script = ptr.getClass().getScript(ptr);
            const bool inCell = ptr.isInCell();
            const bool active = inCell && MWBase::Environment::get().getWorldScene()->isCellActive(*ptr.getCell());
            const bool enabled = ptr.getRefData().isEnabled();
            const bool listed = !script.empty()
                && MWBase::Environment::get().getWorld()->getLocalScripts().isRunning(script, ptr);
            const char* why = listed ? "-"
                : script.empty()     ? "no script on the record"
                : !inCell            ? "not in a cell"
                : !active            ? "cell not active"
                : !enabled           ? "ref disabled"
                : ptr.mRef->isDeleted() ? "ref deleted"
                                        : "unknown (removed by a move or remove)";
            const ESM::RefNum ref = ptr.isInCell() ? ptr.getCellRef().getRefNum() : ESM::RefNum{};
            bool dead = false, died = false;
            if (ptr.getClass().isActor())
            {
                const auto& stats = ptr.getClass().getCreatureStats(ptr);
                dead = stats.isDead();
                died = stats.hasDied();
            }
            Log(Debug::Info) << "[mp] OnDeath state " << label << ": " << ref.toString() << " script " << script
                             << " inLocalScripts=" << listed << " why=" << why
                             << " runsHere=" << (script.empty() || scriptRunsHere(script.getRefIdString()))
                             << " class=" << static_cast<int>(script.empty() ? ScriptClass::Unclassified
                                                                            : scriptClassOf(script.getRefIdString()))
                             << " puppet=" << (ref.isSet() && isPuppet(ref))
                             << " gui=" << MWBase::Environment::get().getWindowManager()->isGuiMode()
                             << " grant=" << (ref.isSet() && hasOnDeathGrant(ref)) << " isDead=" << dead
                             << " hasDied=" << died;
        };
        api["setAvatarPlayer"] = [](const sol::object& obj, int playerId) {
            if (!obj.is<MWLua::Object>())
                return;
            setAvatarPlayer(obj.as<MWLua::Object>().id(), playerId);
        };
        api["runningGlobalScripts"] = [](sol::this_state state) {
            sol::table out(state, sol::create);
            int i = 1;
            for (const auto& [id, desc] : MWBase::Environment::get().getScriptManager()->getGlobalScripts().getScripts())
                if (desc->mRunning)
                    out[i++] = id.serializeText();
            return out;
        };
        // Finding 469: { script id -> record id it was started on }, for the running ones that have a target.
        api["globalScriptTargets"] = [](sol::this_state state) {
            sol::table out(state, sol::create);
            for (const auto& [id, desc] : MWBase::Environment::get().getScriptManager()->getGlobalScripts().getScripts())
                if (desc->mRunning)
                    if (const ESM::RefId target = desc->getId(); !target.empty())
                        out[id.serializeText()] = target.serializeText();
            return out;
        };
        // 1.7.1: the topics the player KNOWS (DialogueManager::mKnownTopics) -- what AddTopic
        // and a conversation's hyperlinks unlock, and what NPCs offer. journal(player).topics
        // holds only the topics actually asked about, so an AddTopic unlock never travelled.
        // Ids round-trip through types.Player.addTopic (deserializeText).
        api["knownTopics"] = [](sol::this_state state) {
            sol::table out(state, sol::create);
            int i = 1;
            for (const std::string& id : MWBase::Environment::get().getDialogueManager()->getKnownTopicIds())
                out[i++] = id;
            return out;
        };
        // OT3-3591: mp.topicStamp() -> a number that changes when quests.lua diffTopics could find anything new: how many
        // topics are known (they are never unlearned), and of every topic in the journal how many answers it has and which
        // came last. The page asked for each of them once a second. A thing read there must be added here
        // (streamstamp.test.ts).
        api["topicStamp"] = []() -> double {
            StreamStamp stamp;
            stamp.add(MWBase::Environment::get().getDialogueManager()->getKnownTopicCount());
            for (const auto& [id, topic] : MWBase::Environment::get().getJournal()->getTopics())
            {
                stamp.add(std::hash<ESM::RefId>{}(id));
                stamp.add(topic.size());
                if (topic.size() > 0)
                    stamp.add(std::hash<ESM::RefId>{}(topic[topic.size() - 1].mInfoId));
            }
            return stamp.value();
        };
        api["startGlobalScript"] = [luaManager = context.mLuaManager](
                                       std::string_view id, sol::optional<int> by, const sol::object& target,
                                       sol::optional<std::string_view> targetId) {
            // Finding 3846: `target` is no sol::optional. sol takes a nil for an optional object, table or function as no
            // argument at all, and the next parameter reads that nil in place of its own value: `targetId` never came.
            // stringRefId, not deserializeText: the latter only resolves ids already interned
            // (see getDeadCount above) and a script this session never ran is exactly that.
            ESM::RefId script = ESM::RefId::stringRefId(id);
            // OT3-283: the player who started it (ScriptStart `by`) is its causer while it runs.
            const int causer = by.value_or(0);
            // OT3-292: `x->StartScript` from the peer names x (ClientScriptStart ref): the script
            // runs on this client's x. Resolved when the action runs; gone by then = untargeted.
            ESM::RefNum targetRef;
            if (target.is<MWLua::Object>())
                targetRef = target.as<MWLua::Object>().id();
            // Finding 469: the relog names the record instead; its cell need not be loaded.
            const ESM::RefId targetRecord = targetId ? ESM::RefId::stringRefId(*targetId) : ESM::RefId();
            // Queued like setDeadCount: script bookkeeping belongs to the main update, not a
            // Lua call in the middle of it. An unknown record logs and does nothing (addScript).
            luaManager->addAction(
                [script, causer, targetRef, targetRecord] {
                    if (causer > 0)
                        setGlobalScriptCauser(script.getRefIdString(), causer);
                    auto& globals = MWBase::Environment::get().getScriptManager()->getGlobalScripts();
                    if (!targetRecord.empty())
                        return globals.addScriptOnRecord(script, targetRecord);
                    MWWorld::Ptr ptr;
                    if (targetRef.isSet())
                        ptr = MWBase::Environment::get().getWorldModel()->getPtr(targetRef);
                    globals.addScript(script, ptr);
                },
                "MPStartGlobalScript");
        };
        // OT3-88: the server's [rules].difficulty wins over the local slider (scaleDamage).
        api["setDifficulty"] = [](int difficulty) { setDifficultyOverride(difficulty); };
        // Peer only: the world owner's level, which levelled lists roll against everywhere
        // (mwmechanics/actors.cpp nearestAvatarLevel). 0 = no owner known, nearest avatar rules.
        api["setPartyLevel"] = [](int level) { setPartyLevel(level); };
        // OT3-1063 (finding 018): {[player id] = party id} for the players in a party, the whole
        // table each time. On the peer from PvpPairs pt (avatars.lua applyPvpPairs): a blow of a
        // member of a follower's leader's party is a friendly hit (mwmechanics/combat.cpp
        // friendlyHit). Finding 022, on a client: its own party (global.lua MP_PartyState), so
        // a party member's companion is no witness to its theft (mechanicsmanagerimp.cpp).
        api["setPlayerParties"] = [](const sol::table& t) {
            std::map<int, int> parties;
            for (const auto& kv : t)
            {
                const sol::object& k = kv.first;
                const int player = k.get_type() == sol::type::string ? std::atoi(k.as<std::string>().c_str())
                    : k.get_type() == sol::type::number                ? static_cast<int>(k.as<double>())
                                                                       : 0;
                const int party
                    = kv.second.get_type() == sol::type::number ? static_cast<int>(kv.second.as<double>()) : 0;
                if (player > 0 && party > 0)
                    parties[player] = party;
            }
            setPlayerParties(std::move(parties));
        };
        // OT3-1063 (finding 525), peer: {[victim player id] = {[attacker player id] = true}}, the whole
        // table each time (avatars.lua applyPvpPairs): whom a player's summons, followers and
        // commanded creatures may fight (mwmp/playersides.hpp).
        api["setPvpPairs"] = [](const sol::table& t) {
            const auto idOf = [](const sol::object& k) {
                return k.get_type() == sol::type::string ? std::atoi(k.as<std::string>().c_str())
                    : k.get_type() == sol::type::number  ? static_cast<int>(k.as<double>())
                                                         : 0;
            };
            std::map<int, std::set<int>> attackersOf;
            for (const auto& kv : t)
            {
                const int victim = idOf(kv.first);
                if (victim <= 0 || kv.second.get_type() != sol::type::table)
                    continue;
                for (const auto& row : kv.second.as<sol::table>())
                    if (const int attacker = idOf(row.first); attacker > 0)
                        attackersOf[victim].insert(attacker);
            }
            setPvpPairs(std::move(attackersOf));
        };
        // Finding 1919, peer: {[player id] = seconds there and back}, the whole table each time (avatars.lua
        // applyLines): the lines whose players strike at an enemy where they saw it (mwmp/lagrewind.hpp).
        api["setPlayerLines"] = [](const sol::table& t) {
            std::map<int, float> lines;
            for (const auto& kv : t)
            {
                const sol::object& k = kv.first;
                const int player = k.get_type() == sol::type::string ? std::atoi(k.as<std::string>().c_str())
                    : k.get_type() == sol::type::number                ? static_cast<int>(k.as<double>())
                                                                       : 0;
                if (player > 0 && kv.second.get_type() == sol::type::number)
                    lines[player] = static_cast<float>(kv.second.as<double>());
            }
            setPlayerLines(std::move(lines));
        };
        // Peer: may `actor` fight `target` as far as the players they side with go? Always true
        // elsewhere, and for anything that is not an object.
        api["sidesMayFight"] = [](const sol::object& actor, const sol::object& target) {
            if (!actor.is<MWLua::Object>() || !target.is<MWLua::Object>())
                return true;
            return MWMechanics::playerSidesMayFight(
                actor.as<MWLua::Object>().ptrOrEmpty(), target.as<MWLua::Object>().ptrOrEmpty());
        };
        // Finding 1616 (sim peer): the player whose avatar, summon, companion or commanded creature this is; 0 = nobody's.
        api["playerSideOf"] = [](const sol::object& actor) {
            return actor.is<MWLua::Object>() ? MWMechanics::playerSide(actor.as<MWLua::Object>().ptrOrEmpty()) : 0;
        };
        // Finding 1615: a blow of `attacker` at `actor` begins no fight, for there is one: what canCommitCrimeAgainst asks of the
        // actor's packages (a fight with a person, or on the way to arrest this attacker), but not another player's fight
        // (playersides.hpp fightExcusesBlow). companion.lua, combat.lua requestFork.
        api["foughtAlready"] = [](const sol::object& actor, const sol::object& attacker) -> bool {
            const MWWorld::Ptr ptr = actor.is<MWLua::Object>() ? actor.as<MWLua::Object>().ptrOrEmpty() : MWWorld::Ptr();
            if (ptr.isEmpty() || !ptr.getClass().isActor())
                return false;
            const MWMechanics::AiSequence& seq = ptr.getClass().getCreatureStats(ptr).getAiSequence();
            const MWWorld::Ptr by = attacker.is<MWLua::Object>() ? attacker.as<MWLua::Object>().ptrOrEmpty() : MWWorld::Ptr();
            if (by.isEmpty())
                return false;
            if (seq.isPursuing(by))
                return true;
            // He has just reached them and the pursuit is over, but the arrest still travels to their page (OT3-1083, actorAttacked).
            if (arrestPromptPending(by.getCellRef().getRefNum(), ptr.getCellRef().getRefNum()))
                return true;
            return MWMechanics::foughtBySideOf(ptr, by);
        };
        api["partyLevel"] = []() { return partyLevel(); };
        api["setPeerRulesBody"] = [](bool on) { setPeerRulesBody(on); };
        api["isEnabled"] = []() { return std::getenv("OPENMW_MP_URL") != nullptr; };
        api["getUrl"] = []() { return getEnvString("OPENMW_MP_URL"); };
        api["getName"] = []() { return getEnvString("OPENMW_MP_NAME"); };
        api["getPassword"] = []() { return getEnvString("OPENMW_MP_PASS"); };
        // Phase H: a headless simulation peer sets OPENMW_MP_SYSTEM=1. It declares system so
        // the server keeps it out of the player list / count / maxPlayers. A normal client
        // never sets it (getenv null), so this is false for every human.
        // Asked some 15 times a frame, and the answer cannot change (OT3-2766).
        api["isSystem"] = []() {
            static const bool system = std::getenv("OPENMW_MP_SYSTEM") != nullptr;
            return system;
        };
        // The engine's own rest verdict (MWBase::World::RestPermitted bits: 4 = enemies nearby).
        // Test evidence for the vanilla rule under MP: an NPC the PEER is fighting on our
        // behalf reaches this client as a puppet carrying a Combat package (actors.lua
        // MP_ActorAI), and that package is what enemiesNearby() counts. Read-only.
        api["canRest"] = []() { return MWBase::Environment::get().getWorld()->canRest(); };
        // HARNESS: the engine's own drowning inputs for the player (s149): is the body
        // submerged by the rule updateDrowning uses, how much breath is left, god mode.
        api["drownState"] = [](sol::this_state ts, sol::optional<sol::object> who) {
            sol::state_view lua(ts);
            sol::table t = lua.create_table();
            MWBase::World* world = MWBase::Environment::get().getWorld();
            // The player by default; any NPC when asked (the peer probing an avatar).
            MWWorld::Ptr player = world->getPlayerPtr();
            if (who && who->is<MWLua::Object>())
                player = who->as<MWLua::Object>().ptr();
            if (player.isEmpty() || !player.getClass().isNpc())
                return t;
            t["submerged"] = world->isSubmerged(player);
            t["swimming"] = world->isSwimming(player);
            t["breath"] = player.getClass().getNpcStats(player).getTimeToStartDrowning();
            // OT3-943: the water level this actor's tests read (its owner's, for an avatar given one).
            if (player.isInCell() && player.getCell()->getCell()->hasWater())
            {
                const std::optional<float> own
                    = avatarOwnWater(player.getCellRef().getRefNum(), player.getCell()->getCell()->getId());
                t["water"] = own.value_or(player.getCell()->getWaterLevel());
                t["ownWater"] = own.has_value();
            }
            t["godmode"] = world->getGodModeState();
            // Why a submerged avatar might NOT be drowning (s149): the mechanics loop only
            // runs updateDrowning for an NPC that is in processing range while AI is active.
            t["inRange"] = MWMechanics::inSimProcessingRange(player);
            t["aiActive"] = MWBase::Environment::get().getMechanicsManager()->isAIActive();
            t["dead"] = player.getClass().getCreatureStats(player).isDead();
            t["waterBreathing"] = player.getClass().getCreatureStats(player).getMagicEffects()
                .getOrDefault(ESM::MagicEffect::WaterBreathing).getMagnitude();
            return t;
        };
        // HARNESS: rest or sleep for N hours exactly as the wait dialog does it (one
        // mechanics rest + one hour of world time per hour, WaitDialog::onWaitingProgressChanged),
        // so a scenario can prove that sleeping heals a peer-ruled body (s150). The dialog
        // itself cannot be driven without SDL keys.
        // INLINE, AND IT SAYS WHAT IT HEALED (backlog 460, the third try). The peer rules the
        // bars: every 3 s player.lua MP_SelfStats queues `health.current = <the peer's bar>`
        // as a delayed Lua write, and identity.lua claims a heal by measuring the local bar
        // against its last report. A rest run from this harness command sits in the same
        // onFrame as such a report about one frame in three at 1 fps, and whichever order the
        // two land in, the read that should measure the raise sees the report's value (a
        // pending write answers reads; a queued rest runs after the write it was meant to
        // beat, then the NEXT report erases it). A real player's rest is C++ outside the Lua
        // frame and is measured fine; only this path raced. So the rest runs now, on the
        // real stat, and returns the raise it produced -- player.lua banks that straight into
        // identity's claim (identity.bankGain), and no read is involved at all.
        api["restHours"] = [](sol::this_state state, int hours, bool sleep) {
            const int n = std::max(0, std::min(hours, 24 * 7));
            const MWWorld::Ptr player = MWBase::Environment::get().getWorld()->getPlayerPtr();
            const MWMechanics::CreatureStats& stats = player.getClass().getCreatureStats(player);
            const float hp0 = stats.getHealth().getCurrent();
            const float mp0 = stats.getMagicka().getCurrent();
            const float ft0 = stats.getFatigue().getCurrent();
            for (int i = 0; i < n; ++i)
            {
                MWBase::Environment::get().getMechanicsManager()->rest(1, sleep);
                MWBase::Environment::get().getWorld()->advanceTime(1);
            }
            sol::table res(state, sol::create);
            res["hp"] = stats.getHealth().getCurrent() - hp0;
            res["mp"] = stats.getMagicka().getCurrent() - mp0;
            res["ft"] = stats.getFatigue().getCurrent() - ft0;
            return res;
        };
        // Finding 591: hours slept since the last call (mwmp/puppets.hpp noteSleptHours).
        api["takeSleptHours"] = []() { return MWMP::takeSleptHours(); };
        // Finding 591: an actor sleeps `hours`: what a player's sleep does to every NPC near them
        // (CellStore::rest). The peer calls it for the followers of a player who slept.
        api["sleepRestore"] = [](const sol::object& object, double hours) {
            if (!object.is<MWLua::Object>())
                return;
            const MWWorld::Ptr ptr = object.as<MWLua::Object>().ptrOrEmpty();
            if (ptr.isEmpty() || !ptr.getClass().isActor() || !(hours > 0) || hours > 24 * 30)
                return;
            MWBase::Environment::get().getMechanicsManager()->restoreDynamicStats(ptr, hours, true);
        };
        // OT3-714: the sleep: hook's "the player is asleep" (mwmp/puppets.hpp setHookSleep).
        // "start" / "stop" set it; every call answers the state: "sleeping", "woken" (a script's
        // WakeUpPC ended it) or "off". Read by GetPCSleep through WindowManager::getPlayerSleeping.
        api["sleepHook"] = [](std::string_view op) -> std::string {
            if (op == "start")
                MWMP::setHookSleep(true);
            else if (op == "stop")
                MWMP::setHookSleep(false);
            const int s = MWMP::hookSleepState();
            return s == 1 ? "sleeping" : (s == 2 ? "woken" : "off");
        };
        // Phase B SSO: a one-time login ticket the boot JS lifted out of the URL fragment
        // after the provider round trip. Empty when signing in with a password.
        // OT3-1063 finding 1259: the page may have a newer one than the environment, which is fixed once the
        // engine has started: the first ran out while the game downloaded or the player stood in line.
        api["getLoginTicket"] = []() -> std::string {
#ifdef __EMSCRIPTEN__
            char* fresh = static_cast<char*>(EM_ASM_PTR({
                var t = globalThis.__omwLoginTicket;
                return t ? stringToNewUTF8(String(t)) : 0;
            }));
            if (fresh)
            {
                std::string out(fresh);
                std::free(fresh);
                return out;
            }
#endif
            return getEnvString("OPENMW_MP_TICKET");
        };
        // The character slot chosen on the HTML pre-boot tile screen (index.html sets
        // OPENMW_MP_CHARACTER from the #mpchar fragment). Empty = last-played default.
        api["getBootCharacter"] = []() { return getEnvString("OPENMW_MP_CHARACTER"); };
        // The player's OWN (solo/party) world. A world change reboots the page, so Lua state
        // dies and "the world we first landed in is ours" — true when a switch was an in-place
        // redial — became "the PUBLIC world is ours" on the rebooted page. Going Solo then
        // asked the public world to turn private and was refused. The launcher stamps this
        // into the boot fragment and every switch carries it through.
        api["getHomeUrl"] = []() { return getEnvString("OPENMW_MP_HOME"); };
        api["getEngineHash"] = []() { return getEnvString("OPENMW_MP_ENGINEHASH"); };
        // Backlog 299: `lowercase-name=sha256;...` for the content files the page could hash
        // (a locker boot: the locker manifest carries each plugin's sha256). Lua cannot read
        // files, so this is the only way a client manifest ever carries a hash. Empty otherwise.
        api["getContentHashes"] = []() { return getEnvString("OPENMW_MP_CONTENT_SHA256"); };
        api["vectorsEnabled"] = []() { return std::getenv("OPENMW_MP_VECTORS") != nullptr; };
        // Test seam for the multiplayer console gate. The harness cannot press a key (no SDL
        // injection), so without a way to REQUEST the console and then observe whether it
        // opened, the gate could only be eyeballed in a screenshot.
        //
        // requestConsole() deliberately routes through the same ActionManager::toggleConsole
        // the keybind uses, so the test exercises the real guard rather than a copy of it.
        api["requestConsole"] = []() {
            // A_Console == the console action id (mwinput/actions.hpp); executeAction is the
            // same entry point the keybind uses.
            MWBase::Environment::get().getInputManager()->executeAction(MWInput::A_Console);
        };
        // OT3-505 (OT3-321): the two engine actions the touch overlay needs and Lua's
        // input.activateTrigger cannot reach -- Activate (the engine's own activation runs
        // from its key action) and the game menu / back. Same entry point as the keys
        // (ActionManager::executeAction), so every check a key press gets applies; nothing
        // else is reachable. Queued like every other state-changing MP call. False for an
        // unknown name and on the headless peer (no MyGUI there: toggleMainMenu reads it).
        api["executeAction"] = [luaManager = context.mLuaManager](std::string_view name) -> bool {
            int action = -1;
            if (name == "activate")
                action = MWInput::A_Activate;
            else if (name == "menu")
                action = MWInput::A_GameMenu;
            if (action < 0 || std::getenv("OPENMW_HEADLESS") != nullptr)
                return false;
            luaManager->addAction(
                [action] { MWBase::Environment::get().getInputManager()->executeAction(action); },
                "MPExecuteAction");
            return true;
        };
        // OT3-1063 (finding 038): how many followers a Travel service counts for the player now
        // (mwgui/travelwindow.cpp: price *= 1 + followers, ActionTeleport::getFollowers within
        // 800 u, not fighting the player). player.lua reads it as the Travel window opens, when the
        // window prices its destinations, so the party's fare is the leader's fare per head. 0 on
        // the headless peer.
        api["travelFollowers"] = []() -> int {
            if (std::getenv("OPENMW_HEADLESS") != nullptr)
                return 0;
            const MWWorld::Ptr player = MWMechanics::getPlayer();
            if (player.isEmpty())
                return 0;
            std::set<MWWorld::Ptr> followers;
            MWWorld::ActionTeleport::getFollowers(player, followers, true);
            return static_cast<int>(followers.size());
        };
        // OT3-1063 (finding 035): the SDL scancode of the key the player has bound to an MP action
        // in Options > Controls (0 = unbound, or bound to a mouse button). The page takes the
        // Social key before SDL sees it (OT3-860), so it has to take the key the player chose, not
        // a hard O: rebinding O to another action unbinds Social (ICS moves the key), and the page
        // swallowed that action's key. Read-only; -1 for an unknown name and on the headless peer.
        api["actionKey"] = [](std::string_view name) -> int {
            if (std::getenv("OPENMW_HEADLESS") != nullptr)
                return -1;
            if (name == "social")
                return MWBase::Environment::get().getInputManager()->getActionKeyScancode(MWInput::A_Social);
            return -1;
        };
        // OT3-995: a script's interactive message box (MessageBox "..." "Ok") for the touch
        // overlay. Its buttons are MyGUI widgets on the canvas, Back cannot close it
        // (InteractiveMessageBox::exit is false) and Activate presses only its default button,
        // so a touch player needs the choices as page buttons. mp.messageBox() -> {text=,
        // buttons={...}} (GetButtonPressed's order) or nil; mp.answerMessageBox(i) (0-based)
        // presses that button as a click on it does, queued like every other state change.
        // Only the box on screen and its own buttons: nothing a mouse click could not do.
        api["messageBox"] = [](sol::this_state state) -> sol::object {
            std::string text;
            std::vector<std::string> buttons;
            if (!MWBase::Environment::get().getWindowManager()->describeInteractiveMessageBox(text, buttons))
                return sol::nil;
            sol::table res(state, sol::create);
            res["text"] = text;
            sol::table list(state, sol::create);
            for (std::size_t i = 0; i < buttons.size(); ++i)
                list[i + 1] = buttons[i];
            res["buttons"] = list;
            return res;
        };
        api["answerMessageBox"] = [luaManager = context.mLuaManager](int index) -> bool {
            if (index < 0 || index > 63)
                return false;
            std::string text;
            std::vector<std::string> buttons;
            if (!MWBase::Environment::get().getWindowManager()->describeInteractiveMessageBox(text, buttons)
                || static_cast<std::size_t>(index) >= buttons.size())
                return false;
            luaManager->addAction(
                [index] {
                    MWBase::Environment::get().getWindowManager()->pressInteractiveMessageBoxButton(
                        static_cast<std::size_t>(index));
                },
                "MPAnswerMessageBox");
            return true;
        };
        api["isConsoleOpen"] = []() {
            return MWBase::Environment::get().getWindowManager()->isConsoleMode();
        };
        // Session-tier state is decided in Lua (scripts/mp/net.lua); mirror it into NetManager.
        api["_setState"] = [](std::string_view name) { NetManager::instance().setSessionState(name); };
        // M2 rejoin restore: re-run the chargen record edits outside the chargen GUI.
        // setPlayerRace already does the NpcAnimation rebuild (World::renderPlayer) +
        // buildPlayer; deferred via addAction so the record/scene edits run in
        // synchronizedUpdate like every other Lua-initiated world mutation.
        api["applyChargen"] = [luaManager = context.mLuaManager](const sol::table& t) {
            std::string race = t.get_or<std::string>("race", "");
            std::string head = t.get_or<std::string>("head", "");
            std::string hair = t.get_or<std::string>("hair", "");
            std::string cls = t.get_or<std::string>("class", "");
            std::string birthsign = t.get_or<std::string>("birthsign", "");
            // THE NAME, which this restored everything BUT. A character created through
            // Morrowind's own chargen carries the name the player typed, but a restored one is
            // built by the skip-chargen boot path and keeps the engine's default ("player") —
            // so the save screen, and anything else reading the player record, showed that
            // instead of who they are. Invisible until a world change started rebooting the
            // page, which made EVERY switch a restore.
            std::string name = t.get_or<std::string>("name", "");
            bool isMale = t.get_or("isMale", true);
            // A CUSTOM CLASS, by content. The id in `class` is a record this engine has never
            // seen (another engine minted it at character creation); rebuild it here exactly
            // as the class-creation dialog does (setPlayerClass(const ESM::Class&) inserts it)
            // so level-ups count against the right majors and the sheet names the right
            // class. Malformed specs are skipped and the old "left as-is" path runs.
            std::optional<ESM::Class> customClass;
            if (sol::optional<sol::table> spec = t["classSpec"])
            {
                ESM::Class c;
                c.blank();
                c.mName = spec->get_or<std::string>("name", "");
                c.mDescription = spec->get_or<std::string>("description", "");
                const std::string special = spec->get_or<std::string>("specialization", "");
                const auto& names = ESM::Class::specializationIndexToLuaId;
                const auto it = std::find(names.begin(), names.end(), special);
                bool ok = !c.mName.empty() && it != names.end();
                c.mData.mSpecialization = ok ? static_cast<int32_t>(it - names.begin()) : 0;
                c.mData.mIsPlayable = 1;
                const auto ids = [&](const char* key, size_t n, auto&& put) {
                    sol::optional<sol::table> l = (*spec)[key];
                    if (!l || l->size() != n) { ok = false; return; }
                    for (size_t i = 1; i <= n; ++i)
                    {
                        sol::optional<std::string> id = (*l)[i];
                        if (!id) { ok = false; return; }
                        const int idx = put(ESM::RefId::deserializeText(*id), i - 1);
                        if (idx < 0) ok = false;
                    }
                };
                ids("attributes", 2, [&](ESM::RefId id, size_t i) { const int x = ESM::Attribute::refIdToIndex(id); if (x >= 0) c.mData.mAttribute[i] = x; return x; });
                ids("majorSkills", 5, [&](ESM::RefId id, size_t i) { const int x = ESM::Skill::refIdToIndex(id); if (x >= 0) c.mData.mSkills[i][1] = x; return x; });
                ids("minorSkills", 5, [&](ESM::RefId id, size_t i) { const int x = ESM::Skill::refIdToIndex(id); if (x >= 0) c.mData.mSkills[i][0] = x; return x; });
                if (ok)
                    customClass = std::move(c);
                else
                    Log(Debug::Warning) << "[mp] chargen: custom class spec malformed, ignored";
            }
            luaManager->addAction(
                [=] {
                    MWBase::MechanicsManager* mechanics = MWBase::Environment::get().getMechanicsManager();
                    // Name first: setPlayerRace rebuilds the player record, and the same call
                    // chargen makes puts the name on it.
                    if (!name.empty())
                        mechanics->setPlayerName(name);
                    // RESOLVE BEFORE APPLYING. Every one of these ends in buildPlayer(), which
                    // looks the id up with Store::find() -- and find() THROWS when search()
                    // returns null. An id that does not resolve therefore does not degrade, it
                    // aborts this whole action, so everything sequenced AFTER the bad field
                    // (class, birthsign, name) silently never applies.
                    //
                    // This is reachable, not theoretical. snapAppearance fills an empty field
                    // from NPC.records['villager_00'] and falls back to the literal string
                    // "none" when that record is missing -- and villager_00 is a DEMO record
                    // present in NO retail data file (checked: absent from Morrowind.esm,
                    // Tribunal.esm and Bloodmoon.esm), and carries no class even where it does
                    // exist. "none" is not a missing value; it is an invalid record id.
                    //
                    // The fix belongs HERE and not in snapAppearance: the server REJECTS an
                    // appearance with any empty race/head/class/name (playerstate.ts
                    // handleAppearance), and a rejected appearance leaves doc.appearance unset,
                    // which withholds playerRecord on every join and loses the character's
                    // inventory and position. Sending "" instead of "none" would trade a
                    // recoverable cosmetic default for exactly that. So the placeholder stays,
                    // and the CONSUMER declines to apply what it cannot resolve.
                    const MWWorld::ESMStore& store = *MWBase::Environment::get().getESMStore();
                    const auto resolves = [&](const auto& recordStore, const std::string& id) {
                        return !id.empty() && recordStore.search(ESM::RefId::deserializeText(id)) != nullptr;
                    };
                    if (resolves(store.get<ESM::Race>(), race))
                    {
                        mechanics->setPlayerRace(ESM::RefId::deserializeText(race), isMale,
                            ESM::RefId::deserializeText(head), ESM::RefId::deserializeText(hair));
                        // Finding 669: as the race menu does. The inventory window's figure otherwise stays
                        // on the skeleton and height of the character the game started with.
                        if (MWGui::InventoryWindow* w
                            = MWBase::Environment::get().getWindowManager()->getInventoryWindow())
                            w->rebuildAvatar();
                    }
                    else if (!race.empty())
                        Log(Debug::Warning) << "[mp] chargen: unknown race '" << race << "', left as-is";
                    if (resolves(store.get<ESM::Class>(), cls))
                        mechanics->setPlayerClass(ESM::RefId::deserializeText(cls));
                    else if (customClass)
                    {
                        mechanics->setPlayerClass(*customClass);
                        Log(Debug::Info) << "[mp] chargen: custom class '" << customClass->mName << "' rebuilt from its spec";
                    }
                    else if (!cls.empty())
                        Log(Debug::Warning) << "[mp] chargen: unknown class '" << cls << "', left as-is";
                    if (resolves(store.get<ESM::BirthSign>(), birthsign))
                        mechanics->setPlayerBirthsign(ESM::RefId::deserializeText(birthsign));
                    else if (!birthsign.empty())
                        Log(Debug::Warning) << "[mp] chargen: unknown birthsign '" << birthsign << "'";
                },
                "MPApplyChargen");
        };
        // M2 respawn: same path as the console `resurrect` (statsextensions.cpp OpResurrect) —
        // there is no vanilla Lua API to revive the player.
        // With an object (#293): revive THAT actor instead -- the peer's scripted Resurrect
        // reaches every other engine as ActorRevive, and there is no Lua API to stand an NPC up.
        // OT3-1652 (finding 176): a `werewolf` script order on the holder (scripts/mp/scriptorders.lua):
        // BecomeWerewolf / UndoWerewolf from a client-class script, on the peer's own NPC. Applied
        // only when the state differs (wildwereScript orders it every frame; setWerewolf unequips and
        // re-equips on each call). NPCs only, never a player's body (an avatar's form is its own path).
        api["setWerewolf"] = [luaManager = context.mLuaManager](const sol::object& who, bool on) {
            if (!who.is<MWLua::Object>())
                return;
            const MWWorld::Ptr target = who.as<MWLua::Object>().ptrOrEmpty();
            if (target.isEmpty() || !target.getClass().isNpc() || target == MWMechanics::getPlayer())
                return;
            luaManager->addAction(
                [target, on] {
                    if (target.getClass().getNpcStats(target).isWerewolf() == on)
                        return;
                    MWBase::Environment::get().getMechanicsManager()->setWerewolf(target, on);
                },
                "mp.setWerewolf");
        };
        // Finding 2681: a `face` script order on the holder: the actor turns to that place, as the script's own Face does.
        api["faceTowards"] = [luaManager = context.mLuaManager](const sol::object& who, float x, float y) {
            if (!who.is<MWLua::Object>())
                return;
            const MWWorld::Ptr target = who.as<MWLua::Object>().ptrOrEmpty();
            if (target.isEmpty() || !target.getClass().isActor() || target == MWMechanics::getPlayer())
                return;
            luaManager->addAction(
                [target, x, y] {
                    target.getClass().getCreatureStats(target).getAiSequence().stack(MWMechanics::AiFace(x, y), target);
                },
                "mp.faceTowards");
        };
        // OT3-1659 (finding 177): a `drop` script order on the holder (scripts/mp/scriptorders.lua):
        // a client-class script's Drop on the peer's own NPC (slaveScript: a freed slave's bracers).
        // Dropped as the opcode does (unequipped, on the ground at the actor, no owner), up to what
        // the actor carries: a repeat from another client finds nothing left and places nothing.
        // The item then appears beside the avatars and the peer reports it (objects.onItemActive).
        // NPCs and creatures only, never a player's body.
        api["dropItem"] = [luaManager = context.mLuaManager](const sol::object& who, std::string_view id, int count) {
            if (!who.is<MWLua::Object>() || count <= 0)
                return;
            const MWWorld::Ptr target = who.as<MWLua::Object>().ptrOrEmpty();
            if (target.isEmpty() || !target.getClass().isActor() || target == MWMechanics::getPlayer())
                return;
            const ESM::RefId item = ESM::RefId::stringRefId(id);
            luaManager->addAction(
                [target, item, count] {
                    // Unequipped first (a restack would invalidate the walk below), as OpDrop does.
                    if (target.getClass().hasInventoryStore(target))
                    {
                        MWWorld::InventoryStore& inv = target.getClass().getInventoryStore(target);
                        for (int slot = 0; slot < MWWorld::InventoryStore::Slots; ++slot)
                        {
                            MWWorld::ContainerStoreIterator worn = inv.getSlot(slot);
                            if (worn != inv.end() && worn->getCellRef().getRefId() == item)
                                inv.unequipSlot(slot);
                        }
                    }
                    MWWorld::ContainerStore& store = target.getClass().getContainerStore(target);
                    int left = count;
                    for (MWWorld::ContainerStoreIterator it = store.begin(); it != store.end() && left > 0; ++it)
                    {
                        if (it->getCellRef().getRefId() != item)
                            continue;
                        const int removed = store.remove(*it, left);
                        if (removed <= 0)
                            continue;
                        MWWorld::Ptr dropped
                            = MWBase::Environment::get().getWorld()->dropObjectOnGround(target, *it, removed);
                        dropped.getCellRef().setOwner(ESM::RefId());
                        left -= removed;
                    }
                },
                "mp.dropItem");
        };
        // OT3-1665 (finding 183): an `arm` script order on the holder (scripts/mp/scriptorders.lua):
        // a client-class script gave the peer's living NPC a weapon or ammunition (SadriFight:
        // Golena Sadri's paralysis arrows). Tops the actor up to `count` of the item, never above:
        // a repeat from another client, or one sent while she still has arrows, adds nothing.
        // Weapons only (the order kind's bound), NPCs and creatures only, never a player's body.
        api["armItem"] = [luaManager = context.mLuaManager](const sol::object& who, std::string_view id, int count) {
            if (!who.is<MWLua::Object>() || count <= 0 || count > 100)
                return;
            const MWWorld::Ptr target = who.as<MWLua::Object>().ptrOrEmpty();
            if (target.isEmpty() || !target.getClass().isActor() || target == MWMechanics::getPlayer())
                return;
            const ESM::RefId item = ESM::RefId::stringRefId(id);
            if (MWBase::Environment::get().getESMStore()->get<ESM::Weapon>().search(item) == nullptr)
                return;
            luaManager->addAction(
                [target, item, count] {
                    if (target.getClass().getCreatureStats(target).isDead())
                        return;
                    MWWorld::ContainerStore& store = target.getClass().getContainerStore(target);
                    const int have = store.count(item);
                    if (have >= count)
                        return;
                    store.add(item, count - have);
                },
                "mp.armItem");
        };
        // OT3-826: { fresh = true } (actors.lua reviveLocal, the holder's own actor that the server
        // stood up after forgetting its death) stands it up AS THE CONTENT COPY, the way
        // CellStore::respawn would hand back a new reference: the AI settings from its record
        // (ActorData's mAiData: the same four values Npc/Creature::ensureCustomData set), no fight,
        // and its local script's variables back to 0 (Locals::configure zeroes a new instance).
        // MechanicsManager::resurrect restores only health and the dead flag, so the peer's one
        // Almalexia came back to B's phase with Fight 100 from A's speech and her Sotha_Alma at
        // state -1, whose else branch re-sets Fight 100 every second (s718 on 780a3d98). Applied
        // only to a body that is dead when the action runs: a re-sent revive (flushRevives resends
        // until answered) must never wipe a living actor's next fight.
        // OT3-833: { locals = true } (actors.lua reviveLocal, a PUPPET a client stands up): only the
        // local script's variables back to 0. The holder owns a puppet's AI, but a client-class
        // script (barilzarScript) runs on the client alone, so its locals live on this engine and
        // the holder's fresh reset never reaches them. Same dead-before guard.
        // OT3-3612: { script = true } (actors.lua reviveLocal, a puppet its own script raised): a death this page is credited
        // with and whose script has not read it yet stays to be read. A spriggan counts her three deaths and does nothing
        // while a menu is open: whoever had the pack open when she died and rose was one death short.
        api["resurrect"] = [luaManager = context.mLuaManager](
                               const sol::object& who, sol::optional<sol::table> opts) {
            MWWorld::Ptr target;
            if (who.is<MWLua::Object>())
            {
                target = who.as<MWLua::Object>().ptrOrEmpty();
                if (target.isEmpty() || !target.getClass().isActor())
                    return;
            }
            const bool fresh = opts && opts->get_or("fresh", false);
            const bool locals = opts && opts->get_or("locals", false);
            const bool byScript = opts && opts->get_or("script", false);
            const bool cleared = !target.isEmpty() && target.mRef->isDeleted();
            luaManager->addAction(
                [target, fresh, locals, cleared, byScript] {
                    if (!target.isEmpty())
                    {
                        const bool wasDead = reviveBody(target, cleared);
                        if (fresh && wasDead)
                            resetToRecord(target);
                        else if (locals && wasDead)
                            Log(Debug::Info) << "[mp] revive locals reset: "
                                             << target.getCellRef().getRefId().serializeText()
                                             << " locals=" << resetLocals(target);
                        // OT3-831: the death it stands up from is over. CreatureStats::resurrect
                        // keeps the died flag, so a script that had not read OnDeath yet (held on
                        // a fight bystander's client, OT3-718) read it after the revive and ran
                        // the old kill's OnDeath on this engine (Karstaag's reset gave B 82).
                        // OT3-3612: not so when her own script raised her and the credit still waits: the flag is set
                        // then, for she rises before her fall has ended and set it (the credit is read at once elsewhere).
                        if (wasDead)
                        {
                            MWMechanics::CreatureStats& stats = target.getClass().getCreatureStats(target);
                            const ESM::RefId script = target.getClass().getScript(target);
                            // Only a client-class script takes the credit; any other would read the same flag twice.
                            const bool unread = byScript && !script.empty()
                                && scriptClassOf(script.getRefIdString()) == ScriptClass::Client
                                && hasOnDeathGrant(target.getCellRef().getRefNum());
                            if (unread)
                                stats.notifyDied();
                            else
                                stats.clearHasDied();
                        }
                        return;
                    }
                    MWWorld::Ptr player = MWBase::Environment::get().getWorld()->getPlayerPtr();
                    MWBase::Environment::get().getMechanicsManager()->resurrect(player);
                    if (MWBase::Environment::get().getStateManager()->getState() == MWBase::StateManager::State_Ended)
                        MWBase::Environment::get().getStateManager()->resumeGame();
                    // A slow round-trip lets the death animation finish first, and with no
                    // save to load the engine pushes the MAIN MENU (askLoadRecent). The player
                    // was revived behind it. Pop it.
                    MWBase::WindowManager* wm = MWBase::Environment::get().getWindowManager();
                    if (wm->containsMode(MWGui::GM_MainMenu))
                        wm->removeGuiMode(MWGui::GM_MainMenu);
                },
                "MPResurrect");
        };
        // OT3-664 (sim peer): LEVELLED LISTS UNDER THE SERVER'S RESPAWN PACE. isLevelledSpawn: is
        // this actor the creature a levelled list in a loaded cell rolled (so not a summon or a
        // script-placed actor)? Its death row says so (actors.lua ActorDeath `lev`).
        // rerollLevelled: the server forgot that death (respawnpace.ts): the list deletes the
        // corpse and rolls and places a fresh creature now, in a cell the peer keeps loaded, where
        // the engine's own re-roll would wait for a cell load. The new creature is named like any
        // other list spawn (actors.lua requestNetActor). True when the reroll was queued.
        api["isLevelledSpawn"] = [](const sol::object& who) {
            if (!who.is<MWLua::Object>())
                return false;
            const MWWorld::Ptr ptr = who.as<MWLua::Object>().ptrOrEmpty();
            return !ptr.isEmpty() && MWClass::isLevelledSpawn(ptr);
        };
        api["rerollLevelled"] = [luaManager = context.mLuaManager](const sol::object& who) {
            if (!who.is<MWLua::Object>())
                return false;
            const MWWorld::Ptr ptr = who.as<MWLua::Object>().ptrOrEmpty();
            if (ptr.isEmpty() || !MWClass::isLevelledSpawn(ptr))
                return false;
            const ESM::RefNum ref = ptr.getCellRef().getRefNum();
            luaManager->addAction(
                [ref] {
                    const MWWorld::Ptr body = MWBase::Environment::get().getWorldModel()->getPtr(ref);
                    if (!body.isEmpty() && !MWClass::rerollLevelledSpawn(body))
                        Log(Debug::Info) << "[mp] levelled reroll refused: not a dead list spawn any more";
                },
                "MPRerollLevelled");
            return true;
        };
        // Finding 2662 (sim peer): the level a levelled list of this exterior cell would roll at (0: no avatar anywhere).
        api["spawnLevelIn"] = [](const MWLua::GCell& cell) {
            const float half = Constants::CellSizeInUnits / 2.f;
            const osg::Vec3f mid(cell.mStore->getCell()->getGridX() * Constants::CellSizeInUnits + half,
                cell.mStore->getCell()->getGridY() * Constants::CellSizeInUnits + half, 0.f);
            return MWBase::Environment::get().getMechanicsManager()->nearestAvatarLevel(mid, cell.mStore);
        };
        // OT3-291: the holder carries out a client-class script's Cast / ExplodeSpell order: the
        // caster casts `spellId` at `target` (an object: the reporting player's avatar, or the
        // caster itself) -- there is no Lua API to make an actor cast. As MWScript Cast does:
        // an AiCast on the actor's stack (the cast animation plays and the peer's cast relay
        // shows it), unless it is already casting. AiCast finds its target by RECORD id, so when
        // that id does not find this very object (an avatar shares a generated record), the
        // spell is cast straight at the object instead, always succeeding, as Cast on a
        // non-actor does.
        api["castSpell"] = [luaManager = context.mLuaManager](
                               const sol::object& caster, std::string_view spellId, const sol::object& target) {
            if (!caster.is<MWLua::Object>() || !target.is<MWLua::Object>())
                return;
            const MWWorld::Ptr ptr = caster.as<MWLua::Object>().ptrOrEmpty();
            const MWWorld::Ptr tgt = target.as<MWLua::Object>().ptrOrEmpty();
            if (ptr.isEmpty() || tgt.isEmpty() || !ptr.getClass().isActor())
                return;
            const ESM::Spell* spell = MWBase::Environment::get().getESMStore()->get<ESM::Spell>().search(
                ESM::RefId::stringRefId(spellId));
            if (!spell)
                return;
            luaManager->addAction(
                [ptr, tgt, spell] {
                    if (MWBase::Environment::get().getMechanicsManager()->isCastingSpell(ptr))
                        return;
                    const ESM::RefId targetId = tgt.getCellRef().getRefId();
                    if (tgt == ptr || MWBase::Environment::get().getWorld()->searchPtr(targetId, false) == tgt)
                    {
                        MWMechanics::AiCast castPackage(targetId, spell->mId, true);
                        ptr.getClass().getCreatureStats(ptr).getAiSequence().stack(castPackage, ptr);
                        return;
                    }
                    MWMechanics::CastSpell cast(ptr, tgt, false, true);
                    cast.playSpellCastingEffects(spell);
                    cast.mHitPosition = tgt.getRefData().getPosition().asVec3();
                    cast.mAlwaysSucceed = true;
                    cast.cast(spell);
                },
                "MPCastSpell");
        };
        // Purge every active effect on the player. The rejoin restore REBUILDS a character in
        // place: applyChargen runs buildPlayer(), which grants this character its race and
        // birthsign abilities, and phase 2 then writes the saved spell set over the top.
        //
        // Nothing in that sequence takes the OLD effects off. Spells::clear() and removeSpell()
        // touch the spell LIST only -- neither purges what those spells already applied -- and
        // the Lua activeSpells:remove() refuses anything without Flag_Temporary, so a constant-
        // effect ability cannot be removed from script at all. So each rebuild layered another
        // copy of the birthsign ability on top of the last: a Lady's Favor character (Fortify
        // Endurance 25 + Fortify Personality 25) was seen at +175 on both and then +225 a few
        // minutes later -- 7 copies, then 9. The character sheet shows getModified(), and base
        // fatigue is recomputed from the MODIFIED attributes, which is why the fatigue bar
        // tracked the inflation exactly instead of contradicting it.
        //
        // This is the same primitive buildPlayer() already uses on the line below its spell
        // clear, exposed so the restore can reset to a clean slate before re-adding. The
        // engine re-applies each ability on the next update, guarded by isSpellActive, so the
        // count after a restore is exactly one and cannot climb.
        // HARNESS: go to jail, exactly as the guard's "Go to jail" choice does (its result script is
        // GoToJail -> World::goToJail, mwscript/miscextensions.cpp). The first call forfeits the
        // bounty and confiscates stolen goods; World::update finishes it the next frame (prison
        // marker, the jail screen, days of rest and the clock). A headless client cannot click a
        // dialogue choice, and without this no scenario could reach jail at all (backlog 45).
        api["goToJail"] = [luaManager = context.mLuaManager]() {
            luaManager->addAction([] { MWBase::Environment::get().getWorld()->goToJail(); }, "MPGoToJail");
        };

        api["clearActiveSpells"] = [luaManager = context.mLuaManager]() {
            luaManager->addAction(
                [] {
                    MWWorld::Ptr player = MWBase::Environment::get().getWorld()->getPlayerPtr();
                    player.getClass().getCreatureStats(player).getActiveSpells().clear(player);
                },
                "MPClearActiveSpells");
        };

        // Backlog 256 (harness): spend a level on three attributes, the exact call the level-up
        // dialog's OK button makes (mwgui/levelupdialog.cpp onOkButtonClicked -> E5's extracted
        // MWMechanics::applyLevelup). A headless scenario cannot click the dialog; without this
        // no test can raise a guest's base health mid-session. Unknown attribute ids are
        // skipped rather than thrown: a typo in a scenario should fail its assertion, not the
        // engine.
        api["applyLevelup"] = [luaManager = context.mLuaManager](const sol::table& attrs) {
            std::vector<ESM::Attribute::AttributeID> ids;
            for (size_t i = 1; i <= attrs.size(); ++i)
            {
                sol::optional<std::string> name = attrs[i];
                if (!name)
                    continue;
                ESM::Attribute::AttributeID id(*name);
                if (ESM::Attribute::refIdToIndex(id) >= 0)
                    ids.push_back(id);
            }
            luaManager->addAction(
                [ids = std::move(ids)] { MWMechanics::applyLevelup(MWMechanics::getPlayer(), ids); },
                "MPApplyLevelup");
        };

        // Backlog 257: a journal entry stamped with the day it was EARNED. quest:addJournalEntry
        // stamps today (StampedJournalEntry::makeFromQuest reads the clock), and a session
        // rebuilds its whole journal from the server at join -- so every entry read as
        // written on the day of the relog. Same dedupe and index handling as addEntry
        // (Journal::addEntryStamped); only the stamp differs.
        // OT3-1063 (finding 011): `actorName`, the speaker the entry was written by (the server's
        // log keeps it), rebuilds the text as that speaker's dialogue wrote it (Journal::
        // addEntryNamed: %Name is the NPC's, not the player's). Absent or '': the player is the
        // actor, as before. `day` < 0: dated today (a live relay, not a replay). `quiet` (finding 2809):
        // without "Your journal has been updated", for the journal a login brings back.
        api["addJournalEntryAt"] = [luaManager = context.mLuaManager](std::string_view questId, int index, int day,
                                       int month, int dayOfMonth, sol::optional<std::string> actorName,
                                       sol::optional<bool> quiet) {
            ESM::RefId id = ESM::RefId::deserializeText(questId);
            std::string name = actorName.value_or(std::string());
            luaManager->addAction(
                [id, index, day, month, dayOfMonth, name, still = quiet.value_or(false)] {
                    MWBase::Environment::get().getJournal()->addEntryNamed(
                        id, index, name, day, month, dayOfMonth, still);
                },
                "MPAddJournalEntryAt");
        };

        // OT3-505: a journal TOPIC entry (the Topics tab) from stored references: topic id,
        // INFO id and the speaker's name, as journal(player).topics[*].entries gives them.
        // Journal::addTopic wants the speaking actor; a session rebuilding its journal at
        // join has none loaded (Journal::addTopicEntry). Unknown ids do nothing.
        api["addTopicEntry"] = [luaManager = context.mLuaManager](
                                   std::string_view topicId, std::string_view infoId, std::string_view actorName) {
            ESM::RefId topic = ESM::RefId::deserializeText(topicId);
            ESM::RefId info = ESM::RefId::deserializeText(infoId);
            std::string name(actorName);
            luaManager->addAction(
                [topic, info, name] { MWBase::Environment::get().getJournal()->addTopicEntry(topic, info, name); },
                "MPAddTopicEntry");
        };

        // M7 WorldMapExplored (PROTOCOL.md §M7): mark an exterior cell as discovered on the
        // world map. There is no Lua binding for map state in 0.52, and the only reachable
        // surface is GUI-side: WindowManager::addVisitedLocation (mwbase/windowmanager.hpp:243)
        // -> MapWindow, which is what the engine itself calls when the player enters a named
        // exterior cell (mwgui/windowmanagerimp.cpp:1181).
        //
        // The sibling call there, MapWindow::cellExplored, paints the ground from
        // `mLocalMapRender->getMapTexture(x, y)`, a texture that only exists for cells THIS client
        // has rendered: the painted ground travels as pictures (setWorldMapTiles below, OT3-2104).
        api["setMapExplored"]
            = [luaManager = context.mLuaManager](std::string_view cellName, int gridX, int gridY) {
                  std::string name(cellName);
                  luaManager->addAction(
                      [name, gridX, gridY] {
                          MWBase::Environment::get().getWindowManager()->addVisitedLocation(name, gridX, gridY);
                      },
                      "MPSetMapExplored");
              };

        // OT3-2133 (finding 558): the names ShowMap marked since the last take ("I have marked it on
        // your map"), and the same mark made again for a name the server kept.
        api["takeMapShown"] = [](sol::this_state state) {
            sol::table out(state, sol::create);
            int i = 1;
            for (std::string& name : takeMapShown())
                out[i++] = std::move(name);
            return out;
        };
        api["showMap"] = [luaManager = context.mLuaManager](std::string_view place) {
            if (place.empty())
                return; // an empty name would match every cell
            luaManager->addAction([name = std::string(place)] { showMapPlaces(name); }, "MPShowMap");
        };

        // OT3: clear the local-map fog of a cell this character explored in an earlier
        // session (LocalMap::revealCell). cellKey is shared.cellKeyOf's form.
        api["revealMapCell"] = [luaManager = context.mLuaManager](std::string_view cellKey) {
            std::string key(cellKey);
            luaManager->addAction(
                [key] { MWBase::Environment::get().getWindowManager()->revealMapCell(key); }, "MPRevealMapCell");
        };

        // OT3-2104 (finding 723): THE PAINTED PART OF THE WORLD MAP, one small picture per explored
        // exterior cell, base64 (GlobalMap::getTile / setTiles). A save game keeps the whole overlay;
        // online there is none, so the ground was blank again at every login. get: nil while the cell
        // is not painted yet (the overlay's copy lands a few frames after the cell is entered). set:
        // a list of {x=, y=, px=}; a cell painted since the page opened keeps its newer picture.
        api["getWorldMapTile"] = [](int x, int y) -> sol::optional<std::string> {
            const std::string pixels = MWBase::Environment::get().getWindowManager()->getWorldMapTile(x, y);
            if (pixels.empty())
                return sol::nullopt;
            return base64Encode(pixels);
        };
        api["setWorldMapTiles"] = [luaManager = context.mLuaManager](const sol::table& list) {
            std::vector<MWBase::WorldMapTile> tiles;
            for (std::size_t i = 1; i <= list.size(); ++i)
            {
                const sol::optional<sol::table> e = list[i];
                MWBase::WorldMapTile tile{};
                if (!e || !Base64::Base64::Decode((*e).get_or<std::string>("px", ""), tile.mPixels).empty())
                    continue; // Decode answers with what is wrong, or nothing
                tile.mX = (*e).get_or("x", 0);
                tile.mY = (*e).get_or("y", 0);
                tiles.push_back(std::move(tile));
            }
            luaManager->addAction(
                [tiles = std::move(tiles)] {
                    MWBase::Environment::get().getWindowManager()->setWorldMapTiles(tiles);
                },
                "MPSetWorldMapTiles");
        };

        // Finding 2820: HOW FAR A ROOM'S MAP WAS WALKED (LocalMap::takeWalked / setWalked), base64. take: {[cell key] = what}
        // of the rooms left since the last call and the one around the player.
        api["takeWalkedRooms"] = [](sol::this_state state) {
            sol::table out(state, sol::create);
            for (const auto& [key, data] : MWBase::Environment::get().getWindowManager()->takeWalkedRooms())
                out[key] = base64Encode(data);
            return out;
        };
        api["setWalkedRoom"] = [luaManager = context.mLuaManager](std::string_view cellKey, std::string_view text) {
            std::string data;
            if (!Base64::Base64::Decode(std::string(text), data).empty())
                return; // Decode answers with what is wrong, or nothing
            luaManager->addAction(
                [key = std::string(cellKey), data = std::move(data)] {
                    MWBase::Environment::get().getWindowManager()->setWalkedRoom(key, data);
                },
                "MPSetWalkedRoom");
        };

        // OT3-469: the QUICK KEYS and the custom MAP NOTES, which only a save game carried (MP
        // uses none), so every login started with neither. getQuickKeys: an array of the nine
        // assignable keys {type=0 item|1 spell|2 magic item|3 unassigned, id=record id}
        // (ESM::QuickKeys, key 10 is always hand-to-hand and never stored). setQuickKeys runs
        // the save game's own restore (QuickKeysMenu::setKeys): an item not in the inventory
        // is shown from its record, as after a save load. Queued; call it once the inventory
        // has landed. getMapNotes / setMapNotes: {cell=cell id (serialized), x=, y=, note=};
        // set replaces every note.
        api["getQuickKeys"] = [](sol::this_state state) {
            sol::table out(state, sol::create);
            const ESM::QuickKeys keys = MWBase::Environment::get().getWindowManager()->getQuickKeys();
            int i = 1;
            for (const ESM::QuickKeys::QuickKey& key : keys.mKeys)
            {
                sol::table e(state, sol::create);
                e["type"] = static_cast<int>(key.mType);
                if (!key.mId.empty())
                    e["id"] = key.mId.serializeText();
                out[i++] = e;
            }
            return out;
        };
        api["setQuickKeys"] = [luaManager = context.mLuaManager](const sol::table& list) {
            ESM::QuickKeys keys;
            for (size_t i = 1; i <= list.size() && i <= 9; ++i)
            {
                ESM::QuickKeys::QuickKey key;
                key.mType = ESM::QuickKeys::Type::Unassigned;
                sol::optional<sol::table> e = list[i];
                if (e)
                {
                    const int type = (*e).get_or("type", 3);
                    const std::string id = (*e).get_or<std::string>("id", "");
                    if (type >= 0 && type <= 2 && !id.empty())
                    {
                        key.mType = static_cast<ESM::QuickKeys::Type>(type);
                        key.mId = ESM::RefId::deserializeText(id);
                    }
                }
                keys.mKeys.push_back(key);
            }
            luaManager->addAction(
                [keys = std::move(keys)] { MWBase::Environment::get().getWindowManager()->setQuickKeys(keys); },
                "MPSetQuickKeys");
        };
        api["getMapNotes"] = [](sol::this_state state) {
            sol::table out(state, sol::create);
            int i = 1;
            for (const ESM::CustomMarker& marker : MWBase::Environment::get().getWindowManager()->getCustomMarkers())
            {
                sol::table e(state, sol::create);
                e["cell"] = marker.mCell.serializeText();
                e["x"] = marker.mWorldX;
                e["y"] = marker.mWorldY;
                e["note"] = marker.mNote;
                out[i++] = e;
            }
            return out;
        };
        api["setMapNotes"] = [luaManager = context.mLuaManager](const sol::table& list) {
            std::vector<ESM::CustomMarker> markers;
            for (size_t i = 1; i <= list.size(); ++i)
            {
                sol::optional<sol::table> e = list[i];
                if (!e)
                    continue;
                const std::string cell = (*e).get_or<std::string>("cell", "");
                if (cell.empty())
                    continue;
                ESM::CustomMarker marker;
                marker.mCell = ESM::RefId::deserializeText(cell);
                marker.mWorldX = (*e).get_or("x", 0.f);
                marker.mWorldY = (*e).get_or("y", 0.f);
                marker.mNote = (*e).get_or<std::string>("note", "");
                markers.push_back(std::move(marker));
            }
            luaManager->addAction(
                [markers = std::move(markers)] {
                    MWBase::Environment::get().getWindowManager()->setCustomMarkers(markers);
                },
                "MPSetMapNotes");
        };

        // Every menu window for a character past chargen. Two ways to lose one for good:
        // chargen's disallowAll (statemanagerimp.cpp:176) is only undone by the census
        // scripts' Enable*Menu, and toggleVisible (a menu-mode click on a HUD icon, a
        // double-click on the title bar) PERSISTS "inventory hidden" & co. in settings.cfg,
        // which IDBFS keeps across every reload. The console that could undo either is off in MP.
        api["allowAllWindows"] = [luaManager = context.mLuaManager]() {
            luaManager->addAction(
                [] {
                    MWBase::WindowManager* wm = MWBase::Environment::get().getWindowManager();
                    wm->allow(MWGui::GW_ALL);
                    wm->unhideAll();
                },
                "MPAllowAllWindows");
        };

        // M8 ConsoleCommand (PROTOCOL.md §M8): run MWScript console text on this client.
        // There is NO vanilla Lua binding for that — onConsoleCommand is a *handler* for
        // commands the player types, not an executor — and the only public entry point is
        // WindowManager::executeInConsole(path), which runs a file line by line. So write
        // the payload to a scratch file (MEMFS under emscripten) and hand it over: the
        // engine's own compiler and error reporting stay in charge.
        api["runConsole"] = [](std::string_view script) {
            std::filesystem::path path = std::filesystem::temp_directory_path() / "omwmp_console.txt";
            {
                std::ofstream out(path, std::ios::binary | std::ios::trunc);
                if (!out)
                    throw std::runtime_error("cannot open the console scratch file");
                out << script << "\n";
            }
            MWBase::Environment::get().getWindowManager()->executeInConsole(path);
        };

        // Golden-vector dump (server codec tests): LSER-encode any serializable value -> base64.
        api["debugSerialize"] = [serializer = context.mSerializer](const sol::object& data) {
            return base64Encode(LuaUtil::serialize(data, serializer));
        };

        // E5/PHASE 3: mp.correctSelf(dx, dy, dz) — the smooth reconciliation primitive for
        // the LOCAL player. It accumulates a physics offset that the NEXT physics step
        // applies and collision-resolves (MWPhysics::Actor::adjustPosition); it never
        // teleports, never resets physics state, and never fires objectTeleported.
        //
        // THE CAP IS LOAD-BEARING, not a nicety: the offset itself does not respect
        // collision — the following step does — so an uncapped correction can push the
        // player through geometry before physics gets a say. Anything larger than the cap
        // is the hard-threshold snap's job (teleport, with puppet.lua's cooldowns).
        api["correctSelf"] = [luaManager = context.mLuaManager](float dx, float dy, float dz) {
            constexpr float maxCorrectPerCall = 48.f; // world units; ~15-30 Hz callers
            osg::Vec3f off(dx, dy, dz);
            const float len = off.length();
            if (!(len > 0.f)) // also rejects NaN payloads from the network
                return;
            if (len > maxCorrectPerCall)
                off *= maxCorrectPerCall / len;
            luaManager->addAction(
                [off] {
                    MWBase::World* world = MWBase::Environment::get().getWorld();
                    world->adjustActorPosition(world->getPlayerPtr(), off);
                },
                "MPCorrectSelf");
        };

        // mp.setSelfCollisionBody(on): whether OTHER actors collide with this process's player.
        // For the SIM PEER's own dummy player only. It stands 200 u beside whichever real player
        // anchors a cell (global.lua MP_SimAnchors) and no client ever sees it, yet its capsule
        // blocked the avatars: players were held back and rubber-banded against something that
        // was not on their screen, on paths, bridges and door exits they had just walked. The
        // console's TCL is no help here -- it deliberately keeps the body solid to others
        // (PhysicsSystem::toggleCollisionMode). Queued like correctSelf; idempotent in the engine.
        api["setSelfCollisionBody"] = [luaManager = context.mLuaManager](bool on) {
            luaManager->addAction(
                [on] {
                    MWBase::World* world = MWBase::Environment::get().getWorld();
                    world->enableActorCollision(world->getPlayerPtr(), on);
                },
                "MPSelfCollisionBody");
        };

        // SIM ANCHORS. The server tells this process which regions to keep simulated: one
        // anchor per player, as {x, y, z} WORLD POSITIONS (the player's live pose). Only the
        // sim peer is ever sent them — a normal client passes nothing and behaves exactly as
        // before, with the player as the sole anchor.
        //
        // Positions, not grid coordinates: a cell-centre anchor covered its own cell but
        // reached only ~3072 units into any neighbour against the 7168 processing range, so
        // a player near a cell edge sat beside loaded-but-frozen actors. Anchoring on the
        // player's actual position makes coverage identical to single-player.
        //
        // This is what lets ONE headless engine simulate several parts of the world. Without
        // it a peer can only ever hold the region its own avatar stands in, so covering players
        // spread across the map costs a whole ~450 MB engine process per region.
        // `interiors` is a second, optional list of interior cell NAMES. An interior has no
        // grid coordinate, so it cannot ride in the anchor list — and without it a peer could
        // only ever simulate the one room its own avatar stood in, which left every indoor
        // player unsimulated (Morrowind's opening is entirely indoors).
        // An anchor with `idle = true` (OT3-288) is a cell the server holds after its last player
        // left: the engine keeps that one cell loaded and nothing around it (Scene::setSimAnchors).
        api["setSimAnchors"] = [](const sol::table& anchors, const sol::optional<sol::table>& interiors) {
            std::vector<osg::Vec3f> out;
            std::vector<osg::Vec3f> idle;
            out.reserve(anchors.size());
            for (std::size_t i = 1; i <= anchors.size(); ++i)
            {
                const sol::optional<sol::table> a = anchors[i];
                if (!a)
                    continue;
                const sol::optional<float> x = (*a)["x"];
                const sol::optional<float> y = (*a)["y"];
                const sol::optional<float> z = (*a)["z"];
                const sol::optional<bool> isIdle = (*a)["idle"];
                if (x && y)
                    (isIdle.value_or(false) ? idle : out).emplace_back(*x, *y, z.value_or(0.f));
            }
            std::vector<ESM::RefId> rooms;
            if (interiors)
            {
                rooms.reserve(interiors->size());
                for (std::size_t i = 1; i <= interiors->size(); ++i)
                {
                    const sol::optional<std::string> name = (*interiors)[i];
                    if (name && !name->empty())
                        rooms.push_back(ESM::RefId::stringRefId(*name));
                }
            }
            MWBase::Environment::get().getWorld()->setSimAnchors(out, rooms, idle);
        };

        // Finding 1412, sim peer only: the cells loaded since the last call (their scripts wait), and the
        // word that the server's record of one is applied (they run).
        api["takeLoadedCells"] = [luaManager = context.mLuaManager](sol::this_state state) {
            sol::table out(state, sol::create);
            for (const std::string& key : takePeerLoadedCells())
                out.add(key);
            return out;
        };
        api["cellRecorded"] = [](std::string_view cellKey) { peerCellRecorded(cellKey); };

        // THE PAGE BRIDGE (PROTOCOL.md client contract). Three calls, all production:
        //   mp.set(key, value)      Lua -> page: one string in window.omw.state[key]; the page
        //                           polls and renders from it.
        //   mp.emit(name, json)     Lua -> page: an event (window.omw.emit), 'ack' among them.
        //   mp.pollCommands()       page -> Lua: drains window.omw.queue WHOLE and returns it
        //                           as a JSON array of {id, text}. Every entry is acked.
        // The old shape was a single Module.__omwMPCmd slot read once per frame, and a page
        // that queued two commands in one frame silently lost one -- s51's "my attacks do
        // nothing" was the harness overwriting its own hits. A queue cannot clobber, and an
        // ack tells the sender the command was actually run, not merely handed over.
#ifdef __EMSCRIPTEN__
        api["set"] = [](std::string_view key, std::string_view value) {
            std::string keyStr(key), valueStr(value);
            EM_ASM(
                {
                    try
                    {
                        var w = (typeof window !== 'undefined') ? window : self;
                        // No object literal here: EM_ASM is a variadic macro, and a comma
                        // at brace level splits the JavaScript into macro arguments.
                        if (!w.omw)
                            w.omw = {};
                        if (!w.omw.state)
                            w.omw.state = {};
                        w.omw.state[UTF8ToString($0)] = UTF8ToString($1);
                    }
                    catch (e)
                    {
                    }
                },
                keyStr.c_str(), valueStr.c_str());
        };
        api["emit"] = [](std::string_view name, std::string_view payload) {
            std::string nameStr(name), payloadStr(payload);
            EM_ASM(
                {
                    try
                    {
                        var w = (typeof window !== 'undefined') ? window : self;
                        if (w.omw && w.omw.emit)
                            w.omw.emit(UTF8ToString($0), JSON.parse(UTF8ToString($1)));
                    }
                    catch (e)
                    {
                    }
                },
                nameStr.c_str(), payloadStr.c_str());
        };
        // M8 session resume: the ticket has to outlive the PAGE, not just the socket —
        // a browser reload is the canonical "rejoin in place" case. sessionStorage survives
        // a reload of THIS tab and nothing else (#284): localStorage was shared across tabs,
        // so a second tab (or character) on the same browser picked up the first tab's token
        // and the two sessions fought over one resume. The token is a short-lived, single-use,
        // server-revocable credential scoped to this origin.
        api["setResumeToken"] = [](std::string_view token) {
            std::string tokenStr(token);
            EM_ASM(
                {
                    try
                    {
                        var t = UTF8ToString($0);
                        if (t)
                            sessionStorage.setItem('omwmp:resume', t);
                        else
                            sessionStorage.removeItem('omwmp:resume');
                    }
                    catch (e)
                    {
                    }
                },
                tokenStr.c_str());
        };
        api["getResumeToken"] = []() -> std::string {
            char* token = static_cast<char*>(EM_ASM_PTR({
                try
                {
                    var t = sessionStorage.getItem('omwmp:resume');
                    return t ? stringToNewUTF8(t) : 0;
                }
                catch (e)
                {
                    return 0;
                }
            }));
            if (!token)
                return {};
            std::string out(token);
            std::free(token);
            return out;
        };
        // OT3-1063 finding 405: the outbox's un-acknowledged durable tail (outbox.lua), written
        // through on every change so a closed or crashed tab leaves it for the next page's first
        // Welcome to replay. localStorage, keyed per character: it must outlive the TAB (unlike
        // the resume token), and a WebSocket cannot be flushed from pagehide. Empty clears it.
        api["setOutboxJournal"] = [](std::string_view character, std::string_view journal) {
            std::string charStr(character);
            std::string journalStr(journal);
            EM_ASM(
                {
                    try
                    {
                        var k = 'omwmp:outbox:' + UTF8ToString($0);
                        var j = UTF8ToString($1);
                        if (j)
                            localStorage.setItem(k, j);
                        else
                            localStorage.removeItem(k);
                    }
                    catch (e)
                    {
                    }
                },
                charStr.c_str(), journalStr.c_str());
        };
        api["getOutboxJournal"] = [](std::string_view character) -> std::string {
            std::string charStr(character);
            char* journal = static_cast<char*>(EM_ASM_PTR(
                {
                    try
                    {
                        var j = localStorage.getItem('omwmp:outbox:' + UTF8ToString($0));
                        return j ? stringToNewUTF8(j) : 0;
                    }
                    catch (e)
                    {
                        return 0;
                    }
                },
                charStr.c_str()));
            if (!journal)
                return {};
            std::string out(journal);
            std::free(journal);
            return out;
        };
        api["pollCommands"] = [](sol::this_state state) -> sol::object {
            // Drains window.omw.queue whole: a JSON array of {id, text}, or nil when empty.
            char* cmd = static_cast<char*>(EM_ASM_PTR({
                try
                {
                    var w = (typeof window !== 'undefined') ? window : self;
                    var q = w.omw && w.omw.queue;
                    if (!q || !q.length)
                        return 0;
                    var batch = q.splice(0, q.length);
                    return stringToNewUTF8(JSON.stringify(batch));
                }
                catch (e)
                {
                    return 0;
                }
            }));
            if (!cmd)
                return sol::nil;
            sol::object res = sol::make_object(state, std::string_view(cmd));
            std::free(cmd);
            return res;
        };
#else
        api["set"] = [](std::string_view, std::string_view) {};
        api["emit"] = [](std::string_view, std::string_view) {};
        api["pollCommands"] = []() { return sol::nil; };
        api["setResumeToken"] = [](std::string_view) {};
        api["getResumeToken"] = []() { return std::string(); };
        api["setOutboxJournal"] = [](std::string_view, std::string_view) {};
        api["getOutboxJournal"] = [](std::string_view) { return std::string(); };
#endif

        return LuaUtil::makeReadOnly(api);
    }
}
