// Added by Virtastic (https://virtastic.app) for OpenTES3, 2026.
// See WASM_ADAPTATIONS.md at the repository root for details of the changes.
#ifndef OPENMW_APPS_OPENMW_WEBUSERCONFIG_H
#define OPENMW_APPS_OPENMW_WEBUSERCONFIG_H

#include <cstdlib>
#include <filesystem>

namespace OMW
{
    // OT3-769: THE WEB BUILD'S USER CONFIG DIR, read where any context may ask for it. index.html
    // sets XDG_CONFIG_HOME before main(): /userdata/config online, and since OT3-293 the single
    // player game's own store (<sp root>/config) offline. The engine reads settings.cfg and the
    // Lua storage from <XDG_CONFIG_HOME>/openmw (ConfigurationManager::getUserConfigPath), so the
    // writes outside a frame (the page's flush, the Options window's deferred save) must use the
    // same dir. They had /userdata/config/openmw hard-coded, which single player no longer
    // mounts: what a mod stored, and every Options change, went into memory and was gone at the
    // next reload (s781). getenv is a plain read of the environment the page set: safe outside a
    // frame, unlike the ConfigurationManager (settingswindow.cpp's note).
    inline std::filesystem::path webUserConfigDir()
    {
        const char* xdg = std::getenv("XDG_CONFIG_HOME");
        return std::filesystem::path((xdg != nullptr && *xdg != '\0') ? xdg : "/userdata/config") / "openmw";
    }
}

#endif
