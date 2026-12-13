package app.forge.gym.wear

import android.app.Activity
import android.content.Context
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.view.View
import android.view.WindowManager
import android.widget.Button
import android.widget.TextView
import com.google.android.gms.wearable.DataClient
import com.google.android.gms.wearable.DataEvent
import com.google.android.gms.wearable.DataEventBuffer
import com.google.android.gms.wearable.DataMapItem
import com.google.android.gms.wearable.Wearable
import java.text.NumberFormat

/**
 * Forge on the watch. Two screens:
 *  - workout (while the phone shows its "workout in progress" notification), by phase:
 *    ex: exercise, set, target, rest ring + countdown, Done set / Skip rest / +30s / Next;
 *    feel: "How did <exercise> feel?" Too easy / Just right / Too hard (+ Skip rest), while the rest runs;
 *    done: "Workout complete 🎉", minutes / sets / volume, Save & finish;
 *    cardio: count-up timer, Pause / Resume, Finish (then the effort question);
 *  - today (otherwise): plan for today with Start <session> / Start cardio / Resume, streak, steps,
 *    water with a +250 ml button.
 * Every tap is a message to the phone, which feeds it into the existing workoutAction /
 * consumeActions (or quickAction / consumeQuickActions) path, so the web app handles it exactly
 * like a notification or widget tap. The phone then publishes the new state back.
 */
class MainActivity : Activity(), DataClient.OnDataChangedListener {

    private val ui = Handler(Looper.getMainLooper())
    private var state: WatchState? = null

    // Rest ring: the phone only sends the end time; the start is when this watch first saw it.
    private var restEnd: Long? = null
    private var restStart = 0L
    private var buzzedFor: Long? = null

    /** Last tap sent and not yet answered by a fresh state from the phone. */
    private var sentAt = 0L
    private var linkProblem: String? = null

    /** "Start" tapped (waiting for the workout to appear) / a workout was just saved from the watch. */
    private var startSentAt = 0L
    private var savedAt = 0L

    private lateinit var ring: RingView
    private lateinit var banner: TextView
    private lateinit var workoutBox: View
    private lateinit var idleBox: View
    private lateinit var wTitle: TextView
    private lateinit var wExercise: TextView
    private lateinit var wRest: TextView
    private lateinit var wFig: FigureView
    private lateinit var wCue: TextView
    private lateinit var wHow: Button
    private var demoOn = false
    private var demoFor = ""
    private lateinit var wSet: TextView
    private lateinit var wPrimary: Button
    private lateinit var wSecondary: Button
    private lateinit var wThird: Button
    private lateinit var wFourth: Button
    private lateinit var wNote: TextView
    private lateinit var iStart: Button
    private lateinit var iTitle: TextView
    private lateinit var iSub: TextView
    private lateinit var iStats: TextView
    private lateinit var iWater: Button
    private lateinit var iWaterSub: TextView

    private val tick = object : Runnable {
        override fun run() {
            onTick()
            ui.postDelayed(this, 250L)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)
        ring = findViewById(R.id.ring)
        banner = findViewById(R.id.banner)
        workoutBox = findViewById(R.id.workout)
        idleBox = findViewById(R.id.idle)
        wTitle = findViewById(R.id.w_title)
        wExercise = findViewById(R.id.w_exercise)
        wRest = findViewById(R.id.w_rest)
        wFig = findViewById(R.id.w_fig)
        wCue = findViewById(R.id.w_cue)
        wHow = findViewById(R.id.w_how)
        wHow.setOnClickListener { demoOn = !demoOn; render() }
        wFig.onCue = { c -> wCue.text = c; wCue.visibility = if (c.isEmpty()) View.GONE else View.VISIBLE }
        wSet = findViewById(R.id.w_set)
        wPrimary = findViewById(R.id.w_primary)
        wSecondary = findViewById(R.id.w_secondary)
        wThird = findViewById(R.id.w_third)
        wFourth = findViewById(R.id.w_fourth)
        wNote = findViewById(R.id.w_note)
        iStart = findViewById(R.id.i_start)
        iTitle = findViewById(R.id.i_title)
        iSub = findViewById(R.id.i_sub)
        iStats = findViewById(R.id.i_stats)
        iWater = findViewById(R.id.i_water)
        iWaterSub = findViewById(R.id.i_water_sub)

        wPrimary.setOnClickListener { v -> (v.tag as? String)?.let { send(it) } }
        wSecondary.setOnClickListener { v -> (v.tag as? String)?.let { send(it) } }
        wThird.setOnClickListener { v -> (v.tag as? String)?.let { send(it) } }
        wFourth.setOnClickListener { v -> (v.tag as? String)?.let { send(it) } }
        iWater.setOnClickListener { send("water") }
        iStart.setOnClickListener {
            startSentAt = System.currentTimeMillis()
            send(WatchState.START)
        }

        applyState(WatchState.load(this))
    }

