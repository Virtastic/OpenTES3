# Added by Virtastic (https://virtastic.app) for OpenTES3, 2026.
# OT3-745: fuzz target for the inbound frame decode (apps/openmw/mwmp/inbounddecode.cpp) and the
# LuaUtil::deserialize of the bodies it hands to Lua. Only built with -DBUILD_MWMP_FUZZ=ON (off by
# default: the engine bake and the peer image never build it). See README.md here.
#
# MWMP_FUZZ_ENGINE:
#   libfuzzer   (default) clang, -fsanitize=fuzzer with ASan + UBSan; runs as a libFuzzer binary
#   standalone  any compiler; a replay driver (files or stdin), for AFL++ or replaying a corpus
set(MWMP_FUZZ_ENGINE "libfuzzer" CACHE STRING "Fuzz engine for mwmp_fuzz_inbound: libfuzzer or standalone")
set_property(CACHE MWMP_FUZZ_ENGINE PROPERTY STRINGS libfuzzer standalone)

add_executable(mwmp_fuzz_inbound
    fuzz_inbound.cpp
    ${CMAKE_SOURCE_DIR}/apps/openmw/mwmp/inbounddecode.cpp
)
target_include_directories(mwmp_fuzz_inbound PRIVATE ${CMAKE_SOURCE_DIR}/apps/openmw)
target_link_libraries(mwmp_fuzz_inbound components)

if (MWMP_FUZZ_ENGINE STREQUAL "libfuzzer")
    if (NOT CMAKE_CXX_COMPILER_ID MATCHES "Clang")
        message(FATAL_ERROR "MWMP_FUZZ_ENGINE=libfuzzer needs clang (-DCMAKE_CXX_COMPILER=clang++ -DCMAKE_C_COMPILER=clang); "
            "use -DMWMP_FUZZ_ENGINE=standalone with another compiler")
    endif()
    set(MWMP_FUZZ_SANITIZERS "-fsanitize=fuzzer,address,undefined" "-fno-omit-frame-pointer" "-fno-sanitize-recover=undefined")
    target_compile_options(mwmp_fuzz_inbound PRIVATE ${MWMP_FUZZ_SANITIZERS})
    target_link_options(mwmp_fuzz_inbound PRIVATE ${MWMP_FUZZ_SANITIZERS})
elseif (MWMP_FUZZ_ENGINE STREQUAL "standalone")
    target_compile_definitions(mwmp_fuzz_inbound PRIVATE MWMP_FUZZ_STANDALONE)
else()
    message(FATAL_ERROR "MWMP_FUZZ_ENGINE must be libfuzzer or standalone, not '${MWMP_FUZZ_ENGINE}'")
endif()

if (UNIX AND NOT APPLE)
    target_link_libraries(mwmp_fuzz_inbound ${CMAKE_THREAD_LIBS_INIT})
endif()
