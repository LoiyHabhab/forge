package app.forge.gym

import android.Manifest
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.getcapacitor.JSObject
import com.google.android.gms.wearable.CapabilityClient
import com.google.android.gms.wearable.MessageEvent
import com.google.android.gms.wearable.PutDataMapRequest
import com.google.android.gms.wearable.Wearable
import com.google.android.gms.wearable.WearableListenerService
import org.json.JSONArray
import org.json.JSONObject

/**
 * Bridge to the Forge Wear OS app (android-app/android/wear) over the Wearable Data Layer.
 *
 * Phone → watch: one DataItem "/forge/state" (key "json") with the current workout notification spec
 * (exactly what JS passed to showWorkout/updateWorkout, or null after hideWorkout), today's widget
 * snapshot (setWidgetData) and whether the Forge app is running. Re-published on every change.
 *
 * Watch → phone: messages "/forge/action" (payload = action id) and "/forge/hello". Workout ids go
 * through the same path as workout-notification buttons (workoutAction event / consumeActions
 * queue); "water" and "startToday" go through the Quick-log widget path (quickAction /
 * consumeQuickActions). So the web app handles watch taps identically and nothing is lost while the
 * app is closed. "startToday" needs the web app: if it is not running (or not listening) the phone
 * shows a "Tap to start" notification, because Android 10+ does not let a background service open
 * an Activity; the queued tap is applied when the app opens (the web app ignores it after 30 min).
 *
 * Everything here is best-effort: without Google Play services or a paired watch the calls fail
 * quietly.
 */
object ForgeWear {
    const val PATH_STATE = "/forge/state"
    const val PATH_ACTION = "/forge/action"
    const val PATH_HELLO = "/forge/hello"
    const val CAP_WATCH = "forge_watch"

    private const val PREFS = "forge_wear"
    private const val KEY_WORKOUT = "workout"
    const val START = "startToday"
    private val WORKOUT_IDS = setOf(
        "setdone", "skiprest", "rest+30", "nextex",
        "feel:easy", "feel:good", "feel:hard", "finish",
        "cstart", "cpause", "cfinish"
    )
    private const val START_TAG = "forge_watch_start"
    private const val START_ID = 4243
    private const val NOTICE_MS = 2L * 60_000L

    /** Short message for the watch (e.g. "tap the notification on your phone"), shown for [NOTICE_MS]. */
    @Volatile
    private var notice: String? = null
    @Volatile
    private var noticeAt = 0L

    /** True while the Capacitor bridge (web app) is loaded in this process. */
    @Volatile
    var appAlive = false

    private var lastBody: String? = null
    private var lastAt = 0L

    /** Called with the showWorkout/updateWorkout payload, or null on hideWorkout. */
    fun setWorkout(ctx: Context, spec: JSONObject?) {
        val e = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
        if (spec == null) e.remove(KEY_WORKOUT) else e.putString(KEY_WORKOUT, spec.toString())
        e.apply()
        publish(ctx)
    }

