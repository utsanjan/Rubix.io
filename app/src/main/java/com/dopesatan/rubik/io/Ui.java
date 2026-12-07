package com.dopesatan.rubik.io;

import android.app.Activity;
import android.view.View;

import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;

import com.google.android.material.color.DynamicColors;

import java.util.Locale;

/** Small helpers shared by the app's screens. */
final class Ui {
    private Ui() {}

    /** Material You colours on Android 12+. Call before setContentView. */
    static void applyDynamicColors(Activity activity) {
        DynamicColors.applyToActivityIfAvailable(activity);
    }

    /** Pads a view by the system bars / display cutout so nothing sits under them. */
    static void padForSystemBars(View view) {
        final int left = view.getPaddingLeft(), top = view.getPaddingTop(),
                right = view.getPaddingRight(), bottom = view.getPaddingBottom();
        ViewCompat.setOnApplyWindowInsetsListener(view, (v, windowInsets) -> {
            Insets insets = windowInsets.getInsets(WindowInsetsCompat.Type.systemBars()
                    | WindowInsetsCompat.Type.displayCutout());
            v.setPadding(left + insets.left, top + insets.top,
                    right + insets.right, bottom + insets.bottom);
            return windowInsets;
        });
    }

    /** m:ss.cc, e.g. 1:05.37 */
    static String formatTime(long ms) {
        long minutes = ms / 60000;
        long seconds = (ms / 1000) % 60;
        long centis = (ms / 10) % 100;
        return String.format(Locale.US, "%d:%02d.%02d", minutes, seconds, centis);
    }
}
