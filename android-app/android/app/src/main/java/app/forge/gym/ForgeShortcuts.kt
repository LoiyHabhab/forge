package app.forge.gym

import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.core.content.pm.ShortcutInfoCompat
import androidx.core.content.pm.ShortcutManagerCompat
import androidx.core.graphics.drawable.IconCompat

/**
 * Launcher shortcuts (long-press the Forge icon). Published as dynamic shortcuts on every app start
 * rather than static XML ones: static shortcuts always launch with FLAG_ACTIVITY_CLEAR_TASK, which
 * would restart the WebView (and a running workout) every time. These use the same intent shape as
 * the widgets, so the route reaches JS through ForgeNativePlugin.handleOnNewIntent → getLaunchRoute()
 * on a cold start or the `route` event when the app is already open.
 *
 * Routes starting with /do/ are actions handled in js/native.js (launchRoute).
 */
object ForgeShortcuts {

    private data class Def(val id: String, val short: Int, val long: Int, val icon: Int, val route: String)

    private val DEFS = listOf(
        Def("start", R.string.shortcut_start_short, R.string.shortcut_start_long, R.drawable.ic_shortcut_start, "/do/start"),
        Def("weight", R.string.shortcut_weight_short, R.string.shortcut_weight_long, R.drawable.ic_shortcut_weight, "/do/weight"),
        Def("food", R.string.shortcut_food_short, R.string.shortcut_food_long, R.drawable.ic_shortcut_food, "/food"),
        Def("water", R.string.shortcut_water_short, R.string.shortcut_water_long, R.drawable.ic_shortcut_water, "/do/water")
    )

    fun publish(ctx: Context) {
        val max = try {
            ShortcutManagerCompat.getMaxShortcutCountPerActivity(ctx)
        } catch (e: Exception) {
            4
        }
        val list = DEFS.take(max.coerceAtLeast(1)).mapIndexed { i, d ->
            val intent = Intent(ctx, MainActivity::class.java)
                .setAction(Intent.ACTION_VIEW)
                .setData(Uri.parse("forge://shortcut/${d.id}"))
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
                .putExtra(ForgeWidgets.EXTRA_ROUTE, d.route)
            ShortcutInfoCompat.Builder(ctx, d.id)
                .setShortLabel(ctx.getString(d.short))
                .setLongLabel(ctx.getString(d.long))
                .setIcon(IconCompat.createWithResource(ctx, d.icon))
                .setIntent(intent)
                .setRank(i)
                .build()
        }
        ShortcutManagerCompat.setDynamicShortcuts(ctx, list)
    }
}
