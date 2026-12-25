#ifndef OPENMW_MWMP_PLAYERSIDES_HPP
#define OPENMW_MWMP_PLAYERSIDES_HPP

#include <map>
#include <set>
#include <utility>
#include <vector>

// OT3-1063 (finding 525): WHO MAY FIGHT WHOM BETWEEN TWO PLAYERS' SIDES (pure; the host compiler
// tests it, server/test/playersides.test.ts).
//
// In single player there is one side: the player, and what follows it. An actor joins a fight
// because an ally was struck by, or struck, the other body (the hit-attempt memory), and no ally of
// the player can ever be struck by another player. With friends it can: a stray blow, an area spell,
// an on-strike enchantment or a reflected spell of a friend left the summoner's body remembering
// the friend as its foe, and every creature it summoned from then on came up fighting the friend.
//
// The rule: a body on one player's side (the player's avatar, its summons, followers, escorts and
// commanded creatures) fights a body on another's only while the server lets the first player hurt
// the second (PvpPairs: a consented duel, both flagged, the Arena; never two party members outside
// a duel). It holds for starting, joining, remembering and continuing. Between a player's side and
// the world, and inside one side, vanilla decides.
namespace MWMP
{
    // How long a player's blow on another player counts as a fight in progress (a duel): a player's
    // body holds no Combat package, so the blow is all that says the two are fighting.
    constexpr float kPlayerBlowMemorySec = 30.f;

    // Whose side `body` is on: the player whose avatar it is, else that of a master it serves, up
    // the chain (a companion's summon is the player's). 0 = nobody's, the world's own actor.
    // `playerOf(body)`: player id or 0. `mastersOf(body)`: the bodies it serves, in order.
    template <class Body, class PlayerOf, class MastersOf>
    int playerSideOf(const Body& body, const PlayerOf& playerOf, const MastersOf& mastersOf, int depth = 4)
    {
        if (const int player = playerOf(body); player > 0)
            return player;
        if (depth <= 0)
            return 0; // two actors following each other
        for (const Body& master : mastersOf(body))
            if (const int side = playerSideOf(master, playerOf, mastersOf, depth - 1); side > 0)
                return side;
        return 0;
    }

    // `pairAllowed`: may the actor's player hurt the target's right now.
    inline bool playerSidesMayFight(int actorSide, int targetSide, bool pairAllowed)
    {
        if (actorSide <= 0 || targetSide <= 0 || actorSide == targetSide)
            return true;
        return pairAllowed;
    }

    // Finding 961: WHAT A PLAYER'S SWING, ARROW OR THROWN WEAPON PASSES BY. In single player nobody of
    // yours stands between you and the enemy; with friends somebody always does, and the swing went
    // to the nearest body: the friend's was struck, refused the blow, and the enemy behind it was
    // never hit. A body the striker may not harm is not there for the blow, if nothing can come of
    // meeting it: another player's own body, or a creature they summoned. Only somebody unique who
    // follows a stranger is met: the striker may fight a copy of his own (scripts/mp/forkrule.lua).
    // Finding 971: not a hireling, a pack animal or a commanded creature (`canBecomeCopy` false), nor
    // any companion of a friend, whom the striker never fights (findings 525 and 963).
    inline bool strikePassesBy(bool mayFight, bool canBecomeCopy, bool sameParty)
    {
        return !mayFight && (!canBecomeCopy || sameParty);
    }

    // Finding 972: THE AREA SPELL OF A PLAYER'S CREATURE AND THE PEOPLE EVERYBODY SHARES. A summon or a
    // companion casts at whoever it fights, and in single player whoever else stood in the blast was hurt
    // and turned on the player. Here that is the shopkeeper of every player: wounded or killed for all of
    // them, and a bounty for the summoner, by an accident nobody could prevent. A player's own area spell
    // opens a private fight instead (scripts/mp/combat.lua hitOrFork); a creature's spares whoever lives in
    // peace and fights nobody on that side. `peaceful`: placed by the game, alive, not hostile by default.
    inline bool strayMagicSpares(
        int casterSide, bool casterIsPlayer, int targetSide, bool targetPeaceful, bool fightingUs)
    {
        return casterSide > 0 && !casterIsPlayer && targetSide <= 0 && targetPeaceful && !fightingUs;
    }

