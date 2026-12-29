# 12 Words, One Free Kick

### [▶ Play it in your browser](https://hiteshdua.com/games/free-kick/)

[![Box men on flat green take a free kick. Then twelve words appear one after the other, and each one makes the game look more real, up to a full stadium at night](docs/preview.webp)](https://hiteshdua.com/games/free-kick/)

Ask for a football game and say "make it realistic", and you get box men on a flat green field.

This game starts there. Every goal unlocks one word that real game developers use, and the game rebuilds itself around that word: grass, shadows, players who run like people, a ball that bends, a keeper who reads you. After twelve goals you are playing at night in a full stadium.

It is plain JavaScript and WebGL 2. There is no game engine and no 3D library in here, so you can read how every part works.

## Run it yourself

You need [Node](https://nodejs.org) 20 or newer.

```sh
git clone https://github.com/hiteshdua1/free-kick.git
cd free-kick
npm install
npm start
```

Open http://localhost:8000. When you change a file, reload the page.

`npm run build` writes two versions into `dist/`: a folder you can put on any web server, and one single HTML file that plays without internet. `npm test` checks the ball physics.

## The twelve words, and where they live in the code

Search the code for `WORD 9` and you land in the right place. The same works for all twelve.

| | Word | What it does here | Look at |
|---|---|---|---|
| 1 | **Grass Instancing** | One small strip of triangles is drawn more than 100,000 times. The shader gives every copy its own place, height, lean and color. | [`grass.glsl`](src/shaders/grass.glsl), `drawGrass()` in [`render.js`](src/render.js) |
| 2 | **Anisotropic Shading** | Mowed grass leans. A stripe looks light from one side and dark from the other, so the shader needs to know where your eye is. | `mowingBand()` in [`pitch.glsl`](src/shaders/pitch.glsl) |
| 3 | **Contact Shadows** | A small dark spot where a boot touches the ground. Without it, everybody floats. | [`contact-shadow.glsl`](src/shaders/contact-shadow.glsl), `footShadows()` in [`world.js`](src/world.js) |
| 4 | **Motion Matching** | Players move like people because people were recorded. | `Clip` in [`skeleton.js`](src/skeleton.js) |
| 5 | **Foot Locking** | A foot that is on the ground stays where it is. No more ice skating. | `kickerPose()` in [`physics.js`](src/physics.js) |
| 6 | **Inverse Kinematics** | You say where the hand should be, and the math works out the elbow. | `reach()` and `gaze()` in [`skeleton.js`](src/skeleton.js) |
| 7 | **Motion Warping** | The whole run-up turns and shifts a little, so the boot meets the ball wherever it lies. | `kickerPose()` in [`physics.js`](src/physics.js) |
| 8 | **Impulse Physics** | A hit changes speed and spin in one instant. The harder the hit, the bigger the change. | `bounce()` in [`physics.js`](src/physics.js) |
| 9 | **Magnus Effect** | A spinning ball pushes air to one side, and the air pushes back. That is the bend. | `ballAcceleration()` in [`physics.js`](src/physics.js) |
| 10 | **Predictive Goalkeeping** | The keeper flies the ball in his head, sees where it will arrive, and dives there. | `keeperThink()` in [`physics.js`](src/physics.js) |
| 11 | **Cloth Simulation** | About 4,000 knots and 8,000 cords. Each cord pulls its two knots back together when it gets too long. | [`net.js`](src/net.js) |
| 12 | **Broadcast Camera** | Floodlights, a crowd, a long lens with blur, film colors, slow motion and replays. | [`final.glsl`](src/shaders/final.glsl), [`depth-of-field.glsl`](src/shaders/depth-of-field.glsl), [`films.js`](src/films.js) |

Two of them are simpler than in a big game. Real motion matching searches hundreds of recorded clips many times a second for the one that fits best; one free kick needs only one run-up, so there is nothing to search. And the feet were locked ahead of time: the run is stored once with sliding feet and once with planted feet, and word 5 fades from one to the other.

## Where to start reading

```
src/
  game.js        the rounds: aim, run-up, flight, result. Start here
  aim.js         turns the line you draw into a shot
  physics.js     the ball, the wall, the keeper
  net.js         the goal net
  skeleton.js    moves, blending, bending an arm to a point
  world.js       puts everybody on the pitch for one moment in time
  films.js       how each word is introduced, and the replays
  render.js      draws one picture: shadows, scene, finish
  shaders/       one file per material or effect
  looks.js       the three looks: box men, training ground, match night
  stadium.js     stands, boards and floodlights, built from a few numbers
  page.js        everything that is HTML
public/a/        players, moves, pictures, sounds, fonts
build.mjs        puts it all together
```

## Things to try

- Make the keeper better or worse: `keeper()` in `game.js`.
- Take free kicks from somewhere else: `SPOTS` in `game.js`.
- Play on the moon: set `GRAVITY` to 1.62 in `physics.js`.
- Change the light: `looks.js`.
- Give the kicker another shirt: `public/a/k12.webp`.
- Open the browser's console while you play. `G` is the running game, and `G.unlock(9)` shows how word 9 is introduced.

To put your own version online, first change the part of `src/index.html` between `<!--SITE-->` and `<!--/SITE-->`. It describes my page.

## License

The code is [MIT](LICENSE): use it, change it, sell it, just keep the copyright line.

Players, movement, sounds and fonts come from other people, and their licenses allow this too. They are all listed in [credits.txt](public/credits.txt). Keep that file with the game.

Made by [Hitesh Dua](https://hiteshdua.com), [@pragmaticcoder.ai](https://www.instagram.com/pragmaticcoder.ai/) on Instagram.
