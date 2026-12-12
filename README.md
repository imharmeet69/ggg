# 🐾💦 Cat Royale v2.9

An online, cartoon-style first-person **battle royale** where the players are **cats** and the weapons are **water guns**.
10 cats drop into a forest, and the last dry cat wins. It's solo only: everyone fights everyone, friends included.

## Features

- **10 cats per match.** Play with any number of friends (1–10). Bots fill the empty seats.
- **Respawn mode with a 👑 Cat King:** every cat has **5 lives** ❤️❤️❤️❤️❤️. When you're soaked you come back 3–5 seconds later (3 s the first time, up to 5 s for your last life) with a Squirt Pistol and a 3-second spawn shield (the shield ends if you shoot). The match ends after 7 minutes, or earlier when only one cat has lives left. The cat with the **most soaks** becomes the **Cat King**, shown in the middle of the screen at the end. The current king wears a crown on their name tag, and the HUD shows who it is. When you're soaked on a phone, a 🏠 Lobby button stays at the top of the screen so you can always leave.
- **8 breeds**, each with its own look and perk:
  | Breed | Dry meter (HP) | Speed | Perk |
  |---|---|---|---|
  | Tabby | 100 | 100% | Balanced |
  | Siamese | 85 | 114% | Fastest |
  | Persian | 125 | 90% | Fluffy tank |
  | Maine Coon | 110 | 96% | +50% water reserve, bigger |
  | Sphynx | 90 | 106% | 40% faster reload, +30% healing |
  | Bengal | 95 | 110% | Leopard spots, 15% faster reload |
  | Ragdoll | 115 | 94% | Fluffy, +40% healing |
  | Black Cat | 88 | 108% | Smallest cat, hardest to hit |
- **Water guns:** Squirt Pistol, Splash Rifle (auto), Super Soaker (shotgun), Hydro Sniper (scope), and Balloon Lobber (splash damage). Each gun has a see-through tank that shows how much water is left.
- **Water:** guns get filled at **rivers**. Stand in the water and press **R** to fill up for free, and your reserve tops up on its own. **Water bottles** found as loot let you carry spare water.
- **Healing treats:** 🐟 Fish Treat (+20), 🥫 Tuna Can (+50), 🍪 Catnip Cookie (+30 and a speed boost).
- **🎛️ Settings:** crosshair style (circle, dot, cross, T), colour and size with a live preview; field of view (60–100°); mouse and touch sensitivity; graphics quality Auto / High / **Low** for old phones (no shadows, shorter view, fewer details); sound and music volume. Saved on your device, and also in the pause menu during a match.
- **🌦️ Weather & day/night:** ☀️ Sunny, 🌧️ Rain (slowly refills the gun you're holding, everywhere), 🌫️ Fog (you and the bots can't see far) and 🌙 Night (dark, glowing water, fireflies and crickets). The private-lobby host picks the weather, or Random. Quick Play is random.
- **🌿 Hiding spots:** stand still inside a bush to hide (far-away cats don't even get your position from the server). Press **E** next to a tree to **climb** it and hide in the leaves, and Space to jump down. Press **E** next to a 📦 **cardboard box** to get in: you move slowly, everyone just sees a box, and shooting pops you out. Getting soaked or shooting reveals you for 2 s.
- **🧶 Cat traps:** yarn balls tangle you (half speed for 3 s) and hairballs make you slip and slide. Used traps come back somewhere else after 25 s. Some bots notice traps and walk around them.
- **Cat voices & menu music:** every breed has its own meow (the Maine Coon is deep, the Sphynx squeaky, the Black Cat growly…). You hear it when you pick your cat, soak someone or respawn, and nearby cats meow too. A cheerful chiptune plays in the menu (turn it off in Settings).
- **Bot level in Quick Play:** pick 😺 Easy, 😼 Normal or 😾 Hard above the Quick Play button (remembered on your device). You're matched with players who picked the same level. In private lobbies the host picks it.
- **Private lobby Ready check & Kick:** players press ✅ I'm ready!, the match can only start once everyone is ready, and the host can kick anyone (they can't rejoin unless re-invited).
- **Installable app & Android APK:** add it to your home screen, or build an Android APK with PWABuilder (see *Make an Android APK* below).
- **🎮 4 game modes** (the private-lobby host picks; Quick Play is always Cat King):
  | Mode | Rules |
  |---|---|
  | 👑 Cat King | 5 lives each. Most soaks when the match ends wins the crown |
  | 🐾 Last Cat Standing | Only one life! The last dry cat wins |
  | 🎯 Sniper Only | Everyone starts with a Hydro Sniper and only snipers drop. 5 lives, most soaks wins |
  | ⛰️ King of the Hill | Unlimited respawns, no Bath Storm. A golden hill moves every 45 s; stand in it **alone** to score 1 point a second (two or more cats = contested, nobody scores). First to 45 points wins, otherwise the most points when time runs out |
