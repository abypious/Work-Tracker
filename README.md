# OIP Work Tracker

Log every **Enhancement, Change Request, QA, Resync and Incident** you work on, then see weekly, monthly and yearly insights and pull out a performance report for your appraisal.

Plain HTML, CSS and JS (no build step). Firebase Auth and Firestore for login and storage, Chart.js for charts.

## Run locally
```bash
cd public
python3 -m http.server 5500      # or: npx serve
```
Open http://localhost:5500. You need a local server because ES modules don't load from `file://`.
Add `?demo` to the URL to try the app with browser-only storage and sample data.

## One-time Firebase setup (console.firebase.google.com → project `work-tracker-f6f3e`)
1. **Authentication → Sign-in method**: enable **Email/Password** and **Google**.
2. **Firestore Database**: create a database (production mode).
3. Publish the rules in `firestore.rules`. Either paste them into Firestore → Rules, or run `firebase deploy --only firestore:rules`.
   They make sure each user can only read and write their own data.
4. **Authentication → Settings → Authorized domains**: `localhost` is there by default. Add your hosting domain if you use another host.

## Deploy, so friends can use it
```bash
npm i -g firebase-tools
firebase login
firebase deploy          # hosting + firestore rules
```
The app goes live at https://work-tracker-f6f3e.web.app. Each friend creates their own account, and their data stays private.

## Data model
- `users/{uid}/works/{id}` → `{ date, type, ticket, client, iface, ifaceType, pattern, category, status, isMine, docUrl, docName, notes, createdAt, updatedAt }`
- `users/{uid}/meta/catalog` → `{ version, me, clients: [{ name, group, interfaces, priority, env, oipPoc, oipSpoc, bizomPoc, bizomSpoc, status }], notDupes }`

## Customising
- Work types, colours and statuses: `public/js/config.js`
- Firebase project: `public/js/firebase-config.js` (this web config is public by design. Security comes from the rules.)

## Features
- Email/password and Google sign-in, plus password reset
- Add or edit work: type, ticket #, client, interface, status, hours, notes, and a **my job / others' job** flag. Client and interface names autocomplete. "Save & add another". Press `N` to add quickly.
- Insights for week, month or year: KPIs with change vs the previous period, a stacked trend chart, work mix by type, my job vs others, top clients, top interfaces, a yearly activity heatmap
- Work log with search and filters, plus CSV export
- Performance report for any date range: summary paragraph, breakdowns by type, month and client, the full ticket list, and Print / Save as PDF
- Duplicate check: saving an entry with the same type, client and interface as an existing one, and the same ticket or the same day, shows a warning with **Save anyway**. New client and interface names that look like existing ones (`Sales_Ordr` ~ `Sales Order`) get a "use it" hint, and look-alike new clients in a sheet import start unticked. The **Duplicates** page lists every suspected duplicate (work entries, clients, interfaces, interface types, categories). There you can delete the extra entry, merge names (this updates all logged work and the client list), or mark a group **Not duplicates** so it isn't flagged again.
- Import work (Work log → **⬆ Import work**): paste rows from Excel or upload .xlsx/.csv/.tsv. Without a header the column order is *Ticket · Client · Type · Date · Interface · Pattern · Interface type · My job (YES/NO) · Notes*. The preview maps unknown client names to existing clients (you choose), fixes patterns that contradict the interface name, standardises interface types (each one editable), and unticks rows that are already logged.
