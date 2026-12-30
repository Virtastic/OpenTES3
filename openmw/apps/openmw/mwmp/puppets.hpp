#ifndef OPENMW_MWMP_PUPPETS_H
#define OPENMW_MWMP_PUPPETS_H

#include <chrono>
#include <cstddef>
#include <cstdint>
#include <functional>
#include <optional>
#include <map>
#include <set>
#include <string>
#include <string_view>
#include <utility>
#include <vector>

#include <components/esm/refid.hpp>
#include <components/esm3/refnum.hpp>

#include "lagrewind.hpp"
#include "bodyflash.hpp" // OT3-3667
#include "wornroll.hpp"

namespace MWWorld
{
    class CellStore;
    class Ptr;
}

// WHO OWNS AN ACTOR'S DAMAGE, asked synchronously from C++.
//
// In multiplayer an actor a remote peer simulates is a PUPPET here: its position and stats are
// pushed to us, and anything we do to it locally is a guess that the owner will overwrite. For
// MELEE that is already handled in Lua — the engine hands damage application to
// `omw/combat/local.lua` via the `Hit` event, so `scripts/mp/puppet.lua` intercepts it, returns
// false to cancel, and forwards the raw attack to the owner.
//
// MAGIC HAS NO SUCH SEAM. `mwmechanics/spelleffects.cpp` applies harmful effects in C++ with
// `adjustDynamicStat`, and the only Lua notification on that path (`Class::onHit`) returns void
// and is queued, so a script cannot veto it. The result was that spell damage never travelled:
// the caster's client damaged its own puppet copy, the owner never heard, and the health bar
// snapped back on the next stats push. Casting at anything did nothing.
//
// This is the missing seam, and it is deliberately a QUERY rather than a callback: the damage
// site needs an answer in the same call, and LuaManager's event path is asynchronous. Lua marks
// puppets as it attaches and detaches them; the damage site asks, skips its local application,
// and leaves the effect here for Lua to drain and forward on the next frame.
namespace MWMP
{
    /** Mark/unmark an actor as remotely simulated. Called from `mp.setPuppet` in Lua. */
    void setPuppet(ESM::RefNum ref, bool on);

    /** True when this actor's damage belongs to somebody else. Safe to call every effect tick. */
    bool isPuppet(ESM::RefNum ref);

    /** Finding 1467 (pagefight.hpp): a blow or a spell of this engine does nothing to this body, marked or not yet, and
     *  finding 2139: nor while the simulator is away. */
    bool isHurtElsewhere(const MWWorld::Ptr& target);
    /** Finding 1789 (pagefight.hpp onlyShown): what this actor strikes, shoots and casts here is a picture. */
    bool isOnlyShown(const MWWorld::Ptr& actor);

    /** Finding 1902: this copy had its weapon (or its hands, or a spell) ready before this player came. Its next drawing is
     *  not played (CharacterController::updateWeaponState): the weapon is in the hand, as for a body loaded that way. Once. */
    void noteStandsReady(ESM::RefNum ref);
    bool takeStandsReady(ESM::RefNum ref);

    /** Findings 1433, 1901 (pagefight.hpp judgesOwnFights): false for a page's copy of the simulator's actor, marked or not
     *  yet: the simulator decides whom it fights. */
    bool judgesItsFights(const MWWorld::Ptr& actor);
    /** A fight this engine began by itself (MechanicsManager::startCombat): kept for a page's actor that
     *  is no copy yet. */
    void noteOwnFight(ESM::RefNum ref);
    void forgetOwnFight(ESM::RefNum ref);
    /** The actor is about to become a copy: true when it holds a fight only this page had begun. */
    bool becomesCopy(ESM::RefNum ref);

    /** WHICH puppets are PLAYERS (backlog 342). A client's puppet of another player's body and
     *  its puppet of an NPC the holder simulates sit in the same registry; the crime, witness
     *  and sneak exemptions used to tell them apart by "no content file", which is also true
     *  of every runtime-spawned NPC puppet (levelled, PlaceAtPC) -- no crime to assault, never
     *  a witness. puppet.lua marks the player ones (it knows its playerId); setPuppet(ref,
     *  false) unmarks both. */
    void setPlayerPuppet(ESM::RefNum ref, bool on, int playerId = 0);
    bool isPlayerPuppet(ESM::RefNum ref);

    /** OT3-1063 finding 577: the take-off speed (u/s) of the last jump of the player behind this
     *  copy, as their own engine worked it out; Npc::getJump uses it for the copy. 0: none yet. */
    void setPuppetJump(ESM::RefNum ref, float speed);
    float puppetJump(ESM::RefNum ref);

    /** OT3-3331: where the owner of a copy looks, while the copy itself is held at another pitch: one that flies or
     *  swims is moved along its pitch (puppet.lua, finding 380), so an archer's lean (copyaim.hpp) cannot read it there.
     *  Said with every order of the controls (mp.puppetControls), nullopt whenever the two are the same. */
    void setPuppetLook(ESM::RefNum ref, std::optional<float> pitch);
    /** The pitch a body leans by: `held`, its own, unless setPuppetLook said another. */
    float leanPitch(ESM::RefNum ref, float held);

    /** OT3-3165: where in its stride the creature behind this copy is (stride.hpp) at the moment the copy shows, and how
     *  many turns a second it makes. Said with every order of the controls; nullptr when nothing was said. */
    struct PuppetStride
    {
        float mStride;
        float mRate;
    };
    void setPuppetStride(ESM::RefNum ref, std::optional<float> stride, std::optional<float> rate);
    const PuppetStride* puppetStride(ESM::RefNum ref);

    /** Finding 533, clients: an item another player carries (it is on this client's puppet of them).
     *  Its local script is not run here: OnPCEquip is ours alone, so the script would say "not
     *  worn" for our own copy too (itemscript.hpp). False on the peer. */
    bool isOthersItem(const MWWorld::Ptr& item);
    /** Finding 1451, clients: the marks (itemscript.hpp sWornMarks) the local player wears now. Asked once a
     *  frame, before the local scripts run; 0 for nearly everybody, and on the peer and alone always. */
    unsigned ownWornMarks();
    /** ... and only when it is not 0: `item` lies about, or is a second one in the pack, and its script would
     *  say "not worn" over the one the local player wears. */
    bool clearsOwnWornMark(unsigned wornMarks, const ESM::RefId& script, const MWWorld::Ptr& item);
    /** Finding 2907, clients and the peer: a script about the place its thing lies at (itemscript.hpp sScriptsOfAPlace),
     *  on a thing that is somewhere else: in a pack, a shop, a chest, or laid down by somebody. */
    bool isAwayFromItsPlace(const ESM::RefId& script, const MWWorld::Ptr& item);
    /** OT3-1538: an effect on a puppet that is its OWNER's own active spell, mirrored so the body
     *  shows it (global.lua MP_AvatarActiveSpells on a player puppet, actors.lua MP_ActorEffects on
     *  an NPC puppet: added from Lua, the puppet itself as caster). spelleffects.cpp applies it like any local effect (its magnitude reaches the
     *  puppet's MagicEffects, so Invisibility/Chameleon fade the body) instead of forwarding it as
     *  a hit. Pure, so the predicate is testable on its own. */
    bool isOwnerEffectMirror(bool puppet, bool casterIsTarget, bool luaAdded);
    /** OT3-2670: a copy's own lasting fade is no hit either. The game's ghosts have an ability for it
     *  (Chameleon 50 or 60). A copy marked before its first update (every creature the peer spawns) had it swallowed by
     *  the seam: a Dwemer ghost of a levelled list stood there almost solid (its mesh alone is 0.9; an ancestor ghost's
     *  0.45 hid the fault). Only the two effects that fade a body: the other abilities stay the holder's. */
    bool isOwnLastingFade(bool puppet, bool casterIsTarget, bool fromSpellBook, bool fades);
    /** OT3-1063 (finding 480), CLIENT: our own Cure Common / Cure Blight Disease on an NPC's or a creature's
     *  puppet also takes the disease off OUR copy. The holder's copy gets the forwarded cast, but its spell
     *  book is never sent back, and a client-class script polls GetBlightDisease / GetCommonDisease on ours
     *  (the kwama queens: HT_MineCure 70, HH_Stronghold 140, IL_GnisisBlight 50). Every character cures their own
     *  copy, so nobody's cure finishes another's quest. Not a friend's puppet: finding 260 reports that. */
    bool curesOwnCopy(bool byLocalPlayer, bool playerPuppet);
    /** Finding 2682, CLIENT: what a script's GetHealth is told about somebody of the game's files in a place that is not
     *  loaded. Our copy there (`own`, `full` = its maximum) is out of the files after a login, or as it was when we
     *  left; `deaths`, the character's own count of that person's deaths, is kept. */
    float farHealth(float own, float full, int deaths);
    /** OT3-1063 (finding 022), CLIENT: the player id a player puppet stands in for (puppet.lua
     *  passes it to setPlayerPuppet), 0 when it is none or was not said. The client's twin of
     *  avatarPlayer: the party rules (mwmp/friendlyfire.hpp) need the friend behind the body. */
    int playerOfPuppet(ESM::RefNum ref);
    /** OT3-1063 (finding 022), CLIENT: this client's own player id (global.lua, from the session),
     *  0 = unknown or the sim peer. getPlayer()'s id in the party table (setPlayerParties). */
    void setLocalPlayer(int playerId);
    int localPlayer();

