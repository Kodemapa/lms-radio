# Zoom setup for live classes

> **Current mode (since 2026-12-18): pasted Zoom links** (`LIVE_ZOOM_SOURCE=link`, the default).
> The sections further down describe the older mode in which the LMS booked hosts and created
> meetings itself (`LIVE_ZOOM_SOURCE=create`); that code is kept but switched off.

## How live classes work now

1. **The instructor creates the meeting or webinar in Zoom** (Zoom app or zoom.us), in one of the
   Zoom accounts set up below. In Zoom, for that meeting: **registration off**, **"Only
   authenticated users can join" off**, and preferably **waiting room off**.
2. **The instructor pastes its invite link** in *Course → Live classes → Schedule class* and
   presses **Check link**. The LMS reads the meeting from Zoom (GET only) and fills in the title,
   time, length and type (meeting or webinar); the instructor can change title and time.
3. **Learners get a notification** (and an email when mail is on).
4. **The instructor starts it in the Zoom app** (**Host in Zoom** in the classroom opens the link),
   and presses **Start class** in the LMS so learners can join (or Zoom's `meeting.started`
   webhook does it, when event subscriptions are on).
5. **Learners watch inside the GIFS desktop app or Android app** (Zoom Meeting SDK, joined as
   participants). Those apps block screenshots and screen recording. The website and the iPhone
   app show "Watch this class in the GIFS app" instead (`LIVE_LEARNER_CLIENTS=desktop,android`).
   Course staff can open it anywhere.
