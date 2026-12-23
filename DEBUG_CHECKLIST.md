# Debug checklist: Install Route Planner v15.0 (Dec 23, 2026)

The same list is built into the app: open the route sheet, scroll to the bottom and tap **Debug checklist** (or Settings, Debug checklist).
In the app, mark each item Pass, Fail or Skip, add a note, then tap **Copy report** and paste the report to Claude with the changes you want.
The report includes your marks and notes plus device details and recent errors, which makes problems much faster to fix.

On paper: mark each box `[x]` pass, `[!]` fail (and say what happened), or `[-]` skipped.

## Opening the app

- [ ] **Open the page in the Claude app on your iPhone.**  
  Should: The map fills the screen with the route sheet at the bottom. The top bar says Saved to your account (or Saves to your account).  
  Note: 

- [ ] **Open the standalone link in Safari, tap Share, then Add to Home Screen. Open it from the new icon.**  
  Should: It opens full screen with no Safari bars, with the app icon and name.  
  Note: 

- [ ] **In the installed app, turn on Airplane Mode, close the app and open it again.**  
  Should: The app and your route open. The built-in map shows instead of street tiles, and a note says you're offline.  
  Note: 

- [ ] **After a new version is published, open the installed app.**  
  Should: A message offers Reload, and after reloading the version number at the bottom of the sheet is the new one.  
  Note: 

## Adding jobs

- [ ] **Copy the day's job list from Quickbase, tap + Add jobs, paste it, tap Build route.**  
  Should: Every job is a stop, with the right name, window, address and phone. The number of jobs matches the N PROJECTS count.  
  Note: 

- [ ] **Take screenshots of the job list, use Live Text (Copy All) on each, paste them one after another, Build route.**  
  Should: Each job appears once, even where screenshots overlapped.  
  Note: 

- [ ] **In Settings, set Reading job lists to On this phone, then build a route from pasted text.**  
  Should: The route builds right away without Claude, and any field it couldn't find is listed in a Check these card.  
  Note: 

- [ ] **Tap + Add jobs, Screenshots, and pick 2 or 3 job list screenshots.**  
  Should: Every job comes out as its own stop with its own address, window and phone (none run together). Inside Claude, Claude reads them. In the installed app they're read on the phone with a progress bar, and the read text is kept in the Paste tab to fix and rebuild.  
  Note: 

- [ ] **With a route built, copy one job's detail page with its project items and paste it.**  
  Should: The route stays. That stop gains Haul away (or No haul away) and any longer address or notes.  
  Note: 

- [ ] **With a route built, paste a list for a different day.**  
  Should: A card asks whether to keep your route and list them as pickups, or start a route for that day. The question sits above the buttons and each button's words stay inside it.  
  Note: 

- [ ] **Paste a list with one job left out (delete its lines before building).**  
  Should: A red card says 1 job missing and names the count from the list.  
  Note: 

- [ ] **Tap + Add jobs, then Type it in, and add a stop with an address.**  
  Should: It's added at the end, its pin appears on the map within a few seconds.  
  Note: 

- [ ] **Type in the paste box, close the app, open it again.**  
  Should: Your text is still in the box.  
  Note: 

- [ ] **Build a route that has a Work Order in it, then look at the stop list and the next-stop card.**  
  Should: Every stop shows its Type from the job list (an INSTALL or WORK ORDER tag) before its window, and the Type is a chip on the cards. Edit shows and changes it.  
  Note: 

- [ ] **After building a route, look for jobs marked Check: on the stop, on its map pin (!) and in the jobs-to-check card at the top.**  
  Should: Each says what the app isn't sure about (address, pin, window, phone, job type, status, store). Edit job opens the job with those fields marked. Fixing them, Looks right, or Move pin clears the mark, and it comes back if that detail changes.  
  Note: 

## Route and timing

- [ ] **Look at the arrival times for each stop.**  
  Should: Times follow the windows: no stop is shown arriving before its window opens; late stops show Late by …  
  Note: 

- [ ] **Build a route whose list order isn't the best (or move a stop down). Look at the map and the top of the list.**  
  Should: A green line with arrows shows the better order on the map, and a Better order card says what it saves and the order to drive. Use this order changes the list (Undo puts it back); Keep mine hides the line. When the order is already best, the list says so.  
  Note: 