- **8 maps** (240 × 240 m each, small enough that you find fights fast). The lobby host picks one, or Random. Quick Play is always random.
  | Map | Look |
  |---|---|
  | 🌲 Whisker Woods | Classic green forest with rivers and a pond |
  | ❄️ Frosty Pines | Snowy hills, snow-capped pines and an icy lake |
  | 🍂 Pumpkin Hollow | Orange autumn trees, golden grass and two lakes |
  | 🌼 Sunny Meadow | Open flower fields with small groves (sniper heaven) |
  | 🍳 Giant Kitchen | Checkered floor, giant tables (climb a leg to hide under the top), mugs, cereal boxes, potted plants and spilled milk. Never rains indoors |
  | 🏖️ Sunny Beach | Sand, curvy palm trees you can climb, sandcastles, dune grass, and a big ocean on one side to refill in |
  | 🏙️ Rooftops | Flat city roofs at different heights (every step is jumpable), chimneys, AC units, rooftop pools and a gutter canal |
  | 🎃 Haunted House | Always night: dead trees, gravestones, glowing jack-o'-lanterns to hide behind, green slime swamp and a big spooky mansion |
- **Bath Storm:** a slowly shrinking circle in 5 phases. Cats outside it get soaked. It waits 75 s before the first shrink, and the storm alone takes up to about 8 minutes to close completely.
- **🗺️ CS:GO-style radar & overview:** the small radar turns with you (your view is always up, **N** marks north), or stays north-up. You can change the zoom in Settings. Hold **M** (or tap 🗺️) for the live overview map with a lettered grid (A–H, 1–8), so you can call out "fight at C4!".
- **💥 Far-away fights:** other cats are never shown on the map (no wallhacks, and hiding still works). When a cat **more than 30 m away** shoots, an orange 💥 pulses on the radar and the big map, and a yellow arc around your crosshair points that way with the distance (e.g. "💥 85m"). A 💀 marks where a cat got soaked. Fights beyond the radar's edge are pinned to its rim with an arrow. Close fights get no marker, because you can see them. You can turn this off in Settings.
- **Hit direction:** when someone soaks you, a red arrow around the crosshair points at them and keeps pointing as you turn. The left or right screen edge glows with ◀ / ▶, or the bottom glows with "▼ behind".
- **Play as Guest:** one click, no sign-up. You get a random name (like `Guest_Mochi4821`), can use Quick Play, lobbies and friends, and can save the account later (⚙️ Account → pick a username and password) to keep your stats. A guest who logs out is gone for good.
- **Password box** shows what you type, with a 🙈 Hide button. Sign-up needs the password only once.
- **Accounts & friends:** unlimited sign-ups (see *Account verification* below), login, a unique Player ID (`CAT-XXXXXX`), a friend list with requests and online status, and lobby invites.
- **Lobbies:** private lobbies with a code, a host who can start the match, kick players and pick the bot difficulty (easy/normal/hard). There's also public Quick Play.
- **Server-authoritative:** the server simulates every water blob, hit, pickup, reload and the zone, and it checks player movement for speed hacks.

