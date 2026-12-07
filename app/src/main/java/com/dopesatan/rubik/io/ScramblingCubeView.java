package com.dopesatan.rubik.io;

import android.content.Context;
import android.content.res.Configuration;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RadialGradient;
import android.graphics.Shader;
import android.os.SystemClock;
import android.util.AttributeSet;
import android.view.View;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Random;

/**
 * A 3D Rubik's cube that keeps shuffling itself: layers twist, and now and then the whole cube
 * turns. Drawn with vector paths, so it is sharp at any size and adapts to light and dark themes
 * (black body on light backgrounds, dark grey body with a soft rim on dark ones).
 */
public class ScramblingCubeView extends View {

    // Sticker palette (same colours as the game's cube).
    private static final int WHITE = 0xFFF5F5F5;
    private static final int[] ACCENTS = {0xFF3D81F6, 0xFFDC422F, 0xFFF5B400, 0xFF009D54};

    private static final long TWIST_MS = 230;   // one quarter turn of a layer
    private static final long TURN_MS = 380;    // one quarter turn of the whole cube
    private static final long PAUSE_MS = 70;    // rest between moves

    private static final float CUBIE = 0.985f;   // cubie size (1 = no gap)
    private static final float STICKER_INSET = 0.055f;
    private static final float CORNER = 0.13f;  // sticker corner rounding (fraction of face)
    private static final float YAW = (float) Math.toRadians(45);
    private static final float PITCH = (float) Math.toRadians(-28);
    private static final float CAMERA = 14f;    // distance for a gentle perspective

    private static final float[][] NORMALS = {
            {1, 0, 0}, {-1, 0, 0}, {0, 1, 0}, {0, -1, 0}, {0, 0, 1}, {0, 0, -1}};

    /** One of the 27 small cubes. */
    private static final class Cubie {
        float[] pos = new float[3];             // integer grid position in {-1, 0, 1}
        float[][] rot = identity();             // orientation
        int[] colors = new int[6];              // per local face; 0 = no sticker (inner face)
    }

    /** A move: rotate cubies on {@code layer} of {@code axis} (or all, if layer == ALL). */
    private static final class Move {
        static final int ALL = 9;
        final int axis, layer, dir;
        Move(int axis, int layer, int dir) { this.axis = axis; this.layer = layer; this.dir = dir; }
    }

    private final List<Cubie> cubies = new ArrayList<>();
    private final Random random = new Random();
    private final Paint fill = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint rim = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint shadow = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Path path = new Path();

    private Move move;
    private long moveStart;
    private Move lastMove;
    private int bodyColor;
    private boolean darkTheme;
    private boolean running;

    public ScramblingCubeView(Context context) { this(context, null); }

    public ScramblingCubeView(Context context, @Nullable AttributeSet attrs) {
        super(context, attrs);
        rim.setStyle(Paint.Style.STROKE);
        rim.setStrokeJoin(Paint.Join.ROUND);
        buildCube();
        applyTheme();
    }

    private void applyTheme() {
        int night = getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK;
        darkTheme = night == Configuration.UI_MODE_NIGHT_YES;
        bodyColor = darkTheme ? 0xFF3B3D44 : 0xFF111111;
        rim.setColor(darkTheme ? 0x22FFFFFF : 0x00000000);
    }

    // ------------------------------------------------------------------ model

    private void buildCube() {
        cubies.clear();
        for (int x = -1; x <= 1; x++) {
            for (int y = -1; y <= 1; y++) {
                for (int z = -1; z <= 1; z++) {
                    Cubie c = new Cubie();
                    c.pos[0] = x; c.pos[1] = y; c.pos[2] = z;
                    float[] p = c.pos;
                    for (int f = 0; f < 6; f++) {
                        float[] n = NORMALS[f];
                        boolean outer = p[0] * n[0] + p[1] * n[1] + p[2] * n[2] == 1;
                        if (outer) {
                            // Mostly white, with a few colour accents, like the original GIF.
                            c.colors[f] = random.nextFloat() < 0.3f
                                    ? ACCENTS[random.nextInt(ACCENTS.length)] : WHITE;
                        }
                    }
                    cubies.add(c);
                }
            }
        }
    }

    private Move nextMove() {
        Move m;
        do {
            float r = random.nextFloat();
            int dir = random.nextBoolean() ? 1 : -1;
            if (r < 0.12f) {
                m = new Move(1, Move.ALL, dir);                      // turn the whole cube
            } else if (r < 0.72f) {
                m = new Move(1, random.nextInt(3) - 1, dir);         // twist a row (as in the GIF)
            } else {
                m = new Move(random.nextBoolean() ? 0 : 2, random.nextInt(3) - 1, dir); // a column
            }
        } while (lastMove != null && m.axis == lastMove.axis && m.layer == lastMove.layer
                && m.dir == -lastMove.dir);                          // never undo the last move
        return m;
    }

