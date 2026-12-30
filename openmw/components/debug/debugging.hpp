#ifndef DEBUG_DEBUGGING_H
#define DEBUG_DEBUGGING_H

#include <filesystem>
#include <functional>
#include <string_view>

#include <components/misc/guarded.hpp>

#include "debuglog.hpp"

namespace Debug
{
    // ANSI colors for terminal
    enum Color
    {
        Reset = 0,
        DarkGray = 90,
        Red = 91,
        Yellow = 93
    };

#ifdef _WIN32
    bool attachParentConsole();
#endif

    using LogListener = std::function<void(Debug::Level, std::string_view prefix, std::string_view msg)>;
    void setLogListener(LogListener);

    // Can be used to print messages without timestamps
    std::ostream& getRawStdout();

    std::ostream& getRawStderr();

    Misc::Locked<std::ostream&> getLockedRawStderr();

    /// Waits until the lines logged so far are written, at most timeoutMs for each target (OT3-3461). A signal handler may
    /// call it.
    void waitForLogs(int timeoutMs) noexcept;

    Level getDebugLevel();

    Level getRecastMaxLogLevel();

    // Redirect cout and cerr to the log file
    void setupLogging(const std::filesystem::path& logDir, std::string_view appName);

    int wrapApplication(
        int (*innerApplication)(int argc, char* argv[]), int argc, char* argv[], std::string_view appName);
}

#endif
