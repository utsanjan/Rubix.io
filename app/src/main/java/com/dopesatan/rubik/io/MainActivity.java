package com.dopesatan.rubik.io;

import android.annotation.SuppressLint;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.res.Configuration;
import android.media.AudioAttributes;
import android.media.SoundPool;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.view.HapticFeedbackConstants;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.Space;
import android.widget.TextView;

import androidx.activity.EdgeToEdge;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.ViewCompat;
import androidx.activity.OnBackPressedCallback;
import androidx.annotation.NonNull;
import androidx.appcompat.app.AlertDialog;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.splashscreen.SplashScreen;
import androidx.core.view.GravityCompat;
import androidx.drawerlayout.widget.DrawerLayout;

import com.google.android.material.bottomsheet.BottomSheetBehavior;
import com.google.android.material.bottomsheet.BottomSheetDialog;
import com.google.android.material.button.MaterialButton;
import com.google.android.material.card.MaterialCardView;
import com.google.android.material.color.MaterialColors;
import com.google.android.material.dialog.MaterialAlertDialogBuilder;
import com.google.android.material.navigation.NavigationView;
import com.google.android.play.core.review.ReviewManager;
import com.google.android.play.core.review.ReviewManagerFactory;

import org.json.JSONException;
import org.json.JSONObject;

import java.text.DateFormat;
import java.util.Calendar;
import java.util.Locale;
import java.util.Random;

public class MainActivity extends AppCompatActivity {

    private static final String GAME_URL =
            "file:///android_asset/rubiks/logos/2014/rubiks/iframe/index.html";
    /** Every other puzzle, drawn the same way as the doodle. */
    private static final String PUZZLE_URL =
            "file:///android_asset/rubiks/logos/2014/rubiks/iframe/puzzle.html";
    private static final long ATTACK_MS = 3 * 60 * 1000;
    /** Hide the loading screen even if the game never reports that it is ready. */
    private static final long READY_FALLBACK_MS = 15000;
    private static final long INSPECTION_MS = 15000;
    private static final int REVIEW_AFTER_SOLVES = 3;

    private enum State { LOADING, RESTORING, READY, INSPECTING, RUNNING, PAUSED, SOLVED }

    /** What is being played: a classic game at some difficulty, or today's daily challenge. */
    private static final class Game {
        final Puzzles.Puzzle puzzle;
        final boolean daily;
        final int seed, length;
        final String modeKey;     // stored with each solve
        final String label;       // shown under the title
        final String shortLabel;  // used when sharing

        Game(String puzzleId, boolean daily, int seed, int length, String modeKey, String label, String shortLabel) {
            this.puzzle = Puzzles.get(puzzleId);
            this.daily = daily; this.seed = seed; this.length = length;
            this.modeKey = modeKey; this.label = label; this.shortLabel = shortLabel;
        }
    }

    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Random random = new Random();
    private GameStore store;

    private DrawerLayout drawer;
    private NavigationView navigation;
    private LinearLayout content, sidePanel;
    private View gameArea, controls, overlay, root, pausedOverlay;
    private Space sideSpacer;
    private WebView webView;
    private TextView timerText, movesText, movesLabel, statusText, modeText;
    private int attackSolved = 0;      // cubes solved so far in a timed attack
    private MaterialButton pauseButton, shuffleButton, undoButton, puzzleButton;

    private SoundPool soundPool;
    private int twistSound;

    private volatile Game game;
    private State state = State.LOADING;
    private long accumulatedMs = 0L;   // time from earlier running spans
    private long runningSinceMs = 0L;  // elapsedRealtime() when the current span began
    private long inspectionEndsAt = 0L;
    private int moves = 0;
    private String history = "";       // the player's moves, e.g. "R:90 u:90"
    private Bundle pendingRestore;     // saved game to replay once the page is ready

    private final Runnable tick = new Runnable() {
        @Override
        public void run() {
            if (state != State.RUNNING) return;
            if (isAttack()) {
                long left = ATTACK_MS - elapsedMs();
                if (left <= 0) {
                    finishAttack();
                    return;
                }
                timerText.setText(Ui.formatTime(left));
            } else {
                timerText.setText(Ui.formatTime(elapsedMs()));
            }
            timerText.postOnAnimation(this);
        }
    };

    private final Runnable inspectionTick = new Runnable() {
        @Override
        public void run() {
            if (state != State.INSPECTING) return;
            long left = inspectionEndsAt - SystemClock.elapsedRealtime();
            if (left <= 0) {
                startTimer();
                return;
            }
            timerText.setText(String.valueOf((left + 999) / 1000));
            handler.postDelayed(this, 100);
        }
    };

