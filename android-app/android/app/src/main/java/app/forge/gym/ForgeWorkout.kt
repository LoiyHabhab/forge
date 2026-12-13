package app.forge.gym

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.getcapacitor.JSObject
import org.json.JSONArray
import org.json.JSONObject

/**
 * Ongoing "workout in progress" notification. Galaxy Watch / Wear OS mirror phone notifications,
 * so this doubles as the watch companion: the rest countdown is a chronometer (ticks on its own on
 * phone and watch) and up to 3 action buttons are added both to the phone and the wearable extender.
 */
object ForgeWorkout {
    const val CHANNEL_ID = "workout"
    const val NOTIFICATION_ID = 4242
    const val ACTION_WORKOUT = "app.forge.gym.action.WORKOUT_ACTION"
    const val EXTRA_ACTION_ID = "actionId"
    private const val PREFS = "forge_workout"
    private const val KEY_QUEUE = "actions"
    private const val MAX_QUEUE = 50

    data class Spec(
        val title: String,
        val exercise: String,
        val detail: String,
        val setLabel: String,
        val restEndsAt: Long?,
        val actions: List<Pair<String, String>>,
        val ongoing: Boolean,
        /** Cardio: count-up chronometer from this time (null = not running). */
        val timerStart: Long? = null
    ) {
        companion object {
            fun from(o: JSONObject): Spec {
                val arr = o.optJSONArray("actions") ?: JSONArray()
                val actions = (0 until arr.length()).mapNotNull { i ->
                    val a = arr.optJSONObject(i) ?: return@mapNotNull null
                    val id = a.optString("id", "")
                    if (id.isEmpty()) null else id to a.optString("label", id)
                }.take(3)
                val rest = if (o.isNull("restEndsAtEpochMs")) null
                else (o.opt("restEndsAtEpochMs") as? Number)?.toLong()
                val timer = if (o.isNull("timerStartEpochMs")) null
                else (o.opt("timerStartEpochMs") as? Number)?.toLong()
                return Spec(
                    o.optString("title", "Workout"),
                    o.optString("exercise", ""),
                    o.optString("detail", ""),
                    o.optString("setLabel", ""),
                    rest,
                    actions,
                    o.optBoolean("ongoing", true),
                    timer
                )
            }
        }
    }

    fun ensureChannel(ctx: Context) {
        val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (nm.getNotificationChannel(CHANNEL_ID) == null) {
            val ch = NotificationChannel(CHANNEL_ID, ctx.getString(R.string.workout_channel), NotificationManager.IMPORTANCE_LOW)
            ch.description = "Current exercise, sets and rest countdown (also shown on your watch)"
            ch.setSound(null, null)
            ch.enableVibration(false)
            ch.setShowBadge(false)
            nm.createNotificationChannel(ch)
        }
    }

