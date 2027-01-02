# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

Kaj's personal website (GitHub Pages style static pages: `index.html`, `music.html`, `projects.html`, etc.) plus **Kaj Simulator**, a large Three.js open-world driving/on-foot/plane game at `game.html` with optional WebSocket multiplayer. Most development work happens on the game.

## Commands

- `npm install`, then `npm start` (alias `npm run dev` / `npm run server`): runs `server.js` (Express + WebSocket) on `http://localhost:3000`. With Let's Encrypt certs present (`/etc/letsencrypt/live/kaj.services`, overridable via `SSL_CERT_DIR`/`SSL_KEY_PATH`/`SSL_CERT_PATH`) it serves HTTPS on 443 instead. `PORT`, `PUBLIC_PORT`, `PUBLIC_ORIGIN` override.
- Play: open `http://localhost:3000/game.html`. Start puts you in single player; the settings menu's Admin tab, **Join multiplayer**, asks for your name (kept in localStorage `kajsim.playerName`; game.html `showJoinMultiplayer` / `closeJoinMultiplayer` -> `startMultiplayer`) and connects (reload to leave). Dev fly (F12): `-` / `=` step the view distance (5 km x 0.5..6, and the map / ground / Ohio water stream that much further), G turns the grass on / off. URL params: `?map=test` loads the test map instead of Ohio, `?server=ws://host:port` picks another game server, `?time=21.5` starts the day/night clock at that hour (otherwise it follows the wall clock so all clients agree; the E2E runner uses `?time=12`).
- `node tools/buildMapKtx2.mjs --basisu <basisu(.exe) | basisu_st.wasm>` bakes GPU-compressed `.ktx2` copies of the map's big textures next to the originals and lists them in `mapfinal/ktx2.json`; phones on High load those (`?ktx2=1` / `0` forces it), since the uncompressed textures need ~1.9 GB of GPU memory.
- `python tools/buildWebTextures.py` (needs Pillow) bakes WebP copies of the map's big textures into `.cache/webtex/` (same pixel size, ~1/5 of the bytes: the textures were ~220 MB of a first load). server.js sends a copy in place of the original when it's newer than it; re-run after changing textures, and run it on the live server too.
- `node --max-old-space-size=8192 tools/buildVegetation.mjs` re-bakes `js/game/data/vegetation.bin` (every tree, shrub and the ground cover; see **Vegetation**). Downloads ~400 MB once into `.cache/veg`; reads buildings.json, sidewalks.json, streetMap.json, bars.json, gasStations.json and the /mapfinal OBJs, so re-run it after those change.
- `node tools/buildBars.mjs` re-bakes `js/game/data/bars.json` (the downtown bars' storefronts) from the same OSM extract.
- `node tools/buildDrumSamples.mjs` re-bakes `media/drums/` (the drum kit; see **The band**) from Virtuosity Drums. Downloads ~150 MB once into `.cache/drums`; needs ffmpeg.
- `node tools/buildStringSamples.mjs` re-bakes `media/guitar/` and `media/bass/` (the recorded strings, `stringSamples.js`; see **The Stratocaster**) from FreePats FSBS Direct (a Fender, DI) and Karoryfer's Black And Blue Basses (CC0). Downloads ~200 MB once into `.cache/strings`; needs ffmpeg.
- Admin console: `npm run admin` (tools/admin.js) on the server machine, e.g. after `ssh -t you@host 'cd <repo> && npm run admin'`; `npm run admin -- weather rain 0.7` runs one command. See docs/FEATURES.md **Admin console and weather**.
- `node tools/bakeVoices.mjs` bakes people's street talk and small talk into `.cache/tts/` as MP3s in every voice (Kitten + Kokoro, ~2.5 h, resumable, needs ffmpeg; see **People's talk and voices**). Re-run after changing streetTalk.js / npcSmallTalk.js lines, and on the live server; `--voice=Leo` bakes only Kaj's (~4 min; needed after changing his `speed` in tts.js `FIXED`).
- `python tools/buildCrashSounds.py` (needs ffmpeg, numpy, scipy) re-bakes `media/crash/` (the car crash recordings; see **Car crashes**) from archive.org.
- `node tools/buildLoadingSongs.mjs` lists every song under `media/loadingmusic` into its `songs.json`; the loading screen plays random ones from it and game.html's own few, one after another. Re-run after adding songs.
- `node tools/buildOhioTerrain.mjs` fetches / bakes `terrain/ohio/` (16 km ground tiles over the box round Ohio, ~670 tiles, ~1.3 GB; ~1 h the first time, cached in `.cache/dem-ohio`; see **Terrain and bridges**). Restart the server after.
- `node --max-old-space-size=14000 tools/buildOhioMap.mjs` re-bakes `ohiomap/` (the Maps app's tiled map of all of Ohio, ~1 min; see **Map**) from the Geofabrik Ohio .osm.pbf in `.cache/toledo/geofabrik/`.
- Ohio's detailed buildings (see **Ohio's detailed buildings**): `node --max-old-space-size=16000 tools/ohio/exportOhioBuildingsOsm.mjs`, `python tools/ohio/fetchOverture.py` (~4 min), `python tools/ohio/buildOhioBuildingAttrs.py` (~15 min) into `mapohio/bld/`.
- `node --max-old-space-size=12000 tools/ohio/buildOhioProps.mjs` (~3 min) bakes `mapohio/props/` (Ohio's street lamps, power lines, traffic signals, signs; and `mapohio/roads/`, the road net the statewide traffic drives; see **Ohio's lamps, power lines and signals**). Re-run after the building bake.
- `node --max-old-space-size=10000 tools/ohio/buildOhioCover.mjs` (~6 min, downloads the Ohio CDL once) bakes `mapohio/cover/` (what grows where in Ohio: trees and the kind of grass; see **Ohio's trees and grass**). Re-run after the building bake.
- `node tools/ohio/towns/newKnoxville.mjs` re-bakes New Knoxville (see **Modelled towns**): its looks, streets / sidewalks for traffic and people, water tower. Re-run after the Ohio map or building bakes.
- The rest of Ohio in 3D (see **The rest of Ohio (3D)**): `node --max-old-space-size=20000 tools/ohio/extractOhio.mjs` (~10 min), then `node tools/ohio/bakeOhio.mjs` (~2 h, resumable; log `.cache/ohio/bake.log`), into `mapohio/` with Toledo's parts. Restart the server after (it pre-bakes the parts' bins in the background).
- `node --max-old-space-size=12000 tools/exportBg.mjs` re-exports Bowling Green's /mapfinal from map.osm with US road widths (`tools/usRoadWidths.mjs`) and its motorways, ramps and roundabouts curved (`tools/smoothRoads.mjs`; see **Road widths (US)**), ~3 min; then re-run the map bakes listed there and `tools/ohio/gradeRoads.mjs` (BG's ramp surfaces are read from map.osm). `--skip-export` redoes only the materials and parts from the last export (restore mapfinal/materials.mtl from git first, or its new materials are appended twice).
- `node --max-old-space-size=8000 tools/ohio/buildRoundabouts.mjs` (~30 s) bakes `mapohio/roundabouts.json` (see **Roundabouts**).
- Toledo (streamed second map, `/mapohio`; see **Toledo**): `node --max-old-space-size=12000 tools/toledo/extractToledo.mjs` (from Geofabrik's Ohio .osm.pbf in `.cache/toledo/geofabrik/`), `node tools/toledo/exportToledo.mjs` (OSM2World, ~10 min), `node --max-old-space-size=20000 tools/toledo/buildToledoParts.mjs`. After `node tools/buildTerrain.mjs` (which covers Toledo too) re-run `node tools/buildBridges.mjs` (bridges live in terrain.bin's header).
- `node --max-old-space-size=12000 tools/ohio/buildTurbines.mjs` (~1 min) bakes `js/game/data/skyline.json` (Ohio's wind turbines and radio masts; see **More little things**).
- `node tools/buildRailLines.mjs` re-bakes `js/game/data/railLines.json` (the railway lines trains run on and their level crossings; see **Trains**).
- `node --max-old-space-size=12000 tools/ohio/buildOhioTowns.mjs` (~70 s) bakes `mapohio/towns/` (every Ohio town's seven regions and made-up businesses), then `node --max-old-space-size=8000 tools/ohio/buildOhioNav.mjs 7` (~2 min) `mapohio/nav/` (its sidewalks, doors, seats, parking for people); see **Ohio's towns**. Re-run after the building bake, then the sidewalk bake.
- `node --max-old-space-size=16000 tools/ohio/buildOhioSidewalks.mjs` bakes `mapohio/sidewalks/` (Ohio's kerbs and sidewalks outside BG, see **Kerbs and sidewalks**). Re-run after the building bake.
- `node tools/buildSidewalks.mjs` re-bakes `js/game/data/sidewalks.json` (kerbs, sidewalks, downtown paving; see **Kerbs and sidewalks**). Run it after `npm run build:nav`.
- `node --max-old-space-size=16000 tools/ohio/buildOhioRoadMarkings.mjs` bakes `mapohio/markings/` (Ohio's road markings outside BG, see **Road markings**).
- `node --max-old-space-size=16000 tools/ohio/buildOhioWater.mjs` bakes `mapohio/water/` (Ohio's lakes, rivers and creeks outside BG, see **Water**).
- `node --max-old-space-size=12000 tools/ohio/buildHighways.mjs` bakes `mapohio/highways.json` (every motorway / trunk in Ohio for the highway traffic, see **Highway traffic**).
- `node tools/buildRadioStations.mjs [--refresh]` re-bakes `js/game/data/radioStations.json` (the car radio's real Ohio FM / AM stations from the FCC's records, each with its live stream, probed; see **The car radio (real Ohio stations)**). Cached in `.cache/radio` (~5 min the first time); `--refresh` re-downloads. Streams play through server.js `/api/radio/:id`.
- `node --max-old-space-size=16000 tools/ohio/gradeRoads.mjs` grades the ground under Ohio's roads into terrain/ohio and terrain.bin's base level (see **Graded roads (Ohio)**); then delete .cache/mapohio-bin and restart the server. `node --max-old-space-size=12000 tools/ohio/buildGuardrails.mjs` bakes `mapohio/guardrails/` (**Guard rails on ramps**).
- `node tools/buildRoadMarkings.mjs` re-bakes `js/game/data/roadMarkings.json` (US road markings from the OSM lane tags; see **Road markings**).
- `npm run build:nav`: re-bakes `js/game/data/cityNav.json` (road graph, sidewalks, furniture, hangouts, typed building doors, parking stalls, drive-through lanes) from the OSM extract via `tools/buildCityNav.mjs` (needs a big heap; script sets 8GB). `tools/buildStreetSigns.mjs` similarly produces `streetSigns.json`, and `tools/buildStreetLamps.mjs` produces `streetLamps.json` (OSM2World lamps already in /mapfinal + new lamps along every lit street). `node tools/buildPowerLines.mjs` produces `powerLines.json` (every OSM power pole and the minor_line / line spans between them).
- Unit tests (Node built-in runner, ESM): `node --test test/unit/` or a single file `node --test test/unit/vehicle.test.js`.
- E2E tests drive headless Edge/Chrome over raw CDP (no Selenium): `node test/run-all-tests.js [--suite=functional|benchmark] [--mock] [--browser=edge|chrome] [--target=<page>] [--frames=N] [--verbose]`. `--mock` runs against `test/mock-game.html`; `BROWSER_PATH` overrides the browser binary. Individual suites: `node test/e2e-functional.test.js`, `node test/e2e-benchmark.test.js`. See `TEST_INFRA.md` for the harness details.
- `node tools/driveBench.js [--seconds=90] [--alloc] [--save-profile]` drives a car round town on High (headless, real GPU, own server on :3123) and reports frame times, hitches and the functions behind them (see **Drive benchmark** in docs/FEATURES.md).
- There is no lint step or bundler in use (`vite.config.js` is vestigial; `server.js` serves the repo root statically).

## Architecture

**No build step.** `game.html` (~20k lines) has an inline `<script type="module">` that imports ES modules straight from `js/game/*.js` (`js/game/package.json` sets `"type": "module"`). Three.js comes from an importmap pointing at unpkg `three@0.160.0` (even though `package.json` lists 0.182): use 0.160 APIs. Rapier is copied for local use by `scripts/copy-rapier.js`.

**`js/game/main.js` is the engine core:** the fixed 60 Hz step (`stepSimulation(dt)`), the `SpatialGrid` broadphase (`spatialGrid.js`; extents / cell size in `config.js`) and the `window.__GAME__` automation API. Unit tests (`test/unit/gameApi.test.js`), the CDP E2E tests and `test/mock-game.html` (a conformance mock) all depend on that API's shape.

**Detailed notes live in `docs/FEATURES.md`.** Before working on a system, read its section there (find it by the bold heading named below); when you change a system, update its section. The index below only says where things are.

### Gotchas

- Headless Edge renders only a few fps: E2E scripts should step the simulation by hand when waiting on game time.
- Shader compiles on screen freeze the game 0.2-2 s. New materials must be compiled at load (`compileAsync`); sweep a subtree with `sweepSinglePass(root)` before compiling it. Changing a grass or plant shader needs its `customProgramCacheKey` bumped.
- `scene.matrixAutoUpdate = false`, and the map / tree / sign / real-building roots are frozen after load: moving something under them needs its matrices updated by hand.
- Moving the player in height needs `setPlayerY` (the controller keeps its own y).
- Ground height is `surfaceAt(x, z, y)` / game.html `groundY` (terrain plus bridge decks), never a flat 0. Out in Ohio it comes from tiles fetched as you go: check `terrain.groundReadyAt(x, z)` before placing things there.
- The world reaches ~330 km from the origin: geometry or instances that can be far out must keep their vertices near their own anchor (`_buildTileMesh(tile, true)`, `renderAnchor.js anchorInstances`), else they shimmer (see **Far from the origin**).
- Sound: route recorded one-shots through soundFx.js `playClip`, not a cloned `<audio>`. Anything meant to bypass the drug / mute bus uses `speakers(ctx)` or `__keepAudible`.
- Fog is by distance from the eye (patched `fog_vertex`), so culling uses the fog distance itself.
- Baked data must stay in sync with the OSM extract the map came from: re-run `npm run build:nav` (then the sidewalk bake) when the map changes, and vegetation after its inputs change.
- Bump `VERSION` in `arcade/sw.js` when arcade files change.
- Many files are CRLF: scripted string replacements must normalise line endings.
- Most features are local only (not synced in multiplayer) unless their section says otherwise.

### Feature index

Each line: the heading in `docs/FEATURES.md`, the main files, the debug handle and the tests.

- **Vegetation**: vegetation.js, vegetationArt.js, vegetationWind.js, grass.js, tools/buildVegetation.mjs; tools/vegetationPreview.html; test vegetation.test.js.
- **Garage and car mechanics**: garage.js, carParts.js, carSim.js, carBay.js; `__GARAGE__`; tools/carBayPreview.html; tests carParts, carSim.
- **Racing parts, the auto shop, flying**: carParts.js (racing / flight parts), autoShop.js, shopView.js, shopPlan.js, carStyle.js, flyingCar.js; `__AUTOSHOP__`; test shopPlan.
- **Space**: spaceWorld.js, orbit.js; `__SPACE__`; test orbit.
- **Districts**, **District streaming**: districts.js, districtStreaming.js, pedestrianScenes.js, parkedCars.js, airTraffic.js; `__DISTRICTS__` (also the free camera `view`).
- **Ohio's towns: seven regions each**: towns.js, townNav.js, townScenes.js, townLooks.js, tools/ohio/ (buildOhioTowns, townBusinesses, buildOhioNav), mapohio/towns/, mapohio/nav/; `__TOWNS__`; test towns.
- **Shops, bars and diners you go into**: shopGoods.js, interiorFurnish.js (`aisles`, `displays`, `nightlife`), interiors.js `service`, game.html SHOPS; test towns.
- **Drugs**: drugs.js, drugModels.js, drugFx.js, dmtHyperspace.js, dmtSound.js, salvia/; `__DRUGS__`; tools/drugPreview.html, tools/dmtPreview.html; tests drugs, dmtSound.
- **Mermaid World**: mermaid/ (LSD trip); tools/mermaidPreview.html, mermaidGallery.html; test mermaid.
- **Aircraft** (and **Armed aircraft**): aircraft.js, plane.js, rotorcraft.js, airWeapons.js; `__AIR__`, `__AIRWEAPONS__`; tools/aircraftPreview.html; test airWeapons.
- **Real buildings**: realBuildings.js, signLogos.js, data/buildings.json, data/buildingLooks.json (+ tools/add*Looks.mjs); `__RB__`; test realBuildings. **Hand-built buildings**: buildingModels.js.
- **Fist fights**: brawl.js (+ pedestrians.js downed / held); going down limp: bodyRagdoll.js; `__BRAWL__`; tests brawl, brawlPeds, bodyRagdoll.
- **Kicking** (K / middle mouse: people, doors, cars, things): kick.js, game.html FIST FIGHTS `throwKick`, doors.js / interiors.js `kick`; `__KICK__`; test kick.
- **Carjacks, gore, crashes**: game.html, seatbelt.js; `__CARJACK__`, `__GORE__`, `__EJECT__`.
- **Psychic powers**: psychic.js; `__PSY__`; test psychic.
- **Dropped things**: propPhysics.js; `__ITEMS__`. **Loose things** (things lying about people own): looseThings.js, looseFoods.js, interiorFurnish.js `it.top`; `__THINGS__`; test looseThings.
- **Gun handling**, **Gun models and effects**, **Gun attachments**: gunMotion.js, guns.js, gunFx.js, gunMods.js; `__GUNS__`, `__GUNFX__`; tools/gunPreview.html; tests gunMotion, gunMods.
- **First-person arms**: vmArms.js, handEditor.js / handEditorUI.js (F8 hand editor); tools/armPreview.html.
- **Phones and tablets**: game.html MOBILE CONTROLS.
- **Walking**: footMotion.js, bodySounds.js; `__BODY__`; test footMotion.
- **Snag**: snag.js; `__SNAG__`; test snag.
- **Walmart**: walmart/ (catalog, layout, build, light, lot, carts, people, talk, doors, radio, checkout, services, fresh, guns, subway); `__WALMART__`, `__SUBWAY__`; tests walmart*.
- **DoorDash**: dasher.js; `__DASH__`; test dasher.
- **The Camera app**, **Setting the phone down to film**: game.html CAMERA APP / VLOG, vlogRecorder.js, vlogger.js, vlogLines.js, vlogTalk.js; `__CAMERA__`, `__VLOG__`, `__PHONESET__`; test vlogger.
- **The shovel**: shovel.js; `__SHOVEL__`; test shovel.
- **The band**, **The Stratocaster**, **The living room's bass and drums**: band.js, bandCrew.js, ampDesk.js (the amp and pedals set by hand, `__AMPDESK__`), drumSamples.js, drumSeq.js, drumSeqUI.js, drums.js, guitar.js, guitarUI.js, guitarModels.js, stringSamples.js, pedalWorklet.js; `__GUITAR__`, `__BASS__`, `__DRUMS__`; tests band, guitar, drums, drumSeq, drumSamples.
- **Chinese Mode**: chineseMode.js, chineseDict.js, chineseDragons.js, chineseScenery.js; `__CHINESE__`; test chineseMode.
- **The 911 call on the line**, **Witnesses and 911 calls**: phoneCall.js, witnesses.js; `__PHONELINE__`, `__WITNESS__`; test witnesses.
- **Money**: money.js; `__MONEY__`. **Kaj Arcade (phone app)**: arcade/; `__ARCADE__`; test arcade.
- **Downtown bars**, **Bar crowds**, **Bar fights**: bars.js, barKit.js; `__BARS__`; test bars.
- **The spawn house's inside**: brookwoodHouse.js; `__HOUSE__`; test brookwoodHouse.
- **Every other building's inside**, **Imogen's apartment**, **Doors and other people's homes**: interiorPlan.js, interiorFurnish.js, interiors.js, imogenApartment.js, doors.js, houseVisit.js, lockpick.js; `__INTERIORS__`, `__DOORS__`; tests interiorPlan, doors.
- **Car doors and trunks**: carDoors.js, carTrunk.js; test carDoors.
- **Street talk** (hold right click, E greet / F anger; drivers too, and in a car F flips them off): streetTalk.js, game.html STREET TALK, pedestrians.js `ai.inFace` / `driverOut` 'angry', carInterior.js `flip`; `__STREETTALK__`; test streetTalk.
- **People's talk and voices**, **People noticing things**, **Little reactions**, **Things people do together**, **How people move**, **Activities**, **Chatter** (and **Fists meet guns**): npcSmallTalk.js, npcTalk.js, npcVoice.js, tts.js (Kitten + Kokoro voices; server: kokoroTts.js, kokoroWorker.mjs, `/api/tts`; tools/bakeVoices.mjs; test tts), npcLife.js, npcLines.js, npcNotices.js, npcActs.js, pedestrians.js, pedestrianScenes.js; `__VOICES__`, `__LIFE__`; tests npcVoice, npcLife, npcActs.
- **Road markings**, **Kerbs and sidewalks**, **License plates**: roadMarkings.js (+ OhioRoadMarkings, tools/roadMarkingsCore.mjs, tools/ohio/buildOhioRoadMarkings.mjs; `__OHIOMARKS__`), ohioChunks.js, sidewalks.js (+ OhioSidewalks, tools/sidewalkLines.mjs, tools/ohio/buildOhioSidewalks.mjs; `__OHIOSIDEWALKS__`), licensePlates.js; `__ROADMARKS__`, `__SIDEWALKS__`, `__SIGNS__`.
- **Street furniture (Ohio)**: ohioStreetFurniture.js (on mapohio/sidewalks); `__STREETFURN__`; test ohioStreetFurniture.
- **Roundabouts**: roundabouts.js, tools/ohio/buildRoundabouts.mjs, mapohio/roundabouts.json; `__ROUNDABOUTS__`; test roundabouts. Curved ramps / roundabouts in BG: tools/smoothRoads.mjs (in **Road widths (US)**); test smoothRoads.
- **Town sounds** (background music off): ambience.js, settings `music` / `ambientVolume`; `__AMBIENCE__`; test ambience.
- **How people move**: npcBody.js (gait, stances, gestures, springs), pedestrians.js `_moveTo` / `_steer`; tests npcBody, npcWalk.
- **Poles you can hit**: poles.js, knockSigns.js, powerLines.js, streetLamps; `__POWER__`; test poles.
- **Shot drivers**, **Shot-up cars** (and what a bullet breaks), **Car crashes**, **Punching cars**: carCrash.js, crashPhysics.js, carDeform.js, crashFx.js, crashAudio.js (media/crash), carHits.js, carSim.js (`shot` / `leak` / `puncture` / `settle`), game.html `shootCarPart`; `__CRASH__`, `__CARFIRE__`, `__CARHITS__`; tests crash, carHits.
- **Blood pools**: game.html `createBloodPool`.
- **Driver's seat feel**, **Radio hotkeys, key and handbrake**: camera.js, carInterior.js, steeringHands.js, beatTracker.js; `__RADIO__`; tests steeringHands, beatTracker, rimTapping.
- **The car radio (real Ohio stations)**: radioTuner.js, data/radioStations.json (tools/buildRadioStations.mjs), server.js `/api/radio/:id` + `/api/radio-now`; `__RADIO__` (`stats()`, `tune()`, `source()`); test radioTuner.
- **Water**, **Swimming**, **Under water**, **Fishing**: water.js, swimming.js, underwater.js, ohioWater.js (+ tools/ohio/buildOhioWater.mjs, mapohio/water/; `__OHIOWATER__`; test ohioWater), fishing.js, fishFight.js, fishingUI.js, fishSpecies.js; `__WATER__`, `__SWIM__`, `__UNDERWATER__`, `__FISHING__`; tools/fishingPreview.html; tests swimming, fishFight, fishSpecies.
- **The flying car**: flyingCar.js; `__FLYCAR__`; test flyingCar.
- **Imogen**: imogen.js, imogenIntros.js, imogenComet.js, imogenFishing.js, imogenSwarm.js; `__IMOGEN__`.
- **Graded roads (Ohio)** (and road surfaces: terrain.js `roadDeckAt` / `drawnAt`), **Guard rails on ramps**: tools/ohio/gradeRoads.mjs, terrain.js, mapPartParse.js, mapStream.js `_buildGround`, guardrails.js (+ tools/ohio/buildGuardrails.mjs); `__GUARDRAILS__`; test guardrails.
- **Highway traffic** (and town traffic statewide): highwayTraffic.js (+ tools/ohio/buildHighways.mjs, mapohio/highways.json; mapohio/roads/ from tools/ohio/buildOhioProps.mjs); `__HIGHWAY__`; test highwayTraffic.
- **Ambulances**: ambulance.js; `__AMBULANCE__`; test ambulance. **Traffic jams**: traffic.js; test trafficCleanup.
- **Police**: police.js; `__POLICE__`; tests policeWaves, policeAndTireSmoke.
- **Horns**, **Traffic engine sound**: horn.js, trafficAudio.js; `__TRAFFIC_AUDIO__`.
- **Trains**: train.js; `__TRAINS__`. **Downtown cruiser**: downtownCruiser.js; `__CRUISER__`.
- **Drive-throughs**, **Drive-thrus you use**: parkedCars.js, driveThru.js, driveThruMenu.js; `__DRIVETHRU__`; test driveThru.
- **Speed blur**, **Post-processing and render cost (High)**, **Headlights**, **Drive benchmark**: speedBlur.js, postFx.js, headlights.js, lampField.js (all street lamps and headlights, in a texture the shaders look up), tinyCull.js, steadyLights.js (why nightfall doesn't freeze), tools/driveBench.js; `__POST__`, `__GFX__`, `__LAMPS__`.
- **Photorealistic (ray traced)**: photoFx.js, rtScene.js, rtWorker.js, rtBvh.js; `__POST__` (`info()`, `show`, `level`); test photoFx.
- **Sound effects bus**: soundFx.js.
- **Gas stations**: gasStations.js; `__GAS__`; test gasStations.
- **Map**, **Map data**, **Road widths (US)**, **Map loading**, **Terrain and bridges**: tools/usRoadWidths.mjs, tools/exportBg.mjs, cityMap.js, ohioMap.js (+ tools/buildOhioMap.mjs, tools/ohioMapPreview.html, test ohioMap), mapLoader.js, mapPartWorker.js, mapPartParse.js, terrain.js, bridges.js; `__TERRAIN__`, `__BRIDGES__`; tests mapPartParse, terrain, mapDrape.
- **Far from the origin**: renderAnchor.js, spatialGrid.js (sparse), terrain.js tiles (+ tools/buildOhioTerrain.mjs, terrain/ohio/); `__ANCHOR__`; tests renderAnchor, terrainTiles, spatialGrid.
- **The rest of Ohio (3D)**: tools/ohio/ (extractOhio, bakeOhio), mapohio/ (index in blocks); `__MAPSTREAM__`.
- **Ohio's lamps, power lines and signals** (and stop / yield / speed / street name signs): ohioProps.js, ohioSignals.js, ohioSigns.js, streetLamps.js / powerLines.js `setData`, tools/ohio/buildOhioProps.mjs, tools/ohio/signRules.mjs, tools/signNames.mjs, mapohio/props/; `__OHIOPROPS__`; tests ohioProps, signRules.
- **Ohio's trees and grass**: ohioNature.js, vegetation.js (`TreeSystem.setTrees`), grass.js (live tiles, `coverAt`), tools/ohio/buildOhioCover.mjs, tools/geotiff.mjs, mapohio/cover/; `__OHIONATURE__`, `__GRASS__`; test ohioNature.
- **Modelled towns**: tools/ohio/towns/ (newKnoxville.mjs), tools/ohio/extractTown.mjs, js/game/data/towns/, townProps.js, cityNav.js `mergeNavData`; `__TOWNPROPS__`; test townNav.
- **Ohio's detailed buildings**: streamBuildings.js, realBuildings.js (SignAtlas / useSignAtlas), tools/ohio/ (exportOhioBuildingsOsm, fetchOverture.py, buildOhioBuildingAttrs.py), mapohio/bld/; `__STREAMBLD__`; test streamBuildings.
- **Toledo**: mapStream.js, tools/toledo/ (extract, export, buildToledoParts), mapohio/; `__MAPSTREAM__`; test spatialGrid.
- **Shared world (multiplayer)**, **Servers**, **Serving over the internet**: multiplayerServer.js (protocol at its top), netWorld.js, multiplayer.js, server.js; `__NET__`; tests sharedWorldServer, netWorld.
- **The test map** (`?map=test`: a flat measured plane, loads in ~10 s; good for trying things out): testMap.js, game.html `TEST_MAP`; `__TESTMAP__`. **Computers** (on it: desks, KajOS, a simulated network, attacks): computers/ (net, machine, shell, lab, desktop, apps, browser, web, pocket + pocket/ (a web browser engine of the game's own: html, css, layout, page, script), pages, models, computers), webBrowser.js and pageFetch.js (the real web, from the server; this machine only), game.html COMPUTERS; `__COMPUTERS__`; tests computers, webBrowser, pocket.
- **How the screens look (one design system)** (read before adding or changing any panel): styles/game-ui.css, ui.js, media/fonts/; test ui.
- **Settings menu** (` or Esc; was the dev menu): settings.js, game.html SETTINGS MENU; `__SETTINGS__`; test settings.
- **Admin console and weather**, **The weather by itself (forecast)**, **The Weather app**: adminConsole.js, localConsole.js, weather.js, forecast.js (also run by multiplayerServer.js), game.html `updateForecastWeather` / `drawWeatherApp`; `__WEATHER__`; tests adminConsole, localConsole, forecast.
- **The little things** (car lamps and signals, grip on snow / water / ice, cruise, windows, frost, alarms, crossing gates, lying snow, power cuts, deer and birds...): carLamps.js, roadFeel.js, carCabin.js, coldAir.js, carAlarm.js, sirens.js, crossingGates.js, snowCover.js, rainbow.js, powerCuts.js, wildlife.js, echoes.js, game.html THE LITTLE THINGS; `__LITTLE__`; test littleThings.
- **More little things** (the seasons and bare trees, what's in the sky, homes, tracks, hail and drifting snow, small animals, wind turbines and masts, flashing signals, potholes, sun glare, snowballs...): lifeKit.js, treeSeasons.js, skyShow.js, homes.js, windBlown.js, tracks.js, critters.js, landmarks.js, roadHoles.js, glareEyes.js, townLife.js, game.html MORE LITTLE THINGS; `__MORE__`; test moreLittleThings.
- **A hundred more** (things in people's yards by season, what cars carry and how yours ages, farms, ponds and insects, street clutter, the real moon and night sky): clutter.js, yards.js, yardModels.js, carThings.js, country.js, outdoors.js, streetBits.js, nightSky.js, game.html `updateHundred`; `__MORE__`; test hundredMore.
- **Wildlife** (deer, also on the roads at night; foxes, coyotes, raccoons, opossums, skunks, groundhogs, turkeys, turtles, bears; never in the middle of a town): wildlife.js, fauna.js, critters.js; `__LITTLE__.wild`, `__MORE__.fauna`; tests littleThings, hundredMore.
- **Rain on the ground, wipers, off-road** (puddles, tyre spray / dirt, windshield rain, worn roads, car lamps in the wet): wetGround.js, roadWear.js, groundFx.js, wipers.js; `__GROUNDFX__`; test rainOnThings.
- **Sky and clouds**: environment.js (`createSkyMaterial`, `createSkyClouds`), dayNight.js.
- Car physics and traffic AI (in the **No build step** paragraph of FEATURES.md): vehicle.js, carHandling.js, carModels.js, carInterior.js, instancedFleet.js, traffic.js, trafficNet.js, roadNetwork.js.

## Repo notes

- `.agents/teamwork/` holds notes/prototypes from a prior multi-agent effort (the "Game-test" branch work: vehicles, AI traffic, 60 FPS optimization); `ORIGINAL_REQUEST.md`, `TEST_INFRA.md`, `TEST_READY.md` come from it. Treat them as background, not current spec.
- Many remote branches exist (`Game-test`, `main`, `dev`, …); the working branch is chosen per task.
- `media/` and `images/` contain large assets; avoid reading/listing them wholesale.