    // Finding 1616: THE BLOW OF A PLAYER'S CREATURE IS THE PLAYER'S. A witness attacks a thief, the thief's summon
    // or hireling strikes back, and the guild guide of every player lay dead for all of them for days. The player's
    // own blow opens a private fight with a copy (scripts/mp/forkrule.lua); so does their creature's. `forks`: a
    // blow of the player on the target would (strikehold.hpp holdsStrike). Not on a creature of any player's.
    inline bool creatureForks(int attackerSide, bool attackerIsPlayer, int targetSide, bool forks)
    {
        return attackerSide > 0 && !attackerIsPlayer && targetSide <= 0 && forks;
    }

    // Findings 962 and 974: WHICH EFFECTS DO NOT PASS between two sides that may not fight. All harm. And what
    // only takes something away, though the game's data does not call it harmful (`takesAway`: a Dispel ends
    // your spells and summons, a weak Levitate holds you to a crawl), unless a friend does it: the same line as
    // for a spell cast by hand (server/src/core/combat.ts FRIENDS_ONLY).
    inline bool magicRefused(bool mayFight, bool harmful, bool takesAway, bool sameParty)
    {
        return !mayFight && (harmful || (takesAway && !sameParty));
    }

    // Finding 977: A SPELL IN FLIGHT. A spell cast at a target flies in the caster's own game, and what it
    // touches there is what it hits. A friend or a stranger in the line stopped a fireball that could do nothing
    // to him, and the enemy behind was not burned. It flies past a player on whom none of its effects can land;
    // one that heals, too, meets them. `never`: an effect no player ever takes from another (combat.ts
    // EFFECTS_NEVER_ON_PLAYERS).
    struct BoltEffect
    {
        bool harmful = false;
        bool takesAway = false;
        bool never = false;
    };
    inline bool boltPassesBy(const std::vector<BoltEffect>& effects, bool mayFight, bool sameParty)
    {
        for (const BoltEffect& e : effects)
            if (!e.never && !magicRefused(mayFight, e.harmful, e.takesAway, sameParty))
                return false;
        return true;
    }

    // Finding 1615: does a fight the struck one is in already make this blow no assault? In the original any fight with a person
    // does (isEngagedWithActor), and every person but the player is one of the world. Here the foe may be another player: whoever
    // that player has angered is not free for a stranger to beat up. So: the striker's own fight, their party's, or one with a
    // person of the world. `foeSide`: whose side the foe is on, 0 = nobody's.
    inline bool fightExcusesBlow(int strikerSide, int foeSide, bool foeIsPerson, bool sameParty)
    {
        return foeIsPerson && (foeSide <= 0 || foeSide == strikerSide || sameParty);
    }

    // Finding 1866: `payer` has paid the fine, and a witness of the crime lets it go: with whom does he stop fighting? With the
    // payer's whole side, as in the original, where the companions are the player's. And with a friend of the payer's
    // party who had come to help: that was no crime (above), so they owe nothing and could never pay for peace. One who
    // owes for a crime of their own has their own fine to pay; a stranger's fight is a stranger's.
    inline bool fineEndsFight(int payer, int foeSide, bool sameParty, int foeBounty)
    {
        return foeSide > 0 && (foeSide == payer || (sameParty && foeBounty <= 0));
    }

    // The server's PvpPairs {victim: attackers who may hurt them}, a whole table each time. Default
    // deny: until the first one arrives nobody may hurt another player, as in scripts/mp/avatar.lua.
    class PvpPairTable
    {
    public:
        void set(std::map<int, std::set<int>> attackersOf) { mAttackersOf = std::move(attackersOf); }

        bool allowed(int attacker, int victim) const
        {
            const auto it = mAttackersOf.find(victim);
            return it != mAttackersOf.end() && it->second.count(attacker) != 0;
        }

    private:
        std::map<int, std::set<int>> mAttackersOf;
    };
}

#endif
