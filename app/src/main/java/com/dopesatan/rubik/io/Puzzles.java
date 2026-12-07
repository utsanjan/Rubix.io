package com.dopesatan.rubik.io;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;

/**
 * Every puzzle and challenge the game offers. The classic 3x3 runs on the doodle's own
 * engine (index.html); everything else runs on the doodle-style engine in puzzle.html.
 */
final class Puzzles {

    static final String CLASSIC = "cube3";
    static final String ATTACK = "attack";
    static final String FEWEST_MOVES = "fmc";

    static final int GROUP_CUBES = 0, GROUP_CHALLENGES = 1;

    static final class Puzzle {
        final String id;        // stored with each solve and in settings
        final String engine;    // puzzle id the web page builds
        final String variant;   // "", "blind", "oneface", "fmc" or "attack"
        final int name, shortName, description, group; // shortName: on the game screen's button
        final int[] lengths;    // scramble length for easy, normal, hard

        Puzzle(String id, String engine, String variant, int name, int shortName, int description, int group, int... lengths) {
            this.id = id; this.engine = engine; this.variant = variant;
            this.name = name; this.shortName = shortName; this.description = description; this.group = group;
            this.lengths = lengths;
        }

        boolean usesDoodle() { return id.equals(CLASSIC); }
        boolean isAttack() { return variant.equals(ATTACK); }
        boolean isFewestMoves() { return variant.equals(FEWEST_MOVES); }
        int scrambleLength(int difficulty) { return lengths[difficulty]; }

        /** The mode stored with a solve. The classic 3x3 keeps its old keys so earlier times still count. */
        String modeKey(int difficulty) {
            if (usesDoodle()) return GameStore.modeName(difficulty);
            if (isAttack()) return id;
            return id + ":" + GameStore.modeName(difficulty);
        }

        /** Whether a stored solve mode belongs to this puzzle. */
        boolean owns(String mode) {
            if (usesDoodle()) {
                return mode.equals("easy") || mode.equals("normal") || mode.equals("hard") || mode.startsWith("daily:");
            }
            return mode.equals(id) || mode.startsWith(id + ":");
        }
    }

    static final List<Puzzle> ALL = Collections.unmodifiableList(new ArrayList<>(Arrays.asList(
            new Puzzle("cube2", "cube2", "", R.string.pz_cube2, R.string.pz_cube2_short, R.string.pz_cube2_desc, GROUP_CUBES, 4, 11, 20),
            new Puzzle(CLASSIC, "cube3", "", R.string.pz_cube3, R.string.pz_cube3_short, R.string.pz_cube3_desc, GROUP_CUBES, 8, 26, 40),
            new Puzzle("cube4", "cube4", "", R.string.pz_cube4, R.string.pz_cube4_short, R.string.pz_cube4_desc, GROUP_CUBES, 15, 40, 60),
            new Puzzle("cube5", "cube5", "", R.string.pz_cube5, R.string.pz_cube5_short, R.string.pz_cube5_desc, GROUP_CUBES, 20, 60, 80),
            new Puzzle("cube6", "cube6", "", R.string.pz_cube6, R.string.pz_cube6_short, R.string.pz_cube6_desc, GROUP_CUBES, 25, 80, 100),
            new Puzzle("cube7", "cube7", "", R.string.pz_cube7, R.string.pz_cube7_short, R.string.pz_cube7_desc, GROUP_CUBES, 30, 100, 120),
            new Puzzle("blind", "cube3", "blind", R.string.pz_blind, R.string.pz_blind, R.string.pz_blind_desc, GROUP_CHALLENGES, 8, 26, 40),
            new Puzzle("oneface", "cube3", "oneface", R.string.pz_oneface, R.string.pz_oneface, R.string.pz_oneface_desc, GROUP_CHALLENGES, 8, 26, 40),
            new Puzzle(FEWEST_MOVES, "cube3", FEWEST_MOVES, R.string.pz_fmc, R.string.pz_fmc, R.string.pz_fmc_desc, GROUP_CHALLENGES, 8, 26, 40),
            new Puzzle(ATTACK, "cube3", ATTACK, R.string.pz_attack, R.string.pz_attack, R.string.pz_attack_desc, GROUP_CHALLENGES, 5, 5, 5)
    )));

    /** Whether {@code id} is still offered (older versions had more puzzles). */
    static boolean exists(String id) {
        for (Puzzle p : ALL) if (p.id.equals(id)) return true;
        return false;
    }

    static Puzzle get(String id) {
        for (Puzzle p : ALL) if (p.id.equals(id)) return p;
        return get(CLASSIC);
    }

    /** The puzzle a stored solve mode belongs to. */
    static Puzzle forMode(String mode) {
        for (Puzzle p : ALL) if (!p.usesDoodle() && p.owns(mode)) return p;
        return get(CLASSIC);
    }

    private Puzzles() {}
}
