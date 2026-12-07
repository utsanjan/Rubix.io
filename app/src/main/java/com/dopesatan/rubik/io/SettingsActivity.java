package com.dopesatan.rubik.io;

import android.os.Bundle;

import androidx.activity.EdgeToEdge;
import androidx.appcompat.app.AppCompatActivity;

import com.google.android.material.appbar.MaterialToolbar;
import com.google.android.material.button.MaterialButtonToggleGroup;
import com.google.android.material.materialswitch.MaterialSwitch;

/** Theme, difficulty, inspection time, haptics and sound. */
public class SettingsActivity extends AppCompatActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        Ui.applyDynamicColors(this);
        EdgeToEdge.enable(this);
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_settings);
        Ui.padForSystemBars(findViewById(R.id.root));
        GameStore store = new GameStore(this);

        MaterialToolbar toolbar = findViewById(R.id.toolbar);
        toolbar.setNavigationOnClickListener(v -> finish());

        MaterialButtonToggleGroup themeGroup = findViewById(R.id.themeGroup);
        int[] themeIds = {R.id.btThemeSystem, R.id.btThemeLight, R.id.btThemeDark};
        themeGroup.check(themeIds[store.getTheme()]);
        themeGroup.addOnButtonCheckedListener((g, checkedId, isChecked) -> {
            if (!isChecked) return;
            for (int i = 0; i < themeIds.length; i++) {
                if (themeIds[i] == checkedId && i != store.getTheme()) {
                    store.setTheme(i);
                    store.applyTheme();
                }
            }
        });

        MaterialButtonToggleGroup group = findViewById(R.id.difficultyGroup);
        int[] ids = {R.id.btEasy, R.id.btNormal, R.id.btHard};
        group.check(ids[store.getDifficulty()]);
        group.addOnButtonCheckedListener((g, checkedId, isChecked) -> {
            if (!isChecked) return;
            for (int i = 0; i < ids.length; i++) if (ids[i] == checkedId) store.setDifficulty(i);
        });

        MaterialSwitch inspection = findViewById(R.id.swInspection);
        inspection.setChecked(store.isInspectionOn());
        inspection.setOnCheckedChangeListener((b, on) -> store.setInspectionOn(on));

        MaterialSwitch haptics = findViewById(R.id.swHaptics);
        haptics.setChecked(store.isHapticsOn());
        haptics.setOnCheckedChangeListener((b, on) -> store.setHapticsOn(on));

        MaterialSwitch sound = findViewById(R.id.swSound);
        sound.setChecked(store.isSoundOn());
        sound.setOnCheckedChangeListener((b, on) -> store.setSoundOn(on));
    }
}