    private static boolean inLayer(Cubie c, Move m) {
        return m.layer == Move.ALL || Math.round(c.pos[m.axis]) == m.layer;
    }

    /** Commits a finished quarter turn to the model. */
    private void apply(Move m) {
        float[][] q = rotation(m.axis, m.dir * (float) (Math.PI / 2));
        for (Cubie c : cubies) {
            if (!inLayer(c, m)) continue;
            c.pos = mul(q, c.pos);
            for (int i = 0; i < 3; i++) c.pos[i] = Math.round(c.pos[i]);
            c.rot = mul(q, c.rot);
            for (int i = 0; i < 3; i++) for (int j = 0; j < 3; j++) c.rot[i][j] = Math.round(c.rot[i][j]);
        }
    }

    // ------------------------------------------------------------------ drawing

    private float scale, cx, cy;
    private float[][] view;

    @Override
    protected void onSizeChanged(int w, int h, int oldw, int oldh) {
        float size = Math.min(w, h);
        scale = size / 6.4f;
        cx = w / 2f;
        cy = h / 2f - size * 0.04f;
        view = mul(rotation(0, PITCH), rotation(1, YAW));
        float r = size * 0.36f;
        shadow.setShader(new RadialGradient(0, 0, r,
                new int[]{darkTheme ? 0x66000000 : 0x33000000, 0x00000000}, null, Shader.TileMode.CLAMP));
    }

    @Override
    protected void onDraw(@NonNull Canvas canvas) {
        if (view == null) return;
        long now = SystemClock.uptimeMillis();
        float angle = 0f;
        if (move != null) {
            long duration = move.layer == Move.ALL ? TURN_MS : TWIST_MS;
            float t = Math.min(1f, (now - moveStart) / (float) duration);
            float eased = t < 0.5f ? 4 * t * t * t : 1 - (float) Math.pow(-2 * t + 2, 3) / 2;
            angle = move.dir * eased * (float) (Math.PI / 2);
            if (t >= 1f) {
                apply(move);
                lastMove = move;
                move = null;
                angle = 0f;
                moveStart = now + PAUSE_MS;
            }
        }
        if (move == null && now >= moveStart && running) {
            move = nextMove();
            moveStart = now;
        }

        // Soft floor shadow.
        canvas.save();
        canvas.translate(cx, cy + scale * 3.05f);
        canvas.scale(1f, 0.22f);
        canvas.drawCircle(0, 0, scale * 2.3f, shadow);
        canvas.restore();

        float[][] partial = move != null ? rotation(move.axis, angle) : identity();
        List<float[]> order = new ArrayList<>(27);  // {depth, index}
        float[][][] world = new float[27][][];
        for (int i = 0; i < cubies.size(); i++) {
            Cubie c = cubies.get(i);
            float[][] m = mul(view, move != null && inLayer(c, move) ? mul(partial, c.rot) : c.rot);
            float[] p = mul(view, move != null && inLayer(c, move) ? mul(partial, c.pos) : c.pos);
            world[i] = new float[][]{m[0], m[1], m[2], p};
            order.add(new float[]{p[2], i});
        }
        Collections.sort(order, (a, b) -> Float.compare(b[0], a[0]));  // far (+z) to near (-z)
        rim.setStrokeWidth(Math.max(1f, scale * 0.035f));
        for (float[] o : order) drawCubie(canvas, cubies.get((int) o[1]), world[(int) o[1]]);

        if (running) postInvalidateOnAnimation();
    }

    private void drawCubie(Canvas canvas, Cubie c, float[][] w) {
        float[][] m = {w[0], w[1], w[2]};
        float[] p = w[3];
        float h = CUBIE / 2f;
        for (int f = 0; f < 6; f++) {
            float[] n = mul(m, NORMALS[f]);
            if (n[2] >= -0.001f) continue;  // facing away (viewer looks along +z from -z)
            float[] u = mul(m, tangentU(f)), v = mul(m, tangentV(f));
            float[] center = {p[0] + n[0] * h, p[1] + n[1] * h, p[2] + n[2] * h};
            float shade = 0.9f + 0.1f * Math.max(0f, n[1] * 0.8f - n[2] * 0.3f);

            // Plastic body face.
            quad(center, u, v, h, 0f);
            fill.setColor(shadeColor(bodyColor, darkTheme ? 0.9f + 0.1f * shade : 1f));
            canvas.drawPath(path, fill);
            if (darkTheme) canvas.drawPath(path, rim);

            // Sticker.
            if (c.colors[f] != 0) {
                quad(center, u, v, h - STICKER_INSET, CORNER);
                fill.setColor(shadeColor(c.colors[f], shade));
                canvas.drawPath(path, fill);
            }
        }
    }

