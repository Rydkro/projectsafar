# Operating Rydkro

## Service rules

The pickup point is the search centre. Only pickups inside an active pricing zone are eligible. The customer can choose a destination beyond 5 km. Distance to a rider uses the Haversine formula. Fare distance comes from the route between pickup and drop-off. Google must return a valid road route. Two-wheelers use TWO_WHEELER and autos and cabs use DRIVE. Auto route restrictions need local validation.

| Control in Settings | Initial value | Effect |
| --- | --- | --- |
| Free trial | 5 days | Begins on first approval. Suspending and reapproving the same account preserves its original end. Zero disables new free trials. |
| Pass | ₹500 for 30 days | Prepaid renewal adds to unexpired time. No automatic debit. |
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

A quote captures the selected zone and price at the time of quoting. Distance totals round up once to the next rupee. A quote can be used until it expires unless the matching zone changes or is disabled. The first valid acceptance reserves the trip. Other invitations then close. The customer sees the exact total and has 45 seconds by default to accept or cancel. The admin can set 15 to 180 seconds. A timeout cancels without a charge. Before confirmation, the assigned parties have no contact numbers, live rider location or pickup PIN from the trip response. The server checks the exact amount, ownership and unexpired reservation. The agreed amount is fixed including early stops. A rider must give a reason if the last position is stale or more than 250 m from drop-off in provider mode. Early stops need a dispute and refund process before public rollout. Only the passenger can open the payment link. Marking the trip complete cannot mark the payment received.

## Pickup zones and pricing

Open **Admin panel → Zones → New zone**. Enter a name, centre coordinates and a radius between 0.1 and 250 km. Check the centre in Google Maps. Turn on **Active** and save the zone. The live service starts without zones. Hisar Central is sample data. To suspend a zone, clear Active and save. Existing rides retain their agreed price. In overlapping areas the smallest active circle applies first. Equal sizes use distance to the centre, then a stable ID. Another admin's changes cause a stale save to fail so that you can reload and review them.

| Sample vehicle | Per kilometre | Per hour | Per day |
| --- | ---: | ---: | ---: |
| Bike | ₹12 | ₹120 | ₹800 |
| Auto | ₹18 | ₹180 | ₹1,200 |
| Cab | ₹26 | ₹300 | ₹2,000 |

The customer taps **Distance** to choose distance, hours or days. Each trip uses exactly one price column. A four-kilometre bike trip costs ₹48. A two-hour bike package costs ₹240. Hourly and daily packages use a quantity of 1 to 24 hours or 1 to 7 days. The booking has one destination and a fixed total. The app does not meter extra time or add charges for overruns. Set operational policies for overtime, early returns and disputes before offering packages publicly.

**Weekly schedule** overrides per-kilometre rates by vehicle, weekday and whole hour in India Standard Time. Start is inclusive and end is exclusive. For Monday 22:00 until Tuesday 02:00 add two windows, Monday 22–24 and Tuesday 00–02. Overlapping windows for one day are rejected.

## Rider requests

The rider controls availability with the online switch. Admin approval, a valid pass or trial, an enabled vehicle and a current position are required. Riders cannot change prices or set work schedules. The foreground app rings and vibrates for each request. Accept, Reject, cancellation, expiry or another rider winning ends the alert. The 20 seconds start when the server sends the wave. Network delivery consumes part of that time. The mobile app polls while online about every 1.8 seconds. Push alerts use the requests channel and a short custom sound in a native build. Background delivery depends on OS settings and permissions. A continuous background ring is not guaranteed.

The customer can cancel before the ride starts. The rider can decline an offer or cancel before pickup. After arrival, five wrong PIN attempts impose a one-minute lock. A started ride can be completed by the assigned rider. If the rider cannot, for example because their phone died, an admin can end it from the ride details under **Rides** with a reason, either charging the agreed fare or without a charge. An active rider who loses pass access can finish the current trip. Stale location makes a rider unavailable for new offers after 45 seconds. Active screens sync about every 1.8 seconds, with a lightweight heartbeat about every 20 seconds. An installed build sends the rider's position about every 15 seconds while they are online, also with Google Maps in front or the screen off, and shows a notification while it does. Expo Go cannot do that, so there opening another app interrupts tracking. An offer that arrives while another app is in front depends on push.

While the rider is on the way, both phones show the straight-line distance and an estimate from the pickup speed in Settings. The customer also sees the rider's average stars.

Either of them can share a trip after the fare is confirmed. The app asks the server for a secret link, `https://DOMAIN/trip/…`, which opens in any browser and refreshes every 15 seconds. It shows both names, the vehicle, the route and a button to the live location in Google Maps, never a phone number or the PIN. Once the ride ends, the page only says so.

## New riders

