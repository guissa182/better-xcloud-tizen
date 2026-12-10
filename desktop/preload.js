// Roda antes dos scripts da página, como o TizenBrew (que injeta ao criar o contexto).
// Ordem: 1) ambiente Tizen falso + controle remoto  2) dist/better-xcloud-tizen.js
const { webFrame, contextBridge, ipcRenderer } = require('electron');

// Perfil da TV vindo do processo principal (profiles.js).
const profileArg = process.argv.find((a) => a.startsWith('--bx-profile='));
const PROFILE = JSON.parse(Buffer.from(profileArg.slice(13), 'base64').toString('utf8'));

// Ponte para o painel F3 trocar o perfil da TV.
contextBridge.exposeInMainWorld('bxDesktopHost', {
    profiles: () => ipcRenderer.invoke('bx:profiles'),
    setProfile: (id) => ipcRenderer.invoke('bx:set-profile', String(id)),
});
const fs = require('node:fs');
const path = require('node:path');

const TIZEN_ENV = String.raw`(function () {
if (window.__bxTizenEnv) return;
window.__bxTizenEnv = true;
var P = window.__bxProfile;

// --- APIs do Tizen / Samsung ---
// O cliente de TV do xbox.com consulta tizen.systeminfo, tizen.application e
// webapis.productinfo (getSmartTVServerVersion, getLicensedVendor, getModelCode...).
var KEYS = {
    MediaPlayPause: 10252, MediaPlay: 415, MediaPause: 19, MediaStop: 413,
    MediaRewind: 412, MediaFastForward: 417, ColorF0Red: 403, ColorF1Green: 404,
    ColorF2Yellow: 405, ColorF3Blue: 406, Back: 10009, Exit: 10182, Info: 457,
    ChannelUp: 427, ChannelDown: 428, VolumeUp: 447, VolumeDown: 448, VolumeMute: 449
};
var registered = {};
function keyObj(n) { return { name: n, code: KEYS[n] }; }
if (P.hasTizen) window.tizen = {
    tvinputdevice: {
        getSupportedKeys: function () { return Object.keys(KEYS).map(keyObj); },
        getKey: function (n) { return KEYS[n] ? keyObj(n) : null; },
        registerKey: function (n) { registered[n] = true; },
        unregisterKey: function (n) { delete registered[n]; },
        registerKeyBatch: function (l, ok) { l.forEach(function (n) { registered[n] = true; }); ok && ok(); },
        unregisterKeyBatch: function (l, ok) { l.forEach(function (n) { delete registered[n]; }); ok && ok(); }
    },
    application: {
        getCurrentApplication: function () {
            return {
                appInfo: { id: 'xvvl3S1bvH.TizenBrewStandalone', name: 'TizenBrew', version: '1.0.0' },
                exit: function () { window.close(); },
                hide: function () {}
            };
        }
    },
    systeminfo: {
        getCapability: function (k) {
            if (/screen\.width/.test(k)) return P.screen[0];
            if (/screen\.height/.test(k)) return P.screen[1];
            if (/platform\.version/.test(k)) return P.tizenVersion;
            return null;
        },
        getPropertyValue: function (p, ok) {
            if (p === 'DISPLAY') ok({ resolutionWidth: P.screen[0], resolutionHeight: P.screen[1], dotsPerInchWidth: 0 });
            else if (p === 'BUILD') ok({ model: P.modelFull, manufacturer: 'Samsung Electronics', buildVersion: P.firmware });
        }
    }
};
if (P.hasWebapis) window.webapis = {
    productinfo: {
        getModel: function () { return P.modelFull; },
        getRealModel: function () { return P.model; },
        getFirmware: function () { return P.firmware; },
        getVersion: function () { return P.infolink; },
        getSmartTVServerVersion: function () { return P.infolink; },
        getLicensedVendor: function () { return 'Samsung'; },
        getModelCode: function () { return P.modelCode; },
        getDuid: function () { return 'BXTIZENDESKTOP000'; },
        getSmartTVServerType: function () { return 0; },
        isUdPanelSupported: function () { return P.udPanel; },
        is8KPanelSupported: function () { return false; },
        isUHDAModel: function () { return false; }
    },
    avinfo: { isHdrTvSupport: function () { return true; } }
};
// O navegador da TV não expõe User-Agent Client Hints.
try { Object.defineProperty(Navigator.prototype, 'userAgentData', { get: function () { return undefined; }, configurable: true }); } catch (e) {}
try { Object.defineProperty(Navigator.prototype, 'platform', { get: function () { return P.platform; }, configurable: true }); } catch (e) {}

// Clone da TV: idiomas, tela e densidade de pixels iguais aos da TV.
if (P.languages) {
    try { Object.defineProperty(Navigator.prototype, 'languages', { get: function () { return P.languages.slice(); }, configurable: true }); } catch (e) {}
    try { Object.defineProperty(Navigator.prototype, 'language', { get: function () { return P.languages[0]; }, configurable: true }); } catch (e) {}
}
['width', 'availWidth'].forEach(function (k) { try { Object.defineProperty(Screen.prototype, k, { get: function () { return P.screen[0]; }, configurable: true }); } catch (e) {} });
['height', 'availHeight'].forEach(function (k) { try { Object.defineProperty(Screen.prototype, k, { get: function () { return P.screen[1]; }, configurable: true }); } catch (e) {} });
if (P.dpr) { try { Object.defineProperty(window, 'devicePixelRatio', { get: function () { return P.dpr; }, configurable: true }); } catch (e) {} }

// Clone da TV: responde ao mediaCapabilities como a TV respondeu (o site usa isso p/ liberar 1440p).
if (P.decoding && navigator.mediaCapabilities) {
    var nativeDecInfo = MediaCapabilities.prototype.decodingInfo;
    MediaCapabilities.prototype.decodingInfo = function (cfg) {
        var v = cfg && cfg.video, key = null;
        if (v) {
            var codec = /265|hevc/i.test(v.contentType) ? 'h265' : /264/i.test(v.contentType) ? 'h264' : null;
            if (codec) key = codec + '_' + v.height + 'p' + (v.framerate >= 50 ? '60' : '30');
        }
        var r = key && P.decoding[key];
        if (!r) return nativeDecInfo.apply(this, arguments);
        return Promise.resolve({ supported: r.indexOf('sup') === 0, smooth: r.indexOf('smooth') !== -1, powerEfficient: r.indexOf('smooth') !== -1, configuration: cfg });
    };
}

// --- Controle remoto: teclado do PC -> códigos de tecla do Tizen ---
//   Backspace (fora de campos de texto) = Voltar   F1 = Vermelho   F2 = Verde
//   F3 = Amarelo   F4 = Azul   Setas/Enter já têm o mesmo código na TV.
var MAP = { F1: 'ColorF0Red', F2: 'ColorF1Green', F3: 'ColorF2Yellow', F4: 'ColorF3Blue', Backspace: 'Back' };
function editable(el) {
    if (!el) return false;
    if (el.isContentEditable) return true;
    var t = el.tagName;
    return t === 'TEXTAREA' || (t === 'INPUT' && !/^(button|checkbox|radio|range|submit|reset|file|color|image)$/i.test(el.type));
}
function fire(type, name, src) {
    var ev = new KeyboardEvent(type, { key: name, bubbles: true, cancelable: true, composed: true });
    var code = KEYS[name];
    Object.defineProperty(ev, 'keyCode', { get: function () { return code; } });
    Object.defineProperty(ev, 'which', { get: function () { return code; } });
    (src && src.isConnected ? src : document.activeElement || document.body || document).dispatchEvent(ev);
}
['keydown', 'keyup'].forEach(function (type) {
    window.addEventListener(type, function (e) {
        if (!e.isTrusted) return;
        var name = MAP[e.key];
        if (!name) return;
        if (e.key === 'Backspace' && editable(e.target)) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        fire(type, name, e.target);
    }, true);
});

// Aviso rápido com os atalhos, como uma notificação da TV.
function toast() {
    if (window.top !== window || !document.body || document.getElementById('bx-tizen-toast')) return;
    var d = document.createElement('div');
    d.id = 'bx-tizen-toast';
    d.textContent = 'Modo TV Samsung (' + P.label + ')  ·  F3: Melhorias  ·  Backspace: Voltar  ·  F1: Vermelho  ·  F2: Verde  ·  F11: Tela cheia';
    d.style.cssText = 'position:fixed;left:50%;bottom:48px;transform:translateX(-50%);z-index:2147483647;' +
        'background:rgba(20,20,20,.92);color:#fff;font:500 22px/1.4 sans-serif;padding:16px 32px;border-radius:12px;' +
        'box-shadow:0 8px 32px rgba(0,0,0,.5);pointer-events:none;transition:opacity .6s';
    document.body.appendChild(d);
    setTimeout(function () { d.style.opacity = '0'; }, 6000);
    setTimeout(function () { d.remove(); }, 7000);
}
if (document.body) toast(); else document.addEventListener('DOMContentLoaded', toast);
})();`;

const enhancements = fs.readFileSync(path.join(__dirname, 'enhancements.js'), 'utf8');

let bundle = '';
try {
    bundle = fs.readFileSync(path.join(__dirname, '..', 'dist', 'better-xcloud-tizen.js'), 'utf8');
} catch (e) {
    console.error('[BxTizenDesktop] dist/better-xcloud-tizen.js não encontrado. Rode "npm run build" na raiz.');
}

// executeJavaScript roda no mundo principal ignorando a CSP do xbox.com (que bloqueia eval),
// assim como o Runtime.evaluate usado pelo TizenBrew.
webFrame.executeJavaScript('window.__bxProfile=' + JSON.stringify(PROFILE) + ';' + TIZEN_ENV + '\n;' + enhancements + '\n;' + bundle).catch((e) => {
    console.error('[BxTizenDesktop] falha ao injetar', e);
});
