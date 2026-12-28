# Rydkro

A bike-first ride-booking pilot for India. One React Native application has customer and rider modes. A React web console manages the service. A Rust API keeps accounts, trips and payments in MySQL 8.4. MongoDB holds rider locations and figures and deletes them after 30 days.

| Folder | What it holds |
| --- | --- |
| `app/` | Phone app (`src/`) and web admin (`web/`), sharing the same screens |
| `api/` | Server: MySQL, MongoDB, Cashfree, Google, SMS and push |
| `core/` | Ride, fare and payment rules, used by the server and the offline preview |
| `local/` | Run and test on your own machine. `windows/` holds the older Windows and Docker launcher |
| `prod/` | Everything for the real server: settings, Cloudflare tunnel, start and backup |
| `cloudflare/` | The free web address until there is a domain |
| `tests/` | API, payment and browser tests, and the fake payment provider |
| `docs/` | How the service works, settings in detail, launch checks |
| `.github/` | The checks GitHub runs on every push |

## 1. Local: build and test

Needs WSL or Linux with Rust, Node 22.13+ (not 23 or 25), MySQL 8 (`mysqld`) and Python 3. MongoDB (`mongod`) is optional: without it there are no figures. The phone app also needs the Android SDK and a Windows emulator device named `Rydkro`.

| Command | What it does |
| --- | --- |
| `npm run dev` | Starts the web app, API and a private MySQL and MongoDB at http://127.0.0.1:8787. Data stays in `.mysql/`. Ctrl+C stops all of it. |
| `npm run dev:fresh` | Same, but deletes the local data and loads the samples again. Use it when no riders appear: sample passes expire after 5 days. |
| `npm run app` | In a second terminal: boots the emulator if no phone is connected and opens the app. |
| `npm run test:local` | Tests everything that needs no real account: rules, API, MySQL, then sign-in, rider passes and stuck trips against a fake Cashfree, Google and SMS. Uses its own ports and database, so it can run beside `npm run dev`. |
| `npm test` | Only the quick tests, in a few seconds. |