Anyone signed in can open **Account → Become a rider** and send a vehicle, its number and a driving licence number. The application appears first under **Riders** with the tag "applied", and the menu shows how many are waiting. Check the papers themselves outside the app, because it does not collect photos. Then approve it with the Cashfree vendor ID, or decline it with a reason, which the person gets as a notification. They can correct and send it again. Approved riders cannot change their own name, vehicle or licence.

## Money and notifications

The first completion creates one pending fare row keyed by ride. The customer pays in cash or online. For cash, the rider taps **I received ₹… in cash** on the ride details. Only the assigned rider can do that, since the whole fare is theirs, and it cannot be undone. Until then the rider's home screen shows the open fare, and the customer cannot book again. For an online payment the customer opens a Cashfree-hosted payment link. Ride links request the entire fare in order_splits with the assigned rider's verified vendor ID. Membership links carry no rider split. The vendor is captured at acceptance to protect past trips from later account changes. The customer must clear prior fares before booking again. The rider sees paid amounts in daily earnings. The transaction ledger distinguishes collection from settlement.

If a payment link expires or is cancelled, the customer's next tap on Pay creates a new one. If a fare can never be paid, or the rider never confirms the cash, an admin can waive it under **Transactions**, which lets the customer book again and pays the rider nothing. A fare or pass paid twice, or in cash and then online, shows "Paid twice · refund" with the extra order ID; refund that order in Cashfree yourself.

| State | Evidence |
| --- | --- |
| pending | A fare or pass is awaiting verified payment |
| paid | Cashfree confirmed the pass amount and INR currency. The access period has been credited. |
| cash | The rider confirmed that they were paid directly, in cash or to their own UPI |
| settling | Cashfree confirmed a ride payment. The bank transfer is still unconfirmed. |
| settled | Vendor reconciliation matched vendor, order, INR amount, settled flag and a bank reference |

The demo simulates these transitions. Outside demo, the server verifies payment links directly with Cashfree, checks signed raw webhooks and uses the successful payment-link order ID for reconciliation. The worker checks eligible pending settlements every 30 minutes for 30 days. It also checks unpaid links, so a missed webhook delays a payment by at most about 30 minutes. Admin can request reconciliation manually. Investigate missing references, failed settlements, refunds and disputes in Cashfree. This pilot does not automate financial exceptions, reverse transfers or refund handling. Do not make a second payment to fix a missing status.

Enable Easy Split, create and verify a vendor per rider in Cashfree, and confirm your fee, tax, KYC and settlement arrangements. The configured split requests 100% of the fare. Gateway deductions and actual transfer timing are governed by Cashfree. The platform may need to fund fees to preserve the full rider payout.

The bell retains the last 60 updates per user. An admin can send messages to all accounts, approved riders or customer-only accounts. A device must opt in under Notifications for Expo push. New requests, ride milestones, rider approval, payment, settlement and pass expiry produce inbox entries. The worker skips obsolete ride requests and retries push submission up to four times. An Expo ticket confirms submission, not delivery. There is one push token per account. Real delivery and receipt handling need device testing.

## Personal data

**Account → Delete account** in the app erases the name, phone number, notification token, inbox and, for a rider or applicant, the vehicle, licence and payout details. It also removes the places from trips that person booked. It is refused during a ride or while a fare is unpaid. Trip times, fares, payment references and support reports stay without a name for accounts and tax, and the admin panel shows "Deleted account". The same phone number can sign up again as a new person.

The privacy page at https://DOMAIN/privacy comes from `api/privacy.html`. It describes what the code does and is not legal advice. Have a lawyer check it, and change it whenever the service collects something new.

## External setup

