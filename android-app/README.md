# Forge for Android

A [Capacitor](https://capacitorjs.com) app that bundles the complete Forge web app (works fully
offline) plus two native plugins: `ForgeHealth` reads steps, weight, heart rate and (opt-in) sleep
from **Health Connect** (Samsung Health and a Galaxy Watch sync into it) and can (opt-in) write finished
workouts and weigh-ins back, and `ForgeNative` handles file export/share, reminders, rest-timer
notifications, vibration, three home-screen widgets and the launcher shortcuts.

## How it works

- `npm run web` (`scripts/copy-web.mjs`) copies the web app from the repo root into `www/`
  (same files as the Pages site: everything except `dev/`, `android-app/`, `.github/`,
  `node_modules`, `*.md`). `npm run sync` does that and then `cap sync android`, which packs it
  into the APK. The app serves it from `https://localhost` inside the WebView.
- Updates ship as a new APK: every push to `main` rebuilds it (versionCode = workflow run number)
  with the same signing key, so the new APK installs over the old one and keeps your data.
- System bars: Capacitor's SystemBars inset handling is off (`plugins.SystemBars.insetsHandling:
  "disable"`); `MainActivity.setUpSystemBars()` pads the window for status/navigation bars, display
  cutout and keyboard and hands the WebView zero insets, so the page never draws under the bars and
  `env(safe-area-inset-*)` is 0. Bars are transparent over `#0a0f1e` with light icons.
- CI stamps `window.FORGE_BUILD = '<run number> · <short sha>'` into the copied `index.html` (APK and
  Pages), via `scripts/inject-build.mjs`.
- Note: app data (localStorage) lives under the app's own origin, separate from the browser PWA.
- `android/app/src/main/java/app/forge/gym/ForgeHealthPlugin.kt` is the bridge; it is registered in
  `MainActivity.java`. Steps are aggregated per local calendar day with
  `aggregateGroupByPeriod(StepsRecord.COUNT_TOTAL)`, so Health Connect de-duplicates phone + watch.
- CI (`.github/workflows/pages.yml`) runs `npm ci && npm run sync && ./gradlew :app:assembleRelease`
  (phone) and, in a separate job, `./gradlew :wear:assembleRelease` (Galaxy Watch), signs both with
  `forge-release.keystore` (personal sideload key, password `forgegym`, alias `forge`) and, from `main` only,
  publishes `forge.apk` and `forge-wear.apk` next to the web app.

## Install

1. On the phone open <https://loiyhabhab.github.io/gym-app/forge.apk> and allow "install unknown
   apps" for your browser when asked. To update, download and install it again over the old one.
2. Android 9–13: install **Health Connect** from the Play Store (the app opens it for you).
   Android 14+: it is built in.
