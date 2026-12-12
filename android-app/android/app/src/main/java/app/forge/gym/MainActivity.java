package app.forge.gym;

import android.content.Intent;
import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.os.Bundle;
import android.view.View;
import android.view.Window;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import androidx.activity.EdgeToEdge;
import androidx.activity.SystemBarStyle;
import androidx.appcompat.app.AlertDialog;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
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
        setUpSystemBars();
        setUpBackHandling();
        // No explicit rationale check here: BridgeActivity.load() already routes the launch intent
        // through onNewIntent() during super.onCreate().
    }

    private static final int FORGE_BG = 0xFF0A0F1E;

    /**
     * Keeps the web app out of the status bar, display cutout and gesture/navigation bar on every
     * Android version (Android 15+ enforces edge-to-edge; we opt in everywhere for consistency).
     *
     * Capacitor's own SystemBars inset handling is disabled in capacitor.config.json
     * (plugins.SystemBars.insetsHandling = "disable"): because index.html uses viewport-fit=cover it
     * would otherwise pass the insets through to the page on WebView 140+ and rely on CSS
     * env(safe-area-inset-*), which left content under the bars. Instead the decor view is padded
     * natively and the WebView receives zero insets, so env(safe-area-inset-*) is 0 (no double
     * spacing). The IME is handled the same way (adjustResize): the bottom padding grows to the
     * keyboard height, so the WebView shrinks and focused inputs stay visible.
     */
    private void setUpSystemBars() {
        Window window = getWindow();
        EdgeToEdge.enable(this, SystemBarStyle.dark(Color.TRANSPARENT), SystemBarStyle.dark(Color.TRANSPARENT));
        window.setBackgroundDrawable(new ColorDrawable(FORGE_BG));
        View decor = window.getDecorView();
        decor.setBackgroundColor(FORGE_BG);
        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(window, decor);
        controller.setAppearanceLightStatusBars(false);
        controller.setAppearanceLightNavigationBars(false);

        final int barsAndCutout = WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout();
        ViewCompat.setOnApplyWindowInsetsListener(decor, (v, insets) -> {
            Insets bars = insets.getInsets(barsAndCutout);
            Insets ime = insets.getInsets(WindowInsetsCompat.Type.ime());
            boolean imeVisible = insets.isVisible(WindowInsetsCompat.Type.ime());
            int bottom = imeVisible ? Math.max(ime.bottom, bars.bottom) : bars.bottom;
            v.setPadding(bars.left, bars.top, bars.right, bottom);
            // Hand the WebView zero insets instead of CONSUMED so Chromium keeps recalculating
            // safe areas correctly (https://issues.chromium.org/issues/461332423).
            return new WindowInsetsCompat.Builder(insets)
                .setInsets(barsAndCutout, Insets.NONE)
                .setInsets(WindowInsetsCompat.Type.ime(), Insets.NONE)
                .setVisible(WindowInsetsCompat.Type.ime(), false)
                .build();
        });
        ViewCompat.requestApplyInsets(decor);
    }

    private static final String BACK_JS = "(window.__forgeBack?window.__forgeBack():'exit')";
    private static final long BACK_TIMEOUT_MS = 1500;
    private long backPendingSince = 0;

    /**
     * Back button / gesture: ask the web app first. window.__forgeBack() returns 'handled' when it
     * navigated or closed something, or 'exit' at the root screen; then (or if the page doesn't
     * answer) the task is moved to the background instead of finishing, so state and timers survive.
     * This callback is always enabled, so the default "finish activity" never runs (Capacitor core
     * has no back handling of its own without @capacitor/app).
     */
    private void setUpBackHandling() {
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView webView = getBridge() != null ? getBridge().getWebView() : null;
                if (webView == null) {
                    moveTaskToBack(true);
                    return;
                }
                long now = System.currentTimeMillis();
                if (backPendingSince != 0 && now - backPendingSince < BACK_TIMEOUT_MS) {
                    return; // still waiting for the page to answer the previous press
                }
                backPendingSince = now;
                try {
                    webView.evaluateJavascript(BACK_JS, result -> {
                        backPendingSince = 0;
                        if (result == null || "null".equals(result) || "\"exit\"".equals(result)) {
                            moveTaskToBack(true);
                        }
                    });
                } catch (Exception e) {
                    backPendingSince = 0;
                    moveTaskToBack(true);
                }
            }
        });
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