## Controls

| Key | Action |
|---|---|
| WASD | Move |
| Shift | Sprint |
| Space | Jump |
| Mouse | Aim · Left click to squirt · Right click to zoom (scope on the sniper) |
| R | Reload (free in a river) |
| E | Pick up a gun · get in/out of a box · climb a tree (or jump down) |
| 1 / 2 or wheel | Switch gun |
| 3 / 4 / 5 | Eat Fish / Tuna / Catnip treat |
| G | Drop current gun |
| M | Live overview map with grid, storm and far-away fights (hold) |
| Esc | Pause |

## Phone & tablet (touch) controls

The game detects phones and tablets automatically and shows on-screen controls. Players can also choose
**Auto / 🖱️ PC / 📱 Mobile** under "Controls" in the Play panel; the choice is saved on that device.

| Touch | Action |
|---|---|
| Left thumb (drag anywhere on the left side) | Move. Push past the ring upward to sprint |
| Right thumb (drag anywhere on the right side) | Look around |
| 💦 big button (hold) | Squirt (you can drag on it to aim while shooting). A second 💦 sits on the left |
| 🎯 | Zoom / sniper scope (toggle) |
| ⤒ | Jump |
| R 💧 | Reload (free in a river) |
| ✋ / 📦 / 🌳 | Appears next to a gun (pick up), a cardboard box (hide) or a tree (climb, then tap again to jump down) |
| 🔄 or tap a gun slot at the top | Switch gun |
| 🐟 🥫 🍪 | Eat a treat |
| 🗺️ / ⏸ | Full map / pause (touch sensitivity slider is in pause) |
| 👁 | Switch which cat you watch after being soaked |

Tapping "Tap to play" goes fullscreen and locks landscape where the browser allows it (Android Chrome).
On iPhone, Safari doesn't allow fullscreen for web games, so just turn the phone sideways; a reminder appears in portrait.
Phones render at a lower resolution with smaller shadows to keep the frame rate up.

## Run it

