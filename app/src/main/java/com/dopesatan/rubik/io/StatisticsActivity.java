package com.dopesatan.rubik.io;

import android.os.Bundle;
import android.text.format.DateUtils;
import android.view.LayoutInflater;
import android.view.View;
import android.widget.GridLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

import androidx.activity.EdgeToEdge;
import androidx.appcompat.app.AppCompatActivity;

import com.google.android.material.appbar.MaterialToolbar;
import com.google.android.material.dialog.MaterialAlertDialogBuilder;
import com.google.android.material.textfield.MaterialAutoCompleteTextView;

import java.util.List;

/** Best time, averages and solve history. */
public class StatisticsActivity extends AppCompatActivity {

    private static final int HISTORY_ROWS = 100;
    private GameStore store;
    private Puzzles.Puzzle puzzle;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        Ui.applyDynamicColors(this);
        EdgeToEdge.enable(this);
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_statistics);
        Ui.padForSystemBars(findViewById(R.id.root));
        store = new GameStore(this);

        puzzle = Puzzles.get(store.getPuzzle());
        String[] names = new String[Puzzles.ALL.size()];
        for (int i = 0; i < names.length; i++) names[i] = getString(Puzzles.ALL.get(i).name);
        MaterialAutoCompleteTextView menu = findViewById(R.id.puzzleMenu);
        menu.setSimpleItems(names);
        menu.setText(getString(puzzle.name), false);
        menu.setOnItemClickListener((parent, view, position, id) -> {
            puzzle = Puzzles.ALL.get(position);
            render();
        });

        MaterialToolbar toolbar = findViewById(R.id.toolbar);
        toolbar.setNavigationOnClickListener(v -> finish());
        findViewById(R.id.btClear).setOnClickListener(v -> new MaterialAlertDialogBuilder(this)
                .setTitle(R.string.stats_clear_title)
                .setMessage(R.string.stats_clear_message)
                .setNegativeButton(R.string.action_cancel, null)
                .setPositiveButton(R.string.stats_clear_confirm, (d, w) -> {
                    store.clearSolves();
                    render();
                })
                .show());
        render();
    }

    private void render() {
        List<GameStore.Solve> all = store.getSolves();
        List<GameStore.Solve> solves = GameStore.filter(all, puzzle);

        GridLayout summary = findViewById(R.id.summary);
        summary.removeAllViews();
        if (puzzle.isAttack()) {
            int most = GameStore.mostSolved(solves);
            addTile(summary, R.string.stats_most_solved, most < 0 ? getString(R.string.stats_none) : String.valueOf(most));
            addTile(summary, R.string.stats_rounds, String.valueOf(solves.size()));
        } else if (puzzle.isFewestMoves()) {
            addTile(summary, R.string.stats_fewest, count(GameStore.fewestMoves(solves)));
            addTile(summary, R.string.stats_solves, String.valueOf(solves.size()));
            addTile(summary, R.string.stats_mean_moves, count(GameStore.meanMoves(solves)));
            addTile(summary, R.string.stats_best, time(GameStore.best(solves)));
        } else {
            addTile(summary, R.string.stats_best, time(GameStore.best(solves)));
            addTile(summary, R.string.stats_solves, String.valueOf(solves.size()));
            addTile(summary, R.string.stats_ao5, time(GameStore.averageOf(solves, 5)));
            addTile(summary, R.string.stats_ao12, time(GameStore.averageOf(solves, 12)));
            addTile(summary, R.string.stats_mean, time(GameStore.mean(solves)));
        }

        LinearLayout history = findViewById(R.id.history);
        history.removeAllViews();
        findViewById(R.id.tvEmpty).setVisibility(solves.isEmpty() ? View.VISIBLE : View.GONE);
        findViewById(R.id.btClear).setEnabled(!all.isEmpty());
        LayoutInflater inflater = getLayoutInflater();
        for (int i = 0; i < Math.min(HISTORY_ROWS, solves.size()); i++) {
            GameStore.Solve s = solves.get(i);
            View row = inflater.inflate(R.layout.item_solve, history, false);
            ((TextView) row.findViewById(R.id.primary)).setText(puzzle.isAttack()
                    ? getString(R.string.stats_attack_row, s.moves)
                    : getString(R.string.stats_row, Ui.formatTime(s.timeMs), s.moves));
            ((TextView) row.findViewById(R.id.secondary)).setText(DateUtils.getRelativeTimeSpanString(
                    s.finishedAt, System.currentTimeMillis(), DateUtils.MINUTE_IN_MILLIS));
            ((TextView) row.findViewById(R.id.mode)).setText(modeLabel(s.mode));
            history.addView(row);
        }
    }

    private void addTile(GridLayout grid, int labelRes, String value) {
        View tile = getLayoutInflater().inflate(R.layout.item_stat_tile, grid, false);
        ((TextView) tile.findViewById(R.id.label)).setText(labelRes);
        ((TextView) tile.findViewById(R.id.value)).setText(value);
        GridLayout.LayoutParams lp = new GridLayout.LayoutParams(
                GridLayout.spec(GridLayout.UNDEFINED), GridLayout.spec(GridLayout.UNDEFINED, 1f));
        lp.width = 0;
        int m = (int) (4 * getResources().getDisplayMetrics().density);
        lp.setMargins(m, m, m, m);
        grid.addView(tile, lp);
    }

    private String count(long n) {
        return n < 0 ? getString(R.string.stats_none) : String.valueOf(n);
    }

    private String time(long ms) {
        return ms < 0 ? getString(R.string.stats_none) : Ui.formatTime(ms);
    }

    private String modeLabel(String mode) {
        if (mode.startsWith("daily:")) return getString(R.string.mode_label_daily, mode.substring(6));
        int colon = mode.indexOf(':');
        if (colon >= 0) mode = mode.substring(colon + 1);
        else if (!mode.equals("easy") && !mode.equals("normal") && !mode.equals("hard")) return "";
        switch (mode) {
            case "easy": return getString(R.string.mode_label_easy);
            case "hard": return getString(R.string.mode_label_hard);
            default: return getString(R.string.mode_label_normal);
        }
    }
}
