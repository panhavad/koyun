# KOYUN (គោយន្ត)

Drive Cambodian walking tractors through the real streets of Phnom Penh: deliver goods, upgrade your machine, or race up to six players.

![Delivering through the city](docs/free.jpg)

## Modes

- **Free ride.** 81 km of real streets and about 4,300 buildings around the Royal Palace, Wat Phnom, the Central Market, Independence Monument and the riverside. Take delivery jobs, follow the GPS, find the landmarks and earn riel. Friends can join, on their own tractor or as riders on yours.
- **Race.** Six tractors, first across the line. AI fills the empty seats.
- **Haul.** One player drives while riders stand on the trailer and lean against the tilt so the load stays on. Each lost item adds 4 seconds. Up to three crews can race each other, and AI covers any missing driver or rider.

| | Drive | Ride (Haul) |
|---|---|---|
| Keyboard | WASD or arrows, Shift boost, Space brake, R reset, C view, H horn | WASD lean, Space brace |
| Free ride | J jobs, M map (click a place for directions) | |
| Phone | Stick and Boost on the left, Gas and Brake on the right, optional tilt steering. Tap Boost to keep it on | Left stick leans, Hold braces |

A brace lasts 1.4 seconds and then needs up to 2.6 seconds of rest, so riders have to save it for bumps and corners.

![Driving and riding on a phone](docs/mobile.jpg)

## Sharing a tractor in free ride

In the room, tap **Ride** on a friend's tractor. Everyone aboard sees the same delivery, route, clock and cargo, and anyone can pick the next job. Each rider makes a job worth 40% more and the money is split equally, so two people get 70% of the solo price each. The load is only loosely tied when riders are aboard, so steadying it is real work. If the driver leaves, a rider takes over with the delivery intact.

## Phones play from the home screen

Phones have to install KOYUN before playing, because an installed game is the only full screen that every phone allows, iPhones included. Opening the site on a phone shows an Install button where the browser offers one, and the steps otherwise. An invite link still works: Android joins the room when the app is first opened, and iPhones are shown the room code to type in. An app added to an iPhone home screen has its own storage, so guests start a fresh garage there unless they sign in with Google first.

Installing needs HTTPS, which your tunnel provides. Computers and tablets are never asked. To let phones play in the browser, turn off **Phones must install the app to play** in `/admin`.

## Money and garage

Deliveries pay by distance, cargo type, how much of the load survives and whether you arrive on time. Races and first visits to landmarks pay too. Spend it in the garage on engine, tyres, brakes, fuel tank, straps and trailer, or on paint, wheels, roofs, extras and horns. Tapping an item only tries it on: the tractor changes in front of you, upgrades show the numbers now and after, and nothing is paid until you press **Buy**.

![Trying a roof before buying](docs/preview.jpg)

 Guests keep their garage in the browser. Google players keep it on the server, and the first sign-in brings guest progress along. Room hosts can switch upgrades off for an even race.

## Deploy

The compose file joins an existing external network called `tunnel_net`, publishes no ports, and listens on port 80 inside the container.

```sh
docker network create tunnel_net   # only if it does not exist yet
docker compose up -d --build
docker compose logs koyun          # shows the generated admin password on first start
```

Point your tunnel at `http://koyun:80`. WebSockets use the same address at `/ws`. To choose the first admin password yourself, put `ADMIN_PASSWORD=...` in `.env` before the first start.

Settings, best times and player records live in the `koyun_data` volume.

## Set up Google sign-in

1. Open `/admin` and sign in with the admin password.
2. In [Google Cloud Console](https://console.cloud.google.com/apis/credentials), create an OAuth client ID of type **Web application** and add `https://YOUR-ADDRESS/api/auth/google/callback` under **Authorised redirect URIs**. The admin page shows the exact address to copy.
3. Paste the client ID and client secret into the admin page, turn sign-in on, and list your own address under **Admin Google accounts** so you can use Google to open `/admin` later.

The client secret is stored in the `koyun_data` volume and is never sent back to a browser. The admin page also controls guests, room size, laps, sky, AI skill, load difficulty and the menu announcement, and it can close rooms.

Forgot the admin password? Stop the container, remove the `admin` entry from `/data/koyun.json`, and start it again.

## Develop

```sh
npm install
npm run dev    # http://localhost:5210, prints an admin password on first run
npm test
```

| Path | What it does |
|---|---|
| `shared/economy.js` | Prices, pay and purchase rules, used by both browser and server |
| `client/src/city.js`, `citybuild.js`, `jobs.js` | Open city: collisions, GPS, traffic, scenery, deliveries |
| `client/src/physics.js` (`overlap`, `settle`) | Box collisions. No two vehicles may share the same space |
| `client/src/scatter.js` | Instanced props with distance-based detail |
| `client/src/physics.js` | Tractor, trailer, load, AI. No rendering, so node can test it |
| `client/src/engine.js` | Renderer, sky, cascaded sun shadows, AO, reflections, bloom, light shafts, ACES, temporal upsampling, motion blur, adaptive resolution |
| `client/src/world.js`, `landmarks.js` | Builds the city in the browser from `assets/map.json` |
| `client/src/net.js` | Snapshots, interpolation, clock sync, reconnect |
| `server/` | Static files, sign-in, admin, rooms and message relay. It runs no physics |
| `tools/` | Offline asset pipeline (`map.mjs`, then `city.mjs`, `assets.mjs`, `models.mjs`) and browser checks |

`node tools/phone.mjs` photographs the main screens at four phone sizes and reports controls that overlap. `node tools/crew.mjs <url> <data dir>` plays one shared delivery with a driver and a rider. `node tools/garage.mjs` checks the install screen and buying, and `node tools/crash.mjs` rams tractors, traffic and parked cars and measures any overlap. On the dev server, add `?nogate` to skip the phone install screen.

If a change affects rendering, run `node tools/smooth.mjs medium 30` before and after it. It races for 30 seconds and reports frame pacing, late frames and mid-race shader compiles. Results vary with machine load, so alternate old and new runs.

Because each player's browser simulates its own tractor, the server only checks that finish times and payouts are plausible. That suits playing with friends. It would not stop a determined cheat.

## Credits

- Map: © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, ODbL
- Materials, skies and props: [Poly Haven](https://polyhaven.com), CC0
- Characters: [Microsoft Rocketbox](https://github.com/microsoft/Microsoft-Rocketbox), MIT
- Fonts: Moul, Noto Sans Khmer, Barlow Condensed, OFL