    /** OT3-356: WHAT THE HOLDER'S COPY IS DOING. A puppet runs no AI, so GetCurrentAIPackage read
     *  its empty sequence and GetTarget its absent combat target: an escort script polling either
     *  on a client never progressed. The holder's current package type (AiPackageTypeId, -1 =
     *  none) and combat target ("" = none, "player" = this client's own player, else the target's
     *  record id, serialized) are mirrored here by `mp.setPuppetAiState` (actors.lua, the
     *  ActorDisposition beat's `ap`); aiextensions.cpp reads them for a puppet. Forgotten with
     *  the puppet. */
    void setPuppetAiState(ESM::RefNum ref, int package, std::string target);
    /** False when nothing was mirrored for `ref` (then the engine's own state stands). */
    bool puppetAiState(ESM::RefNum ref, int& package, std::string& target);
    /** Finding 1064: the package the holder's last "done" was about (AiPackageTypeId, -1 = not said). Kept when the
     *  puppet goes, as the flag on the actor is (OT3-3620). */
    void setPuppetDonePackage(ESM::RefNum ref, int package);
    /** What GetCurrentAIPackage says of a puppet whose holder says `said` (donepackage.hpp). */
    int puppetPackageAsRead(ESM::RefNum ref, int said, bool done);
    /** OT3-3620: what GetAiPackageDone says of a puppet: not a "done" from before the walk it is on (donepackage.hpp). */
    bool puppetDoneAsRead(ESM::RefNum ref, bool flag);
    /** Finding 1233: the holder says this NPC follows or escorts a player, whoever that is (`ap.w`; the package
     *  itself is told to its leader alone, OT3-530). It stops no player (bodypass.hpp). */
    void setPuppetCompanion(ESM::RefNum ref, bool on);
    bool isPuppetCompanion(ESM::RefNum ref);
    /** Finding 1752: the holder says this guard is on its way to arrest a player (`ap.ch`); finding 1905: or that it
     *  fights somebody (`ap.tp`, `ap.tr`). The chase itself is on no copy (finding 561). */
    void setPuppetChasing(ESM::RefNum ref, bool on);
    /** Somebody whose real self has no eye for passers-by: it walks with a player or goes to arrest one. The original
     *  has it greet nobody and say no idle line; its copy knows of neither package. */
    bool isPuppetBusy(ESM::RefNum ref);
    /** Finding 1905: somebody else simulates this body and has not said yet what it is doing (`ap`). */
    bool doingsUnheard(const MWWorld::Ptr& actor);

    /** Finding 1232, SIM PEER: this NPC has tried to get on and could not, just now: for a second it walks past
     *  people (bodypass.hpp). Main thread. */
    void noteHeldUp(ESM::RefNum ref);
    bool isHeldUp(ESM::RefNum ref);

    /** Forget every puppet — session loss, world switch. */
    void clearPuppets();

    // AVATARS: THE OTHER HALF OF THE SAME IDEA.
    //
    // On the SIM PEER a player's body is an AVATAR -- an NPC object driven by that player's
    // input. Engine code that reacts to "the player" finds `getPlayer()`, which on the peer is
    // its own idle dummy standing wherever it was parked, so nothing in the world ever reacts
    // to a real person. Crime pursuit was the visible case: a player could rob a shop in front
    // of a guard and be ignored, because the guard checked a bounty belonging to nobody.
    //
    // The bounty is kept HERE rather than on the avatar's NpcStats because bounty is a
    // player-only concept in the engine (`types.Player.setCrimeLevel` is global-context and
    // player-only in Lua, and NpcStats::setBounty is not exposed for arbitrary actors). This
    // registry is the MP-shaped place for an MP-shaped fact.

    /** Mark/unmark an actor as a player's avatar. Called from `mp.setAvatar` in Lua. */
    void setAvatar(ESM::RefNum ref, bool on);

    /** True when this actor is a player's avatar on the sim peer. */
    bool isAvatar(ESM::RefNum ref);

    /** OT3-663: every avatar in the registry (sim peer; empty elsewhere), wherever its body is,
     *  including a body moved into a cell the peer has not inserted yet (out of mActors). */
    std::vector<ESM::RefNum> avatarRefs();

    /** Finding 613: changes whenever isAvatar's answer for any ref may have (Actors keeps the list
     *  of avatar bodies until then). */
    std::uint64_t avatarGeneration();

    /** The avatar is protected (a revive's window, avatars.lua). Peer AI does not START a fight
     *  with it (Actors::engageCombat call site); a fight already running is untouched. OT3-535
     *  decision 4: a player's menu (the server's busy) no longer sets it: busy is social only.
     *  Cleared with the avatar (setAvatar false). Finding 2430: `untilBlow`, the avatar's own first blow or hostile spell
     *  (noteAvatarHit) ends it as well; then avatarStruck, until it is set anew (avatarbusy.hpp). */
    void setAvatarBusy(ESM::RefNum ref, bool busy, bool untilBlow = false);
    bool isAvatarBusy(ESM::RefNum ref);
    bool avatarStruck(ESM::RefNum ref);

    /** Finding 2430, SIM PEER ([rules] deathEndsAggro, OPENMW_MP_DEATH_ENDS_AGGRO not "0"): AN ENEMY THAT WAS FIGHTING A PLAYER WHEN
     *  THEY DIED IS DONE WITH THEM (donewith.hpp): it begins no fight with them on its own account. Kept for the original and
     *  the character, so it holds for a private copy, for a rebuilt body and over a logout. `actor`: the enemy, a copy or not. */
    enum class Meeting;
    bool deathEndsAggro();
    void noteDoneWith(ESM::RefNum actor, ESM::RefNum avatar);
    bool anyDoneWith(ESM::RefNum actor); // with anybody: asked first, once per actor
    bool isDoneWith(ESM::RefNum actor, ESM::RefNum avatar);
    /** ...and the player's first blow at it is no crime (until they pay for the crimes it may have fought them over). */
    bool doneWithExcuses(ESM::RefNum actor, ESM::RefNum avatar);
    /** They attack it, or somebody orders a fight between them. */
    void endDoneWith(ESM::RefNum actor, ESM::RefNum avatar);
    /** `meeting(the body of the enemy that player sees, their body)`; not asked for a player who is not in the world. */
    void tickDoneWith(float seconds, const std::function<Meeting(ESM::RefNum, ESM::RefNum)>& meeting);

    /** OT3-478, SIM PEER: THREAT-LITE. An NPC with several player bodies to fight picked the
     *  NEAREST (aisequence.cpp), so a party could not tank: whoever stood closest drew the blows.
     *  The peer remembers which avatar last swung at (or cast on) each actor; the combat target
     *  choice then counts that avatar, and the target the actor already fights, as closer than
     *  they are (aisequence.cpp). noteAvatarHit is called from the hit handlers (npc.cpp,
     *  creature.cpp); lastAvatarAttacker returns an unset RefNum when nobody hit it within
     *  `maxAgeSec`. threatRuleOn: the sim peer with OPENMW_MP_THREAT not "0" (the server's
     *  [simPeer] threatRule); false everywhere else, so clients and singleplayer keep vanilla. */
    void noteAvatarHit(ESM::RefNum victim, ESM::RefNum avatar);
    ESM::RefNum lastAvatarAttacker(ESM::RefNum victim, float maxAgeSec);
    bool threatRuleOn();

    /** OT3-294: the avatar is downed or inside a revive's protection window. Harmful magic does
     *  not touch it (spelleffects.cpp treats it as the player's god mode does), so one spell
     *  cannot take a just-revived player from 25% to 0 in a frame. Hits are vetoed in Lua
     *  (avatar.lua). Set from `mp.setAvatarUnharmed`; cleared with the avatar (setAvatar false). */
    void setAvatarUnharmed(ESM::RefNum ref, bool on);
    bool isAvatarUnharmed(ESM::RefNum ref);

    /** OT3-916: the avatar's owner declares feet above its cell's water (fallheal.lua ownerDry), so
     *  the body does not drown (actors.cpp updateDrowning keeps its breath full): a placed body the
     *  peer's physics lost under a floor must not drown a player who stands dry. Set every second
     *  from `mp.setAvatarDry` (avatars.lua fallHealTick, WoW model only); cleared with the avatar. */
    void setAvatarDry(ESM::RefNum ref, bool on);
    bool isAvatarDry(ESM::RefNum ref);

    /** OT3-943: THE AVATAR'S WATER IS ITS OWNER'S. A water lever's level (Tribunal's Forgotten
     *  Sewer crank, the Temple Sewers West torch lever) is the character's who pulled it: their
     *  own client runs the script and moves its own water (DECISIONS-V2 OT3-943). The owner
     *  declares that level (scripts/mp/ownwater.lua -> CellWater -> AvatarWater), and avatars.lua
     *  sets it here for the cell (`cell`, the cell record's id) the body stands in; nullopt clears
     *  it. avatarOwnWater answers only for that same cell, so a body that moved on never reads a
     *  stale level. Read by World::isUnderwater and PhysicsSystem::prepareSimulation through
     *  mwworld/waterplane.hpp actorWaterLevel; cleared with the avatar. Main thread only. */
    void setAvatarWater(ESM::RefNum ref, const ESM::RefId& cell, std::optional<float> level);
    std::optional<float> avatarOwnWater(ESM::RefNum ref, const ESM::RefId& cell);

    /** OT3-348: the avatar's owner is a KNOWN werewolf (their PCKnownWerewolf global). That global
     *  is per character and never reaches the peer, whose own copy stays 0, so NPCs there never
     *  added iWerewolfFightMod against a found-out werewolf in human form (combat.cpp
     *  isAggressive). Set from `mp.setAvatarKnownWerewolf` (avatars.lua, AvatarState `kw`). */
    void setAvatarKnownWerewolf(ESM::RefNum ref, bool on);
    bool isAvatarKnownWerewolf(ESM::RefNum ref);

    /** Finding 1781: true while a login puts a stored werewolf back into their form. A save game does that without
     *  asking who is watching; here it is the transformation itself, whose witnesses make a known werewolf. */
    bool isWolfFormRestoring();
    struct WolfFormRestore
    {
        explicit WolfFormRestore(bool on);
        ~WolfFormRestore();
        WolfFormRestore(const WolfFormRestore&) = delete;
        WolfFormRestore& operator=(const WolfFormRestore&) = delete;
    };

    /** Finding 2501 (quietturn.hpp): the player's next change back from the wolf, within two minutes, has no witnesses;
     *  setWerewolf asks once for each change of the player's form. */
    void announceQuietTurn();
    bool takeQuietTurn(bool werewolf);

    /** OT3-1063 finding 620: the actors (record id -> Fight value) this avatar's character has calmed
     *  from afar: a dialogue-started script's SetFight on NPCs of another cell (the player's own side at
     *  Shishi and Odirniran). getFightTerm uses the value in place of a higher base Fight toward this
     *  avatar only; everybody else meets the actor as the content sets it. Replaces the avatar's
     *  list; set from `mp.setAvatarCalms` (avatars.lua, the server's AvatarCalms). */
    void setAvatarCalms(ESM::RefNum avatar, std::map<ESM::RefId, int> calms);
    std::optional<int> avatarCalm(ESM::RefNum avatar, const ESM::RefId& actor);

