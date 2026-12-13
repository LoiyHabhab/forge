package app.forge.gym.wear

import android.content.Context
import org.json.JSONObject
import java.time.LocalDate
import java.util.Locale

/**
 * What the phone publishes on the Wearable Data Layer (DataItem "/forge/state", key "json").
 * Built on the phone by ForgeWear.kt from the same data as the ongoing workout notification
 * (ForgeNative.showWorkout/updateWorkout) and the home-screen widget snapshot (setWidgetData).
 */
data class WatchState(
    val ts: Long,
    /** The Forge app (WebView) on the phone is running, so taps are applied right away. */
    val appAlive: Boolean,
    val workout: Workout?,
    val today: Today?,
    /** Short message from the phone, e.g. "Tap “Start workout” on your phone". */
    val notice: String? = null
) {
    data class Workout(
        val title: String,
        val exercise: String,
        val detail: String,
        val setLabel: String,
        val restEndsAt: Long?,
        /**
         * Context buttons, same ids as the phone notification: setdone, skiprest, rest+30, nextex,
         * feel:easy|good|hard, finish, cstart, cpause, cfinish. Up to 4.
         */
        val actions: List<Pair<String, String>>,
        /** ex (sets/rest) | feel (how did it feel?) | done (summary + Save & finish) | cardio */
        val phase: String = "ex",
        /** Confirmation to show briefly, e.g. "No answer — counted as “Just right”". */
        val note: String? = null,
        /** phase done: "42 min", "18 sets", "3,240 kg" (volume may be empty), new PRs. */
        val summary: Summary? = null,
        /** phase cardio: count-up from this time while the timer runs; else the paused elapsed time. */
        val timerStart: Long? = null,
        val timerElapsed: Long = 0L,
        /** Forge exercise id, for the animated demo. */
        val exId: String = ""
    )

    data class Summary(val mins: Int, val sets: Int, val volume: String, val prs: Int)

    data class Today(
        val day: String,
        val title: String,
        val sub: String,
        val type: String,
        val done: Boolean,
        val streak: Int,
        val steps: Int,
        val stepsGoal: Int,
        val water: Double,
        val waterGoal: Double,
        /** "Start Full Body A" / "Start cardio" / "Resume workout"; empty = nothing to start today. */
        val startLabel: String = "",
        val active: Boolean = false
    ) {
        /** Snapshot is from an earlier day (phone app not opened today). */
        fun stale(): Boolean = day != LocalDate.now().toString()
    }

    companion object {
        const val PATH_STATE = "/forge/state"
        const val PATH_ACTION = "/forge/action"
        const val PATH_HELLO = "/forge/hello"
        /** Idle screen "Start …" / "Resume" (phone: ForgeWear.START). */
        const val START = "startToday"
        const val CAP_PHONE = "forge_phone"

        private const val PREFS = "forge_watch"
        private const val KEY_STATE = "state"

        fun parse(raw: String?): WatchState? {
            if (raw.isNullOrEmpty()) return null
            return try {
                val o = JSONObject(raw)
                val w = o.optJSONObject("workout")
                val t = o.optJSONObject("today")
                WatchState(
                    o.optLong("ts", 0L),
                    o.optBoolean("appAlive", false),
                    w?.let {
                        val arr = it.optJSONArray("actions")
                        val acts = ArrayList<Pair<String, String>>()
                        if (arr != null) for (i in 0 until arr.length()) {
                            val a = arr.optJSONObject(i) ?: continue
                            val id = a.optString("id", "")
                            if (id.isNotEmpty()) acts.add(id to a.optString("label", id))
                        }
                        val rest = if (it.isNull("restEndsAtEpochMs")) null
                        else it.optLong("restEndsAtEpochMs", 0L).takeIf { v -> v > 0L }
                        val sum = it.optJSONObject("summary")?.let { m ->
                            Summary(m.optInt("mins", 0), m.optInt("sets", 0), m.optString("volume", ""), m.optInt("prs", 0))
                        }
                        val timer = if (it.isNull("timerStartEpochMs")) null
                        else it.optLong("timerStartEpochMs", 0L).takeIf { v -> v > 0L }
                        Workout(
                            it.optString("title", "Workout"),
                            it.optString("exercise", ""),
                            it.optString("detail", ""),
                            it.optString("setLabel", ""),
                            rest,
                            acts,
                            it.optString("phase", "ex").ifEmpty { "ex" },
                            if (it.isNull("note")) null else it.optString("note", "").ifEmpty { null },
                            sum,
                            timer,
                            it.optLong("timerElapsedMs", 0L),
                            it.optString("exId", "")
                        )
                    },
                    t?.let {
                        Today(
                            it.optString("day", ""),
                            it.optString("todayTitle", ""),
                            it.optString("todaySub", ""),
                            it.optString("todayType", "rest"),
                            it.optBoolean("todayDone", false),
                            it.optInt("streak", 0),
                            it.optInt("steps", 0),
                            it.optInt("stepsGoal", 0),
                            it.optDouble("water", 0.0).let { v -> if (v.isNaN()) 0.0 else v },
                            it.optDouble("waterGoal", 0.0).let { v -> if (v.isNaN()) 0.0 else v },
                            if (it.isNull("startLabel")) "" else it.optString("startLabel", ""),
                            it.optBoolean("activeWorkout", false)
                        )
                    },
                    if (o.isNull("notice")) null else o.optString("notice", "").ifEmpty { null }
                )
            } catch (e: Exception) {
                null
            }
        }

        fun saveRaw(ctx: Context, raw: String) {
            ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY_STATE, raw).apply()
        }

        fun load(ctx: Context): WatchState? =
            parse(ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_STATE, null))

        fun litres(v: Double): String {
            val r = Math.round(v * 100.0) / 100.0
            return if (r == Math.floor(r)) String.format(Locale.US, "%.0f", r)
            else String.format(Locale.US, "%.2f", r).trimEnd('0')
        }

        fun clock(ms: Long): String {
            val s = ((ms + 999) / 1000).coerceAtLeast(0)
            return String.format(Locale.US, "%d:%02d", s / 60, s % 60)
        }
    }
}
