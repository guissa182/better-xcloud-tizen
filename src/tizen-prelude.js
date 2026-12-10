// Ajustes para rodar o Better xCloud dentro do TizenBrew.
// O TizenBrew injeta o script via Runtime.evaluate em TODO contexto de execução
// criado (inclusive iframes), então só seguimos no frame principal do xbox.com.
// O xbox.com agora redireciona /play para play.xbox.com (cliente novo, com versão própria
// para TV): os atalhos do controle remoto valem nos dois domínios.
var bxHost = location.hostname;
if (window.top !== window || (bxHost !== 'www.xbox.com' && bxHost !== 'play.xbox.com')) {
    throw new Error('[BxTizen] fora do xbox.com, ignorando');
}
if (window.__bxTizenLoaded) {
    throw new Error('[BxTizen] já carregado');
}
window.__bxTizenLoaded = true;

// "Não há suporte para streaming nesse dispositivo": o cliente de TV do play.xbox.com só
// libera o stream se reconhecer a TV, e para isso exige window.tizen (que não existe nas
// páginas abertas pelo TizenBrew) ou o cookie px_TVMode, o "modo TV" do próprio site.
// Ligamos o cookie. O site o lê uma única vez ao iniciar, então na primeira vez a página
// é recarregada (uma vez só; depois o cookie já está lá desde o começo).
var bxTvMode = typeof tizen !== 'undefined' ? 'tizen' : 'não';
if (bxHost === 'play.xbox.com' && typeof tizen === 'undefined') {
    var bxTvModeRe = /(?:^|;\s*)px_TVMode=true(?:;|$)/;
    var bxHadTvMode = bxTvModeRe.test(document.cookie);
    try { document.cookie = 'px_TVMode=true; path=/; max-age=31536000; secure; samesite=lax'; } catch (err) {}
    if (bxTvModeRe.test(document.cookie)) bxTvMode = 'cookie';
    if (!bxHadTvMode && bxTvMode === 'cookie') {
        var bxLastReload = 0;
        try { bxLastReload = parseInt(sessionStorage.getItem('bxTizen.tvModeReload'), 10) || 0; } catch (err) {}
        if (Date.now() - bxLastReload > 15000) { // trava contra laço de recarga
            try { sessionStorage.setItem('bxTizen.tvModeReload', String(Date.now())); } catch (err) {}
            location.reload();
            throw new Error('[BxTizen] modo TV ligado, recarregando');
        }
    }
}
window.__bxTizenTvMode = bxTvMode;

