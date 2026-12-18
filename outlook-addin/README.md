# GTMx for Outlook (task pane add-in)

Shows the GTMx account dossier for the sender of the open email: account, owner, status, stage, top "why now"
driver, last three touches, open tasks and key dates, with "Open in GTMx" and "Draft reply in GTMx". Read-only.
Works in new Outlook and classic Outlook for Windows, Outlook for Mac, Outlook on the web and Outlook on iOS.

It can only look up an address and show the result. It cannot send, log or change anything in GTMx or in your mailbox.
Permission requested from Outlook: `ReadItem` (sender and recipients of the open message).

## What you need first

GTMx must be reachable over **HTTPS** at a public-enough address that every device running Outlook can open
(Outlook loads the pane from your GTMx server; `http://localhost` does not work, and your phone cannot see your
laptop's localhost). Set `GTMX_PUBLIC_URL` to that address (for example a company-approved tunnel or internal HTTPS host).

## 1. Build the manifest

```
node scripts/addin-manifest.mjs https://gtmx.example.com      # or: GTMX_PUBLIC_URL=... node scripts/addin-manifest.mjs
```

This writes `outlook-addin/manifest.xml` (git-ignored) from `manifest.template.xml`.

## 2. Sideload for yourself (Hugo)

If your tenant lets users add their own add-ins:

- **Outlook on the web / new Outlook / classic Windows:** open an email, then **Get Add-ins** (or Home → ... → Get Add-ins) →
  **My add-ins** → **Custom add-ins** → **Add a custom add-in** → **Add from file** → choose `manifest.xml`.
  Direct link for the web: https://aka.ms/olksideload
- **Outlook for Mac:** same path from the message toolbar (**Get Add-ins**).
- **Outlook on iOS:** add-ins you install on desktop/web sync to the mobile app within a few hours. Open an email →
  the `...` menu at the top of the message → **GTMx account**. Needs Outlook mobile signed in with the same Microsoft 365 account.

## 3. Pair the pane (once per device)

1. In GTMx: **Settings → Outlook add-in → Generate pairing code**.
2. In Outlook, open an email, open the GTMx pane, type the code. It is valid for 10 minutes and works once.
3. To disconnect a device: **Settings → Outlook add-in → Revoke**. Tokens also expire after 180 days.

The pane cannot reuse your GTMx sign-in because Outlook's webview blocks third-party cookies; the pairing token is
read-only (scope `addin:read`), stored hashed in GTMx and only in that pane's browser storage.

## For IT: centrally deploying it

Microsoft 365 admin center → **Settings → Integrated apps → Upload custom apps → Office Add-in** → upload `manifest.xml`
(or provide its URL), choose the user (Hugo only), accept the `ReadItem` permission. Deployment can take up to 24 hours,
and mobile follows desktop. Network: Outlook clients need to reach the GTMx HTTPS address and
`https://appsforoffice.microsoft.com` (Office.js). GTMx makes no calls to Microsoft from this pane. See `docs/SECURITY.md`.

## Preview without Outlook

In dev (`pnpm dev`), or a build started with `GTMX_ADDIN_MOCK=1`, open `/addin/taskpane?mock=person@their-company.test`
in a browser: it fakes Office.js with that sender. Never enable the mock flag on a server others can reach.

## Icons

`public/addin/icons/icon-{16,25,32,48,64,80,128}.png`, generated from `src/app/icon.svg` by `node outlook-addin/make-icons.mjs`.
