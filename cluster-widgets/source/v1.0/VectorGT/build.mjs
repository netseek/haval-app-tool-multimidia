import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderSharedRuntimeScript } from '../G20/scripts/shared-runtime.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
const read = file => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
fs.writeFileSync(path.join(root, 'src/shared-runtime.js'), renderSharedRuntimeScript(root));
const font = fs.readFileSync(path.resolve(root, '../../../../app/src/main/res/font/ibm_plex_sans_regular.ttf'));
const html = read('index.html')
    .replace(/<script src="[^"]+g20-demo\.js" defer><\/script>/, '')
    .replace(/<link rel="stylesheet" href="\.\/([^"]+)">/g, (_, file) => `<style>\n${read(file)}\n</style>`)
    .replace('../../../../../app/src/main/res/font/ibm_plex_sans_regular.ttf', 'data:font/ttf;base64,' + font.toString('base64'))
    .replace(/<script src="\.\/([^"]+)" defer><\/script>/g, (_, file) => `<script>\n${read(file)}\n</script>`);
if (/g20-demo|\b(?:src|href)=["']\.\/|url\(["']?(?:https?:|\.\.)/.test(html)) throw Error('External resource or demo in package');
const output = path.resolve(root, '../../../Themes/v1.0/VectorGT');
for (const dir of [path.join(root, 'dist'), output]) {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'app.html'), html);
}
for (const file of ['theme.xml', 'thumbnail.png']) fs.copyFileSync(path.join(root, file), path.join(output, file));
console.log('VectorGT', Buffer.byteLength(html), 'bytes');
