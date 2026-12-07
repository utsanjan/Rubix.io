package com.dopesatan.rubik.io;

import android.app.Application;
import android.webkit.WebSettings;

public class RubixApp extends Application {
    @Override
    public void onCreate() {
        super.onCreate();
        // Load the WebView engine before any screen exists. Loading it later resets the
        // screen's resources to the system day/night setting, which breaks the in-app
        // Light/Dark choice (dialogs and the menu came out half light, half dark).
        try {
            WebSettings.getDefaultUserAgent(this);
        } catch (RuntimeException ignored) {
            // No WebView on this device: the game screen will report it.
        }
        new GameStore(this).applyTheme();
    }
}
