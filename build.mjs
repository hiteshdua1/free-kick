// npm start        serves the game at http://localhost:8000 and rebuilds it when you save a file
// npm run build    writes two versions into dist/:
//                    dist/site/                           upload this folder to any web server
//                    dist/12 Words One Free Kick.html     everything in one file, plays without internet
import * as esbuild from 'esbuild';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const src = path.join(root, 'src');
const assets = path.join(root, 'public');
const site = path.join(root, 'dist', 'site');
const oneFile = path.join(root, 'dist', '12 Words One Free Kick.html');
const serving = process.argv.includes('--serve');
const read = file => fs.readFileSync(file, 'utf8');

// import grass from './shaders/grass.glsl'  ->  { vertex, fragment }
// #include "other.glsl" pastes that file in; comments and spare spaces are taken out.
const glsl = {
  name: 'glsl',
  setup(build) {
    build.onLoad({ filter: /\.glsl$/ }, ({ path: file }) => {
      const seen = [file];
      const open = f =>
        read(f).replace(/^#include "(.+)"$/gm, (_, name) => {
          const other = path.join(path.dirname(f), name);
          seen.push(other);
          return open(other);
        });
      const [head, ...stages] = open(file).split(/^#pragma (vertex|fragment)$/m);
      const shader = stages.length
        ? { vertex: squeeze(stages[1]), fragment: squeeze(stages[3]) }
        : squeeze(head);
      return { contents: `export default ${JSON.stringify(shader)}`, loader: 'js', watchFiles: seen };
    });
  },
};

function squeeze(code) {
  return code
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '')
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean)
    .map(line => (line[0] === '#' ? `\n${line}\n` : line)) // #ifdef and friends need a line of their own
    .join(' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{2,}/g, '\n')
    .replace(/^(?!#).*$/gm, line => line.replace(/ *([;{}(),=*/<>?:&|^!]) */g, '$1'));
}

const bundle = {
  entryPoints: [path.join(src, 'game.js')],
  bundle: true,
  minify: !serving,
  write: false,
  format: 'iife',
  target: ['es2021', 'safari15'],
  legalComments: 'none',
  plugins: [glsl],
};

function writeSite(js) {
  const css = esbuild
    .transformSync(read(path.join(src, 'style.css')), { loader: 'css', minify: !serving })
    .code.trim();
  const page = read(path.join(src, 'index.html'));
  const hash = crypto.createHash('sha256').update(js).digest('hex').slice(0, 10); // so browsers fetch the new game.js

  fs.rmSync(site, { recursive: true, force: true });
  fs.cpSync(assets, site, { recursive: true });
  fs.writeFileSync(path.join(site, 'game.js'), js);
  fs.writeFileSync(
    path.join(site, 'index.html'),
    page
      .replace('/*CSS*/', () => css)
      .replace('<!--JS-->', `<script src="game.js?v=${hash}"></script>`)
      .replace(/<!--\/?SITE-->\n?/g, ''),
  );
  return { css, page, hash };
}

// The offline copy: players, moves, pictures, sounds and fonts all sit inside the page as text.
function writeOneFile(js, { css, page }) {
  const dir = path.join(assets, 'a');
  const base64 = file => fs.readFileSync(path.join(dir, file)).toString('base64');
  const files = Object.fromEntries(
    fs
      .readdirSync(dir)
      .filter(file => !file.endsWith('.woff2'))
      .map(file => [file, base64(file)]),
  );
  const fonts = css.replace(
    /url\("?a\/([^)"]+)"?\)/g,
    (_, file) => `url(data:font/woff2;base64,${base64(file)})`,
  );
  fs.writeFileSync(
    oneFile,
    page
      .replace(/<!--SITE-->[\s\S]*?<!--\/SITE-->\n?/g, '')
      .replace('href="credits.txt"', 'href="https://hiteshdua.com/games/free-kick/credits.txt"')
      .replace('/*CSS*/', () => fonts)
      .replace(
        '<!--JS-->',
        () =>
          `<script>window.__EMB=${JSON.stringify(files)}</script><script>${js.replace(/<\/script/g, '<\\/script')}</script>`,
      ),
  );
}

if (serving) {
  const page = path.join(src, 'index.html');
  const styles = path.join(src, 'style.css');
  let last;
  const rebuild = {
    name: 'rebuild',
    setup(build) {
      build.onLoad({ filter: /game\.js$/ }, ({ path: file }) => ({
        contents: read(file),
        watchFiles: [page, styles],
      }));
      build.onEnd(({ outputFiles }) => {
        if (!outputFiles?.length) return; // a mistake in the code, and esbuild has already said where
        const js = outputFiles[0].text;
        const now = js + read(page) + read(styles);
        if (now === last) return; // esbuild also looks for changes when somebody opens the page
        last = now;
        writeSite(js);
        console.log(new Date().toLocaleTimeString(), 'built');
      });
    },
  };
  const outfile = path.join(site, 'game.js');
  const context = await esbuild.context({ ...bundle, outfile, plugins: [glsl, rebuild] });
  await context.rebuild();
  await context.watch();
  const { port } = await context.serve({ servedir: site, port: 8000 });
  console.log(`Play it at http://localhost:${port}`);
} else {
  const js = (await esbuild.build(bundle)).outputFiles[0].text;
  const built = writeSite(js);
  writeOneFile(js, built);
  const size = file => (fs.statSync(file).size / 1024).toFixed(0) + ' KB';
  console.log(
    `dist/site/                        game.js ${size(path.join(site, 'game.js'))}, version ${built.hash}`,
  );
  console.log(`dist/12 Words One Free Kick.html  ${size(oneFile)}`);
}
