# Zoom setup for live classes

Live classes run Zoom meetings **inside the LMS** (Zoom Meeting SDK for Web, component view):
learners and instructors never open the Zoom app. This page lists what to buy, which two
Zoom apps to create, where each credential goes, and how to check it works.

Without credentials the API uses a **development mock meeting** (`LIVE_PROVIDER=auto`), so
every other part (scheduling, Q&A, live quizzes, attendance, reports) can be built and tested
locally. Production refuses the mock: scheduling returns `ZOOM_NOT_CONFIGURED` until Zoom is
set up.

All Zoom secrets live only in `apps/api/.env` on the server. The browser receives a
two-hour join signature per person, the meeting number and passcode, and, for the instructor
who starts the class, a host ZAK token. Nothing else.

## 1. Zoom account and licence

| Need | Why |
|---|---|
| A paid Zoom Workplace plan (**Pro** or higher; Business/Education for an organisation) | Free accounts cut meetings with 3+ people at 40 minutes |
| One **licensed host user** for classes, e.g. `live@your-domain` | Every class is created under this user (`ZOOM_HOST_USER`) and the instructor who presses **Start class** becomes its host through that user's ZAK token |
| Meeting capacity add-on if classes exceed the plan's limit (Pro: 100 participants) | Zoom refuses joins beyond the limit |
| Admin or owner role on the account | Needed to create account-level (admin-managed) apps |

Notes:

- A licensed user can host **one meeting at a time**. With a single `ZOOM_HOST_USER`, classes must
  not overlap. For parallel classes, add more licensed hosts (a later change: map each instructor to
  their own Zoom user).
- The Meeting SDK itself has no separate fee. Zoom's *Video SDK* is a different, metered product and
  is **not** used.
- Zoom data residency: choose India data-centre routing in the account settings where your plan
  allows it (Account Management → Account Settings → In Meeting (Advanced) → data center regions).

### Account settings (Zoom web portal → Settings)

- **Meeting → Security:** leave *Waiting room* and *Only authenticated users can join* **off** for
  this host user (the LMS has already authenticated everyone; both settings would block in-page joins).
  The API also sets these per meeting.
- **Meeting → In Meeting (Advanced):** turn **on** *Show a "Join from your browser" link*.
- **Recording:** turn **off** cloud recording and automatic recording for the host user. Recordings
  would sit outside our DRM, watermarking and PC-PNDT review (see "Recordings" below).
- **Meeting → In Meeting (Basic):** consider turning off *Chat* and *File transfer*: questions go
  through the LMS Q&A panel, which is stored, moderated and PC-PNDT-screened.

## 2. App 1: Server-to-Server OAuth (meetings, ZAK, webhooks)