    override fun onResume() {
        super.onResume()
        try {
            Wearable.getDataClient(this).addListener(this)
            // Latest item already on the watch (pushed while the app was closed).
            Wearable.getDataClient(this).dataItems.addOnSuccessListener { items ->
                try {
                    for (item in items) {
                        if (item.uri.path == WatchState.PATH_STATE) {
                            val raw = DataMapItem.fromDataItem(item).dataMap.getString("json")
                            if (raw != null) accept(raw)
                        }
                    }
                } finally {
                    items.release()
                }
            }
        } catch (_: Exception) {
        }
        // Ask the phone to re-publish (it also reports whether the Forge app is running there).
        PhoneLink.send(this, WatchState.PATH_HELLO, "hi") { ok ->
            linkProblem = if (ok) null else NO_PHONE
            render()
        }
        ui.post(tick)
    }

    override fun onPause() {
        super.onPause()
        ui.removeCallbacks(tick)
        try {
            Wearable.getDataClient(this).removeListener(this)
        } catch (_: Exception) {
        }
    }

    override fun onDataChanged(events: DataEventBuffer) {
        try {
            for (e in events) {
                if (e.type == DataEvent.TYPE_CHANGED && e.dataItem.uri.path == WatchState.PATH_STATE) {
                    val raw = DataMapItem.fromDataItem(e.dataItem).dataMap.getString("json") ?: continue
                    ui.post { accept(raw) }
                }
            }
        } finally {
            events.release()
        }
    }

    private fun accept(raw: String) {
        val s = WatchState.parse(raw) ?: return
        val cur = state
        if (cur != null && s.ts < cur.ts) return
        WatchState.saveRaw(this, raw)
        sentAt = 0L // the phone answered
        linkProblem = null
        applyState(s)
    }

    private fun applyState(s: WatchState?) {
        val before = state?.workout
        if (s?.workout != null) startSentAt = 0L
        // Saved from the watch: the phone hides the workout right after pushing "done today"; bridge the gap.
        if (before?.phase == "done" && s != null && s.workout == null) savedAt = System.currentTimeMillis()
        state = s
        val end = s?.workout?.restEndsAt
        val prev = restEnd
        if (end != prev) {
            val now = System.currentTimeMillis()
            if (end == null) {
                restStart = 0L
            } else {
                // The phone's −15/+15/+30 buttons move the end by whole 15 s steps: keep the ring's start.
                // Anything else is a new rest that starts now.
                val step = if (prev == null) -1L else Math.abs(end - prev) % 15_000L
                val adjusted = prev != null && prev > now && (step < 50L || step > 14_950L)
                if (!adjusted || restStart == 0L) restStart = now
            }
            restEnd = end
        }
        render()
    }

    private fun send(id: String) {
        haptic(longArrayOf(0, 30))
        sentAt = System.currentTimeMillis()
        setButtonsEnabled(false)
        PhoneLink.send(this, WatchState.PATH_ACTION, id) { ok ->
            if (!ok) {
                sentAt = 0L
                linkProblem = NO_PHONE
            }
            render()
        }
        ui.postDelayed({ setButtonsEnabled(true) }, 1200L)
        render()
    }

    private fun setButtonsEnabled(on: Boolean) {
        wPrimary.isEnabled = on
        wSecondary.isEnabled = on
        wThird.isEnabled = on
        wFourth.isEnabled = on
        iWater.isEnabled = on
        iStart.isEnabled = on
    }

    // ---- rendering --------------------------------------------------------------------------

