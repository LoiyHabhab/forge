package app.forge.gym.wear

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.os.SystemClock
import android.util.AttributeSet
import android.view.View
import org.json.JSONObject

/** Looping stick-figure demo of the current exercise (poses come from assets/anims.json, made by dev/gen-watch-anims.mjs). */
class FigureView @JvmOverloads constructor(c: Context, a: AttributeSet? = null) : View(c, a) {
    private class Anim(val dur: Float, val poses: List<FloatArray>, val holds: List<Float>, val cues: List<String>)

    private var anim: Anim? = null
    private var id = ""
    private var t0 = 0L
    var onCue: ((String) -> Unit)? = null
    private var lastCue = -1
    private val limb = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.parseColor("#EEF2FB"); strokeWidth = 5f; strokeCap = Paint.Cap.ROUND; style = Paint.Style.STROKE }
    private val back = Paint(limb).apply { color = Color.parseColor("#8F9BB8") }
    private val head = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.parseColor("#B6FF3C"); style = Paint.Style.FILL }
    private val floor = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.parseColor("#2A3350"); strokeWidth = 3f; strokeCap = Paint.Cap.ROUND }

    companion object {
        private var cache: JSONObject? = null
        private fun db(c: Context): JSONObject = cache ?: try {
            JSONObject(c.assets.open("anims.json").bufferedReader().use { it.readText() })
        } catch (e: Exception) { JSONObject() }.also { cache = it }
    }

    /** Returns true when this exercise has a demo. */
    fun setExercise(exId: String): Boolean {
        if (exId == id) return anim != null
        id = exId; lastCue = -1; t0 = SystemClock.uptimeMillis()
        val o = db(context).optJSONObject(exId)
        anim = o?.let {
            val p = it.getJSONArray("p"); val h = it.getJSONArray("h"); val cu = it.getJSONArray("c")
            Anim(it.optDouble("d", 1000.0).toFloat() * 1.15f,
                (0 until p.length()).map { i -> val r = p.getJSONArray(i); FloatArray(r.length()) { k -> r.getDouble(k).toFloat() } },
                (0 until h.length()).map { i -> h.getDouble(i).toFloat() },
                (0 until cu.length()).map { i -> cu.getString(i) })
        }
        invalidate()
        return anim != null
    }

    override fun onVisibilityChanged(v: View, vis: Int) { super.onVisibilityChanged(v, vis); if (vis == VISIBLE) { lastCue = -1; t0 = SystemClock.uptimeMillis() } }

    override fun onAttachedToWindow() { super.onAttachedToWindow(); invalidate() }

    private fun ease(x: Float) = x * x * (3 - 2 * x)

    override fun onDraw(cv: Canvas) {
        val an = anim ?: return
        val n = an.poses.size
        // ping-pong path 0..n-1..1, each step = dur ms, each end pose holds
        val path = ArrayList<Int>().apply { for (i in 0 until n) add(i); for (i in n - 2 downTo 1) add(i) }
        var total = 0f
        for (k in path.indices) total += an.holds[path[k]] + (if (k < path.size - 1 || n > 1) an.dur else 0f)
        var tl = ((SystemClock.uptimeMillis() - t0) % total.toLong().coerceAtLeast(1L)).toFloat()
        var pose = an.poses[0]; var idx = 0
        for (k in path.indices) {
            val a = path[k]; val b = path[(k + 1) % path.size]
            val hold = an.holds[a]
            if (tl < hold) { pose = an.poses[a]; idx = a; break }
            tl -= hold
            if (tl < an.dur) { val f = ease(tl / an.dur); val pa = an.poses[a]; val pb = an.poses[b]; pose = FloatArray(pa.size) { i -> pa[i] + (pb[i] - pa[i]) * f }; idx = if (f > .5f) b else a; break }
            tl -= an.dur
        }
        if (idx != lastCue) { lastCue = idx; onCue?.invoke(an.cues.getOrElse(idx) { "" }) }
        // viewBox 260x190, floor y=170
        val s = minOf(width / 260f, height / 190f)
        val ox = (width - 260f * s) / 2f; val oy = (height - 190f * s) / 2f
        fun X(i: Int) = ox + pose[i * 2] * s
        fun Y(i: Int) = oy + pose[i * 2 + 1] * s
        limb.strokeWidth = 11f * s; back.strokeWidth = 11f * s; floor.strokeWidth = 3f * s
        cv.drawLine(ox + 20 * s, oy + 173 * s, ox + 240 * s, oy + 173 * s, floor)
        // order: 0 hip 1 neck 2 head 3 knee 4 foot 5 toe 6 kneeB 7 footB 8 toeB 9 elbow 10 hand 11 elbowB 12 handB
        fun seg(p: Paint, a: Int, b: Int) = cv.drawLine(X(a), Y(a), X(b), Y(b), p)
        seg(back, 0, 6); seg(back, 6, 7); seg(back, 7, 8); seg(back, 1, 11); seg(back, 11, 12)
        seg(limb, 0, 1); seg(limb, 0, 3); seg(limb, 3, 4); seg(limb, 4, 5); seg(limb, 1, 9); seg(limb, 9, 10)
        cv.drawCircle(X(2), Y(2), 8f * s, head)
        postInvalidateOnAnimation()
    }
}