    /** Returns false when notifications are not allowed. */
    fun show(ctx: Context, spec: Spec): Boolean {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS) !=
            PackageManager.PERMISSION_GRANTED
        ) return false
        ensureChannel(ctx)

        val open = Intent(ctx, MainActivity::class.java)
            .setAction(Intent.ACTION_MAIN)
            .addCategory(Intent.CATEGORY_LAUNCHER)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        val content = PendingIntent.getActivity(
            ctx, 3001, open, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val text = listOf(spec.exercise, spec.setLabel).filter { it.isNotBlank() }.joinToString(" · ")
        val big = listOf(spec.exercise, spec.setLabel, spec.detail).filter { it.isNotBlank() }.joinToString("\n")
        val b = NotificationCompat.Builder(ctx, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_forge)
            .setContentTitle(spec.title)
            .setContentText(text)
            .setStyle(NotificationCompat.BigTextStyle().bigText(big))
            .setContentIntent(content)
            .setOngoing(spec.ongoing)
            .setAutoCancel(false)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setLocalOnly(false)
            .setCategory("workout")
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setColor(0xFFB6FF3C.toInt())

        val now = System.currentTimeMillis()
        val rest = spec.restEndsAt
        if (rest != null && rest > now) {
            b.setWhen(rest)
                .setShowWhen(true)
                .setUsesChronometer(true)
                .setChronometerCountDown(true)
                .setSubText("Rest")
        } else if (spec.timerStart != null && spec.timerStart > 0L) {
            b.setWhen(spec.timerStart)
                .setShowWhen(true)
                .setUsesChronometer(true)
                .setChronometerCountDown(false)
        } else {
            b.setShowWhen(false)
            if (spec.detail.isNotBlank()) b.setSubText(spec.detail)
        }

        val wear = NotificationCompat.WearableExtender()
        spec.actions.forEachIndexed { i, (id, label) ->
            val pi = PendingIntent.getBroadcast(
                ctx,
                5000 + i,
                Intent(ctx, ForgeWorkoutActionReceiver::class.java)
                    .setAction(ACTION_WORKOUT)
                    .setData(Uri.parse("forge://workout/$id"))
                    .putExtra(EXTRA_ACTION_ID, id),
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            val action = NotificationCompat.Action.Builder(R.drawable.ic_stat_forge, label, pi).build()
            b.addAction(action)
            wear.addAction(action)
        }
        b.extend(wear)

        return try {
            NotificationManagerCompat.from(ctx).notify(NOTIFICATION_ID, b.build())
            true
        } catch (e: SecurityException) {
            false
        }
    }

    fun hide(ctx: Context) {
        NotificationManagerCompat.from(ctx).cancel(NOTIFICATION_ID)
    }

    // ---- action queue --------------------------------------------------------------------

    /** Taps older than this are not replayed into a later workout (see [consume]). */
    private const val MAX_AGE_MS = 6L * 3600_000L

    // Synchronized + commit(): taps arrive from notification buttons (main thread) and from the watch
    // (ForgeWearListenerService, a binder thread) and must not overwrite each other.
    @Synchronized
    fun enqueue(ctx: Context, id: String, at: Long) {
        val prefs = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val arr = try { JSONArray(prefs.getString(KEY_QUEUE, "[]")) } catch (e: Exception) { JSONArray() }
        arr.put(JSONObject().put("id", id).put("at", at))
        val trimmed = JSONArray()
        for (i in maxOf(0, arr.length() - MAX_QUEUE) until arr.length()) trimmed.put(arr.get(i))
        prefs.edit().putString(KEY_QUEUE, trimmed.toString()).commit()
    }

    /** Queued taps, oldest first, without ones older than [MAX_AGE_MS]; clears the queue. */
    @Synchronized
    fun consume(ctx: Context): JSONArray {
        val prefs = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val arr = try { JSONArray(prefs.getString(KEY_QUEUE, "[]")) } catch (e: Exception) { JSONArray() }
        prefs.edit().putString(KEY_QUEUE, "[]").commit()
        val cutoff = System.currentTimeMillis() - MAX_AGE_MS
        val out = JSONArray()
        for (i in 0 until arr.length()) {
            val o = arr.optJSONObject(i) ?: continue
            if (o.optLong("at", 0L) >= cutoff) out.put(o)
        }
        return out
    }
}

/** Workout notification button taps (phone or watch). */
class ForgeWorkoutActionReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val id = intent.getStringExtra(ForgeWorkout.EXTRA_ACTION_ID) ?: return
        val at = System.currentTimeMillis()
        // Live event when the workout screen is listening, otherwise queued for consumeActions() (read
        // when the workout screen opens). Never both: a tap that was delivered live and also queued
        // would be replayed (e.g. a second "Done set") the next time the workout screen opens.
        val data = JSObject()
        data.put("id", id)
        data.put("at", at)
        if (!ForgeNativePlugin.emitIfListening("workoutAction", data)) {
            ForgeWorkout.enqueue(context.applicationContext, id, at)
        }
    }
}
