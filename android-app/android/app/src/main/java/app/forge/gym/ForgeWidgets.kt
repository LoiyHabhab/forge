package app.forge.gym

import android.app.AlarmManager
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RectF
import android.net.Uri
import android.os.Build
import android.util.SizeF
import android.view.View
import android.widget.RemoteViews
import org.json.JSONObject
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZonedDateTime
import java.util.Locale

/**
 * Home-screen widgets. The web app pushes a snapshot with ForgeNative.setWidgetData(); it is kept in
 * SharedPreferences and rendered with RemoteViews. Widgets refresh on every push and on app start.
 * The two moments the content changes without new data (18:00, when the streak mascot gets sleepy,
 * and midnight, when the snapshot goes stale) use a non-waking alarm ([scheduleRefresh]): it is
 * delivered the next time the phone is awake anyway, i.e. before anyone can look at the widget, so
 * the widgets never wake the phone. updatePeriodMillis (6 h) is only a fallback.
 */
object ForgeWidgets {
    const val EXTRA_ROUTE = "app.forge.gym.extra.ROUTE"
    const val ACTION_REFRESH = "app.forge.gym.action.WIDGET_REFRESH"
    private const val REFRESH_REQUEST = 7001
    private const val PREFS = "forge_widgets"
    private const val KEY_DATA = "data"
    private const val KEY_DAY = "day"

    private val MASCOT_IDS = intArrayOf(
        R.id.mascot_0, R.id.mascot_1, R.id.mascot_2, R.id.mascot_3,
        R.id.mascot_4, R.id.mascot_5, R.id.mascot_6, R.id.mascot_7
    )
    private val WEEK_L = intArrayOf(
        R.id.week_l_0, R.id.week_l_1, R.id.week_l_2, R.id.week_l_3, R.id.week_l_4, R.id.week_l_5, R.id.week_l_6
    )
    private val WEEK_D = intArrayOf(
        R.id.week_d_0, R.id.week_d_1, R.id.week_d_2, R.id.week_d_3, R.id.week_d_4, R.id.week_d_5, R.id.week_d_6
    )

    // ---- data ----------------------------------------------------------------------------

    fun save(ctx: Context, data: JSONObject) {
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .putString(KEY_DATA, data.toString())
            .putString(KEY_DAY, LocalDate.now().toString())
            .apply()
        refreshAll(ctx)
    }

    /** The stored snapshot, or null before the app ever pushed one. */
    private fun load(ctx: Context): Pair<JSONObject, Boolean>? {
        val prefs = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val raw = prefs.getString(KEY_DATA, null) ?: return null
        val obj = try { JSONObject(raw) } catch (e: Exception) { return null }
        val stale = prefs.getString(KEY_DAY, null) != LocalDate.now().toString()
        return obj to stale
    }

    /** Snapshot + "is from an earlier day" flag, for other widgets (Quick log). */
    fun snapshot(ctx: Context): Pair<JSONObject, Boolean>? = load(ctx)