    /** Finding 2556, SIM PEER: whom a quest has set on this avatar's player, or on a friend of theirs beside them, by the
     *  original's ref. He may stand calm until the server gives the order again; in the original he would be in the fight,
     *  so a blow at him or at a copy of him is no assault (canCommitCrimeAgainst). Replaces the avatar's list; set from
     *  `mp.setAvatarFoes` (avatars.lua, the server's QuestFoes). */
    void setAvatarFoes(ESM::RefNum avatar, std::set<ESM::RefNum> foes);
    bool isAvatarFoe(ESM::RefNum avatar, ESM::RefNum actor);

    /** Finding 596: the claws of the owner's werewolf form (their WerewolfClawMult global: 25, or 35
     *  after Hircine's first dream). Per character like the flag above; the peer's own global stays
     *  the game's 25. nullopt = no value of their own. Set from `mp.setAvatarClawMult` (avatars.lua,
     *  AvatarState `claw`), read by combat.cpp getHandToHandDamage. */
    void setAvatarClawMult(ESM::RefNum ref, std::optional<float> mult);
    std::optional<float> avatarClawMult(ESM::RefNum ref);

    /** Under the WoW model ([limits] clientAuthority) the peer PLACES each avatar on its owner's
     * poses instead of walking it, and the owner's own engine measures every real fall and claims
     * it (hp.fall). Set from `mp.setAvatarsPlaced` (global.lua sendAvatarPolicy). While set, an
     * avatar takes no fall damage of its own: see character.cpp. */
    void setAvatarsPlaced(bool placed);
    bool avatarsPlaced();

    /** That avatar's crime bounty, 0 when unknown. Safe to call every frame. */
    int avatarBounty(ESM::RefNum ref);

    /** Record an avatar's bounty, mirrored from the owning player's CrimeUpdate. */
    void setAvatarBounty(ESM::RefNum ref, int bounty);

    /** Finding 524, SIM PEER: this avatar's character has opened a door that is locked or trapped here (their
     *  own unlock, OT3-381). doorOpenedBy: has the character of `actor` (an avatar) opened it, with the lock it
     *  has now? 0 = not locked, only trapped. Set from `mp.noteDoorOpened` (objects.lua MP_DoorState), read by
     *  AiPackage::openDoors for whoever follows, escorts or chases them. */
    void noteDoorOpened(ESM::RefNum door, ESM::RefNum avatar, int lockLevel);
    bool doorOpenedBy(ESM::RefNum door, ESM::RefNum actor, int lockLevel);

    /** Forget every avatar — session loss, world switch. */
    void clearAvatars();

    /** WHOSE CRIME A WITNESS REMEMBERS. Witness crime ids come from the one counter on the
     *  peer's dummy, and the "paid" mark was the dummy's too: one avatar paying a fine calmed
     *  the witnesses of every other avatar's crimes. The crime id is tied to its offender here
     *  and each avatar keeps its own paid mark. Only avatars are noted; the local player keeps
     *  the vanilla NpcStats mark. */
    void noteCrimeOffender(int crimeId, ESM::RefNum offender);
    /** The CHARACTER a crime id belongs to (see setAvatarKey); empty when not an avatar's. */
    std::string crimeOffender(int crimeId);
    /** The last crime id that character has paid for, -1 when none. */
    int avatarPaidCrimeId(const std::string& character);
    /** That avatar's character paid: every crime id noted for it so far counts as settled. */
    void recordAvatarCrimePaid(ESM::RefNum avatar);
    /** The same, by character key (the server's CrimeCleared names the character). */
    void recordCharacterCrimePaid(const std::string& character);
    /** CRIME MARKS FOLLOW THE CHARACTER, NOT THE BODY. An avatar is a new body (a new RefNum)
     *  every session, so marks keyed by the body were orphaned by a relog and the witnesses never
     *  calmed. The server's character id is the key; a body with none uses its own RefNum. */
    void setAvatarKey(ESM::RefNum avatar, const std::string& character);
    /** Finding 1131, client: the server's id of the character played here (empty: none). */
    void setOwnCharacter(const std::string& character);
    /** Finding 1525: the server's clock now, in ms (each pong; the page and the sim peer). */
    void setServerClock(double ms);
    /** That clock now, in ms; -1 while no server told it (single player). */
    std::int64_t serverClockMs();
    /** The five-second roll of an observer of this record (steadyroll.hpp), -1 while no server told its clock. */
    int sharedAwarenessRoll(std::string_view observerRecord);
    /** The server's id of the character this body is: an avatar's on the sim peer, our own for the
     *  local player; empty for everybody else, and before the server named one. */
    std::string characterOf(ESM::RefNum actor, bool localPlayer);
    /** Finding 916: the sizes the owner's engine rolled for what this body wears (empty: none told). */
    void setWornRolls(ESM::RefNum actor, std::vector<WornRoll> rolls);
    /** The told ones, nullptr when none. */
    const std::vector<WornRoll>* wornRollsOf(ESM::RefNum actor);
    /** The current body of that character, unset when none. */
    ESM::RefNum avatarBodyOf(const std::string& character);
    /** A CRIME MAKES THE WITNESS HOSTILE TO THE CRIMINAL ONLY. Vanilla raises the witness's base
     *  Fight, which on the peer is every player's Fight; for an avatar's crime the raise is kept
     *  here per (witness, character) and getFightTerm adds it toward that avatar only. Settled
     *  (and that fight stopped) when the character's crimes are paid. */
    void addAvatarGrudge(ESM::RefNum witness, ESM::RefNum avatar, int fight);
    int avatarGrudge(ESM::RefNum witness, ESM::RefNum avatar);
    /** This witness's grudge against that character is settled (a shared, party-wide fine). */
    void forgiveAvatarGrudge(ESM::RefNum witness, const std::string& character);
    /** The bodies this witness should stop fighting because their crimes were just paid. */
    std::vector<ESM::RefNum> takeSettledGrudges(ESM::RefNum witness);

    /** OT3-504 crime #9: A WITNESS REMEMBERS EACH CRIMINAL'S CRIME. Vanilla keeps one crime id and
     *  one crime disposition modifier on the witness's NpcStats, which is right for the one player
     *  of single player; on the peer two players' crimes in front of the same NPC overwrote each
     *  other, so paying one fine ended the witness's reaction to the other (or kept it on the
     *  payer). For an avatar's crime the witness's id and disposition change are kept here per
     *  (witness, character) instead; the local player keeps the vanilla NpcStats fields, so a game
     *  with no avatars (single player, a client) never reaches this.
     *  `disposition` is undone when that character's crimes are paid; `permanent` (vanilla's
     *  setBaseDisposition for a victim) is not. Both are added toward that avatar only. */
    void noteWitnessCrime(ESM::RefNum witness, ESM::RefNum avatar, int crimeId, int disposition, int permanent);
    /** That witness's unpaid crime id for that avatar's character, -1 when none. */
    int witnessCrimeId(ESM::RefNum witness, ESM::RefNum avatar);
    /** The disposition change that witness holds toward that avatar's character for its crimes. */
    int witnessCrimeDisposition(ESM::RefNum witness, ESM::RefNum avatar);
    /** Finding 564: what that avatar's character did to this NPC's feelings (admire, bribe, insult, a
     *  quest result), stated whole by the server; added toward that avatar only. */
    void setPersonalDisposition(ESM::RefNum npc, ESM::RefNum avatar, int modifier);
    int personalDisposition(ESM::RefNum npc, ESM::RefNum avatar);
    /** Finding 983: this NPC's Flee toward that avatar's character (0-100, 0 = none of its own). A greeting's
     *  ModFlee 100 on the shared NPC made it run from everybody. Read by vanillaRateFlee. */
    void setAvatarDread(ESM::RefNum npc, ESM::RefNum avatar, int flee);
    int avatarDread(ESM::RefNum npc, ESM::RefNum avatar);
    /** True while that witness remembers an unpaid crime of any avatar. */
    bool hasWitnessCrimes(ESM::RefNum witness);
    /** OT3-1063 (finding 015): the characters whose unpaid crimes that witness remembers. The
     *  witness's one Alarmed flag (the guard's arrest greeting) is about these characters only. */
    std::vector<std::string> witnessCrimeCharacters(ESM::RefNum witness);
    /** Settle every crime this witness remembers whose id is paid -- by its character's own mark
     *  or by `sharedPaidCrimeId` (the dummy's mark: a party-wide fine). Returns those characters;
     *  the caller ends the pursuit and fight with each one's body (avatarBodyOf), nobody else. */
    std::vector<std::string> takePaidWitnessCrimes(ESM::RefNum witness, int sharedPaidCrimeId);

    /** THE LEADER'S LEVEL SCALES THE WORLD. Levelled lists on the sim peer used to roll against
     *  the nearest avatar, so a level-3 friend helping a level-20 host met level-3 creatures
     *  wherever THEY stood -- the host's game got easier around the helper. Set from the world
     *  owner's character (global.lua, from AvatarState); 0 means no owner is known and the
     *  nearest avatar rules as before. */
    void setPartyLevel(int level);
    int partyLevel();

    /** One harmful magic effect that was NOT applied locally, waiting to be forwarded. */
    struct MagicHit
    {
        ESM::RefNum mTarget;
        ESM::RefNum mCaster;
        // Serialized RefId ("magiceffect:firedamage"-ish); the wire and the scripts both
        // want a name, and mEffectId is an ESM::RefId rather than an enum.
        std::string mEffectId;
        // The SPELL this effect came from. The owner applies the spell record by id
        // (combat.lua's MP_CombatSpellHit does `core.magic.spells.records[spellId]`), so the
        // effect id alone is not enough to reproduce it there.
        std::string mSpellId;
        float mMagnitude;
        // 0 = health, 1 = magicka, 2 = fatigue. Matches the order spelleffects.cpp picks.
        int mStat;
        // A helper healing a friend is a beneficial hit: it bypasses the PvP veto (which
        // exists to stop players HARMING each other), and the owner applies the restore as a
        // gain rather than damage. Damage hits leave this false.
        bool mBeneficial = false;
        // WHICH effect of the record hit (ESM::ActiveEffect::mEffectIndex, 0-based). The owner
        // applies only these: a Self+Touch record cast at a puppet used to give the victim the
        // caster's Fortify as well (backlog 250). -1 = unknown, apply the whole record.
        int mEffectIndex = -1;
        // The hit is itself a REFLECTION (activespells.cpp stamps Flag_Ignore_Reflect on the
        // copy it bounces back). The owner must not reflect it again, or two Reflect-wearers
        // volley one spell forever (backlog 254).
        bool mReflected = false;
    };

