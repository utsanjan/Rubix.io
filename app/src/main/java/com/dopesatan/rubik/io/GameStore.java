package com.dopesatan.rubik.io;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/** Settings and solve history, stored on the device only. */
public final class GameStore {

    public static final int EASY = 0, NORMAL = 1, HARD = 2;
    private static final int[] SCRAMBLE_LENGTHS = {8, 26, 40};
    private static final int MAX_SOLVES = 500;

    private static final String PREFS = "rubix";
    private static final String KEY_DIFFICULTY = "difficulty";
    private static final String KEY_INSPECTION = "inspection";
    private static final String KEY_HAPTICS = "haptics";
    private static final String KEY_SOUND = "sound";
    private static final String KEY_TUTORIAL_SEEN = "tutorial_seen";
    private static final String KEY_REVIEW_ASKED = "review_asked";
    private static final String KEY_SOLVES = "solves";
    private static final String KEY_THEME = "theme";
    private static final String KEY_SAVED_GAME = "saved_game";
    private static final String KEY_PUZZLE = "puzzle";

    /** Theme choices, in the order shown in settings. */
    public static final int THEME_SYSTEM = 0, THEME_LIGHT = 1, THEME_DARK = 2;

    /** One finished solve. {@code mode} is "easy", "normal", "hard" or "daily:yyyy-MM-dd". */
    public static final class Solve {
        public final long timeMs;
        public final int moves;
        public final long finishedAt;
        public final String mode;

        Solve(long timeMs, int moves, long finishedAt, String mode) {
            this.timeMs = timeMs;
            this.moves = moves;
            this.finishedAt = finishedAt;
            this.mode = mode;
        }
    }

    private final SharedPreferences prefs;
    private final Context app;