3. In Samsung Health: Settings → Health Connect → allow Samsung Health to write Steps.
4. When Forge asks to connect steps, allow **Steps** on the Health Connect screen.
5. Optional, Galaxy Watch: install `forge-wear.apk` on the watch with adb, see
   [Install the watch app without the Play Store](#install-the-watch-app-without-the-play-store).

## JS contract

Available only inside the app. All methods return promises.

### `ForgeHealth` (`window.Capacitor?.Plugins?.ForgeHealth`)

| Call | Resolves to |
| --- | --- |
| `isAvailable()` | `{available: boolean, status: 'available' \| 'not_installed' \| 'update_required' \| 'unsupported'}` |
| `hasPermission()` | `{granted: boolean /* steps */, weight, heart, sleep, bodyFat, leanMass, restingHeart, hrv, writeExercise, writeWeight}` |
| `requestPermission({steps?, weight?, heart?, sleep?, bodyFat?, leanMass?, restingHeart?, hrv?, writeExercise?, writeWeight?})` | same shape as `hasPermission`; asks for steps unless `steps: false`, plus every other permission passed as `true`. If Health Connect is missing/outdated: all `false` plus `status`, and the Play Store page opens |
| `getSteps({start: 'YYYY-MM-DD', end: 'YYYY-MM-DD'})` | `{days: [{d: 'YYYY-MM-DD', steps: number}]}`: one entry per local day, inclusive, `0` when no data |
| `getWeight({start, end})` | `{records: [{d: 'YYYY-MM-DD', kg: number}]}`: latest weigh-in per local day, days with data only, ascending |
| `getHeartRate({start, end})` | `{days: [{d, avg, min, max}]}` (bpm): days with data only, ascending |
| `getSleep({start, end})` | `{nights: [{d: 'YYYY-MM-DD', mins, bed, wake, deep?, rem?, light?, awake?}]}`: per local day the sleep *ended* on, the longest session (main sleep, not naps) minus awake/out-of-bed/awake-in-bed stages. `bed`/`wake` = clock time in minutes from local midnight folded into -720..719 (23:00 → -60). Stage minutes only when the source records stages. Needs `sleep` |
| `getBodyFat({start, end})` | `{records: [{d, pct}]}`: latest reading per local day. Needs `bodyFat` |
| `getLeanMass({start, end})` | `{records: [{d, kg}]}`: latest reading per local day. Needs `leanMass` |
| `getRestingHeartRate({start, end})` | `{days: [{d, bpm}]}`: mean of the day's `RestingHeartRateRecord`s, days with data only. Needs `restingHeart` |
| `getHrv({start, end})` | `{days: [{d, ms}]}`: median RMSSD of the day's records, days with data only. Needs `hrv` |
| `writeWorkout({id, startEpochMs, endEpochMs, kind, title})` | `{written: true}`; inserts an `ExerciseSessionRecord` (`kind`: `strength` \| `walking` \| `biking` \| `running` \| `rowing` \| `elliptical` \| `stairs` \| other). `id` is the clientRecordId, so re-writing the same workout replaces it. Needs `writeExercise` |
| `writeWeight({id, kg, atEpochMs})` | `{written: true}`; inserts a `WeightRecord` (manual entry); `id` = one per day, later edits replace it. Needs `writeWeight` |
| `openSettings()` | `{}` after opening Health Connect settings |

Ranges are capped at 400 days. Reads and writes reject with code `PERMISSION_DENIED`, `UNAVAILABLE`,
`BAD_ARGS` or `HEALTH_ERROR`. Health Connect only returns data from 30 days before a
permission was first granted onwards, and only while the app is in the foreground.

**Opt-in extras** (Settings → *Health Connect extras*, `js/nativeui.js`, both off by default):
- *Save workouts & weigh-ins*: asks only for the two write permissions. From then on every workout
  finished in Forge (its log id encodes the finish time; only logs < 6 h old, so restores never back-fill)
  is written once (`settings.hcWritten` remembers ids; failures retry after 10 min), and weights
  entered in Forge for today/yesterday are written. Weights that `health.js` imports *from* Health
  Connect are skipped (`importingWeights` flag), so nothing echoes back.
- *Use sleep from your watch*: asks for READ_SLEEP; last night's duration is cached in
  `settings.hcSleepLast` and shown under "Sleep last night" in the pre-workout check-in as a hint
  (≈ Poor < 6 h, OK 6–7 h, Great ≥ 7 h by length alone). It never selects an answer or changes the
  readiness logic; the user still picks.
- *Resting heart rate* (READ_RESTING_HEART_RATE + READ_HEART_RATE), *HRV* (READ_HEART_RATE_VARIABILITY) and *Body fat
  from your scale* (READ_BODY_FAT + READ_LEAN_BODY_MASS): each toggle asks only for its own permissions; a partial grant
  is used as far as it goes (no resting-HR records, e.g. from Samsung Health → each day's lowest heart rate is used
  instead). `health.js syncRecovery()` (on start/resume, at most every 10 min) stores daily summaries only on
  `s.daily[d]` (`sleepMin, bed, wake, deepMin, remMin, lightMin, awakeMin, rhr, hrLow, hrv, bodyFat, leanKg`; `hcx` lists
  the imported keys, so values the user typed are never overwritten) and adds scale body fat to the body measurements
  (`{d, bf, bfSrc: 'hc'}`) on days without one; `settings.hcBfDays` remembers imported days so a deleted reading is not
  re-added. They feed the Recovery page (`#/recovery`, `js/recovery.js`, scoring in `js/recoverylogic.js`).

### `ForgeNative` (`window.Capacitor?.Plugins?.ForgeNative`)

| Call | Resolves to |
| --- | --- |
| `saveFile({name, mime, text})` | `{saved: true, path}`: Android 10+ writes to the public Downloads folder (`path` = `Download/<name>`, MediaStore may add ` (1)`); Android 8-9 writes to the app's external files dir (absolute path) |
| `pruneFiles({prefix, keep})` | `{deleted}`: deletes this app's own saved files whose name starts with `prefix`, keeping the newest `keep` (used to keep the last 3 weekly `forge-auto-backup-*.json` files) |
| `shareFile({name, mime, text})` | `{shared: true}` once the share sheet is open |

Both file calls also accept `base64` instead of `text` for binary files (progress-report PNG, photo JPEG copies).
| `requestNotificationPermission()` | `{granted}` (asks POST_NOTIFICATIONS on Android 13+) |
| `getReminderHealth()` | `{notifications, channel, exactAlarms, battery, samsung, sdk}`: everything that can silently stop reminders (`battery` = ignoring battery optimisation) |
| `openSystemSettings({target})` | `{opened}`; `target`: `notifications` \| `channel` (the Reminders channel) \| `exactAlarm` \| `battery` (system "stop optimising" dialog, falls back to the list) \| `app`; always falls back to the app-info screen |
| `hasNotificationPermission()` | `{granted}` (notifications enabled for the app) |
| `scheduleReminders({reminders: [{id, hour, minute, days, title, body}]})` | `{scheduled: n}`; replaces all reminders. `days` = ISO weekdays 1 (Mon)..7 (Sun), empty = daily. Survive reboot |
| `cancelReminders()` | `{}` |
| `notifyAt({id, atEpochMs, title, body})` | `{}`; one-off notification (e.g. rest timer done), same `id` replaces |
| `cancelNotify({id})` | `{}`; cancels the alarm and removes the notification if shown |
| `vibrate({pattern: [ms, ...] \| ms})` | `{vibrated: boolean}`; same meaning as `navigator.vibrate` (on, off, on, ...; all zeros = stop) |
| `setWidgetData(data)` | `{}`; stores the snapshot and redraws all widgets (see below) |
| `getLaunchRoute()` | `{route: string \| null}`: route from the widget tap that launched the app, returned once |
| `showWorkout(w)` / `updateWorkout(w)` | `{shown: boolean}` (`false` = notifications not allowed) |
| `hideWorkout()` | `{}` |
| `consumeActions()` | `{actions: [{id, at}]}`: workout-notification / watch taps that no live listener received (last 6 h), oldest first; clears the queue |
| `consumeQuickActions()` | `{actions: [{id: 'water' \| 'startToday', at}]}`: Quick-log widget taps (and the watch's idle **Start**) since the last call, oldest first; clears the queue (separate from the workout queue) and the "Start your workout" phone notification |

Events (`ForgeNative.addListener(name, cb)`):
- `route` → `{route}` when a widget or launcher shortcut is tapped while the app is already running (otherwise use `getLaunchRoute()` on start).
- `quickAction` → `{id, at}` when a Quick-log widget button is tapped and the app is alive. The tap is also queued;
  the web app reacts by calling `consumeQuickActions()` (never applying the event alone), so a tap is applied exactly once
  even if the app is killed right after.
- `workoutAction` → `{id, at}` when a workout notification button is tapped (phone or watch) and a JS listener is
  registered (the workout screen is open). Otherwise the tap is queued for `consumeActions()` instead — never both, so a
  tap is applied exactly once. Queued taps older than 6 h are dropped. The web app additionally ignores any tap whose
  `at` is not newer than the last applied one (`active.actAt`) or older than the workout, so a tap is applied once
  even if an older APK delivers it twice.

**Widget data** (`setWidgetData`):
`{name, streak, trainedToday, todayTitle, todaySub, todayType: 'lift'|'cardio'|'rest', todayDone, todayRoute,
week: [7 × {l: 'M', s: 'done'|'planned'|'rest'|'today'|'missed'}], steps, stepsGoal, goalPct (0..1), weightText,
water (litres today), waterGoal, activeWorkout, startLabel}`. `startLabel` (watch idle screen): `'Start <session name>'`,
`'Start cardio'`, `'Resume workout'` while one is unfinished, or `null` (rest day / today's session already logged).
Widgets: **Streak** (2×2, animated mascot "Blaze", 8 frames at 250 ms: grey "ready?" at 0, celebrating when
`trainedToday`, otherwise curling a dumbbell during the day and sleepy from 18:00 with "Train today to keep it!";
champion belt from a 7-day streak, crown + gold glow from 30) and **Today** (4×2: title/sub, week dots, steps ring,
Start button opening `todayRoute`, "Completed ✓ nice work" when `todayDone`) and **Quick log** (2×1, `ForgeQuick.kt`):
"+250 ml" (water so far / goal) logs a glass *without opening the app*: the tap is queued natively, the widget adds
today's queued taps to the snapshot so the count updates at once, and the app applies the queue on its next
start/resume (to the day of the tap). The second button is context-aware: **Start** (`/do/start`), **Resume** while a
workout is unfinished, **Weigh in** on rest days (`/do/weight`), **Done ✓** once trained; "Open" without a fresh snapshot. If the snapshot is
from an earlier day the widgets stop claiming "trained today" and ask to open the app. They redraw
on each push, on app start, at 18:00 and just after midnight (a non-waking alarm, so the widgets never wake the
phone), with a 6 h `updatePeriodMillis` fallback. On Android 12+ the Streak widget hands the launcher both layouts
(2×1 wide, 2×2 tall) and the launcher picks the one that fits. The mascot `ViewFlipper` animates only while the
home screen is visible and the screen is on (the platform stops it otherwise). Mascot art: `scripts/gen-widget-art.py` renders `js/mascot.js` (the in-app mascot) to WebP frames in
`res/drawable-nodpi` and writes `MascotFrames.kt`; run it locally (needs Pillow + Playwright) and commit the output.

**Workout notification** `w` = `{title, exercise, detail, setLabel, restEndsAtEpochMs: number|null,
actions: [{id, label}] (notification: first 3; watch: up to 4), ongoing?: boolean (default true), phase?, note?,
summary?, timerStartEpochMs?, timerElapsedMs?}`. Silent channel `workout`; when
`restEndsAtEpochMs` is in the future it shows a self-ticking countdown; `timerStartEpochMs` (cardio) a count-up.
`phase`: `ex` (sets/rest: `setdone`, `skiprest`, `rest+30`, `nextex`) · `feel` ("How did X feel?": `feel:easy`,
`feel:good`, `feel:hard`, + `skiprest` while resting) · `done` (`summary: {mins, sets, volume, prs}`, `finish` = Save) ·
`cardio` (`cstart`/`cpause`, `cfinish`). `note`: a short confirmation for the watch (e.g. "No answer — counted as “Just
right”"). Notification buttons and watch buttons are the same ids and go through the same `workoutAction` path. Tapping the body opens the
app. Galaxy Watch shows it through normal notification mirroring (and the Forge watch app, below, shows the same data); Wear OS usually
does not mirror *ongoing* notifications, so pass `ongoing: false` if it doesn't appear on the watch.

Notifications use the `reminders` channel and open the app when tapped.

### `ForgeNative` → Galaxy Watch app

| Call | Resolves to |
| --- | --- |
| `getWatchStatus()` | `{available, connected, watchName: string\|null, appInstalled, reason?}`; `available: false` = no Google Play services / Wear OS support on the phone; `appInstalled` = the Forge watch app is reachable (capability `forge_watch`) |
| `syncWatch()` | `{}`; re-sends the current state to the watch |

Used by Settings → **Galaxy Watch** (`js/watchui.js`, Android app only): status chip, "Sync now", the install steps
below and a download link to `forge-wear.apk`.

## Galaxy Watch app (Wear OS)

`android/wear` is a small Wear OS app (Kotlin, plain Views + a Tile, minSdk 30 = Wear OS 3+, i.e. Galaxy Watch4 and
newer). CI builds it as **forge-wear.apk**, signed with the same throwaway key and with the same applicationId
(`app.forge.gym`) as the phone APK; the Wearable Data Layer only connects apps that match on both.

A whole workout can be done from the watch with the phone in a pocket (Forge open in the background):

- **Idle**: today's plan (or rest day), streak, steps vs goal, water with **+250 ml**, and a **▶ Start Full Body A** /
  **▶ Start cardio** button (**▶ Resume workout** while one is unfinished; hidden on rest days and once today's session
  is logged). After saving it shows **Done today ✓**.
- **Start** (`startToday`): the phone starts today's workout exactly like the Today screen's Start button, minus the
  blocking screens — no readiness check-in (a check-in already done today still applies), no warm-up gate (warm-up
  sets are still in the list), cardio timer running — and pushes the first set to the watch at once. Resume skips the
  check-in screen too.
- **Sets** (phase `ex`): workout name and exercise x/y, current exercise, set x/y with target weight × reps, a rest ring
  around the screen edge with a big countdown, **Done set ✓**, **Skip rest**, **+30 s**, **Next ›**. The last set of an
  exercise moves on by itself (like the phone's auto-advance) and starts the rest before the next exercise.
- **How did it feel?** (phase `feel`): **💪 Just right / 😌 Too easy / 🥵 Too hard** on the watch while that rest runs,
  plus the usual sheet on the phone. Either answer closes the other. Unanswered when the rest ends (or is skipped) it
  is counted as **Just right** (`good`, which the progression engine treats like no signal — never a weight jump) and
  the watch says so. After the last exercise (no rest) the default applies after 90 s or on Save. When the last set was
  ticked *on the phone*, the phone keeps its old blocking sheet; the watch mirrors it, and it defaults after 90 s.
- **Done** (phase `done`): "Workout complete 🎉", minutes · sets · volume · PRs, **Save & finish** — the same `saveLog()`
  as the phone's Save button (same log entry: sets, feel, volume, PRs, week, readiness flag; streak/milestones and
  Health Connect write-back follow from the log as usual). No Discard on the watch (use the phone).
- **Cardio** (phase `cardio`): count-up timer, **Pause / Resume**, **Finish** → effort question (same default rules).
- **Tile** "Forge workout": current exercise and set (plus the clock time the rest ends), "how did it feel?", "complete —
  tap to save", or today's plan, streak, steps and the Start label; tap opens the app. Static text only (no live
  countdown in the tile). No watch-face complication.
- **Banner** "Open Forge on phone" when the Forge phone app is not running (taps are still saved and applied when you
  open it), "Tap “Start workout” on your phone" after a Start the phone could not apply by itself, "Phone not connected"
  when no phone is reachable, "No answer" if a tap got no update within 5 s, and "… to refresh" when the snapshot is
  from an earlier day.

**Transport** (`app/.../ForgeWear.kt` ↔ `wear/.../WatchState.kt`):
- Phone → watch: one DataItem `/forge/state`, key `json` = `{v, ts, appAlive, workout, today, notice}`. `workout` is
  the payload JS passes to `showWorkout`/`updateWorkout` (`null` after `hideWorkout`); `today` is the widget snapshot
  from `setWidgetData` (+ water taps not applied yet, + the day it was saved, + `startLabel`, `activeWorkout`);
  `notice` is a 2-minute message (see Start). Published on every change, on app start and when the app's bridge is
  destroyed (`appAlive: false`). DataItems persist, so the watch shows the last state even when the phone app is
  closed. On Save the web app pushes the widget snapshot *before* hiding the workout, so the watch goes straight to
  "Done today ✓".
- Watch → phone: messages `/forge/action` (payload = action id) and `/forge/hello` (on every watch-app resume; the
  phone re-publishes, which also refreshes `appAlive`). `ForgeWearListenerService` (started by Play services even if
  the app is closed) routes `setdone | skiprest | rest+30 | nextex | feel:* | finish | cstart | cpause | cfinish` into
  the **workout-notification path**: the `workoutAction` event if the workout screen is listening, otherwise the
  `consumeActions()` queue (never both). `water` and `startToday` go into the **Quick-log widget path** (queued +
  `quickAction` → `consumeQuickActions()`), so they are applied exactly once (`startToday` also once per tap via
  `s.watchAt`, and ignored when older than 30 min).
- **Start when the app is not running:** Android 10+ does not let a background service (the Wear listener) open an
  Activity, so the phone cannot bring Forge up by itself. If the web app is not alive and listening, the tap stays
  queued, the phone posts a heads-up notification **"Start your workout ⌚ — Tap to open Forge"** (Reminders channel,
  auto-dismissed after 30 min, removed when the app starts) and the watch shows "Tap “Start workout” on your phone".
  Opening Forge (from that notification or anyhow within 30 min) starts the workout and the watch takes over. Without
  notification permission the watch says "Open Forge on your phone to start".
- **Background limits (honest):** everything after Start needs the Forge WebView to stay alive in the background.
  There is no foreground service, so a phone that kills or freezes background apps (Samsung "Sleeping/Deep sleeping
  apps", battery optimisation, Android's cached-app freezer) can delay taps until Forge is opened again; nothing is
  lost (taps are queued and applied once, in order), but the watch then shows "No answer"/"Open Forge on phone".
  Settings → Reminders → "Reminders not arriving?" (battery: unrestricted) helps. Timers in a backgrounded WebView can
  be throttled, so a "Just right" default may only be applied at the next watch tap — that tap applies it first.
- Without Google Play services or a paired watch every call fails quietly. The phone notification is still mirrored
  to the watch as before, so with the app installed you may see both; that's expected.

### Install the watch app without the Play Store

You need a computer (Windows, Mac or Linux) once. Phone and watch apps must both come from this site.

1. On the computer install Google's **SDK Platform-Tools** (contains `adb`) and download
   <https://loiyhabhab.github.io/gym-app/forge-wear.apk>.
2. **Watch:** Settings → About watch → Software information → tap **Software version** 5 times until "Developer mode
   turned on".
3. **Watch:** Settings → Developer options → turn on **ADB debugging** and **Wireless debugging**. Put the watch and
   the computer on the same Wi-Fi (if the watch shows no IP address, connect it to Wi-Fi in Settings → Connections;
   briefly turning Bluetooth off forces it onto Wi-Fi).
4. **Watch:** Wireless debugging → **Pair new device**. On the computer: `adb pair 192.168.x.x:PAIRPORT` and type the
   6-digit code shown on the watch.
5. On the computer: `adb connect 192.168.x.x:PORT` (the address on the main Wireless debugging screen, a different
   port from pairing), then `adb install -r forge-wear.apk`. Check with `adb devices` if it complains.
6. Turn Wireless debugging off again (it drains the battery). Open **Forge** from the watch's app list. Tile: swipe left from the watch
   face to the end of the tiles, tap **+ Add tile** and pick **Forge workout**.

**Limitation:** a Play-less install never updates itself. To update, download the new `forge-wear.apk` and repeat
step 5 (pairing is usually remembered; `-r` keeps the app's data). Update the phone APK as usual.

### What is verified where (watch)

CI compiles and signs the watch APK (`:wear:assembleRelease`, separate job; a failing watch build does not block the
phone APK or the Pages deploy). The Settings card is tested in Chromium with a mocked `ForgeNative`. The web side of the
watch-only workout is tested by `dev/test-watch-flow.mjs` (Chromium, mocked `ForgeNative` that routes taps like
`ForgeWear.kt`, fake clock): Start → every set → feel answered on the watch / on the phone / defaulted when the rest
ends → Save & finish, asserting the saved log equals the same workout done on the phone, no sheet left open, duplicate
and replayed taps applied once, the queued Start on app launch (and ignored after 30 min), Resume past the check-in,
the phone-mode sheet mirrored and defaulted, and a cardio day. **Nothing of the
watch app has run on a real watch or emulator yet**: Data Layer delivery, the listener services waking up, the layout
on a round 40/44 mm screen, the haptic, the tile and the adb install steps all need an on-device check.

### Reminder / rest-timer reliability (Android 12–14)

- **Exact alarms**: `setExactAndAllowWhileIdle` whenever `canScheduleExactAlarms()` (always on 8–11). Android 12–12L:
  `SCHEDULE_EXACT_ALARM` (`maxSdkVersion 32`, pre-granted there); 13+: `USE_EXACT_ALARM` (granted at install, cannot be
  revoked). Google Play only allows `USE_EXACT_ALARM` for alarm/calendar apps — fine for this sideloaded APK, but it
  would need revisiting before any Play release. If exact alarms are unavailable, alarms fall back to inexact
  `setAndAllowWhileIdle` (may be minutes late in Doze).
- **Re-arming**: `ForgeBootReceiver` re-creates alarms from SharedPreferences on `BOOT_COMPLETED`,
  `MY_PACKAGE_REPLACED` (app update), time/time-zone change and `SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED`; the
  plugin also re-arms on every app start (a Samsung "force stop" or deep sleep clears alarms without any broadcast).
  One-off alerts (rest timer) whose time passed while the phone was off are dropped. The web app additionally
  re-sends the reminder list 1.5 s after start.
- **Notification permission** (13+) is requested when a reminder is switched on; the channel is created at plugin load.
- **Settings → Reminders → "Reminders not arriving? Fix it"** (`getReminderHealth` / `openSystemSettings`): checklist for
  notifications, the Reminders channel, exact alarms and battery optimisation, each with a button to the right system
  screen (re-checked when you come back), a Samsung "Never sleeping apps" tip and a 5-second test notification.
  `REQUEST_IGNORE_BATTERY_OPTIMIZATIONS` is declared so the battery button can show the system dialog directly.

### Launcher shortcuts

Long-press the Forge icon: **Workout** (`/do/start`: resumes an unfinished workout, otherwise starts today's lift or
cardio; rest day / already trained → Today with a note), **Weight** (`/do/weight`: Today + the weight sheet), **Food**
(`/food`), **Water** (`/do/water`: +250 ml and a toast with today's total, no navigation). They are *dynamic* shortcuts
(`ForgeShortcuts.kt`, published at every app start, so they appear after the first launch) because static XML
shortcuts launch with `FLAG_ACTIVITY_CLEAR_TASK`, which would reload the WebView. They use the widget intent shape
(`EXTRA_ROUTE`); `forge://route/<path>` data URIs are accepted too. `/do/*` routes are actions handled by
`js/nativeui.js` (registered through `onRouteAction` in `js/native.js`); without a profile they are ignored.

### Splash & icon

`AppTheme.NoActionBarLaunch` sets `windowSplashScreenBackground` (#0A0F1E) and the dumbbell foreground as the
splash icon (compat attributes, plus the platform ones in `values-v31`), so Android 12+ shows a navy splash instead of
the device default; Android 8–11 keep the full-screen `splash.png`. The adaptive icon has a `<monochrome>` layer
(`drawable/ic_launcher_monochrome.xml`) for Android 13+ themed icons.

### What is verified where

CI (`assembleRelease`) is the only compile check: there is no Android SDK in the dev sandbox. The JS side is tested
in Chromium with a mocked `window.Capacitor.Plugins` (shortcut routes, widget queue de-duplication, the settings sheet,
the Health Connect write/echo guard, the sleep hint). None of it has been run on a phone yet: widget layout at real
cell sizes, shortcut icons, splash appearance, exact-alarm timing, the battery dialog and real Health Connect writes
need an on-device check.

## Local build

Needs Node 24+, JDK 21 and the Android SDK:

```sh
npm ci
npm run sync
cd android && ./gradlew :app:assembleRelease   # -> app/build/outputs/apk/release/app-release.apk
./gradlew :wear:assembleRelease                 # -> wear/build/outputs/apk/release/wear-release.apk
```