    /** Record an effect the damage site declined to apply. Bounded; excess is dropped. */
    void recordMagicHit(const MagicHit& hit);

    /** Drain everything recorded for ONE actor since the last call. */
    std::vector<MagicHit> takeMagicHitsFor(ESM::RefNum target);

    /** Is anything recorded for this actor? What a copy asks every frame before it drains. */
    bool hasMagicHitsFor(ESM::RefNum target);

    /** An avatar BLOCKED on the peer (backlog 312), or an enemy (finding 1978): the shield's hit sound, kept until the
     *  stats report drains it so the pages hear the block their engines never rolled. Older than 2 s: dropped. */
    void noteBlock(ESM::RefNum blocker, std::string sound);
    std::string takeBlockFor(ESM::RefNum blocker);

    /** Finding 1373, on the peer: a spell that one actor cast at another was FULLY RESISTED. The engine
     *  tells its own player (sMagicPCResisted, sMagicTargetResisted), whose body here is an avatar. Kept until
     *  the avatar's stats report drains it: '' = nothing, 'self' = they resisted one, 'target' = their
     *  target did, 'both'. */
    void noteResisted(ESM::RefNum target, ESM::RefNum caster);
    std::string takeResistedFor(ESM::RefNum avatar);

    /** OT3-3667, on the peer (bodyflash.hpp): what just showed on `body`, for the pages of whoever sees it. `drawn`: the
     *  caster's own page showed it as they cast. Bounded, never saved; takeBodyFlashes empties it, every frame. */
    void noteBodyFlash(ESM::RefNum body, ESM::RefNum caster, FlashKind kind, bool drawn, const std::string& effect);
    std::vector<BodyFlash<ESM::RefNum>> takeBodyFlashes();

    /** OT3-3667, on a page: does this light still have to be drawn (bodyflash.hpp FlashBook)? `told`: by the simulator's
     *  word; otherwise by this page's own picture of it. */
    bool flashDue(ESM::RefNum body, const std::string& effect, bool told);

    /** OT3-3667, on a page: the server says what a blade shows where it strikes, so this engine's own dice do not
     *  (SessionWelcome.flags.flashes; false = an older server, or single player). */
    void setStrikesTold(bool on);
    bool strikesTold();

    /** A guard REACHED a wanted avatar (AiPursue). On the local player this opens the arrest
     *  dialogue; an avatar's owner is on another machine, so it is recorded here for the
     *  peer's scripts to forward. Rate-limited per avatar: the pursuit package re-stacks
     *  every frame while the bounty stands, and the owner needs one prompt, not sixty. */
    void recordArrest(ESM::RefNum avatar, ESM::RefNum guard);

    /** OT3-1083: a blow by `avatar` on `guard` while that guard's arrest prompt is on its way to
     *  the owner (he reached the wanted avatar under kArrestPromptSec ago, and it is still
     *  wanted). Single player opens the arrest dialogue in the arrival's frame, so such a blow
     *  cannot happen there: it is no new assault and the guard does not fight back
     *  (MechanicsManager::actorAttacked). See arrestprompt.hpp. */
    bool arrestPromptPending(ESM::RefNum avatar, ESM::RefNum guard);

    /** Drain the guards that reached ONE avatar since the last call. */
    std::vector<ESM::RefNum> takeArrestsFor(ESM::RefNum avatar);

    /** Which actor summoned a creature (summoning.cpp). A summon is its master's hand: with
     *  pvp off, another player's scamp must not bite an avatar its master could not. */
    void noteSummon(ESM::RefNum creature, ESM::RefNum summoner);
    ESM::RefNum summonerOf(ESM::RefNum creature); // empty RefNum when unknown

    /** Finding 1146: THE PLAYER A CREATURE SERVES (MWMechanics::bodyMaster), 0 = nobody. The sim peer notes it when
     *  a summon appears and about once a second for every other actor; a client keeps what the peer said
     *  (`serves`, on ActorEquip: actors.lua), because its copy of a summon runs no AI and knows no summoner.
     *  `byCommand` (OT3-3383): only a Command holds it: whoever that player is, it is drawn. Noted together with the
     *  player and read from the note (OT3-3566): the package of a Command that ends is gone up to a second earlier, and
     *  asked then it would read "serves them for good". */
    void setServedPlayer(ESM::RefNum creature, int player, bool byCommand = false);
    int servedPlayer(ESM::RefNum creature);
    bool servedByCommand(ESM::RefNum creature);

    /** OT3-3383, clients: the players who are too many to be shown here (the server's display cap) and whom somebody
     *  serves: a summon, a pack animal or a companion of theirs is not drawn either (Actors::updateVisibility).
     *  Somebody of the world who is under their Command is. */
    void setUnshownMasters(std::vector<int> players);
    bool masterUnshown(ESM::RefNum creature);

    /** A crime an avatar committed HERE and somebody reported (reportCrime). The bounty is the
     *  owner's, on their client; the peer cannot write it, so the increment is recorded for
     *  the scripts to forward. The registry bounty is bumped at once so the pursuit that
     *  reportCrime just stacked does not end on its first frame. */
    struct Crime
    {
        ESM::RefNum mAvatar;
        int mBounty; // the increment, not the total
        std::string mKind; // theft | assault | murder | trespass | pickpocket | sleeping
        std::string mFaction; // the victim's primary faction (serialized RefId), or empty
    };
    void recordCrime(ESM::RefNum avatar, int bounty, std::string kind, std::string faction = {});
    std::vector<Crime> takeCrimesFor(ESM::RefNum avatar);
    /** Finding 2660: `victim` thinks this much less of the avatar that struck them, for good
     *  (reportCrime OT_Assault, fDispAttacking). Known on THIS engine only, the change never
     *  reached the character: the scripts forward it (PeerResentment) and the server keeps it
     *  with the character's own disposition. */
    struct Resentment
    {
        ESM::RefNum mAvatar;
        ESM::RefNum mVictim;
        int mChange; // below 0
    };
    void recordResentment(ESM::RefNum avatar, ESM::RefNum victim, int change);
    std::vector<Resentment> takeResentmentsFor(ESM::RefNum avatar);
    /** OT3-451: an avatar MURDERED `victim` here (reportCrime OT_Murder sets the victim's
     *  murdered flag on THIS engine only). The peer's scripts forward it (PeerMurder) so the
     *  murderer's client, and only it, reads OnMurder on its copy of the victim. */
    void recordMurder(ESM::RefNum avatar, ESM::RefNum victim);
    std::vector<ESM::RefNum> takeMurdersFor(ESM::RefNum avatar);
    /** OT3-1063 finding 294 (peer): an avatar's arrow, bolt or thrown weapon stuck in `victim`
     *  (combat.cpp projectileHit, the fProjectileThrownStoreChance roll). Not stored in the shared
     *  actor (every character's copy of its corpse would hold it): avatars.lua forwards it
     *  (PeerArrowStuck) and the server keeps it for the shooter's own copy. mItem: serialized RefId. */
    struct StuckArrow
    {
        ESM::RefNum mVictim;
        std::string mItem;
    };
    void recordStuckArrow(ESM::RefNum avatar, ESM::RefNum victim, std::string item);
    /** Finding 2061 (peer): `avatar` struck `victim` before they had seen it, a critical blow. companion.lua takes it with
     *  the roll of that blow and the owner's page gives the original's words and sound. takeCriticalBlow: the cues, 0 =
     *  an ordinary blow; asked once per blow. */
    enum CriticalCue
    {
        Critical_Words = 1,
        Critical_Sound = 2,
    };
    void noteCriticalBlow(ESM::RefNum avatar, ESM::RefNum victim, int cues);
    int takeCriticalBlow(ESM::RefNum avatar, ESM::RefNum victim);
    std::vector<StuckArrow> takeStuckArrowsFor(ESM::RefNum avatar);
    /** Findings 2040, 2041 (peer): what somebody else's magic did to an avatar and its active spells do not show a second
     *  later, when avatars.lua looks. mIndex < 0: a Dispel or a cure took the instance off (2040). Else: this effect of it
     *  has no duration and wore an attribute or a skill down by mMagnitude in one frame (2041). */
    struct MagicNews
    {
        std::string mSpell;
        std::string mInstance;
        int mIndex;
        float mMagnitude;
    };
    void noteAvatarMagic(ESM::RefNum avatar, MagicNews news);
    std::vector<MagicNews> takeAvatarMagic(ESM::RefNum avatar);
    /** OT3-1063 finding 532 (peer): an avatar's on-strike enchantment on an actor whose blow may be
     *  withheld for a fork (mwmp/strikehold.hpp), not applied: avatars.lua hands it to combat.lua
     *  onHeldStrike, which applies it where the blow went. mItem: the weapon's or projectile's
     *  serialized RefId; mIndexes: the effects of its enchantment that are the victim's; mSplash
     *  (finding 966): the victim only stood in the blast, so no blow asks for its fork; nor does one
     *  when the caster was a creature of the player's (finding 1616). */
    struct HeldStrike
    {
        ESM::RefNum mVictim;
        std::string mItem;
        std::vector<int> mIndexes;
        bool mSplash = false;
        /** Not done by the player's own hand: a creature of theirs did it (finding 1616), or the victim hit their
         *  elemental shield or their Reflect (finding 1617: then mItem is empty, and this only asks for the fight). */
        bool mIndirect = false;
    };
    void recordHeldStrike(ESM::RefNum avatar, HeldStrike strike);
    std::vector<HeldStrike> takeHeldStrikesFor(ESM::RefNum avatar);
    /** OT3-451: a fork's variant stood up for `avatar`'s withheld first blow on a victim of
     *  crime (variants.lua copyState, mp.noteForkAssault). That blow never ran Npc::onHit on any
     *  body, and the variant starts engaged, so no later blow is an assault: this is the record
     *  that the player struck first, read by actorKilled so the kill is a murder (vanilla's
     *  victim crime id). Peer only; bounded, oldest dropped first. */
    void noteForkAssault(ESM::RefNum variant, ESM::RefNum avatar);
    bool forkAssaulted(ESM::RefNum variant, ESM::RefNum avatar);
    /** OT3-3227: the blow that opened a private fight is about to land on the copy itself (it kills). That it struck
     *  first was said as the copy stood up (mp.forkFirstBlow): Npc::onHit and Creature::onHit ask once, and do not
     *  count the same blow as another assault. Noted in the breath before that onHit (types/actor.cpp _onHit, `counted`).
     *  Peer only; bounded, oldest dropped first. */
    void noteBlowCounted(ESM::RefNum variant, ESM::RefNum attacker);
    bool takeBlowCounted(ESM::RefNum variant, ESM::RefNum attacker);
    /** OT3-451: an actor this peer SIMULATES was knocked out (the frame OnKnockout reads 1 here,
     *  actors.cpp). Every client's puppet is knocked down too (its fatigue is mirrored), so the
     *  peer's scripts forward it (PeerKnockout) and the server grants OnKnockout to the ones who
     *  fought it. Sim peer only; avatars and puppets are never recorded. Bounded. */
    void recordKnockout(ESM::RefNum actor);
    std::vector<ESM::RefNum> takeKnockouts();