6. **End class** in the LMS (or Zoom's `meeting.ended`) closes it and finalises attendance.

**The LMS never creates, changes, ends or deletes anything in Zoom** in this mode. Rescheduling or
cancelling a class changes only the LMS record; change the Zoom meeting itself in Zoom.

| What the LMS calls | Why |
|---|---|
| OAuth token (Server-to-Server app) | to read the pasted meeting |
| `GET /meetings/{id}`, then `GET /webinars/{id}`, in each configured account | find which account owns the link; read type, passcode, title, time, registration / authentication / waiting-room settings |

Scopes needed for this mode: `meeting:read:meeting:admin`, `webinar:read:webinar:admin` (plus
`user:read:user:admin` and `user:read:settings:admin` for the admin check). The write scopes
are no longer used. Meeting SDK app (App 2): unchanged, one per account; it signs the joins.

**Same account rule:** the LMS can show a meeting only if it was created in an account whose
Server-to-Server app and Meeting SDK app are configured here (`ZOOM_HOST_<n>_*`; each account
needs one `ZOOM_HOST_<n>_USER`, any licensed user of that account). A link from another account is
refused (`ZOOM_LINK_NOT_FOUND`).

**How learners are kept to the apps:** the Android app sends `X-GIFS-Client: android`; the desktop
app adds `GIFSDesktop/<version>` to its user agent; the API refuses learners' joins from anything
else (`LIVE_APP_REQUIRED`). Like the capture shield this is a deterrent: someone who fakes those
values in a browser could get the meeting number and passcode. The moving watermark identifies
whoever leaks a capture. For local testing in a browser, add `,web` to `LIVE_LEARNER_CLIENTS`.

**Attendance:** from the apps' heartbeat (every 20 s), plus Zoom's participant webhooks when
event subscriptions are on. A recurring Zoom link can be reused for several classes; Zoom's
`meeting.started` opens only the class scheduled within 2 hours of that moment.

---

## Older mode: the LMS creates meetings (`LIVE_ZOOM_SOURCE=create`, switched off)


Live classes run Zoom **meetings and webinars inside the LMS**:

- web: Zoom Meeting SDK for Web, component view;
- desktop: the same page inside the Electron app;
- mobile: Zoom Meeting SDK for React Native, which uses Zoom's native meeting screen inside our app.

Learners and instructors never open the Zoom app.

This page covers:
- what to buy and recover;
- which two Zoom apps to create in **each** Zoom account;
- the scopes, webhooks and webinar licences;
- where every credential goes;
- how to check that it works.

**The platform can use up to 10 Zoom hosts** (three are planned). A *host* is a licensed Zoom user that classes are created under. A Zoom user can run **one meeting or webinar at a time**, so the API **books a free host for every class** automatically. Two classes on the same host never overlap.

**Hosts can be users of one Zoom account, or each have its own Zoom account.** Separate accounts are likely when each host is its own sign-up email. Either works.

Without credentials the API uses a **development mock** (`LIVE_PROVIDER=auto`). Host booking, scheduling, Q&A, live quizzes, attendance and reports all work locally against the mock. Production refuses the mock: scheduling returns `ZOOM_NOT_CONFIGURED` until at least one host is set up.

All Zoom secrets live only in `apps/api/.env` on the server. Each person's browser or app receives only:
- a two-hour join signature;
- the meeting number and passcode;
- for the instructor who starts the class, a host ZAK token.

Nothing else is sent.

## Safety: the client's existing meetings and webinars

The Zoom accounts belong to the client and already hold their own meetings and webinars. **The LMS never modifies, deletes, cancels, ends or reschedules a meeting or webinar it did not create**, past, running or upcoming. This is enforced in code (`apps/api/src/live/zoom.client.ts`) and covered by mock tests (`zoom-safety.spec.ts`, `live.service.spec.ts`).

| Protection | How it works |
|---|---|
| **Ownership check before every change** | When the LMS creates a meeting or webinar, it stores Zoom's id, the **host user id** and the **creation time** Zoom returned (`LiveClass.zoomHostId`, `zoomCreatedAt`). Before any update, delete or end, the API reads the meeting back (`GET`) and goes ahead only if all three still match. Otherwise nothing is changed (`ZOOM_NOT_OURS`): a reused Zoom id, a meeting moved to another user, or a class with no record of creation. Cancelling such a class still cancels it in the LMS and writes an audit entry `live.zoom_not_ours`. |
| **No listing-based changes** | The API never changes anything it found by listing. Changes use only the ids of the LMS's own classes. |
| **Read-only calendar check before booking** | Before a class is booked on a host, the API reads that Zoom user's upcoming meetings and webinars (`GET` only) and skips the host if any of the client's own meetings overlaps the class, including the changeover buffer (`ZOOM_BOOKING_BUFFER_MIN`) after them. Recurring meetings with a fixed time are checked occurrence by occurrence. A running meeting counts as busy until now, even past its scheduled end. |
| **No booking when availability is unknown** | If a host's calendar can't be read completely, that host is not booked: a Zoom error, a missing scope, more than 3,000 entries, an entry without a time, or a recurring meeting or webinar with **no fixed time** (it may start at any moment). If no other host is free, scheduling fails with `ZOOM_AVAILABILITY_UNVERIFIED` (calendar not readable; may pass on retry) or `ZOOM_HOST_RECURRING_NO_TIME` (a no-fixed-time recurring meeting/webinar; retrying won't help), and nothing is created. The admin check lists these per host. |
| **No client data kept** | Calendar entries are compared in memory and discarded. Only their ids are looked up in our database, to recognise the LMS's own meetings. Nothing about them is stored or logged (logs name only the host key and the HTTP status). Webhook events for meetings that are not LMS classes, which Zoom sends for the whole account, are dropped before anything is read or written. Events about an LMS meeting id that come from another Zoom account are dropped too. |
| **Settings changed on LMS host users only** | See section 1. Account-level settings affect every meeting in the account. |

**Strongly recommended: dedicated host users.** Ask the client to create (or name) Zoom users used **only** by the LMS, for example `lms-host1@<client domain>`. Then the LMS's classes and the client's own meetings never share a calendar. If a host user is also used for the client's own meetings, the calendar check still prevents overlaps, but a recurring meeting with no fixed time on that user makes it unbookable.

Classes scheduled before this check (no ownership record) are never changed in Zoom by the LMS. If one of them has a real meeting, delete that meeting by hand in Zoom after cancelling the class.

## 0. Before you start: get into the Zoom accounts

You need to sign in to each Zoom account once, to check its plan and to create the two apps. The code never uses Zoom passwords.

1. Get access to each account's **email inbox**. Zoom's password reset goes there. If nobody knows the inbox password, use Google account recovery (accounts.google.com/signin/recovery). It uses the recovery phone or email.
2. At **zoom.us/signin**, try **Sign in with Google** first. Gmail-based Zoom accounts often have no Zoom password at all. Otherwise use **Forgot password**.
3. The account owner, normally the client, should turn on two-step verification. They can add the developer as an **Admin** user (User Management → Users → Add) instead of sharing a password.

## 1. Plans, licences and how many accounts

For each Zoom account, look at **Account Management → Plans & Billing** and **User Management → Users**.

| Need | Why |
|---|---|
| A paid plan (**Pro** or higher; Business/Education for an organisation) | Basic (free) users cut meetings with 3+ people at 40 minutes |
| Each host user **Licensed** (User Management → Users → *User type: Licensed*) | Only licensed users can host long classes. One host runs one class at a time |
| **Zoom Webinars** add-on, *assigned to the host user* (User Management → Users → edit user → *Webinar* licence, e.g. 500 or 1000 attendees), for every host that should run webinars | Without it, the API cannot create webinars on that user (Zoom answers 400/403) |
| Meeting capacity add-on if classes exceed the plan's limit (Pro: 100 participants) | Zoom refuses joins beyond the limit |
| Owner or Admin role on the account | Needed to create account-level (admin-managed) apps |

**Shared account or separate accounts?**

- **One account with several licensed users.** This is simpler and needs **one** pair of apps. The client's Zoom admin can invite the other users into the account from User Management. Each needs its own licence.
- **Separate accounts,** for example three sign-ups. **Each** account needs its own pair of apps (sections 2–4), and each host is configured with that account's credentials (section 5).

The Meeting SDK itself has no separate fee. Zoom's *Video SDK* is a different, metered product and is **not** used.

**Data residency:** choose India data-centre routing where your plan allows it (Account Management → Account Settings → In Meeting (Advanced) → data center regions).

### Settings: on the LMS host users only, never account-wide

Change these **per user** (Admin → User Management → Users → *the host user* → Settings), not under Account Management → Account Settings. Account-level changes would also change the client's own meetings and webinars. If a setting is locked at account level, ask the client's Zoom admin; don't unlock it yourself. Leave data-centre and other account settings to the client.

- **Meeting → Security:** leave *Waiting room* and *Only authenticated users can join* **off**. The LMS has already authenticated everyone, and both settings would block in-page joins. The API also sets these per meeting.
- **Meeting → In Meeting (Advanced):** turn **on** *Show a "Join from your browser" link*.
- **Recording:** turn **off** cloud recording and automatic recording. Recordings would sit outside our DRM, watermarking and PC-PNDT review (see "Recordings" below).
- **Meeting → In Meeting (Basic):** consider turning off *Chat* and *File transfer*. Questions go through the LMS Q&A panel, which is stored, moderated and PC-PNDT-screened.
- **Webinar** (hosts with the Webinars licence): leave *Registration* off for our webinars. The API creates them without Zoom registration; learners register in the LMS.

## 2. App 1 (per account): Server-to-Server OAuth

This app creates, reschedules, cancels and ends meetings and webinars, gets the host's ZAK, and sends webhooks.

Zoom App Marketplace (<https://marketplace.zoom.us>) → **Develop → Build App → Server-to-Server OAuth App**. Do this **signed in to the Zoom account that owns the host users**.

1. Name it (e.g. *GIFS e-LMS live classes*), fill in the company information and developer contact.
2. **App Credentials:** copy the **Account ID**, **Client ID** and **Client Secret**.
3. **Scopes → Add scopes.** These are exactly the Zoom API calls the code makes (`apps/api/src/live/zoom.client.ts`); add these and **nothing else**.

   **Mandatory** (scheduling fails without them):

   | API call | What the LMS uses it for | Granular scope |
   |---|---|---|
   | `POST /users/{user}/meetings` | Create a class's meeting on the booked host | `meeting:write:meeting:admin` |
   | `GET /meetings/{id}` | Ownership check before every change; occurrences of the client's recurring meetings | `meeting:read:meeting:admin` |
   | `PATCH /meetings/{id}` | Reschedule an LMS meeting | `meeting:update:meeting:admin` |
   | `DELETE /meetings/{id}` | Cancel an LMS meeting | `meeting:delete:meeting:admin` |
   | `PUT /meetings/{id}/status` | End an LMS meeting for everyone | `meeting:update:status:admin` |
   | `GET /users/{user}/meetings` | Read-only calendar check before booking | `meeting:read:list_meetings:admin` |
   | `GET /users/{user}/webinars` | Read-only calendar check (every host, even meetings-only ones) | `webinar:read:list_webinars:admin` |
   | `GET /users/{user}/token?type=zak` | Let the instructor start the class as host | `user:read:zak:admin` |

   **Mandatory on accounts with webinar hosts** (`webinar` in `ZOOM_HOST_<n>_LICENSES`):

   | API call | Use | Granular scope |
   |---|---|---|
   | `POST /users/{user}/webinars` | Create a webinar | `webinar:write:webinar:admin` |
   | `GET /webinars/{id}` | Ownership check; recurring webinar occurrences | `webinar:read:webinar:admin` |
   | `PATCH /webinars/{id}` | Reschedule an LMS webinar | `webinar:update:webinar:admin` |
   | `DELETE /webinars/{id}` | Cancel an LMS webinar | `webinar:delete:webinar:admin` |
   | `PUT /webinars/{id}/status` | End an LMS webinar | `webinar:update:status:admin` |

   Add `webinar:read:webinar:admin` on meetings-only accounts too, in case a client user there holds recurring webinars: without it, the calendar check can't read their occurrences and won't book that host.

   **Optional (admin diagnostics only),** used by `GET /admin/live/zoom-hosts?check=true` to compare the configured licences with Zoom's:

   | API call | Granular scope |
   |---|---|
   | `GET /users/{user}` (licence type) | `user:read:user:admin` |
   | `GET /users/{user}/settings` (Webinars add-on, capacities) | `user:read:settings:admin` |

   **Not needed: do not add.** Recording (`cloud_recording:*`, `recording:*`), reports and dashboards (`report:*`, `dashboard:*`: attendance comes from webhooks plus the LMS heartbeat), registrants, panelists, polls and invite links (`meeting:write:registrant:*`, `webinar:write:panelist:*`, …), past meetings and participants (`meeting:read:past_meeting:*`, `meeting:read:list_past_participants:*`), user or account changes (`user:write:*`, `user:update:*`, `account:*`), and any Phone, Team Chat, Contacts, Rooms or Archiving scope.

   Zoom has no scope limited to "meetings this app created". The admin scopes above could technically reach any meeting in the account, so the ownership check is what keeps the client's meetings safe: keep the secrets only in the server's `apps/api/.env`.

   Apps created before granular scopes use the classic equivalents: `meeting:write:admin`, `meeting:read:admin`, `webinar:write:admin`, `webinar:read:admin` and `user:read:admin`. Marketplace names change from time to time: if a name differs, pick the scope that covers the API call in the table.
4. **Feature → Event Subscriptions:** switch on, then **Add Event Subscription**:
   - **Event notification endpoint URL:** `https://<your API domain>/zoom/webhook`. This is the API's `PUBLIC_API_URL` + `/zoom/webhook`, and **the same URL for every account**. Zoom must reach it over HTTPS.
   - **Events:**
     - under *Meeting*: *Start Meeting*, *End Meeting*, *Participant/Host joined meeting* and *Participant/Host left meeting* (`meeting.started`, `meeting.ended`, `meeting.participant_joined`, `meeting.participant_left`);
     - under *Webinar*, on accounts with webinar hosts: *Webinar Start*, *Webinar End*, *Participant joined webinar* and *Participant left webinar* (`webinar.started`, `webinar.ended`, `webinar.participant_joined`, `webinar.participant_left`).
   - **Not needed:** `meeting.created`, `meeting.updated`, `meeting.deleted`, recording, registration and any other events. Subscribe to these eight only.
   - Zoom sends these events for **every** meeting in the account, including the client's own. The API drops any event whose meeting id isn't an LMS class (or that comes from another account than the class's) before reading it, and stores nothing from it.
   - Copy the **Secret Token** shown on the Feature page.
   - Press **Validate** only **after** the token is in the server's `.env` and the API has restarted (section 5). The API answers Zoom's `endpoint.url_validation` challenge with whichever account's secret signed the request.
5. **Activate** the app.

## 3. App 2 (per account): Meeting SDK (join inside the page and the mobile app)

Marketplace → **Develop → Build App → General App** (admin-managed), signed in to the **same** account as App 1.

1. **Basic Information:** name, company, contacts.
2. **Features → Embed → Meeting SDK:** switch on.
3. **Scopes:** none. The LMS only signs joins with this app's credentials and never calls the Zoom API with it.
4. **App Credentials:** copy the **Client ID** and **Client Secret**. These are the SDK key and secret (`ZOOM_SDK_KEY` / `ZOOM_SDK_SECRET`, or the per-host `_SDK_KEY` / `_SDK_SECRET`). The same values serve the web, desktop and mobile apps.
5. If the app shows a domain allow list, add the website's domains (e.g. `kifsinstitutes.com`, `gifs.kodemapa.in`).
6. Development credentials can join meetings hosted on **the app's own Zoom account**, which is all the LMS needs, because every class is hosted by a user of that account. Publishing the app on the Marketplace is only required to join meetings hosted on other accounts, which the LMS never does.
7. **OAuth Redirect URL and OAuth Allow List.** The General App form requires them, but the LMS never sends anyone through this app's user OAuth flow, so nothing is ever redirected there and no callback endpoint exists. Enter the website's home URL (e.g. `https://kifsinstitutes.com/`) in both fields, on both the Development and Production tabs.

### Why no SDK OAuth (OBF token) flow (decision, 2026-12-01; still holds with several accounts)

Since 2 March 2026 Zoom requires a Meeting SDK app to present a user's **ZAK** or **OBF** token only when it joins a meeting hosted **outside the app's own Zoom account**. The LMS never does that: every class is created by an account's App 1 under one of its own users, and joins are signed with **that same account's** App 2 (the API picks the app from the class's booked host).

**Condition:** for each host, App 1, App 2 and the host user must belong to the **same Zoom account**. Creating a Meeting SDK app under a different account makes classes "external" meetings and joins fail.

## 4. Webinars

- When scheduling, an instructor chooses **Meeting** or **Webinar**. The choice can't change afterwards; cancel and schedule again to change it.
- Webinars are booked only on hosts with `webinar` in `ZOOM_HOST_<n>_LICENSES`, using the smallest webinar licence that fits the class's seat limit (`registrationCapacity`, if set).
- The instructor who presses **Start class** joins as the webinar's host (ZAK). Learners join as attendees: they watch and listen, and ask questions in the LMS Q&A panel. Other staff join as attendees too. Making them Zoom panelists is a later change.
- Zoom's Web SDK requires an email for webinar joins. Attendees are given a stand-in address (`learner-<id>@<your domain>`); their real email is never sent to Zoom.
- If no webinar host is configured or none is big enough, scheduling shows *"No Zoom host is licensed for this class"* (`ZOOM_NO_SUITABLE_HOST`). If all webinar hosts are booked at that time, it shows `ZOOM_NO_HOST_FREE`.

## 5. Server environment (`apps/api/.env`)

Every value is described in `apps/api/.env.example`. Mistakes stop the API at start-up with a message naming the setting (for example *"ZOOM_HOST_2_USER: required when ZOOM_HOST_2_ACCOUNT_ID is set"*).

**A. Three hosts on one shared Zoom account** (one App 1 + one App 2):

```dotenv
LIVE_PROVIDER=zoom
ZOOM_ACCOUNT_ID=…                 # App 1
ZOOM_CLIENT_ID=…                  # App 1
ZOOM_CLIENT_SECRET=…              # App 1
ZOOM_WEBHOOK_SECRET_TOKEN=…       # App 1 → Feature → Secret Token
ZOOM_SDK_KEY=…                    # App 2 Client ID
ZOOM_SDK_SECRET=…                 # App 2 Client Secret

ZOOM_HOST_1_USER=host-one@your-domain
ZOOM_HOST_1_LABEL=Fellowship classes
ZOOM_HOST_1_LICENSES=meeting
ZOOM_HOST_2_USER=host-two@your-domain
ZOOM_HOST_2_LABEL=Live classes
ZOOM_HOST_2_LICENSES=meeting
ZOOM_HOST_3_USER=host-three@your-domain
ZOOM_HOST_3_LABEL=Webinars
ZOOM_HOST_3_LICENSES=meeting,webinar
ZOOM_HOST_3_WEBINAR_CAPACITY=500
```

**B. Three hosts on three separate Zoom accounts** (each with its own App 1 + App 2):

```dotenv
LIVE_PROVIDER=zoom
ZOOM_HOST_1_USER=first-signup@example.com
ZOOM_HOST_1_LICENSES=meeting
ZOOM_HOST_1_ACCOUNT_ID=…           # account 1, App 1
ZOOM_HOST_1_CLIENT_ID=…
ZOOM_HOST_1_CLIENT_SECRET=…
ZOOM_HOST_1_WEBHOOK_SECRET_TOKEN=…
ZOOM_HOST_1_SDK_KEY=…              # account 1, App 2
ZOOM_HOST_1_SDK_SECRET=…
ZOOM_HOST_2_USER=second-signup@example.com
ZOOM_HOST_2_ACCOUNT_ID=…           # account 2 …
# … and the same six values for ZOOM_HOST_2_ and ZOOM_HOST_3_
ZOOM_HOST_3_LICENSES=meeting,webinar
ZOOM_HOST_3_WEBINAR_CAPACITY=500
```

You can mix the two: hosts without their own `_ACCOUNT_ID…` values use the shared `ZOOM_*` values. The three credential groups fall back separately:
- Server-to-Server: `ACCOUNT_ID`, `CLIENT_ID`, `CLIENT_SECRET`;
- Meeting SDK: `SDK_KEY`, `SDK_SECRET`;
- `WEBHOOK_SECRET_TOKEN`.

Other settings:

| Setting | Default | Meaning |
|---|---|---|
| `ZOOM_BOOKING_BUFFER_MIN` | `10` | Minutes kept free on a host after each class (overruns, changeover) |
| `ZOOM_HOST_<n>_MEETING_CAPACITY`, `_WEBINAR_CAPACITY` | empty (unknown) | A class whose seat limit is larger skips that host |
| `ZOOM_SDK_VERSION` | `6.10.5` | Meeting SDK for Web loaded by the classroom page |
| `ZOOM_HOST_USER` | | The older single-host setting, used only when no `ZOOM_HOST_<n>_USER` is set (meetings only) |
| `REDIS_URL` | empty | Shares Zoom access tokens and booking locks between API processes. **Set it in production if the API runs more than one process** (PM2 cluster or several servers) |

**Complete list of Zoom variables** (all in `apps/api/.env`; none in the web app):

| Variable | Required | Meaning |
|---|---|---|
| `LIVE_PROVIDER` | yes | `zoom` in production; `auto` (Zoom when configured, else the mock) or `mock` in development |
| `ZOOM_ACCOUNT_ID`, `ZOOM_CLIENT_ID`, `ZOOM_CLIENT_SECRET` | per account | App 1 (Server-to-Server OAuth): shared values, or per host as `ZOOM_HOST_<n>_ACCOUNT_ID` / `_CLIENT_ID` / `_CLIENT_SECRET` |
| `ZOOM_WEBHOOK_SECRET_TOKEN` | per account | App 1 → Feature → Secret Token; per host as `ZOOM_HOST_<n>_WEBHOOK_SECRET_TOKEN` |
| `ZOOM_SDK_KEY`, `ZOOM_SDK_SECRET` | per account | App 2 (Meeting SDK) Client ID / Secret; per host as `ZOOM_HOST_<n>_SDK_KEY` / `_SDK_SECRET` |
| `ZOOM_HOST_<n>_USER` | yes, n = 1…10 | Email or id of the Zoom user classes are created under (ideally used only by the LMS) |
| `ZOOM_HOST_<n>_LICENSES` | no (default `meeting`) | `meeting`, `webinar`, or `meeting,webinar` |
| `ZOOM_HOST_<n>_LABEL` | no | Name staff see, e.g. *Webinars* |
| `ZOOM_HOST_<n>_MEETING_CAPACITY`, `_WEBINAR_CAPACITY` | no | Seats; larger classes skip the host |
| `ZOOM_BOOKING_BUFFER_MIN` | no (10) | Gap kept after every class and after each of the client's own meetings |
| `ZOOM_SDK_VERSION` | no (6.10.5) | Meeting SDK for Web version |
| `ZOOM_HOST_USER` | no | Older single host, used only when no `ZOOM_HOST_<n>_USER` is set |
| `ZOOM_MOCK_HOSTS` | no (3) | Development stand-in hosts for the mock |
| `ZOOM_API_BASE_URL`, `ZOOM_OAUTH_URL` | no | Zoom's API and token URLs; change only for tests |
| `REDIS_URL` | recommended | Shared tokens and booking locks across API processes |

Then restart the API (`pm2 restart <api process>`, using the name from `pm2 list`) and apply the database migrations:

```bash
pnpm --filter @obgyn/api db:deploy     # live classes (20261130120000_live_classes), host booking (20261216120000_zoom_hosts), ownership record (20261217120000_zoom_ownership)
```

Nothing Zoom-related goes into the web app's environment.

### Redis (tokens and locks)

- **Access tokens:** each Zoom account has one Server-to-Server token (valid 1 hour). It is cached under `<CACHE_KEY_PREFIX>zoom:token:<hash of account + client id>` and renewed by one process when fewer than 5 minutes are left, or at once if Zoom answers 401. The other processes wait for the new token and reuse it.
- **Booking locks:** `zoom:host:<host key>` is held for at most 30 s while a class is being booked on that host.
- **Without Redis,** or while it is down, each process uses its own memory. That is correct for one API process. Bookings stay correct even across several processes, because the final save re-checks under a Postgres advisory lock.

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

## 6. Check that it works

**Configuration (admin):** while signed in as an admin, open `GET <PUBLIC_API_URL>/admin/live/zoom-hosts?check=true`. You can use Swagger (`/docs` → *admin live*) or the browser's network tab. It lists:
- each host's label, masked user, licences, and whether its credentials are complete;
- the last 4 characters of its account id, which tells shared and separate accounts apart;
- its upcoming bookings;
- whether Redis is in use.

With `check=true` it also asks Zoom about each host: *Licensed*, Webinars add-on and capacity. Any mismatch is listed under `problems`, for example *"Configured for webinars, but Zoom reports no Webinars licence on this user"*.

**Classes:**

1. **Schedule a meeting.** As an instructor: **Course → Live classes → Schedule class**, *Type: Meeting*. The class shows no "Development mock meeting" badge, and its row shows *Host: <label>*. In the Zoom web portal (that host user → *Meetings*) the meeting appears.
2. **Calendar check (read only).** Pick a time when a host user already has one of the client's own meetings in Zoom. The class is booked on another host, and the client's meeting is unchanged. In App 1 → logs you see only `GET` requests to that user's meetings and webinars.
3. **Overlap.** Schedule more classes at the same time: each gets a different host. Once every suitable host is busy, the form says *"Every Zoom host that can run this class is already booked at that time"*.
4. **Webinar.** Schedule one with *Type: Webinar*. It is booked on a webinar host and appears under that user's *Webinars* in Zoom.
5. **Reschedule** into a time when its host is busy: the class moves to another free host (the row's *Host* changes) and the old meeting disappears from Zoom. **Cancel** another class: it disappears from Zoom and its host is free again.
6. **Start.** Instructor: **Open classroom → Start class**. The meeting or webinar loads in the left panel with the instructor as host.
7. **Join** as a learner in another browser: **My learning → Live classes → Join live class → Join class**. In a webinar the learner sees and hears the host and has no camera or microphone buttons.
8. **Webhooks.** In App 1 → *Event Subscriptions* → *logs*, deliveries to `/zoom/webhook` return **200**. The instructor's **People** tab shows the learner as present.
9. **Live quiz.** Launch a quiz; the learner presses **Start Quiz**; the quiz opens in a new tab while the meeting keeps playing; after submitting, the learner is returned to the class.
10. **End class.** Zoom ends it for everyone. The attendance report shows join/leave times, minutes and percentage, and **Download CSV** works.
11. **Desktop app:** repeat steps 6–7 in the Electron app. The microphone and camera work in the classroom, and screen sharing shares the whole screen.
12. **Mobile app** (development build, see below): join as a learner. Zoom's meeting screen opens inside the app, and screenshots are blocked on Android.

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

- **Desktop (Electron):** the classroom is the same web page. The app grants camera and microphone, and screen sharing of the whole primary screen, **only** on `/:locale/live/*` pages of our own site. macOS builds carry camera and microphone entitlements (`apps/desktop/build/entitlements.mac.plist`). `setContentProtection(true)` keeps our window out of captures and screen shares.
- **Mobile (React Native):** uses `@zoom/meetingsdk-react-native` 7.2.5. Its native Zoom libraries come from Maven Central (Android) and CocoaPods (iOS), so no manual SDK download is needed.
  - The app is authorised with the join signature the API signs with the class's own account's SDK app.
  - The instructor who starts the class starts it as host with the ZAK; everyone else joins with `customerKey` = their user id.
  - The config plugin `apps/mobile/plugins/with-live-classes.js` raises Android `minSdkVersion` to 28, which the SDK requires, and sets FLAG_SECURE on **every** Android activity. Zoom's meeting screen is its own activity, which `expo-screen-capture` alone wouldn't cover (CLAUDE.md rule 4).
  - Debug builds only: the same plugin replaces the Zoom SDK's `networkSecurityConfig`, which otherwise blocks cleartext HTTP to Metro and the local API. Release builds keep Zoom's.
  - **Watermark over Zoom's screen (decision, 2026-12-21):** Zoom's meeting screen covers our React Native view, so the RN watermark under it can't be seen. The local Expo module `apps/mobile/modules/live-watermark` draws the same sliding watermark (name, `u:` user ref, `s:` session ref; moves every 7 s) natively over it for as long as the class is open: on Android over every `com.zipow.*` / `us.zoom.*` activity, on iOS in a touch-transparent window above everything. `NativeZoomSession` shows it on join and hides it on leave (CLAUDE.md rule 3). The iOS half has not yet been built on a Mac.
  - The schedule form's **Check link** button calls the same `zoom-link` endpoint as the web and fills in title, start time, duration and meeting/webinar format.
  - Build with `pnpm --filter @obgyn/mobile prebuild`, then `android` / `ios`, on a machine with Android Studio / Xcode.
  - iOS cannot block screenshots; there, as elsewhere in the app, the watermark and recording detection are the protection.

## Troubleshooting

| Message or symptom | Cause and fix |
|---|---|
| `ZOOM_NOT_CONFIGURED` | No host has complete credentials. Check the host's `_USER` and the six credential values (its own or the shared ones) |
| `ZOOM_NO_SUITABLE_HOST` | No host is licensed for the format (add `webinar` to `_LICENSES` after assigning the Webinars licence in Zoom), or the seat limit is larger than every host's capacity |
| `ZOOM_NO_HOST_FREE` | Every suitable host is booked at that time (including the buffer). Pick another time, add a host, or lower `ZOOM_BOOKING_BUFFER_MIN` |
| `ZOOM_HOST_MISSING` | The host a class was booked on was removed from `.env`. Put it back (same `_USER` and account) or cancel and reschedule the class |
| `ZOOM_AVAILABILITY_UNVERIFIED` | A suitable host's Zoom calendar couldn't be read, so it wasn't booked (nothing was created). The API log says why (`Not booking Zoom host2: its calendar could not be verified (Zoom answered 403)`): usually a missing `…:read:list_meetings:admin` / `…:read:list_webinars:admin` scope |
| `ZOOM_HOST_RECURRING_NO_TIME` | The host user has a recurring meeting (Zoom type 3) or webinar (type 6) with **no fixed time**. It can be started at any moment, so no slot on that user can be shown free and the LMS never books it. The admin check (`?check=true`) gives the counts. Fix: give it a fixed recurrence in Zoom, or delete it if the client no longer needs it (the client's decision), or use a Zoom user dedicated to the LMS |
| `ZOOM_NOT_OURS` | Zoom reports another host user or creation time for the class's meeting id, or the class has no ownership record. The LMS left Zoom unchanged. Cancel the class (it is cancelled in the LMS only) and schedule a new one |
| `ZOOM_MEETING_GONE` | The class's meeting was deleted in Zoom. Cancel the class and schedule a new one |
| `ZOOM_UNAVAILABLE` | Zoom refused the request. Check the API log line (`Zoom POST /users/... failed (400) on host3`): usually a missing scope, a user that isn't on that account, or no Webinars licence |
| Joins fail with "signature invalid" | App 2 is not on the same account as the host user, or the SDK key/secret belong to another account |
| Webhook validation fails | Set the account's secret token in `.env` and restart the API **before** pressing Validate |
