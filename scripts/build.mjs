// Gera dist/better-xcloud-tizen.js = prelude Tizen + userscript oficial do Better xCloud.
// Uso: node scripts/build.mjs [versão]   (ex.: 6.7.13; padrão: latest)
import { readFile, writeFile, mkdir } from 'node:fs/promises';

const version = process.argv[2];
const url = version
    ? `https://github.com/redphx/better-xcloud/releases/download/v${version}/better-xcloud.user.js`
    : 'https://github.com/redphx/better-xcloud/releases/latest/download/better-xcloud.user.js';

const res = await fetch(url);
if (!res.ok) throw new Error(`Falha ao baixar ${url}: ${res.status}`);
const userscript = await res.text();
const bxVersion = (userscript.match(/@version\s+(\S+)/) || [])[1] || 'desconhecida';

const prelude = await readFile(new URL('../src/tizen-prelude.js', import.meta.url), 'utf8');
// Melhorias leves para o cliente novo (play.xbox.com); define window.__bxTvEnhance,
// que o prelude chama. Vem antes do prelude para as teclas do painel terem prioridade.
const tvEnhancements = await readFile(new URL('../src/tv-enhancements.js', import.meta.url), 'utf8');

// Tudo dentro de uma IIFE com try/catch: o "throw" do prelude só interrompe a injeção
// nos contextos errados, sem gerar erro na página.
const out = `/* Better xCloud ${bxVersion} (c) redphx, MIT - https://github.com/redphx/better-xcloud
 * Empacotado para TizenBrew. */
(function () {
try {
${tvEnhancements}
${prelude}
} catch (e) { return; }
${userscript}
})();
`;

await mkdir(new URL('../dist/', import.meta.url), { recursive: true });
await writeFile(new URL('../dist/better-xcloud-tizen.js', import.meta.url), out);
console.log(`OK: dist/better-xcloud-tizen.js (Better xCloud ${bxVersion}, ${out.length} bytes)`);