    /** CLIENT ONLY. While a peer simulates the cell the player stands in, the player's own
     *  Summon effects must not spawn a creature here: the same effect reaches the avatar
     *  (PlayerActiveSpells) and the peer's summon is the one that fights and is relayed. A
     *  local copy is a ghost with its own AI whose blows on puppets are cancelled. On in single
     *  player and on the sim peer; off on a page for good, also while the simulator is away:
     *  finding 2138, a creature the page made then stood there as a statue once it was back. */
    bool localSummonsEnabled();
    /** The same switch, by its real name: every RUNTIME ACTOR SPAWN on a client -- summons,
     *  levelled-list creatures, PlaceAt/PlaceAtMe -- while a holder simulates the world. The
     *  peer spawns them and registers each as a net object; the client would otherwise build
     *  its own copy with a RefNum nobody else has: an AI-off statue next to the real one. */
    inline bool localSpawnsEnabled() { return localSummonsEnabled(); }
    /** CLIENT ONLY, set by scripts/mp (mp.setPeerRulesBody) from the simulator's state. While a holder simulates the
     *  world, the PLAYER's body here is a prediction and the avatar on the peer is the one
     *  that takes environmental damage (a fall, drowning) and reports it back through the
     *  bars (MP_SelfStats). Applying it locally too raced that report: the local body hit
     *  zero and DIED -- respawn, teleport, the lot -- before the peer had even landed the
     *  avatar. Gate the local decrement on this; the sound, the knockdown and the hit
     *  overlay stay, they are what the player feels. */
    void setPeerRulesBody(bool on);
    bool peerRulesBody();

    /** OT3-88: the SERVER's [rules].difficulty (SessionWelcome.flags.difficulty), set by
     *  scripts/mp/net.lua on both the client and the sim peer. Once set it replaces the local
     *  difficulty slider in scaleDamage, so whichever side rules the body (the peer while a
     *  holder exists, the client in degraded mode) scales with the server's value and a
     *  player's own slider no longer changes anything in MP. */
    void setDifficultyOverride(int difficulty);
    /** The server's difficulty when one was set, else `local` (singleplayer: the slider). */
    int effectiveDifficulty(int local);

    /** Finding 2382, SIM PEER ONLY: the world of this actor's leader changed (global.lua noteAvatarPhase), and with it maybe the
     *  roof it stood on. Its first fall within 45 seconds costs nothing, as its leader's does (finding 2381, the server):
     *  an untagged body stands on that roof until the server lets go of the old world's slot, 30 s and a pass (phase/budget.ts). */
    void forgiveFall(ESM::RefNum ref);
    /** Is this landing that fall? Spent by the asking. */
    bool takeForgivenFall(ESM::RefNum ref);

    /** CLIENT ONLY: the fall damage the gate above did not apply. Under the WoW model the avatar
     *  is PLACED on the owner's poses and never falls by itself, so nobody took it at all (prod
     *  2026-10-23: long falls cost nothing). character.cpp records it here; Lua (identity.lua)
     *  takes it and claims it as hp.fall, which the server subtracts from the avatar. */
    void recordFall(float healthLost);
    float takeFall();
    // ...and a fall that knocked the owner down: the avatar must lie down too, or NPCs fight a
    // standing body (no knocked-down hit bonus, it can still block). Sticky until taken.
    void recordFallKnockdown();
    bool takeFallKnockdown();

    /** OT3-622, CLIENT ONLY: what a client-run script took off the LOCAL PLAYER's health
     *  (index 0) or fatigue (index 2) -- Player->ModCurrentHealth -X: Keening / Sunder without
     *  Wraithguard, a scripted trap -- while the peer rules the body. Withheld here like a fall
     *  (statsextensions.cpp): applied locally it was erased by the peer's next report, and a
     *  lethal one died locally, was refused (death_unconfirmed) and stood back up. identity.lua
     *  takes it and claims it as hp.script / ft.script; the server takes it off the avatar (a
     *  loss only). Magicka is not withheld: a script's drain is a local spend and rides `d`. */
    void recordSelfScriptLoss(int index, float loss);
    float takeSelfScriptLoss(int index);
    /** OT3-1031: the part of a withheld loss this engine ALSO applied to the local bar (a
     *  non-lethal health loss, so the script's next GetHealth reads it). identity.lua takes it
     *  with the loss: it is not applied again when our own bars rule, and the peer's reports are
     *  held from undoing it while the claim is in flight. */
    void recordSelfScriptLossShown(int index, float shown);
    float takeSelfScriptLossShown(int index);
    /** The two together, for a bar that would go from `current` to `after`: claims the loss and says what the
     *  bar here shows meanwhile. Health that lasts is shown at once; a lethal loss and fatigue wait for the
     *  simulator. Scripts (statsextensions.cpp) and harm without a duration (finding 1787, spelleffects.cpp). */
    float claimOwnLoss(int index, float current, float after);

    /** OT3-517, CLIENT ONLY: the local player's projectile launches (arrow, bolt, thrown weapon,
     *  spell bolt) since the last take, for the other players' screens. projectilemanager.cpp
     *  records them; combat.lua drains them (mp.takeProjectileLaunches) and sends CombatProjectile.
     *  mKind: "arrow" | "bolt" | "thrown" | "magic"; mId: the ammo/weapon record, or the spell (or
     *  enchanted item) id, serialized. Bounded: past kMaxProjectileLaunches the oldest is dropped.
     *  Finding 537: ON THE SIM PEER, the launches of its NPCs and creatures, with who shot
     *  (mActor; unset on a client): nobody else has them, so an enemy's arrows and spell bolts flew
     *  on no player's screen. An avatar's are left out: its owner's client sends those.
     *  Finding 538: also "cast", an actor starting a spell (mId; no position). */
    struct ProjectileLaunch
    {
        ESM::RefNum mActor;
        std::string mKind;
        std::string mId;
        float mPos[3];
        float mDir[3];
        float mSpeed;
    };
    constexpr std::size_t kMaxProjectileLaunches = 16;
    void noteProjectileLaunch(
        std::string kind, std::string id, float px, float py, float pz, float dx, float dy, float dz, float speed,
        ESM::RefNum actor = {});
    std::vector<ProjectileLaunch> takeProjectileLaunches();

    /** A multiplayer CLIENT (a browser engine with a session URL), as opposed to the sim peer
     *  (OPENMW_MP_SYSTEM) or singleplayer (no URL). Read once: the environment never changes. */
    bool isClient();
    /** The headless sim peer: a session URL and OPENMW_MP_SYSTEM. Read once. */
    bool isSimPeer();

    /** Finding 1970 (puppetgesture.hpp bodyStandsInIdle): the simulator, unless the server started it with
     *  OPENMW_MP_IDLE_STANDS=0 ("idlegestures" on its [fx] off list, which turns the pages' half off too). */
    bool idleStandsOnPeer();

    /** Finding 812 (viewhold.hpp): refs that stand as the server says, whatever this character's own
     *  scripts make of them (a party follower sees the leader's world). `own`: how the ref stands in
     *  their own world. Clients only; the Lua side holds and releases (mp.holdView, mp.releaseView). */
    void holdView(ESM::RefNum ref, bool own);
    /** Ends it; the character's own value, nothing when the ref was not held. */
    std::optional<bool> releaseView(ESM::RefNum ref);
    /** A script's Enable (on) or Disable of `ptr`: true when the ref is held, and then nothing is to be
     *  done to it here. A change for the character's own world is noted (mHeld). */
    bool viewHeldToggle(const MWWorld::Ptr& ptr, bool on);
    /** What the character's scripts read of a held ref: true = enabled. nullptr = not held. */
    const bool* viewHeldState(const MWWorld::Ptr& ptr);

    /** Finding 1568 (unlocknews.hpp): is a script's Unlock of `ptr` to be told to the server? Always where it was `locked`
     *  on this screen; on a page also once where it stood open (in the world of the party's leader). */
    bool scriptUnlockIsNews(const MWWorld::Ptr& ptr, bool locked);
    /** A script's Lock of `ptr`: the next Unlock is news again. */
    void scriptLocked(const MWWorld::Ptr& ptr);

    /** Finding 813 (roomexit.hpp): `ptr` is the last door to the outside of the room the player stands in, in
     *  their own world: their scripts do not hide it. Clients only. */
    bool keepsWayOut(const MWWorld::Ptr& ptr);

    /** OT3-875: ONE ROOM, ONE WORLD, for the mechanics too (OT3-874 did physics: mwphysics/
     *  phasefilter.hpp sameRoom). The sim peer holds every occupied interior at once and interiors
     *  share coordinates, so a distance test alone let an NPC in one held room pick, detect or hear
     *  an actor in another. True when the two stand in the same room: both in the exterior (or not
     *  in a cell), or both in the same interior cell. Always true off the sim peer (clients and
     *  single player hold one interior at a time). */
    bool roomsMeet(const MWWorld::Ptr& a, const MWWorld::Ptr& b);

    /** Finding 805 (mwmp/chaserange.hpp): is this player's body too far away outdoors for `actor` to
     *  go on chasing or fighting it / near enough for a guard to start? Off the sim peer, indoors and
     *  for any other target: never lost, always near enough. */
    bool chaseLost(const MWWorld::Ptr& actor, const MWWorld::Ptr& target);
    bool chasePicks(const MWWorld::Ptr& actor, const MWWorld::Ptr& target);

