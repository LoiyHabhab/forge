package app.forge.gym;

import android.content.Intent;
import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import androidx.appcompat.app.AlertDialog;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    private static final String ACTION_RATIONALE = "androidx.health.ACTION_SHOW_PERMISSIONS_RATIONALE";
    private static final String ACTION_PERMISSION_USAGE = "android.intent.action.VIEW_PERMISSION_USAGE";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // Custom plugins must be registered before the bridge is created in super.onCreate.
        registerPlugin(ForgeHealthPlugin.class);
        registerPlugin(ForgeNativePlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        // No explicit rationale check here: BridgeActivity.load() already routes the launch intent
        // through onNewIntent() during super.onCreate().
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        maybeShowHealthRationale(intent);
    }

    /** Health Connect opens the app with these actions to show why we read health data. */
    private void maybeShowHealthRationale(Intent intent) {
        if (intent == null) return;
        String action = intent.getAction();
        if (ACTION_RATIONALE.equals(action) || ACTION_PERMISSION_USAGE.equals(action)) {
            new AlertDialog.Builder(this)
                .setTitle(R.string.health_rationale_title)
                .setMessage(R.string.health_rationale_body)
                .setPositiveButton(android.R.string.ok, null)
                .show();
        }
    }
}
