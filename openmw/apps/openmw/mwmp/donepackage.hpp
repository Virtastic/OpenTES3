// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_MWMP_DONEPACKAGE_H
#define OPENMW_MWMP_DONEPACKAGE_H

namespace MWMP
{
    /** OT3-1063 (finding 1064): WHAT GetCurrentAIPackage SAYS OF A PUPPET THAT HAS JUST ARRIVED. The game's follow and walk
     *  scripts ask "which package?" and, only if it is theirs, "is it done?". In the frame a package ends the original answers
     *  both (AiSequence::getLastRunTypeId). A page hears them in two messages, "done" and "no package", often in one frame:
     *  the second question was never reached. So the first run of a script that asks after a "done" hears the package that
     *  ended, whatever the holder says by now: one run, as the original has one frame.
     *  OT3-3620: AND A WALK THAT BEGAN AFTER IT IS NOT DONE. The flag GetAiPackageDone reads stays on a page until the page's
     *  own script gives an order. An NPC's hour of standing about ends as a package too; a friend's page kept that "done", the NPC
     *  then began to follow the leader, and the friend's script took the walk for over in its first second. */
    struct DonePackage
    {
        int mType = -1; // AiPackageTypeId of the package the holder's last "done" was about, -1 = not said
        unsigned long mRun = 0; // the script run (scriptRun()) that heard of it, 0 = none yet
        bool mNextWalk = false; // the holder has begun a walk since

        /** The holder's package went from `was` to `now` (-1 none). Travel, Escort and Follow are walks. */
        void changed(int was, int now)
        {
            if (was != now && now >= 1 && now <= 3)
                mNextWalk = true;
        }

        /** What GetAiPackageDone says: `flag` as it stands on the page. With another walk begun, for one run of a script only. */
        bool over(bool flag, unsigned long run)
        {
            if (!flag || !mNextWalk)
                return flag;
            if (mRun == 0)
                mRun = run;
            return mRun == run;
        }

        /** `said`: the holder's package now (-1 none); `done`: the flag GetAiPackageDone reads; `run`: this script run. */
        int read(int said, bool done, unsigned long run)
        {
            if (!done || mType < 0)
                return said;
            if (mRun == 0)
                mRun = run;
            return mRun == run ? mType : said;
        }
    };
}

#endif