    public GameStore(Context context) {
        app = context.getApplicationContext();
        prefs = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    // ---------------------------------------------------------------- settings

    public int getDifficulty() { return prefs.getInt(KEY_DIFFICULTY, NORMAL); }
    public void setDifficulty(int d) { prefs.edit().putInt(KEY_DIFFICULTY, d).apply(); }
    public static int scrambleLength(int difficulty) { return SCRAMBLE_LENGTHS[difficulty]; }
    public static String modeName(int difficulty) {
        return difficulty == EASY ? "easy" : difficulty == HARD ? "hard" : "normal";
    }

    public boolean isInspectionOn() { return prefs.getBoolean(KEY_INSPECTION, false); }
    public void setInspectionOn(boolean on) { prefs.edit().putBoolean(KEY_INSPECTION, on).apply(); }

    public boolean isHapticsOn() { return prefs.getBoolean(KEY_HAPTICS, true); }
    public void setHapticsOn(boolean on) { prefs.edit().putBoolean(KEY_HAPTICS, on).apply(); }

    public boolean isSoundOn() { return prefs.getBoolean(KEY_SOUND, true); }
    public void setSoundOn(boolean on) { prefs.edit().putBoolean(KEY_SOUND, on).apply(); }

    public boolean isTutorialSeen() { return prefs.getBoolean(KEY_TUTORIAL_SEEN, false); }
    public void setTutorialSeen() { prefs.edit().putBoolean(KEY_TUTORIAL_SEEN, true).apply(); }

    public boolean isReviewAsked() { return prefs.getBoolean(KEY_REVIEW_ASKED, false); }
    public void setReviewAsked() { prefs.edit().putBoolean(KEY_REVIEW_ASKED, true).apply(); }

    public String getPuzzle() { return prefs.getString(KEY_PUZZLE, Puzzles.CLASSIC); }
    public void setPuzzle(String id) { prefs.edit().putString(KEY_PUZZLE, id).apply(); }

    public int getTheme() { return prefs.getInt(KEY_THEME, THEME_LIGHT); } // light unless the player picks another
    public void setTheme(int theme) { prefs.edit().putInt(KEY_THEME, theme).apply(); }

    /** Applies the saved theme choice to the whole app. */
    public void applyTheme() {
        int t = getTheme();
        androidx.appcompat.app.AppCompatDelegate.setDefaultNightMode(
                t == THEME_LIGHT ? androidx.appcompat.app.AppCompatDelegate.MODE_NIGHT_NO
                : t == THEME_DARK ? androidx.appcompat.app.AppCompatDelegate.MODE_NIGHT_YES
                : androidx.appcompat.app.AppCompatDelegate.MODE_NIGHT_FOLLOW_SYSTEM);
        // Android 12+: tell the system too, so the launch splash screen (drawn before the
        // app runs) already uses the chosen theme instead of the phone's.
        if (android.os.Build.VERSION.SDK_INT >= 31) {
            android.app.UiModeManager ui = app.getSystemService(android.app.UiModeManager.class);
            if (ui != null) ui.setApplicationNightMode(t == THEME_LIGHT ? android.app.UiModeManager.MODE_NIGHT_NO
                    : t == THEME_DARK ? android.app.UiModeManager.MODE_NIGHT_YES
                    : android.app.UiModeManager.MODE_NIGHT_AUTO);
        }
    }

    /** The unfinished game as JSON, or null. */
    public String getSavedGame() { return prefs.getString(KEY_SAVED_GAME, null); }
    public void setSavedGame(String json) {
        if (json == null) prefs.edit().remove(KEY_SAVED_GAME).apply();
        else prefs.edit().putString(KEY_SAVED_GAME, json).apply();
    }

    // ---------------------------------------------------------------- solves

    /** All solves, newest first. */
    public List<Solve> getSolves() {
        List<Solve> list = new ArrayList<>();
        try {
            JSONArray array = new JSONArray(prefs.getString(KEY_SOLVES, "[]"));
            for (int i = 0; i < array.length(); i++) {
                JSONObject o = array.getJSONObject(i);
                list.add(new Solve(o.getLong("t"), o.getInt("m"), o.getLong("at"), o.getString("mode")));
            }
        } catch (JSONException ignored) {
            // Corrupt data: start over rather than crash.
        }
        return list;
    }

    public void addSolve(long timeMs, int moves, String mode) {
        List<Solve> list = getSolves();
        list.add(0, new Solve(timeMs, moves, System.currentTimeMillis(), mode));
        while (list.size() > MAX_SOLVES) list.remove(list.size() - 1);
        JSONArray array = new JSONArray();
        try {
            for (Solve s : list) {
                array.put(new JSONObject().put("t", s.timeMs).put("m", s.moves)
                        .put("at", s.finishedAt).put("mode", s.mode));
            }
        } catch (JSONException ignored) {
        }
        prefs.edit().putString(KEY_SOLVES, array.toString()).apply();
    }

    public void clearSolves() { prefs.edit().remove(KEY_SOLVES).apply(); }

    // ---------------------------------------------------------------- statistics

    /** The solves of one puzzle or challenge. */
    public static List<Solve> filter(List<Solve> solves, Puzzles.Puzzle puzzle) {
        List<Solve> out = new ArrayList<>();
        for (Solve s : solves) if (puzzle.owns(s.mode)) out.add(s);
        return out;
    }

    /** Fewest moves in any solve, or -1. */
    public static long fewestMoves(List<Solve> solves) {
        long best = -1;
        for (Solve s : solves) if (best < 0 || s.moves < best) best = s.moves;
        return best;
    }

    /** Timed attack: most cubes solved in one round (stored as moves), or -1. */
    public static int mostSolved(List<Solve> solves) {
        int best = -1;
        for (Solve s : solves) if (s.moves > best) best = s.moves;
        return best;
    }

    /** Mean number of moves, or -1. */
    public static long meanMoves(List<Solve> solves) {
        if (solves.isEmpty()) return -1;
        long sum = 0;
        for (Solve s : solves) sum += s.moves;
        return Math.round(sum / (double) solves.size());
    }

    /** Fastest time, or -1 if there are no solves. */
    public static long best(List<Solve> solves) {
        long best = -1;
        for (Solve s : solves) if (best < 0 || s.timeMs < best) best = s.timeMs;
        return best;
    }

    /** Mean of all solves, or -1. */
    public static long mean(List<Solve> solves) {
        if (solves.isEmpty()) return -1;
        long sum = 0;
        for (Solve s : solves) sum += s.timeMs;
        return sum / solves.size();
    }

    /**
     * Speedcubing "average of n" over the latest n solves: drop the fastest and slowest,
     * average the rest. Returns -1 if there are fewer than n solves.
     */
    public static long averageOf(List<Solve> solves, int n) {
        if (solves.size() < n) return -1;
        List<Long> times = new ArrayList<>();
        for (int i = 0; i < n; i++) times.add(solves.get(i).timeMs);
        Collections.sort(times);
        long sum = 0;
        for (int i = 1; i < n - 1; i++) sum += times.get(i);
        return sum / (n - 2);
    }
}
