<h1 align="center">
  <a href="https://github.com/utsanjan/Rubix.io">
    <img src="https://lh3.googleusercontent.com/-PvHGr9rLu8o/YMRbRFUtMzI/AAAAAAAAiBw/KYMXz2gepkggi2Jcy0EvHBkoD2KI8_hIACLcBGAsYHQ/w200-h200/icon.png" alt="Rubix.io" width="128">
  </a>
  <br>
  Rubix.io
</h1>

<p align="center">
  <img src="https://img.shields.io/badge/Android-9.0%2B-3DDC84?logo=android&logoColor=white" alt="Android 9.0+">
  <img src="https://img.shields.io/badge/offline-100%25-blue" alt="Works offline">
  <img src="https://img.shields.io/badge/ads-none-brightgreen" alt="No ads">
  <a href="LICENSE"><img src="https://img.shields.io/github/license/utsanjan/Rubix.io" alt="License: GPL-3.0"></a>
</p>
<p align="center">
  A minimal 3D cube game with a speed timer for Android<br>
  <a href="https://play.google.com/store/apps/details?id=com.dopesatan.rubik.io">
    <img src="https://play.google.com/intl/en_us/badges/static/images/badges/en_badge_web_generic.png" alt="Get it on Google Play" width="220">
  </a>
</p>

<p align="center">
  <img src="docs/screenshots/slide-1.webp" width="120" height="213" alt="The classic doodle cube">
  <img src="docs/screenshots/slide-2.webp" width="120" height="213" alt="A timer that keeps up">
  <img src="docs/screenshots/slide-3.webp" width="120" height="213" alt="Six cubes, five challenges">
  <img src="docs/screenshots/slide-4.webp" width="120" height="213" alt="Statistics">
  <img src="docs/screenshots/slide-5.webp" width="120" height="213" alt="Daily challenge">
  <img src="docs/screenshots/slide-6.webp" width="120" height="213" alt="Light and dark themes">
</p>

## Features

- **The doodle's cube.** The 3×3 is the original 2014 Google Doodle, playable on your phone with the same feel: swipe across it to twist a layer, swipe beside it to turn the whole cube.
- **Six cube sizes.** 2×2 up to 7×7, all drawn and played the same way as the doodle.
- **Challenges.** A daily challenge (the same scramble for everyone each day), Blindfold, One face, Fewest moves and a 3-minute Timed attack.
- **Speed timer.** The clock starts on your first move and stops when the cube is solved, with optional 15-second inspection.
- **Statistics.** Best time, average of 5 and 12, and full history, kept per cube and per challenge.
- **Pick up where you left off.** An unfinished game is saved and comes back paused the next time you open the app.
- **Undo, pause and three difficulty levels** (easy, normal and hard scrambles).
- **Light and dark theme**, or follow the system, with Material 3 design.
- **Private.** Fully offline: no internet permission, no ads, no analytics and no accounts. See the [privacy policy](PRIVACY.md).

## Cubes and challenges

| Cubes | Challenges (on the 3×3) |
|---|---|
| 2×2 Pocket cube | **Daily challenge**: the same scramble for everyone, every day |
| **3×3 Classic** (the default; the original doodle) | **Blindfold**: study the cube, then every sticker turns grey after your first move |
| 4×4 Revenge | **One face**: beginner goal, make any one face a single colour |
| 5×5 Professor | **Fewest moves**: no rush, your score is the number of moves |
| 6×6 and 7×7 V-Cube | **Timed attack**: solve as many easy scrambles as you can in 3 minutes |

Switch between them with the button at the top of the game screen.

## How it works

Every cube runs in a WebView as plain HTML, CSS and JavaScript, using CSS 3D transforms, with no canvas, WebGL or game engine.

- **3×3 Classic and the daily challenge** use the original doodle files (`index.html`, the Cuber cube engine and `main3.js`).
- **The other sizes and the challenges** use `puzzle.html` and `puzzles.js`, a small engine written to look and play exactly like the doodle: the same colours, angle, stickers, shadow and swipe controls.
- **The Android side** (Java) hosts the WebView and handles the timer, statistics, settings, saving and menus.

```
app/src/main/
├── assets/rubiks/logos/2014/rubiks/iframe/
│   ├── index.html          # the doodle's 3×3
│   ├── puzzle.html         # 2×2 to 7×7 and the challenges
│   └── scripts/
│       ├── cuber.min.js    # the doodle's cube engine
│       ├── main3.js        # the doodle's game script, with app hooks
│       └── puzzles.js      # doodle-style engine for the other cubes
└── java/com/dopesatan/rubik/io/
    ├── MainActivity.java   # game screen, timer, WebView bridge
    ├── Puzzles.java        # the list of cubes and challenges
    ├── GameStore.java      # settings, solves and saved game
    ├── StatisticsActivity.java
    └── SettingsActivity.java
```

## Building

You need Android Studio (or the Android SDK) and JDK 17 or newer.

```sh
git clone https://github.com/utsanjan/Rubix.io.git
cd Rubix.io
./gradlew installDebug     # build and install on a connected device or emulator
./gradlew testDebugUnitTest
```

Release builds are signed with an upload key kept outside the repository. Point the
`RUBIX_KEYSTORE_PROPERTIES` environment variable at a `keystore.properties` file with
`storeFile`, `storePassword`, `keyAlias` and `keyPassword`, then run `./gradlew bundleRelease`.
Without it, the release build is left unsigned. Never commit keys or passwords.

## Compatibility

Android 9.0 (API 28) or newer, phones and tablets, portrait and landscape. Targets Android 16 (API 36).

## Credits

- The idea and the 3×3 come from the [Rubik's Cube Google Doodle](https://doodles.google/doodle/rubiks-cube/) (2014), with its Cuber cube engine. This app turns it into an Android game and adds the timer, more cubes and challenges.
- [three.js](https://threejs.org/) and [tween.js](https://github.com/tweenjs/tween.js), MIT License, used by the doodle.
- [Google Sans Flex](https://fonts.google.com/), SIL Open Font License 1.1.

Rubix.io is a fan project. It is not affiliated with or endorsed by Google or Rubik's Brand Ltd.
Rubik's Cube® is a registered trademark of Rubik's Brand Ltd.

## License

[GNU General Public License v3.0](LICENSE).

## Support and contact

If you enjoy the app, you can support it on [GitHub Sponsors](https://github.com/sponsors/utsanjan) or [Buy Me a Coffee](https://buymeacoffee.com/utsanjan).

Questions or ideas? Open an [issue](https://github.com/utsanjan/Rubix.io/issues), message me on
[Instagram](https://www.instagram.com/utsanjan/), or check out my [YouTube channel](https://www.youtube.com/DopeSatan).
