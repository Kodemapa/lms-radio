# 02 · Architecture

> The other `docs/` files that CLAUDE.md lists (PRD, content protection, data model, …)
> don't exist yet. This file records what has actually been built.

## Services

```
 Browser ──► apps/web (Next.js) ──BFF──► apps/api (NestJS) ──► PostgreSQL
   │            │  httpOnly cookies         │  Prisma            Redis (planned: cache, BullMQ)
   │            │                           ├─► S3 ap-south-1 / MinIO (media)
   │            │                           └─► services/ai (FastAPI, planned)
 Desktop (Electron) and Mobile (Expo) ──────┘
```

## Authentication

1. `POST /auth/otp/request` generates a 6-digit OTP and stores only its HMAC
   (5-minute default TTL, 5 attempts, 60-second resend cooldown, 5 requests per
   10 min per target). When `TWOFACTOR_API_KEY` is configured, SMS uses 2Factor.in's
   custom-OTP endpoint and the approved `TWOFACTOR_OTP_TEMPLATE`; verification and
   expiry remain local. Without a key, only development uses the console fallback.
   Email OTP is console-only in development; no real email provider is configured,
   and production fails closed.
2. `POST /auth/otp/verify` signs in an existing user and **binds the device** (at most
   `MAX_DEVICES_PER_USER`; 0 = no limit, the default; admins are never limited), creates a `Session` and returns:
   - an access JWT (15 min) with `sub`, `sid`, `role`
   - a refresh token `<sessionId>.<secret>`; only a SHA-256 of the secret is stored
3. Email/mobile + password is the default web sign-in; one-time-code sign-in remains
   an explicit secondary option. Passwords are scrypt-hashed. Existing users retain
   their role and are not recreated when local test passwords are configured.
4. Public sign-up requires a name, mobile, password and consent. The mobile OTP is
   verified before the account is created; email is optional and every public
   registration is explicitly assigned `LEARNER`.
5. Password reset and change re-verification use purpose-bound, single-use OTP
   challenges. Reset revokes every session; change keeps the current session and
   revokes the others. OTP expiry, guess limits and resend limits also apply.
6. `POST /auth/refresh` rotates the refresh token. It only works with the device id it
   was issued to. Replaying the previous token after a 10-second grace window revokes
   the session (theft detection).
7. `JwtAuthGuard` checks the JWT **and** that the session is live and the account is
   neither blocked nor deleted, so logout, device removal, blocking, and deletion take
   effect immediately.

On the web, tokens never reach page JavaScript: the BFF sets them as httpOnly,
`SameSite=Strict` cookies. Middleware refreshes them for signed-in site pages and
protected admin, instructor, account, and learning pages.

The sign-in BFF returns the API-issued user ID and role (not the tokens) so the browser can
scope its in-memory private GET cache to that identity. Private reads bypass the cache until
the signed-in scope is known; account or role changes clear cached answers and discard
in-flight responses. Logout clears the cache, and a different account signing in from
another tab forces a reload because authentication cookies are shared between tabs.
Learner pages remain server-rendered; Next's short-lived in-tab route cache is refreshed
after writes rather than replacing SSR with client-only data loading.
Dynamic server renders continue the middleware's W3C trace ID into API calls, so the page
response ID can be matched to API request and database-timing logs. Static public builds do
not read request headers just to create a trace.

## Protected media (CLAUDE.md rule 2)

```
player ─► GET /media/:id/url (JWT) ─► { url: /media/s/<token>, watermark }
player ─► GET /media/s/<token> ─► decrypt token, expiry ≤ 300 s, session live
                               ─► API streams the bytes from storage (Range supported)
```

The token is the grant (asset, session, expiry) sealed with AES-256-GCM under a key derived
from `MEDIA_SIGNING_SECRET`: a link shows no asset id, session, storage path or expiry, any
altered character invalidates it, and it stops working after 5 minutes or at logout. Video
segments (`/media/drm/<token>/…`) and public images (`/files/<id>`) are streamed the same way,
so browsers never receive a storage host, bucket, object key or storage signature. Files
are stored on the server itself (Garage S3 on 127.0.0.1 in production).

## Course authoring (Phase 1)

```
Instructor ─► POST /instructor/courses ─► DRAFT
           ─► details · chapters · lessons · pricing (PATCH/POST /instructor/...)
           ─► POST /instructor/uploads ─► signed PUT URL ─► browser uploads file
                                       ─► POST /instructor/uploads/:id/complete
           ─► POST /instructor/courses/:id/submit ─► IN_REVIEW
Admin      ─► POST /admin/courses/:id/publish ─► PUBLISHED (or /reject ─► DRAFT + note)
```

Submission is blocked until the shared checklist in `@obgyn/types` (`submissionProblems`)
passes: title, short description, category, thumbnail, at least one learning outcome, at
least one lesson, every video/PDF uploaded and de-identified, valid pricing, and **no text
about determining fetal sex** (PC-PNDT). The web editor runs the same checklist.

Learners become instructors by applying (`POST /instructor-applications`); an admin
approves the application, which sets their role to `FACULTY`.

## Admin section (ADM-1–ADM-7, CMS-1/3/4/5)

The web admin area has its own layout and admin-only route check under `/admin`. Course
review and instructor-application pages live there; their previous instructor URLs redirect
to the admin routes. The instructor sidebar links to the admin area.

User management provides URL-backed search, filters, sorting and pagination; the list masks
email and phone numbers. Admins can inspect a user's profile, enrolments, devices and recent
activity, and block/unblock, change roles, or soft-delete with a required reason. Mutations
are audit-logged and revoke sessions where needed. Admin self-management and removing the
last active admin are prevented.

The admin tools also provide:

- category CRUD, two-level parent/sub-category relationships and keyboard-accessible ordering;
- dashboard totals, 30-day enrolment/sign-up charts and links to pending application, course,
  review-moderation and DRM queues (commerce totals are not available before checkout exists);
- streamed CSV exports for courses, enrolments, instructors, quiz attempts and imaging attempts,
  with contact details masked by default and each export audit-logged;
- audit filtering, keyset paging and CSV export;
- reported/hidden review moderation and video DRM status/retry/re-package actions;
- admin-defined instructor application fields, client/server answer validation, PC-PNDT screening
  and reviewer display of saved answers;
- CMS page and FAQ editors, published public pages/FAQ, English fallback, legal footer links,
  and non-secret SEO/contact settings used by page metadata and the footer;
