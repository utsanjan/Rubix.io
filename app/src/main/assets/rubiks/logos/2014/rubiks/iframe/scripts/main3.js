var motion;
var startTime = 0;
var isMobile = dataStore['fpdoodle'] == '1';
var scopedCheckQueue;
var ua = navigator.userAgent,
    isIe = ua.indexOf('MSIE') > -1 || ua.indexOf('Trident') > -1;
var useLockedControls = true,
    controls = useLockedControls ? ERNO.Locked : ERNO.Freeform;
window.cube = new ERNO.Cube({
  hideInvisibleFaces: isMobile,
  controls: controls,
  renderer: isIe ? ERNO.renderers.IeCSS3D : null
});
cube.hide();
// Rubix.io: round the cube's eight outer corners (the black plastic), matching the
// other cube sizes. On each corner cubelet, the face corner that sits on the cube's
// corner gets a radius, and its sticker's matching corner too.
// The renderer builds the cubelet elements after this script runs, so wait for them.
(function roundCubeCorners(tries) {
  // Radius, as a share of one cubelet: the sticker's own corner radius (0.1) plus its
  // inset (0.05), so a corner sticker's outer corner is rounded like its other three.
  var ROUND = 0.15;
  var corners = ['TopLeft', 'TopRight', 'BottomRight', 'BottomLeft'];
  var pending = 0;
  // Rounding each face's corner alone leaves the three faces meeting like thin
  // plates, so the corner is filled with a solid cap: the cubelet cut by a sphere of
  // radius r*sqrt(2) centred r in from the corner. Each face's rounded corner is
  // exactly where that sphere meets the face, so faces and cap join without a step,
  // and from any side the corner's outline is one smooth curve. The cap is drawn as
  // small black triangles (12 slices around the diagonal, 1 ring deep: 6 leave a small
  // point at the bottom corner, a second ring costs frame rate on phones); the same
  // shape as the other cube sizes in puzzles.js.
  function v3(a, b, k) { return [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k]; }
  function unit(a) { var l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }
  function crossP(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  var CAP = roundCubeCorners.cap || (roundCubeCorners.cap = (function () {
    var a = unit([1, 1, 1]), e1 = unit([1, -2, 1]), e2 = crossP(a, e1), M = 12;
    function at(theta, phi) {
      var d = v3(v3([0, 0, 0], a, Math.cos(theta)), v3(v3([0, 0, 0], e1, Math.cos(phi)), e2, Math.sin(phi)), Math.sin(theta));
      return v3([0, 0, 0], d, Math.SQRT2);
    }
    function edge(phi) {
      var lo = 0, hi = Math.PI / 2;
      for (var i = 0; i < 40; i++) {
        var mid = (lo + hi) / 2, p = at(mid, phi);
        if (Math.max(p[0], p[1], p[2]) > 1) hi = mid; else lo = mid;
      }
      return lo;
    }
    var tip = at(0, 0), ring = [];
    for (var k = 0; k < M; k++) {
      var phi = 2 * Math.PI * k / M, top = edge(phi);
      ring.push(at(top, phi));
    }
    var tris = [];
    for (var m = 0; m < M; m++) {
      var n1 = (m + 1) % M;
      tris.push([tip, ring[m], ring[n1]]);
    }
    return tris;
  })());
  function fillCorner(el, s, size) {
    var half = size / 2, r = size * ROUND, L = 64;
    var c = [half + s[0] * (half - r), half + s[1] * (half - r), s[2] * (half - r)]; // cubelet box coordinates
    CAP.forEach(function (t) {
      var P = t.map(function (p) { return [c[0] + s[0] * p[0] * r, c[1] + s[1] * p[1] * r, c[2] + s[2] * p[2] * r]; });
      var g = [(P[0][0] + P[1][0] + P[2][0]) / 3, (P[0][1] + P[1][1] + P[2][1]) / 3, (P[0][2] + P[1][2] + P[2][2]) / 3];
      P = P.map(function (p) { return v3(p, unit(v3(p, g, -1)), 0.6); }); // overlap neighbours by 0.6px
      var U = v3([0, 0, 0], v3(P[1], P[0], -1), -1 / L), V = v3([0, 0, 0], v3(P[2], P[0], -1), -1 / L);
      var n = unit(crossP(U, V)), T = v3(v3(P[1], P[2], 1), P[0], -1);
      // A CSS border triangle: its black half (0,L) (L,L) (L,0) lands on P1, P0, P2.
      var d = document.createElement('div');
      d.className = 'cornerCap';
      d.style.cssText = 'position:absolute;left:0;top:0;width:0;height:0;transform-origin:0 0;border-style:solid;' +
          'border-color:transparent transparent #000 transparent;border-width:0 0 ' + L + 'px ' + L + 'px;' +
          'transform:matrix3d(' + [U[0], U[1], U[2], 0, V[0], V[1], V[2], 0, n[0], n[1], n[2], 0, T[0], T[1], T[2], 1]
              .map(function (v) { return +v.toFixed(5); }).join(',') + ')';
      el.appendChild(d);
    });
  }
  cube.cubelets.forEach(function (cubelet) {
    var ax = cubelet.addressX, ay = cubelet.addressY, az = cubelet.addressZ;
    if (Math.abs(ax) + Math.abs(ay) + Math.abs(az) !== 3) return; // corner cubelets only
    var el = cube.domElement.querySelector('.cubeletId-' + cubelet.id);
    var faces = el ? el.querySelectorAll('.face.faceExtroverted') : [];
    if (faces.length < 3) { pending++; return; }
    if (el.getAttribute('data-rounded')) return;
    el.setAttribute('data-rounded', '1');
    for (var i = 0; i < faces.length; i++) {
      var face = faces[i], m = new DOMMatrix(face.style.transform || 'none');
      var size = parseFloat(getComputedStyle(face).width) || 120;
      var half = size / 2, best = null, bestDot = -Infinity;
      [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(function (c, k) {
        var p = m.transformPoint(new DOMPoint(c[0] * half, c[1] * half, 0));
        // Cubelets are drawn with scale3d(1, -1, 1): flip y back to the cube's own axes.
        var d = p.x * ax - p.y * ay + p.z * az;
        if (d > bestDot) { bestDot = d; best = corners[k]; }
      });
      var r = size * ROUND;
      face.style['border' + best + 'Radius'] = r + 'px';
      var sticker = face.querySelector('.sticker');
      if (sticker) sticker.style['border' + best + 'Radius'] = Math.max(size * 0.1, r - size * 0.05) + 'px';
    }
    fillCorner(el, [ax, -ay, az], size); // CSS y points down
  });
  if (pending && tries < 600) requestAnimationFrame(function () { roundCubeCorners(tries + 1); });
})(0);
var container = document.getElementById('container');
container.appendChild(cube.domElement);
if (isMobile) {
  document.body.classList.add('mobile');
  document.getElementById('bg').classList.add('graydient');
}
cube.addEventListener('click', function(evt) {
  if (!cube.mouseControlsEnabled) {
    return;
  }
  var cubelet = evt.detail.cubelet,
      face = cubelet[evt.detail.face.toLowerCase()],
      axis = new THREE.Vector3(),
      exclude = new THREE.Vector3(1, 0, 0),
      UP = new THREE.Vector3(0, 1, 0),
      normal = ERNO.Direction.getDirectionByName(face.normal).normal.clone(),
      slice;
  normal.x = Math.abs(normal.x);
  normal.y = Math.abs(normal.y);
  normal.z = Math.abs(normal.z);
  var l = cube.slices.length;
  while (l-- > 0) {
    slice = cube.slices[l];
    axis.copy(slice.axis);
    axis.x = Math.abs(axis.x);
    axis.y = Math.abs(axis.y);
    axis.z = Math.abs(axis.z);
    if (slice.cubelets.indexOf(cubelet) !== -1 &&
        axis.equals(UP)) {
      break;
    }
  }
  var command = slice.name.substring(0, 1);
  if (slice === cube.down) command = command.invert();
  cube.twist(command);
});
if (controls === ERNO.Locked) {
  var fixedOrientation = new THREE.Euler(Math.PI * 0.1, Math.PI * -0.25, 0);
  cube.object3D.lookAt(cube.camera.position);
  cube.rotation.x += fixedOrientation.x;
  cube.rotation.y += fixedOrientation.y;
  cube.rotation.z += fixedOrientation.z;
}
cube.camera.position.z = 2000;
cube.camera.fov = 30;
cube.camera.updateProjectionMatrix();

// Pinch zoom, the same as the other cube sizes (puzzles.js): two fingers zoom (1x to 3x)
// and pan, a double tap beside the cube goes back to 1x, one finger still turns layers.
// Zoom narrows the camera's field of view and pan slides the camera, so the doodle's own
// touch picking (which casts rays from this camera) stays exact.
(function () {
  var FOV = 30, DIST = 2000, MAX_ZOOM = 3;
  var zoom = 1, panX = 0, panY = 0, pinch = null, pinchDone = false, lastTap = null, cubeTapAt = -1e9;
  var touch = null; // the current one-finger touch: start time, place, whether it moved
  function apply() {
    var w = window.innerWidth, h = window.innerHeight;
    var mx = w * (zoom - 1) / 2, my = h * (zoom - 1) / 2;
    panX = Math.max(-mx, Math.min(mx, panX));
    panY = Math.max(-my, Math.min(my, panY));
    var fov = 2 * Math.atan(Math.tan(FOV / 2 * Math.PI / 180) / zoom);
    var unitsPerPx = 2 * DIST * Math.tan(fov / 2) / h; // at the cube's depth
    cube.camera.fov = fov * 180 / Math.PI;
    cube.camera.position.x = -panX * unitsPerPx;
    cube.camera.position.y = panY * unitsPerPx;
    cube.camera.updateProjectionMatrix();
  }
  function pts(e) { return [e.touches[0], e.touches[1]].map(function (t) { return [t.clientX, t.clientY]; }); }
  function resetZoom() {
    var z0 = zoom, x0 = panX, y0 = panY, start = null;
    function frame(ts) {
      if (start === null) start = ts;
      var t = Math.min(1, (ts - start) / 220), k = 1 - Math.pow(1 - t, 3);
      zoom = z0 + (1 - z0) * k; panX = x0 * (1 - k); panY = y0 * (1 - k);
      apply();
      if (t < 1) requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }
  cube.addEventListener('click', function () { cubeTapAt = performance.now(); });
  // Capture phase on window: runs before the doodle's own touch handlers, which only
  // ever look at the first finger, so they never see a pinch.
  window.addEventListener('touchstart', function (e) {
    if (e.touches.length >= 2) {
      var p = pts(e);
      pinch = {d: Math.max(20, Math.hypot(p[0][0] - p[1][0], p[0][1] - p[1][1])),
               mx: (p[0][0] + p[1][0]) / 2, my: (p[0][1] + p[1][1]) / 2, zoom: zoom,
               cx: window.innerWidth / 2 + panX, cy: window.innerHeight / 2 + panY};
      pinchDone = true;
      e.stopPropagation();
      e.preventDefault();
    } else if (pinchDone) {
      e.stopPropagation();
    } else {
      var t = e.touches[0];
      touch = {t: performance.now(), x: t.clientX, y: t.clientY, moved: false};
    }
  }, {capture: true, passive: false});
  window.addEventListener('touchmove', function (e) {
    if (pinch && e.touches.length >= 2) {
      var p = pts(e), mx = (p[0][0] + p[1][0]) / 2, my = (p[0][1] + p[1][1]) / 2;
      zoom = Math.max(1, Math.min(MAX_ZOOM, pinch.zoom * Math.hypot(p[0][0] - p[1][0], p[0][1] - p[1][1]) / pinch.d));
      var k = zoom / pinch.zoom; // the point under the fingers stays under them
      panX = mx - (pinch.mx - pinch.cx) * k - window.innerWidth / 2;
      panY = my - (pinch.my - pinch.cy) * k - window.innerHeight / 2;
      apply();
    }
    if (pinchDone) { e.stopPropagation(); e.preventDefault(); return; }
    var t = e.touches[0];
    if (touch && Math.hypot(t.clientX - touch.x, t.clientY - touch.y) > 10) touch.moved = true;
  }, {capture: true, passive: false});
  window.addEventListener('touchend', function (e) {
    if (pinchDone) {
      if (e.touches.length < 2) pinch = null;
      if (e.touches.length === 0) pinchDone = false;
      return;
    }
    var s = touch, now = performance.now();
    touch = null;
    if (!s || s.moved || now - s.t > 250) { lastTap = null; return; }
    if (lastTap && now - lastTap.t < 320 && Math.hypot(s.x - lastTap.x, s.y - lastTap.y) < 40) {
      var first = lastTap.t;
      lastTap = null;
      // Only beside the cube: a tap on it twists a layer (the doodle's click).
      setTimeout(function () {
        if (cubeTapAt < first - 50 && (zoom !== 1 || panX || panY)) resetZoom();
      }, 60);
    } else {
      lastTap = {t: now, x: s.x, y: s.y};
    }
  }, true);
  window.addEventListener('resize', apply);
})();
if (isMobile) {
  cube.position.y = 0;
  cube.position.z = 0;
} else {
  cube.position.y = 410;
  cube.position.z = -850;
}
cube.mouseControlsEnabled = false;
cube.keyboardControlsEnabled = false;
cube.twistCountDown = 0;
cube.audioList = [];
cube.audio = 0;
ERNO.RED.hex = '#DC422F';
ERNO.WHITE.hex = '#FFF';
ERNO.BLUE.hex = '#3D81F6';
ERNO.GREEN.hex = '#009D54';
ERNO.ORANGE.hex = '#FF6C00';
ERNO.YELLOW.hex = '#FDCC09';
ERNO.COLORLESS.hex = '#000000';
var Plane = function(cube, name, className) {
  THREE.Object3D.call(this);
  cube.object3D.add(this);
  this.domElement = document.createElement('div');
  this.domElement.classList.add(className);
  this.domElement.id = name;
  this.css3DObject = new THREE.CSS3DObject(this.domElement);
  this.css3DObject.name = 'css3DObject-' + name;
  this.add(this.css3DObject);
};
Plane.prototype = Object.create(THREE.Object3D.prototype);
if (!isIe) {
  var shadow = new Plane(cube, 'shadow', 'shadow');
  shadow.rotation.set(
      (90).degreesToRadians(),
      (0).degreesToRadians(),
      (0).degreesToRadians()
  );
  shadow.position.y = -300;
  function updateShadow() {
    requestAnimationFrame(updateShadow);
    shadow.rotation.z = cube.slicesDictionary['y'].rotation;
  }
  requestAnimationFrame(updateShadow);
}
window.setTimeout(setupLogo, 100);
function setupLogo() {
  cube.rotation.set(
      (25).degreesToRadians(),
      (-45).degreesToRadians(),
      (0).degreesToRadians()
  );
  cube.typeCubeletIds = new Array(8, 17, 16, 23, 20, 12, 21, 25);
  cube.typeCubelets = new ERNO.Group();
  cube.cubelets.forEach(function(cubelet, index) {
    cube.typeCubeletIds.forEach(function(id) {
      if (cubelet.id == id) {
        cube.typeCubelets.add(cubelet);
        cubelet.logo = true;
      }
    });
  });
  var stickerLogo = document.getElementsByClassName('stickerLogo');
  if (stickerLogo.length > 0) {
    stickerLogo[0].classList.remove('stickerLogo');
  }
  cube.twistDuration = 0;
  var LOGO_SEQUENCE = 'zzxLFFRDuFLUrl';
  cube.twistCountDown = LOGO_SEQUENCE.length;
  scopedCheckQueue = checkQueue.bind(this, startScrambleAnimation);
  cube.addEventListener('onTwistComplete', scopedCheckQueue);
  cube.twist(LOGO_SEQUENCE);
  function setWhiteBg(selector) {
    var elements = document.querySelectorAll(selector);
    for (var i = 0; i < elements.length; ++i) {
      elements[i].style.backgroundColor = ERNO.WHITE.hex;
    }
  }
  var prefix = '.cubeletId-';
  cube.cubelets.forEach(function(cubelet, index) {
    if (cubelet.logo != true) {
      setWhiteBg(prefix + cubelet.id + ' .sticker');
    }
    if (cubelet.id == 8 || cubelet.id == 17) {
      setWhiteBg(prefix + cubelet.id + ' .sticker.red');
    }
    if (cubelet.id == 21 || cubelet.id == 25) {
      setWhiteBg(prefix + cubelet.id + ' .sticker.yellow');
    }
    if (cubelet.id == 20) {
      setWhiteBg(prefix + cubelet.id + ' .sticker.yellow');
      setWhiteBg(prefix + cubelet.id + ' .sticker.orange');
    }
  });
  setTimeout(scrambleCube, 1000);
}
function enableDeviceMotion() {
  if (!motion) {
    motion = deviceMotion(cube, container);
    motion.decay = 0.1;
    motion.range.x = Math.PI * 0.02;
    motion.range.y = Math.PI * 0.02;
    motion.range.z = 0;
  }
  motion.paused = false;
}
function pauseDeviceMotion() {
  motion.paused = true;
}
function initiateAudio() {
  cube.audioList = [
    'CubeDoodle01',
    'CubeDoodle02',
    'CubeDoodle03',
    'CubeDoodle04',
    'CubeDoodle05',
    'CubeDoodle06',
    'CubeDoodle07',
    'CubeDoodle08'
  ];
  cube.audio = new Html5Audio(cube.audioList,
      'examples/doodle-iframe/media/SingleSounds');
  cube.audio.loadAll();
  cube.addEventListener('onTwistComplete', function(e) {
    cube.audio.play(cube.audioList[
        Math.floor(Math.random() * (cube.audioList.length - 1))]);
  });
}
function startInteractiveCube() {
  if (!isMobile) {
    enableDeviceMotion();
  }
  var sentCertificate = false;
  startTime = (new Date()).getTime();
  cube.twistDuration = 500;
  cube.moveCounter = 0;
  cube.addEventListener('onTwistComplete', function(e) {
    if (cube.undoing) {
      cube.moveCounter++;
    }
    if (moveCounter) {
      moveCounter.innerText = moveCounter.textContent = cube.moveCounter;
    }
    var twist = e.detail && e.detail.twist;
    if (twist) {
      if (cube.undoing) userMoves.pop();
      else userMoves.push(twist.command + ':' + (twist.degrees === undefined ? 90 : twist.degrees));
    }
    postParentMessage({'moves': cube.moveCounter, 'history': userMoves.join(' ')});
    if (cube.isSolved()) {
      setTimeout(function() {
        cube.hideInvisibleFaces = false;
        cube.showIntroverts();
        if (shadow && shadow.domElement) {
          shadow.domElement.style.opacity = '0';
        }
        if (!sentCertificate) {
          sentCertificate = true;
          // Inside the app, the native "Cube solved" dialog replaces the certificate.
          if (!window.RubikApp) doCertificate();
          postParentMessage({'certificate': 1});
        }
      }, 1000);
    }
  });
  moveCounter.innerText = moveCounter.textContent = cube.moveCounter;
  if (window.parent != window) {
    uipanel.style.display = '';
    uipanel.style.opacity = '1';
  }
  if (!isMobile) {
    buttonpanel.style.display = 'none';
    moveCounter.style.display = 'none';
  }
  postParentMessage({'controls': 1});
  cube.mouseControlsEnabled = true;
  cube.keyboardControlsEnabled = true;
}
function checkQueue(callback) {
  if (cube.twistQueue.history.length - cube.twistCountDown == 0) {
    cube.removeEventListener('onTwistComplete', scopedCheckQueue);
    callback();
  }
}
window.addEventListener('message', function(e) {
  var data = e.data;
  if (e.origin != dataStore.origin || data.session != dataStore.session) {
    return;
  }
  var update = data['update'];
  if (update) {
    mergeObject(update, dataStore);
    var upgradeText = document.querySelector('#upgradeText div.upgradetext');
    if (upgradeText && update['msgs']) {
      upgradeText.textContent = upgradeText.innerText =
          update['msgs']['Error Version 2'] ||
          dataStore['msgs']['Error Version 2'] || '';
    }
  } else if (data['help']) {
    handleHelpClick();
  } else if (data['moveCounter']) {
    solveCube();
  }
});
// The player's own moves since the scramble, e.g. ['R:90', 'u:90'].
var userMoves = [];
window.rubikUndo = function() {
  if (userMoves.length > 0 && cube.mouseControlsEnabled) cube.undo();
};
window.rubikRestore = function(history) {
  if (!history) return;
  var duration = cube.twistDuration;
  cube.twistDuration = 0;
  history.split(' ').forEach(function(token) {
    var parts = token.split(':');
    cube.twist(new ERNO.Twist(parts[0], parseFloat(parts[1])));
  });
  setTimeout(function() { cube.twistDuration = duration; }, 400);
};
function postParentMessage(data) {
  data['session'] = dataStore['session'];
  // Forward game events (ready, moves, solved) to the Android app.
  if (window.RubikApp) {
    try {
      window.RubikApp.postMessage(JSON.stringify(data));
    } catch (e) {
      // Never let a bridge problem stop the game itself.
    }
    return;
  }
  window.parent && window.parent.postMessage(data, dataStore['origin'] || '*');
}
function startScrambleAnimation() {
  postParentMessage({'transition': 1});
  cube.show();
}
// Settings from the Android app: scramble length (difficulty) and seed (the daily
// challenge uses the date as seed, so everyone gets the same scramble that day).
function appConfig() {
  try {
    if (window.RubikApp) return JSON.parse(window.RubikApp.getConfig());
  } catch (e) {}
  return {};
}
// Small seeded random number generator (mulberry32).
function seededRandom(seed) {
  var a = seed >>> 0;
  return function() {
    a = (a + 0x6D2B79F5) >>> 0;
    var t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
// Builds a new random scramble each time (uppercase = clockwise,
// lowercase = counter-clockwise). Never turns the same face twice in a row,
// and never turns the same axis three times in a row (e.g. R L R), so no
// moves cancel each other out.
function randomScramble(length, seed) {
  var random = seed ? seededRandom(seed) : Math.random;
  var faces = 'UDLRFB';
  var axisOf = {U: 0, D: 0, L: 1, R: 1, F: 2, B: 2};
  var moves = [];
  while (moves.length < length) {
    var face = faces.charAt(Math.floor(random() * faces.length));
    var n = moves.length;
    var last = n > 0 ? moves[n - 1].toUpperCase() : null;
    var beforeLast = n > 1 ? moves[n - 2].toUpperCase() : null;
    if (face === last) continue;
    if (last && beforeLast && axisOf[face] === axisOf[last] &&
        axisOf[last] === axisOf[beforeLast]) continue;
    moves.push(random() < 0.5 ? face : face.toLowerCase());
  }
  return moves.join('');
}
function scrambleCube() {
  new TWEEN.Tween(cube.position)
  .to({
        x: 0,
        y: 0,
        z: 0
      }, 3000)
  .easing(TWEEN.Easing.Quartic.InOut)
  .start(cube.time);
  new TWEEN.Tween(cube.rotation)
  .to({
        x: (25).degreesToRadians(),
        y: (45).degreesToRadians(),
        z: 0
      }, 3000)
  .easing(TWEEN.Easing.Quartic.InOut)
  .start(cube.time);
  cube.twistDuration = 120;
  var config = appConfig();
  var WCA_SCRAMBLE_SHORT = randomScramble(config.length || 26, config.seed || 0);
  cube.twistCountDown =
      WCA_SCRAMBLE_SHORT.length + cube.twistQueue.history.length;
  cube.twist(WCA_SCRAMBLE_SHORT);
  scopedCheckQueue = checkQueue.bind(this, startInteractiveCube);
  cube.addEventListener('onTwistComplete', scopedCheckQueue);
  cube.cubelets.forEach(function(cubelet, indexCubelets) {
    cubelet.faces.forEach(function(face, indexFaces) {
      var sticker = face.element.getElementsByClassName('sticker')[0];
      if (sticker) {
        var colorNow = sticker.style.backgroundColor;
        if (colorNow) {
          colorNow = colorNow.replace(/[^\d,]/g, '').split(',');
          colorNow = {
            r: colorNow[0].toNumber(),
            g: colorNow[1].toNumber(),
            b: colorNow[2].toNumber()
          };
          var colorTarget = _.hexToRgb(face.color.hex);
          new TWEEN.Tween(colorNow)
          .to({
                r: colorTarget.r,
                g: colorTarget.g,
                b: colorTarget.b
              }, 500)
          .onUpdate(function() {
                sticker.style.backgroundColor = 'rgb(' +
                    colorNow.r.round() + ',' +
                    colorNow.g.round() + ',' +
                    colorNow.b.round() + ')';
              })
          .start(cube.time);
        }
      }
    });
  });
}
function solveCube(_twistDuration) {
  _twistDuration = _twistDuration || 0;
  cube.twistDuration = _twistDuration;
  while (cube.twistQueue.history.length > 0) cube.undo();
}
var helpBubble = document.getElementById('helpbubble');
var helpButton = document.getElementById('helpbutton');
var helpIndex = 0;
var helpNext = document.getElementById('helpnext');
var helpText = document.getElementById('helptext');
var helpImage = document.getElementById('helpimage');
var moveCounter = document.getElementById('movecounter');
var searchButton = document.getElementById('searchbutton');
var shareBubble = document.getElementById('sharebubble');
var shareButton = document.getElementById('sharebutton');
var shareEmail = document.getElementById('shareemail');
var shareFacebook = document.getElementById('sharefacebook');
var shareGPlus = document.getElementById('sharegplus');
var shareShortLink = document.getElementById('shareshortlink');
var shareTwitter = document.getElementById('sharetwitter');
var uipanel = document.getElementById('uipanel');
var buttonpanel = document.getElementById('buttonpanel');
if (window.navigator.userAgent.match(/iP(hone|od|ad)/i)) {
  shareEmail.style.display = 'none';
}
function setMobileIcon(element) {
  element.className = element.className.replace('_64', '_96');
}
if (isMobile) {
  setMobileIcon(shareGPlus);
  setMobileIcon(shareFacebook);
  setMobileIcon(shareTwitter);
  setMobileIcon(shareEmail);
  setMobileIcon(searchButton);
  setMobileIcon(helpButton);
  setMobileIcon(shareButton);
  shareShortLink.style.display = 'none';
}
function addListener(element, listener) {
  if (isMobile) {
    element.addEventListener('touchstart', listener);
  } else {
    element.addEventListener('click', listener);
  }
}
function getShortlinkForSharing() {
  var shortlink = dataStore['shortlink'] || '//google.com/doodles';
  return shortlink.replace(/.*\/\//, 'http://');
}
addListener(shareGPlus, function(e) {
  window.open('https://plus.google.com/share?url=' +
      encodeURIComponent(getShortlinkForSharing()));
});
addListener(shareFacebook, function(e) {
  window.open('http://www.facebook.com/sharer.php?u=' +
      encodeURIComponent(getShortlinkForSharing()));
});
addListener(shareTwitter, function(e) {
  window.open('http://twitter.com/intent/tweet?status=' +
      encodeURIComponent(dataStore['msgs']['Share Message'] + ' ' +
      getShortlinkForSharing()));
});
addListener(shareEmail, function(e) {
  window.open('mailto:?subject=' +
      encodeURIComponent(dataStore['msgs']['Share Message']) +
      '&body=' + encodeURIComponent(getShortlinkForSharing()));
});
addListener(searchButton, function(e) {
  postParentMessage({'search': 1});
});
function updateHelp() {
  helpText.textContent = helpText.innerText =
      dataStore['msgs']['Directions ' + helpIndex];
  helpNext.textContent = helpNext.innerText =
      dataStore['msgs']['Directions UI ' + (helpIndex < 2 ? 1 : 2)];
  if (helpIndex == 1) {
    helpImage.classList.remove('two');
    helpImage.classList.add('one')
  } else if (helpIndex == 2) {
    helpImage.classList.remove('one');
    helpImage.classList.add('two')
  }
}
function handleHelpClick(e) {
  if (helpBubble.style.display == 'none') {
    helpBubble.style.display = 'block';
    helpBubble.style.pointerEvents = 'auto';
    helpIndex = 1;
    updateHelp();
  } else {
    helpBubble.style.display = 'none';
    helpBubble.style.pointerEvents = 'none';
  }
  shareBubble.style.opacity = '0';
}
helpBubble.dir = dataStore['dir'];
addListener(helpBubble, function(e) {
  helpIndex++;
  if (helpIndex > 2) {
    helpBubble.style.display = 'none'
    helpBubble.style.pointerEvents = 'none';
  } else {
    helpBubble.style.display = 'block'
    updateHelp();
  }
  shareBubble.style.opacity = 'none';
  e.preventDefault && e.preventDefault();
  return false;
});
addListener(helpButton, handleHelpClick);
addListener(container, function(e) {
  helpBubble.style.display = 'none';
  helpBubble.style.pointerEvents = 'none';
  shareBubble.style.opacity = '0';
});
addListener(shareButton, function(e) {
  shareBubble.style.opacity = shareBubble.style.opacity == '0' ? '1' : '0';
  helpBubble.style.display = 'none';
  shareShortLink.value = dataStore['shortlink'].replace(/^\/\//, '');
});
shareShortLink.addEventListener('mouseup', function(e) {
  e.preventDefault();
  shareShortLink.select();
});