    private final Runnable readyFallback = this::onGameReady;

    // ================================================================ setup

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        new GameStore(this).applyTheme();
        SplashScreen.installSplashScreen(this);
        Ui.applyDynamicColors(this);
        EdgeToEdge.enable(this);
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_main);
        store = new GameStore(this);

        drawer = findViewById(R.id.drawer);
        navigation = findViewById(R.id.navigation);
        root = findViewById(R.id.root);
        content = findViewById(R.id.content);
        sidePanel = findViewById(R.id.sidePanel);
        gameArea = findViewById(R.id.gameArea);
        controls = findViewById(R.id.controls);
        overlay = findViewById(R.id.overlay);
        timerText = findViewById(R.id.tvTimer);
        movesText = findViewById(R.id.tvMoves);
        movesLabel = findViewById(R.id.tvMovesLabel);
        statusText = findViewById(R.id.tvStatus);
        modeText = findViewById(R.id.tvMode);
        pauseButton = findViewById(R.id.btPause);
        shuffleButton = findViewById(R.id.btShuffle);
        undoButton = findViewById(R.id.btUndo);
        puzzleButton = findViewById(R.id.btPuzzles);
        pausedOverlay = findViewById(R.id.pausedOverlay);
        webView = findViewById(R.id.webview);

        Ui.padForSystemBars(content);
        Ui.padForSystemBars(overlay);
        sideSpacer = new Space(this);
        applyOrientation(getResources().getConfiguration());
        setUpWebView();
        setUpSound();
        setUpDrawer();

        pauseButton.setOnClickListener(v -> {
            if (state == State.RUNNING) pauseTimer();
            else if (state == State.PAUSED) resumeTimer();
        });
        shuffleButton.setOnClickListener(v -> startGame(game != null && game.daily ? dailyGame() : classicGame(), null));
        puzzleButton.setOnClickListener(v -> showPuzzlePicker());
        View.OnClickListener resume = v -> { if (state == State.PAUSED) resumeTimer(); };
        pausedOverlay.setOnClickListener(resume);
        findViewById(R.id.fabResume).setOnClickListener(resume);
        undoButton.setOnClickListener(v -> webView.evaluateJavascript("window.rubikUndo && rubikUndo();", null));

        Bundle savedGame = savedInstanceState != null && savedInstanceState.containsKey("seed")
                ? savedInstanceState : loadSavedGame();
        if (savedGame != null) {
            startGame(gameFromState(savedGame), savedGame);
        } else {
            startGame(classicGame(), null);
            if (!store.isTutorialSeen()) handler.postDelayed(this::showTutorial, 600);
        }
    }

    @SuppressLint({"SetJavaScriptEnabled", "JavascriptInterface"})
    private void setUpWebView() {
        if ((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0) {
            WebView.setWebContentsDebuggingEnabled(true); // chrome://inspect, debug builds only
        }
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        webView.setBackgroundColor(0x00000000); // let the app's theme show through
        webView.setLongClickable(false);
        webView.setOnLongClickListener(v -> true);
        webView.setHapticFeedbackEnabled(false);
        webView.setWebViewClient(new WebViewClient());
        webView.addJavascriptInterface(new GameBridge(), "RubikApp");
    }

    private void setUpSound() {
        soundPool = new SoundPool.Builder()
                .setMaxStreams(3)
                .setAudioAttributes(new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_GAME)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                        .build())
                .build();
        twistSound = soundPool.load(this, R.raw.twist, 1);
    }

    private void setUpDrawer() {
        findViewById(R.id.btMenu).setOnClickListener(v -> drawer.openDrawer(GravityCompat.START));
        // Edge to edge: keep the header clear of the status bar, with breathing room below it.
        View header = navigation.getHeaderView(0);
        int headerTop = header.getPaddingTop();
        ViewCompat.setOnApplyWindowInsetsListener(header, (v, insets) -> {
            int top = insets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()).top;
            v.setPadding(v.getPaddingLeft(), headerTop + top, v.getPaddingRight(), v.getPaddingBottom());
            return insets;
        });
        navigation.setNavigationItemSelectedListener(item -> {
            int id = item.getItemId();
            drawer.closeDrawer(GravityCompat.START);
            if (id == R.id.nav_classic) startGame(classicGame(), null);
            else if (id == R.id.nav_daily) startGame(dailyGame(), null);
            else if (id == R.id.nav_statistics) startActivity(new Intent(this, StatisticsActivity.class));
            else if (id == R.id.nav_settings) startActivity(new Intent(this, SettingsActivity.class));
            else if (id == R.id.nav_how_to_play) showTutorial();
            else if (id == R.id.nav_rate) openPlayStore();
            else if (id == R.id.nav_share) shareText(getString(R.string.share_app, getString(R.string.play_store_url)));
            else if (id == R.id.nav_privacy) showPrivacyPolicy();
            else if (id == R.id.nav_about) showAbout();
            return false; // every item is an action, not a page: nothing stays highlighted
        });

        // Back closes the drawer first.
        OnBackPressedCallback closeDrawer = new OnBackPressedCallback(false) {
            @Override
            public void handleOnBackPressed() {
                drawer.closeDrawer(GravityCompat.START);
            }
        };
        getOnBackPressedDispatcher().addCallback(this, closeDrawer);
        drawer.addDrawerListener(new DrawerLayout.SimpleDrawerListener() {
            @Override
            public void onDrawerOpened(@NonNull View drawerView) {
                closeDrawer.setEnabled(true);
                if (state == State.RUNNING) pauseTimer(); // don't let the clock run behind the menu
            }

            @Override
            public void onDrawerClosed(@NonNull View drawerView) {
                closeDrawer.setEnabled(false);
            }
        });
    }

    // ================================================================ layout

    @Override
    public void onConfigurationChanged(@NonNull Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        applyOrientation(newConfig);
    }

    /** Portrait: panel / cube / buttons stacked. Landscape: panel + buttons on the left, cube right. */
    private void applyOrientation(Configuration config) {
        boolean landscape = config.orientation == Configuration.ORIENTATION_LANDSCAPE;
        ((ViewGroup) controls.getParent()).removeView(controls);
        if (sideSpacer.getParent() != null) ((ViewGroup) sideSpacer.getParent()).removeView(sideSpacer);
        content.removeView(gameArea);
        if (landscape) {
            content.setOrientation(LinearLayout.HORIZONTAL);
            sidePanel.setLayoutParams(new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.MATCH_PARENT, 0.42f));
            sidePanel.addView(sideSpacer, new LinearLayout.LayoutParams(0, 0, 1f));
            sidePanel.addView(controls, new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
            content.addView(gameArea, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.MATCH_PARENT, 0.58f));
        } else {
            content.setOrientation(LinearLayout.VERTICAL);
            sidePanel.setLayoutParams(new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
            content.addView(gameArea, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));
            content.addView(controls, new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        }
    }

    // ================================================================ games

    /** A new game of the chosen puzzle at the chosen difficulty. */
    private Game classicGame() {
        Puzzles.Puzzle puzzle = Puzzles.get(store.getPuzzle());
        int difficulty = store.getDifficulty();
        int shortLabel = difficulty == GameStore.EASY ? R.string.mode_label_easy
                : difficulty == GameStore.HARD ? R.string.mode_label_hard : R.string.mode_label_normal;
        String name = getString(puzzle.name);
        String label, share;
        if (puzzle.isAttack()) {
            label = getString(R.string.mode_attack_label);
            share = name;
        } else {
            // The puzzle's name is on the button above, so the label says only how hard.
            label = getString(R.string.mode_scramble, getString(shortLabel), puzzle.scrambleLength(difficulty));
            share = puzzle.usesDoodle() ? getString(shortLabel) : getString(R.string.mode_puzzle, name, getString(shortLabel));
        }
        return new Game(puzzle.id, false, 1 + random.nextInt(Integer.MAX_VALUE - 1),
                puzzle.scrambleLength(difficulty), puzzle.modeKey(difficulty), label, share);
    }

    private boolean isAttack() { return game != null && game.puzzle.isAttack(); }

    /** Cubes & challenges as a bottom sheet: the cube sizes in a row, the challenges below. */
    private void showPuzzlePicker() {
        if (state == State.RUNNING) pauseTimer();
        BottomSheetDialog sheet = new BottomSheetDialog(this);
        View view = getLayoutInflater().inflate(R.layout.sheet_puzzles, null);
        String current = game == null ? "" : game.daily ? "daily" : game.puzzle.id;

        LinearLayout cubeRow = view.findViewById(R.id.cubeRow);
        TextView cubeDescription = view.findViewById(R.id.cubeDescription);
        Puzzles.Puzzle shown = null;
        for (Puzzles.Puzzle p : Puzzles.ALL) {
            if (p.group != Puzzles.GROUP_CUBES) continue;
            MaterialCardView tile = (MaterialCardView) getLayoutInflater().inflate(R.layout.item_cube_tile, cubeRow, false);
            TextView label = tile.findViewById(R.id.label);
            label.setText(p.shortName);
            boolean selected = p.id.equals(current);
            tile.setCardBackgroundColor(MaterialColors.getColor(tile, selected
                    ? com.google.android.material.R.attr.colorPrimary
                    : com.google.android.material.R.attr.colorSurfaceContainerHighest));
            label.setTextColor(MaterialColors.getColor(tile, selected
                    ? com.google.android.material.R.attr.colorOnPrimary
                    : com.google.android.material.R.attr.colorOnSurface));
            tile.setContentDescription(getString(p.name));
            tile.setSelected(selected);
            tile.setOnClickListener(v -> {
                sheet.dismiss();
                store.setPuzzle(p.id);
                startGame(classicGame(), null);
            });
            cubeRow.addView(tile);
            if (selected) shown = p;
        }
        // Under the row: what the selected cube is (nothing while playing a challenge).
        if (shown != null) cubeDescription.setText(getString(shown.name) + " · " + getString(shown.description));
        else cubeDescription.setVisibility(View.GONE);

        LinearLayout challenges = view.findViewById(R.id.challengeList);
        challenges.addView(challengeRow(challenges, getString(R.string.nav_daily), getString(R.string.pz_daily_desc),
                current.equals("daily"), () -> { sheet.dismiss(); startGame(dailyGame(), null); }));
        for (Puzzles.Puzzle p : Puzzles.ALL) {
            if (p.group != Puzzles.GROUP_CHALLENGES) continue;
            challenges.addView(challengeRow(challenges, getString(p.name), getString(p.description), p.id.equals(current), () -> {
                sheet.dismiss();
                store.setPuzzle(p.id);
                startGame(classicGame(), null);
            }));
        }

        sheet.setContentView(view);
        sheet.getBehavior().setState(BottomSheetBehavior.STATE_EXPANDED);
        sheet.getBehavior().setSkipCollapsed(true);
        sheet.show();
    }

    private View challengeRow(ViewGroup parent, String name, String description, boolean selected, Runnable onPick) {
        View row = getLayoutInflater().inflate(R.layout.item_puzzle, parent, false);
        ((TextView) row.findViewById(R.id.name)).setText(name);
        ((TextView) row.findViewById(R.id.description)).setText(description);
        row.findViewById(R.id.check).setVisibility(selected ? View.VISIBLE : View.INVISIBLE);
        row.setSelected(selected);
        row.setOnClickListener(v -> onPick.run());
        return row;
    }

    /** Same scramble for everyone on the same day: the date is the seed. */
    private Game dailyGame() {
        Calendar c = Calendar.getInstance();
        int y = c.get(Calendar.YEAR), m = c.get(Calendar.MONTH) + 1, d = c.get(Calendar.DAY_OF_MONTH);
        String date = String.format(Locale.US, "%04d-%02d-%02d", y, m, d);
        String shown = DateFormat.getDateInstance(DateFormat.MEDIUM).format(c.getTime());
        return new Game(Puzzles.CLASSIC, true, y * 10000 + m * 100 + d, GameStore.scrambleLength(GameStore.NORMAL),
                "daily:" + date, getString(R.string.mode_daily, shown), getString(R.string.mode_label_daily, date));
    }

    private Game gameFromState(Bundle b) {
        return new Game(b.getString("puzzle", Puzzles.CLASSIC), b.getBoolean("daily"), b.getInt("seed"), b.getInt("length"),
                b.getString("modeKey"), b.getString("label"), b.getString("shortLabel"));
    }

    /** Loads a fresh scramble for {@code newGame}; replays {@code restore} on top if given. */
    private void startGame(Game newGame, Bundle restore) {
        handler.removeCallbacks(readyFallback);
        handler.removeCallbacks(inspectionTick);
        timerText.removeCallbacks(tick);
        game = newGame;
        pendingRestore = restore;
        if (restore == null) store.setSavedGame(null); // a fresh game replaces the unfinished one
        state = State.LOADING;
        accumulatedMs = 0L;
        moves = 0;
        attackSolved = 0;
        history = "";
        modeText.setText(game.label);
        String puzzleName = getString(game.daily ? R.string.pz_daily_short : game.puzzle.shortName);
        puzzleButton.setText(puzzleName);
        puzzleButton.setContentDescription(getString(R.string.cd_puzzle_button,
                getString(game.daily ? R.string.nav_daily : game.puzzle.name)));
        movesLabel.setText(isAttack() ? R.string.label_solved : R.string.label_moves);
        timerText.setText(isAttack() ? Ui.formatTime(ATTACK_MS) : getString(R.string.timer_zero));
        timerText.setTextColor(MaterialColors.getColor(timerText, com.google.android.material.R.attr.colorOnSurface));
        movesText.setText("0");
        statusText.setText(R.string.status_loading);
        pauseButton.setEnabled(false);
        shuffleButton.setEnabled(false);
        setPauseButton(false);
        updateUndo();
        webView.setAlpha(1f);
        overlay.animate().cancel();
        overlay.setAlpha(1f);
        overlay.setVisibility(View.VISIBLE);
        // The page asks getConfig() for the puzzle, length and seed.
        webView.loadUrl(game.puzzle.usesDoodle() ? GAME_URL : PUZZLE_URL);
        handler.postDelayed(readyFallback, READY_FALLBACK_MS);
    }

    private void onGameReady() {
        handler.removeCallbacks(readyFallback);
        if (state != State.LOADING) return;
        Bundle restore = pendingRestore;
        pendingRestore = null;
        String savedHistory = restore != null ? restore.getString("history", "") : "";
        if (!savedHistory.isEmpty() && !"SOLVED".equals(restore.getString("state"))) {
            // Replay the saved moves instantly, then continue paused where the player left off.
            state = State.RESTORING;
            webView.evaluateJavascript("rubikRestore(" + JSONObject.quote(savedHistory) + ");", null);
            final long savedTime = restore.getLong("elapsed");
            handler.postDelayed(() -> finishRestore(savedTime), 800);
            return;
        }
        enterReady();
        hideOverlay();
    }

    private void finishRestore(long savedTime) {
        if (state != State.RESTORING) return;
        accumulatedMs = savedTime;
        state = State.PAUSED;
        timerText.setText(Ui.formatTime(accumulatedMs));
        statusText.setText(R.string.status_paused);
        shuffleButton.setEnabled(true);
        pauseButton.setEnabled(true);
        setPauseButton(true);
        setCubeEnabled(false);
        updateUndo();
        hideOverlay();
    }

    private void enterReady() {
        shuffleButton.setEnabled(true);
        if (store.isInspectionOn() && !isAttack()) {
            state = State.INSPECTING;
            statusText.setText(R.string.status_inspecting);
            timerText.setTextColor(MaterialColors.getColor(timerText, com.google.android.material.R.attr.colorTertiary));
            inspectionEndsAt = SystemClock.elapsedRealtime() + INSPECTION_MS;
            handler.post(inspectionTick);
        } else {
            state = State.READY;
            statusText.setText(R.string.status_ready);
        }
    }

    private void hideOverlay() {
        overlay.animate().alpha(0f).setDuration(250)
                .withEndAction(() -> overlay.setVisibility(View.GONE)).start();
    }

    private void onMoves(int count, String newHistory) {
        if (state == State.SOLVED || state == State.LOADING) return;
        boolean changed = !newHistory.equals(history);
        history = newHistory;
        moves = Math.max(count, 0);
        movesText.setText(String.valueOf(isAttack() ? attackSolved : moves));
        if (state == State.RESTORING) return;  // replaying a saved game: no feedback, no timer
        if (changed) moveFeedback();
        if ((state == State.READY || state == State.INSPECTING) && moves > 0) startTimer();
        updateUndo();
    }

    private void moveFeedback() {
        if (store.isHapticsOn()) root.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK);
        if (store.isSoundOn() && twistSound != 0) soundPool.play(twistSound, 0.6f, 0.6f, 1, 0, 1f);
    }

    private void onSolved() {
        if (isAttack()) {
            if (state != State.RUNNING) return;
            // Next cube straight away; the clock keeps running.
            attackSolved++;
            movesText.setText(String.valueOf(attackSolved));
            root.performHapticFeedback(HapticFeedbackConstants.CONFIRM);
            history = "";
            webView.evaluateJavascript("rubikRescramble(" + (1 + random.nextInt(Integer.MAX_VALUE - 1)) + ");", null);
            return;
        }
        if (state != State.RUNNING && state != State.PAUSED) return;
        if (state == State.RUNNING) accumulatedMs = elapsedMs();
        state = State.SOLVED;
        store.setSavedGame(null);
        timerText.removeCallbacks(tick);
        String time = Ui.formatTime(accumulatedMs);
        timerText.setText(time);
        timerText.setContentDescription(getString(R.string.cd_timer, time));
        statusText.setText(R.string.status_solved);
        pauseButton.setEnabled(false);
        setPauseButton(false);
        updateUndo();
        root.performHapticFeedback(HapticFeedbackConstants.CONFIRM);

        // Personal bests count within the same puzzle; fewest-moves compares moves, not time.
        java.util.List<GameStore.Solve> earlier = GameStore.filter(store.getSolves(), game.puzzle);
        boolean byMoves = game.puzzle.isFewestMoves();
        long previousBest = byMoves ? GameStore.fewestMoves(earlier) : GameStore.best(earlier);
        long score = byMoves ? moves : accumulatedMs;
        boolean personalBest = previousBest >= 0 && score < previousBest;
        store.addSolve(accumulatedMs, moves, game.modeKey);
        String message = getString(personalBest ? R.string.solved_message_best : R.string.solved_message, time, moves);
        root.announceForAccessibility(getString(R.string.solved_title) + " " + message);

        final long solvedTime = accumulatedMs;
        final int solvedMoves = moves;
        new MaterialAlertDialogBuilder(this)
                .setTitle(R.string.solved_title)
                .setMessage(message)
                .setPositiveButton(R.string.action_new_scramble,
                        (d, w) -> startGame(game.daily ? dailyGame() : classicGame(), null))
                .setNeutralButton(R.string.action_share, (d, w) -> shareText(getString(R.string.share_result,
                        Ui.formatTime(solvedTime), solvedMoves, game.shortLabel, getString(R.string.play_store_url))))
                .setNegativeButton(R.string.action_close, null)
                .setOnDismissListener(d -> maybeAskForReview())
                .show();
    }

    /** Time's up in a timed attack. */
    private void finishAttack() {
        accumulatedMs = ATTACK_MS;
        state = State.SOLVED;
        timerText.removeCallbacks(tick);
        timerText.setText(Ui.formatTime(0));
        statusText.setText(R.string.status_attack_over);
        pauseButton.setEnabled(false);
        setPauseButton(false);
        setCubeEnabled(false);
        updateUndo();
        root.performHapticFeedback(HapticFeedbackConstants.CONFIRM);
        int previousBest = GameStore.mostSolved(GameStore.filter(store.getSolves(), game.puzzle));
        store.addSolve(ATTACK_MS, attackSolved, game.modeKey);
        boolean personalBest = attackSolved > 0 && attackSolved > previousBest && previousBest >= 0;
        String message = getResources().getQuantityString(R.plurals.attack_result, attackSolved, attackSolved)
                + (personalBest ? "\n\n" + getString(R.string.attack_best) : "");
        root.announceForAccessibility(message);
        final int solved = attackSolved;
        new MaterialAlertDialogBuilder(this)
                .setTitle(R.string.attack_over_title)
                .setMessage(message)
                .setPositiveButton(R.string.action_play_again, (d, w) -> startGame(classicGame(), null))
                .setNeutralButton(R.string.action_share, (d, w) -> shareText(getResources().getQuantityString(
                        R.plurals.share_attack, solved, solved, getString(R.string.play_store_url))))
                .setNegativeButton(R.string.action_close, null)
                .setOnDismissListener(d -> maybeAskForReview())
                .show();
    }

    // ================================================================ stopwatch

    private void startTimer() {
        handler.removeCallbacks(inspectionTick);
        timerText.setTextColor(MaterialColors.getColor(timerText, com.google.android.material.R.attr.colorOnSurface));
        accumulatedMs = 0L;
        resumeTimer();
    }

    private void resumeTimer() {
        state = State.RUNNING;
        runningSinceMs = SystemClock.elapsedRealtime();
        statusText.setText(R.string.status_running);
        timerText.setContentDescription(null);
        pauseButton.setEnabled(true);
        setPauseButton(false);
        setCubeEnabled(true);
        updateUndo();
        timerText.removeCallbacks(tick);
        timerText.postOnAnimation(tick);
    }

    private void pauseTimer() {
        if (state != State.RUNNING) return;
        accumulatedMs = elapsedMs();
        state = State.PAUSED;
        timerText.removeCallbacks(tick);
        String time = Ui.formatTime(accumulatedMs);
        timerText.setText(time);
        timerText.setContentDescription(getString(R.string.cd_timer, time));
        statusText.setText(R.string.status_paused);
        setPauseButton(true);
        setCubeEnabled(false); // no twisting while the clock is stopped
        updateUndo();
    }

    private long elapsedMs() {
        return state == State.RUNNING
                ? accumulatedMs + (SystemClock.elapsedRealtime() - runningSinceMs)
                : accumulatedMs;
    }

    private void setPauseButton(boolean showResume) {
        pauseButton.setText(showResume ? R.string.action_resume : R.string.action_pause);
        pauseButton.setIconResource(showResume ? R.drawable.ic_play : R.drawable.ic_pause);
        // Paused: a big play button over the dimmed cube says so plainly; a tap resumes.
        boolean paused = showResume && state == State.PAUSED;
        if (paused && pausedOverlay.getVisibility() != View.VISIBLE) {
            pausedOverlay.setAlpha(0f);
            pausedOverlay.setVisibility(View.VISIBLE);
            pausedOverlay.animate().alpha(1f).setDuration(150).start();
        } else if (!paused) {
            pausedOverlay.animate().cancel();
            pausedOverlay.setVisibility(View.GONE);
        }
    }

    private void setCubeEnabled(boolean enabled) {
        // Paused: all but hide the cube (no studying it with the clock stopped). Otherwise
        // (time's up, solved) just dim it.
        webView.animate().alpha(enabled ? 1f : state == State.PAUSED ? 0.06f : 0.4f).setDuration(150).start();
        webView.evaluateJavascript("window.cube && (cube.mouseControlsEnabled = "
                + enabled + ", cube.keyboardControlsEnabled = " + enabled + ");", null);
    }

    private void updateUndo() {
        undoButton.setEnabled(state == State.RUNNING && !history.isEmpty());
    }

    /** Kept for unit tests and older callers. */
    static String formatTime(long ms) {
        return Ui.formatTime(ms);
    }

    // ================================================================ menu actions

    private void showTutorial() {
        final int[] images = {R.drawable.help_twist, R.drawable.help_rotate, R.drawable.ic_bar_chart};
        final int[] titles = {R.string.tutorial_title_1, R.string.tutorial_title_2, R.string.tutorial_title_3};
        final int[] texts = {R.string.tutorial_text_1, R.string.tutorial_text_2, R.string.tutorial_text_3};
        View view = getLayoutInflater().inflate(R.layout.dialog_tutorial, null);
        ImageView image = view.findViewById(R.id.tutorialImage);
        TextView title = view.findViewById(R.id.tutorialTitle);
        TextView text = view.findViewById(R.id.tutorialText);
        TextView step = view.findViewById(R.id.tutorialStep);
        final int[] page = {0};

        AlertDialog dialog = new MaterialAlertDialogBuilder(this)
                .setView(view)
                .setPositiveButton(R.string.tutorial_next, null)
                .setNegativeButton(R.string.tutorial_skip, null)
                .setOnDismissListener(d -> store.setTutorialSeen())
                .create();
        Runnable show = () -> {
            int p = page[0];
            image.setImageResource(images[p]);
            title.setText(titles[p]);
            text.setText(texts[p]);
            step.setText(String.format(Locale.getDefault(), "%d / %d", p + 1, titles.length));
            dialog.getButton(AlertDialog.BUTTON_POSITIVE).setText(
                    p == titles.length - 1 ? R.string.tutorial_done : R.string.tutorial_next);
            dialog.getButton(AlertDialog.BUTTON_NEGATIVE).setText(
                    p == 0 ? R.string.tutorial_skip : R.string.tutorial_back);
        };
        dialog.setOnShowListener(d -> {
            show.run();
            dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v -> {
                if (page[0] == titles.length - 1) dialog.dismiss();
                else { page[0]++; show.run(); }
            });
            dialog.getButton(AlertDialog.BUTTON_NEGATIVE).setOnClickListener(v -> {
                if (page[0] == 0) dialog.dismiss();
                else { page[0]--; show.run(); }
            });
        });
        dialog.show();
    }

    private void showPrivacyPolicy() {
        new MaterialAlertDialogBuilder(this)
                .setTitle(R.string.privacy_title)
                .setMessage(R.string.privacy_text)
                .setPositiveButton(R.string.action_close, null)
                .setNeutralButton(R.string.privacy_open_online, (d, w) -> openUrl(getString(R.string.privacy_policy_url)))
                .show();
    }

    private void showAbout() {
        String version;
        try {
            version = getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
        } catch (Exception e) {
            version = "";
        }
        new MaterialAlertDialogBuilder(this)
                .setTitle(R.string.about_title)
                .setIcon(R.mipmap.ic_launcher_round)
                .setMessage(getString(R.string.about_text, version))
                .setPositiveButton(R.string.action_close, null)
                .show();
    }

    private void openPlayStore() {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=" + getPackageName())));
        } catch (ActivityNotFoundException e) {
            openUrl(getString(R.string.play_store_url));
        }
    }

    private void openUrl(String url) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
        } catch (ActivityNotFoundException ignored) {
        }
    }

    private void shareText(String text) {
        Intent send = new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text);
        startActivity(Intent.createChooser(send, getString(R.string.share_chooser)));
    }

    /** Google Play's in-app review sheet, once, after a few solves. */
    private void maybeAskForReview() {
        if (store.isReviewAsked() || store.getSolves().size() < REVIEW_AFTER_SOLVES) return;
        store.setReviewAsked();
        ReviewManager manager = ReviewManagerFactory.create(this);
        manager.requestReviewFlow().addOnCompleteListener(task -> {
            if (task.isSuccessful() && !isFinishing()) manager.launchReviewFlow(this, task.getResult());
        });
    }

    // ================================================================ lifecycle

    @Override
    protected void onSaveInstanceState(@NonNull Bundle out) {
        super.onSaveInstanceState(out);
        writeSnapshot(out);
    }

    private void writeSnapshot(Bundle out) {
        if (game == null) return;
        out.putString("puzzle", game.puzzle.id);
        out.putBoolean("daily", game.daily);
        out.putInt("seed", game.seed);
        out.putInt("length", game.length);
        out.putString("modeKey", game.modeKey);
        out.putString("label", game.label);
        out.putString("shortLabel", game.shortLabel);
        out.putString("history", state == State.RESTORING && pendingRestore != null ? "" : history);
        out.putLong("elapsed", elapsedMs());
        out.putString("state", state.name());
    }

    @Override
    protected void onPause() {
        super.onPause();
        pauseTimer(); // don't keep counting while the app is in the background
        persistGame();
        webView.onPause();
    }

    /** Saves an unfinished game so the next launch continues it; forgets finished or untouched ones. */
    private void persistGame() {
        if (game == null || state == State.LOADING || state == State.RESTORING) return;
        if (state == State.SOLVED || history.isEmpty() || isAttack()) { store.setSavedGame(null); return; }
        Bundle b = new Bundle();
        writeSnapshot(b);
        try {
            JSONObject o = new JSONObject();
            for (String k : b.keySet()) o.put(k, b.get(k));
            store.setSavedGame(o.toString());
        } catch (org.json.JSONException ignored) {
        }
    }

    private Bundle loadSavedGame() {
        String json = store.getSavedGame();
        if (json == null) return null;
        try {
            JSONObject o = new JSONObject(json);
            if (!Puzzles.exists(o.optString("puzzle", Puzzles.CLASSIC))) {
                store.setSavedGame(null); // a puzzle this version no longer has
                return null;
            }
            Bundle b = new Bundle();
            b.putString("puzzle", o.optString("puzzle", Puzzles.CLASSIC));
            b.putBoolean("daily", o.getBoolean("daily"));
            b.putInt("seed", o.getInt("seed"));
            b.putInt("length", o.getInt("length"));
            b.putString("modeKey", o.getString("modeKey"));
            b.putString("label", o.getString("label"));
            b.putString("shortLabel", o.getString("shortLabel"));
            b.putString("history", o.getString("history"));
            b.putLong("elapsed", o.getLong("elapsed"));
            b.putString("state", o.getString("state"));
            return b;
        } catch (org.json.JSONException e) {
            store.setSavedGame(null);
            return null;
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        webView.onResume();
    }

    @Override
    protected void onDestroy() {
        handler.removeCallbacksAndMessages(null);
        webView.removeJavascriptInterface("RubikApp");
        webView.destroy();
        soundPool.release();
        super.onDestroy();
    }

    /** Talks to the game page (see main3.js). Called on a background thread. */
    private final class GameBridge {
        @JavascriptInterface
        public String getConfig() {
            Game g = game;
            try {
                return new JSONObject().put("length", g.length).put("seed", g.seed)
                        .put("puzzle", g.puzzle.engine).put("variant", g.puzzle.variant).toString();
            } catch (JSONException e) {
                return "{}";
            }
        }

        @JavascriptInterface
        public void postMessage(String json) {
            final JSONObject data;
            try {
                data = new JSONObject(json);
            } catch (JSONException e) {
                return;
            }
            handler.post(() -> {
                if (data.has("controls")) onGameReady();
                if (data.has("moves")) onMoves(data.optInt("moves"), data.optString("history", ""));
                if (data.has("certificate")) onSolved();
            });
        }
    }
}