    /** Local day (YYYY-MM-DD) the snapshot was saved on, for the watch app. */
    fun snapshotDay(ctx: Context): String? =
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_DAY, null)

    fun refreshAll(ctx: Context) {
        val mgr = AppWidgetManager.getInstance(ctx) ?: return
        val streakIds = mgr.getAppWidgetIds(ComponentName(ctx, StreakWidgetProvider::class.java))
        if (streakIds.isNotEmpty()) {
            for (id in streakIds) mgr.updateAppWidget(id, streakViewsFor(ctx, mgr, id))
        }
        val todayIds = mgr.getAppWidgetIds(ComponentName(ctx, TodayWidgetProvider::class.java))
        if (todayIds.isNotEmpty()) {
            val v = todayViews(ctx)
            for (id in todayIds) mgr.updateAppWidget(id, v)
        }
        val quickIds = mgr.getAppWidgetIds(ComponentName(ctx, QuickWidgetProvider::class.java))
        if (quickIds.isNotEmpty()) {
            val v = ForgeQuick.views(ctx)
            for (id in quickIds) mgr.updateAppWidget(id, v)
        }
        scheduleRefresh(ctx, streakIds.isNotEmpty() || todayIds.isNotEmpty() || quickIds.isNotEmpty())
    }

    /**
     * Next re-render at 18:00 or just after midnight, whichever comes first. AlarmManager.RTC (not
     * RTC_WAKEUP): never wakes the phone, fires when it is next awake. Cancelled when no widget is placed.
     */
    fun scheduleRefresh(ctx: Context, anyWidget: Boolean) {
        try {
            val am = ctx.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
            val i = Intent(ctx, ForgeAlarmReceiver::class.java).setAction(ACTION_REFRESH)
            val pi = PendingIntent.getBroadcast(
                ctx, REFRESH_REQUEST, i, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            if (!anyWidget) {
                am.cancel(pi)
                return
            }
            val now = ZonedDateTime.now()
            val evening = now.with(LocalTime.of(18, 0, 5))
            val midnight = now.toLocalDate().plusDays(1).atTime(0, 0, 30).atZone(now.zone)
            val next = if (evening.isAfter(now)) evening else midnight
            am.set(AlarmManager.RTC, next.toInstant().toEpochMilli(), pi)
        } catch (_: Exception) {
        }
    }

    // ---- intents -------------------------------------------------------------------------

    fun openAppIntent(ctx: Context, requestCode: Int, route: String?): PendingIntent {
        val i = Intent(ctx, MainActivity::class.java)
            .setAction(Intent.ACTION_VIEW)
            .setData(Uri.parse("forge://open/$requestCode"))
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        if (!route.isNullOrEmpty()) i.putExtra(EXTRA_ROUTE, route)
        return PendingIntent.getActivity(
            ctx, requestCode, i, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
    }

    // ---- streak --------------------------------------------------------------------------

    /** Wide (2x1) layout when the widget is one row tall, otherwise the tall (2x2) layout. */
    fun streakViewsFor(ctx: Context, mgr: AppWidgetManager, id: Int): RemoteViews {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            // Android 12+: the launcher picks the layout for the real size in each orientation (the
            // largest entry that fits), so a resize or rotation never shows the wrong one.
            return RemoteViews(
                mapOf(
                    SizeF(80f, 40f) to streakViews(ctx, R.layout.widget_streak_wide),
                    SizeF(80f, 120f) to streakViews(ctx, R.layout.widget_streak)
                )
            )
        }
        val h = mgr.getAppWidgetOptions(id).getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 0)
        return streakViews(ctx, if (h in 1..119) R.layout.widget_streak_wide else R.layout.widget_streak)
    }

    fun streakViews(ctx: Context, layout: Int = R.layout.widget_streak): RemoteViews {
        val v = RemoteViews(ctx.packageName, layout)
        v.setOnClickPendingIntent(android.R.id.background, openAppIntent(ctx, 1001, null))
        // Before any data arrives: grey mascot, "0 · start a streak".
        val loaded = load(ctx)
        val d = loaded?.first ?: JSONObject()
        val stale = loaded?.second ?: false
        val streak = d.optInt("streak", 0).coerceAtLeast(0)
        val trained = d.optBoolean("trainedToday", false) && !stale
        // Mascot state: "ready" (grey, streak 0), "celebrate" once trained today; otherwise he keeps
        // curling ("idle") during the day and gets "sleepy" from 18:00. Milestones: belt at 7 days,
        // crown + gold glow at 30.
        val hour = java.util.Calendar.getInstance().get(java.util.Calendar.HOUR_OF_DAY)
        val mood = when {
            streak == 0 && !trained -> "ready"
            trained -> "celebrate"
            hour >= 18 -> "sleepy"
            else -> "idle"
        }
        val tier = if (mood == "ready") 0 else if (streak >= 30) 2 else if (streak >= 7) 1 else 0
        val frames = MascotFrames.SETS["${mood}_$tier"] ?: MascotFrames.SETS.getValue("idle_0")
        for (i in MASCOT_IDS.indices) v.setImageViewResource(MASCOT_IDS[i], frames[i % frames.size])
        v.setTextViewText(R.id.streak_number, streak.toString())
        v.setTextColor(
            R.id.streak_number,
            when (mood) {
                "celebrate" -> Color.parseColor("#B6FF3C")
                "ready" -> Color.parseColor("#8A93A6")
                else -> Color.WHITE
            }
        )
        v.setTextViewText(
            R.id.streak_label,
            ctx.getString(if (streak == 0 && !trained) R.string.widget_start_streak else R.string.widget_day_streak)
        )
        v.setViewVisibility(R.id.streak_hint, if (mood == "sleepy" || mood == "idle") View.VISIBLE else View.GONE)
        return v
    }

    // ---- today ---------------------------------------------------------------------------

    fun todayViews(ctx: Context): RemoteViews {
        val v = RemoteViews(ctx.packageName, R.layout.widget_today)
        v.setOnClickPendingIntent(android.R.id.background, openAppIntent(ctx, 2001, null))
        v.setOnClickPendingIntent(R.id.today_start, openAppIntent(ctx, 2002, null))
        v.setImageViewBitmap(R.id.steps_ring, ringBitmap(ctx, 0.0))
        val loaded = load(ctx) ?: return v
        val (d, stale) = loaded

        val name = d.optString("name", "")
        v.setTextViewText(
            R.id.today_header,
            if (name.isNotBlank()) ctx.getString(R.string.widget_today) + " · " + name else ctx.getString(R.string.widget_today)
        )
        if (stale) {
            // Snapshot is from an earlier day: don't claim today's plan, just invite to open the app.
            v.setTextViewText(R.id.today_title, ctx.getString(R.string.widget_placeholder_title))
            v.setTextViewText(R.id.today_sub, ctx.getString(R.string.widget_placeholder_sub))
            v.setViewVisibility(R.id.today_start, View.VISIBLE)
            v.setViewVisibility(R.id.today_done, View.GONE)
            v.setTextViewText(R.id.today_start, ctx.getString(R.string.widget_open))
            v.setTextViewText(R.id.steps_value, "–")
            return v
        }

        v.setTextViewText(R.id.today_title, d.optString("todayTitle", "Forge"))
        v.setTextViewText(R.id.today_sub, d.optString("todaySub", ""))
        val done = d.optBoolean("todayDone", false)
        val type = d.optString("todayType", "lift")
        v.setViewVisibility(R.id.today_start, if (done) View.GONE else View.VISIBLE)
        v.setViewVisibility(R.id.today_done, if (done) View.VISIBLE else View.GONE)
        v.setTextViewText(
            R.id.today_start,
            ctx.getString(if (type == "rest") R.string.widget_open else R.string.widget_start)
        )
        val route = d.optString("todayRoute", "")
        v.setOnClickPendingIntent(R.id.today_start, openAppIntent(ctx, 2002, route.ifEmpty { null }))

        val week = d.optJSONArray("week")
        for (i in 0 until 7) {
            val o = week?.optJSONObject(i)
            if (o != null) v.setTextViewText(WEEK_L[i], o.optString("l", ""))
            val res = when (o?.optString("s")) {
                "done" -> R.drawable.week_dot_done
                "today" -> R.drawable.week_dot_today
                "missed" -> R.drawable.week_dot_missed
                "rest" -> R.drawable.week_dot_rest
                else -> R.drawable.week_dot_planned
            }
            v.setImageViewResource(WEEK_D[i], res)
            v.setTextColor(WEEK_L[i], if (o?.optString("s") == "today") Color.parseColor("#B6FF3C") else Color.parseColor("#8A93A6"))
        }

        val steps = d.optInt("steps", 0).coerceAtLeast(0)
        val goal = d.optInt("stepsGoal", 0)
        var pct = d.optDouble("goalPct", Double.NaN)
        if (pct.isNaN()) pct = if (goal > 0) steps.toDouble() / goal else 0.0
        v.setImageViewBitmap(R.id.steps_ring, ringBitmap(ctx, pct.coerceIn(0.0, 1.0)))
        v.setTextViewText(R.id.steps_value, formatSteps(steps))

        val weight = d.optString("weightText", "")
        v.setViewVisibility(R.id.weight_text, if (weight.isBlank()) View.GONE else View.VISIBLE)
        v.setTextViewText(R.id.weight_text, weight)
        return v
    }

    private fun formatSteps(n: Int): String =
        if (n >= 10_000) String.format(Locale.US, "%.1fk", n / 1000.0) else String.format(Locale.getDefault(), "%,d", n)

    /** Steps progress ring; small (~40 KB) so RemoteViews stay well under the binder limit. */
    private fun ringBitmap(ctx: Context, pct: Double): Bitmap {
        val px = (76 * ctx.resources.displayMetrics.density).toInt().coerceIn(96, 200)
        val bmp = Bitmap.createBitmap(px, px, Bitmap.Config.ARGB_8888)
        val c = Canvas(bmp)
        val stroke = px * 0.11f
        val r = RectF(stroke / 2 + 1, stroke / 2 + 1, px - stroke / 2 - 1, px - stroke / 2 - 1)
        val p = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            strokeWidth = stroke
            strokeCap = Paint.Cap.ROUND
        }
        p.color = Color.parseColor("#26314D")
        c.drawArc(r, 0f, 360f, false, p)
        if (pct > 0.0) {
            p.color = Color.parseColor("#B6FF3C")
            c.drawArc(r, -90f, (360.0 * pct).toFloat().coerceAtLeast(4f), false, p)
        }
        return bmp
    }
}

class StreakWidgetProvider : AppWidgetProvider() {
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
        for (id in ids) manager.updateAppWidget(id, ForgeWidgets.streakViewsFor(context, manager, id))
        ForgeWidgets.scheduleRefresh(context, true)
    }

    override fun onAppWidgetOptionsChanged(context: Context, manager: AppWidgetManager, id: Int, newOptions: android.os.Bundle) {
        manager.updateAppWidget(id, ForgeWidgets.streakViewsFor(context, manager, id))
    }

    override fun onDisabled(context: Context) = ForgeWidgets.refreshAll(context)
}

class TodayWidgetProvider : AppWidgetProvider() {
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
        val v = ForgeWidgets.todayViews(context)
        for (id in ids) manager.updateAppWidget(id, v)
        ForgeWidgets.scheduleRefresh(context, true)
    }

    override fun onDisabled(context: Context) = ForgeWidgets.refreshAll(context)
}