    /** Builds a (rounded) projected square around {@code center} spanned by u and v. */
    private void quad(float[] center, float[] u, float[] v, float half, float round) {
        float[][] corners = new float[4][];
        int[][] signs = {{-1, -1}, {1, -1}, {1, 1}, {-1, 1}};
        for (int k = 0; k < 4; k++) {
            float a = signs[k][0] * half, b = signs[k][1] * half;
            corners[k] = new float[]{center[0] + u[0] * a + v[0] * b,
                    center[1] + u[1] * a + v[1] * b, center[2] + u[2] * a + v[2] * b};
        }
        path.rewind();
        if (round <= 0f) {
            for (int k = 0; k < 4; k++) {
                float[] s = project(corners[k]);
                if (k == 0) path.moveTo(s[0], s[1]); else path.lineTo(s[0], s[1]);
            }
        } else {
            for (int k = 0; k < 4; k++) {
                float[] prev = corners[(k + 3) % 4], cur = corners[k], next = corners[(k + 1) % 4];
                float[] a = project(lerp(cur, prev, round)), b = project(lerp(cur, next, round));
                float[] cc = project(cur);
                if (k == 0) path.moveTo(a[0], a[1]); else path.lineTo(a[0], a[1]);
                path.quadTo(cc[0], cc[1], b[0], b[1]);
            }
        }
        path.close();
    }

    private float[] project(float[] q) {
        float persp = CAMERA / (CAMERA + q[2]);
        return new float[]{cx + q[0] * scale * persp, cy - q[1] * scale * persp};
    }

    // ------------------------------------------------------------------ lifecycle

    @Override
    public void onVisibilityAggregated(boolean isVisible) {
        super.onVisibilityAggregated(isVisible);
        running = isVisible;
        if (running) {
            moveStart = SystemClock.uptimeMillis();
            postInvalidateOnAnimation();
        }
    }

    @Override
    protected void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        applyTheme();
        onSizeChanged(getWidth(), getHeight(), getWidth(), getHeight());
        invalidate();
    }

    // ------------------------------------------------------------------ math helpers

    private static float[] tangentU(int f) {
        return f < 2 ? new float[]{0, 0, 1} : new float[]{1, 0, 0};
    }

    private static float[] tangentV(int f) {
        return f < 2 || f > 3 ? new float[]{0, 1, 0} : new float[]{0, 0, 1};
    }

    private static float[] lerp(float[] a, float[] b, float t) {
        return new float[]{a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t};
    }

    private static int shadeColor(int color, float k) {
        return Color.rgb(Math.min(255, (int) (Color.red(color) * k)),
                Math.min(255, (int) (Color.green(color) * k)),
                Math.min(255, (int) (Color.blue(color) * k)));
    }

    private static float[][] identity() {
        return new float[][]{{1, 0, 0}, {0, 1, 0}, {0, 0, 1}};
    }

    private static float[][] rotation(int axis, float a) {
        float c = (float) Math.cos(a), s = (float) Math.sin(a);
        switch (axis) {
            case 0: return new float[][]{{1, 0, 0}, {0, c, -s}, {0, s, c}};
            case 1: return new float[][]{{c, 0, s}, {0, 1, 0}, {-s, 0, c}};
            default: return new float[][]{{c, -s, 0}, {s, c, 0}, {0, 0, 1}};
        }
    }

    private static float[][] mul(float[][] a, float[][] b) {
        float[][] r = new float[3][3];
        for (int i = 0; i < 3; i++)
            for (int j = 0; j < 3; j++)
                r[i][j] = a[i][0] * b[0][j] + a[i][1] * b[1][j] + a[i][2] * b[2][j];
        return r;
    }

    private static float[] mul(float[][] a, float[] v) {
        return new float[]{a[0][0] * v[0] + a[0][1] * v[1] + a[0][2] * v[2],
                a[1][0] * v[0] + a[1][1] * v[1] + a[1][2] * v[2],
                a[2][0] * v[0] + a[2][1] * v[1] + a[2][2] * v[2]};
    }
}
