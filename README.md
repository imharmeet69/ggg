# 🐾💦 Cat Royale

An online, cartoon-style first-person **battle royale** where the players are **cats** and the weapons are **water guns**.
10 cats drop into a forest, and the last dry cat wins. It's solo only: everyone fights everyone, friends included.

## Features

- **10 cats per match.** Play with any number of friends (1–10). Bots fill the empty seats.
- **5 breeds**, each with its own look and perk:
  | Breed | Dry meter (HP) | Speed | Perk |
  |---|---|---|---|
  | Tabby | 100 | 100% | Balanced |
  | Siamese | 85 | 114% | Fastest |
  | Persian | 125 | 90% | Fluffy tank |
  | Maine Coon | 110 | 96% | +50% water reserve, bigger |
  | Sphynx | 90 | 106% | 40% faster reload, +30% healing |
- **Water guns:** Squirt Pistol, Splash Rifle (auto), Super Soaker (shotgun), Hydro Sniper (scope), and Balloon Lobber (splash damage). Each gun has a see-through tank that shows how much water is left.
- **Water:** guns get filled at **rivers**. Stand in the water and press **R** to fill up for free, and your reserve tops up on its own. **Water bottles** found as loot let you carry spare water.
- **Healing treats:** 🐟 Fish Treat (+20), 🥫 Tuna Can (+50), 🍪 Catnip Cookie (+30 and a speed boost).
- **Forest map** with three rivers, a pond, ten named places (Whisker Woods, Fishbone Falls, Tuna Town, …), huts, crates, rocks, and about 1,800 trees.
- **Bath Storm:** a shrinking circle. Cats caught outside it get soaked.
- **Accounts & friends:** sign-up/login, a unique Player ID (`CAT-XXXXXX`), a friend list with requests and online status, and lobby invites.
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
| E | Pick up a gun |
| 1 / 2 or wheel | Switch gun |
| 3 / 4 / 5 | Eat Fish / Tuna / Catnip treat |
| G | Drop current gun |
| M | Full map (hold) |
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
| ✋ Pick up | Appears when you stand next to a gun |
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

### Play with friends over the internet

> **Note:** GitHub Pages (`*.github.io`) only hosts static files and can't run this game: it needs its
> Node.js server for logins, friends, lobbies and matches.

**Easiest: Render.** This repo includes `render.yaml`. Sign in at render.com with GitHub, click **New → Blueprint**,
pick this repository and confirm. You'll get a link like `https://cat-royale.onrender.com`.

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

Then everyone signs up, shares their Player ID, and adds each other as friends. One person creates a private lobby and invites the rest. The host presses Start, and bots fill the empty seats up to 10.

## Security

- Passwords are hashed with **scrypt** (N=32768, random 16-byte salt) and compared in constant time.
- Strong password rules: 10+ characters, upper and lower case, a number and a symbol, not containing the username, and not a common password.
- Sessions use a random 256-bit token in an **HttpOnly, SameSite=Strict** cookie (Secure when `COOKIE_SECURE=1`). Only a SHA-256 hash of the token is stored. Sessions expire after 7 days.
- Changing the password logs out all other devices, and "Log out everywhere" is available.
- Brute-force protection: per-IP login rate limit plus a per-account lockout that grows with repeated failures (capped at 15 minutes). Unknown usernames take the same time as real ones, so usernames can't be guessed from timing, and the error message is always the same.
- CSRF defence: SameSite=Strict cookie, an Origin check on every write request and on the WebSocket handshake, and JSON-only APIs.
- Strict Content-Security-Policy (no inline scripts), clickjacking protection, `nosniff`, and no user text ever inserted as HTML.
- WebSocket: authenticated by session cookie, 4 KB message limit, per-connection message rate limit, all inputs validated server-side, and revoked or expired sessions are disconnected within 15 seconds.
- Game anti-cheat: the server owns health, ammo, damage, loot and fire rate, and clamps movement speed.

## Project layout

Every file is in one folder (no subfolders), so the whole project can be uploaded to GitHub in one go.

| Files | Role |
|---|---|
| `index.js`, `auth.js`, `db.js`, `hub.js`, `match.js`, `bot.js` | Server (runs on Node.js, never sent to browsers) |
| `config.js`, `world.js` | Shared by server and browser (breeds, guns, forest map) |
| `index.html`, `style.css`, `app.js`, `game.js`, `touch.js`, `models.js`, `scene.js`, `audio.js`, `dom.js` | Browser game |
| `three.module.js`, `three.core.js` | three.js 3D library (copied in so the page also loads without `node_modules`) |

If you add a new browser file, add its name to the `CLIENT_FILES` list in `index.js`.