- a public contact form (`/contact` → BFF `/api/contact` → `POST /content/contact`, consent
  required, honeypot, 5/min per IP) feeding the admin inbox at `/admin/messages`;
- SEO: Open Graph/Twitter image and a search-indexing switch in Site settings, `app/robots.ts`
  and `app/sitemap.ts` (base URL from `NEXT_PUBLIC_WEB_URL`);
- a language editor at `/admin/languages`: `MessageOverride` rows are fetched by
  `i18n/request.ts` (60 s cache) and merged over `messages/*.json` with
  `applyMessageOverrides`, which drops unknown keys and edits that change ICU arguments.

The schema changes are in three migrations in `apps/api/prisma/migrations/`:
`20261116150000_admin_user_management`, `20261116160000_admin_content_and_fields` and
`20261116170000_admin_contact_and_overrides`.

If the API is unreachable, public settings and text overrides fall back to defaults, so
the site keeps rendering. Home-page CMS sections (content schema not agreed), mail/push
settings and auto-translate (providers not chosen, rule 10) remain unimplemented.

## Learning area (Phase 2)

- **Player** (`/learn/:slug/:lessonId`): outline with per-lesson progress, resume point and
  sequential locks (`GET /learn/courses/:slug`); lesson detail with prev/next
  (`GET /learn/lessons/:id`). Videos save their position about every 15 s and complete
  automatically at 90% watched; PDFs, simulators and live classes are marked complete by hand.
- **Quizzes** are marked on the server. Correct answers are never sent before an attempt; a
  question counts only if exactly the correct options are picked. Passing completes the lesson.
- **Assignments**: one live submission per learner (resubmitting replaces it). Submitting
  completes the lesson; if the instructor requests changes, the lesson is reopened.
- **Certificates** are issued once every lesson is complete (skipped lessons count). The
  public page `/certificates/:serial` is both the printable certificate and its verification link.
- **Learner uploads** (`POST /uploads`) are images/PDFs up to 20 MB, always private and
  always need the de-identification confirmation. Only instructor-uploaded images are public.

## Progress reports

`ReportsService` (`apps/api/src/reports/`) builds one learner's report for one course; the
learner (`GET /learn/courses/:slug/report`, page `/account/learning/:slug`) and the course team
(`GET /instructor/courses/:id/students/:userId/report`, linked from the Students tab) see the
same numbers:

- **Where they are:** last lesson visited, next unfinished lesson, lessons done.
- **Per lesson:** status, times opened (`LessonProgress.views`), video watch time
  (`watchedSec`, forward playback capped by real time) and furthest point (`furthestSec`),
  in-video question tries (`CheckpointAnswer.attempts`), quiz / DICOM attempt history,
  assignment status.
- **Per topic:** `topicMastery()` in `@obgyn/types` groups each quiz's latest attempt, in-video
  questions (right first try) and the latest entrance test by topic; thresholds in `MASTERY`.

## Calculators and learners' working (DICOM cases)

- **Lesson resources** (`Lesson.resources`, `ResourceLinkSchema`): https links such as online
  calculators. The player lists them and opens one in a sandboxed iframe panel beside the lesson
  (`components/player/resources.tsx`), with a new-tab fallback. A DICOM report field can name
  its calculator (`ReportFieldKey.resourceId`) to show a "Calculate with …" button.
- **Working** (`ImagingAttempt.explanation`, `workingAssetIds`): per case Off / Optional /
  Required (`CaseKey.working`). Files are the learner's own IMAGE/PDF uploads, readable by the
  learner and course staff through signed URLs (`AccessService.assertAssetAccess`). Graders
  verify or return it (`PUT /instructor/imaging-attempts/:id/working`) from the Reports tab.

## In-video questions

Video lessons can have questions pinned to a time (`QuizQuestion.atSec`). The player pauses
at the first unanswered one and won't seek past it; only an exactly-correct answer unlocks
the next part. The server enforces the same rule (`unlockedUntilSec` in `@obgyn/types`): saved
positions are clamped to the lock point and the lesson can't be completed until every
question is passed. Wrong answers never reveal the solution. Instructors add them from
**Curriculum → In-video questions** on any video lesson.

## Question bank, entrance test, certificate design

- **Question topics** (`QuestionTopic`, per course, ordered): bank questions, quiz questions and
  in-video questions each point to one (`topicId`). Topics are created, renamed, reordered and
  deleted in the bank's side panel (`/instructor/courses/:id/topics`); deleting one keeps its
  questions under "No topic". Imports create missing topics by name. Topics drive the
  strengths / weaknesses in progress reports.
- **Question bank** (`BankQuestion`, per course): instructors import many questions at once
  (`parseQuestionBank` in `@obgyn/types` accepts `*`/`-` markers or `a) b) … Answer: b`, with
  `# Topic` headers; or a CSV / Excel file), add single questions, and move or delete selected
  questions in bulk (`POST …/bank/bulk`). Then they pick them into quizzes or in-video questions. Picking **copies** the
  question (`QuizQuestion.bankQuestionId` remembers the source), so editing the bank never
  silently changes a live quiz.
- **Entrance test**: when enabled, each attempt draws `entranceQuestionCount` random bank
  questions (optionally from one topic) and shuffles their options. The drawn paper is stored
  on `EntranceAttempt`, so marking uses exactly what the learner saw, and an unfinished attempt
  resumes instead of re-drawing. Passing enrols the learner (free courses); enrolment and
  auto-enrolment are refused until then. Staff skip it.
- **Certificate design** (`CertificateTemplate`): heading, wording with `{learnerName}`,
  `{courseTitle}`, `{issuedDate}`, `{serial}`, issuer, logo, up to 3 signatories, accent colour.
  The same `CertificateView` component renders the instructor's live preview and the public
  certificate.

## Live classes (Zoom inside the LMS)

Module `apps/api/src/live/`; web `apps/web/src/components/live/`, routes `/:locale/live/:id`
(classroom) and `/:locale/live/:id/quiz/:launchId` (quiz tab). Zoom setup: `docs/ZOOM-SETUP.md`.

