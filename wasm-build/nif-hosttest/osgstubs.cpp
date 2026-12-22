// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1131: OSG's matrix sources (linked natively for the node-collapse test) log through
// osg::notify; a stream that drops everything stands in for libosg's.
#include <osg/Notify>
#include <ostream>
#include <streambuf>
namespace osg
{
    namespace
    {
        struct NullBuf : std::streambuf
        {
            int overflow(int c) override { return c; }
        };
    }
    bool isNotifyEnabled(NotifySeverity) { return false; }
    std::ostream& notify(const NotifySeverity)
    {
        static NullBuf buf;
        static std::ostream out(&buf);
        return out;
    }
}
