package com.unsascode.explorer;

import android.os.Bundle;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

// 0.2.12 (tablet): full screen — the status and navigation bars hide (a swipe from the edge shows them for a moment), so the Explorer
// gets the whole 1280 × 800 of the Tab S8; with the bars the page had 1280 × 716 and the map 490 px
public class MainActivity extends BridgeActivity {
    // security audit 0.2.14 (finding 4): the app's own plugin that seals the secrets with a key in the Android Keystore — Capacitor
    // takes plugins registered before the bridge starts in super.onCreate
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(SecretsPlugin.class);
        super.onCreate(savedInstanceState);
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (!hasFocus) return;
        WindowInsetsControllerCompat bars = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        bars.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        bars.hide(WindowInsetsCompat.Type.systemBars());
    }
}