    private fun workout(ctx: Context): JSONObject? {
        val raw = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_WORKOUT, null) ?: return null
        return try {
            val o = JSONObject(raw)
            JSONObject()
                .put("title", o.optString("title", "Workout"))
                .put("exercise", o.optString("exercise", ""))
                .put("exId", o.optString("exId", ""))
                .put("detail", o.optString("detail", ""))
                .put("setLabel", o.optString("setLabel", ""))
                .put("restEndsAtEpochMs", if (o.isNull("restEndsAtEpochMs")) JSONObject.NULL else o.opt("restEndsAtEpochMs"))
                .put("actions", o.optJSONArray("actions") ?: JSONArray())
                // ex | feel | done | cardio (older web builds send none = ex)
                .put("phase", o.optString("phase", "ex"))
                .put("note", if (o.isNull("note")) JSONObject.NULL else o.optString("note", ""))
                .put("summary", o.optJSONObject("summary") ?: JSONObject.NULL)
                .put("timerStartEpochMs", if (o.isNull("timerStartEpochMs")) JSONObject.NULL else o.opt("timerStartEpochMs"))
                .put("timerElapsedMs", o.optLong("timerElapsedMs", 0L))
        } catch (e: Exception) {
            null
        }
    }

    private fun today(ctx: Context): JSONObject? {
        val snap = ForgeWidgets.snapshot(ctx) ?: return null
        val d = snap.first
        val day = ForgeWidgets.snapshotDay(ctx) ?: return null
        val water = d.optDouble("water", 0.0).let { if (it.isNaN()) 0.0 else it }
        // Glasses logged on the watch / widget that the web app has not applied yet.
        val pending = if (snap.second) 0 else ForgeQuick.pendingWaterToday(ctx)
        return JSONObject()
            .put("day", day)
            .put("todayTitle", d.optString("todayTitle", ""))
            .put("todaySub", d.optString("todaySub", ""))
            .put("todayType", d.optString("todayType", "rest"))
            .put("todayDone", d.optBoolean("todayDone", false))
            .put("streak", d.optInt("streak", 0))
            .put("steps", d.optInt("steps", 0))
            .put("stepsGoal", d.optInt("stepsGoal", 0))
            .put("water", water + pending * 0.25)
            .put("waterGoal", d.optDouble("waterGoal", 0.0).let { if (it.isNaN()) 0.0 else it })
            .put("activeWorkout", d.optBoolean("activeWorkout", false))
            // "Start Full Body A" / "Start cardio" / "Resume workout"; null = nothing to start (rest day, done)
            .put("startLabel", if (d.isNull("startLabel")) JSONObject.NULL else d.optString("startLabel", ""))
    }

    /** Pushes the current state to the watch. Unchanged state is skipped for 60 s unless [force]. */
    fun publish(ctx: Context, force: Boolean = false) {
        try {
            val app = ctx.applicationContext
            val body = JSONObject()
                .put("v", 1)
                .put("appAlive", appAlive)
                .put("workout", workout(app) ?: JSONObject.NULL)
                .put("today", today(app) ?: JSONObject.NULL)
                .put("notice", currentNotice() ?: JSONObject.NULL)
            val content = body.toString()
            val now = System.currentTimeMillis()
            synchronized(this) {
                if (!force && content == lastBody && now - lastAt < 60_000L) return
                lastBody = content
                lastAt = now
            }
            body.put("ts", now)
            val req = PutDataMapRequest.create(PATH_STATE)
            req.dataMap.putString("json", body.toString())
            req.dataMap.putLong("ts", now) // always a change, so the watch gets a fresh "appAlive"
            Wearable.getDataClient(app).putDataItem(req.asPutDataRequest().setUrgent())
        } catch (_: Throwable) {
            // No Play services / no Wear OS companion: nothing to do.
        }
    }

    fun onMessage(ctx: Context, path: String, data: ByteArray?) {
        val app = ctx.applicationContext
        when (path) {
            PATH_HELLO -> publish(app, force = true)
            PATH_ACTION -> {
                val id = data?.toString(Charsets.UTF_8)?.trim() ?: return
                val at = System.currentTimeMillis()
                if (id == "water") {
                    // Same as the Quick-log widget: always queued, the event only triggers consumeQuickActions.
                    ForgeQuick.enqueue(app, "water", at)
                    try {
                        ForgeWidgets.refreshAll(app)
                    } catch (_: Exception) {
                    }
                    ForgeNativePlugin.emit("quickAction", JSObject().put("id", "water").put("at", at))
                    publish(app, force = true)
                } else if (id == START) {
                    // Watch idle screen "Start …" / "Resume": queued like a widget tap and applied by the web app
                    // (consumeQuickActions). Live only when the app's bridge is up and listening; otherwise ask
                    // the user to open the app (no background Activity start on Android 10+).
                    ForgeQuick.enqueue(app, START, at)
                    val live = appAlive &&
                        ForgeNativePlugin.emitIfListening("quickAction", JSObject().put("id", START).put("at", at))
                    if (!live) {
                        val posted = showStartPrompt(app)
                        notice = if (posted) "Tap “Start workout” on your phone" else "Open Forge on your phone to start"
                        noticeAt = at
                    }
                    publish(app, force = true)
                } else if (id in WORKOUT_IDS) {
                    // Live event when the workout screen is listening, otherwise queued for consumeActions()
                    // (it is read when the workout screen opens). Never both, so a tap applies once.
                    val ev = JSObject().put("id", id).put("at", at)
                    if (!ForgeNativePlugin.emitIfListening("workoutAction", ev)) ForgeWorkout.enqueue(app, id, at)
                    // If the app is not running the state will not change: tell the watch now.
                    if (!appAlive) publish(app, force = true)
                }
            }
        }
    }

    private fun currentNotice(): String? {
        val n = notice ?: return null
        return if (System.currentTimeMillis() - noticeAt < NOTICE_MS) n else null
    }

    /**
     * "Tap to start your workout" (Reminders channel, heads-up). Opens the app, which applies the queued
     * startToday tap. Returns false without notification permission.
     */
    private fun showStartPrompt(ctx: Context): Boolean {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS) !=
            PackageManager.PERMISSION_GRANTED
        ) return false
        return try {
            ForgeAlarms.ensureChannel(ctx)
            val open = Intent(ctx, MainActivity::class.java)
                .setAction(Intent.ACTION_MAIN)
                .addCategory(Intent.CATEGORY_LAUNCHER)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
            val content = PendingIntent.getActivity(
                ctx, 3002, open, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            val n = NotificationCompat.Builder(ctx, ForgeAlarms.CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_stat_forge)
                .setContentTitle("Start your workout ⌚")
                .setContentText("Tap to open Forge — your watch takes it from there.")
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setCategory(NotificationCompat.CATEGORY_REMINDER)
                .setContentIntent(content)
                .setAutoCancel(true)
                .setTimeoutAfter(30L * 60_000L) // the web app ignores the tap after 30 min anyway
                .setLocalOnly(true) // the watch already says what to do
                .setColor(0xFFB6FF3C.toInt())
                .build()
            NotificationManagerCompat.from(ctx).notify(START_TAG, START_ID, n)
            true
        } catch (_: Exception) {
            false
        }
    }

    /** The web app is up (or consumed the queue): drop the "Tap to start" prompt and the watch notice. */
    fun clearStartPrompt(ctx: Context) {
        notice = null
        try {
            NotificationManagerCompat.from(ctx).cancel(START_TAG, START_ID)
        } catch (_: Exception) {
        }
    }

    /** For Settings → Galaxy Watch: {available, connected, watchName, appInstalled, reason?}. */
    fun status(ctx: Context, cb: (JSObject) -> Unit) {
        val app = ctx.applicationContext
        val fail = { msg: String? ->
            cb(JSObject().put("available", false).put("connected", false).put("appInstalled", false)
                .put("reason", msg ?: "unavailable"))
        }
        try {
            Wearable.getNodeClient(app).connectedNodes
                .addOnSuccessListener { nodes ->
                    val watch = nodes.firstOrNull { it.isNearby } ?: nodes.firstOrNull()
                    Wearable.getCapabilityClient(app).getCapability(CAP_WATCH, CapabilityClient.FILTER_REACHABLE)
                        .addOnSuccessListener { info ->
                            val withApp = info.nodes.firstOrNull()
                            cb(JSObject().put("available", true)
                                .put("connected", nodes.isNotEmpty())
                                .put("watchName", (withApp ?: watch)?.displayName ?: JSONObject.NULL)
                                .put("appInstalled", withApp != null))
                        }
                        .addOnFailureListener {
                            cb(JSObject().put("available", true)
                                .put("connected", nodes.isNotEmpty())
                                .put("watchName", watch?.displayName ?: JSONObject.NULL)
                                .put("appInstalled", false))
                        }
                }
                .addOnFailureListener { e -> fail(e.message) }
        } catch (e: Throwable) {
            fail(e.message)
        }
    }
}

/** Receives watch taps even when the Forge app is closed (Play services starts this service). */
class ForgeWearListenerService : WearableListenerService() {
    override fun onMessageReceived(event: MessageEvent) {
        try {
            ForgeWear.onMessage(this, event.path, event.data)
        } catch (_: Exception) {
        }
    }
}
