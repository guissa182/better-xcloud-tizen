// Ajustes para rodar o Better xCloud dentro do TizenBrew.
// O TizenBrew injeta o script via Runtime.evaluate em TODO contexto de execução
// criado (inclusive iframes), então só seguimos no frame principal do xbox.com/play.
if (window.top !== window || location.hostname !== 'www.xbox.com' || !/\/play/.test(location.pathname)) {
    throw new Error('[BxTizen] fora do xbox.com/play, ignorando');
}
if (window.__bxTizenLoaded) {
    throw new Error('[BxTizen] já carregado');
}
window.__bxTizenLoaded = true;

// Tecla Voltar do controle remoto Samsung (keyCode 10009): volta uma página.
window.addEventListener('keydown', function (e) {
    if (e.keyCode === 10009) {
        e.preventDefault();
        history.back();
    }
}, true);

console.log('[BxTizen] carregando Better xCloud');
