# Copyright (C) 2025-2026 Virtastic - https://virtastic.app
# SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#
# The physics replay (replay.cpp) as a host program: no container, no bake, no wasm.
#   make -C wasm-build/host-physics libs                 # once: native Bullet and OSG
#   make -C wasm-build/host-physics O=obj <W>/obj/replay
#   ./compare.sh <base binary> <new binary> <Data Files>
# T: the tree to build. M: the checkout that has deps/ (the main one: worktrees have no deps/). W: where
# objects go, outside the repo. I: the stub includes of the host syntax gate (SDL2, WebGPU, GLES).
# YAML: any yaml-cpp include dir. Give each tree its own O: an object is not rebuilt because T changed.
T ?= $(abspath $(dir $(lastword $(MAKEFILE_LIST)))/../..)
M ?= $(abspath $(shell git -C $(T) rev-parse --path-format=absolute --git-common-dir)/..)
R := $(T)
O ?= obj
I ?= $(HOME)/opentes3-work/syn-inc
YAML ?= $(HOME)/opentes3-work/sp1063/yaml-include
W ?= $(HOME)/opentes3-work/b6-lightsim
DEFS := -DOMW_WEBGPU -DBT_USE_DOUBLE_PRECISION -DNDEBUG
INC := -include $(R)/wasm-build/include/gl_compat.h -I $(I)/stub -I $(I)/SDL2 -I $(M)/wasm-build/webgpu/.tools/gles/include -I $(I)/webgpu-include \
  -I $(R)/openmw -I $(R)/openmw/apps/openmw -I $(M)/deps/wasm64/include -I $(M)/deps/src/bullet3/src -I $(M)/deps/wasm64/include/MYGUI \
  -I $(M)/deps/src/boost_1_85_0 -I $(YAML) -I $(M)/deps/src/recast/Detour/Include \
  -I $(M)/deps/src/recast/Recast/Include -I $(M)/deps/src/recast/DetourCrowd/Include -I $(R)/openmw/extern/sol3 -I $(R)/openmw/extern/Base64 -I $(R)/openmw/extern -I $(R)/openmw/extern/smhasher/include -I $(R)/openmw/extern/smhasher/include/smhasher -I $(M)/deps/src/bullet3/examples/ThirdPartyLibs/zlib
CXXF := -std=c++20 -MMD -MP -O2 -g1 -w -ffunction-sections -fdata-sections $(DEFS) $(INC)
BS := $(M)/deps/src/bullet3/src
OSGS := $(M)/deps/src/osg/src

BULLET := $(wildcard $(BS)/LinearMath/*.cpp $(BS)/LinearMath/TaskScheduler/*.cpp $(BS)/BulletCollision/*/*.cpp)
OSGC := $(wildcard $(OSGS)/osg/*.cpp $(OSGS)/OpenThreads/pthreads/*.cpp* $(OSGS)/OpenThreads/common/*.cpp)
BO := $(patsubst $(BS)/%.cpp,$(W)/lib/bullet/%.o,$(BULLET))
OO := $(patsubst $(OSGS)/%,$(W)/lib/osg/%.o,$(OSGC))

$(W)/lib/bullet/%.o: $(BS)/%.cpp
	@mkdir -p $(@D); g++ -O3 -DNDEBUG -DBT_USE_DOUBLE_PRECISION -w -I $(BS) -c $< -o $@
$(W)/lib/osg/%.o: $(OSGS)/%
	@mkdir -p $(@D); g++ -std=c++17 -O2 -DNDEBUG -w -fpermissive -ffunction-sections $(INC) -I $(OSGS)/OpenThreads/pthreads -c $< -o $@ 2>$@.err || echo "osg skip $<"
libs: $(BO) $(OO)
	ar rcs $(W)/lib/libbullet.a $(BO)
	rm -f $(W)/lib/libosg.a; ar rcs $(W)/lib/libosg.a $$(for f in $(OO); do [ -f $$f ] && echo $$f; done)
.PHONY: libs

C := $(R)/openmw/components
A := $(R)/openmw/apps/openmw
override O := $(W)/$(O)
CSRC := $(foreach d,esm esm3 esm4 esmloader nif nifbullet vfs bsa files misc toutf8 debug settings platform fallback loadinglistener,$(wildcard $(C)/$(d)/*.cpp)) \
  $(addprefix $(C)/resource/,bulletshape.cpp bulletshapemanager.cpp niffilemanager.cpp multiobjectcache.cpp nifstats.cpp stats.cpp cachestats.cpp bgsmfilemanager.cpp) \
  $(C)/sceneutil/positionattitudetransform.cpp $(C)/sceneutil/visitor.cpp $(C)/detournavigator/collisionshapetype.cpp
CSRC := $(filter-out %qtconversion.cpp %helpviewer.cpp %scalableicon.cpp %application.cpp %win32.cpp %/linuxpath.cpp %/filestdio.cpp %/geniconv.cpp %/debugdraw.cpp %gldebug.cpp %windows%, $(CSRC)) $(R)/openmw/extern/smhasher/MurmurHash3.cpp
ASRC := $(wildcard $(A)/mwphysics/*.cpp) $(addprefix $(A)/mwworld/,class.cpp ptr.cpp livecellref.cpp cellref.cpp refdata.cpp cell.cpp cellstore.cpp esmstore.cpp store.cpp manualref.cpp) \
  $(addprefix $(A)/mwmechanics/,creaturestats.cpp stat.cpp spells.cpp activespells.cpp aisequence.cpp magiceffects.cpp actorutil.cpp npcstats.cpp) \
  $(A)/mwbase/environment.cpp $(A)/mwmp/phases.cpp $(A)/mwmp/puppets.cpp $(A)/mwworld/timestamp.cpp $(A)/mwmechanics/spelllist.cpp $(A)/mwrender/bulletdebugdraw.cpp
CO := $(patsubst $(R)/openmw/%.cpp,$(O)/%.o,$(CSRC) $(ASRC))
$(O)/%.o: $(R)/openmw/%.cpp
	@mkdir -p $(@D); g++ $(CXXF) -c $< -o $@ 2>$@.err || { echo "FAIL $<"; grep -m3 error $@.err; rm -f $@; true; }
objs: $(CO)
	@echo "built $$(ls $(CO) 2>/dev/null | wc -l) of $(words $(CO))"
.PHONY: objs
$(O)/gen/world_fake.hpp: $(A)/mwbase/world.hpp
	@mkdir -p $(@D); perl -0pe 's/\)(\s*const)?\s*= 0;/)$$1;/g; s{"\.\./}{"apps/openmw/}g; s{"rotationflags}{"apps/openmw/mwbase/rotationflags}' $< > $@
$(O)/replay.o: $(R)/wasm-build/host-physics/replay.cpp $(O)/gen/world_fake.hpp
	g++ $(CXXF) -I $(O)/gen -I $(A)/mwbase -c $< -o $@
$(O)/replay: $(O)/replay.o $(W)/lib/colour.o objs
	g++ -no-pie -Wl,--gc-sections -Wl,--unresolved-symbols=ignore-all -o $@ $(O)/replay.o $(W)/lib/colour.o $$(ls $(CO) 2>/dev/null) $(W)/lib/libosg.a $(W)/lib/libbullet.a -lpthread
$(W)/lib/colour.o: $(M)/deps/src/mygui/MyGUIEngine/src/MyGUI_Colour.cpp
	g++ $(CXXF) -c $< -o $@
-include $(CO:.o=.d) $(O)/replay.d
