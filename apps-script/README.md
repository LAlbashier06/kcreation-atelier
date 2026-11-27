# KCreation Customer Email Integration (Google Apps Script, $0)

This folder holds the Google Apps Script Web App (`Code.gs`) that sends clean transactional booking updates via `GmailApp` (with Kian's `replyTo`) directly from Kian's Gmail (`kianmata1301@gmail.com`) Sent folder at **$0 cost** (up to 100 emails/day free Gmail quota), without buying a custom domain.

## 5-Step One-Time Setup (Kian's Google Account)

1. Open [script.google.com](https://script.google.com) signed in as `kianmata1301@gmail.com` and click **New project**. Rename it `KCreation Customer Emails`.
2. Replace the default `Code.gs` contents with the contents of `apps-script/Code.gs`, then press **Ctrl+S** to save.
3. Click **Project Settings** (gear icon) -> **Script Properties** -> **Add script property**:
   - Property: `KCREATION_SECRET`
   - Value: choose a long random secret passphrase (save this same secret for Cloudflare below).
4. Click **Deploy** -> **New deployment** -> gear icon next to *Select type* -> **Web app**:
   - **Execute as:** `Me (kianmata1301@gmail.com)`
   - **Who has access:** `Anyone`
   - Click **Deploy**, click **Authorize access**, and click **Allow** when Google asks Gmail permission.
   - Copy the **Web app URL** (`https://script.google.com/macros/s/.../exec`).
5. Save the two secrets in Cloudflare Workers (`kcreation` Worker -> **Settings** -> **Variables and Secrets**, or via Wrangler):
   - `APPS_SCRIPT_URL`: the Web app URL from Step 4
   - `APPS_SCRIPT_SECRET`: the exact passphrase from Step 3

## Updating `Code.gs` Later

If you ever update `Code.gs` in the future: open the project in Google Apps Script, paste the updated code and press **Ctrl+S**. To authorize any newly added Gmail permissions immediately, select **`authorizeGmail`** in the function dropdown at the top of the editor and click **Run -> Review permissions -> Allow** once. Then click **Deploy -> Manage deployments**, click the pencil icon on your active Web app deployment, choose **New version**, and click **Deploy**. The Web app URL stays identical so Cloudflare does not need changes.
