# Put GTMx online (private link, free)

This gives you your own GTMx web address (like `https://gtmx-abc.vercel.app`) that opens on your iPhone and laptop.
It is locked with your passphrase, hidden from Google, and filled with **invented** demo data.
AI writing and Microsoft 365 stay in demo mode (no costs, no real mailbox).

You need: your GitHub login and about 15 minutes. A laptop is easiest for steps 1 to 9; the phone part comes at the end.
Nothing costs money (see "Cost" below).

Two services do the work:
- **Vercel** runs the app (sign in with GitHub).
- **Neon** is the database. You add it from inside Vercel; there is no separate account to fight with.

---

## Before you start: two things to prepare

Write these down in Apple Passwords or 1Password (Notes is fine too). You will paste them in step 5.

1. **Your passphrase**: a short sentence only you know, at least 12 characters. Example style (do not use this one):
   `blue tram past the harbour`. This is what you type to open GTMx.
2. **A secret**: a long random string. GTMx uses it to lock its cookies; you never type it again.
   Make it whichever way is easiest:
   - **iPhone or Mac, Passwords app**: tap **+** (New Password), then in the Password field tap the suggested
     **Strong Password** (it looks like `abcdef-ghijkl-mnopqr`). Copy it. Any 20+ character string works.
   - **1Password**: New Item, Password, generator set to 32+ characters. Copy it.
   - **Mac Terminal**: run `openssl rand -hex 32` and copy the output.

---

## Step by step

### Part A: get the code ready on GitHub (2 minutes)

1. Open https://github.com/chiefchefhugo/gtmx/pulls, open **PR 4**, click **Merge pull request**, then **Confirm merge**.
2. Make `main` the branch that goes live: on the repository page click **Settings** (top bar), stay in **General**,
   find **Default branch**, click the two-arrows button next to the branch name, choose **main**, click **Update**,
   then **I understand, update the default branch**.
   (On iPhone, do this in Safari with "Request Desktop Website"; the GitHub app cannot change it.)

### Part B: create the site on Vercel (5 minutes)

3. Go to https://vercel.com/signup. Choose **Hobby** (free), type your name, click **Continue with GitHub**,
   and allow access. If it asks which repositories Vercel may see, pick **Only select repositories**, choose
   **gtmx**, and click **Install**.
4. Go to https://vercel.com/new. Next to **gtmx** click **Import**.
   Leave everything as it is (Vercel sees Next.js and pnpm by itself; the build settings come from the repository).
5. Open **Environment Variables**. Click into the first **Key** box and paste this whole block, after replacing the two
   placeholder values with yours (Vercel splits it into three rows by itself):

   ```
   GTMX_SECRET=paste-your-long-random-string-here
   GTMX_OWNER_PASSPHRASE=your own short sentence here
   GTMX_DEMO=1
   ```

   Spaces in the passphrase are fine. No quotes.
6. Click **Deploy**. Wait about two minutes until you see confetti / **Congratulations**.
   Click **Continue to Dashboard**. If you open the site now it says **"GTMx is deployed. One step left."**
   That is expected: it has no database yet.

### Part C: add the database (5 minutes)

7. In your project, click the **Storage** tab, then **Create Database**. Choose **Neon** (Serverless Postgres),
   click **Continue**. Region: pick **London** if it is listed, otherwise **Frankfurt**. Plan: **Free**.
   Click **Continue** / **Create**. Name: leave as is.
8. When asked which project to connect, choose **gtmx** with all environments ticked, and click **Connect**.
   (Vercel now adds `DATABASE_URL` and the other database settings to the project for you. Do not copy anything.)
9. Click the **Deployments** tab. On the top deployment click the **...** menu, then **Redeploy**, then **Redeploy**
   again. This time the build creates the tables and fills in 600 invented demo accounts. Wait about two minutes.

### Part D: open it

10. Click **Visit** (or the address under **Domains**, like `gtmx-xyz.vercel.app`). You see **Welcome back.**
    Type your passphrase. You are in.
11. **On your iPhone**: open the same address in **Safari**, sign in, then tap the **Share** button (square with arrow)
    and choose **Add to Home Screen**, then **Add**. GTMx now opens like an app, full screen. You stay signed in
    for 30 days.

