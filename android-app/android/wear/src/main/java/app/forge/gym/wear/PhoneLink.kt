package app.forge.gym.wear

import android.content.Context
import com.google.android.gms.wearable.CapabilityClient
import com.google.android.gms.wearable.Node
import com.google.android.gms.wearable.Wearable

/** Watch → phone messages. Callbacks run on the main thread. */
object PhoneLink {

    /** Phone nodes running Forge (capability "forge_phone"); falls back to any connected node. */
    fun phones(ctx: Context, cb: (List<Node>) -> Unit) {
        val app = ctx.applicationContext
        try {
            Wearable.getCapabilityClient(app)
                .getCapability(WatchState.CAP_PHONE, CapabilityClient.FILTER_REACHABLE)
                .addOnSuccessListener { info ->
                    val nodes = info.nodes.toList()
                    if (nodes.isNotEmpty()) cb(nodes) else connected(app, cb)
                }
                .addOnFailureListener { connected(app, cb) }
        } catch (e: Exception) {
            cb(emptyList())
        }
    }

    private fun connected(ctx: Context, cb: (List<Node>) -> Unit) {
        try {
            Wearable.getNodeClient(ctx).connectedNodes
                .addOnSuccessListener { cb(it) }
                .addOnFailureListener { cb(emptyList()) }
        } catch (e: Exception) {
            cb(emptyList())
        }
    }

    /** Sends [path] with a UTF-8 payload to every reachable phone. `cb(true)` if at least one accepted it. */
    fun send(ctx: Context, path: String, payload: String, cb: (Boolean) -> Unit) {
        val app = ctx.applicationContext
        phones(app) { nodes ->
            if (nodes.isEmpty()) {
                cb(false)
                return@phones
            }
            var pending = nodes.size
            var ok = false
            nodes.forEach { n ->
                Wearable.getMessageClient(app).sendMessage(n.id, path, payload.toByteArray(Charsets.UTF_8))
                    .addOnCompleteListener { t ->
                        if (t.isSuccessful) ok = true
                        pending--
                        if (pending == 0) cb(ok)
                    }
            }
        }
    }
}
