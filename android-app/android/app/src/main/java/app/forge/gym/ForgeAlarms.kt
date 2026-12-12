package app.forge.gym

import android.Manifest
import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import org.json.JSONArray
import org.json.JSONObject
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import java.time.ZonedDateTime

/**
 * Shared alarm + notification logic for weekly reminders and one-off notifications (rest timer).
 * State lives in SharedPreferences so ForgeBootReceiver can re-arm everything after a reboot.
 *
 * Alarms are exact (setExactAndAllowWhileIdle) whenever the OS allows it: always on Android 8-11,
 * via SCHEDULE_EXACT_ALARM (pre-granted) on 12-12L and USE_EXACT_ALARM (granted at install) on 13+.
 * If exact alarms are unavailable (permission revoked in Settings) they fall back to inexact
 * setAndAllowWhileIdle, which Android may deliver a few minutes late while the phone is idle.
 */
object ForgeAlarms {
    const val CHANNEL_ID = "reminders"
    const val ACTION_REMINDER = "app.forge.gym.action.REMINDER"
    const val ACTION_NOTIFY_AT = "app.forge.gym.action.NOTIFY_AT"
    const val EXTRA_ID = "id"
    private const val TAG_REMINDER = "reminder"
    private const val TAG_NOTIFY = "notify"
    private const val PREFS = "forge_native"
    private const val KEY_REMINDERS = "reminders"
    private const val KEY_NOTIFY = "notify_at"

    data class Reminder(
        val id: Int,
        val hour: Int,
        val minute: Int,
        val days: List<Int>,
        val title: String,
        val body: String
    ) {
        fun toJson(): JSONObject = JSONObject().apply {
            put("id", id); put("hour", hour); put("minute", minute)
            put("days", JSONArray(days)); put("title", title); put("body", body)
        }

        companion object {
            fun fromJson(o: JSONObject): Reminder {
                val arr = o.optJSONArray("days") ?: JSONArray()
                val days = (0 until arr.length()).map { arr.getInt(it) }.filter { it in 1..7 }
                return Reminder(
                    o.getInt("id"),
                    o.getInt("hour").coerceIn(0, 23),
                    o.optInt("minute", 0).coerceIn(0, 59),
                    days,
                    o.optString("title", "Forge"),
                    o.optString("body", "")
                )
            }
        }
    }

    data class OneOff(val id: Int, val at: Long, val title: String, val body: String) {
        fun toJson(): JSONObject = JSONObject().apply {
            put("id", id); put("at", at); put("title", title); put("body", body)
        }

        companion object {
            fun fromJson(o: JSONObject) = OneOff(
                o.getInt("id"), o.getLong("at"), o.optString("title", "Forge"), o.optString("body", "")
            )
        }
    }

    // ---- storage -------------------------------------------------------------------------

    private fun prefs(ctx: Context) = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    fun loadReminders(ctx: Context): List<Reminder> = try {
        val arr = JSONArray(prefs(ctx).getString(KEY_REMINDERS, "[]"))
        (0 until arr.length()).map { Reminder.fromJson(arr.getJSONObject(it)) }
    } catch (e: Exception) {
        emptyList()
    }

    private fun saveReminders(ctx: Context, list: List<Reminder>) {
        val arr = JSONArray()
        list.forEach { arr.put(it.toJson()) }
        prefs(ctx).edit().putString(KEY_REMINDERS, arr.toString()).apply()
    }

    fun loadOneOffs(ctx: Context): List<OneOff> = try {
        val arr = JSONArray(prefs(ctx).getString(KEY_NOTIFY, "[]"))
        (0 until arr.length()).map { OneOff.fromJson(arr.getJSONObject(it)) }
    } catch (e: Exception) {
        emptyList()
    }

    private fun saveOneOffs(ctx: Context, list: List<OneOff>) {
        val arr = JSONArray()
        list.forEach { arr.put(it.toJson()) }
        prefs(ctx).edit().putString(KEY_NOTIFY, arr.toString()).apply()
    }

    // ---- scheduling ----------------------------------------------------------------------

    private fun alarmIntent(ctx: Context, action: String, id: Int, flags: Int): PendingIntent? {
        val i = Intent(ctx, ForgeAlarmReceiver::class.java)
            .setAction(action)
            .setData(Uri.parse("forge://${if (action == ACTION_REMINDER) TAG_REMINDER else TAG_NOTIFY}/$id"))
            .putExtra(EXTRA_ID, id)
        return PendingIntent.getBroadcast(ctx, id, i, flags or PendingIntent.FLAG_IMMUTABLE)
    }

