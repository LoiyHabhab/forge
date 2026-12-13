package app.forge.gym.wear

import androidx.concurrent.futures.CallbackToFutureAdapter
import androidx.wear.protolayout.ActionBuilders
import androidx.wear.protolayout.ColorBuilders.argb
import androidx.wear.protolayout.DimensionBuilders.dp
import androidx.wear.protolayout.DimensionBuilders.expand
import androidx.wear.protolayout.DimensionBuilders.sp
import androidx.wear.protolayout.LayoutElementBuilders
import androidx.wear.protolayout.ModifiersBuilders
import androidx.wear.protolayout.ResourceBuilders
import androidx.wear.protolayout.TimelineBuilders
import androidx.wear.tiles.RequestBuilders
import androidx.wear.tiles.TileBuilders
import androidx.wear.tiles.TileService
import com.google.common.util.concurrent.ListenableFuture
import java.text.DateFormat
import java.text.NumberFormat
import java.util.Date

/**
 * "Forge workout" tile: the current exercise and set (with the time the rest ends) during a workout,
 * otherwise today's plan, streak and steps. Tapping it opens the watch app. Static text only (no
 * live countdown) to stay on the stable ProtoLayout API; the app shows the ticking ring.
 */
class ForgeTileService : TileService() {

    override fun onTileRequest(requestParams: RequestBuilders.TileRequest): ListenableFuture<TileBuilders.Tile> =
        CallbackToFutureAdapter.getFuture { c ->
            val tile = TileBuilders.Tile.Builder()
                .setResourcesVersion(RES_VERSION)
                .setFreshnessIntervalMillis(freshness())
                .setTileTimeline(TimelineBuilders.Timeline.fromLayoutElement(layout()))
                .build()
            c.set(tile)
            "forge-tile"
        }

    override fun onTileResourcesRequest(
        requestParams: RequestBuilders.ResourcesRequest
    ): ListenableFuture<ResourceBuilders.Resources> =
        CallbackToFutureAdapter.getFuture { c ->
            c.set(ResourceBuilders.Resources.Builder().setVersion(RES_VERSION).build())
            "forge-tile-res"
        }

    /**
     * New phone state re-renders the tile right away (WearDataService.requestUpdate), so the timer is
     * only for what changes on its own: the end of a rest ("Rest until" must go) and the day rolling over.
     */
    private fun freshness(): Long {
        val now = System.currentTimeMillis()
        val rest = WatchState.load(this)?.workout?.restEndsAt
        if (rest != null && rest > now) return (rest - now + 1_000L).coerceAtLeast(5_000L)
        return 60 * 60 * 1000L
    }

    private fun text(s: String, size: Float, color: Int, bold: Boolean = false, lines: Int = 1): LayoutElementBuilders.LayoutElement =
        LayoutElementBuilders.Text.Builder()
            .setText(s)
            .setMaxLines(lines)
            .setFontStyle(
                LayoutElementBuilders.FontStyle.Builder()
                    .setSize(sp(size))
                    .setColor(argb(color))
                    .setWeight(if (bold) LayoutElementBuilders.FONT_WEIGHT_BOLD else LayoutElementBuilders.FONT_WEIGHT_NORMAL)
                    .build()
            )
            .build()

    private fun gap(h: Float): LayoutElementBuilders.LayoutElement =
        LayoutElementBuilders.Spacer.Builder().setHeight(dp(h)).build()

    private fun layout(): LayoutElementBuilders.LayoutElement {
        val s = WatchState.load(this)
        val col = LayoutElementBuilders.Column.Builder()
            .setHorizontalAlignment(LayoutElementBuilders.HORIZONTAL_ALIGN_CENTER)
        val w = s?.workout
        val t = s?.today
        if (w != null) {
            val head = when (w.phase) {
                "feel" -> "FORGE · HOW DID IT FEEL?"
                "done" -> "FORGE · COMPLETE 🎉"
                "cardio" -> "FORGE · CARDIO"
                else -> "FORGE · WORKOUT"
            }
            col.addContent(text(head, 11f, LIME, bold = true))
            col.addContent(gap(4f))
            col.addContent(text(w.exercise.ifEmpty { w.title }, 16f, TX, bold = true, lines = 2))
            col.addContent(gap(2f))
            col.addContent(text(w.setLabel.ifEmpty { w.detail }, 13f, TX, lines = 2))
            val rest = w.restEndsAt
            if (rest != null && rest > System.currentTimeMillis()) {
                col.addContent(gap(4f))
                col.addContent(text("Rest until " + DateFormat.getTimeInstance(DateFormat.MEDIUM).format(Date(rest)), 12f, LIME))
            }
            col.addContent(gap(6f))
            col.addContent(text(if (w.phase == "done") "Tap to save" else "Tap to open", 11f, MUTED))
        } else if (t != null) {
            val stale = t.stale()
            col.addContent(text("FORGE · TODAY", 11f, LIME, bold = true))
            col.addContent(gap(4f))
            col.addContent(text(t.title.ifEmpty { "Today" }, 16f, TX, bold = true, lines = 2))
            col.addContent(gap(2f))
            col.addContent(text(if (t.done && !stale) "Done today ✓" else t.sub, 12f, MUTED, lines = 2))
            col.addContent(gap(6f))
            col.addContent(text(if (t.streak > 0) "🔥 ${t.streak} day streak" else "Start a streak today", 13f, TX))
            if (!stale) {
                col.addContent(text(NumberFormat.getIntegerInstance().format(t.steps) + " steps", 13f, TX))
                if (t.startLabel.isNotEmpty()) {
                    col.addContent(gap(4f))
                    col.addContent(text("▶ " + (if (t.active) "Resume workout" else t.startLabel), 12f, LIME))
                }
            } else {
                col.addContent(text("Open Forge on phone to refresh", 11f, WARN))
            }
        } else {
            col.addContent(text("FORGE", 13f, LIME, bold = true))
            col.addContent(gap(4f))
            col.addContent(text("Open Forge on your phone", 13f, TX, lines = 2))
        }

        val open = ModifiersBuilders.Clickable.Builder()
            .setId("open")
            .setOnClick(
                ActionBuilders.LaunchAction.Builder()
                    .setAndroidActivity(
                        ActionBuilders.AndroidActivity.Builder()
                            .setPackageName(packageName)
                            .setClassName(MainActivity::class.java.name)
                            .build()
                    )
                    .build()
            )
            .build()

        return LayoutElementBuilders.Box.Builder()
            .setWidth(expand())
            .setHeight(expand())
            .setModifiers(ModifiersBuilders.Modifiers.Builder().setClickable(open).build())
            .addContent(col.build())
            .build()
    }

    companion object {
        private const val RES_VERSION = "1"
        private const val LIME = 0xFFB6FF3C.toInt()
        private const val TX = 0xFFEEF2FB.toInt()
        private const val MUTED = 0xFF8F9BB8.toInt()
        private const val WARN = 0xFFFFB547.toInt()
    }
}