- [ ] **Open a stop and move it up or down.**  
  Should: The numbers on the list and the map pins update.  
  Note: 

- [ ] **In Settings, change Time at each stop and Start the day at.**  
  Should: Arrival and finish times update.  
  Note: 

## Working a stop

- [ ] **Tap Navigate on the next stop (try each navigation app in Settings).**  
  Should: The chosen maps app opens with the right address.  
  Note: 

- [ ] **Tap Call on a stop.**  
  Should: Installed app: the iPhone asks "Call (number)?" right over the customer list, and no other page opens. Inside Claude (which blocks phone links): a Call page opens in the browser and the iPhone asks there.  
  Note: 

- [ ] **Tap Text on the next stop.**  
  Should: Installed app: Messages opens with the On my way text and arrival time, and no other page opens. Inside Claude: a Text page opens in the browser, then Messages.  
  Note: 

- [ ] **Mark the next stop done, then tap Undo.**  
  Should: It turns gray with ✓ and the next stop moves up; Undo brings it back.  
  Note: 

- [ ] **Tap Can't complete this stop on the next stop, choose a reason.**  
  Should: The stop shows a red ✕ with the reason and stops counting toward the route.  
  Note: 

- [ ] **Edit a stop and change its address.**  
  Should: The pin moves to the new address.  
  Note: 

- [ ] **Edit a stop, Delete stop, confirm, then Undo.**  
  Should: It's removed, and Undo puts it back where it was.  
  Note: 

- [ ] **With other-day jobs listed, tap Add to route on one that's Scheduled.**  
  Should: It joins the route where it adds the least driving.  
  Note: 

## Map

- [ ] **Look at the pins.**  
  Should: Numbered in route order, the next stop is larger, done stops gray, other-day jobs are dashed rings.  
  Note: 

- [ ] **Check 3 pins against the real addresses.**  
  Should: Each pin is on the right street, near the right block.  
  Note: 

- [ ] **Tap a pin.**  
  Should: A card shows the customer, window, arrival, address, phone and buttons that work.  
  Note: 

- [ ] **Drag, pinch to zoom, tap Fit.**  
  Should: The map moves smoothly; Fit shows all stops above the sheet.  
  Note: 

- [ ] **In the installed app, tap the location button (above Fit) and allow Location and Motion & Orientation. Then drive a short way.**  
  Should: A blue arrow shows where you are and turns as you drive, and the map follows it. Drag the map and it stops following (tap the button to follow again); tap it while it's following to turn location off. Left on, the arrow comes back when you reopen the app.  
  Note: 

- [ ] **Drag the sheet up and down, and tap its handle.**  
  Should: It snaps to small, half and full height. The map stays usable when it's small.  
  Note: 

- [ ] **Add a stop with a made-up address.**  
  Should: It's marked Check and listed under jobs to check, with Find again and Place on map, and its drive times are marked as guesses.  
  Note: 

## Saving

- [ ] **Close the app and open it again.**  
  Should: The same route, done marks and order.  
  Note: 

- [ ] **Inside Claude, change something on the phone, then open the page on a computer.**  
  Should: The computer shows the change (after a moment).  
  Note: 

- [ ] **Settings, Copy backup. Clear the route, then Restore with the copied text.**  
  Should: The route comes back exactly.  
  Note: 

- [ ] **Clear the route, then Undo.**  
  Should: The route comes back.  
  Note: 

## Database (preview)

- [ ] **In the installed app: + Add jobs, Database. Enter your Quickbase details, Test connection.**  
  Should: It says how many jobs it found and which fields it matched, or a clear reason it couldn't connect.  
  Note: 

## Look and feel

- [ ] **Switch the iPhone to Dark Mode.**  
  Should: Everything is readable; the map and sheet go dark.  
  Note: 

- [ ] **Use the app outside in the truck.**  
  Should: Text and buttons are readable and easy to hit.  
  Note: 

- [ ] **Tap into the paste box, build a route, then open Edit job on a stop. Try to pinch or double-tap the list and the form.**  
  Should: Nothing zooms in or slides sideways: the list and forms stay the same size and only scroll up and down. The map still zooms with two fingers.  
  Note: 

## Changes I'd like in the next version

1. 
2. 
3. 