Optional tidy-up: in Vercel, **Settings**, **Environment Variables**, you can delete `GTMX_OWNER_PASSPHRASE` now.
Your passphrase is stored safely (scrambled) in the database. Keep `GTMX_SECRET`: removing it signs you out
and the site stops until you add it back.

---

## What you will see if something is missing

| You see | Do this |
| --- | --- |
| "GTMx is deployed. One step left." with **No database** | Do steps 7 to 9. |
| "... GTMX_SECRET is missing or shorter than 20 characters" | Settings, Environment Variables, add `GTMX_SECRET` (20+ characters), then Redeploy (step 9). |
| Sign-in page says **Not configured yet** | Add `GTMX_OWNER_PASSPHRASE` (12+ characters), then Redeploy. |
| "That passphrase is not right." | Check for typos and auto-capitals on iPhone. Forgot it? See below. |

**Forgot the passphrase?** In Vercel, Settings, Environment Variables: set `GTMX_OWNER_PASSPHRASE` to a new sentence
and add `GTMX_OWNER_PASSPHRASE_RESET` = `1`. Redeploy. Sign in with the new one, then delete
`GTMX_OWNER_PASSPHRASE_RESET`. (This also signs out every other device.)

**Updates**: every time new work is merged into `main` on GitHub, Vercel rebuilds the site by itself within a few
minutes. Your data stays; the demo data is added only once, on the very first build, and never again.

---

## Cost

- **Vercel Hobby**: free. Meant for personal, non-commercial use, which fits trying GTMx yourself. Limits (about
  100 GB of traffic a month and generous function time) are far above what one person uses.
- **Neon Free**: free, no card needed. 1 GB of storage (GTMx with demo data uses a few tens of MB), 100 compute hours a
  month. It sleeps after 5 minutes without use, so the first page after a break takes a second or two longer.
  If a limit is ever reached it pauses until next month; it never bills you.
- **AI**: off (demo drafts). Nothing is charged anywhere.

## Turn it off

- **Pause visitors**: nothing to do; without your passphrase nobody gets in.
- **Delete everything**: Vercel, your project, **Settings**, **General**, scroll to the bottom, **Delete Project**.
  Then **Storage** (top of your Vercel dashboard), the Neon database, **Settings**, **Delete Database**.
  Your GitHub code is not touched.

---

## Notes for developers

- Build: `vercel.json` runs `pnpm run vercel-build` = `scripts/deploy-prepare.ts` (migrate over `DATABASE_URL_UNPOOLED`
  under a Postgres advisory lock, owner passphrase from env, one-time demo seed with a marker row in `app_settings`)
  then `next build`. Without a database it prints a hint and the build still succeeds. Preview deployments
  (`VERCEL_ENV=preview`) skip migrate and seed so unmerged code never changes the production database
  (`GTMX_PREPARE_PREVIEW=1` if previews get their own Neon branch).
- Runtime: postgres-js with a small pool (3), `prepare: false` (Neon's PgBouncer pooler), 20 s idle timeout.
  `VERCEL=1` (or `GTMX_HOSTED=1` locally) turns on hosted mode: no PGlite, no key file, no first-run setup screen,
  `GTMX_SECRET` required. Env names understood: `DATABASE_URL`, `DATABASE_URL_UNPOOLED`, `POSTGRES_URL`,
  `POSTGRES_URL_NON_POOLING`, `POSTGRES_PRISMA_URL`.
- Functions run in London (`regions: ["lhr1"]` in `vercel.json`; Hobby allows one region). Put Neon in London or Frankfurt.
- Vercel caps request bodies at 4.5 MB, so spreadsheet imports above that fail on the hosted version (fine locally).
- Rate limits are per function instance in memory, so they are looser on Vercel than on one local server.
- Rehearse locally: `GTMX_HOSTED=1 DATABASE_URL=postgres://... GTMX_SECRET=... GTMX_OWNER_PASSPHRASE=... GTMX_DEMO=1 NODE_ENV=production pnpm run vercel-build && pnpm start`.
  E2E against Postgres: `E2E_DATABASE_URL=postgres://.../gtmx_e2e pnpm e2e:run` (the database name must contain `e2e`; it is wiped).
- Alternative one-click flow: the **Deploy** button in the README clones the repository into a new GitHub repo and
  provisions Neon in the same flow. It is quicker, but the copy does not receive later updates from this repo.