    private fun arm(ctx: Context, action: String, id: Int, atMillis: Long) {
        val am = ctx.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val pi = alarmIntent(ctx, action, id, PendingIntent.FLAG_UPDATE_CURRENT) ?: return
        val exactAllowed = canExact(ctx)
        try {
            if (exactAllowed) am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, atMillis, pi)
            else am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, atMillis, pi)
        } catch (e: SecurityException) {
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, atMillis, pi)
        }
    }

    /** True when exact alarms can be scheduled (always below Android 12). */
    fun canExact(ctx: Context): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return true
        val am = ctx.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        return try {
            am.canScheduleExactAlarms()
        } catch (e: Exception) {
            false
        }
    }

    /** True when the reminders channel exists and is not turned off (or not created yet). */
    fun channelEnabled(ctx: Context): Boolean {
        val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val ch = nm.getNotificationChannel(CHANNEL_ID) ?: return true
        return ch.importance != NotificationManager.IMPORTANCE_NONE
    }

    private fun disarm(ctx: Context, action: String, id: Int) {
        val am = ctx.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val pi = alarmIntent(ctx, action, id, PendingIntent.FLAG_NO_CREATE) ?: return
        am.cancel(pi)
        pi.cancel()
    }

    /** Next time strictly after [now] that matches the reminder's time and ISO weekdays (empty = daily). */
    fun nextTrigger(r: Reminder, now: ZonedDateTime = ZonedDateTime.now(ZoneId.systemDefault())): Long {
        val time = LocalTime.of(r.hour, r.minute)
        val days = if (r.days.isEmpty()) (1..7).toSet() else r.days.toSet()
        var date: LocalDate = now.toLocalDate()
        for (i in 0..7) {
            val candidate = ZonedDateTime.of(date, time, now.zone)
            if (days.contains(date.dayOfWeek.value) && candidate.isAfter(now)) {
                return candidate.toInstant().toEpochMilli()
            }
            date = date.plusDays(1)
        }
        return ZonedDateTime.of(now.toLocalDate().plusDays(1), time, now.zone).toInstant().toEpochMilli()
    }

    fun replaceReminders(ctx: Context, list: List<Reminder>) {
        loadReminders(ctx).forEach { disarm(ctx, ACTION_REMINDER, it.id) }
        saveReminders(ctx, list)
        list.forEach { arm(ctx, ACTION_REMINDER, it.id, nextTrigger(it)) }
    }

    fun cancelReminders(ctx: Context) {
        loadReminders(ctx).forEach { disarm(ctx, ACTION_REMINDER, it.id) }
        saveReminders(ctx, emptyList())
    }

    fun scheduleOneOff(ctx: Context, o: OneOff) {
        saveOneOffs(ctx, loadOneOffs(ctx).filter { it.id != o.id } + o)
        arm(ctx, ACTION_NOTIFY_AT, o.id, o.at)
    }

    fun cancelOneOff(ctx: Context, id: Int) {
        disarm(ctx, ACTION_NOTIFY_AT, id)
        saveOneOffs(ctx, loadOneOffs(ctx).filter { it.id != id })
        NotificationManagerCompat.from(ctx).cancel(TAG_NOTIFY, id)
    }

    /** After boot / app update: alarms are gone, re-create them from storage. */
    fun rearmAll(ctx: Context) {
        loadReminders(ctx).forEach { arm(ctx, ACTION_REMINDER, it.id, nextTrigger(it)) }
        val now = System.currentTimeMillis()
        val (future, past) = loadOneOffs(ctx).partition { it.at > now }
        future.forEach { arm(ctx, ACTION_NOTIFY_AT, it.id, it.at) }
        // One-off alerts whose time passed while the phone was off (e.g. a rest timer) are dropped.
        if (past.isNotEmpty()) saveOneOffs(ctx, future)
    }

    // ---- firing --------------------------------------------------------------------------

    fun onAlarm(ctx: Context, action: String?, id: Int) {
        when (action) {
            ACTION_REMINDER -> {
                val r = loadReminders(ctx).firstOrNull { it.id == id } ?: return
                post(ctx, TAG_REMINDER, r.id, r.title, r.body)
                arm(ctx, ACTION_REMINDER, r.id, nextTrigger(r))
            }
            ACTION_NOTIFY_AT -> {
                val o = loadOneOffs(ctx).firstOrNull { it.id == id } ?: return
                saveOneOffs(ctx, loadOneOffs(ctx).filter { it.id != id })
                post(ctx, TAG_NOTIFY, o.id, o.title, o.body)
            }
        }
    }

    fun ensureChannel(ctx: Context) {
        val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (nm.getNotificationChannel(CHANNEL_ID) == null) {
            val ch = NotificationChannel(CHANNEL_ID, "Reminders", NotificationManager.IMPORTANCE_HIGH)
            ch.description = "Workout reminders and rest timer alerts"
            ch.enableVibration(true)
            nm.createNotificationChannel(ch)
        }
    }

    private fun post(ctx: Context, tag: String, id: Int, title: String, body: String) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS) !=
            PackageManager.PERMISSION_GRANTED
        ) return
        ensureChannel(ctx)
        val open = Intent(ctx, MainActivity::class.java)
            .setAction(Intent.ACTION_MAIN)
            .addCategory(Intent.CATEGORY_LAUNCHER)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        val content = PendingIntent.getActivity(
            ctx, 0, open, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val n = NotificationCompat.Builder(ctx, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_forge)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(if (tag == TAG_NOTIFY) NotificationCompat.CATEGORY_ALARM else NotificationCompat.CATEGORY_REMINDER)
            .setDefaults(NotificationCompat.DEFAULT_ALL)
            .setContentIntent(content)
            .setAutoCancel(true)
            .build()
        try {
            NotificationManagerCompat.from(ctx).notify(tag, id, n)
        } catch (e: SecurityException) {
            // Notification permission was revoked between the check and the post.
        }
    }
}