Zoom App Marketplace (<https://marketplace.zoom.us>) → **Develop → Build App → Server-to-Server OAuth App**.

1. Name it (e.g. *GIFS e-LMS live classes*), fill in the company information and developer contact.
2. **App Credentials:** copy **Account ID**, **Client ID** and **Client Secret**.
3. **Scopes → Add scopes.** Add the scopes that allow:

   | What the API does | Granular scope (current Marketplace names) |
   |---|---|
   | Create a meeting for the host user | `meeting:write:meeting:admin` |
   | Reschedule (update) a meeting | `meeting:update:meeting:admin` |
   | Cancel (delete) a meeting | `meeting:delete:meeting:admin` |
   | End a meeting for everyone | `meeting:update:status:admin` |
   | Read meetings (diagnostics) | `meeting:read:meeting:admin` |
   | Get the host's ZAK token (start as host in the browser) | `user:read:zak:admin` |

   Apps created before granular scopes use the classic equivalents `meeting:write:admin`,
   `meeting:read:admin` and `user:read:admin` (ZAK). If Zoom renames a scope, pick the one that
   covers the action in the left column.
4. **Feature → Event Subscriptions:** switch on, then **Add Event Subscription**:
   - **Event notification endpoint URL:** `https://<your API domain>/zoom/webhook`
     (the API's `PUBLIC_API_URL` + `/zoom/webhook`). Zoom must reach it over HTTPS.
   - Press **Validate**. The API answers Zoom's `endpoint.url_validation` challenge automatically
     once `ZOOM_WEBHOOK_SECRET_TOKEN` is set (step 6) and the API has restarted, so set the
     environment first, then validate.
   - **Events:** under *Meeting* select
     - *Start Meeting* (`meeting.started`)
     - *End Meeting* (`meeting.ended`)
     - *Participant/Host joined meeting* (`meeting.participant_joined`)
     - *Participant/Host left meeting* (`meeting.participant_left`)
   - Copy the **Secret Token** shown on the Feature page.
5. **Activate** the app.

## 3. App 2: Meeting SDK (join inside the page)

Marketplace → **Develop → Build App → General App** (admin-managed).

1. **Basic Information:** name, company, contacts.
2. **Features → Embed → Meeting SDK:** switch on.
3. **App Credentials:** copy **Client ID** and **Client Secret**. These are the SDK key and SDK
   secret (`ZOOM_SDK_KEY`, `ZOOM_SDK_SECRET`).
4. If the app shows a domain allow list, add the website's domain (e.g. `gifs.example.in`) and,
   for local testing, `localhost`.
5. Development credentials can join meetings hosted on **your own Zoom account**, which is all the
   LMS needs (every class is hosted by `ZOOM_HOST_USER`). Publishing the app on the Marketplace is
   only required to join meetings hosted on other accounts, which the LMS never does.
6. **OAuth Redirect URL and OAuth Allow List.** The General App form requires them, but the LMS
   never sends anyone through this app's user OAuth flow, so nothing is ever redirected there and
   no callback endpoint exists. Following Zoom's guidance for SDK apps that need no end-user
   authorization, enter the website's home domain:

   | Field | Development tab | Production tab |
   |---|---|---|
   | OAuth Redirect URL | `https://gifs.kodemapa.in/` | `https://gifs.kodemapa.in/` |
   | OAuth Allow List | `https://gifs.kodemapa.in/` | `https://gifs.kodemapa.in/` |

   Local development needs no `localhost` entry here: these fields play no part in Meeting SDK
   joins, which are authorized by the signature the API signs.

### Why no SDK OAuth (OBF token) flow — decision, 2026-12-01

Since 2 March 2026 Zoom requires a Meeting SDK app to present a user's **ZAK** or **OBF** token
only when it joins a meeting hosted **outside the app's own Zoom account**. The LMS never does:

- every class is created by App 1 under `ZOOM_HOST_USER`, a user of the same account;
- the instructor who starts the class joins as host with `ZOOM_HOST_USER`'s ZAK, which App 1 fetches
  with Server-to-Server OAuth (`user:read:zak:admin`). Only that instructor receives it; learners
  never do, because a ZAK would give them host rights;
- learners join as attendees with the SDK signature alone.

So Server-to-Server OAuth plus the SDK signature is sufficient. **Condition:** App 1, App 2 and
`ZOOM_HOST_USER` must all belong to the **same Zoom account**. Creating the Meeting SDK app under
a different account (e.g. a developer's personal account) makes every class an "external" meeting
and joins fail. Revisit this decision only if classes are ever hosted on other Zoom accounts
(e.g. instructors using their own institutional Zoom). That would need a user OAuth flow, a
NestJS callback such as `GET /zoom/oauth/callback`, and OBF tokens.

## 4. Server environment (`apps/api/.env`)

```dotenv
LIVE_PROVIDER=zoom               # 'auto' also works; 'zoom' makes start-up fail if a value is missing
ZOOM_ACCOUNT_ID=…                # App 1
ZOOM_CLIENT_ID=…                 # App 1
ZOOM_CLIENT_SECRET=…             # App 1
ZOOM_WEBHOOK_SECRET_TOKEN=…      # App 1 → Feature → Secret Token
ZOOM_SDK_KEY=…                   # App 2 Client ID
ZOOM_SDK_SECRET=…                # App 2 Client Secret
ZOOM_HOST_USER=live@your-domain  # licensed Zoom user (email or user id) that hosts classes
ZOOM_SDK_VERSION=6.10.5          # Meeting SDK for Web loaded from source.zoom.us
```

Restart the API (`pm2 restart gifs-api` or your process manager) and apply the database
migration if not done yet:

```bash
pnpm --filter @obgyn/api db:deploy     # adds the live-class tables (20261130120000_live_classes)
```

Nothing Zoom-related goes into the web app's environment.

### Reverse proxy and network

- The classroom long-polls `GET /learn/live-classes/:id/state` for up to **25 s**. Keep proxy read
  timeouts above 30 s (nginx's default 60 s is fine).
- `/zoom/webhook` must reach the API with the **body unchanged** (the signature covers the exact
  bytes). Don't put a body-rewriting filter or WAF transform in front of it.
- Learners' browsers load the SDK from `https://source.zoom.us` and connect to `*.zoom.us` (HTTPS,
  WebSockets, and UDP 8801–8810 for media, falling back to TCP 443). If a Content-Security-Policy is
  added later, allow `script-src https://source.zoom.us`, `connect-src https://*.zoom.us wss://*.zoom.us`,
  `img-src`/`media-src` `blob:` and `https://*.zoom.us`, and `worker-src blob:`.
- `next.config.ts` allows camera, microphone and screen sharing (`display-capture=(self)`) **only**
  under `/:locale/live/*`. The rest of the site keeps them off.

## 5. Check that it works

1. Instructor: **Course → Live classes → Schedule class**. The new class should show no
   "Development mock meeting" badge. In the Zoom web portal, the host user's *Meetings* list shows it.
2. Reschedule it: the meeting's time changes in Zoom. Cancel another: it disappears from Zoom.
3. Instructor: **Open classroom → Start class**. The Zoom meeting loads in the left panel with
   the instructor as host.
4. Learner (another browser): **My learning → Live classes → Join live class → Join class**.
5. In App 1 → *Event Subscriptions* → *logs*, deliveries to `/zoom/webhook` return **200**. The
   instructor's **People** tab shows the learner as present.
6. Launch a quiz; the learner presses **Start Quiz**; the quiz opens in a new tab while the meeting
   keeps playing; after submitting, the learner is returned to the class.
7. **End class**: Zoom ends the meeting for everyone; the attendance report shows join/leave times,
   minutes and percentage, and **Download CSV** works.

## How attendance is measured

Two independent sources, so either can fail without losing attendance:

- **Zoom webhooks:** `meeting.participant_joined` / `meeting.participant_left`, matched to the
  learner by `customer_key`, which the LMS sets to the learner's user id when they join. People who
  join from the Zoom app with the meeting link (no `customer_key`) are not counted.
- **LMS heartbeat:** the classroom tab reports every 20 s while the learner is in the meeting. A
  gap over 150 s starts a new segment (browsers slow timers in background tabs).

Time is the **union** of both (never counted twice), inside the class window from **Start
class** to **End class** (or Zoom's `meeting.ended`). Attendance % = attended ÷ class length.
When the class ends, a linked *Live class* lesson is completed for learners at or above the
class's completion percentage (default 75 %). Opening the live quiz tab changes nothing: only the
classroom tab sends heartbeats, and the quiz tab uses the same sign-in session (no new device).

## Recordings

Cloud recording is deliberately **off**. Zoom recordings would be downloadable from Zoom,
unwatermarked and outside the DRM pipeline (CLAUDE.md rules 2–3). If recordings are wanted later,
download them server-side through the Zoom API after the class, review them for PC-PNDT content,
and publish them as ordinary DRM-protected video lessons.

## Mobile and desktop apps

This release covers the **website**. The Electron desktop app wraps the website, so the classroom
works there with `setContentProtection(true)`. The React Native apps need the native Zoom Meeting
SDKs for Android/iOS (separate SDK downloads with the same SDK key) and are a later step.
