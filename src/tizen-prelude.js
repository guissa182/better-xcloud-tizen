// Ajustes para rodar o Better xCloud dentro do TizenBrew.
// O TizenBrew injeta o script via Runtime.evaluate em TODO contexto de execução
// criado (inclusive iframes), então só seguimos no frame principal do xbox.com.
if (window.top !== window || location.hostname !== 'www.xbox.com') {
    throw new Error('[BxTizen] fora do xbox.com, ignorando');
}
if (window.__bxTizenLoaded) {
    throw new Error('[BxTizen] já carregado');
}
window.__bxTizenLoaded = true;

// Teclas do controle remoto Samsung (registradas via "keys" no package.json).
// Ficam ativas em qualquer página do xbox.com, mesmo se o Better xCloud quebrar.
//   Voltar   (10009): volta uma página
//   Vermelho (403):   apaga as configurações do Better xCloud e recarrega
//   Verde    (404):   apaga TODOS os dados do xbox.com (precisa logar de novo) e recarrega
window.addEventListener('keydown', function (e) {
    var code = e.keyCode;
    if (code === 10009) {
        e.preventDefault();
        history.back();
    } else if (code === 403) {
        e.preventDefault();
        Object.keys(localStorage).forEach(function (k) {
            if (k.indexOf('BetterXcloud') === 0) localStorage.removeItem(k);
        });
        alert('Better xCloud: configurações restauradas. Recarregando...');
        location.href = 'https://www.xbox.com/pt-BR/play';
    } else if (code === 404) {
        e.preventDefault();
        try { localStorage.clear(); } catch (err) {}
        try { sessionStorage.clear(); } catch (err) {}
        try {
            indexedDB.databases && indexedDB.databases().then(function (dbs) {
                dbs.forEach(function (db) { indexedDB.deleteDatabase(db.name); });
            });
        } catch (err) {}
        alert('Todos os dados do xbox.com foram apagados. Faça login novamente.');
        location.href = 'https://www.xbox.com/pt-BR/play';
    }
}, true);

// O Better xCloud só roda nas páginas /play (mesmo @match do userscript).
if (!/\/play/.test(location.pathname)) {
    throw new Error('[BxTizen] fora do /play, Better xCloud não carregado');
}

console.log('[BxTizen] carregando Better xCloud');