```
Instructor ─► Course → Live classes ─► POST /instructor/courses/:id/live-classes ─► book a free, licensed
                                       (learners: bell + email)   Zoom host (Redis lock + Postgres advisory lock)
                                                                   ─► Zoom: create meeting or webinar on that
                                                                      host's account (S2S OAuth, token in Redis)
Classroom  ─► GET  /learn/live-classes/:id          role, watermark
           ─► POST /instructor/live-classes/:id/start ─► LIVE (learners notified)
           ─► POST /learn/live-classes/:id/join     ─► SDK signature (+ ZAK for the host), customerKey = user id
           ─► GET  /learn/live-classes/:id/state?since=v&wait=25000   long poll: status, Q&A, running quiz
           ─► POST …/heartbeat (20 s, classroom tab only)   ─┐
Zoom       ─► POST /zoom/webhook (signed by any account's app)  meeting.* / webinar.* joined/left ─┴► LiveAttendanceSegment ─► LiveAttendance
Quiz       ─► POST /instructor/live-classes/:id/quiz-launches ─► learners: Start Quiz ─► new tab
           ─► POST /learn/quiz-launches/:id/submit ─► QuizAttempt (liveQuizLaunchId) ─► tab closes, back to class
End        ─► POST /instructor/live-classes/:id/end ─► Zoom: end meeting; attendance settled; lesson completed
```

- **Data:** `LiveClass` (course, optional `LIVE_CLASS` curriculum lesson, Zoom meeting id/passcode,
  status, change `version`), `LiveQuestion`, `LiveAttendanceSegment` (ZOOM or HEARTBEAT),
  `LiveAttendance` (summary), `LiveQuizLaunch`; `QuizAttempt.liveQuizLaunchId` (one per learner
  per launch). Migration `20261130120000_live_classes`.
- **Zoom hosts and accounts:** up to 10 hosts (`ZOOM_HOST_<n>_USER`, licences `meeting` /
  `webinar`, optional capacities), each on the shared Zoom account or its own (own
  Server-to-Server app, Meeting SDK app and webhook secret). Scheduling books the first suitable
  host that is free for the class time plus `ZOOM_BOOKING_BUFFER_MIN` (`ZoomHostBooking`, one per
  class; meetings prefer meeting-only hosts, webinars the smallest webinar licence that fits the
  seat limit). The host's Redis lock (`src/live/zoom-coordination.ts`) serialises requests, and
  the save re-checks inside a transaction holding `pg_advisory_xact_lock` on the host, so two API
  processes can never double-book even without Redis. Rescheduling keeps the host if it's free,
  otherwise recreates the meeting on another free host; cancelling or ending releases the
  booking. Each account's OAuth token is cached in Redis (memory without `REDIS_URL`), renewed
  5 minutes before expiry by one process under a lock. Joins are signed with the class's own
  account's SDK app. Admin diagnostics: `GET /admin/live/zoom-hosts?check=true`. Migration
  `20261216120000_zoom_hosts`.
- **Meetings and webinars:** `LiveClass.format` (`MEETING` | `WEBINAR`, fixed at scheduling).
  Webinars use Zoom's `/webinars` endpoints and `webinar.*` webhooks; attendees watch and listen
  (no camera/microphone) and use the LMS Q&A. The Web SDK requires an email for webinar joins, so
  attendees get a stand-in address (`learner-<id>@<APP_URL domain>`); their real email is never
  sent to Zoom.
