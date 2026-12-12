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
- CI (`.github/workflows/pages.yml`) runs `npm ci && npm run sync && ./gradlew assembleRelease`,
  signs with `forge-release.keystore` (personal sideload key, password `forgegym`, alias `forge`)
  and publishes the APK next to the web app.

## Install

1. On the phone open <https://loiyhabhab.github.io/gym-app/forge.apk> and allow "install unknown
   apps" for your browser when asked. To update, download and install it again over the old one.
2. Android 9–13: install **Health Connect** from the Play Store (the app opens it for you).
   Android 14+: it is built in.
3. In Samsung Health: Settings → Health Connect → allow Samsung Health to write Steps.
4. When Forge asks to connect steps, allow **Steps** on the Health Connect screen.

## JS contract

Available only inside the app. All methods return promises.

### `ForgeHealth` (`window.Capacitor?.Plugins?.ForgeHealth`)

| Call | Resolves to |
| --- | --- |
| `isAvailable()` | `{available: boolean, status: 'available' \| 'not_installed' \| 'update_required' \| 'unsupported'}` |
| `hasPermission()` | `{granted: boolean /* steps */, weight, heart, sleep, writeExercise, writeWeight}` |
| `requestPermission({steps?, weight?, heart?, sleep?, writeExercise?, writeWeight?})` | same shape as `hasPermission`; asks for steps unless `steps: false`, plus every other permission passed as `true`. If Health Connect is missing/outdated: all `false` plus `status`, and the Play Store page opens |
| `getSteps({start: 'YYYY-MM-DD', end: 'YYYY-MM-DD'})` | `{days: [{d: 'YYYY-MM-DD', steps: number}]}`: one entry per local day, inclusive, `0` when no data |
| `getWeight({start, end})` | `{records: [{d: 'YYYY-MM-DD', kg: number}]}`: latest weigh-in per local day, days with data only, ascending |
| `getHeartRate({start, end})` | `{days: [{d, avg, min, max}]}` (bpm): days with data only, ascending |
| `getSleep({start, end})` | `{nights: [{d: 'YYYY-MM-DD', mins}]}`: per local day the sleep *ended* on, the longest session (main sleep, not naps) minus awake/out-of-bed stages. Needs `sleep` |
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
| `vibrate({pattern: [ms, ...]})` | `{vibrated: boolean}`; same meaning as `navigator.vibrate` (on, off, on, ...) |
| `setWidgetData(data)` | `{}`; stores the snapshot and redraws all widgets (see below) |
| `getLaunchRoute()` | `{route: string \| null}`: route from the widget tap that launched the app, returned once |
| `showWorkout(w)` / `updateWorkout(w)` | `{shown: boolean}` (`false` = notifications not allowed) |
| `hideWorkout()` | `{}` |
| `consumeActions()` | `{actions: [{id, at}]}`: every workout-notification button tap since the last call, oldest first; clears the queue |
| `consumeQuickActions()` | `{actions: [{id: 'water', at}]}`: Quick-log widget taps since the last call, oldest first; clears the queue (separate from the workout queue) |

Events (`ForgeNative.addListener(name, cb)`):
- `route` → `{route}` when a widget or launcher shortcut is tapped while the app is already running (otherwise use `getLaunchRoute()` on start).
- `quickAction` → `{id, at}` when a Quick-log widget button is tapped and the app is alive. The tap is also queued;
  the web app reacts by calling `consumeQuickActions()` (never applying the event alone), so a tap is applied exactly once
  even if the app is killed right after.
- `workoutAction` → `{id, at}` when a workout notification button is tapped (phone or watch) and the app is alive.
  Taps are *also* queued for `consumeActions()`; dedupe by `at`.

**Widget data** (`setWidgetData`):
`{name, streak, trainedToday, todayTitle, todaySub, todayType: 'lift'|'cardio'|'rest', todayDone, todayRoute,
week: [7 × {l: 'M', s: 'done'|'planned'|'rest'|'today'|'missed'}], steps, stepsGoal, goalPct (0..1), weightText,
water (litres today), waterGoal, activeWorkout}`.
Widgets: **Streak** (2×2, animated mascot "Blaze", 8 frames at 250 ms: grey "ready?" at 0, celebrating when
`trainedToday`, otherwise curling a dumbbell during the day and sleepy from 18:00 with "Train today to keep it!";
champion belt from a 7-day streak, crown + gold glow from 30) and **Today** (4×2: title/sub, week dots, steps ring,
Start button opening `todayRoute`, "Completed ✓ nice work" when `todayDone`) and **Quick log** (2×1, `ForgeQuick.kt`):
"+250 ml" (water so far / goal) logs a glass *without opening the app*: the tap is queued natively, the widget adds
today's queued taps to the snapshot so the count updates at once, and the app applies the queue on its next
start/resume (to the day of the tap). The second button is context-aware: **Start** (`/do/start`), **Resume** while a
workout is unfinished, **Weigh in** on rest days (`/do/weight`), **Done ✓** once trained; "Open" without a fresh snapshot. If the snapshot is
from an earlier day the widgets stop claiming "trained today" and ask to open the app. They redraw
on each push, on app start and every 30 min. Mascot art: `scripts/gen-widget-art.py` renders `js/mascot.js` (the in-app mascot) to WebP frames in
`res/drawable-nodpi` and writes `MascotFrames.kt`; run it locally (needs Pillow + Playwright) and commit the output.

**Workout notification** `w` = `{title, exercise, detail, setLabel, restEndsAtEpochMs: number|null,
actions: [{id, label}] (max 3), ongoing?: boolean (default true)}`. Silent channel `workout`; when
`restEndsAtEpochMs` is in the future it shows a self-ticking countdown. Tapping the body opens the
app. Galaxy Watch shows it through normal notification mirroring (no Wear app); Wear OS usually
does not mirror *ongoing* notifications, so pass `ongoing: false` if it doesn't appear on the watch.

Notifications use the `reminders` channel and open the app when tapped.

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
cd android && ./gradlew assembleRelease   # -> app/build/outputs/apk/release/app-release.apk
```
