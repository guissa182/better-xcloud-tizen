# Better xCloud para TVs Samsung (TizenBrew)

Módulo [TizenBrew](https://github.com/reisxd/TizenBrew) que abre o `xbox.com/play`
com o [Better xCloud](https://github.com/redphx/better-xcloud) (MIT, por redphx) injetado.

## Instalar na TV
TizenBrew → **Add GitHub Module** → `guissa182/better-xcloud-tizen`

## Por que não usar `redphx/bx`?
Aquele módulo usa `evaluateScriptOnDocumentStart: true`. No TizenBrew atual o serviço
responde ao `LaunchModule` com o nome curto (`bx`), mas a interface procura pelo nome
completo (`gh/redphx/bx`) e o clique não faz nada. Este módulo não usa essa opção:
a interface navega direto e o script é injetado quando o contexto da página é criado.

## Atualizar o Better xCloud
```
node scripts/build.mjs          # última versão
node scripts/build.mjs 6.7.13   # versão específica
```
Depois faça commit/push de `dist/`. O jsDelivr pode levar até ~12h para atualizar o cache
(ou use `https://purge.jsdelivr.net/gh/guissa182/better-xcloud-tizen/dist/better-xcloud-tizen.js`).

Projeto não oficial, sem vínculo com Microsoft, Xbox ou Samsung.
