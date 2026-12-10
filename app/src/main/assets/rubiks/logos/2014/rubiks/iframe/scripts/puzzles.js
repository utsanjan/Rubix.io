/*
 * Rubix.io puzzle engine.
 *
 * Draws 2x2 to 7x7 cubes the same way the 2014 doodle draws its cube: plain HTML
 * elements placed in 3D with CSS transforms, black plastic with rounded stickers in
 * the doodle's colours. The doodle's own engine (cuber.min.js) only knows the 3x3, so
 * the other sizes (and the 3x3 challenges) are built here:
 *
 *   shell  - the outer cube
 *   cuts   - planes that split it into cubies
 *   moves  - "turn everything in this slab around this axis by a quarter turn"
 *
 * A cubie is a convex polyhedron; its state is one rotation matrix.
 *
 * Talks to the app through the same bridge as the doodle page: posts {controls},
 * {moves, history} and {certificate}; exposes rubikUndo() and rubikRestore(history).
 */
(function () {
  'use strict';

  // ------------------------------------------------------------------ vectors

  function add(a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
  function sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
  function mul(a, s) { return [a[0] * s, a[1] * s, a[2] * s]; }
  function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function cross(a, b) {
    return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  }
  function len(a) { return Math.sqrt(dot(a, a)); }
  function norm(a) { var l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }

  // 3x3 matrices as arrays of 9, row-major.
  var I3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  function mmul(a, b) {
    var r = new Array(9);
    for (var i = 0; i < 3; i++) for (var j = 0; j < 3; j++) {
      r[i * 3 + j] = a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j];
    }
    return r;
  }
  function mvec(m, v) {
    return [m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
            m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
            m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];
  }
  function rot(axis, angle) {
    var a = norm(axis), x = a[0], y = a[1], z = a[2];
    var c = Math.cos(angle), s = Math.sin(angle), t = 1 - c;
    return [t * x * x + c, t * x * y - s * z, t * x * z + s * y,
            t * x * y + s * z, t * y * y + c, t * y * z - s * x,
            t * x * z - s * y, t * y * z + s * x, t * z * z + c];
  }
  /** Removes rounding drift: snaps near-integers and re-orthonormalises. */
  function clean(m) {
    var r = m.map(function (v) {
      var k = Math.round(v);
      return Math.abs(v - k) < 1e-9 ? k : v;
    });
    var a = norm([r[0], r[3], r[6]]);
    var b = norm(sub([r[1], r[4], r[7]], mul(a, dot(a, [r[1], r[4], r[7]]))));
    var c = cross(a, b);
    return [a[0], b[0], c[0], a[1], b[1], c[1], a[2], b[2], c[2]];
  }

  // ------------------------------------------------------------------ polyhedra
  // A polyhedron is a list of faces {pts: [[x,y,z]...] (counter-clockwise seen from
  // outside), n: outward normal, color: sticker colour or null for inside plastic}.

  var EPS = 1e-7;

  /** Keeps the part of {@code poly} where dot(n, x) <= d. */
  function clip(poly, n, d, capColor) {
    var out = [], capPts = [];
    poly.forEach(function (f) {
      var pts = f.pts, res = [];
      for (var i = 0; i < pts.length; i++) {
        var p = pts[i], q = pts[(i + 1) % pts.length];
        var dp = dot(n, p) - d, dq = dot(n, q) - d;
        if (dp <= EPS) res.push(p);
        if ((dp < -EPS && dq > EPS) || (dp > EPS && dq < -EPS)) {
          var t = dp / (dp - dq);
          var x = add(p, mul(sub(q, p), t));
          res.push(x);
          capPts.push(x);
        } else if (Math.abs(dp) <= EPS) {
          capPts.push(p);
        }
      }
      if (res.length >= 3 && area(res, f.n) > 1e-6) out.push({pts: res, n: f.n, color: f.color});
    });
    var cap = hull(capPts, n);
    if (cap.length >= 3 && area(cap, n) > 1e-6) out.push({pts: cap, n: n, color: capColor || null});
    return out;
  }

  function area(pts, n) {
    var s = [0, 0, 0];
    for (var i = 0; i < pts.length; i++) s = add(s, cross(pts[i], pts[(i + 1) % pts.length]));
    return Math.abs(dot(s, n)) / 2;
  }

  /** Orders coplanar points counter-clockwise around {@code n}, dropping duplicates. */
  function hull(points, n) {
    var pts = [];
    points.forEach(function (p) {
      for (var i = 0; i < pts.length; i++) if (len(sub(pts[i], p)) < 1e-6) return;
      pts.push(p);
    });
    if (pts.length < 3) return [];
    var c = mul(pts.reduce(add, [0, 0, 0]), 1 / pts.length);
    var u = norm(sub(pts[0], c)), v = cross(n, u);
    pts.sort(function (a, b) {
      var da = sub(a, c), db = sub(b, c);
      return Math.atan2(dot(da, v), dot(da, u)) - Math.atan2(dot(db, v), dot(db, u));
    });
    return pts;
  }

  function vertices(poly) {
    var vs = [];
    poly.forEach(function (f) { f.pts.forEach(function (p) { vs.push(p); }); });
    return vs;
  }
  function centroid(poly) {
    var vs = vertices(poly);
    return mul(vs.reduce(add, [0, 0, 0]), 1 / vs.length);
  }
  function side(poly, n, d) {
    var lo = Infinity, hi = -Infinity;
    vertices(poly).forEach(function (p) {
      var s = dot(n, p) - d;
      if (s < lo) lo = s;
      if (s > hi) hi = s;
    });
    return {lo: lo, hi: hi};
  }

  function box(min, max, colors) {
    var c = colors || {};
    var x0 = min[0], y0 = min[1], z0 = min[2], x1 = max[0], y1 = max[1], z1 = max[2];
    return [
      {n: [1, 0, 0], color: c.R || null, pts: [[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]]},
      {n: [-1, 0, 0], color: c.L || null, pts: [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]]},
      {n: [0, 1, 0], color: c.U || null, pts: [[x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0]]},
      {n: [0, -1, 0], color: c.D || null, pts: [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]]},
      {n: [0, 0, 1], color: c.F || null, pts: [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]]},
      {n: [0, 0, -1], color: c.B || null, pts: [[x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [x1, y0, z0]]}
    ];
  }

  /** Splits {@code shell} along every plane; returns the pieces that show on the outside. */
  function cut(shell, planes) {
    var pieces = [shell];
    planes.forEach(function (pl) {
      var n = norm(pl.n), next = [];
      pieces.forEach(function (poly) {
        var s = side(poly, n, pl.d);
        if (s.lo < -1e-6 && s.hi > 1e-6) {
          next.push(clip(poly, n, pl.d));
          next.push(clip(poly, mul(n, -1), -pl.d));
        } else {
          next.push(poly);
        }
      });
      pieces = next;
    });
    return pieces.filter(function (p) {
      return p.length >= 4 && p.some(function (f) { return f.color; });
    });
  }

  // ------------------------------------------------------------------ colours

  // The doodle's sticker colours (cube.css).
  var C = {
    // As the doodle draws them on screen (its stylesheet overrides cube.css).
    white: '#FFFFFF', yellow: '#FDCC09', red: '#DC422F', orange: '#FF6C00',
    blue: '#3D81F6', green: '#009D54'
  };
  // Same as the doodle's solved cube: front white, up orange, right blue.
  var CUBE_COLORS = {F: C.white, U: C.orange, R: C.blue, D: C.red, L: C.green, B: C.yellow};

  // ------------------------------------------------------------------ puzzles
  // Each builder returns {pieces: [polyhedron], moves: [{axis, lo, hi, step}],
  // radius, view: [pitch, yaw] in degrees}.

  function cubeMoves(n, cuts) {
    var moves = [], axes = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
    axes.forEach(function (a) {
      var b = [-Infinity].concat(cuts, [Infinity]);
      for (var i = 0; i < b.length - 1; i++) {
        moves.push({axis: a, lo: b[i], hi: b[i + 1], step: Math.PI / 2});
      }
    });
    return moves;
  }

  function nxn(n) {
    var h = n / 2, cuts = [];
    for (var i = 1; i < n; i++) cuts.push(-h + i);
    var planes = [];
    cuts.forEach(function (c) {
      planes.push({n: [1, 0, 0], d: c}, {n: [0, 1, 0], d: c}, {n: [0, 0, 1], d: c});
    });
    return {
      pieces: cut(box([-h, -h, -h], [h, h, h], CUBE_COLORS), planes),
      moves: cubeMoves(n, cuts),
      radius: h * Math.sqrt(3),
      view: [25, -45] // the doodle's: tipped 25 degrees toward you, turned 45
    };
  }

  var BUILDERS = {
    cube2: function () { return nxn(2); },
    cube3: function () { return nxn(3); },
    cube4: function () { return nxn(4); },
    cube5: function () { return nxn(5); },
    cube6: function () { return nxn(6); },
    cube7: function () { return nxn(7); }
  };

  // ------------------------------------------------------------------ random

  function seededRandom(seed) {
    var s = (seed >>> 0) || 0x9E3779B9;
    return function () {
      s = (s + 0x6D2B79F5) >>> 0;
      var t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // ------------------------------------------------------------------ game state

  var config = (function () {
    try {
      if (window.RubikApp && window.RubikApp.getConfig) return JSON.parse(window.RubikApp.getConfig());
    } catch (e) {}
    var q = {};
    location.search.replace(/^\?/, '').split('&').forEach(function (kv) {
      var p = kv.split('=');
      if (p[0]) q[p[0]] = decodeURIComponent(p[1] || '');
    });
    return {puzzle: q.puzzle || 'cube3', length: q.length === undefined ? 26 : +q.length, seed: +q.seed || 1, // 3x3 by default
            variant: q.variant || ''};
  })();

  var puzzle = (BUILDERS[config.puzzle] || BUILDERS.cube3)();
  // Whole-puzzle turns, one per distinct axis: what a swipe beside the puzzle does,
  // as in the doodle. They are kept with the moves (so undo and restore just work)
  // but are not counted as moves and never used for scrambles.
  var layerMoveCount = puzzle.moves.length;
  (function () {
    var axes = [];
    puzzle.moves.forEach(function (mv) {
      for (var i = 0; i < axes.length; i++) if (Math.abs(dot(axes[i].axis, mv.axis)) > 0.999) return;
      axes.push({axis: mv.axis, step: mv.step});
    });
    axes.forEach(function (a) {
      puzzle.moves.push({axis: a.axis, lo: -Infinity, hi: Infinity, step: a.step, whole: true});
    });
  })();
  var pieces = puzzle.pieces.map(function (poly) {
    return {poly: poly, c0: centroid(poly), m: I3, el: null};
  });
  var stickerCount = {};
  pieces.forEach(function (p) {
    p.poly.forEach(function (f) { if (f.color) stickerCount[f.color] = (stickerCount[f.color] || 0) + 1; });
  });
  var faceCount = Object.keys(stickerCount).length;

  var userMoves = [];   // tokens "moveIndex:turns"
  var busy = false;
  var queue = [];
  var solvedSent = false;
  var interactive = false;
  var variant = config.variant || '';
  var blind = variant === 'blind';

  // The app pauses the game by switching these off, as it does for the doodle.
  window.cube = {mouseControlsEnabled: false, keyboardControlsEnabled: false};

  function post(data) {
    if (window.RubikApp) {
      try { window.RubikApp.postMessage(JSON.stringify(data)); } catch (e) {}
    }
  }

  function centerOf(p) { return mvec(p.m, p.c0); }

  function membersOf(move) {
    return pieces.filter(function (p) {
      var s = dot(move.axis, centerOf(p));
      return s > move.lo && s < move.hi;
    });
  }

  function apply(moveIndex, turns) {
    var mv = puzzle.moves[moveIndex];
    var r = rot(mv.axis, mv.step * turns);
    membersOf(mv).forEach(function (p) { p.m = clean(mmul(r, p.m)); });
  }

  function solved() {
    var groups = [];
    for (var i = 0; i < pieces.length; i++) {
      var p = pieces[i];
      for (var j = 0; j < p.poly.length; j++) {
        var f = p.poly[j];
        if (!f.color) continue;
        var n = mvec(p.m, f.n), g = null;
        for (var k = 0; k < groups.length; k++) if (dot(groups[k].n, n) > 0.999) { g = groups[k]; break; }
        if (!g) { g = {n: n, color: f.color, count: 0, mixed: false}; groups.push(g); }
        if (g.color !== f.color) g.mixed = true;
        g.count++;
      }
    }
    if (variant === 'oneface') {
      return groups.some(function (g) { return !g.mixed && g.count === stickerCount[g.color]; });
    }
    return groups.length === faceCount && !groups.some(function (g) { return g.mixed; });
  }

  // ------------------------------------------------------------------ rendering

  var container = document.getElementById('container');
  var scene = document.createElement('div');
  scene.className = 'pz-scene';
  var root = document.createElement('div');
  root.className = 'pz-root';
  var shadow = document.createElement('div');
  shadow.className = 'pz-shadow';
  scene.appendChild(root);
  root.appendChild(shadow);
  container.appendChild(scene);

  var SCALE = 130 / puzzle.radius;   // px per unit before fitting to the screen
  var view = mmul(rot([1, 0, 0], puzzle.view[0] * Math.PI / 180),
                  rot([0, 1, 0], puzzle.view[1] * Math.PI / 180));

  // World space is right-handed with y up; CSS is y down. Conjugating by
  // diag(1,-1,1) keeps every CSS matrix a proper rotation.
  function css(m, t) {
    t = t || [0, 0, 0];
    return 'matrix3d(' + [
      m[0], -m[3], m[6], 0,
      -m[1], m[4], -m[7], 0,
      m[2], -m[5], m[8], 0,
      t[0], -t[1], t[2], 1
    ].map(function (v) { return Math.abs(v) < 1e-12 ? 0 : +v.toFixed(6); }).join(',') + ')';
  }

  /** Places a flat div: local (a, b, 0) -> world o + a*u + b*v, written in CSS space. */
  function cssPlace(m, t) {
    return 'matrix3d(' + [
      m[0], -m[3], m[6], 0,
      m[1], -m[4], m[7], 0,
      m[2], -m[5], m[8], 0,
      t[0], -t[1], t[2], 1
    ].map(function (v) { return Math.abs(v) < 1e-12 ? 0 : +v.toFixed(6); }).join(',') + ')';
  }

  function inset(pts, n, amount) {
    var k = pts.length, lines = [];
    for (var i = 0; i < k; i++) {
      var a = pts[i], b = pts[(i + 1) % k];
      var inward = norm(cross(n, sub(b, a)));
      lines.push({p: add(a, mul(inward, amount)), d: sub(b, a)});
    }
    var out = [];
    for (var j = 0; j < k; j++) {
      var L1 = lines[(j + k - 1) % k], L2 = lines[j];
      var w = sub(L2.p, L1.p), c = cross(L1.d, L2.d), cc = dot(c, c);
      if (cc < 1e-12) return null;
      var t = dot(cross(w, L2.d), c) / cc;
      out.push(add(L1.p, mul(L1.d, t)));
    }
    // Too small a sticker turns inside out: skip it.
    var orig = area(pts, n), shrunk = area(out, n);
    return shrunk > orig * 0.12 ? out : null;
  }

  function isRect(pts) {
    if (pts.length !== 4) return false;
    for (var i = 0; i < 4; i++) {
      var a = sub(pts[(i + 1) % 4], pts[i]), b = sub(pts[(i + 2) % 4], pts[(i + 1) % 4]);
      if (Math.abs(dot(norm(a), norm(b))) > 1e-6) return false;
    }
    return true;
  }

  /** One flat polygon as a div lying in its plane. */
  function polygonEl(pts, n, cls, color) {
    var P = pts.map(function (q) { return mul(q, SCALE); });
    var u = norm(sub(P[1], P[0]));
    var v = cross(u, n); // see css(): keeps the div's front facing along n
    var as = P.map(function (q) { return dot(sub(q, P[0]), u); });
    var bs = P.map(function (q) { return dot(sub(q, P[0]), v); });
    var amin = Math.min.apply(null, as), bmin = Math.min.apply(null, bs);
    var w = Math.max.apply(null, as) - amin, h = Math.max.apply(null, bs) - bmin;
    var o = add(P[0], add(mul(u, amin), mul(v, bmin)));
    var el = document.createElement('div');
    el.className = cls;
    el.style.width = w.toFixed(2) + 'px';
    el.style.height = h.toFixed(2) + 'px';
    // Local (a, b, 0) -> o + a*u + b*v. Columns of the world matrix: u, v, n.
    var m = [u[0], v[0], n[0], u[1], v[1], n[1], u[2], v[2], n[2]];
    el.style.transform = cssPlace(m, o);
    if (!isRect(pts)) {
      el.style.clipPath = 'polygon(' + as.map(function (a, i) {
        return (a - amin).toFixed(2) + 'px ' + (bs[i] - bmin).toFixed(2) + 'px';
      }).join(',') + ')';
    }
    if (color) el.style.background = color;
    /** 'TopLeft', 'TopRight', 'BottomLeft' or 'BottomRight': the div corner nearest q. */
    el.cornerOf = function (q) {
      var Q = mul(q, SCALE), a = dot(sub(Q, P[0]), u) - amin, b = dot(sub(Q, P[0]), v) - bmin;
      return (b < h / 2 ? 'Top' : 'Bottom') + (a < w / 2 ? 'Left' : 'Right');
    };
    return el;
  }

  var cubeHalf = puzzle.radius / Math.sqrt(3);
  // Sticker inset, in cubies: the black plastic around each sticker. The doodle's 0.05
  // (6px of a 120px cubie) on 2x2 and 3x3; on bigger cubes, drawn at the same size on
  // screen, it grows with sqrt(size / 3) so the plastic thins out gently instead of in
  // step with the cubie (7x7: 0.076 of a cubie, 1.1% of the cube, against 0.7%).
  var GAP = 0.05 * Math.max(1, Math.sqrt(2 * cubeHalf / 3));
  // Radius of the cube's outer corners: a sticker's corner radius (0.1) plus the inset,
  // so a corner sticker's outer corner curves like its other three.
  var cornerRadius = 0.1 + GAP;
  function isCubeCorner(q) {
    return Math.abs(Math.abs(q[0]) - cubeHalf) < 1e-6 && Math.abs(Math.abs(q[1]) - cubeHalf) < 1e-6 &&
        Math.abs(Math.abs(q[2]) - cubeHalf) < 1e-6;
  }
  function centroidOf(pts) { return mul(pts.reduce(add, [0, 0, 0]), 1 / pts.length); }

  // Rounded outer corners. Rounding each face's corner alone leaves the three faces
  // meeting like thin plates, so the corner is filled with a solid cap: the piece cut
  // by a sphere of radius r*sqrt(2) centred r in from the corner. Each face's rounded
  // corner is exactly where that sphere meets the face, so faces and cap join without
  // a step, and from any side the corner's outline is one smooth curve.
  // CAP is that cap for the (+,+,+) corner with r = 1, centred at the origin, as
  // small flat triangles: 12 slices around the cube's diagonal, 1 ring deep. Each triangle is its
  // own 3D layer for the browser to sort every frame; 36 per corner (2 rings) dropped phones far
  // below 60 fps, 12 keeps 60. Fewer slices show as a point on the bottom corner's outline.
  var CAP = (function () {
    var a = norm([1, 1, 1]), e1 = norm([1, -2, 1]), e2 = cross(a, e1), R = Math.SQRT2, M = 12, K = 1;
    function at(theta, phi) {
      return mul(add(mul(a, Math.cos(theta)), mul(add(mul(e1, Math.cos(phi)), mul(e2, Math.sin(phi))), Math.sin(theta))), R);
    }
    function edge(phi) { // how far from the diagonal the cap reaches a face
      var lo = 0, hi = Math.PI / 2;
      for (var i = 0; i < 40; i++) {
        var mid = (lo + hi) / 2, p = at(mid, phi);
        if (Math.max(p[0], p[1], p[2]) > 1) hi = mid; else lo = mid;
      }
      return lo;
    }
    var tip = at(0, 0), rings = [];
    for (var j = 1; j <= K; j++) rings.push([]);
    for (var k = 0; k < M; k++) {
      var phi = 2 * Math.PI * k / M, top = edge(phi);
      for (var jj = 1; jj <= K; jj++) rings[jj - 1].push(at(top * jj / K, phi));
    }
    var tris = [];
    for (var m = 0; m < M; m++) {
      var n1 = (m + 1) % M;
      tris.push([tip, rings[0][m], rings[0][n1]]);
      for (var r = 0; r < K - 1; r++) {
        tris.push([rings[r][m], rings[r + 1][m], rings[r + 1][n1]]);
        tris.push([rings[r][m], rings[r + 1][n1], rings[r][n1]]);
      }
    }
    return tris;
  })();

  /** A black triangle (world points, in px): a CSS border triangle, stretched into place. */
  function triangleEl(P0, P1, P2) {
    var c = mul(add(add(P0, P1), P2), 1 / 3);
    // Grow it 0.6px so neighbours overlap and no hairline shows between them.
    var grow = function (p) { var d = sub(p, c), l = len(d) || 1; return add(p, mul(d, 0.6 / l)); };
    P0 = grow(P0); P1 = grow(P1); P2 = grow(P2);
    var L = 64, n = norm(cross(sub(P1, P0), sub(P2, P0)));
    var U = mul(sub(P1, P0), -1 / L), V = mul(sub(P2, P0), -1 / L), T = sub(add(P1, P2), P0);
    var el = document.createElement('div');
    el.className = 'pz-corner';
    // Its black half is the triangle (0,L) (L,L) (L,0); (L,L) -> P0, (0,L) -> P1, (L,0) -> P2.
    el.style.borderWidth = '0 0 ' + L + 'px ' + L + 'px';
    el.style.transform = cssPlace([U[0], V[0], n[0], U[1], V[1], n[1], U[2], V[2], n[2]], T);
    return el;
  }

  function cornerCap(el, q) {
    var r = cornerRadius, s = q.map(function (v) { return v > 0 ? 1 : -1; });
    var c = sub(q, mul(s, r));
    var place = function (p) { return mul(add(c, [s[0] * p[0] * r, s[1] * p[1] * r, s[2] * p[2] * r]), SCALE); };
    CAP.forEach(function (t) { el.appendChild(triangleEl(place(t[0]), place(t[1]), place(t[2]))); });
  }

  function build() {
    pieces.forEach(function (p, index) {
      var el = document.createElement('div');
      el.className = 'pz-piece';
      p.poly.forEach(function (f, fi) {
        var face = polygonEl(f.pts, f.n, 'pz-face', null);
        face.dataset.piece = index;
        face.dataset.face = fi;
        f.center = mul(f.pts.reduce(add, [0, 0, 0]), 1 / f.pts.length);
        if (f.color) {
          // Round the cube's eight outer corners (the black plastic): on a corner
          // piece, the face corner that sits on the cube's corner gets a radius, and so
          // does the sticker's matching corner so it stays inside the curve.
          var outer = f.pts.filter(isCubeCorner);
          outer.forEach(function (q) {
            face.style['border' + face.cornerOf(q) + 'Radius'] = (SCALE * cornerRadius) + 'px';
          });
          var gap = GAP;
          var ip = inset(f.pts, f.n, gap);
          if (ip) {
            var sticker = polygonEl(ip, f.n, 'pz-sticker', f.color);
            // Raise it a hair so it never fights with the plastic underneath.
            sticker.style.transform += ' translateZ(0.4px)';
            if (isRect(ip)) sticker.style.borderRadius = (SCALE * 0.1) + 'px';
            outer.forEach(function (q) {
              sticker.style['border' + sticker.cornerOf(add(q, mul(sub(centroidOf(ip), q), 1e-6))) + 'Radius'] =
                  (SCALE * Math.max(0.1, cornerRadius - gap)) + 'px';
            });
            sticker.dataset.piece = index;
            sticker.dataset.face = fi;
            sticker.dataset.color = f.color;
            el.appendChild(sticker);
          }
        }
        if (!f.color) {
          face.classList.add('pz-inner');
          (p.inner = p.inner || []).push({el: face, n: f.n, c: f.center});
        }
        el.appendChild(face);
      });
      var corners = {};
      p.poly.forEach(function (f) {
        if (f.color) f.pts.filter(isCubeCorner).forEach(function (q) { corners[q.join(',')] = q; });
      });
      Object.keys(corners).forEach(function (key) { cornerCap(el, corners[key]); });
      p.el = el;
      root.appendChild(el);
    });
  }

  function placePiece(p, extra) {
    var m = extra ? mmul(extra, p.m) : p.m;
    p.el.style.transform = css(m);
  }

  function placeAll() { pieces.forEach(function (p) { placePiece(p); }); }

  /*
   * Inner faces, the black sides where two pieces touch, are hidden while the puzzle is
   * still: nothing can see them, and on a 7x7 they are over a thousand 3D layers that the
   * browser would sort every frame. A turning layer opens a gap only around itself, so for
   * the turn we show the inner faces of the turning pieces and of the layers either side
   * of it (big cubes have no core pieces, so a middle layer is a hollow ring that needs its
   * inward sides too).
   */
  var openFaces = [];
  function openCut(mv) {
    closeCut();
    if (mv.whole) return;
    // One layer's thickness (outer layers run to the cube's surface, cubeHalf).
    var near = Math.min(mv.hi, cubeHalf) - Math.max(mv.lo, -cubeHalf);
    pieces.forEach(function (p) {
      var s = dot(mv.axis, centerOf(p));
      if (s < mv.lo - near || s > mv.hi + near) return;
      (p.inner || []).forEach(function (f) {
        f.el.classList.add('pz-open');
        openFaces.push(f.el);
      });
    });
  }
  function closeCut() {
    openFaces.forEach(function (el) { el.classList.remove('pz-open'); });
    openFaces = [];
  }

  /**
   * The doodle's shadow (doodle2.css .shadow): a 120px black square with a 100px blur
   * and 80px spread at 6% opacity, lying flat below the cube. Same here, scaled to the
   * puzzle's size.
   */
  function placeShadow() {
    // Measured against the doodle on screen: its shadow sits about 1.75 cube half-widths
    // below the centre and its blur reaches about as wide as the cube.
    var half = puzzle.radius / Math.sqrt(3) * SCALE, k = half / 150;
    var size = 120 * k;
    shadow.style.width = size + 'px';
    shadow.style.height = size + 'px';
    shadow.style.boxShadow = '0 0 ' + (100 * k) + 'px ' + (80 * k) + 'px black';
    var u = [1, 0, 0], n = [0, 1, 0], v = cross(u, n);
    shadow.style.transform = cssPlace([u[0], v[0], n[0], u[1], v[1], n[1], u[2], v[2], n[2]],
        [-size / 2, -half * 1.75, -size / 2]);
  }

  var fit = 1, viewW = 0, viewH = 0;
  // Pinch zoom (1x to 3x) and the pan that goes with it, in screen pixels.
  var zoom = 1, panX = 0, panY = 0, MAX_ZOOM = 3;
  function layout() {
    var w = container.clientWidth || window.innerWidth, h = container.clientHeight || window.innerHeight;
    viewW = w; viewH = h;
    // Sized to match the doodle's 3x3 on the same screen.
    fit = Math.min(w, h) / (2 * 130 * 1.18) * 0.93;
    root.style.transform = css(view);
    placeScene();
  }

  function placeScene() {
    // Keep the cube on screen: at 1x it cannot move, zoomed in it can pan by the extra size.
    var mx = viewW * (zoom - 1) / 2, my = viewH * (zoom - 1) / 2;
    panX = Math.max(-mx, Math.min(mx, panX));
    panY = Math.max(-my, Math.min(my, panY));
    scene.style.transform = 'translate(' + (viewW / 2 + panX) + 'px,' + (viewH / 2 + panY) + 'px) scale(' +
        (fit * zoom).toFixed(4) + ')';
  }

  function setBlind(on) {
    document.body.classList.toggle('pz-blind', !!on);
  }

  // ------------------------------------------------------------------ animation

  var DURATION = 260;
  function ease(t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }

  function animate(moveIndex, turns, duration, done) {
    var mv = puzzle.moves[moveIndex];
    var members = membersOf(mv);
    if (duration <= 0) {
      apply(moveIndex, turns);
      members.forEach(function (p) { placePiece(p); });
      done();
      return;
    }
    var start = null, total = mv.step * turns;
    openCut(mv);
    function frame(ts) {
      if (start === null) start = ts;
      var t = Math.min(1, (ts - start) / duration);
      var r = rot(mv.axis, total * ease(t));
      members.forEach(function (p) { placePiece(p, r); });
      if (t < 1) {
        requestAnimationFrame(frame);
      } else {
        apply(moveIndex, turns);
        members.forEach(function (p) { placePiece(p); });
        closeCut();
        done();
      }
    }
    requestAnimationFrame(frame);
  }

  function enqueue(moveIndex, turns, opts) {
    queue.push({i: moveIndex, t: turns, o: opts || {}});
    pump();
  }

  function pump() {
    if (busy || !queue.length) return;
    var job = queue.shift();
    busy = true;
    var duration = job.o.duration === undefined ? DURATION : job.o.duration;
    // Slow devices: once the scramble runs past its time budget, finish it instantly.
    if (job.o.deadline && Date.now() > job.o.deadline) duration = 0;
    animate(job.i, job.t, duration, function () {
      busy = false;
      if (job.o.user) userMoved(job);
      if (job.o.after) job.o.after();
      pump();
    });
  }

  function countedMoves() {
    return userMoves.filter(function (t) { return !puzzle.moves[+t.split(':')[0]].whole; }).length;
  }

  function userMoved(job) {
    if (job.o.undo) userMoves.pop();
    else userMoves.push(job.i + ':' + job.t);
    if (blind && countedMoves() > 0) setBlind(true);
    post({moves: countedMoves(), history: userMoves.join(' ')});
    checkSolved();
  }

  function checkSolved() {
    if (solvedSent || !interactive || !solved()) return;
    solvedSent = true;
    setBlind(false);
    window.cube.mouseControlsEnabled = false;
    post({certificate: 1});
  }

  // ------------------------------------------------------------------ scramble

  function scramble(length, seed) {
    var rnd = seededRandom(seed), list = [], last = -1;
    var moves = puzzle.moves;
    for (var i = 0; i < length; i++) {
      var idx, guard2 = 0;
      do {
        idx = Math.floor(rnd() * layerMoveCount);
      } while ((idx === last || sameAxis(idx, last) && rnd() < 0.5) && guard2++ < 20);
      var order = Math.round(2 * Math.PI / moves[idx].step);
      var turns = 1 + Math.floor(rnd() * (order - 1));
      if (turns > order / 2) turns -= order;
      list.push([idx, turns]);
      last = idx;
    }
    return list;
  }

  function sameAxis(a, b) {
    if (b < 0) return false;
    return Math.abs(dot(puzzle.moves[a].axis, puzzle.moves[b].axis)) > 0.999;
  }

  // ------------------------------------------------------------------ input

  var drag = null;

  // The doodle's camera sits 2000px from a 360px cube: 5.56 cube widths away.
  var PERSPECTIVE = Math.round(2000 / 360 * 2 * (puzzle.radius / Math.sqrt(3)) * SCALE);
  scene.style.perspective = PERSPECTIVE + 'px';

  /** Where a puzzle point (world units, piece already turned) lands on the screen. */
  function project(p) {
    var v = mvec(view, mul(p, SCALE));
    var k = PERSPECTIVE / (PERSPECTIVE - v[2]);
    return [viewW / 2 + panX + fit * zoom * v[0] * k, viewH / 2 + panY - fit * zoom * v[1] * k, v[2]];
  }

  function inside(pt, poly) {
    var hit = false;
    for (var i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      var a = poly[i], b = poly[j];
      if ((a[1] > pt[1]) !== (b[1] > pt[1]) &&
          pt[0] < (b[0] - a[0]) * (pt[1] - a[1]) / (b[1] - a[1]) + a[0]) hit = !hit;
    }
    return hit;
  }

  /**
   * The outside face under the finger, nearest the viewer. Done with our own geometry:
   * the browser's hit testing in 3D sometimes picks hidden back faces or inner plastic.
   */
  function pick(x, y) {
    var best = null;
    pieces.forEach(function (p, pi) {
      p.poly.forEach(function (f, fi) {
        if (!f.color) return;
        var n = mvec(view, mvec(p.m, f.n));
        if (n[2] <= 0.02) return; // facing away
        var pts = f.pts.map(function (q) { return project(mvec(p.m, q)); });
        if (!inside([x, y], pts)) return;
        var depth = pts.reduce(function (s, q) { return s + q[2]; }, 0) / pts.length;
        if (!best || depth > best.depth) best = {piece: pi, face: fi, depth: depth};
      });
    });
    return best;
  }

  // ---- Dragging, the doodle's way (cuber.min.js ERNO.Interaction and locked.js):
  // the layer (or the whole cube) follows the finger, then snaps to the nearest
  // quarter turn on release; a quick flick carries it on to the next quarter.

  /** Screen pixels moved per world unit along {@code w}, at point {@code p}. */
  function screenRate(p, w) {
    var e = 1e-3, a = project(p), b = project(add(p, mul(w, e)));
    return [(b[0] - a[0]) / e, (b[1] - a[1]) / e];
  }

  var AXES = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];

  function wholeMoveFor(axis) {
    for (var i = layerMoveCount; i < puzzle.moves.length; i++) {
      if (Math.abs(dot(puzzle.moves[i].axis, axis)) > 0.999) return i;
    }
    return -1;
  }

  /** Which layer a swipe on a sticker turns: the one that carries the touched sticker
   *  most nearly along the finger on screen. Measured a little in from the sticker,
   *  toward the middle of its face, so that stickers at the cube's outline (where
   *  perspective bends their path) still turn the way the finger goes. */
  function layerGrab(p, f, d) {
    var P = mvec(p.m, f.center), n = mvec(p.m, f.n), half = puzzle.radius / Math.sqrt(3);
    var faceMid = mul(n, half);
    var Q = add(faceMid, mul(sub(P, faceMid), 0.6));
    var pos = centerOf(p), dl = Math.sqrt(d[0] * d[0] + d[1] * d[1]), best = null;
    puzzle.moves.forEach(function (mv, k) {
      if (mv.whole || Math.abs(dot(mv.axis, n)) > 0.5) return;
      var sd = dot(mv.axis, pos);
      if (!(sd > mv.lo && sd < mv.hi)) return;
      var v = screenRate(Q, cross(mv.axis, Q)), vl = Math.sqrt(v[0] * v[0] + v[1] * v[1]);
      if (vl < 1e-9) return;
      var score = (v[0] * d[0] + v[1] * d[1]) / (vl * dl);
      if (!best || Math.abs(score) > Math.abs(best.score)) best = {index: k, score: score};
    });
    return best ? {index: best.index, point: Q} : null;
  }

  /** Swipe beside the cube (locked.js): sideways spins it around the vertical axis;
   *  up or down rolls the front face on the left half, the right face on the right. */
  function wholeGrab(x, y, d) {
    var axis, point, h = puzzle.radius / Math.sqrt(3);
    // Which of the front-facing sides is on the left of the screen.
    var faces = AXES.concat(AXES.map(function (a) { return mul(a, -1); })).filter(function (a) {
      return mvec(view, a)[2] > 0.05 && Math.abs(mvec(view, a)[1]) < 0.7;
    }).sort(function (a, b) { return mvec(view, a)[0] - mvec(view, b)[0]; });
    var left = faces[0], right = faces[faces.length - 1];
    if (Math.abs(d[0]) >= Math.abs(d[1])) {
      axis = [0, 1, 0];
      point = mul(x < viewW / 2 + panX ? left : right, h);
    } else if (x < viewW / 2 + panX) {
      point = mul(left, h);   // roll the left-hand face up or down
      axis = cross(left, [0, 1, 0]);
    } else {
      point = mul(right, h);  // roll the right-hand face up or down
      axis = cross(right, [0, 1, 0]);
    }
    axis = AXES.reduce(function (bst, a) { return Math.abs(dot(a, axis)) > Math.abs(dot(bst, axis)) ? a : bst; });
    var index = wholeMoveFor(axis);
    return index < 0 ? null : {index: index, point: point};
  }

  function onDown(e) {
    if (e.button !== undefined && e.button !== 0) return;
    if (busy || !window.cube.mouseControlsEnabled || !interactive) { drag = null; return; }
    var hit = pick(e.clientX, e.clientY);
    drag = {x: e.clientX, y: e.clientY, hit: hit, id: e.pointerId, grab: null,
            trail: [[e.clientX, e.clientY, performance.now()]]};
    try { container.setPointerCapture(e.pointerId); } catch (err) {}
    e.preventDefault();
  }

  function onMove(e) {
    if (!drag || e.pointerId !== drag.id) return;
    var dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    drag.trail.push([e.clientX, e.clientY, performance.now()]);
    if (drag.trail.length > 8) drag.trail.shift();
    if (!drag.grab) {
      if (Math.sqrt(dx * dx + dy * dy) < 10) return;
      var d = [dx, dy];
      var g = drag.hit
          ? layerGrab(pieces[drag.hit.piece], pieces[drag.hit.piece].poly[drag.hit.face], d)
          : wholeGrab(drag.x, drag.y, d);
      if (!g) { drag = null; return; }
      var mv = puzzle.moves[g.index];
      // Pixels per radian of turn, at the grabbed point: maps finger travel to angle.
      g.rate = screenRate(g.point, cross(mv.axis, g.point));
      // Where the layer barely moves on screen (it turns almost edge-on to us), don't let
      // a short swipe become a huge angle: like the doodle, scale by the cube's size.
      var minRate = fit * zoom * SCALE * puzzle.radius * 0.6;
      var rl = Math.sqrt(g.rate[0] * g.rate[0] + g.rate[1] * g.rate[1]);
      if (rl < minRate && rl > 1e-9) g.rate = [g.rate[0] * minRate / rl, g.rate[1] * minRate / rl];
      g.members = membersOf(mv);
      openCut(mv);
      g.angle = 0;
      drag.grab = g;
      busy = true;
    }
    var gr = drag.grab, mvv = puzzle.moves[gr.index];
    if (gr.angleFor) {
      gr.angle = gr.angleFor(dx, dy);
    } else {
      var rr = gr.rate[0] * gr.rate[0] + gr.rate[1] * gr.rate[1];
      gr.angle = (dx * gr.rate[0] + dy * gr.rate[1]) / rr;
    }
    var r = rot(mvv.axis, gr.angle);
    gr.members.forEach(function (p) { placePiece(p, r); });
  }

  function onUp(e) {
    if (!drag || e.pointerId !== drag.id) return;
    var gr = drag.grab, trail = drag.trail;
    drag = null;
    if (!gr) return;
    var mv = puzzle.moves[gr.index];
    var k = Math.round(gr.angle / mv.step);
    // A quick flick turns one more quarter in the direction of travel (doodle: > 0.8).
    var a0 = trail[0], a1 = trail[trail.length - 1], dt = Math.max(1, a1[2] - a0[2]);
    // Speed of the last stretch of the swipe, in the turning direction (px/ms).
    var dAng = gr.angleFor ? gr.angleFor(a1[0] - a0[0], a1[1] - a0[1])
        : ((a1[0] - a0[0]) * gr.rate[0] + (a1[1] - a0[1]) * gr.rate[1]) /
          (gr.rate[0] * gr.rate[0] + gr.rate[1] * gr.rate[1]);
    var px = Math.sqrt(Math.pow(a1[0] - a0[0], 2) + Math.pow(a1[1] - a0[1], 2));
    var along = (dAng >= 0 ? 1 : -1) * px / dt;
    if (Math.abs(along) > 0.6) {
      var dir = along > 0 ? 1 : -1, frac = gr.angle / mv.step;
      k = dir > 0 ? Math.floor(frac) + 1 : Math.ceil(frac) - 1;
    }
    var order = Math.round(2 * Math.PI / mv.step);
    k = ((k % order) + order) % order;
    if (k > order / 2) k -= order;
    // Snap from where the finger left it to the chosen quarter turn.
    var from = gr.angle, to = k * mv.step;
    while (to - from > Math.PI) to -= 2 * Math.PI;
    while (from - to > Math.PI) to += 2 * Math.PI;
    var start = null, dur = Math.min(220, 60 + Math.abs(to - from) * 160);
    function frame(ts) {
      if (start === null) start = ts;
      var t = DURATION === 0 ? 1 : Math.min(1, (ts - start) / dur);
      var r = rot(mv.axis, from + (to - from) * (1 - Math.pow(1 - t, 3)));
      gr.members.forEach(function (p) { placePiece(p, r); });
      if (t < 1) { requestAnimationFrame(frame); return; }
      if (k !== 0) apply(gr.index, k);
      gr.members.forEach(function (p) { placePiece(p); });
      closeCut();
      busy = false;
      if (k !== 0) userMoved({i: gr.index, t: k, o: {}});
      pump();
    }
    if (DURATION === 0) frame(0); else requestAnimationFrame(frame);
  }

  // Listen on the whole page so swipes that start beside the puzzle turn the view.
  // ------------------------------------------------------------------ pinch zoom
  // Two fingers zoom (1x to 3x) and pan; a double tap goes back to 1x. One finger still
  // turns layers. A second finger cancels a turn the first one had started, and the
  // finger left after a pinch does nothing until it lifts.
  var touches = {}, pinch = null, pinchDone = false, lastTap = null;
  function touchList() { return Object.keys(touches).map(function (k) { return touches[k]; }); }
  function cancelDrag() {
    if (!drag) return;
    var gr = drag.grab;
    drag = null;
    if (!gr) return;
    gr.members.forEach(function (p) { placePiece(p); }); // back where it was, no move made
    closeCut();
    busy = false;
    pump();
  }
  function startPinch() {
    var t = touchList(), a = t[0], b = t[1];
    pinch = {d: Math.max(20, Math.hypot(a.x - b.x, a.y - b.y)), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2,
             zoom: zoom, cx: viewW / 2 + panX, cy: viewH / 2 + panY};
  }
  function movePinch() {
    var t = touchList(), a = t[0], b = t[1];
    var mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    zoom = Math.max(1, Math.min(MAX_ZOOM, pinch.zoom * Math.hypot(a.x - b.x, a.y - b.y) / pinch.d));
    // The point that was under the fingers stays under them.
    var k = zoom / pinch.zoom;
    panX = mx - (pinch.mx - pinch.cx) * k - viewW / 2;
    panY = my - (pinch.my - pinch.cy) * k - viewH / 2;
    placeScene();
  }
  function resetZoom() {
    var z0 = zoom, x0 = panX, y0 = panY, start = null;
    function frame(ts) {
      if (start === null) start = ts;
      var t = Math.min(1, (ts - start) / 220), e = 1 - Math.pow(1 - t, 3);
      zoom = z0 + (1 - z0) * e; panX = x0 * (1 - e); panY = y0 * (1 - e);
      placeScene();
      if (t < 1) requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }
  container.addEventListener('pointerdown', function (e) {
    touches[e.pointerId] = {x: e.clientX, y: e.clientY, t: performance.now(), x0: e.clientX, y0: e.clientY};
    var n = Object.keys(touches).length;
    if (n === 2) {
      cancelDrag();
      try { container.setPointerCapture(e.pointerId); } catch (err) {}
      startPinch();
      pinchDone = true;
      e.preventDefault();
      return;
    }
    if (n > 2 || pinchDone) return;
    onDown(e);
  });
  container.addEventListener('pointermove', function (e) {
    var tp = touches[e.pointerId];
    if (tp) { tp.x = e.clientX; tp.y = e.clientY; }
    if (pinch) { if (Object.keys(touches).length >= 2) movePinch(); return; }
    if (pinchDone) return;
    onMove(e);
  });
  function onLift(e) {
    var tp = touches[e.pointerId];
    delete touches[e.pointerId];
    var left = Object.keys(touches).length;
    if (pinch || pinchDone) {
      if (left < 2) pinch = null;
      if (left === 0) pinchDone = false;
      return;
    }
    var wasTurn = drag && drag.grab;
    onUp(e);
    // Double tap beside the cube (two quick taps, no turn) resets the zoom. On the cube
    // it would be ambiguous: the 3x3 doodle twists a layer on a tap.
    if (!tp || wasTurn || e.type !== 'pointerup' || pick(tp.x, tp.y)) return;
    var now = performance.now();
    var tap = now - tp.t < 250 && Math.hypot(tp.x - tp.x0, tp.y - tp.y0) < 10;
    if (!tap) { lastTap = null; return; }
    if (lastTap && now - lastTap.t < 320 && Math.hypot(tp.x - lastTap.x, tp.y - lastTap.y) < 40) {
      lastTap = null;
      if (zoom !== 1 || panX || panY) resetZoom();
    } else {
      lastTap = {t: now, x: tp.x, y: tp.y};
    }
  }
  container.addEventListener('pointerup', onLift);
  container.addEventListener('pointercancel', onLift);
  window.addEventListener('resize', layout);

  // ------------------------------------------------------------------ app API

  window.rubikUndo = function () {
    if (!userMoves.length || !window.cube.mouseControlsEnabled || busy) return;
    var last = userMoves[userMoves.length - 1].split(':');
    enqueue(+last[0], -(+last[1]), {user: true, undo: true});
  };

  window.rubikRestore = function (history) {
    if (!history) return;
    history.split(' ').forEach(function (token) {
      var parts = token.split(':'), i = +parts[0], t = +parts[1];
      if (!puzzle.moves[i] || !t) return;
      apply(i, t);
      userMoves.push(i + ':' + t);
    });
    placeAll();
    if (blind && countedMoves()) setBlind(true);
    post({moves: countedMoves(), history: userMoves.join(' ')});
  };

  /** New scramble without reloading the page (used by timed attack). */
  window.rubikRescramble = function (seed) {
    pieces.forEach(function (p) { p.m = I3; });
    userMoves = [];
    solvedSent = false;
    setBlind(false);
    scramble(config.length || 20, seed).forEach(function (m) { apply(m[0], m[1]); });
    placeAll();
    window.cube.mouseControlsEnabled = true;
    post({moves: 0, history: ''});
  };

  // ------------------------------------------------------------------ start

  build();
  layout();
  placeShadow();
  placeAll();
  if (/[?&]debug=1/.test(location.search)) DURATION = 0;
  if (/[?&]debug=1/.test(location.search)) window.__pz = {project: project, pick: pick, pieces: pieces, mvec: mvec, moves: puzzle.moves, history: function () { return userMoves.slice(); }, rot: rot, viewSize: function () { return [viewW, viewH]; }, count: function () { return userMoves.length; }, busy: function () { return busy || queue.length > 0; }};

  var list = scramble(config.length == null ? 20 : config.length, config.seed || 1);
  var each = DURATION === 0 ? 0 : Math.max(25, Math.min(120, 2600 / Math.max(1, list.length)));
  setTimeout(function () {
    if (!list.length) { start(); return; }
    var deadline = Date.now() + 2800;
    list.forEach(function (m, i) {
      enqueue(m[0], m[1], {duration: each, deadline: deadline, after: i === list.length - 1 ? start : null});
    });
  }, 500);

  function start() {
    interactive = true;
    window.cube.mouseControlsEnabled = true;
    window.cube.keyboardControlsEnabled = true;
    post({controls: 1});
  }
})();
