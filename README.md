# Install Route Planner (version 14)

Builds an appliance installer's day from the Quickbase job list: paste the list (or screenshots of it) and you get a numbered route on a map, arrival times against each customer's window, and one-tap Navigate / Call / Text / Done for every stop.

The same files run two ways:

| | Inside Claude (the artifact link) | Standalone app (home-screen icon) |
|---|---|---|
| Pasted job list | Read by Claude; if Claude can't be reached, read on the phone | Read on the phone, instantly, no internet needed |
| Screenshots | Read by Claude | Read on the phone (OCR). Slower and less exact than pasted text; the text it reads is kept in the Paste tab so you can fix it and rebuild |
| Saving | On the phone and in your Claude account (follows you to other devices) | On the phone only. Use Settings, Backup to keep a copy |
| Map | Built-in Florida map (Claude pages can't load street tiles) | Street map (OpenStreetMap or CARTO); built-in map when offline |
| Finding addresses | Census street data, then Claude's estimate | Census street data, then OpenStreetMap lookup (address only) |
| Works offline | No | Yes, after the first open |
| Live location arrow | No (Claude pages can't ask for location) | Yes: a blue arrow that follows you and points the way you're driving |
| Database (Quickbase) | No (Claude pages can't reach other websites) | Preview, see below |

## Put it on your iPhone as an app

The standalone app has to be served from an `https://` address. Any static host works; three free options:

1. **GitHub Pages**: put this folder in a GitHub repository, then Settings, Pages, Deploy from branch, `main`, `/ (root)`. Your app is at `https://<you>.github.io/<repo>/`.
2. **Netlify Drop**: drag this folder onto https://app.netlify.com/drop.
3. **Cloudflare Pages**: create a project and upload this folder.

Then on the iPhone: open the address in **Safari**, tap **Share**, **Add to Home Screen**, **Add**. Open it from the new icon once while online so it saves itself for offline use.

### Better order

The app checks the order of the stops left on its own, once every stop is on the map. If another order gets you there on time more often, finishes sooner or drives less, it shows as a **green line with arrows** on the map (your own order fades back), and a **Better order** card near the top of the list says what it saves and the order to drive, by the numbers on the pins. **Use this order** changes the list (Undo puts yours back); **Keep mine** hides the line until the stops change, with a Show it link to bring it back. When the order is already the best one, the list says so under the totals. Finished stops stay where they are, and the line starts at the last one.

### Job Type

Each job's **Type** from the job list (Install, Work Order...) is shown on every stop: a tag before the window in the stop list (blue for Install, purple for Work Order), a chip on the next-stop card and the map pin's card, in the header, and in Copy route. An Install and a Work Order for the same customer are kept as two jobs. Edit has a Type field. A job whose Type wasn't read is listed as a job to check.

### Jobs to check

After a route is built, every job is checked field by field: name, time window, address, where its pin landed, phone, Type, job, status and store number. Anything the app isn't sure about (a ZIP that isn't in Florida, a house number with a letter in it, a pin outside the address's ZIP or a block or two off, a window that ends before it starts, a short phone number, a status that wasn't read...) marks the job **Check**: on the stop, with a **!** on its map pin, and in a **jobs to check** card at the top of the sheet.

- **Edit job** opens the job with the doubtful fields marked and the reason under each. The form has every field, including Status and Store #. Saving it counts as checking what it showed.
- **Move pin** / **Place on map** puts the pin where the house really is.
- **Looks right** confirms the doubts when the details are correct. Must-fix problems (no address, not on the map, a window that ends before it starts, an incomplete phone number) can't be confirmed away.

A confirmation only covers the value it was about: if that detail changes later (a new address, a pin moved by a new lookup), it's checked again. Done stops and the example route aren't checked.

### Live location

The location button above **Fit** turns on a blue arrow that moves with you (installed app only). The iPhone asks for Location, then for Motion & Orientation (the compass). The arrow points along the GPS course while you drive, keeps that direction for 30 seconds when you stop at a light, then follows the compass. Without the compass it shows the way you last moved, and a dot when that's too old. The arrow turns gray after a minute with no GPS fix.

- Off: tap to turn on; the map zooms to you and follows.
- Following (filled button): drag the map, tap **Fit** or a stop, and it stops following. Tap again while following to turn location off.
- On, not following (blue outline): tap to follow again.

If it's left on, it comes back when you reopen the app, without following, so the day's route shows first. Tap the button to follow; that tap also asks for the compass again if the iPhone has forgotten. Location and compass are switched off while the app is in the background, to save battery.

### Calls and texts from the Claude version

The Claude iPhone app won't open phone or text links from a page ("This link can't be opened here"). Once the app is hosted, set `U.SITE` in `js/util.js` to its address (for example `https://<you>.github.io/<repo>/`) and update the Claude version: Call and Text there then open `contact.html` on your site, which shows the normal call pop-up or opens Messages. The number travels after the `#` in the link, which browsers never send to the website. With `U.SITE` empty, Call and Text inside Claude copy the number or message and show the steps instead.

The folder is about 75 MB, mostly the street data (`addr/`, 62 MB) and the screenshot reader (`vendor/tesseract/`, 11 MB). Street data files load only for the area of your route; the screenshot reader loads the first time you use screenshots.

## Files

```
index.html              page shell (title, layout, script order)
css/app.css             all styles; light and dark
js/util.js              helpers: times, names, phone links, navigation links, storage. VERSION lives here
js/platform.js          inside Claude or standalone; Claude reading; Claude-account saving; error log; offline worker
js/geo.js               drive-time estimates, Pinellas grid, Census street lookup, OpenStreetMap lookup
js/parse.js             the on-phone job-list reader (pasted text / OCR text) and jobs-to-stops grouping
js/plan.js              arrival times, the best order, detours for other-day jobs
js/sources.js           where lists come from: paste, screenshots (Claude or OCR), Quickbase
js/map.js               the map (Leaflet), pins, route line, built-in Florida map
js/debug.js             the debug checklist and the copyable report
js/app.js               state, the route sheet, dialogs, every button
sw.js                   offline support for the standalone app
contact.html            hand-off page for Call and Text inside Claude (see above)
manifest.webmanifest    home-screen app name and icons
addr/  map/             Census TIGER street data and the built-in Florida map
vendor/                 Leaflet 1.9.4 and Tesseract.js 6.0.1 (+ English model), unmodified
tests/                  unit tests and browser tests
DEBUG_CHECKLIST.md      the checklist on paper (same items as in the app)
```

No build step: every file is plain JavaScript you can open and edit.

## Each new version

1. Make the changes.
2. Raise `U.VERSION` and `U.VERSION_DATE` in `js/util.js`, and `VERSION` in `sw.js` (so installed phones fetch the new files).
3. If you changed the checklist in `js/debug.js`, run `node tests/make-checklist.js`.
4. Run the tests (below), then upload the folder to your host. Installed apps show "A new version is ready" with Reload.

This copy is hosted on GitHub Pages at https://sumaluma.github.io/route-planner/, served from the `gh-pages` branch. Push each version to both branches: `git push origin main main:gh-pages`.

Saved routes from earlier versions keep loading: the saved data keeps the same keys (`install-route-planner:v1`).

## Debug checklist

In the app: bottom of the route sheet, **Debug checklist**. Mark each item Pass / Fail / Skip with a note, write the changes you want, tap **Copy report**, and paste it into your chat with Claude. The report adds device details and the last errors the app logged.

## Connecting Quickbase (preview)

Add jobs, **Database** tab (standalone app only):

- **Realm hostname**: `yourcompany.quickbase.com`
- **User token**: My Preferences, Manage user tokens, New user token, with access to the app that holds the jobs
- **Table ID**: the `bq...` id in the table's address
- **Report ID**: the number in the report's address (`...?a=q&qid=7` is 7). Use a report filtered to one installer's jobs for the day.

Columns are matched by name: Client Name, Install(ation) Address, Arrival Window (or Window Start / Window End), Home Phone, Mobile Phone, Status, Store #, Day Of Week, Notes, Haul Away. **Test connection** says which ones it found.

The token is kept on that phone only. It is never synced, included in backups, or sent anywhere but `api.quickbase.com`.

If Test connection says the browser blocked the request, Quickbase isn't allowing calls from your app's web address (CORS). The fix is a tiny proxy (for example a Cloudflare Worker) that forwards the request and keeps the token on the server; ask Claude to build one when you're ready.

## Map tiles

The standalone app uses OpenStreetMap's tile servers (or CARTO's). That is fine for one person's daily use; both have usage policies for heavy use. For a whole team, use a tile provider with an account (MapTiler, Stadia Maps, Mapbox) and change the URL in `js/map.js` (`RASTER`).

## Tests

```
node tests/unit.js                          # parsing, timing, optimizing, Quickbase mapping
python3 -m http.server 8765                 # in another terminal, from this folder
node tests/e2e/flow.js                      # every main flow in a phone-sized browser (needs Playwright)
node tests/e2e/claude.js                    # inside-Claude mode with a stand-in for Claude (run after flow.js)
node tests/e2e/sw.js                        # offline: reload with no connection
node tests/e2e/contact.js                   # the Call / Text hand-off page
node tests/e2e/location.js                  # live location arrow, with faked GPS and compass
node tests/e2e/checks.js                    # jobs the app isn't sure about: flags, Edit job, Looks right
node tests/e2e/fit.js                       # small iPhones: button text fits, fixed zoom outside the map
node tests/e2e/order.js                     # a better order: green line, card, Use this order / Keep mine
node tests/e2e/ocr-layouts.js [--show]      # screenshots of 7 card designs read on the phone, one job each
node tests/e2e/live.js                      # the hosted copy on GitHub Pages (run after flow.js)
```

## Credits

Street data: U.S. Census Bureau TIGER/Line. Map: Leaflet, © OpenStreetMap contributors, CARTO. Screenshot reading: Tesseract.js. Fonts: Barlow (Google Fonts).
