# Free test link (Vercel + TiDB Cloud)

Gives a permanent link like `https://motocare-pro.vercel.app`, protected by a username/password.
Both services are free with no time limit (Vercel Hobby, TiDB Cloud Serverless free tier: 5 GB).

> The test site uses its **own database** in the cloud with demo data — your local `tvs` data is never uploaded.

---

## 1. Cloud database (TiDB Cloud) — ~10 min

1. Sign up at **https://tidbcloud.com** (Google/GitHub login works).
2. **Create Cluster** → choose the free **Serverless / Starter** plan → region **Singapore** (closest to Sri Lanka).
3. Open the cluster → **Connect** → *Connect With: General* → **Generate Password**. Note the values:
   `HOST` (…tidbcloud.com), `PORT` (4000), `USER` (looks like `xxxxxxx.root`), `PASSWORD`.
4. In the project folder create a file **`.env.cloud`** (it is git-ignored, never uploaded):

   ```
   DB_HOST=gateway01.ap-southeast-1.prod.aws.tidbcloud.com
   DB_PORT=4000
   DB_USER=xxxxxxx.root
   DB_PASSWORD=the-generated-password
   DB_NAME=motocare_demo
   DB_SSL=true
   ```

5. Create the tables + demo data in the cloud database:

   ```bash
   node scripts/setup-db.mjs --env=.env.cloud
   node scripts/migrate-db.mjs --env=.env.cloud
   ```

   You should see `✔ Schema created in database "motocare_demo"` and `✔ Demo data loaded`.

## 2. Code on GitHub — ~5 min

In the project folder:

```bash
git init
git add .
git commit -m "MotoCare Pro"
gh repo create motocare-pro --private --source . --push
```

Before pushing, run `git status` and check that **`.env.local` and `.env.cloud` are NOT listed** (they're in `.gitignore`).

## 3. Deploy on Vercel — ~5 min

1. Sign up at **https://vercel.com** with your GitHub account (Hobby plan = free).
2. **Add New → Project** → import **motocare-pro**. Framework is detected as Next.js — keep the defaults.
3. Open **Environment Variables** and add:

   | Name | Value |
   |---|---|
   | `DB_HOST` | from step 1 |
   | `DB_PORT` | `4000` |
   | `DB_USER` | from step 1 |
   | `DB_PASSWORD` | from step 1 |
   | `DB_NAME` | `motocare_demo` |
   | `DB_SSL` | `true` |
   | `SITE_USERNAME` | e.g. `demo` |
   | `SITE_PASSWORD` | a strong password you'll give the customer |

4. **Deploy**. After ~2 minutes you get the link, e.g. `https://motocare-pro.vercel.app`.
   (Rename it in *Settings → Domains* if you like, e.g. `motocare-demo.vercel.app`.)

## 3 (alternative). Deploy on Netlify instead of Vercel — ~5 min

1. Sign up at **https://app.netlify.com** with your GitHub account (free plan).
2. **Add new site → Import an existing project → GitHub** → pick the **tvs** repo.
   Settings come from `netlify.toml` — keep the defaults.
3. Before deploying, open **Add environment variables** and add the same 8 variables as in the Vercel table above.
4. **Deploy**. After ~3 minutes you get a link like `https://random-name-123.netlify.app`.
   Rename it in *Site configuration → Change site name* (e.g. `motocare-demo.netlify.app`).

If you change an environment variable later: *Deploys → Trigger deploy → Deploy site* so it takes effect.

## 4. Share with the customer

Send the link + `SITE_USERNAME` / `SITE_PASSWORD`. The browser asks for them once.

## Updating the test site later

```bash
git add .
git commit -m "describe the change"
git push
```

Vercel redeploys automatically. If the change added database columns/tables, also run
`node scripts/migrate-db.mjs --env=.env.cloud`.

To wipe the customer's test data back to the demo data: `node scripts/setup-db.mjs --env=.env.cloud`.

## Notes

- **Free-tier limits** are far above what a test needs. Vercel Hobby is for non-commercial use — fine for a trial; move to Pro (or another host) for real production use.
- **Remove access** any time: change `SITE_PASSWORD` in Vercel (then *Redeploy*), or delete the project.
- The site password protects the test link only. A proper login screen with the System Users is a separate step before real production use.