    /** OT3-714: THE SLEEP: HOOK SLEEPS ACROSS FRAMES. GetPCSleep is the rest window's
     *  "sleeping and the time advancer is running", true for every frame of a real rest, and
     *  what VampireCheck (the day-3 wake), dbattackScript, wildhuntStartScript, the dream and
     *  totem scripts wait for. The harness cannot press the Rest button, so player.lua's sleep:
     *  hook rests one hour per frame (mp.restHours) and holds this flag the whole time:
     *  WindowManager::getPlayerSleeping reads it beside the window's own state, and a WakeUpPC
     *  while it is held ends the hook's sleep the way it ends the window's (state 2 = woken;
     *  the hook reads it and stops). 0 = not sleeping, 1 = sleeping, 2 = woken by a script. */
    void setHookSleep(bool on);
    int hookSleepState();
    /** WakeUpPC during a hook sleep: true when there was one to wake (the window is untouched). */
    bool wakeHookSleep();

    /** Finding 591: THE HOURS THE PLAYER SLEPT (a bed, a trip, a jail term; never the Wait button or
     *  training), since they were last taken. MechanicsManager::rest heals the NPCs of the loaded cells
     *  over them; on a multiplayer client those are copies, so world.lua sends the hours with the rest
     *  and the peer heals the player's real followers. Counted on a client only. */
    void noteSleptHours(double hours);
    double takeSleptHours();

    /** Finding 1291: the weather regions THIS engine rolls while it plays in a shared world: those it holds, and
     *  those its character's own ModRegion changed (world.lua says which). Every other region the world has told
     *  this client keeps its weather until the next word: WeatherManager expires all of them by the character's
     *  own clock, so whoever had rested rolled a sky of their own over the friend beside them. */
    void setRolledRegions(std::vector<ESM::RefId> regions);
    bool keepsToldWeather(const ESM::RefId& region);

    /** A SCRIPT DID SOMETHING ONLY THIS ENGINE SAW (backlog 213/214/216). Player-gated mwscripts
     *  -- dialogue results, OnActivate, GetPCSleep, Startup -- run on the client that triggered
     *  them and nowhere else: an Enable/Disable of a ref in a far cell, a PlaceAtPC actor the
     *  client itself declined to build (localSpawnsEnabled), a PositionCell on an AI-off puppet.
     *  Recorded at the choke points, drained by scripts/mp (mp.takeScriptNotes) and relayed to
     *  whoever simulates it. Same shape as the crime/arrest queues: C++ records, Lua polls,
     *  the queue is bounded. */
    struct ScriptNote
    {
        std::string mKind; // enable | spawn | position
        ESM::RefNum mRef; // enable, position: the object
        bool mOn = false; // enable
        std::string mRecordId; // spawn: the actor record
        int mCount = 1; // spawn
        std::string mCellKey; // the OBJECT's cell (before a move), in the wire's key form
        std::string mCellName; // position: the destination interior's name, "" for an exterior
        float mPos[3] = { 0.f, 0.f, 0.f }; // spawn, position
        // position (1.7.1): the actor's z rotation after the move, when the op set one.
        bool mHasRot = false;
        float mRotZ = 0.f;
        // OT3-83 weather: modregion (ModRegion: the region's new weather chances, endgame blight)
        // and weather (ChangeWeather: mWeather is the script weather id). Both name mRegion.
        std::string mRegion;
        std::vector<uint8_t> mChances;
        int mWeather = -1;
        // OT3-286: WHAT A QUEST SCRIPT DID TO A REF, wherever it ran (client and peer). The
        // effect kinds -- additem | removeitem (mRecordId = item, mCount = count), setdelete
        // (mOn = deleted), lock | unlock (mLevel), kill, move (mCellKey = the cell it LEFT,
        // mDestCellKey / mCellName = where it went, mPos, rot), ai (mRecordId = the package:
        // travel | follow | escort | wander, mTarget, mPos, mDestCellKey), combat (mTarget,
        // mOn = start/stop) -- are relayed as ScriptEffect, not applied to the world yet.
        std::string mDestCellKey; // move, ai: the destination cell's wire key ("" = same / none)
        std::string mTarget; // ai, combat: the other actor's record id
        int mLevel = 0; // lock: the lock level; OT3-451 disposition: the value before the op
        // Stamped by recordScriptNote, never by the producer: the script that was executing
        // when the note was recorded ("" outside any script; "@dialogue:<speaker>" for a
        // dialogue result) and, OT3-283, the player whose action caused that run (the sim
        // peer's causer, 0 = nobody known). See ScriptRunScope below.
        std::string mScript;
        int mBy = 0;
        // OT3-291: AN ORDER, NOT AN EFFECT. A client-class script on a CLIENT acted on a puppet
        // (an actor the peer simulates): the engine did NOT apply it here (ordersPuppet) and the
        // server forwards it to the holder as ScriptOrder. Order kinds besides ai / combat:
        // aisetting (mRecordId = "set:fight" | "mod:hello" ..., mCount = value), cast (mRecordId =
        // spell, mTarget = target record, "" = the caster itself), spell (mRecordId = spell, mOn =
        // added), stat (mRecordId = "set:health" | "mod:magicka" | "modcurrent:fatigue" ...,
        // mValue), resurrect, werewolf (mOn = the state, OT3-1652), drop (mRecordId = item, mCount =
        // amount, OT3-1659), arm (mRecordId = weapon/ammo, mCount = the
        // count to top up to, OT3-1665).
        bool mOrder = false;
        bool mRun = false; // ai: a script told the actor to run (ForceRun, finding 2680)
        float mValue = 0.f; // stat; OT3-307 sound*: the volume; OT3-451 disposition: the op's value
        // OT3-307: WHAT A WORLD SCRIPT SHOWED OR PLAYED ON THE SIM PEER, where nobody sees or hears
        // it (notesWorldEffect). pose (mRef in mCellKey; mPos, mRotX / mRotY / mRotZ, mHasRot): a
        // script moved or turned an object, the latest pose per ref. sound3d | soundloop |
        // soundstop (mRef, mRecordId = the sound, mValue = volume, mPitch) and sound2d (no ref:
        // the causing player's sound). messagebox (mCellName = the text; mRef when the script
        // has an object): shown to the causing player only.
        float mRotX = 0.f; // pose
        float mRotY = 0.f; // pose
        float mPitch = 1.f; // sound*
        // Finding 812: an enable note of a ref the server holds (viewHeldToggle): nothing changed here.
        bool mHeld = false;
        std::chrono::steady_clock::time_point mKeptAt{}; // stamped by deferOrder
    };
    void recordScriptNote(ScriptNote note);
    /** OT3-286: a note for an effect a script had on `target`, with mKind, mRef and mCellKey
     *  (the target's cell) filled in; the caller adds the args and records it. */
    ScriptNote effectNote(std::string kind, const MWWorld::Ptr& target);
    /** OT3-286: whether `target` is a world ref whose script effects are reported: in a cell,
     *  not the local player, not a player's avatar or puppet, and multiplayer is on. */
    bool notesEffectOn(const MWWorld::Ptr& target);
    /** OT3-291: whether a script effect on `target` is an ORDER for the peer instead of a local
     *  change: this is a multiplayer client, `target` is an NPC/creature puppet (not a player's),
     *  and the running script is a CLIENT-class script (not a dialogue result, never with an
     *  empty class table -- so with [sharing] scriptClasses off nothing changes). The caller then
     *  records its note with mOrder set and skips applying it to the puppet where the holder's
     *  stream would fight it (AI packages, combat, casts, dynamic stats, resurrect). */
    bool ordersPuppet(const MWWorld::Ptr& target);
    /** OT3-1063 finding 147 (deferredorders.hpp): would ordersPuppet hold for `target` but for the
     *  holder's mark not having reached it yet? The caller then still applies the change here and
     *  hands its note to deferOrder, which records it as an order when setPuppet marks the
     *  actor (flushDeferredOrders). */
    bool defersOrder(const MWWorld::Ptr& target);
    void deferOrder(ScriptNote note, bool latestOnly = false); // latestOnly: an absolute setting, the last value counts
    void flushDeferredOrders(ESM::RefNum ref);
    /** Finding 709: an `ai` note about `target`, made before the mark: a walk with the player is kept for it, and any other
     *  package takes a kept walk back. */
    void deferWalk(const MWWorld::Ptr& target, const ScriptNote& note);
    /** Finding 2520: a `combat` note about `target`, made before the mark: a fight begun is kept for it, for a few seconds
     *  (deferredorders.hpp staleWhen), and a StopCombat takes it back. */
    void deferFight(const MWWorld::Ptr& target, const ScriptNote& note);
    /** Finding 055: a DIALOGUE RESULT that sets one NPC on another ("Therana->StartCombat
     *  \"Ra'Zahr\"", Hlormar's StartCombat "Sosia Caristiana", Sterdecan->StartCombat Tul, the
     *  Sarethi assassins on Athyn Sarethi) runs on the talker's client, where `actor` is an AI-off
     *  puppet: applied there it fought nowhere, and the client's combat claim speaks only of
     *  "fights ME". True when this is a multiplayer client, a dialogue result is running, `actor`
     *  is an NPC/creature puppet and `target` is neither this player nor another player's body:
     *  the caller then records a combat ORDER (mOrder, mTarget) for the holder instead of the
     *  local fight. Whatever the class table says (the server checks the line against the data). */
    bool dialogueOrdersFight(const MWWorld::Ptr& actor, const MWWorld::Ptr& target);
    /** OT3-1063 finding 1375: a dialogue result has `actor`, a puppet on this client, cast at the
     *  player (Mehra Helas's `Cast "Almalexia's Blessing" Player`): the holder's actor casts it. The
     *  server admits it only for a line the data has. */
    bool dialogueOrdersCast(const MWWorld::Ptr& actor, const ESM::RefId& target);
    /** Finding 056: with NO class table, a GLOBAL script a dialogue result started on this
     *  client (PrisonSafe, CorprusBeastSafe, fightStopOrdinators, fightStopWitches ...) that calms a
     *  puppet ("Ervas Aradil"->StopCombat, ->SetFight 10) stops itself on its first frame, so the
     *  peer never runs it and the change landed on the AI-off puppet only. True when this is a
     *  multiplayer client with no class table, `target` is an NPC/creature puppet and a global
     *  script is running: the caller also records the change as an ORDER for the holder. The server
     *  admits only a calming line the content has (content table dialogueCalms). */
    bool globalScriptOrdersPuppet(const MWWorld::Ptr& target);
    /** Finding 620: the same script, or a dialogue result itself, on an actor of a cell NOT loaded here (ShishiOdirniranFights,
     *  started in Vivec or Tel Vos, sets Fight on NPCs of Shishi and Odirniran). Nobody has that actor
     *  awake, so there is no puppet to order through: the caller notes the change with the actor's
     *  record id (mTarget), and the server keeps a content calm on the character's own record. */
    bool scriptCalmsFarActor(const MWWorld::Ptr& target);
    /** Finding 730: a dialogue result changes what somebody OTHER than its speaker thinks of the player
     *  (Fargoth's `"arrille"->ModDisposition 40`), here or in a cell not loaded, or a dialogue-started
     *  script does it far away. The speaker's own change is read when the conversation ends (quests.lua);
     *  this one was noted by nobody. */
    bool lineSwaysAnother(const MWWorld::Ptr& target);
    /** OT3-307: this is the sim peer and the script executing now is a WORLD-class one (never a
     *  dialogue result or "@activate", never with an empty class table): what it shows or plays
     *  here reaches nobody unless it is noted. Both-class scripts run on every client too and
     *  are never noted. */
    bool worldScriptRunning();
    /** OT3-307: worldScriptRunning() and notesEffectOn(target). */
    bool notesWorldEffect(const MWWorld::Ptr& target);

