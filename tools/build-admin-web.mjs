// Bundles the local-only admin console. Run with: npm run admin:build
import { build } from 'esbuild';
import { copyFile, mkdir, readdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const sourceDir = path.join(root, 'admin-web', 'src');
const distDir = path.join(root, 'admin-web', 'dist');
const assetsDir = path.join(distDir, 'assets');
const fontsDir = path.join(assetsDir, 'fonts');
const appFontsDir = path.join(root, 'app', 'src', 'main', 'assets', 'fonts');

await rm(distDir, { recursive: true, force: true });
await mkdir(fontsDir, { recursive: true });

await build({
    entryPoints: [path.join(sourceDir, 'app.js')],
    outfile: path.join(assetsDir, 'app.js'),
    bundle: true,
    format: 'esm',
    platform: 'browser',
    target: 'es2020',
    minify: false,
    sourcemap: false,
    legalComments: 'eof'
});

await Promise.all([
    copyFile(path.join(sourceDir, 'index.html'), path.join(distDir, 'index.html')),
    copyFile(path.join(sourceDir, 'styles.css'), path.join(assetsDir, 'styles.css'))
]);

const fontFiles = (await readdir(appFontsDir)).filter((file) => file.endsWith('.woff2'));
await Promise.all(fontFiles.map((file) => copyFile(path.join(appFontsDir, file), path.join(fontsDir, file))));

console.log('Admin console built at ' + path.relative(root, distDir));
console.log('Start it with: npm run admin:start');
