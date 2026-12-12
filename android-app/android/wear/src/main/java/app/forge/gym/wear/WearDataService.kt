package app.forge.gym.wear

import androidx.wear.tiles.TileService
import com.google.android.gms.wearable.DataEvent
import com.google.android.gms.wearable.DataEventBuffer
import com.google.android.gms.wearable.DataMapItem
import com.google.android.gms.wearable.WearableListenerService

/** Caches the phone's state while the app is closed (for the next launch and the tile). */
class WearDataService : WearableListenerService() {
    override fun onDataChanged(events: DataEventBuffer) {
        var changed = false
        try {
            for (e in events) {
                if (e.type != DataEvent.TYPE_CHANGED || e.dataItem.uri.path != WatchState.PATH_STATE) continue
                val raw = DataMapItem.fromDataItem(e.dataItem).dataMap.getString("json") ?: continue
                val next = WatchState.parse(raw) ?: continue
                val cur = WatchState.load(this)
                if (cur != null && next.ts < cur.ts) continue
                WatchState.saveRaw(this, raw)
                changed = true
            }
        } finally {
            events.release()
        }
        if (changed) {
            try {
                TileService.getUpdater(this).requestUpdate(ForgeTileService::class.java)
            } catch (_: Exception) {
            }
        }
    }
}