| Variable | Where and why |
| --- | --- |
| DATABASE_URL | Rust only. Use a dedicated MySQL 8.4 database and a restricted application account. Use private networking and validated TLS for remote database connections. |
| ADMIN_TOKEN | Rust only. Supply a random secret of at least 32 characters. The local panel uses a shared admin token. Add per-admin identity and MFA before external access. |
| COMPANY_NAME, SUPPORT_EMAIL | Shown on https://DOMAIN/privacy. The app offers the email under **Account → Help**. |
| SMS_PER_DAY | Most sign-in codes sent in a day, 2000 unless set. Protects your SMS credit from scripts. One phone number gets at most 10 a day. |
| DOMAIN | The server's public address without https://, such as api.example.com. Used for HTTPS certificates and the Cashfree webhook. |
| TRUST_PROXY | Set by prod/compose.yaml. Use 1 only when every request arrives through one HTTPS proxy that sets X-Forwarded-For. Sign-in codes are limited to 20 a minute and admin sign-in to 12 a minute per client address. Unset behind a proxy, all users share one limit. Set without a proxy, callers can forge their address. |
| PASS_RUPEES, PASS_DAYS | Optional server bootstrap defaults. Saved admin settings take precedence. |
| GOOGLE_SERVER_KEY | Rust only. Enable Routes and Places API (New), restrict the key and set budgets. Text Search and route requests are billable. |
| GOOGLE_ANDROID_KEY, GOOGLE_IOS_KEY | Build-time keys for the appropriate Maps SDK. Restrict by Android package and signing certificate or iOS bundle ID. Rebuild native binaries after changing them. |
| SMS_RELAY_URL, SMS_RELAY_TOKEN | HTTPS POST endpoint with bearer authentication. Accept JSON containing phone in +91 format, code and validSeconds. Return a successful HTTP status only after the SMS is accepted. Connect an India-compliant OTP template. |
| CASHFREE_ID, CASHFREE_SECRET | Server-side sandbox payment gateway credentials. API version 2025-01-01. |
| CASHFREE_NOTIFY_URL | Set by prod/compose.yaml to https://DOMAIN/api/cashfree. Verify the raw body reaches the API unmodified. |
| CASHFREE_MODE | Defaults to sandbox. Set it to live in prod/.env only after real settlement testing and approval, then start with --live. |
| EXPO_PUBLIC_PROJECT_ID, GOOGLE_SERVICES_FILE | EAS project ID and path to Android Firebase configuration. Configure FCM v1 and APNs credentials through EAS. |
| EXPO_ACCESS_TOKEN | Optional server-side Expo push authentication. Never embed it in the app. |
| EXPO_PUBLIC_API_URL | Customer and rider app API origin. Never put secrets in EXPO_PUBLIC variables. |

A phone stays signed in until it has not been used for 60 days. MySQL keeps only a hash of each session token. An admin session lasts 24 hours and ends when the server restarts, so a changed ADMIN_TOKEN locks out the old one. Sign-in codes expire in five minutes and allow five attempts. The pilot includes rate limits, ownership checks, PIN masking, idempotent booking and settlement checks, and MySQL transactions. Active quotes, the availability cache and sign-in codes are held in memory, so a restart drops them. Riders stay online through a restart. Epoch time avoids timezone drift. Daily earnings and timestamps use India Standard Time.

## AWS and rollout

Start with one Rust service behind HTTPS and MySQL in a private network in Mumbai if available. The static admin build can be served from Rust, which avoids a second hosting product. Amplify Hosting could serve the admin build later with same-origin API routing. It is optional. No AWS infrastructure has been provisioned. Check current compute, managed MySQL, backup, IPv4, SMS, maps, push and gateway costs before choosing a plan. The local demo needs no cloud services.

Mobile polling includes a version and the current IST hour. Unchanged responses skip the history payload. The MySQL schema indexes caller and rider histories, trip state, payer and rider transactions, event dates and entity IDs. New schemas include these indexes. Plan an explicit database migration for a pre-existing installation. Existing active requests from older versions should finish before upgrading.

The pilot keeps the working state in memory and uses a MySQL advisory lock for a single dispatcher. It persists changed rows and audit events in one transaction. It reloads history at startup, performs synchronous writes and scans in-memory records. A single service is simple for early testing. Before adding replicas or substantial traffic, partition the active state, page history and transactions, index nearby riders, introduce row-level reservation locks and a durable delivery queue, and load-test on target devices. Live credentials require a separate secrets manager, private DB connectivity, encrypted storage, backup restoration tests, monitoring, and safe reconnect handling.

## Release checks still required

- Run the included MySQL round-trip test and test backup recovery, lost connectivity, restart, concurrent accept, and replay of gateway events on the deployed stack.
- Replace the temporary app name and IDs if needed. Verify iOS signing and Android certificates, live Maps attribution, SDK permissions, real GPS, background behaviour and physical-device performance.
- Test SMS delivery, gateway sandbox and vendor KYC, successful and failed split settlements, webhook timing, reconciliation, refunds, chargebacks, expired payment links, and push delivery on both OSes.
- Have a lawyer review the privacy page. Decide how long trips and payments are kept, and write the terms and refund policy that Cashfree asks for.
- Review GPS spoofing, fraud controls, emergency response, document verification, local bike-taxi permits, insurance, helmet rules, tax obligations and store requirements for the paid rider pass.
- Emergency calling uses the phone dialler. A support report creates an admin issue. Closing it needs a reply, which the person who reported it gets as a notification. There is no staffed emergency-response integration.

## Cashfree references

- [Create Payment Link and order_splits](https://www.cashfree.com/docs/api-reference/payments/previous/v2025-01-01/payment-links/create)
- [Payment link webhooks](https://www.cashfree.com/docs/api-reference/payments/previous/v2025-01-01/payment-links/webhooks)
- [Vendor reconciliation](https://www.cashfree.com/docs/api-reference/payments/previous/v2025-01-01/reconciliation/vendor-recon)
- [Easy Split](https://www.cashfree.com/docs/payments/split/overview)
