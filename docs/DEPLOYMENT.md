# Deployment to aaPanel

Every push to `main` runs the **Deploy** GitHub Actions workflow
(`.github/workflows/deploy-web.yml`). It connects to the server over SSH, and the server runs
`scripts/deploy.sh`, which:

1. fast-forwards the server checkout to `origin/main` (it refuses if files were edited on the
   server, or if the server has commits GitHub doesn't);
2. runs `pnpm install --frozen-lockfile`;
3. builds the API and the web app (nothing is restarted until both have built);
4. applies database migrations (`prisma migrate deploy`);
5. restarts `gifs-api`, checks `/health`, restarts `gifs-web`, checks `/en`.

The script works out the site folder from its own location, so it runs from whichever
checkout it lives in. PM2 names, ports and Node version are set at the top of
`scripts/deploy.sh`; override them in `<site folder>/.deploy.env` (not committed), e.g.
`DEPLOY_API=false` to deploy the web app only. A manual run is available from
**Actions → Deploy → Run workflow**, and on the server with `bash scripts/deploy.sh`.

## One-time setup (also after moving to a new server)

The server needs the repository checked out on `main`, Node 22 (root's nvm or aaPanel's Node
manager), pnpm 10, PM2, `apps/api/.env`, and both apps already running under root's PM2 as
`gifs-web` (port 3100) and `gifs-api` (port 4000).

1. In the aaPanel terminal, as root, in the site folder: `git pull --ff-only origin main`.
2. Run `bash scripts/setup-auto-deploy.sh`. It creates an SSH key that can only run
   `scripts/deploy.sh`, adds it to `/root/.ssh/authorized_keys`, and prints this server's
   public IP, SSH port and host keys.
3. In **GitHub → Kodemapa/lms-radio → Settings → Secrets and variables → Actions**, enter what
   it printed:
   - Variable `DEPLOY_HOST`: the printed public IP. **It must be the IP shown at the top of
     aaPanel**; otherwise every push deploys to another machine.
   - Variable `DEPLOY_PORT`: the printed SSH port.
   - Secret `DEPLOY_KNOWN_HOSTS`: the printed host-key lines.
   - Secret `DEPLOY_SSH_KEY`: the output of `cat /root/.ssh/gifs_actions_deploy` (private key;
     never commit or share it).
4. Run **Actions → Deploy → Run workflow** and check that it ends with "Deployment succeeded".
5. Make PM2 start the apps after a reboot: `pm2 startup`, run the command it prints, `pm2 save`.

### When a deployment fails

The Actions log shows the server's output. Common causes:

- *Connection timed out*: GitHub can't reach SSH. Check `DEPLOY_HOST`/`DEPLOY_PORT`, then the
  firewalls: aaPanel **Security** (port 22 open to all sources, no country/region rule that
  drops US traffic), Hostinger hPanel **VPS → Security → Firewall** (TCP 22 from any), and
  `fail2ban-client status sshd` (unban GitHub's IP). GitHub Actions runners use changing
  addresses worldwide, so SSH can't be limited to a fixed IP list.
- *Host key verification failed*: `DEPLOY_KNOWN_HOSTS` doesn't match the server; run step 2 again.
- *The server did not run scripts/deploy.sh*: the key in `authorized_keys` has no
  `command="…/scripts/deploy.sh"`; run step 2 again.
- *Files were edited on the server*: commit the change to GitHub instead, then
  `git checkout -- <file>` on the server.
- *Database migration failed*: the old API keeps running. If Prisma names a failed migration
  that has since been fixed in the repository, mark it rolled back and deploy again:
  `cd apps/api && npx prisma migrate resolve --rolled-back <migration_name>`.
- Logs: `pm2 logs gifs-api --lines 100`, `pm2 logs gifs-web --lines 100`.

## Live classes (Zoom)

- Create the two Zoom apps and set the `ZOOM_*` variables in `apps/api/.env` as described in
  [`docs/ZOOM-SETUP.md`](ZOOM-SETUP.md); production refuses the development mock meeting.
- Run `pnpm --filter @obgyn/api db:deploy` to create the live-class tables.
- Zoom's webhook URL is `<PUBLIC_API_URL>/zoom/webhook`; it must reach the API over HTTPS with the
  request body unchanged.
- The classroom long-polls for up to 25 s: keep proxy read timeouts above 30 s (nginx default 60 s).

## Proctored exams (live camera)

Learners' cameras stream straight to the proctor's browser (WebRTC); nothing passes through or is stored on the server.

- `PROCTOR_ICE_SERVERS` in `apps/api/.env` (JSON array). The default public STUN server connects most home and mobile networks.
- For colleges or offices with strict firewalls, run a TURN relay (open-source **coturn**, free) on the server and add it, e.g.
  `PROCTOR_ICE_SERVERS=[{"urls":"stun:stun.l.google.com:19302"},{"urls":"turn:gifs.kodemapa.in:3478","username":"proctor","credential":"<secret>"}]`
  and open UDP/TCP 3478 (plus coturn's relay port range) in the firewall.
- The site must be served over HTTPS (browsers only allow the camera on secure pages).
- Run `pnpm --filter @obgyn/api db:deploy` to create the exam tables.

### AI checks, warning limits and integrity review

- **AI checks** (per exam: "AI checks") run in the learner's browser with Google MediaPipe (Apache-2.0, free): face count, head turned away, phone/book in view, voices (microphone level, analysed locally) and a second screen. Ideas adapted from the open-source `@timadey/proctor` engine (MIT).
- Nothing is downloaded from a CDN during an exam: the runtime comes from the installed `@mediapipe/tasks-vision` package via `/api/proctor-ai/*` (so `pnpm install` must have run on the server), and the two models are in `apps/web/public/proctor-ai/` (≈ 8 MB, committed).
- When an AI alert fires, a small JPEG (320 px, under 64 KB) from the camera is stored as evidence at `proctor/<sessionId>/<eventId>.jpg` in the normal storage (S3/MinIO or local). Only proctors of that exam can see it, through the API. No video or audio is ever stored.
- "Automatic warnings" turn serious alerts (tab switch, no face, another person, phone/book, second screen) into warnings, at most one a minute per kind. "Warnings that end the exam" ends and submits the sitting at the limit.
- After the exam, proctors review each sitting (Cleared / Flagged + note) from the Finished table; learners see the integrity score, warnings and the review on their exam page.
- Run `pnpm --filter @obgyn/api db:deploy` after updating (migration `20261124140000_proctoring_ai_review`).

## Course payments (Razorpay)

1. Razorpay Dashboard → **Account & Settings → API Keys**: generate keys (test keys first).
2. Dashboard → **Webhooks → Add**: URL `https://gifs.kodemapa.in/payments/razorpay/webhook`
   (`PUBLIC_API_URL` + `/payments/razorpay/webhook`), a secret of your choice, events
   `payment.captured`, `payment.failed`, `order.paid`.
3. `apps/api/.env`: `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`.
4. `pnpm --filter @obgyn/api db:deploy` (migration `20261202140000_payments`), rebuild and
   `pm2 restart gifs-api`.
5. Test with a test-mode key: on a paid course press **Buy now** and pay with Razorpay's test
   card / UPI; the learner is enrolled and the payment appears under Account → Payments.
   Switch to live keys (`rzp_live_…`) only after KYC is approved.

