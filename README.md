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

### A TV continua com o módulo antigo?
O serviço do TizenBrew guarda o módulo **em memória** (pelo nome) e só baixa de novo quando
o serviço reinicia. Desligar pelo controle não basta: segure o **Power** até a TV reiniciar
(aparece o logo da Samsung). Para conferir qual build está rodando, aperte **Azul**: o rodapé
do painel mostra `Módulo <versão> (<data do build>)`. Se o Azul abrir direto a tela de
diagnóstico, é o módulo antigo.

Se o reinício não resolver, adicione o módulo com outro nome, que tem cache próprio:
`guissa182/better-xcloud-tizen@main` (ou `@<hash do commit>`).

## "Não há suporte para streaming nesse dispositivo"
O cliente de TV do `play.xbox.com` só libera o stream se reconhecer a TV: exige
`window.tizen` (que não existe nas páginas abertas pelo TizenBrew) ou o cookie
`px_TVMode=true`, o "modo TV" do próprio site. O módulo liga esse cookie e recarrega a
página uma única vez. O rodapé do painel (Azul) mostra `Modo TV: cookie` quando está ativo.

Projeto não oficial, sem vínculo com Microsoft, Xbox ou Samsung.

## Versão para PC (simulando a TV)
A pasta [`desktop/`](desktop/) tem um app Electron que abre o xbox.com como se fosse a TV:
user-agent do navegador Tizen, `tizen`/`webapis` simulados nos perfis genéricos (modelo QN55Q60 do ano do perfil),
viewport 1920×1080 escalada para a janela e o mesmo `dist/better-xcloud-tizen.js`
injetado no início do documento, como o TizenBrew faz.

```
cd desktop
npm install
npm start
```

| Teclado    | Controle remoto       |
|------------|-----------------------|
| Backspace  | Voltar (10009)¹       |
| F1         | Vermelho (403)        |
| F2         | Verde (404)           |
| F3 / F4    | Amarelo / Azul        |
| F11        | Tela cheia            |
| F5         | Recarregar            |
| F12        | DevTools              |

¹ Dentro de campos de texto o Backspace continua apagando normalmente.
Os dados de login ficam numa sessão separada (`persist:tizen`), assim a sessão
do seu navegador não é afetada.

### Perfis de TV (versão do Tizen)
| Perfil | Ano | Situação |
|---|---|---|
| 6.5 | 2022 | xbox.com mostra "Atualização necessária" |
| 7.0 | 2023 | xbox.com mostra "Atualização necessária" |
| **8.0** | 2024 | **estável, padrão** |
| 9.0 | 2025 | funciona (experimental) |
| 10.0 | 2026 | funciona (experimental, user-agent estimado) |
| tv | — | **clone da sua TV**, lido de `desktop/minha-tv.json` |

O perfil `tv` usa os dados da tela de diagnóstico da TV (botão **Azul** no módulo do
TizenBrew); veja `desktop/minha-tv.exemplo.json`. O `minha-tv.json` não vai para o git.

Troque no painel F3 (item "Perfil da TV", Enter aplica e a janela reabre) ou force pela
linha de comando: `npm run start:tizen9`, `npm run start:tizen10`, `npx electron . --tizen=8.0`.
A escolha do painel fica salva; a linha de comando vale só naquela execução.

### Melhorias no PC (F3 / botão Amarelo)
O Better xCloud ainda não roda no cliente novo (`play.xbox.com`), então o app desktop
traz suas próprias melhorias em [`desktop/enhancements.js`](desktop/enhancements.js):

- **Flags do próprio site** (aplicadas na configuração que vem no HTML): seletor de
  resolução com 1440p e modos HQ, HEVC opcional, sem o "SDP hack" que força H.264 Main
  nas TVs Tizen, overlay de estatísticas e sem vídeo de abertura.
- **Codec**: prefere H.264 High profile na negociação WebRTC.
- **Imagem (GPU)**: nitidez (CAS em WebGL), saturação, contraste e brilho.

Itens marcados com ↻ valem depois de recarregar (F5). Os ajustes ficam salvos no
`localStorage` (`bxDesktop.settings`).
