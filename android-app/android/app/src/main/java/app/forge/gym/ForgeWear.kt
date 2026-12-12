package app.forge.gym

import android.content.Context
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
 * queue); "water" goes through the Quick-log widget path (quickAction / consumeQuickActions). So the
 * web app handles watch taps identically and nothing is lost while the app is closed.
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
    private val WORKOUT_IDS = setOf("setdone", "skiprest", "rest+30", "nextex")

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
                .put("detail", o.optString("detail", ""))
                .put("setLabel", o.optString("setLabel", ""))
                .put("restEndsAtEpochMs", if (o.isNull("restEndsAtEpochMs")) JSONObject.NULL else o.opt("restEndsAtEpochMs"))
                .put("actions", o.optJSONArray("actions") ?: JSONArray())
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