    private fun render() {
        val s = state
        val w = s?.workout
        val now = System.currentTimeMillis()

        banner.text = when {
            linkProblem != null -> linkProblem
            s?.notice != null -> s.notice
            s == null -> ("Open Forge on your phone")
            !s.appAlive -> ("Open Forge on phone")
            sentAt != 0L && now - sentAt > 5000L -> ("No answer — open Forge on phone")
            w == null && s.today?.stale() == true -> ("Open Forge on phone to refresh")
            else -> null
        }
        banner.visibility = if (banner.text.isNullOrEmpty()) View.GONE else View.VISIBLE

        if (w != null) {
            workoutBox.visibility = View.VISIBLE
            idleBox.visibility = View.GONE
            renderWorkout(w, now)
        } else {
            workoutBox.visibility = View.GONE
            idleBox.visibility = View.VISIBLE
            ring.progress = -1f
            window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            renderToday(s?.today)
        }
    }

    private fun renderWorkout(w: WatchState.Workout, now: Long) {
        wTitle.text = w.title
        wExercise.text = w.exercise.ifEmpty { "Workout" }
        wNote.text = w.note ?: ""
        // Animated "how to" is off by default (same view as before); one tap on "Show how" plays it, per exercise.
        if (w.exId != demoFor) { demoFor = w.exId; demoOn = false }
        val can = (w.phase == "ex" || w.phase == "cardio") && w.exId.isNotEmpty() && wFig.setExercise(w.exId)
        val demo = can && demoOn
        wHow.visibility = if (can) View.VISIBLE else View.GONE
        wHow.text = if (demoOn) "Hide demo" else "▶ Show how"
        wFig.visibility = if (demo) View.VISIBLE else View.GONE
        if (!demo) wCue.visibility = View.GONE
        wNote.visibility = if (w.note.isNullOrEmpty()) View.GONE else View.VISIBLE
        val end = restEnd
        val resting = end != null && end > now
        if (resting) {
            wRest.visibility = View.VISIBLE
            wRest.text = WatchState.clock(end - now)
            val total = (end - restStart).coerceAtLeast(1L)
            ring.progress = ((end - now).toFloat() / total.toFloat()).coerceIn(0f, 1f)
            // Keep the screen on for the short rest so the buzz and countdown are seen.
            window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        } else {
            wRest.visibility = View.GONE
            ring.progress = -1f
            window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        }

        val acts = ArrayList(w.actions)
        when (w.phase) {
            "feel" -> {
                // "Just right" first (the big button), then the other answers; Skip rest only while resting.
                wSet.text = if (resting) "Rest · " + w.setLabel else w.setLabel.ifEmpty { w.detail }
                acts.sortBy { if (it.first == "feel:good") 0 else if (it.first.startsWith("feel:")) 1 else 2 }
                if (!resting) acts.removeAll { it.first == "skiprest" || it.first == "rest+30" }
            }
            "done" -> {
                val m = w.summary
                wSet.text = if (m != null) {
                    val l1 = "${m.mins} min · ${m.sets} set" + (if (m.sets == 1) "" else "s")
                    val l2 = listOfNotNull(
                        m.volume.takeIf { it.isNotEmpty() }?.let { "$it lifted" },
                        if (m.prs > 0) "${m.prs} PR" + (if (m.prs > 1) "s" else "") + " 🏆" else null
                    ).joinToString(" · ")
                    if (l2.isEmpty()) l1 else l1 + "\n" + l2
                } else w.setLabel.ifEmpty { w.detail }
                if (acts.none { it.first == "finish" }) acts.add(0, "finish" to "Save & finish")
            }
            "cardio" -> {
                val start = w.timerStart
                val ms = if (start != null) now - start else w.timerElapsed
                wRest.visibility = View.VISIBLE
                wRest.text = WatchState.clock(ms.coerceAtLeast(0L) / 1000L * 1000L)
                wSet.text = w.setLabel.ifEmpty { w.detail }
            }
            else -> {
                wSet.text = if (resting) "Rest · next: " + w.setLabel else w.setLabel.ifEmpty { w.detail }
                // The notification's own actions (context-aware), plus "Next ›" so it is always reachable.
                if (resting) {
                    if (acts.none { it.first == "skiprest" }) acts.add(0, "skiprest" to "Skip rest")
                } else {
                    // Rest ran out on the watch before the phone re-published: offer the next set right away.
                    val wasRest = acts.any { it.first == "skiprest" || it.first == "rest+30" }
                    acts.removeAll { it.first == "skiprest" || it.first == "rest+30" }
                    if (wasRest && acts.none { it.first == "setdone" }) acts.add(0, "setdone" to "Done set ✓")
                    if (acts.none { it.first == "nextex" }) acts.add("nextex" to "Next ›")
                }
            }
        }
        bind(wPrimary, acts.getOrNull(0))
        bind(wSecondary, acts.getOrNull(1))
        bind(wThird, acts.getOrNull(2))
        bind(wFourth, acts.getOrNull(3))
    }

