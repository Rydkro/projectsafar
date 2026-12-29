# Operating Rydkro

## Service rules

The pickup point is the search centre. Only pickups inside an active pricing zone are eligible. The customer can choose a destination beyond 5 km. Distance to a rider uses the Haversine formula. Fare distance comes from the route between pickup and drop-off. Google must return a valid road route. Two-wheelers use TWO_WHEELER and autos and cabs use DRIVE. Auto route restrictions need local validation.

| Control in Settings | Initial value | Effect |
| --- | --- | --- |
| Free trial | 5 days | Begins on first approval. Suspending and reapproving the same account preserves its original end. Zero disables new free trials. |
| Pass | ₹500 for 30 days | Paid by hand or by UPI AutoPay, see the next row. A payment adds to unexpired time. A new price counts for passes paid and auto-pays set up after it. |
| Company UPI ID for rider passes | Empty | With an ID riders pay the pass by hand to it. Empty means Cashfree auto-pay. See [Rider pass](#rider-pass-by-hand-or-by-auto-pay). |
| WhatsApp help number | Empty | The Help button opens a WhatsApp chat with it. Empty hides that. |
| Radius steps | 0.5, 1, 2, 3, 4, 5 km | Strictly increasing, up to ten steps, ending at 5 km |
| Time per step | 20 seconds | A fixed server deadline applies per wave. Six default windows last up to two minutes. |
| Quote validity | 120 seconds | 30 to 600 seconds |
| Pickup ETA | 19 km/h, minimum 2 min | Straight-line estimate to pickup. Route duration is displayed separately. |
| Price range | ₹1 to ₹500/km | Admin chooses whole-rupee prices by zone and vehicle. Review local fare rules before launch. |
| Services | Bike, Auto, Cab | Enable or disable each type. At least one must remain selected. |
| Bookings | Open | Pause new bookings while existing assigned trips continue. |
| Notice | Empty | Dismissible message on home screens |

The opening screen fetches available rider count on location selection or refresh. The HTTP API caches the result for up to 10 seconds per user and exact point, returns at most 40 rounded markers and counts all eligible riders. The customer can refresh the count. Changes can take a cache window to appear. No continuous nearby scan runs on idle customer screens. For each available vehicle, the server calculates one fare from the pickup zone and selected billing unit. If none qualify, the customer can retry. Only booking sends offers. Dispatch rechecks availability against current state and never relies on the count cache.

Every request starts at the configured first radius. Each stage invites all eligible free riders of the chosen type within that distance, excluding previous declines and timeouts. A rider receives one invitation at a time. The next stage starts when the timer expires or everyone declines. All riders receive the same fixed amount. The destination can be outside the pickup radius.

A quote captures the selected zone and price at the time of quoting. Distance totals round up once to the next rupee. A quote can be used until it expires unless the matching zone changes or is disabled. The first valid acceptance reserves the trip. Other invitations then close. The customer sees the exact total and has 45 seconds by default to accept or cancel. The admin can set 15 to 180 seconds. A timeout cancels without a charge. Before confirmation, the assigned parties have no contact numbers, live rider location or pickup PIN from the trip response. The server checks the exact amount, ownership and unexpired reservation. The agreed amount is fixed including early stops. A rider must give a reason if the last position is stale or more than 250 m from drop-off in provider mode. Early stops need a dispute process before public rollout. Marking the trip complete cannot mark the payment received.

## Pickup zones and pricing

Open **Admin panel → Zones → New zone**. Enter a name, centre coordinates and a radius between 0.1 and 250 km. Check the centre in Google Maps. Turn on **Active** and save the zone. The live service starts without zones. Hisar Central is sample data. To suspend a zone, clear Active and save. Existing rides retain their agreed price. In overlapping areas the smallest active circle applies first. Equal sizes use distance to the centre, then a stable ID. Another admin's changes cause a stale save to fail so that you can reload and review them.

| Sample vehicle | Per kilometre | Parcel per kilometre | Per hour | Per day |
| --- | ---: | ---: | ---: | ---: |
| Bike | ₹12 | ₹15 | ₹120 | ₹800 |
| Auto | ₹18 | ₹22 | ₹180 | ₹1,200 |
| Cab | ₹26 | ₹32 | ₹300 | ₹2,000 |

The customer taps **Distance** to choose distance, hours or days. Each trip uses exactly one price column. A four-kilometre bike trip costs ₹48. A two-hour bike package costs ₹240. Hourly and daily packages use a quantity of 1 to 24 hours or 1 to 7 days. The booking has one destination and a fixed total. The app does not meter extra time or add charges for overruns. Set operational policies for overtime, early returns and disputes before offering packages publicly.

**Weekly schedule** overrides per-kilometre rates by vehicle, weekday and whole hour in India Standard Time. Start is inclusive and end is exclusive. For Monday 22:00 until Tuesday 02:00 add two windows, Monday 22–24 and Tuesday 00–02. Overlapping windows for one day are rejected.

A parcel is booked by distance only. Its price per kilometre is at least the ride price and at most ₹500. In a time window it costs the window's price plus the same extra as at other times. Zones saved before there were parcels start with the ride price plus 20%, rounded up.

## Rider requests

The rider controls availability with the online switch. Admin approval, a valid pass or trial, an enabled vehicle and a current position are required. Riders cannot change prices or set work schedules. The app rings and vibrates for each request. On Android it also opens by itself over other apps, after the rider allowed that under **Never miss a ride**. Accept, Reject, cancellation, expiry or another rider winning ends the alert. The 20 seconds start when the server sends the wave. Network delivery consumes part of that time. Phones wait on an open request, so a change arrives within about a second. Push alerts use the requests channel and a short custom sound. Phones that limit background apps can still delay a request.

The customer can cancel before the ride starts, or ask for another rider at the same fare. When a rider cancels on the way, the search starts again without them. After they arrived it ends the ride. After arrival, five wrong PIN attempts impose a one-minute lock. A started ride can be completed by the assigned rider. If the rider cannot, for example because their phone died, an admin can end it from the ride details under **Rides** with a reason, either charging the agreed fare or without a charge. An active rider who loses pass access can finish the current trip. Stale location makes a rider unavailable for new offers after 45 seconds. An installed build sends the rider's position about every 5 seconds while they are online, also with Google Maps in front, the screen off or the app swiped away, and shows a notification while it does. Expo Go cannot do that, so there opening another app interrupts tracking. An offer that arrives while another app is in front depends on push.

While the rider is on the way, both phones show the straight-line distance and an estimate from the pickup speed in Settings. Each sees the other's average stars before accepting, and both can rate after the trip.

Either of them can share a trip after the fare is confirmed. The app asks the server for a secret link, `https://DOMAIN/trip/…`, which opens in any browser and refreshes every 15 seconds. It shows both names, the vehicle, the route and a button to the live location in Google Maps, never a phone number or the PIN. Once the ride ends, the page only says so.

## New riders

Anyone signed in can open **Account → Become a rider** and send a vehicle, its number and a driving licence number. The application appears first under **Riders** with the tag "applied", and the menu shows how many are waiting. Check the papers themselves outside the app, because it does not collect photos. Then approve it, or decline it with a reason, which the person gets as a notification. They can correct and send it again. Approved riders cannot change their own name, vehicle or licence.

## Money and notifications

The first completion creates one pending fare row keyed by ride. The customer pays the rider directly, in cash or by scanning the QR code of the rider's own UPI ID. The rider enters that ID under **Account**. The rider confirms the money on the ride details, and only the assigned rider can. Until then the customer cannot book again. If the rider never confirms, an admin can waive the fare under **Transactions**.

The company collects only the rider pass, [by hand or by auto-pay](#rider-pass-by-hand-or-by-auto-pay).

| State | Evidence |
| --- | --- |
| pending | A fare or pass is waiting for its payment |
| paid, a fare | The rider confirmed that the money arrived |
| paid, a pass | An admin accepted it (reference "Manual"), or Cashfree confirmed the amount in INR. The time has been added. |
| failed, a pass | An admin did not find the payment, or the auto-pay charge failed or was cancelled |
| unpaid | The rider reported that the money did not arrive |
| waived | An admin closed the fare without payment |

The bell retains the last 60 updates per user. An admin can send messages to all accounts, approved riders or customer-only accounts. A device must opt in under Notifications for Expo push. New requests, ride milestones, rider approval, payment and pass expiry produce inbox entries. The worker skips obsolete ride requests and retries push submission up to four times. An Expo ticket confirms submission, not delivery. There is one push token per account. Real delivery and receipt handling need device testing.

### Rider pass: by hand or by auto-pay

**Company UPI ID for rider passes** under Settings decides how riders pay.

**By hand**, while it holds a UPI ID. The rider pays to that ID with any UPI app and taps **I paid**. The payment then waits under **Transactions**, at the top, and the menu shows how many wait. Look for the money in the bank account first: the payment note holds the rider's mobile number, which the row shows too. Then choose **Accept**, which adds the days, or **Reject**, which tells the rider that it was not found and lets them try again. Neither can be undone. You can still answer waiting ones after you change or clear the ID, and for a rider who was suspended or deleted their account: the days are added, but nobody is approved again. Refunds are sent from the bank account.

The amount and the days come from the rider's phone, so that a price change does not alter what they paid for. If they differ from the current price, the row and the question before **Accept** say so. Riders see a new price or UPI ID at once, so change them at a quiet time: someone who has just paid the old one may no longer see it.

**By Cashfree auto-pay**, while it is empty. The rider approves UPI AutoPay on Cashfree's page and is charged for the first period at once. The server starts each later charge in the last two days of the pass, because Cashfree takes the money the next day at the earliest. The rider's bank announces it. The server never trusts a webhook alone: it checks the signature and then asks Cashfree. Every 30 minutes it asks again about open charges, so a missed webhook only delays a pass. Refunds and disputes are done in Cashfree by hand. Do not charge a second time to fix a missing status.

To switch to Cashfree later:

1. Put `CASHFREE_ID` and `CASHFREE_SECRET` in `prod/.env` and start again. `CASHFREE_MODE` must fit the keys.
2. In Cashfree, set the webhook to `/api/cashfree` on the API's address.
3. Clear the UPI ID in Settings. Riders then start auto-pay when they next pay, and passes paid by hand run to their last day.

Do step 3 last: with neither a UPI ID nor Cashfree keys nobody can pay for a pass. When you switch back, keep the keys, because running auto-pays go on until the rider turns them off.

## Personal data

**Account → Delete account** in the app erases the name, phone number, notification token, inbox and, for a rider or applicant, the vehicle, licence and payout details. It also removes the places and the parcel receiver's number from trips that person booked, and the rider's location history. It is refused during a ride or while a fare is unpaid. Trip times, fares, payment references and support reports stay without a name for accounts and tax, and the admin panel shows "Deleted account". The same phone number can sign up again as a new person.

The privacy page at https://DOMAIN/privacy comes from `api/pages/privacy.html`. It describes what the code does and is not legal advice. Have a lawyer check it, and change it whenever the service collects something new.

## External setup

| Variable | Where and why |
| --- | --- |
| MONGO_URL | Rust only, optional. Rider locations (one in 15 seconds) and trip and payment figures, deleted after 30 days. Nothing else waits for it. Set by prod/compose.yaml. |
| DATABASE_URL | Rust only. Use a dedicated MySQL 8.4 database and a restricted application account. Use private networking and validated TLS for remote database connections. |
| ADMIN_TOKEN | Rust only. Supply a random secret of at least 32 characters. The local panel uses a shared admin token. Add per-admin identity and MFA before external access. |
| COMPANY_NAME, COMPANY_ADDRESS, COMPANY_CIN, GRIEVANCE_OFFICER, SUPPORT_EMAIL, SUPPORT_PHONE | Shown on https://DOMAIN/about, /contact, /terms, /refunds and /privacy. |
| BACKUP_BUCKET, BACKUP_KEY_ID, BACKUP_KEY_SECRET | Optional. An S3 bucket in Mumbai (ap-south-1) and the AWS key that may write to it. Each backup is copied there. A failed copy shows only in `logs offsite`, not in /api/status/backup. |
| TUNNEL_TOKEN | Lets Cloudflare reach the server. From Networking → Tunnels. |
| SMS_PER_DAY | Most sign-in codes sent in a day, 2000 unless set. Protects your SMS credit from scripts. One phone number gets at most 10 a day, and one client address a tenth of this number but at least 20. The log says when half are sent. |
| DOMAIN | The website's address without https://, such as rydkro.villkro.in: the admin, trip and payment links and the legal pages. The phone app calls its own address, see below. |
| TRUST_PROXY | Set by prod/compose.yaml. Use 1 only when every request arrives through one HTTPS proxy that sets X-Forwarded-For. Sign-in codes are limited to 20 a minute and admin sign-in to 12 a minute per client address. Unset behind a proxy, all users share one limit. Set without a proxy, callers can forge their address. |
| PASS_RUPEES, PASS_DAYS | Optional server bootstrap defaults. Saved admin settings take precedence. |
| GOOGLE_SERVER_KEY | Rust only. Enable Routes and Places API (New), restrict the key and set budgets. Text Search and route requests are billable. One account gets at most 50 prices, each two route requests, and 200 place searches a day. |
| GOOGLE_ANDROID_KEY, GOOGLE_IOS_KEY | Build-time keys for the appropriate Maps SDK. Restrict by Android package and signing certificate or iOS bundle ID. Rebuild native binaries after changing them. A local build without a key shows the drawn sample map. |
| SMS_RELAY_URL, SMS_RELAY_TOKEN | Both empty in sandbox: the app shows the code on the screen, and anybody can sign in as any number, so use only test data. `prod/start.sh` refuses live without them. Otherwise an HTTPS POST endpoint with bearer authentication. Accept JSON containing phone in +91 format, code and validSeconds. Return a successful HTTP status only after the SMS is accepted. No SMS company takes this format as it is, so change `sms()` in `api/src/providers.rs` to the one you choose. |
| CASHFREE_ID, CASHFREE_SECRET | Optional, both or neither. Server-side payment gateway credentials. API version 2025-01-01. Without them riders pay the pass by hand to the UPI ID in Settings. |
| CASHFREE_MODE | Defaults to sandbox. Set it to live in prod/.env only after a finished test round and, if you use Cashfree, its approval, then start with --live. It also decides whether sign-in codes may show on the screen, so it counts without Cashfree too. |
| GOOGLE_SERVICES_FILE | Path to the Android Firebase configuration. Configure FCM v1 and APNs credentials through EAS. |
| EXPO_ACCESS_TOKEN | Optional server-side Expo push authentication. Never embed it in the app. |
| EXPO_PUBLIC_SITE_URL | The website's address, `https://` and `DOMAIN`. The app opens its trip, payment and legal pages there. |
| EXPO_PUBLIC_API_URL | Customer and rider app API origin, such as https://rydkroapi.villkro.in. Never put secrets in EXPO_PUBLIC variables. |

A phone stays signed in until it has not been used for 60 days. MySQL keeps only a hash of each session token. An admin session lasts 24 hours and ends when the server restarts, so a changed ADMIN_TOKEN locks out the old one. Sign-in codes expire in five minutes and allow five attempts. The pilot includes rate limits, ownership checks, PIN masking, idempotent booking and charges, and MySQL transactions. Active quotes, the availability cache and sign-in codes are held in memory, so a restart drops them. Riders stay online through a restart. Epoch time avoids timezone drift. Daily earnings and timestamps use India Standard Time.

## AWS and rollout

One AWS server runs the Rust service, MySQL and MongoDB. Cloudflare does the website address and HTTPS.

A phone's request carries the version it has and waits until something changes for that person, at most 25 seconds. The MySQL schema indexes caller and rider histories, trip state, payer and rider transactions. New schemas include these indexes. Plan an explicit database migration for a pre-existing installation. Existing active requests from older versions should finish before upgrading.

The pilot keeps the working state in memory and uses a MySQL advisory lock for a single dispatcher. It persists changed rows in one transaction. It reloads history at startup and performs synchronous writes. A request looks only at running rides and that person's own history, so it stays fast as trips pile up. Measured on a PC with 200,000 finished trips and 50,000 accounts: a position 0.3 ms, the first screen 1 ms and a saved tap 14 ms, nearly all of it the disk. A single service is simple for early testing. Before adding replicas or substantial traffic, partition the active state, page history and transactions, index nearby riders, introduce row-level reservation locks and a durable delivery queue, and load-test on target devices. Live credentials require a separate secrets manager, private DB connectivity, encrypted storage, backup restoration tests, monitoring, and safe reconnect handling.

## Releases

A push to `main` runs all tests. If they pass, GitHub releases that commit by itself:

1. **Server.** The tested image goes to the server over SSH. The server saves the database, starts the new version and goes back to the old one if it does not answer. Changes that touch only docs or tests restart nothing.
2. **Testers.** Phones with the `preview` build get the change.
3. **Stores.** Right after the testers. All public phones get the update, or a new build goes to the stores.

For steps 2 and 3 GitHub chooses by itself. A change to screens, texts or logic goes out as an update, which a phone downloads in the background and uses the next time the app is opened. A change to native code, a package or `app/app.config.js` makes a new build, and Expo gives 15 Android and 15 iPhone builds a month for free. Each such change needs two Android builds: testers and store.

- **Versions rise by themselves.** Expo raises the build number. A store build made on GitHub ends its version with the number of that run, as in `1.0.42`. Raise the `1.0` in `app/app.config.js` for a bigger step, and if `check.yml` is ever renamed, because its run numbers then start at 1 again.
- **Google Play.** A build goes to the closed test (track `alpha`) and is released there. Do the very first upload by hand: `eas build --platform android --profile production` in `app/`, then upload the file in the Play Console. Until Google has reviewed the app once, it refuses a release sent this way, so step 3 fails; run it again after the review. Once Google grants production access, set `track` to `production` in `app/eas.json`.
- **A change to `app/app.config.js` that leaves the built app the same** needs no new build: list the runtime of the apps in use under `installed` in that file. Compare the native projects from `npx expo prebuild` first, because an update that does not fit makes the app crash. Put no `;` in that list and no comment behind it. Any other edit of the file, even a comment, gives a new runtime to list.
- **iPhone** needs `GOOGLE_IOS_KEY` on Expo, and there the signing keys and an App Store Connect API key. A submitted build only reaches TestFlight: **send it to App Store review and release it in App Store Connect yourself.** Updates reach public iPhones without that review, and testers get Android only. If one platform fails, the other is still released and the job ends red.

- **Older apps stay in use for days**, so the API must keep answering them. Remove a field or address only when no phone needs it any more.
- A new Maps key, server address or Firebase file on Expo reaches phones only with a new build. Raise the `1.0` in `app/app.config.js` for that.
- To take an update back, run Actions → Update for phones (it ends red if Android or iPhone has no update to take back), **and revert the bad commit on `main`**: until then any merge or repeated run sends it out again. It goes back one update; if that one is bad too, push a fix. It does not take back a build that is in a store: push a fix for that too.
- A deploy does not take back changes to the database schema. Only add to `api/schema.sql`, so that the old version still runs on it.
- To go back to an older server version, revert the commit on `main`. The server refuses older commits.

### Settings on GitHub

Set these before you add any secret. GitHub creates a missing environment without protection.

- Settings → Environments: `server`, `testers` and `production`, each with deployment branches limited to `main`. Nothing waits for approval. To approve by hand, add yourself as required reviewer to `production` (the stores); **do so for `server` before real payments start**.
- Secrets belong in these environments, never in the repository's own list:

| Environment | Secret | Value |
| --- | --- | --- |
| `server` | `SSH_HOST` | The server's address |
| `server` | `SSH_KEY` | A private key made only for this |
| `server` | `SSH_HOST_KEY` | The server's `/etc/ssh/ssh_host_ed25519_key.pub` |
| `testers`, `production` | `EXPO_TOKEN` | A robot user's token from expo.dev, not your own |
| `testers`, `production` | `EOO_TOKEN` | `prod/ota-github.key`, then delete that file |

- Repository variables: `SERVER_MODE` (`sandbox` or `live`) turns on step 1, `APP_RELEASES` (`on`) steps 2 and 3. Without them GitHub only tests. `API_HOST` is the server's address name if it is not `rydkroapi.villkro.in`.
- Protect `main`: require the checks `tests` and `containers`, no force pushes, no deletion.
- To merge by itself once the checks pass: turn on Settings → General → Allow auto-merge, then run `gh pr merge --auto --merge` for each pull request. A person must do this: a merge made with `GITHUB_TOKEN` does not start the workflow on `main`.

### Settings on the server

The key of `SSH_KEY` may do nothing but release. In `~/.ssh/authorized_keys`:

```
command="bash /home/ubuntu/projectsafar/prod/receive.sh",restrict ssh-ed25519 AAAA...
```

Whoever has that key can still run their own version of the API, so keep it only on GitHub.

### The update server

`prod/ota.sh` runs [xprem](https://github.com/mercuretechnologies/xprem) next to the API, with its own database. The API does not need it: if it is down, phones keep the version they have.

- **`prod/.env.ota` and `backups/ota.sql.gz` hold the key that signs updates.** Installed apps accept no other. Keep a copy of `.env.ota` in your password manager. To move to a new server, bring both files over and run `bash prod/ota.sh up`. Never run `setup` again.
- One Cloudflare tunnel has three hostnames:

| Hostname | Path | Service | For |
| --- | --- | --- | --- |
| `rydkro.villkro.in` | | `http://api:8787` | Website and admin |
| `rydkroapi.villkro.in` | `^/api/` | `http://api:8787` | Phone app and Cashfree's webhook |
| `rydkroupdates.villkro.in` | `^/(manifest\|assets\|hc$\|[0-9a-f-]{36}/)` | `http://ota:3000` | App updates. The path hides its sign-in page. Leave out the backslashes |


- After a restore, publish the newest update again: the backup holds no update files.

## Release checks still required

- Run the included MySQL round-trip test and test backup recovery, lost connectivity, restart, concurrent accept, and replay of gateway events on the deployed stack.
- Replace the temporary app name and IDs if needed. Verify iOS signing and Android certificates, live Maps attribution, SDK permissions, real GPS, background behaviour and physical-device performance.
- Test SMS delivery, a pass paid by hand (accept and reject) and, before you switch to it, auto-pay in Cashfree's sandbox (approval, renewal, failure and stop), webhook timing, and push delivery on both OSes.
- Have a lawyer review the terms, refund and privacy pages. Decide how long trips and payments are kept.
- Review GPS spoofing, fraud controls, emergency response, document verification, local bike-taxi permits, insurance, helmet rules, tax obligations and store requirements for the paid rider pass.
- Emergency calling uses the phone dialler. A support report creates an admin issue. Closing it needs a reply, which the person who reported it gets as a notification. There is no staffed emergency-response integration.

## Cashfree references

- [UPI AutoPay integration](https://www.cashfree.com/docs/payments/subscription/upi-autopay-integration)
- [UPI AutoPay rules](https://www.cashfree.com/docs/payments/subscription/upi-autopay)
- [Subscription FAQ](https://www.cashfree.com/docs/payments/subscription/faq)
