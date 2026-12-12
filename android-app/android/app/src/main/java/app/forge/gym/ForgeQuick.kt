package app.forge.gym

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.widget.RemoteViews
import android.widget.Toast
import com.getcapacitor.JSObject
import org.json.JSONArray
import org.json.JSONObject
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.util.Locale

/**
 * "Quick log" widget (2x1). The water button never writes app data itself (that lives in the
 * WebView's localStorage): each tap is queued here, exactly like workout-notification taps, and the
 * web app applies the queue via ForgeNative.consumeQuickActions() on start/resume (or instantly via
 * the `quickAction` event when it is running). The widget adds today's queued taps to the last
 * snapshot so the count updates immediately. The second button deep-links into the app.
 */
object ForgeQuick {
    const val ACTION_QUICK = "app.forge.gym.action.QUICK"
    const val EXTRA_QUICK_ID = "quickId"
    private const val PREFS = "forge_quick"
    private const val KEY_QUEUE = "actions"
    private const val MAX_QUEUE = 100
    private const val WATER_STEP = 0.25

    private fun queue(ctx: Context): JSONArray {
        val raw = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_QUEUE, "[]")
        return try { JSONArray(raw) } catch (e: Exception) { JSONArray() }
    }

    @Synchronized
    fun enqueue(ctx: Context, id: String, at: Long) {
        val arr = queue(ctx)
        arr.put(JSONObject().put("id", id).put("at", at))
        val trimmed = JSONArray()
        for (i in maxOf(0, arr.length() - MAX_QUEUE) until arr.length()) trimmed.put(arr.get(i))
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY_QUEUE, trimmed.toString()).commit()
    }

    @Synchronized
    fun consume(ctx: Context): JSONArray {
        val arr = queue(ctx)
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY_QUEUE, "[]").commit()
        return arr
    }

    /** Water taps queued today that the app has not consumed yet. */
    fun pendingWaterToday(ctx: Context): Int {
        val arr = queue(ctx)
        val zone = ZoneId.systemDefault()
        val today = LocalDate.now(zone)
        var n = 0
        for (i in 0 until arr.length()) {
            val o = arr.optJSONObject(i) ?: continue
            if (o.optString("id") != "water") continue
            val day = Instant.ofEpochMilli(o.optLong("at", 0L)).atZone(zone).toLocalDate()
            if (day == today) n++
        }
        return n
    }

    private fun litres(v: Double): String {
        val r = Math.round(v * 100.0) / 100.0
        return if (r == Math.floor(r)) String.format(Locale.US, "%.0f", r)
        else String.format(Locale.US, "%.2f", r).trimEnd('0')
    }

    fun views(ctx: Context): RemoteViews {
        val v = RemoteViews(ctx.packageName, R.layout.widget_quick)
        val tap = Intent(ctx, ForgeQuickReceiver::class.java)
            .setAction(ACTION_QUICK)
            .setData(Uri.parse("forge://quick/water"))
            .putExtra(EXTRA_QUICK_ID, "water")
        v.setOnClickPendingIntent(
            R.id.quick_water,
            PendingIntent.getBroadcast(ctx, 6001, tap, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        )

        val loaded = ForgeWidgets.snapshot(ctx)
        val d = loaded?.first
        val stale = loaded?.second ?: true
        val pending = pendingWaterToday(ctx)

        // Water: snapshot total (today only) + taps not yet applied by the app.
        val base = if (d != null && !stale) d.optDouble("water", 0.0).let { if (it.isNaN()) 0.0 else it } else 0.0
        val goal = d?.optDouble("waterGoal", 0.0)?.let { if (it.isNaN()) 0.0 else it } ?: 0.0
        val total = base + pending * WATER_STEP
        v.setTextViewText(
            R.id.quick_water_sub,
            when {
                d == null && pending == 0 -> ctx.getString(R.string.widget_quick_water_sub)
                goal > 0 -> "${litres(total)} / ${litres(goal)} L"
                else -> "${litres(total)} L"
            }
        )

        // Context button: Resume / Start / Weigh in (rest day) / Done; "Open" without a fresh snapshot.
        val label: String
        val sub: String
        val route: String
        if (d == null || stale) {
            label = ctx.getString(R.string.widget_open)
            sub = ctx.getString(R.string.widget_placeholder_title)
            route = "/today"
        } else if (d.optBoolean("activeWorkout", false)) {
            label = ctx.getString(R.string.widget_resume)
            sub = d.optString("todayTitle", "")
            route = "/do/start"
        } else if (d.optBoolean("todayDone", false)) {
            label = ctx.getString(R.string.widget_done)
            sub = d.optString("todayTitle", "")
            route = "/today"
        } else if (d.optString("todayType", "lift") == "rest") {
            label = ctx.getString(R.string.widget_weigh_in)
            sub = d.optString("weightText", "")
            route = "/do/weight"
        } else {
            label = ctx.getString(R.string.widget_start)
            sub = d.optString("todayTitle", "")
            route = "/do/start"
        }
        v.setTextViewText(R.id.quick_main_label, label)
        v.setTextViewText(R.id.quick_main_sub, sub)
        v.setOnClickPendingIntent(R.id.quick_main, ForgeWidgets.openAppIntent(ctx, 6002, route))
        v.setOnClickPendingIntent(android.R.id.background, ForgeWidgets.openAppIntent(ctx, 6003, null))
        return v
    }
}

/** "+250 ml" taps on the Quick log widget. */
class ForgeQuickReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val ctx = context.applicationContext
        val id = intent.getStringExtra(ForgeQuick.EXTRA_QUICK_ID) ?: return
        val at = System.currentTimeMillis()
        ForgeQuick.enqueue(ctx, id, at)
        try {
            ForgeWidgets.refreshAll(ctx)
        } catch (_: Exception) {
        }
        try {
            Toast.makeText(ctx, ctx.getString(R.string.widget_quick_logged), Toast.LENGTH_SHORT).show()
        } catch (_: Exception) {
        }
        val data = JSObject()
        data.put("id", id)
        data.put("at", at)
        ForgeNativePlugin.emit("quickAction", data)
    }
}

class QuickWidgetProvider : AppWidgetProvider() {
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
        val v = ForgeQuick.views(context)
        for (id in ids) manager.updateAppWidget(id, v)
        ForgeWidgets.scheduleRefresh(context, true)
    }

    override fun onDisabled(context: Context) = ForgeWidgets.refreshAll(context)
}
