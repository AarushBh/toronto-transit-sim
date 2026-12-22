# Toronto Transit Sim

**Made by [Aarush](https://github.com/AarushBh)**

**Play it in your browser: https://aarushbh.github.io/toronto-transit-sim/** (needs a keyboard; best on a computer)

Drive TTC subways, streetcars and buses through downtown Toronto in the browser. Three.js, no textures or model files. Streets, buildings, tracks and tunnels are generated from OpenStreetMap and TTC GTFS data; about 60 landmarks, theatres and tower signs are modelled or lettered in code on top.

## How to play

1. Pick a subway, streetcar or bus.
2. Pick where to start, such as Union Station, City Hall or Chinatown. You can also click a dot on the map.
3. Pick which way to go, then press **Start driving**.

The line at the top of the screen always says what to do next, and a yellow arrow marks where to stop. **Easy driving** is on by default: hold W, and it brakes for stops and red lights by itself. Turn it off in the menu to do the braking yourself.

### Free roam

Choose **Free roam** at the top of the menu to drive with no stops, signals or timetable. Every vehicle does 100 km/h, or 160 with turbo. The bus can go anywhere that is not a building, the lake or the edge of the map. Subways and streetcars stay on their tracks, and you pick which way to go at each split.

| Key | In free roam |
| --- | --- |
| W / S | Go / brake, then reverse |
| A / D | Bus: steer. Subway and streetcar: pick the track |
| Shift | Turbo |
| Space | Quick stop |
| R | Turn around |

## Run it

Needs Node 20.19+ or 22.12+.

```bash
npm install
npm run dev
```

Open http://localhost:5173. The parsed map data is already in `public/data`, so nothing has to be downloaded to play.

`npm run build` writes a static site to `dist/`; `npm run preview` serves it.

If this computer has no system Node, a local copy may be in `.tools/node`. Put it on the path first:

```bash
export PATH="$PWD/.tools/node/bin:$PATH"
```

## Controls

| Key | Action |
| --- | --- |
| W / S (or up / down) | Throttle / brake. Hold S again once stopped to back up |
| A / D (or left / right) | Bus: steer. Streetcar: set the next switch |
| Space | Doors |
| C | Cab or chase camera |
| H | Horn or gong |
| Tab or Esc | Menu: change ride, place or direction. **All vehicles** there lets you take over any vehicle, or start at any stop |
| R | Return trip, at the end of a line |
| M | Show or hide the map (click it to enlarge) |
| L | Bus lane assist on or off |
| N / P | Mute / pause |
| Mouse drag, wheel | Orbit, zoom |

Time of day, weather and quality are in the top right.

## Lines

Subway 1 and 2; streetcars 501, 504, 505, 506, 509, 510, 511; buses 13, 19, 94.

72 Pape is not included: in the TTC feed used here it runs between Pape and Commissioners and never enters this map. 13 Avenue Rd takes its place.

## Refreshing the data

```bash
npm run data      # all three steps below
npm run data:osm  # OSM extract, in small tiles, to data/raw
npm run data:gtfs # current TTC feed from City of Toronto Open Data
npm run data:build
npm run check     # legal track moves, stop order, grades, gaps, tunnel clearance
```

The area is set by `BBOX` in `scripts/config.mjs`. `LAYER_FIX` and similar tables in `scripts/build-data.mjs` correct specific source errors, so check them if you move the area.

## How it fits together

| File | Job |
| --- | --- |
| `scripts/build-data.mjs` | Builds the directed track graph, matches GTFS trips to it, sets tunnel depth and portals, extracts buildings and roads |
| `src/net.js` | Track segments, paths, switches |
| `src/sim.js` | Driving physics, signals, schedules, AI vehicles, passengers |
| `src/city.js` | Buildings: footprints, building parts, roof shapes, 16 facade styles, storefronts |
| `src/landmarks.js` | Hand-built places: Nathan Phillips Square, CN Tower, Rogers Centre, Union Station, Sankofa Square and others, plus venue and tower signs |
| `src/ground.js` | Roads, paving, parks, courts, piers, water, trees |
| `src/street.js` | Benches, flags, statues, fences, walkways, subway entrances, street-name signs, all lettering |
| `src/tracks.js` | Rails, overhead wire, tunnels, platforms, portals |
| `src/vehicles.js` | Instanced vehicle models and cabs |
| `src/traffic.js`, `src/people.js`, `src/env.js`, `src/audio.js` | Road traffic, riders, sky and weather, synthesised sound |
| `src/menu.js`, `src/places.js` | Start menu, and the places you can start from |
| `src/hud.js`, `src/main.js` | Driving display and instructions, input, cameras, main loop |

## What is real and what is not

- Track and street geometry, building footprints, stops, routes and trip times come from the source data.
- About half the building heights (6,272 of 13,344 shapes) are not in OSM and are estimated from building type and footprint.
- Tunnel depths are plausible, not surveyed. OSM gives a layer number, not a depth.
- The ground is flat, except for the rail corridor bridges at Spadina, Bathurst and Blue Jays Way.
- Landmark models follow the real footprint and height where the map has them. Details such as columns, signs, screens and sculptures are simplified from general knowledge, not measured.
- Storefront colours, screen adverts, moored boats and the Toronto Islands shoreline are invented or approximate. Statues use one shared figure.
- Traffic light and subway signal timing is invented. So are rider numbers.
- Replacement buses on streetcar routes, and one minor 510 short-turn pattern (27 trips), are left out.
- Station interiors are generic platforms. There are no concourses. Street entrances are in their real positions but you cannot walk into them.

## Credits

Made by [Aarush](https://github.com/AarushBh).

Map data © OpenStreetMap contributors, ODbL. Contains information licensed under the Open Government Licence – Toronto (TTC GTFS). Unofficial, and not affiliated with the TTC.