// Tela de diagnóstico (botão Azul): mostra os dados reais da TV para criar um clone
// exato dela no app de PC (desktop/). Tire uma foto da tela e envie.
function bxTizenInfo() {
    var old = document.getElementById('bx-tizen-info');
    if (old) { old.remove(); return; }
    var info = {
        modulo: typeof BX_TIZEN_BUILD !== 'undefined' ? BX_TIZEN_BUILD : 'dev',
        modoTV: bxTvMode,
        ua: navigator.userAgent,
        platform: navigator.platform,
        languages: (navigator.languages || []).join(','),
        uaData: !!navigator.userAgentData,
        screen: screen.width + 'x' + screen.height + '@' + window.devicePixelRatio,
        viewport: innerWidth + 'x' + innerHeight,
        tizen: typeof tizen !== 'undefined',
        webapis: typeof webapis !== 'undefined',
        host: location.href
    };
    function safe(fn) { try { var v = fn(); return v === undefined ? null : v; } catch (e) { return 'ERR'; } }
    var pending = [];
    if (info.webapis && webapis.productinfo) {
        var pi = webapis.productinfo;
        ['getModel', 'getRealModel', 'getModelCode', 'getFirmware', 'getVersion', 'getSmartTVServerVersion',
         'getSmartTVServerType', 'getLicensedVendor', 'isUdPanelSupported', 'is8KPanelSupported', 'isUHDAModel']
            .forEach(function (f) { info['pi.' + f] = typeof pi[f] === 'function' ? safe(function () { return pi[f](); }) : 'n/a'; });
    }
    if (info.tizen) {
        info['tizen.platform'] = safe(function () { return tizen.systeminfo.getCapability('http://tizen.org/feature/platform.version'); });
        info['tizen.app'] = safe(function () { var a = tizen.application.getCurrentApplication().appInfo; return a.id + ' v' + a.version; });
        ['BUILD', 'DISPLAY'].forEach(function (p) {
            pending.push(new Promise(function (res) {
                try {
                    tizen.systeminfo.getPropertyValue(p, function (v) {
                        info['tizen.' + p] = p === 'BUILD'
                            ? v.model + ' / ' + v.manufacturer + ' / ' + v.buildVersion
                            : v.resolutionWidth + 'x' + v.resolutionHeight;
                        res();
                    }, function () { info['tizen.' + p] = 'ERR'; res(); });
                } catch (e) { info['tizen.' + p] = 'ERR'; res(); }
                setTimeout(res, 2000);
            }));
        });
    }
    if (navigator.mediaCapabilities) {
        [['h264_1080p60', 'video/H264;profile-level-id=4d0028', 1920, 1080],
         ['h264_1440p60', 'video/H264;profile-level-id=4d0033', 2560, 1440],
         ['h265_2160p60', 'video/H265', 3840, 2160]].forEach(function (c) {
            pending.push(navigator.mediaCapabilities.decodingInfo({
                type: 'webrtc', video: { contentType: c[1], width: c[2], height: c[3], framerate: 60, bitrate: 3e7 }
            }).then(function (r) { info['dec.' + c[0]] = (r.supported ? 'sup' : 'no') + (r.smooth ? '+smooth' : ''); },
                function () { info['dec.' + c[0]] = 'ERR'; }));
        });
    }
    Promise.all(pending).then(function () {
        var box = document.createElement('div');
        box.id = 'bx-tizen-info';
        box.style.cssText = 'position:fixed;inset:40px;z-index:2147483647;background:#111;color:#fff;' +
            'font:22px/1.45 monospace;padding:32px;border:3px solid #107c10;border-radius:12px;overflow:auto;white-space:pre-wrap;word-break:break-all';
        var lines = ['Diagnóstico da TV  (Azul ou Voltar fecha) — tire uma foto desta tela', ''];
        Object.keys(info).forEach(function (k) { lines.push(k + ': ' + info[k]); });
        box.textContent = lines.join('\n');
        document.body.appendChild(box);
        console.log('[BxTizen] info', JSON.stringify(info));
    });
}

window.__bxTizenShowInfo = bxTizenInfo;

// Teclas do controle remoto Samsung (registradas via "keys" no package.json).
// Ficam ativas em qualquer página do xbox.com, mesmo se o Better xCloud quebrar.
//   Voltar   (10009): volta uma página (só no www.xbox.com; o play.xbox.com trata sozinho)
//   Vermelho (403):   apaga as configurações do Better xCloud e recarrega
//   Verde    (404):   apaga TODOS os dados do xbox.com (precisa logar de novo) e recarrega
//   Azul     (406):   abre/fecha o painel de melhorias de stream (tem o diagnóstico dentro)
window.addEventListener('keydown', function (e) {
    var code = e.keyCode;
    if (code === 10009) {
        var infoBox = document.getElementById('bx-tizen-info');
        if (infoBox) {
            e.preventDefault(); e.stopImmediatePropagation(); infoBox.remove();
        } else if (bxHost === 'www.xbox.com') {
            e.preventDefault();
            history.back();
        }
    } else if (code === 406) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (window.__bxTvOpenPanel) window.__bxTvOpenPanel(); else bxTizenInfo();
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

// Melhorias leves de stream (src/tv-enhancements.js): valem no cliente novo e no antigo.
try { if (window.__bxTvEnhance) window.__bxTvEnhance(); } catch (err) {}

// O Better xCloud só roda no site antigo, nas páginas /play (mesmo @match do userscript).
if (bxHost !== 'www.xbox.com' || !/\/play/.test(location.pathname)) {
    throw new Error('[BxTizen] fora do www.xbox.com/play, Better xCloud não carregado');
}

console.log('[BxTizen] carregando Better xCloud');
