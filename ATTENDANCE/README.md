# Geo Attendance (Chamaria Group)

Browser app for GPS geo-fenced attendance: Phase 1 now, with Phase 2 (biometric machines) built into the data model.

## What runs today (demo mode)
- `index.html` + `app.js` (UI) + `core.js` (rules + data layer). It's a static site, so it runs on GitHub Pages.
- `API` in `core.js` is backed by `LocalServer`. Data stays in the browser's localStorage, and the OTP shows on screen.
- **It is not secure yet.** In demo mode the rules run in the browser, and a user can bypass them. Use it to try the workflow, not for real attendance.

## Going live: the backend (Firebase, already used by HRMS)
Keep the `API` method names (`requestOtp`, `verifyOtp`, `punch`, `track`, `saveEmployee`, …) and change their bodies so they call the backend:

| Need | Firebase piece |
|---|---|
| Mobile OTP login, Google login | Firebase Auth (Phone + Google providers). Only pre-registered employees are allowed: a `beforeSignIn` blocking function checks `employees` |
| Server-side validation | Cloud Function `punch` (HTTPS callable). It runs `validatePunch()` from `core.js` unchanged, using the office from Firestore, the employee's last fix from Firestore and the server clock, and records the caller's IP from the request |
| Records | Firestore: `employees`, `offices`, `events` (append-only: rules deny update/delete), `samples`, `notes`, `devices`, `syncLogs`, `audit` |
| Photos | Kept only for each day's first check-in and last check-out: when a later check-out arrives, the server deletes the earlier check-out photo. Cloud Storage `attendance/{empId}/{eventId}.jpg`. Only the `punch` function can write. Admins read through signed URLs |
| Location tracking | Callable `track`: the server recomputes inside/outside and the EXIT/ENTRY/GAP events |
| Notifications | Firestore `notes` today; add email/WhatsApp with a trigger on `notes` |

The client never writes to `events` directly. Firestore rules give it read access to its own data only.

## Honest limits
- **Spoofing:** a browser can't prove GPS is real. The checks for accuracy, stale fixes, impossible jumps, frozen and round coordinates raise flags, but they don't prove anything. A rooted phone with a mock-location app can still fool the browser. Android's native app API (`isMock`) can detect this better.
- **Photos:** live `getUserMedia` capture only, with no gallery picker, a timestamp burned into the image, and blank-frame rejection. This does **not** prove the photo shows a live person or confirm who it is. Face match/liveness needs a separate service.
- **Background tracking:** a browser stops reporting location when the page is closed or in the background, especially on iOS. Those periods are recorded as **GAP**, shown as "Not tracked", and never counted as inside. For continuous tracking, build a native Android/iOS app that calls the same `track` endpoint.
- HTTPS is required for GPS and camera. GitHub Pages already uses HTTPS.

## Phase 2: biometric
- Every event has a `source` field (`geo` | `biometric`), and every employee has a `bioId` that maps them to the machine's user ID.
- Every connector converts a machine's punches to `{bioId, time, dir, method}`. `API.importBiometric(deviceId, rows)` de-duplicates on `device:bioId:timestamp`, keeps the machine's original time, and writes a sync log.
- Connector per manufacturer: vendor cloud API, on-site SDK agent (e.g. ZK pull SDK), reading the device's SQL database, or a CSV export. **Check the exact model before buying.** Not every device has an API.
- Summaries merge both sources, because `summarise()` works on the combined event stream.