Requires **Node.js 22.5 or newer** (it uses the built-in `node:sqlite`, so there's no database to install).

```bash
npm install
npm start
# open http://localhost:3000
```

### Host it 24/7 for free on Oracle Cloud

1. Upload **all** the game files (including `setup-oracle.sh`) to your GitHub repo.
2. Make an Oracle Cloud account (Always Free) and create a VM: **Ubuntu 22.04 or 24.04**. *Ampere A1* (1–2 OCPU, 6–12 GB RAM) is plenty. Save the SSH key it gives you.
3. In Oracle: **Networking → Virtual cloud networks → your VCN → Security Lists → Default security list → Add Ingress Rules**: source `0.0.0.0/0`, protocol TCP, destination port `80,443`.
4. Connect to the VM (the *Cloud Shell* button in Oracle's console works, or `ssh ubuntu@YOUR_IP`), then run:
   ```bash
   curl -fsSL https://raw.githubusercontent.com/imharmeet69/ggg/main/setup-oracle.sh | sudo bash
   ```
5. It prints your link, e.g. `https://140-238-1-2.sslip.io`. Share it! 🎉

To update the game later, upload the new files to GitHub and run the same command again; accounts are kept in `/var/lib/cat-royale`.
Have your own domain? Point it at the VM's IP and run with `DOMAIN=play.yourdomain.com` before `bash`.

### Play with friends over the internet

> **Note:** GitHub Pages (`*.github.io`) only hosts static files and can't run this game: it needs its
> Node.js server for logins, friends, lobbies and matches.

**Easiest: Render.** This repo includes `render.yaml`. Sign in at render.com with GitHub, click **New → Blueprint**,
pick this repository and confirm. You'll get a link like `https://cat-royale.onrender.com`.

**Render not updating?** Open `https://YOUR-APP.onrender.com/api/version`. It should say `{"version":"2.0.0"}`. If it doesn't:
1. In Render, open your service → **Settings → Build & Deploy**, and check that **Repository** is the repo you push to (for example `imharmeet69/ggg`), **Branch** is `main`, and **Auto-Deploy** is *On Commit*.
2. Click **Manual Deploy → Deploy latest commit**.
3. If the deploy fails, open **Logs**. Settings Render needs if you made the service by hand instead of with the Blueprint: Build `npm install`, Start `npm start`, and the environment variable `NODE_VERSION` = `22`.
The game's version is also shown in the bottom-left corner of the menu.

Friends need to reach your server. Options:

1. **Deploy it** (recommended) to any host that runs Node or Docker with a persistent disk, such as Render, Railway, Fly.io or a small VPS. Put it behind **HTTPS**, then set:
   ```
   COOKIE_SECURE=1   # session cookie only sent over HTTPS
   TRUST_PROXY=1     # if behind a reverse proxy / load balancer (for correct IPs in rate limits)
   DATA_DIR=/data    # where the SQLite database lives (use a persistent volume)
   PORT=3000
   ```
   A `Dockerfile` is included: `docker build -t cat-royale . && docker run -p 3000:3000 -v catdata:/data -e COOKIE_SECURE=1 cat-royale`.
2. **Quick test from home:** run it on your PC and share it with a tunnel such as Cloudflare Tunnel or ngrok, which also gives you HTTPS.

Then everyone signs up, shares their Player ID, and adds each other as friends. One person creates a private lobby and invites the rest. Everyone except the host presses **✅ I'm ready!** The host's Start button stays locked ("Waiting for N players to get ready…") until every player is ready; then the host presses Start and bots fill the empty seats up to 10. The host can **🚫 Kick** any player from the lobby. A kicked player can't rejoin with the code unless the host invites them again.

## Make an Android APK (PWABuilder)

The game is a full installable web app (PWA): it has `manifest.json`, the icons in `icons/`, and the service worker `sw.js`. PWABuilder turns it into an Android app.

1. **Put the game online with HTTPS**, e.g. on Render (see above). Open `https://<your-app>.onrender.com` once to check that it works.
2. Go to **https://www.pwabuilder.com**, paste that address and press **Start**. It should find the manifest, the service worker (`sw.js`, registered by `sw-register.js`), the icons and the screenshots (`icons/screenshot-*.png`). The remaining info items are optional and don't stop the build. An **IARC age rating** comes from the free questionnaire in the Google Play Console, once you publish there.
3. Press **Package For Stores**, then **Android** and **Generate Package**. Under **All Settings**:
   - **Package ID:** `com.catroyale.game`, or your own, like `com.yourname.catroyale`
   - **App name:** Cat Royale. **Launcher name:** Cat Royale
   - **Signing key:** *Create new*. Fill in your name and organisation and choose passwords
4. **Download** the zip and unpack it. It contains:
   - the **`.apk`** file to install on phones,
   - the **`.aab`** file for uploading to the Google Play Store,
   - **`signing.keystore`** and **`signing-key-info.txt`**: **keep these safe and private**. You need the same key for every app update. Never put them on GitHub.
   - **`assetlinks.json`**.
5. **Remove the browser address bar** inside the app by proving that you own the website. Do *one* of these, then redeploy:
   - copy `assetlinks.json` from the zip into the project folder (next to `index.js`), commit and push it, **or**
   - on Render, open **Environment** and add `ANDROID_SHA256` = the SHA-256 fingerprint from `assetlinks.json` (it looks like `AB:CD:…`, 32 pairs). If you used a different Package ID, also add `ANDROID_PACKAGE` = that ID.

   Check that `https://<your-app>.onrender.com/.well-known/assetlinks.json` shows your package and fingerprint.
6. **Install it:** copy the `.apk` to your phone, open it and allow "Install unknown apps" when Android asks. Friends can install the same `.apk`.

The app always loads the newest version of the game from your server, so you don't need a new APK when you update the game. Only build a new one if you change the app name, the icons or the Package ID; use the same signing key.

If you uploaded the Play Store `.aab`, Google re-signs the app. Then also add Google's fingerprint (Play Console → *Setup* → *App signing*) to `ANDROID_SHA256`, separated by a comma.

## Security

- Passwords are hashed with **scrypt** (N=32768, random 16-byte salt) and compared in constant time.
- Strong password rules: 10+ characters, upper and lower case, a number and a symbol, not containing the username, and not a common password.
- Sessions use a random 256-bit token in an **HttpOnly, SameSite=Strict** cookie (Secure when `COOKIE_SECURE=1`). Only a SHA-256 hash of the token is stored. Sessions expire after 7 days.
- Changing the password logs out all other devices, and "Log out everywhere" is available.
- Brute-force protection: per-IP login rate limit plus a per-account lockout that grows with repeated failures (capped at 15 minutes). Unknown usernames take the same time as real ones, so usernames can't be guessed from timing, and the error message is always the same.
- CSRF defence: SameSite=Strict cookie, an Origin check on every write request and on the WebSocket handshake, and JSON-only APIs.
- Strict Content-Security-Policy (no inline scripts), clickjacking protection, `nosniff`, and no user text ever inserted as HTML.
- WebSocket: authenticated by session cookie, 4 KB message limit, per-connection message rate limit, all inputs validated server-side, and revoked or expired sessions are disconnected within 15 seconds.
- **Account verification (no account limit):** there's no "X accounts per hour" cap. Instead, each sign-up makes the browser solve a small proof-of-work puzzle, which takes under a second for a real player. The puzzle gets twice as hard for each extra account from the same IP within an hour, so bots can't mass-create accounts. Each puzzle works only once and expires after 5 minutes.
- **Verified accounts stay:** an account becomes ✅ verified after it plays one match. Unverified accounts are deleted automatically 7 days after sign-up, so spam accounts don't pile up. The menu shows how many days are left.
- Game anti-cheat: the server owns health, ammo, damage, loot and fire rate, and clamps movement speed.

## Project layout

Every file is in one folder, except the app icons, which are in the `icons/` folder (PWABuilder expects them there). When you upload to GitHub in the browser, drag the `icons` folder in together with the other files: GitHub's upload page keeps folders.

| Files | Role |
|---|---|
| `index.js`, `auth.js`, `db.js`, `hub.js`, `match.js`, `bot.js` | Server (runs on Node.js, never sent to browsers) |
| `config.js`, `world.js` | Shared by server and browser (breeds, guns, the 8 maps) |
| `index.html`, `style.css`, `app.js`, `game.js`, `touch.js`, `models.js`, `scene.js`, `audio.js`, `dom.js`, `pow.js` | Browser game (`pow.js` = sign-up puzzle) |
| `icons/icon-192.png`, `icons/icon-512.png`, `icons/maskable-192.png`, `icons/maskable-512.png` | App icons (browser tab, home screen, Android app). The *maskable* ones fill the whole square, for Android's round and squircle icon shapes |
| `settings.js` | Player settings (crosshair, FOV, sensitivity, graphics, sound) |
| `extras.js` | Cardboard boxes and cat traps (yarn balls, hairballs) drawn in the match |
| `manifest.json`, `sw.js`, `sw-register.js` | Make the game an installable app (PWA): the app's name, icons, screenshots and colours, plus a service worker so PWABuilder can build the Android APK |
| `icons/screenshot-*.png` | Screenshots shown in the app-install dialog and by PWABuilder |
| `setup-oracle.sh` | One-command server install for Oracle Cloud / Ubuntu |
| `three.module.js`, `three.core.js` | three.js 3D library (copied in so the page also loads without `node_modules`) |

If you add a new browser file, add its name to the `CLIENT_FILES` list in `index.js`.