    /** OT3-286 / OT3-283: WHICH SCRIPT IS RUNNING, AND FOR WHOM. A scope around one script run
     *  (ScriptManager::run, a dialogue result, a local or global script's frame, a forwarded
     *  activation's default action). It names the script and the causing player for its
     *  lifetime and restores the outer ones when it ends. `causer` < 0 keeps the enclosing
     *  run's causer (ScriptManager::run inside a frame loop that already chose one). */
    class ScriptRunScope
    {
    public:
        explicit ScriptRunScope(std::string scriptId, int causer = -1);
        ~ScriptRunScope();
        ScriptRunScope(const ScriptRunScope&) = delete;
        ScriptRunScope& operator=(const ScriptRunScope&) = delete;

    private:
        std::string mPrevScript;
        int mPrevCauser;
        unsigned long mPrevRun;
    };
    /** Finding 1064: the number of the script run under way (one per ScriptRunScope), 0 outside any. */
    unsigned long scriptRun();
    /** OT3-987: A PLACEMENT IS NOT A SCRIPT'S ENABLE. world.createObject builds its object
     *  disabled in the draft cell, and the Lua teleport that puts it (or an item taken out of a
     *  container) into the world ends with World::enable -- the choke point every scripted
     *  Enable passes through, so it recorded an "enable" note and scripts/mp relayed it as an
     *  ObjectEnabled: every client reported each net actor the peer spawned around it (refused,
     *  object.not_owner, 244 a playtest) and each local body it built (a puppet, a ghost: OUTBOUND
     *  DROPPED ObjectEnabled why=unaddressable). While a scope is alive (`on`), no "enable" note
     *  is recorded; the object's existence travels by its own messages (ObjectSpawnRequest /
     *  ObjectPlace), never as a toggle. */
    class PlacementScope
    {
    public:
        explicit PlacementScope(bool on = true);
        ~PlacementScope();
        PlacementScope(const PlacementScope&) = delete;
        PlacementScope& operator=(const PlacementScope&) = delete;

    private:
        bool mOn;
    };
    /** True while a PlacementScope is alive. */
    bool placing();

    /** The id of the script executing now, "" outside any. */
    const std::string& runningScript();
    /** The player (server id) whose action this script run serves, 0 when none is known. */
    int currentCauser();
    /** OT3-283: what hands a causer to a script run on the sim peer. A pending cause is noted
     *  on the ref whose local script will react, and consumed by that script:
     *    Activate -- a forwarded activation (mp.activateForScript with `by`): consumed when the
     *                ref's script reads OnActivate as 1, and current for the rest of that run.
     *    Death    -- an avatar killed it (actorKilled) or was the last to hit it: consumed when
     *                the ref's script reads OnDeath / OnMurder as 1, current for the rest of
     *                that run.
     *    Hit      -- an avatar hit it (OnPCHitMe is set): consumed by the ref's next local
     *                script run, current for that whole run.
     *  A cause nobody consumes is dropped after 30 s, and the table is bounded (256). */
    enum class CauseTrigger : char
    {
        Activate,
        Death,
        Hit,
    };
    void noteRefCause(ESM::RefNum ref, CauseTrigger trigger, int playerId);
    /** Makes a pending cause current for the running script; false when none was pending. */
    bool consumeRefCause(ESM::RefNum ref, CauseTrigger trigger);
    /** OT3-505, SIM PEER: do player bodies block each other (mp.setPlayerCollision, from the
     *  server's flags)? Default true = as before. Read by the physics workers: atomic.
     *  mwphysics/phasefilter.hpp lets two avatar bodies pass when false. */
    void setPlayerCollision(bool on);
    bool playerCollision();
    /** The player id an avatar belongs to (mp.setAvatarPlayer), 0 when it is not an avatar. */
    void setAvatarPlayer(ESM::RefNum ref, int playerId);
    int avatarPlayer(ESM::RefNum ref);
    /** The body of that player's avatar on this sim peer; unset when there is none. */
    ESM::RefNum avatarOfPlayer(int player);
    /** Finding 973: the same for a body that is gone (its player logged out, or has a new one). A spell it
     *  cast still runs, and still is that player's. */
    int avatarPlayerOnce(ESM::RefNum ref);
    /** OT3-1063 (finding 018), SIM PEER: the server's party id of each player in a party
     *  (mp.setPlayerParties, from PvpPairs pt), the whole table each time. partyOfPlayer: 0 = none.
     *  A blow of a member of a follower's leader's party is a friendly hit (mwmp/friendlyfire.hpp).
     *  Finding 022, CLIENT: the client's own party (global.lua MP_PartyState, its members' player
     *  ids), so a theft it judges is not witnessed by a party member's companion. */
    void setPlayerParties(std::map<int, int> parties);
    int partyOfPlayer(int playerId);
    /** OT3-1063 (finding 525), SIM PEER: the server's PvpPairs {victim: attackers who may hurt them}
     *  (mp.setPvpPairs, from avatars.lua applyPvpPairs), the whole table each time. The one truth for
     *  a player's blow (avatar.lua's veto) is now also the one for whom its summons and followers may
     *  fight (mwmp/playersides.hpp). Default deny. */
    void setPvpPairs(std::map<int, std::set<int>> attackersOf);
    bool pvpPairAllowed(int attacker, int victim);
    /** Finding 1919 (lagrewind.hpp), SIM PEER: {player id: their line there and back in seconds, as the server measured it},
     *  the whole table each time (mp.setPlayerLines, from PlayerLines). Empty while the switch is off or every line is good. */
    void setPlayerLines(std::map<int, float> lines);
    /** What is forgiven to the player of this body, in seconds; 0 for any other body. */
    float lineOfAvatar(ESM::RefNum avatar);
    /** The places NPCs and creatures stood at are kept only while somebody's line needs them. */
    bool keepsTrails();
    void noteTrail(ESM::RefNum actor, float x, float y, float z);
    /** nullptr: nothing is known of it. */
    const Trail* trailOf(ESM::RefNum actor);
    /** A global script started for a player (ScriptStart `by`, or a StartScript run while a
     *  causer was current) keeps that causer for every run until it stops. */
    void setGlobalScriptCauser(std::string_view scriptId, int playerId);
    int globalScriptCauser(std::string_view scriptId);
    void forgetGlobalScriptCauser(std::string_view scriptId);
    /** OT3-75: an MWScript PlaceItem / PlaceItemCell / PlaceAt* just created this object. The
     *  scripts/mp item-active hook cannot tell it from an item the player dropped (both appear
     *  near the player), so it reported a placement as a drop out of the player's pack. The
     *  hook asks takeScriptPlaced, which answers once per object and forgets it. Bounded. */
    void markScriptPlaced(ESM::RefNum ref);
    bool takeScriptPlaced(ESM::RefNum ref);
    /** OT3-1063 (finding 158): A CORPSE DISPOSED ON A CLIENT IS HIDDEN, NOT DELETED. The loot
     *  window's "Dispose of Corpse" deleted the content ref on this engine alone, and a deleted
     *  ref never comes back (Lua lists no deleted object): when the shared world stood the actor
     *  up again (a respawn, a paced revive) the disposer never saw it. On a client it is disabled
     *  and marked here; scripts/mp/actors.lua takes the marks and enables the body when the cell's
     *  record no longer lists the death. Bounded. */
    void markDisposed(ESM::RefNum ref);
    std::vector<ESM::RefNum> takeDisposed();
    std::vector<ScriptNote> takeScriptNotes();

