// Test host of openmw/apps/openmw/mwscript/selfstate.cpp (distphase.test.ts builds it with the game's own
// script compiler and interpreter). argv[1]: a file of blocks, each "S <name> <bytes>\n<text>\n",
// "G <global> <type s|l|f>\n" or "I <object id>\n". stdin: one case a line, "k=v;k=v" with globals by name and
// journal indexes as "j:quest". stdout, per case and script: "<name>\t<state>\t<why>", then "==".
// With no argument it plays MWRender::PagedStates: "set a=1 b=0", "left x y", "forget", "ask script x y known".
#include <apps/openmw/mwrender/pagedstates.hpp>
#include <apps/openmw/mwscript/selfstate.hpp>
#include <components/compiler/context.hpp>
#include <components/compiler/exception.hpp>
#include <components/compiler/extensions.hpp>
#include <components/compiler/extensions0.hpp>
#include <components/compiler/fileparser.hpp>
#include <components/compiler/nullerrorhandler.hpp>
#include <components/compiler/scanner.hpp>
#include <components/debug/debuglog.hpp>
#include <components/esm/refid.hpp>
#include <components/interpreter/program.hpp>
#include <components/misc/strings/lower.hpp>
#include <fstream>
#include <iostream>
#include <map>
#include <set>
#include <sstream>

// The interpreter's text formatting logs; nothing here prints one.
Log::Log(Debug::Level)
    : mShouldLog(false)
{
}
Log::~Log() {}

using Misc::StringUtils::lowerCase;
std::map<std::string, char> globals;
std::set<std::string> ids;

struct Ctx : Compiler::Context
{
    bool canDeclareLocals() const override { return true; }
    char getGlobalType(const std::string& name) const override
    {
        const auto it = globals.find(lowerCase(name));
        return it == globals.end() ? ' ' : it->second;
    }
    std::pair<char, bool> getMemberType(const std::string&, const ESM::RefId&) const override { return { ' ', false }; }
    bool isId(const ESM::RefId& name) const override { return ids.count(lowerCase(name.getRefIdString())) != 0; }
};

int playStates()
{
    MWRender::PagedStates states;
    const auto id = [](const std::string& s) { return ESM::RefId::stringRefId(s); };
    for (std::string line; std::getline(std::cin, line);)
    {
        std::istringstream in(line);
        std::string what, script;
        int x = 0, y = 0, known = 0;
        in >> what;
        if (what == "set")
        {
            MWRender::PagedStates::Verdicts verdicts;
            for (std::string part; in >> part;)
                verdicts[id(part.substr(0, part.find('=')))] = part.back() == '1';
            std::cout << "changed " << states.set(std::move(verdicts)).size() << "\n";
        }
        else if (what == "left" && in >> x >> y)
            states.left(x, y);
        else if (what == "forget")
            states.forgetCells();
        else if (what == "ask" && in >> script >> x >> y >> known)
            std::cout << (states.hidden(id(script), x, y, known != 0) ? "hidden" : "shown") << "\n";
    }
    return 0;
}

int main(int argc, char** argv)
{
    if (argc < 2)
        return playStates();
    std::ifstream in(argv[1], std::ios::binary);
    std::vector<std::pair<std::string, std::string>> texts;
    std::string line;
    while (std::getline(in, line))
    {
        const auto cut = line.rfind(' ');
        if (line.empty())
            continue;
        if (line[0] == 'G')
            globals[lowerCase(line.substr(2, cut - 2))] = line[cut + 1];
        else if (line[0] == 'I')
            ids.insert(lowerCase(line.substr(2)));
        else
        {
            std::string text(std::stoul(line.substr(cut + 1)), ' ');
            in.read(text.data(), static_cast<std::streamsize>(text.size()));
            texts.emplace_back(line.substr(2, cut - 2), std::move(text));
        }
    }
    Compiler::Extensions extensions;
    Compiler::registerExtensions(extensions);
    Ctx context;
    context.setExtensions(&extensions);
    std::map<std::string, Interpreter::Program> programs;
    for (const auto& [name, text] : texts)
    {
        Compiler::NullErrorHandler errors;
        Compiler::FileParser parser(errors, context);
        std::istringstream input(text);
        Compiler::Scanner scanner(errors, input, &extensions);
        try
        {
            scanner.scan(parser);
        }
        catch (const std::exception&)
        {
        }
        if (errors.isGood() && MWScript::mayHideItself(text))
            programs.emplace(name, parser.getProgram());
        else
            std::cerr << "skipped " << name << (errors.isGood() ? " (no disable)" : " (does not compile)") << "\n";
    }
    while (std::getline(std::cin, line))
    {
        std::map<std::string, float> facts;
        std::istringstream parts(line);
        for (std::string part; std::getline(parts, part, ';');)
            if (const auto eq = part.find('='); eq != std::string::npos)
                facts[lowerCase(part.substr(0, eq))] = std::stof(part.substr(eq + 1));
        const auto get = [&](const std::string& key) {
            const auto it = facts.find(lowerCase(key));
            return it == facts.end() ? 0.f : it->second;
        };
        const MWScript::SelfStateFacts source{ [&](std::string_view n) { return get(std::string(n)); },
            [&](std::string_view q) { return static_cast<int>(get("j:" + std::string(q))); } };
        for (const auto& [name, program] : programs)
        {
            std::string why;
            const auto s = MWScript::judgeSelfState(program, source, &why);
            std::cout << name << '\t'
                      << (s == MWScript::SelfState::Hidden ? "hidden" : s == MWScript::SelfState::Shown ? "shown" : "unsettled")
                      << '\t' << why << '\n';
        }
        std::cout << "==\n";
    }
}