    private fun bind(b: Button, a: Pair<String, String>?) {
        if (a == null) {
            b.visibility = View.GONE
            b.tag = null
            return
        }
        b.visibility = View.VISIBLE
        b.tag = a.first
        b.text = when (a.first) {
            "setdone" -> "Done set ✓"
            "skiprest" -> "Skip rest"
            "nextex" -> "Next ›"
            "rest+30" -> "+30 s"
            "feel:easy" -> "😌 Too easy"
            "feel:good" -> "💪 Just right"
            "feel:hard" -> "🥵 Too hard"
            "finish" -> "Save & finish"
            else -> a.second
        }
    }

    private fun renderToday(t: WatchState.Today?) {
        if (t == null) {
            iTitle.text = "Forge"
            iSub.text = "Open Forge on your phone once to load today's plan."
            iStats.visibility = View.GONE
            iWater.visibility = View.GONE
            iWaterSub.visibility = View.GONE
            return
        }
        val stale = t.stale()
        val now = System.currentTimeMillis()
        val justSaved = now - savedAt < 20_000L
        val starting = now - startSentAt < 10_000L
        iTitle.text = t.title.ifEmpty { "Today" }
        iSub.text = when {
            justSaved -> "Saved ✓ Done today"
            starting -> "Starting on your phone…"
            t.done && !stale -> "Done today ✓ nice work"
            else -> t.sub
        }
        // Start today's session from the watch (the phone decides the label; none = rest day / already done).
        val canStart = !stale && !justSaved && t.startLabel.isNotEmpty()
        iStart.visibility = if (canStart) View.VISIBLE else View.GONE
        if (canStart) iStart.text = if (t.active) "▶ Resume workout" else "▶ " + t.startLabel
        iWater.setBackgroundResource(if (canStart) R.drawable.btn_secondary else R.drawable.btn_primary)
        iWater.setTextColor(if (canStart) 0xFFEEF2FB.toInt() else 0xFF0A0F1E.toInt())
        val nf = NumberFormat.getIntegerInstance()
        val parts = ArrayList<String>()
        parts.add(if (t.streak > 0) "🔥 ${t.streak} day streak" else "Start a streak today")
        if (!stale) parts.add("${nf.format(t.steps)}" + (if (t.stepsGoal > 0) " / ${nf.format(t.stepsGoal)}" else "") + " steps")
        iStats.text = parts.joinToString("\n")
        iStats.visibility = View.VISIBLE
        iWater.visibility = View.VISIBLE
        iWaterSub.visibility = View.VISIBLE
        val water = if (stale) 0.0 else t.water
        iWaterSub.text = if (t.waterGoal > 0) "💧 ${WatchState.litres(water)} / ${WatchState.litres(t.waterGoal)} L today"
        else "💧 ${WatchState.litres(water)} L today"
    }

    private fun onTick() {
        val end = restEnd
        val now = System.currentTimeMillis()
        if (end != null && now >= end && buzzedFor != end && state?.workout != null) {
            buzzedFor = end
            // Only buzz for a rest that actually ran on screen (not a stale one from long ago).
            if (now - end < 10_000L) haptic(longArrayOf(0, 400, 150, 400, 150, 400))
        }
        // Redraw only while something moves: the rest countdown (plus one tick after it ends, to swap
        // the buttons) or a tap waiting for the phone's answer. Otherwise the screen is static.
        val resting = end != null && state?.workout != null && now < end + 1_000L
        val timer = state?.workout?.let { it.phase == "cardio" && it.timerStart != null } == true
        val waiting = startSentAt != 0L && now - startSentAt < 11_000L || savedAt != 0L && now - savedAt < 21_000L
        if (resting || timer || waiting || sentAt != 0L) render()
    }

    private fun haptic(pattern: LongArray) {
        try {
            val v: Vibrator? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                (getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as? VibratorManager)?.defaultVibrator
            } else {
                @Suppress("DEPRECATION")
                getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
            }
            if (v != null && v.hasVibrator()) v.vibrate(VibrationEffect.createWaveform(pattern, -1))
        } catch (_: Exception) {
        }
    }

    companion object {
        private const val NO_PHONE = "Phone not connected"
    }
}
