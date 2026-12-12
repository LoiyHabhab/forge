# Forge for Android

A [Capacitor](https://capacitorjs.com) app that bundles the complete Forge web app (works fully
offline) plus two native plugins: `ForgeHealth` reads steps, weight and heart rate from
**Health Connect** (Samsung Health and a Galaxy Watch sync into it), and `ForgeNative` handles
file export/share, reminders, rest-timer notifications and vibration.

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
| `hasPermission()` | `{granted: boolean /* steps */, weight: boolean, heart: boolean}` |
| `requestPermission({weight?: boolean, heart?: boolean})` | `{granted, weight, heart}`; always asks for steps, plus weight / heart rate when `true`. If Health Connect is missing/outdated: `{granted: false, weight: false, heart: false, status}` and the Play Store page opens |
| `getSteps({start: 'YYYY-MM-DD', end: 'YYYY-MM-DD'})` | `{days: [{d: 'YYYY-MM-DD', steps: number}]}`: one entry per local day, inclusive, `0` when no data |
| `getWeight({start, end})` | `{records: [{d: 'YYYY-MM-DD', kg: number}]}`: latest weigh-in per local day, days with data only, ascending |
| `getHeartRate({start, end})` | `{days: [{d, avg, min, max}]}` (bpm): days with data only, ascending |
| `openSettings()` | `{}` after opening Health Connect settings |

Ranges are capped at 400 days. Reads reject with code `PERMISSION_DENIED`, `UNAVAILABLE`,
`BAD_ARGS` or `HEALTH_ERROR`. Health Connect only returns data from 30 days before a
permission was first granted onwards, and only while the app is in the foreground.

### `ForgeNative` (`window.Capacitor?.Plugins?.ForgeNative`)

| Call | Resolves to |
| --- | --- |
| `saveFile({name, mime, text})` | `{saved: true, path}`: Android 10+ writes to the public Downloads folder (`path` = `Download/<name>`, MediaStore may add ` (1)`); Android 8-9 writes to the app's external files dir (absolute path) |
| `pruneFiles({prefix, keep})` | `{deleted}`: deletes this app's own saved files whose name starts with `prefix`, keeping the newest `keep` (used to keep the last 3 weekly `forge-auto-backup-*.json` files) |
| `shareFile({name, mime, text})` | `{shared: true}` once the share sheet is open |

Both file calls also accept `base64` instead of `text` for binary files (progress-report PNG, photo JPEG copies).
| `requestNotificationPermission()` | `{granted}` (asks POST_NOTIFICATIONS on Android 13+) |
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

Events (`ForgeNative.addListener(name, cb)`):
- `route` → `{route}` when a widget is tapped while the app is already running (otherwise use `getLaunchRoute()` on start).
- `workoutAction` → `{id, at}` when a workout notification button is tapped (phone or watch) and the app is alive.
  Taps are *also* queued for `consumeActions()`; dedupe by `at`.

**Widget data** (`setWidgetData`):
`{name, streak, trainedToday, todayTitle, todaySub, todayType: 'lift'|'cardio'|'rest', todayDone, todayRoute,
week: [7 × {l: 'M', s: 'done'|'planned'|'rest'|'today'|'missed'}], steps, stepsGoal, goalPct (0..1), weightText}`.
Widgets: **Streak** (2×2, animated mascot "Blaze", 8 frames at 250 ms: grey "ready?" at 0, celebrating when
`trainedToday`, otherwise curling a dumbbell during the day and sleepy from 18:00 with "Train today to keep it!";
champion belt from a 7-day streak, crown + gold glow from 30) and **Today** (4×2: title/sub, week dots, steps ring,
Start button opening `todayRoute`, "Completed ✓ nice work" when `todayDone`). If the snapshot is
from an earlier day the widgets stop claiming "trained today" and ask to open the app. They redraw
on each push, on app start and every 30 min. Mascot art: `scripts/gen-widget-art.py` renders `js/mascot.js` (the in-app mascot) to WebP frames in
`res/drawable-nodpi` and writes `MascotFrames.kt`; run it locally (needs Pillow + Playwright) and commit the output.

**Workout notification** `w` = `{title, exercise, detail, setLabel, restEndsAtEpochMs: number|null,
actions: [{id, label}] (max 3), ongoing?: boolean (default true)}`. Silent channel `workout`; when
`restEndsAtEpochMs` is in the future it shows a self-ticking countdown. Tapping the body opens the
app. Galaxy Watch shows it through normal notification mirroring (no Wear app); Wear OS usually
does not mirror *ongoing* notifications, so pass `ongoing: false` if it doesn't appear on the watch.

Notifications use the `reminders` channel and open the app when tapped. Alarms are inexact
(`setAndAllowWhileIdle`, no exact-alarm permission) on Android 12+, so a reminder or rest-timer
alert can arrive a little late while the phone is idle; Android 8-11 fire exactly.

## Local build

Needs Node 24+, JDK 21 and the Android SDK:

```sh
npm ci
npm run sync
cd android && ./gradlew assembleRelease   # -> app/build/outputs/apk/release/app-release.apk
```