- **Apps:** web (Meeting SDK for Web, component view); desktop (the same page; Electron grants
  camera, microphone and screen share only on `/:locale/live/*` pages); mobile (Zoom Meeting SDK
  for React Native in Zoom's native meeting screen; `plugins/with-live-classes.js` raises Android
  minSdk to 28 and sets FLAG_SECURE on every activity, including Zoom's).
- **Who:** course staff (`CoursePermissions`): `edit` schedules, starts, ends and launches quizzes;
  `grade` answers and hides questions; `view` reads attendance. Learners must be enrolled in the
  published course. Only the staff member who pressed Start joins Zoom as host.
- **Real time:** the classroom long-polls `state`; `LiveBus` (in memory) wakes waiting polls on a
  change, and each poll also re-reads `LiveClass.version` every 3 s, so several API processes
  still deliver changes (within 3 s). Live writes are background writes in `client-fetch`, so
  they never refresh pages (or the meeting).
- **Live quiz:** reuses the course's QUIZ lessons and questions (exam-mode quizzes are refused).
  Answers are hidden from everyone until the quiz closes; submissions are accepted until the
  timer + 30 s (auto-submit at 0:00); passing completes the quiz lesson as usual. The quiz tab is
  opened with `window.open` (named per launch, not `noopener`); after submitting it messages the
  classroom (BroadcastChannel), focuses `window.opener` and closes itself; **Return to Live
  Class** does the same by hand.
- **Attendance:** union of Zoom and heartbeat segments within the class window
  (`attendedSeconds` in `@obgyn/types`); `%` of the class length. Learner reports show it per
  `LIVE_CLASS` lesson (`LessonReport.live`); staff export it as CSV.
- **Protection:** the moving watermark covers the meeting and the quiz; Q&A text and class
  titles go through the PC-PNDT screen (`findFetalSexDeterminationText`); `Permissions-Policy`
  allows camera, microphone and screen sharing only under `/:locale/live/*`.
- **Registration (LMS-13):** per class, `LiveClass.registrationMode`:
  - `OFF` (default): every enrolled learner may join, as before.
  - `ENROLLED`: enrolled learners fill in the class's form first; only registrants may join.
  - `OPEN`: anyone signed in may register, without enrolling (e.g. a public webinar). Open
    classes are listed on the course page (`GET /courses/:slug/live-classes`, public) and can be
    shared with `/:locale/live/:id/register`.

  The form has up to 10 instructor questions (`registrationFields`, same field types and
  `validateApplicationAnswers` as the instructor application, PC-PNDT-screened), an optional seat
  limit and deadline (default: when the class ends). Rules in `registrationBlock()` (`@obgyn/types`).
  Registering locks the `LiveClass` row (`SELECT … FOR UPDATE`) so the last seat can't be taken
  twice. `asMember` returns 403 `REGISTRATION_REQUIRED`, which sends the classroom to the form.
  With registration on, a new class is announced to enrolled learners (so they can register);
  later changes go to registrants only. Staff see registrants with masked emails
  (`GET /instructor/live-classes/:id/registrations`, CSV at `…/registrations/export`).
  Learners cancel until the class starts. Data: `LiveRegistration`, migration
  `20261202120000_live_class_registration`.

## Payments (LMS-20)

Module `apps/api/src/payments/`; Razorpay Checkout in `apps/web/src/lib/razorpay.ts` and the
course page's enrol panel; learners' list at `/:locale/account/payments`.

```
Buy now ─► POST /courses/:slug/checkout ─► price = discount ?? price (server) ─► Razorpay order ─► Payment(CREATED)
Razorpay Checkout (Razorpay's window: UPI / card / net banking) ─► handler { order_id, payment_id, signature }
Page    ─► POST /payments/verify ─► HMAC(order|payment) ─┐
Razorpay ─► POST /payments/razorpay/webhook (HMAC of raw body) ─┴► fetch payment: order, amount, currency match;
           capture if "authorized" ─► CREATED→PAID (conditional, once) ─► Enrollment ─► receipt email
```

- Off until `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` are set; paid courses then keep "payment
  coming soon". No SDK: four REST calls in `RazorpayClient`; the secret stays API-side.
- A learner who closes the window reuses their open order (same price, within 24 h). A failed
  attempt records `failureReason` and leaves the order open for a retry.
- Payments are kept when a user or course would be deleted (`ON DELETE RESTRICT`).
- Receipts are payment receipts, not GST tax invoices (COM-2).
- **Free → paid:** each `Enrollment` records its `source` (FREE / PAID). On a paid course only PAID
  enrolments give access (`ACTIVE_ENROLLMENT` in `common/enrollment.ts`, used by `AccessService`, live
  classes and exams). Switching a course to paid notifies FREE learners (bell `COURSE_NOW_PAID` +
  email); lessons return 403 `PAYMENT_REQUIRED` and the course page offers Buy now. Admin counts and
  exports still count every enrolment.

## Decisions log

| Date       | Decision                                                                                                                                                                                                                                                                                   | Why                                                                                                                                                                                                                                 |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2026-11-15 | Pinned stable majors: Next 15.5, NestJS 11, Prisma 6, TypeScript 5.9, Zod 3, Expo SDK 54, Electron 38                                                                                                                                                                                      | Newer majors (TS 7, Prisma 7/8, Nest 12, Zod 4) are too recent to trust their tooling together; upgrade one at a time                                                                                                               |
| 2026-11-15 | Web uses a BFF with httpOnly cookies, not tokens in browser storage                                                                                                                                                                                                                        | XSS can't steal tokens                                                                                                                                                                                                              |
| 2026-12-16 | Media links are opaque AES-GCM tokens and the API streams the bytes (no redirect to storage) | Shared links must not expose ids or storage paths; storage is on the same server, so streaming costs little |
| 2026-11-15 | (Superseded 2026-12-16) Media served through an API gateway that redirects to 60-second storage URLs                                                                                                                                                                                                               | Lets URLs be bound to a session (S3 presigning can't do that alone)                                                                                                                                                                 |
| 2026-11-15 | Progressive MP4 for now; Shaka Player + multi-DRM later                                                                                                                                                                                                                                    | DRM licence provider not chosen (paid service, rule 10)                                                                                                                                                                             |
| 2026-11-15 | SMS uses configured 2Factor.in delivery; email OTP remains console-only in development and production fails closed                                                                                                                                                                         | No real email delivery provider has been selected or approved                                                                                                                                                                       |
| 2026-11-17 | Public sign-up verifies a required mobile OTP, accepts an optional email, and always assigns Learner                                                                                                                                                                                       | Supports users without email and prevents public privilege assignment                                                                                                                                                               |
| 2026-11-15 | Enrolment is free for now (`POST /courses/:slug/enroll`)                                                                                                                                                                                                                                   | Payments not specified yet                                                                                                                                                                                                          |
| 2026-11-15 | Legacy Laravel/Next.js folders are git-ignored and untouched                                                                                                                                                                                                                               | They contain production secrets; used as reference only                                                                                                                                                                             |
| 2026-11-15 | Bundle ids and app ids are placeholders (`com.example.obgynelms`)                                                                                                                                                                                                                          | Real ids depend on the publishing organisation                                                                                                                                                                                      |
| 2026-11-15 | Web UI ported from the previous lmsweb site (palette, header/footer, course cards, course page, instructor dashboard) and rebuilt on NestJS                                                                                                                                                | User chose "port UI, rebuild on NestJS" over reusing Laravel                                                                                                                                                                        |
| 2026-11-15 | Phased delivery: 1) look + public pages + course creation, 2) student learning area, 3) cart & payments, 4) live classes & help desk                                                                                                                                                       | Each phase is usable on its own                                                                                                                                                                                                     |
| 2026-11-15 | YouTube lessons from the old course builder are **not** supported                                                                                                                                                                                                                          | YouTube can't do signed URLs or watermarking (CLAUDE.md rules 2–3)                                                                                                                                                                  |
| 2026-11-15 | Instructors can edit PUBLISHED courses directly (audited); IN_REVIEW is locked until withdrawn                                                                                                                                                                                             | Matches the old site; a review step for edits to live clinical content should be added once docs/09-COMPLIANCE.md defines it                                                                                                        |
| 2026-11-15 | Uploading a video or PDF requires the uploader to confirm it is de-identified                                                                                                                                                                                                              | CLAUDE.md rule 6; server-side DICOM/metadata scrubbing still to come                                                                                                                                                                |
| 2026-11-15 | `STORAGE_DRIVER=local` stores uploads on disk in development; production must use `s3` (enforced at startup)                                                                                                                                                                               | Development works without MinIO/Docker                                                                                                                                                                                              |
| 2026-11-15 | Quizzes and assignments in the curriculum moved to Phase 2                                                                                                                                                                                                                                 | They need learner attempts and grading, which belong with the learning area                                                                                                                                                         |
| 2026-11-15 | Paid courses return 402 on enrol until checkout exists                                                                                                                                                                                                                                     | Phase 3 (cart & payments)                                                                                                                                                                                                           |
| 2026-11-15 | Rich-text course descriptions are plain text for now                                                                                                                                                                                                                                       | Avoids pulling in an editor before the content model is agreed                                                                                                                                                                      |
| 2026-11-15 | Preview visitors can open the player; non-preview lessons show as locked                                                                                                                                                                                                                   | Lets free previews work in the same player without enrolling                                                                                                                                                                        |
| 2026-11-15 | Quiz pass mark defaults to 60% when the instructor leaves it empty                                                                                                                                                                                                                         | Matches the old builder's default                                                                                                                                                                                                   |
| 2026-11-15 | An assignment counts as complete on submission, and reopens if changes are requested                                                                                                                                                                                                       | Learners aren't blocked waiting for review; rejections still have to be redone                                                                                                                                                      |
| 2026-11-15 | Certificates are printable web pages (browser "Save as PDF"), not server-generated PDFs                                                                                                                                                                                                    | No PDF dependency; the page doubles as public verification                                                                                                                                                                          |
| 2026-11-15 | Courses with a certificate fee return 402 when claiming, until checkout exists                                                                                                                                                                                                             | Phase 3 (payments)                                                                                                                                                                                                                  |
| 2026-11-15 | Account deletion erases personal fields, reviews and wishlist, and revokes all sessions/devices; progress stays, anonymised                                                                                                                                                                | DPDP Act right to erasure while keeping course statistics correct. Instructors with live courses are blocked until courses are handed over                                                                                          |
| 2026-11-15 | PDFs are shown in the browser's viewer under the watermark for now                                                                                                                                                                                                                         | TODO: render with pdf.js to canvas so the browser's download button is never exposed                                                                                                                                                |
| 2026-11-15 | Course discussion (Q&A) moves to Phase 4 with the help desk                                                                                                                                                                                                                                | Same moderation and reporting needs                                                                                                                                                                                                 |
| 2026-11-17 | SMS OTP uses 2Factor.in when `TWOFACTOR_API_KEY` and an approved template are configured; code generation, hashing, expiry and verification remain local                                                                                                                                   | Reuses the existing OTP security flow and the custom-OTP API; the key stays API-side and provider responses are not logged                                                                                                          |
| 2026-11-15 | Demo catalogue replaced by the Certificate Course in Fetal Medicine (GIFS brochure): 10 modules, 120 classes, an MCQ test and a scan-image submission per module                                                                                                                           | Requested by the user                                                                                                                                                                                                               |
| 2026-11-15 | Test videos are openly licensed Wikimedia Commons clips (DW "The Placenta", CC BY-SA 4.0; CDC "Prenatal Radiation Exposure", public domain) played through our protected player, not YouTube embeds                                                                                        | YouTube can't do signed URLs or watermarking, and the "can't skip past an unanswered question" lock only holds on a player we control. Download with `apps/api/prisma/fetch-sample-media.sh`                                        |
| 2026-12-02 | A course that switches from free to paid stops giving access to learners who joined it free (`Enrollment.source` FREE/PAID, shared `ACTIVE_ENROLLMENT` filter); they're notified, keep their progress and certificates, and regain access by buying it or if the course becomes free again | Requested by the client: paid courses must be paid for by everyone. Nothing is deleted, so the change is reversible |
| 2026-12-02 | Course payments use Razorpay (direct "Buy now", no cart yet); enrolment only after the API verifies the payment with Razorpay, and fulfilment is idempotent across the page and the webhook | Client chose Razorpay (CLAUDE.md rule 10). Verifying with the gateway, not the browser, means a tampered page can't enrol anyone; the webhook covers learners who close the tab |
| 2026-12-02 | Live-class registration is a per-class setting (Off / enrolled learners / anyone signed in); open classes admit people who aren't enrolled, and staff see registrants' emails masked | Client asked for registration forms (LMS-13) and chose a per-class choice. Masking matches the Students tab (DPDP minimisation); instructors who need contact details add a question |
| 2026-12-02 | Staff CSV exports use `…/export` routes (attendance: `…/attendance/export`, `…/attendance.csv` kept for API clients) | The web API proxy only passes plain path segments, so `attendance.csv` returned 404 from the site |
| 2026-11-15 | In-video question locks are enforced on the client (no seeking) and the server (position clamp, completion refused); bytes past the lock aren't withheld                                                                                                                                   | Progressive video can't be cut by time. HLS segment gating can come with the DRM work                                                                                                                                               |
| 2026-11-15 | The fetal medicine course is free for now                                                                                                                                                                                                                                                  | So it can be tested end to end before checkout (Phase 3)                                                                                                                                                                            |
| 2026-11-15 | Bank questions are copied into quizzes, not linked                                                                                                                                                                                                                                         | A published quiz must not change because someone edited the bank                                                                                                                                                                    |
| 2026-11-15 | Entrance and bank payloads are validated with the shared zod schemas on the API (not class-validator)                                                                                                                                                                                      | Nested arrays of options; one schema for the import preview and the server                                                                                                                                                          |
| 2026-11-15 | The fetal medicine course has an entrance test (5 random questions from a 15-question pool, 60% to pass, 3 attempts)                                                                                                                                                                       | Brochure: "Selection by online MCQ-based entrance exam"                                                                                                                                                                             |
| 2026-11-16 | Question topics are records (`QuestionTopic`), not free text. Bank questions, quiz questions and in-video questions each point to one; questions copied from the bank keep its topic. Deleting a topic keeps its questions, which become "No topic". Imports create missing topics by name | Free text couldn't be renamed or reordered safely, and quiz questions had no topic, so reports couldn't group answers by topic                                                                                                      |
| 2026-11-16 | Topic strength: ≥ 80% Strong, 60–79% Developing, < 60% Needs work, fewer than 3 answers "Not enough data" (`MASTERY` in `packages/types/src/progress.ts`)                                                                                                                                  | Teaching thresholds, not clinical content. Could become a per-course setting later                                                                                                                                                  |
| 2026-11-16 | Answers counted per topic: each quiz's latest attempt, in-video questions right on the first try, and the latest entrance test                                                                                                                                                             | The latest attempt shows current knowledge. In-video questions can be retried until right, so only the first try shows what the learner knew                                                                                        |
| 2026-11-16 | Video watch time (`LessonProgress.watchedSec`) only adds forward playback, capped at the real time between progress reports plus 5 s; `views` counts lesson opens                                                                                                                          | Skipping ahead must not count as watching. Uses existing progress reports, so no extra requests                                                                                                                                     |
| 2026-11-16 | Learners and the course team see the same progress report (`/learn/courses/:slug/report`, `/instructor/courses/:id/students/:userId/report`)                                                                                                                                               | One source of truth; what the instructor discusses with the student is exactly what the student sees                                                                                                                                |
| 2026-11-16 | Lessons have resource links (`Lesson.resources`, https only), e.g. FMF / perinatology.com calculators. Each opens in a sandboxed iframe panel beside the lesson (no referrer, no access to our page), with a "New tab" fallback; a DICOM report field can name the calculator to use       | Learners calculate without leaving the case. We don't copy third-party calculators: their formulas are clinical content we'd have to version and review (CLAUDE.md rule 5). Building our own reviewed calculators is a later option |
| 2026-11-16 | DICOM attempts can carry the learner's working (explanation + up to 6 photos/PDFs of their own uploads), per-case Off / Optional / Required. Course graders mark it Verified or Returned (feedback required); this doesn't change the auto score                                           | The score checks the final value within the tolerance ("buffer"); the working check confirms the method. Files are served only through signed URLs to the learner and course staff                                                  |
| 2026-11-16 | `DEV_UNLOCK_LESSONS=true` turns off sequential lesson locks (`AccessService.lockedLessonIds` returns none). Off by default, set in local `.env`; refused at start-up in production and ignored there anyway. In-video question gates stay on                                               | Lets the team review later lessons without finishing earlier ones. An explicit switch, not `NODE_ENV`, so the unit/e2e tests (and anyone testing locks locally) keep the real behaviour                                             |
| 2026-11-18 | Outgoing email through Zoho ZeptoMail over SMTP (nodemailer, port 465 implicit TLS), with this app's own Mail Agent. One `MailService`; sends never throw; with `SMTP_HOST` unset email is off and every send returns false. Emails carry no staff notes or clinical text and are English only for now | Requested and approved by the product owner (paid service, CLAUDE.md rule 10). Port 587 is blocked outbound on the production VPS. Keeping notes out of mailboxes limits personal and clinical data in email; Hindi templates can follow |
| 2026-11-23 | No device limit by default: `MAX_DEVICES_PER_USER=0` means unlimited (any positive number re-enables a per-account cap for learners and instructors). Admins are never capped. Devices are still recorded, listed in Account → Devices & security, and removable (which signs that device out) | Requested by the product owner: users were locked out after signing in on a third device. Kept as a setting so sharing paid accounts can be capped later without a code change |
| 2026-11-24 | API response cache (`apps/api/src/cache`): opt-in `@CachedPublic` / `@CachedForUser` on read endpoints; Redis when `REDIS_URL` is set, in-memory otherwise. User-scope keys contain the user ID; invalidation by version counters (own write → that user; admin/faculty write → everyone; notification → recipient); TTL 30–300 s bounds anything else. Never used on signed-URL, media, auth or export endpoints; browsers get `no-store` | Faster pages without one user ever seeing another's data. Version bumps avoid key scans; Redis was already in the stack (no new paid service) |
| 2026-11-24 | Structured logs (`AppLogger`, JSON in production) with trace ID + user ID on every line, one access-log line per request, and OpenTelemetry traces (HTTP, Express, Nest, Prisma, ioredis) exported over OTLP when `OTEL_EXPORTER_OTLP_ENDPOINT` is set. Query strings and media tokens are never logged; no names, emails or IPs in logs | Debug one request across logs and traces (`X-Trace-Id` header). Open-source backends only (Jaeger locally); DPDP: logs carry pseudonymous IDs only |
| 2026-11-26 | Cache hardening for deployment: user-scope keys also contain the role; Redis commands time out after `CACHE_REDIS_COMMAND_TIMEOUT_MS` (500 ms) and count as a miss; a startup warning when several API processes (PM2 cluster) run without `REDIS_URL`. The web session check falls back to `/users/me` when the API has no `/auth/session` yet | A stalled Redis must not slow the site; per-process caches don't share invalidations; the web app deploys automatically while the API is updated by hand, so the web must work against the previous API |
| 2026-11-24 | Global loader is an isometric cube-solving animation (pure SVG + CSS, `components/layout/page-loader.tsx`), centred, theme-coloured, static for reduced motion | Requested by the product owner; CSS-only so it animates before JavaScript loads |
| 2026-11-24 | Proctored exams: a QUIZ lesson can be a timed exam (`Lesson.examMode`, open/close window, minutes, optional live camera). One `ExamSession` per learner with a fixed `endsAt`; questions are sent only while it runs; results show the score only. The learner's camera streams **browser to browser over WebRTC** to every proctor watching (`/instructor/exams/:lessonId`); the API only relays one offer and one answer per viewer (in-memory `SignalHub`, single API process). Tab switches, leaving full screen, copy/paste and camera off are stored as `ProctorEvent`s; proctors can warn or end a sitting. Video is never recorded or stored. STUN/TURN via `PROCTOR_ICE_SERVERS`. The site's `Permissions-Policy` allows the camera only on `/:locale/learn/*` | Requested by the product owner: continuous live monitoring without a meeting to join or a third-party service. Peer-to-peer keeps video off our server (no media server, no recording to protect under DPDP); the learner consents on the exam page. Limits: a proctor's browser receives one stream per learner (fine for a class of ~25–30 per proctor), strict firewalls need a TURN server, and with several API instances `SignalHub` must move to Redis |
| 2026-11-24 | Proctoring, part 2 (from the `@timadey/proctor` engine and the proctored-assessment screen designs): **AI checks in the learner's browser** with MediaPipe Tasks Vision (face landmarker: face count + head pose; EfficientDet-Lite0: phone/book; Web Audio RMS: voices; `screen.isExtended`: second screen). Runtime served from `node_modules` by `/api/proctor-ai/*`, models self-hosted in `public/proctor-ai`. Alerts are `ProctorEvent`s with an optional evidence JPEG (`snapshotKey`). Per-exam `examAiMonitoring`, `examAutoWarn` (serious alerts become warnings, 60 s cooldown per kind) and `examMaxWarnings` (limit ends the sitting). Pre-exam system check (camera, face, mic, display, browser, connection). Learners can dispute a warning; proctors can message one or all learners (non-blocking `NOTICE`). Integrity score = 100 − penalty per alert (`INTEGRITY_PENALTY` in `@obgyn/types`), shown with a proctor review (`ExamReviewStatus` CLEARED/FLAGGED + note) to both sides | Free, on-device analysis keeps camera images and sound on the learner's device (DPDP-friendly) and needs no paid service. Snapshots only on an alert, never periodic. The score is a guide for the human review, never an automatic penalty. Deferred: photo-ID verification (stores government ID images; needs a retention policy and consent text) and screen/webcam recordings (storage cost) |
| 2026-11-26 | **No downloads of course content, for anyone.** The briefly added opt-in PDF download (`Lesson.allowDownload`, stamped copies) was removed the same day (column dropped in `20261126120000_remove_lesson_download`). PDFs are only rendered page by page to canvas in the protected viewer (signed ≤5-min URL, moving watermark, capture shield); videos play only in the protected player (`nodownload`). The viewer keeps zoom 50–300 %, fit width, double-click / pinch zoom and full screen of the protected surface | Product owner's decision: learners and staff must not be able to download videos, PDFs or other course content. Staff data exports (admin CSV exports, student lists, the question-bank template) are not course content and stay |
| 2026-11-30 | **Live classes on Zoom inside the LMS.** Zoom Meeting SDK for Web (component view) loaded from Zoom's CDN at a pinned version (`ZOOM_SDK_VERSION`); meetings via a Server-to-Server OAuth app under one licensed host user (`ZOOM_HOST_USER`); attendance from signed Zoom webhooks plus a classroom heartbeat. Without credentials, development uses a mock meeting (`LIVE_PROVIDER=auto`); production refuses the mock | Requested by the product owner (paid service approved with the request). The npm SDK pins React 18.3.1 exactly and the app runs React 19, so its UMD build keeps its own React on `window`. One host user is the simplest licence; classes can't overlap until instructors are mapped to their own Zoom users |
| 2026-11-30 | Classroom updates by **long poll** (25 s) with an in-process wake-up and a 3 s version re-check, not WebSockets/SSE | Works through the existing buffering BFF, the 15-minute access-token refresh, and several API processes, with no new infrastructure. Same approach as exam proctoring. Redis pub/sub can replace the in-process wake-up later |
| 2026-11-30 | Live quizzes reuse QUIZ lessons; Start Quiz opens a **new tab**; one submission per learner per launch; answers revealed only after the quiz closes | Keeps one quiz model and its reports; a new tab never disturbs the meeting; hiding answers stops sharing while classmates still answer |
| 2026-11-30 | `LIVE_CLASS` is now an authorable lesson kind (a placeholder in the outline); attending ≥ the class's completion % (default 75) completes it when the class ends | Ties live classes into course progress and certificates without a separate completion rule |
| 2026-11-30 | Screen sharing (`display-capture=(self)`) is allowed only on `/:locale/live/*` | Instructors present slides in class; everywhere else our origin still can't start screen capture |
| 2026-11-30 | The PC-PNDT text screen also catches "sex/gender of the fetus/baby" | Found while testing live Q&A: questions are phrased that way. Applies to course text too, consistent with the existing "fetal sex" rule |
| 2026-11-30 | Zoom cloud recording off | Recordings would bypass DRM, watermarking and PC-PNDT review; if wanted, import them as DRM video lessons |
| 2026-12-14 | **Bulk course import from Excel** (`POST /instructor/courses/import`, Instructor → Courses → Import from Excel, also on Admin → Course review). Workbook sheets Courses / Curriculum / Questions; empty template at `apps/web/public/templates/course-import-template.xlsx` plus a filled-in `course-import-example.xlsx` (both built by `scripts/course-import-template.py`). The browser parses it (`parseCourseWorkbook` in `@obgyn/types`), the API re-validates with the same zod schema (built from the editor's own schemas) and runs a dry run (`?dryRun=true`) that lists added / updated / removed chapters, lessons and questions per course | Creating many courses by hand took dozens of form saves each. Parsing in the browser gives instant cell-level errors with no upload and no new server dependency (same pattern as the question-bank import); the server never trusts the client's parsing |
| 2026-12-14 | Import is **all or nothing**: every course of a file is written in one Prisma transaction (120 s timeout); any error (bad cell, unknown category, PC-PNDT term, non-draft course, failed thumbnail download) writes nothing and returns 422 `IMPORT_INVALID` with `{ sheet, row, column, message }` errors. Limits: 50 courses, 2,000 lessons, 5,000 questions, 5 MB file, 8 MB JSON (this route only; the API keeps its 100 KB default) | A half-imported batch is harder to clean up than one corrected spreadsheet |
| 2026-12-14 | Imported courses are always **DRAFT** and still go through review. Categories must already exist (slug or unique name). `instructor_email` (owner) is admin-only; faculty import for themselves | The import must not bypass review or create taxonomy; ownership changes are an admin decision |
| 2026-12-14 | **Re-upload updates instead of duplicating**: `Course.importKey` (course_key, unique per instructor), `Chapter.importKey` (chapter_key or lower-cased title), `Lesson.importKey` (lesson_key, unique per course) and `imported` flags on bank/quiz questions. Only DRAFT courses can be updated. The sheet overwrites what it covers (details, pricing, the chapters/lessons/questions it created; questions are matched by text). Imported lessons and now-empty imported chapters that left the sheet go to the curriculum trash (restorable 30 days); imported questions that left it are deleted. Kept: media files, thumbnail and preview (unless `thumbnail_url` is given), exam settings, entrance test, certificate template and anything made in the editor. A kind change on a lesson with editor-made questions is refused, as in the editor | Authors keep their spreadsheet as the source of truth without losing uploads or hand-made work; drafts have no learners, so updating them is safe |
| 2026-12-14 | `thumbnail_url` is **downloaded once by the API** and stored as a normal public thumbnail asset (never linked): https on port 443 only, no credentials, private/loopback/link-local/reserved addresses refused and the connection pinned to the checked address, no redirects, 10 s and 5 MB caps, and the bytes must be JPEG, PNG or WebP. Downloads happen before the transaction; stored files are removed if the import then fails | No third-party URL is ever served to learners and the copy stays in India; the checks stop the import from being used to reach internal services (SSRF) |
| 2026-12-14 | Import strings are English only | Hindi was removed from the web app at the product owner's request (2026-11-26); add `hi` strings if Hindi returns |
| 2026-12-14 | **Course import file formats:** any Excel workbook read-excel-file can open (`.xlsx`, `.xlsm`, `.xltx`, `.xltm`), or one CSV per sheet, each recognised by its file name (contains `courses` / `curriculum` / `questions`) or its header row. `.xls`, `.xlsb` and `.ods` show a "save as .xlsx" message | Reading the binary `.xls` / `.xlsb` and `.ods` formats needs SheetJS (the safe build comes from cdn.sheetjs.com, not npm). Adding it is pending the product owner's approval; until then the person is told how to convert the file, which every spreadsheet app can do |
| 2026-12-15 | **Assignment reference files:** instructors may attach up to 10 PDFs or JPEG/PNG/WebP images to an ASSIGNMENT (`LessonAttachment` table; `attachmentAssetIds` on the lesson input, omitted = unchanged, so the Excel import never touches them). Files must be READY and confirmed de-identified. Learners open them like lesson media: `media/:id/url` signed ≤5-minute URLs, `AccessService.assertAssetAccess` (enrolled / course staff / free preview, trashed lessons excluded), the watermarked PDF viewer or the new `ProtectedImage` | Instructors needed to share briefs, marking schemes and sample images; reusing the lesson-media path keeps CLAUDE.md rules 2, 3 and 6 without a new delivery mechanism |
| 2026-12-16 | **Several Zoom hosts and accounts with automatic booking.** Hosts are configured in the API environment (`ZOOM_HOST_<n>_*`, up to 10), each on the shared account or its own; every class books one free host licensed for its format (`ZoomHostBooking`, scheduled time + 10-minute buffer). Locks: Redis per host, plus a Postgres advisory lock and re-check in the saving transaction | A Zoom user can host one meeting at a time, and the client has three Zoom sign-ups (likely separate accounts). The advisory lock keeps bookings correct across API processes even when Redis is down; Redis keeps them fast and shares tokens |
| 2026-12-16 | **Zoom secrets stay in the environment, not the database.** Hosts and their app credentials are read from `apps/api/.env` at start-up (validated; mistakes stop the API with a precise message). Bookings store only the host key, Zoom user and account id | CLAUDE.md: secrets never in code or data; an admin UI for secrets would need encryption at rest and rotation. Revisit if hosts must change without a restart |
| 2026-12-16 | **Webinars:** chosen per class at scheduling and fixed afterwards; Zoom registration off (the LMS registration form is used); attendees get a stand-in email for the Web SDK; webinar events reuse the meeting attendance path. Only the class's host joins as host; other staff join as attendees | Keeps one join path for both formats. Panelists (other staff presenting) need Zoom's panelist API and per-person invite links: a later change if wanted |
| 2026-12-16 | **Mobile live classes use the Zoom Meeting SDK for React Native 7.2.5** (free; native libraries from Maven Central / CocoaPods). Its meeting screen is Zoom's own activity/view controller, so an Expo config plugin sets FLAG_SECURE on every Android activity; Android minSdk becomes 28 | Rule 4 (capture blocking app-wide) must cover Zoom's screen too. iOS cannot block screenshots; as elsewhere, the watermark and recording detection are the protection there |
| 2026-12-16 | **Desktop live classes:** Electron grants camera and microphone, and the whole primary screen for screen sharing, only to `/:locale/live/*` pages of our own origin; macOS entitlements for camera and microphone | The desktop app previously refused all media, so instructors couldn't speak or share. Content protection still hides our own window from any share |
| 2026-12-17 | **The LMS never changes a Zoom meeting or webinar it did not create.** On create it stores Zoom's host user id and creation time with the class (`LiveClass.zoomHostId`, `zoomCreatedAt`); `ZoomClient.update/remove/end` take that record and first `GET` the meeting, refusing (`ZOOM_NOT_OURS`, nothing sent) unless id, host and creation time all match. Classes without a record are never changed in Zoom. Cancelling a class whose meeting isn't ours cancels it in the LMS only (audit `live.zoom_not_ours`) | The Zoom accounts are the client's and hold their own meetings. Zoom has no scope limited to an app's own meetings, and meeting ids can be reused, so a database id alone is not proof of ownership |
| 2026-12-17 | **Read-only calendar check before booking a host:** `GET /users/{user}/meetings?type=upcoming` and `/webinars` (all pages, ≤ 3,000 entries), recurring fixed-time occurrences via `GET /meetings|webinars/{id}`; the client's entries are compared in memory with the slot (plus the buffer after them) and discarded. The LMS's own meetings are recognised by id **and** recorded creation time. A host whose calendar can't be read completely (error, missing scope, no-fixed-time recurring meeting, unparseable entry) is not booked; if that leaves none, `ZOOM_AVAILABILITY_UNVERIFIED` (503). Webhook events from another account than the class's are ignored | Booking must not clash with the client's own meetings on shared host users, and must fail closed when availability is unknown. Recommended setup: Zoom users dedicated to the LMS |
| 2026-12-18 | **Web live classroom: reload once when the page's Permissions-Policy blocks camera/microphone; capture shield over the meeting for learners; own date-time picker in the schedule dialog.** Camera and microphone stay allowed only on `/:locale/live/*`, but a browser applies the header only on a full page load, so arriving by an in-app link kept the previous page's `camera=(), microphone=()` and Zoom could not open them. The classroom checks `document.permissionsPolicy`/`featurePolicy` and reloads once (sessionStorage guard against loops). Learners' meeting panel uses `ProtectedSurface` (blank on blur, screenshot keys, print; audio continues). Start / registration-close times use `DateTimeField` (calendar + hour/minute/AM-PM, applied only with OK) | Instructors and learners couldn't use camera or microphone after in-app navigation; the native datetime box overflowed its column and had no confirm step. A browser cannot block OS screenshots or recording: real blocking is the desktop app (content protection) and Android (FLAG_SECURE), rule 4 |
| 2026-12-18 | **Live classes use Zoom meetings/webinars created in Zoom and pasted as links** (`LIVE_ZOOM_SOURCE=link`, default). The API reads the meeting with GET only (`/meetings/{id}`, then `/webinars/{id}`, in each configured account), stores number, passcode, link and owning account, and never writes to Zoom. Links with Zoom registration or "authenticated users only" are refused. `LiveClass.zoomMeetingId` is no longer unique (a recurring link may serve several classes; `meeting.started` matches the class within 2 h). **Learners watch only in the desktop and Android apps** (`LIVE_LEARNER_CLIENTS`, `LIVE_APP_REQUIRED`); staff anywhere. The instructor hosts in the Zoom app | Product decision (client): instructors keep creating meetings in Zoom; zero risk to the client's existing meetings; screenshots/recording can be blocked only in our apps (rule 4). The older create mode and host booking are kept, switched off |
| 2026-12-21 | **Web classroom: learners' live quiz opens beside the meeting (same tab); Full screen scales the Zoom view to fit; the SDK's "Snowplow" analytics errors are filtered from the console.** Zoom's component view ignores `viewSizes` while a screen share is received (fixed 615 px height in SDK 6.10.5), so the classroom scales Zoom's root with a CSS transform to fill the panel or screen (`fitInside`, aspect kept, clicks unaffected) | Learners lost the meeting when the quiz opened in a new tab; full screen left the shared screen small in a corner; blocked analytics requests showed as errors in the dev overlay |
| 2026-12-17 | **Imported drafts on Admin → Course review** (`GET /admin/courses/imported`): courses with an `importKey` that are still DRAFT, for every instructor, latest first. They move to the review queue when their owner submits them | Admins import from that page but drafts only showed in the owner's own course list, so an import looked as if it had failed |