GitHub runs `npm run test:local` on every push. It also builds the production containers, signs in and restores a backup (`tests/containers.sh`), which needs Docker. If [LocalStack](https://docs.localstack.cloud) is running, a stand-in for AWS on your own machine, that test also copies the backup to S3 and restores it from there.

Browser tests run as part of `test:local` once Python Playwright is installed (`pip install playwright && playwright install chromium`). Without it they are skipped and the last line says so.

## 2. Production: sandbox, then live

Runs on a Linux server with Docker, curl and openssl. Cloudflare does HTTPS and reaches the server through a tunnel, so no web port is open. The accounts and keys it needs are in [Operating Rydkro](docs/Operations.md#external-setup).

1. **Settings.** Run `bash prod/start.sh`. The first run creates `prod/.env` with new passwords and stops. Fill in the empty values ([what each one is](docs/Operations.md#external-setup)). Never commit this file.
2. **Check.** `bash prod/start.sh --check` tests the format, your Google key and, if you set them, the Cashfree keys, without charging anything.
3. **Sandbox.** `bash prod/start.sh` starts it with fake money. Install the app on real phones and go through the [release checks](docs/Operations.md#release-checks-still-required).
4. **Live.** Put `CASHFREE_MODE=live` and the live Cashfree keys in `prod/.env`, then run `bash prod/start.sh --live`. Without Cashfree keys riders pay the pass [by hand](docs/Operations.md#rider-pass-by-hand-or-by-auto-pay). Live starts with its own empty database, so sandbox riders and payments never mix with real ones.

| Task | How |
| --- | --- |
| Release a new version | Push to `main`. GitHub tests it, updates the server, then the testers' phones and, once you approve, the stores ([how it works](docs/Operations.md#releases)). The server saves its database first and goes back by itself if the new version does not start. Phones stay signed in and riders stay online. Only the admin signs in again. Without that setup: `git pull` on the server and the same start command. |
| Go back to the old version | Server: `git revert` the commit and push. Phones: on GitHub, Actions → Update for phones → `undo`. |
| Back up | Happens by itself once a day, into `backups/`. Files are named after the day of the month, so each one is kept for a month or two. With `BACKUP_BUCKET` set, each one is also copied to S3 within 10 minutes. **Without it, copy them off the server yourself**, or losing the server loses them too. `bash prod/start.sh --backup` saves one right now. |
| Restore | From `prod/`, with `P="docker compose -p rydkro-live -f compose.yaml"`: `$P stop api`, then `gunzip < ../backups/live-day-24.sql.gz \| $P exec -T mysql sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot rydkro'`, then `$P start api`. If the server is lost, download the file from the bucket in the AWS console, because the server's own key cannot read it. Save it as `backups/restore.sql.gz` and use that name here: a new server's first backup overwrites the file with today's name. If that already happened in the bucket, turn on **Show versions** there and take the older one. |
| See errors | From `prod/`: `docker compose -p rydkro-live -f compose.yaml logs --tail 100 api` |
| Hear about an outage | Point an uptime monitor at `https://DOMAIN/api/status`. It answers 503 when the database is away. |

**Phone app builds.** GitHub makes them ([releases](docs/Operations.md#releases)). By hand, in `app/`, run `npx eas-cli build --profile preview` for test phones or `--profile production` for the stores. A build without the server address or a Maps key fails on purpose.

## Try the demo

Open http://127.0.0.1:8787 after `npm run dev`, or open `app/dist/index.html` directly for an offline copy whose data lives in the tab. Refresh to start again. The customer and rider are two separate test accounts using the same mobile UI. Narrow screens have a switch above the phone. Use Admin panel at the top to manage both.

1. Choose **Book Bike** on the customer phone. Accept within 20 seconds on the rider phone.
2. On the customer screen, confirm the exact fare. Both bike riders see the same ₹48 for the sample 4 km ride. The customer can also select an hourly or daily package using the Distance menu. Tap **I’ve arrived** on the rider screen. Copy the four digits shown only on the customer's screen, then start and complete the trip.
3. On the customer's receipt, scan the rider's QR code or pay in cash. Then tap that the ₹48 arrived on the rider's receipt.
4. In **Settings**, change the trial or search radii. On **Ride preview**, choose Ravi from the rider selector and send an application under **Account → Become a rider**. Approve it in **Riders**, then go online as Ravi.
5. Test a message in **Notifications**. Open the bell on the relevant phone. Reset demo clears the simulated data.

The browser sample starts with a route selected to demonstrate booking. Native startup asks for a pickup location, shows the number of available riders within 5 km and lets the customer choose a destination. The sample map is illustrative. Its distance uses a deterministic estimate. Live road distances and the displayed route require Google credentials.

## Manage fares

Use **Admin panel → Zones** to create a circular pickup area. Set separate prices for bikes, autos and cabs by kilometre, hour and day. Add weekly time windows for per-kilometre overrides. Turn on Active and save the zone. Only the pickup needs to be inside the zone. Demo data includes one active zone. Provider mode needs a zone before taking bookings.

## Run on a Windows x64 laptop

Extract the whole archive to a short writable location such as C:\Rydkro. Open **Start-Rydkro.cmd** inside the Rydkro folder. Keep the server and Metro windows open. The launcher downloads a private copy of Node, obtains Java if needed, uses Android SDK command-line tools to install the emulator and API 35 Google APIs image, creates a Rydkro_API_35 device, and installs Expo Go for SDK 58 on that emulator. First launch needs internet and several GB of disk space. Read the Android SDK terms when prompted. Windows Hypervisor Platform and CPU virtualization must be available for accelerated emulation. Follow your Windows script policy. The launcher was syntax-checked in PowerShell on Linux. Windows installation remains unverified.

For saved rides and temporary analytics, start Docker Desktop in Linux container mode before launching. Compose builds the Rust server, MySQL 8.4 and MongoDB 8. It generates a private local credential in .env.local. Preserve that file with the test database. Only the demo API on 127.0.0.1 port 8787 is published. The demo includes role shortcuts for browser testing. Keep it local. Use test information only. Close the Metro window before launching again.

When Docker is unavailable, the launcher uses a local Node server with the same Rust rules compiled to WebAssembly. This mode loses state when the Node server stops and has no database analytics. Close that server before switching modes. To run this option manually with Node 22+, run `node local/windows/preview.mjs`. Open [the test server](http://127.0.0.1:8787). For a browser-only offline demo, open app/dist/index.html.

On the emulator, select a test account and enter the displayed OTP. Test with Yash as the customer and accept in the browser as Aman. Using Ravi lets you verify role approval. Set the free trial to zero before first approval to test the expired-pass screen, then simulate activation. The real login uses an Indian mobile number and a separate SMS provider. Admin access requires a separate credential outside the demo.

For a manual Compose launch, create a local .env.local with DEMO_PASSWORD set to a unique random alphanumeric value, then run these commands separately to start and stop the stack.

```bash
docker compose --env-file .env.local -f local/windows/compose.yaml up -d --build
docker compose --env-file .env.local -f local/windows/compose.yaml down
```

The named MySQL volume persists. The overview shows figures for the last 24 hours and 30 days from MongoDB. They hold no names, phones or PINs. Bookings work without MongoDB.

## Local run

Use Rust 1.94.1+, Node 22.13+ or 24, npm and a C compiler. The committed WebAssembly file lets you build the web UI without installing the Wasm target. From the project root, build the web app and run the API.

```bash
cd app
npm ci
npm run check
npm run build
cd ../api
DEMO=1 cargo run --locked
```

Open [the local site](http://127.0.0.1:8787). In PowerShell use `$env:DEMO="1"` before `cargo run --locked`. The local API serves the built web UI and the phone API on the same port. Its demo data is in memory. Restarting it clears the demo. Keep demo mode on a trusted machine because every test role, including admin, is available without credentials.

Opening the built HTML directly from disk runs the same rules as a local Rust Wasm simulation. A preview loaded through the demo HTTP server instead uses the server's shared state. While testing a real phone, leave the other role in the browser. Never sign into two devices as the same rider for a dispatch test.

## Android wireless debugging

Use Android Studio platform-tools. Enable Developer options and Wireless debugging. Pair with the pairing port and connect with the debugging port shown by the phone. These two ports usually differ.

```bash
adb pair PHONE_IP:PAIR_PORT
adb connect PHONE_IP:DEBUG_PORT
adb devices -l
adb reverse tcp:8787 tcp:8787
adb reverse tcp:8081 tcp:8081
cd app
EXPO_PUBLIC_API_URL=http://127.0.0.1:8787 npx expo start --localhost
```

Use a compatible Expo Go for SDK 58 for demo testing, or build the application locally with `LOCAL_HTTP=1 npm run android` for development. The standard Android emulator can use the default host 10.0.2.2. Use HTTPS for real credentials. The demo login has two customers and four rider accounts. The mobile demo generates a test OTP and displays it locally. Sign out from Account to change test accounts.

## iPhone

Use a Mac with Xcode, a registered app identifier, signing credentials, and a physical device trusted by Xcode for wireless debugging. Use a reachable HTTPS API origin in EXPO_PUBLIC_API_URL. Run `npm run ios -- --device` from app or configure a signed EAS build. Android Debug Bridge applies to Android only. An iOS JavaScript export verifies bundling but cannot validate an installed app. Real Google Maps on iOS and push notifications need a native build.

## Rebuild and verify

Run from the root after changing the Rust rules.

```bash
rustup target add wasm32-unknown-unknown
cargo test --manifest-path core/Cargo.toml --locked
cargo test --manifest-path api/Cargo.toml --locked
RUSTFLAGS="--remap-path-prefix $HOME=~" cargo build --manifest-path core/Cargo.toml --release --locked --target wasm32-unknown-unknown
cp core/target/wasm32-unknown-unknown/release/rydkro_core.wasm app/web/
cd app
npm run check
npm run build
npx expo export --platform android --platform ios
```

`npm run test:local` runs the rest.

## Design references

Local sample avatars use [DiceBear Avataaars by Pablo Stanley](https://www.dicebear.com/styles/avataaars/). The mobile controls use native surfaces, Manrope, [Solar](https://www.figma.com/community/file/1166831539721848736) icons and custom SVG vehicle artwork. The availability, receipt and navigation designs draw on [Devsloka UI](https://ui.devsloka.in/) and the public [ThinkUI](https://github.com/Dionisselami/thinkui) design guidance. No private ThinkUI account is needed.

This is a pilot. Review the outstanding launch checks in [Operations](docs/Operations.md) before putting riders, real transactions or personal data on the service.