    /** Finding 060: A WORLD ITEM PICKED UP WITH A WINDOW OPEN. With the inventory or a container
     *  window open, a click on a loose item in the world (HUD::onWorldClicked) runs
     *  InventoryWindow::pickUpObject directly: no activation at all, so objects.lua's pickup
     *  request (an I.Activation handler) never ran. The
     *  server never heard of the take: a content item stayed in the world for that character (it
     *  came back on the next load), a dropped one stayed for everybody (both could take it), and
     *  the gain read as an unexplained increase. HUD records each such take here (only when it
     *  happened: the object left the world), objects.lua drains it (mp.takeWindowPickups) and asks
     *  the server afterwards, as it does for a book window's Take (OT3-600). Singleplayer records
     *  nothing. Bounded. */
    struct WindowPickup
    {
        ESM::RefNum mRef;
        std::string mRecordId; // the world object's record (Lua's object.recordId form)
        int mCount = 1; // the world stack's count
        std::string mCellKey; // the wire key of the cell it lay in
        std::string mOwner; // whose it was (finding 1301): a refusal takes the stolen mark back
        bool mOwnerFaction = false; // mOwner is a faction
    };
    void recordWindowPickup(WindowPickup pickup);
    std::vector<WindowPickup> takeWindowPickups();
    /** OT3-95: WHERE EACH MWSCRIPT RUNS (script classes). Every engine used to run every local and
     *  global script, so a world script (a door's lock, a lookout's state) ran once per client and
     *  once more on the peer. The table (scripts/mp/scriptclasses.lua, module 03) names a class
     *  per script id:
     *    'world'  -- the world's: only the sim peer runs it; a client skips it and forwards an
     *                activation of its object to the holder (ScriptNote 'scriptactivate') and a
     *                StartScript of it to the peer ('startscript').
     *    'client' -- the player's: only the triggering client runs it; the peer skips it.
     *    'both'   -- runs everywhere (what every script did before this table).
     *  An EMPTY table means "not classified yet" and everything runs, as before. Once a table is
     *  set, a script it does not name still runs everywhere but is reported
     *  (takeUnclassifiedScripts), and the sweep fails on it. Singleplayer never consults it. */
    enum class ScriptClass : char
    {
        Unclassified = 0,
        Both,
        Client,
        World,
    };
    void setScriptClass(std::string_view scriptId, ScriptClass cls);
    void clearScriptClasses();
    ScriptClass scriptClassOf(std::string_view scriptId);
    /** False when this engine must skip `scriptId` (see above). */
    bool scriptRunsHere(std::string_view scriptId);
    /** Ids this engine ran that the (non-empty) table does not name, each once. */
    std::vector<std::string> takeUnclassifiedScripts();
    /** OT3-451 (mwscript #13, the OT3-440 census), sim peer only: count the script run starting
     *  now (runningScript()) when it has no causer -- a local script nobody activated or hit, a
     *  global nobody started. ScriptManager::run calls it inside its ScriptRunScope. At most 2048
     *  ids per session; nothing anywhere else. */
    void noteScriptRun();
    /** Finding 558 (OT3-2133): ShowMap. `showMapPlaces` puts every named exterior cell whose name
     *  starts with `name` on this player's world map; `noteMapShown` remembers the name (lowercase,
     *  a client only) until Lua takes it for the server, which gives it back at the next login. */
    void showMapPlaces(std::string_view name);
    void noteMapShown(std::string_view name);
    std::vector<std::string> takeMapShown();
    /** The runs counted since the last take, per script id (ids with none left out). */
    std::vector<std::pair<std::string, unsigned>> takeScriptRuns();
    /** OT3-290: the WORLD scripts that read OnActivate (ScriptClasses `worldOnActivate`). A
     *  client forwards an activation to the peer only when the object's world script is one of
     *  these; any other world-script object is activated locally, as in single player (the
     *  script just does not run here). Cleared with the class table; an empty list (a server
     *  that does not send it) forwards every world script, the pre-OT3-290 behaviour. */
    void setScriptUsesOnActivate(std::string_view scriptId);
    bool scriptUsesOnActivate(std::string_view scriptId);
    /** OT3-607: THE SCRIPTS THAT GATE THEIR OWN OBJECT (ScriptClasses `selfGates`, sim peer only).
     *  A quest script that Enables / Disables the object it runs on from the player's journal
     *  (eb_pestScript on the Underworks rats, 230 in the retail data). With the class table off
     *  the peer runs it against its dummy player (a fresh game's journal) on its ONE copy of the
     *  ref, while the server keeps that ref's presence per character and drops the peer's report
     *  ([sharing] peerUnattributedPhase): the copy went away for every character and nothing
     *  brought it back. For a listed script the peer's implicit Enable / Disable does nothing
     *  (mwscript/miscextensions.cpp); the rest of the script runs. Cleared with the class table;
     *  an empty list changes nothing. */
    void setScriptGatesSelf(std::string_view scriptId);
    bool scriptGatesSelf(std::string_view scriptId);
    /** OT3-665: THE SAME FOR A SCRIPT'S EXPLICIT TOGGLE OF ANOTHER REF (ScriptClasses `refGates`,
     *  "script|target", sim peer only). A quest script that Enables / Disables a phase ref BY NAME
     *  from the journal (a controller script bringing its quest's NPC in): on the peer's dummy
     *  journal it put the one copy back as a fresh game has it for every character, every frame.
     *  For a listed pair the peer's explicit Enable / Disable does nothing; the pair, not the
     *  script, so the same script's toggle of a ref the scan could not place stays the world's.
     *  Cleared with the class table; an empty list changes nothing. */
    void setScriptGatesRef(std::string_view pair);
    bool scriptGatesRef(std::string_view scriptId, std::string_view targetId);
    /** OT3-292: ONDEATH FOR CLIENT SCRIPTS. A puppet's death animation sets the engine's died
     *  flag on every client that sees it, but only the characters the server credits with the
     *  kill (ActorOnDeath) may run a client-class script's OnDeath. The grant waits on the ref
     *  (60 s, bounded) and OnDeath consumes it once the actor is dead; a client-class script on
     *  a client without a grant reads OnDeath as 0. The 60 s stand still while a menu is open
     *  (finding 2599, deathcredit.hpp): ageOnDeathGrants, once a frame before the local scripts. */
    void grantOnDeath(ESM::RefNum ref);
    bool takeOnDeathGrant(ESM::RefNum ref);
    void ageOnDeathGrants(bool menuOpen);
    /** OT3-616: A RECORDED DEATH IS NOT A DEATH SEEN. A client that enters a cell (or logs in
     *  there) is told which actors are already dead and kills its puppets to match; the death
     *  animation sets the engine's died flag, so the corpse's script read OnDeath == 1 on every
     *  arrival: a character who was not there when it died (or a bystander who relogged) ran the
     *  kill's consequences (s430: the writ's stage 90). The client mutes the ref before it
     *  applies a recorded death (actors.lua) and OnDeath reads 0 on it, in every script class;
     *  a death shown live (ActorDeath) or a resurrection unmutes it. Bounded, oldest first. */
    void muteOnDeath(ESM::RefNum ref, bool mute);
    bool onDeathMuted(ESM::RefNum ref);
    /** OT3-451: ONMURDER FOR THE MURDERER. The murder is committed on the peer, so a client's
     *  copy of the victim never has the murdered flag; the server grants it to the murderer's
     *  client only (ActorOnMurder). Like the flag it stands for, the grant waits until a script
     *  reads OnMurder on that ref (bounded, oldest dropped first; no time limit). */
    void grantOnMurder(ESM::RefNum ref);
    bool takeOnMurderGrant(ESM::RefNum ref);
    /** OT3-451: ONKNOCKOUT FOR THE FIGHTERS. A client-class script on a client reads OnKnockout
     *  only with the server's grant (ActorOnKnockout), not from its puppet's knockdown, which
     *  every client that watches plays. The grant is read once within 5 s (a one-frame event in
     *  vanilla: a script that does not look then never sees it). */
    void grantOnKnockout(ESM::RefNum ref);
    bool takeOnKnockoutGrant(ESM::RefNum ref);
    /** OT3-715: A FORCED GREETING FROM A FOUGHT ACTOR IS ITS FIGHTERS'. The server tells each
     *  client whether it fought an actor others fought (ForcedGreeting {mine}, quests.ts
     *  noteFought); one that did not blocks that actor's mwscript ForceGreeting here, so a
     *  bystander's copy of a yield script (dandrasScript) never opens the beaten actor's
     *  greeting and its results. Bounded (oldest dropped first); no time limit: the server
     *  says when the fight is forgotten by not replaying it after a relog. */
    void blockForcedGreeting(ESM::RefNum ref, bool block);
    /** Blocked? Logs the first refusal per ref. */
    bool forcedGreetingBlocked(ESM::RefNum ref);
    /** OT3-718: the same bystanders do not run the actor's local script at all while the block
     *  holds (engine.cpp executeLocalScripts, clients only). A yield script's other lines read
     *  the same peer health the greeting did: karrodScript's story global KarrodBeaten,
     *  dandrasScript's deathbed and its resurrect / ModHealth orders, StopCombat / SetFight /
     *  SetDisposition. Its locals stay as they were; a bystander who fights the actor becomes a
     *  fighter, the block lifts, and the script plays the beat for them. Logs once per ref. */
    bool fightBystanderScriptHeld(ESM::RefNum ref);
    /** Is a grant waiting on `ref` (not consumed)? A rise by the own script asks (OT3-3612), and the s214 diagnostics. */
    bool hasOnDeathGrant(ESM::RefNum ref);
    /** s214 diagnostics: true once per stored grant on `ref` and trace point `bit` (a power of
     *  two): the caller logs that point for that grant once. False with no grant stored. */
    bool onDeathTraceOnce(ESM::RefNum ref, unsigned bit);

    /** The wire's cell key (scripts/mp cellKeyOfObj): "x,y" for an exterior, the lower-cased
     *  name otherwise. */
    std::string cellKeyOf(const MWWorld::CellStore& cell);

    /** Finding 1412 (awaitedrecord.hpp), sim peer only: a cell just loaded waits for the server's record of
     *  it, and its scripts with it. Scene says when one is loaded and unloaded; the peer's Lua takes the
     *  names (mp.takeLoadedCells), asks, and says when a record is applied (mp.cellRecorded). */
    void peerCellLoaded(const MWWorld::CellStore& cell);
    void peerCellUnloaded(const MWWorld::CellStore& cell);
    std::vector<std::string> takePeerLoadedCells();
    void peerCellRecorded(std::string_view cellKey);
    bool awaitsRecord(const MWWorld::CellStore* cell);

    /** OT3-349 (CLIENT): a script moved the LOCAL PLAYER (Position, PositionCell, SetPos, Move,
     *  MoveWorld, SetAtStart). noteMoveEffect skips the player, so the server saw a same-cell jump
     *  with no cause and refused it as a cheat. The latest such move, with the script that made it
     *  and where it put the player, is kept until taken (mp.takeSelfScriptMove); player.lua names
     *  it on the jump's PlayerCellChange. */
    struct SelfScriptMove
    {
        bool mSet = false;
        std::string mScript;
        std::string mCellKey;
        float mPos[3] = { 0.f, 0.f, 0.f };
        bool mCarries = false; // noteSelfTeleport: the followers come along
        bool mLight = false; // noteSelfTeleportLight: an Intervention
    };
    void noteSelfScriptMove(const MWWorld::Ptr& player);
    SelfScriptMove takeSelfScriptMove();
    /** Finding 025 (CLIENT): the engine moved the LOCAL PLAYER with an ActionTeleport that leaves
     *  the followers behind (teleportFollowers false: Recall, Almsivi / Divine Intervention, COC,
     *  COE, the void reset). Where it put the player is kept until taken (mp.takeSelfTeleport);
     *  player.lua marks the jump's PlayerCellChange `alone`, and the peer then does not carry the
     *  avatar's followers (global.lua), as vanilla leaves them where they stood. mScript unused.
     *  Finding 1881: `carries` = one that brings them (a load door, a paid trip). A hatch that leads a few steps on in the
     *  same room is no jump by its length, so nobody told the peer and they stayed a floor below. */
    void noteSelfTeleport(const MWWorld::Ptr& player, bool carries);
    /** OT3-2696: ...and it was an Intervention: light stands around whoever arrives, for the others too. */
    void noteSelfTeleportLight();
    SelfScriptMove takeSelfTeleport();
}

#endif
