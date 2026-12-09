// Melhorias estilo Better xCloud para o cliente novo (play.xbox.com), rodando no PC.
// Injetado no início do documento, no mundo da página, junto com o ambiente Tizen.
//
// 1) Flags do próprio site (configuração renderizada no servidor): 1440p/HQ, HEVC,
//    perfil H.264 completo, overlay de estatísticas, sem vídeo de abertura.
// 2) WebRTC: prefere H.264 High profile.
// 3) Vídeo: nitidez (AMD CAS em WebGL, na GPU), saturação, contraste e brilho.
// 4) Painel de configurações: F3 (botão Amarelo do controle remoto).
(function () {
if (window.__bxDesktopEnh || window.top !== window) return;
window.__bxDesktopEnh = true;

var STORE_KEY = 'bxDesktop.settings';
var DEFAULTS = {
    resolution: '1440',   // site | 720 | 720HQ | 1080 | 1080HQ | 1440
    hevc: false,
    h264: 'high',         // high | auto
    sharpness: 3,         // 0..10
    saturation: 100,      // %
    contrast: 100,
    brightness: 100,
    stats: true,
    skipSplash: true
};
var S = (function () {
    var s = {};
    try { s = JSON.parse(localStorage.getItem(STORE_KEY)) || {}; } catch (e) {}
    for (var k in DEFAULTS) if (!(k in s)) s[k] = DEFAULTS[k];
    return s;
})();
function save() { try { localStorage.setItem(STORE_KEY, JSON.stringify(S)); } catch (e) {} }
function log() { var a = ['[BxDesktop]'].concat([].slice.call(arguments)); console.log.apply(console, a); }

// ---------------------------------------------------------------- 1) flags
function overrides() {
    var o = {
        'streaming.settings.userRequestedResolution.isEnabled': true,
        'streaming.settings.userRequestedResolution.enableHQResolutions': true,
        'streaming.session.video.enableHevc': !!S.hevc,
        'streaming.session.video.enableTizenH264MainSdpHack': false,
        'streaming.session.video.enableDebugStatsOverlay': !!S.stats,
        'streaming.session.provisioning.enableXboxSplashVideo': !S.skipSplash,
        'streaming.gate.showWifiWarnings': false
    };
    if (S.resolution !== 'site') {
        o['streaming.settings.userRequestedResolution.autoResolutionAlias.xGPU'] = S.resolution;
        o['streaming.settings.userRequestedResolution.autoResolutionAlias.nonXGPU'] =
            S.resolution === '1440' ? '1080HQ' : S.resolution;
    }
    return o;
}
// Procura o mapa { "streaming.x": { value, variant }, ... } e aplica os overrides.
function patchConfig(root) {
    var hit = false, seen = 0;
    (function walk(o, depth) {
        if (!o || typeof o !== 'object' || depth > 14 || ++seen > 200000) return;
        var keys = Object.keys(o);
        for (var i = 0; i < keys.length; i++) {
            var k = keys[i];
            if (k.indexOf('streaming.') === 0 && o[k] && typeof o[k] === 'object' && 'value' in o[k]) {
                var ov = overrides();
                for (var name in ov) o[name] = { value: ov[name], variant: 'bx-desktop' };
                hit = true;
                return;
            }
        }
        for (var j = 0; j < keys.length; j++) walk(o[keys[j]], depth + 1);
    })(root, 0);
    return hit;
}
var nativeParse = JSON.parse;
JSON.parse = function (text) {
    var r = nativeParse.apply(this, arguments);
    if (typeof text === 'string' && text.length > 200 && text.indexOf('"streaming.') !== -1 &&
        text.indexOf('"variant"') !== -1) {
        try { if (patchConfig(r)) log('flags do site aplicadas', overrides()); } catch (e) {}
    }
    return r;
};
var nativeJson = Response.prototype.json;
Response.prototype.json = function () {
    return nativeJson.call(this).then(function (r) {
        try { if (r && typeof r === 'object' && patchConfig(r)) log('flags (fetch) aplicadas'); } catch (e) {}
        return r;
    });
};

// ---------------------------------------------------------------- 2) codec
function profileRank(c) {
    if (!/h264/i.test(c.mimeType)) return 3;
    var m = /profile-level-id=([0-9a-f]{2})/i.exec(c.sdpFmtpLine || '');
    var p = m ? m[1].toLowerCase() : '';
    return p === '64' ? 0 : p === '4d' ? 1 : 2; // High, Main, Baseline
}
function preferHigh(codecs) {
    var h264 = codecs.filter(function (c) { return /h264/i.test(c.mimeType); });
    if (!h264.length) return codecs;
    h264.sort(function (a, b) { return profileRank(a) - profileRank(b); });
    var others = codecs.filter(function (c) { return !/h264/i.test(c.mimeType); });
    // HEVC na frente só se ligado no painel; AV1/VP8/VP9/rtx/red/fec vão depois do H.264.
    var lead = S.hevc ? others.filter(function (c) { return /h265|hevc/i.test(c.mimeType); }) : [];
    var rest = others.filter(function (c) { return lead.indexOf(c) === -1; });
    return lead.concat(h264, rest);
}
if (window.RTCRtpTransceiver && RTCRtpTransceiver.prototype.setCodecPreferences) {
    var nativeSetPrefs = RTCRtpTransceiver.prototype.setCodecPreferences;
    RTCRtpTransceiver.prototype.setCodecPreferences = function (codecs) {
        if (S.h264 === 'high' && codecs && codecs.length) {
            try { codecs = preferHigh(codecs.slice()); } catch (e) {}
        }
        return nativeSetPrefs.call(this, codecs);
    };
}
if (window.RTCPeerConnection) {
    var nativeOffer = RTCPeerConnection.prototype.createOffer;
    RTCPeerConnection.prototype.createOffer = function () {
        if (S.h264 === 'high') {
            try {
                var caps = RTCRtpReceiver.getCapabilities('video');
                this.getTransceivers().forEach(function (t) {
                    if (t.receiver && t.receiver.track && t.receiver.track.kind === 'video' && caps) {
                        nativeSetPrefs.call(t, preferHigh(caps.codecs.slice()));
                    }
                });
                log('codec: H.264 High profile preferido');
            } catch (e) { log('codec: não foi possível reordenar', e); }
        }
        return nativeOffer.apply(this, arguments);
    };
}

// ---------------------------------------------------------------- 3) vídeo
var VS = 'attribute vec2 p;varying vec2 uv;void main(){uv=vec2(p.x*.5+.5,.5-p.y*.5);gl_Position=vec4(p,0.,1.);}';
// Contrast Adaptive Sharpening (AMD FidelityFX CAS, versão simplificada) + cor.
var FS = [
    'precision mediump float;varying vec2 uv;uniform sampler2D t;uniform vec2 px;',
    'uniform float sharp,sat,con,bri;',
    'void main(){',
    ' vec3 c=texture2D(t,uv).rgb;',
    ' if(sharp>0.){',
    '  vec3 n=texture2D(t,uv-vec2(0.,px.y)).rgb,s=texture2D(t,uv+vec2(0.,px.y)).rgb;',
    '  vec3 w=texture2D(t,uv-vec2(px.x,0.)).rgb,e=texture2D(t,uv+vec2(px.x,0.)).rgb;',
    '  vec3 mn=min(c,min(min(n,s),min(w,e))),mx=max(c,max(max(n,s),max(w,e)));',
    '  vec3 amp=sqrt(clamp(min(mn,1.-mx)/max(mx,1e-4),0.,1.));',
    '  vec3 wt=amp*(-1./mix(8.,5.,sharp));',
    '  c=clamp((c+(n+s+w+e)*wt)/(1.+4.*wt),0.,1.);',
    ' }',
    ' float l=dot(c,vec3(.2126,.7152,.0722));',
    ' c=mix(vec3(l),c,sat);',
    ' c=(c-.5)*con+.5;',
    ' c*=bri;',
    ' gl_FragColor=vec4(clamp(c,0.,1.),1.);',
    '}'
].join('\n');

var R = null; // renderer ativo
function filtersActive() {
    return S.sharpness > 0 || S.saturation !== 100 || S.contrast !== 100 || S.brightness !== 100;
}
function attach(video) {
    if (R && R.video === video) return;
    detach();
    if (!filtersActive()) return;
    var canvas = document.createElement('canvas');
    canvas.id = 'bx-desktop-canvas';
    var gl = canvas.getContext('webgl', { alpha: false, antialias: false, desynchronized: true, powerPreference: 'high-performance' });
    if (!gl) { log('WebGL indisponível'); return; }
    function sh(type, src) {
        var s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
        return s;
    }
    var prog = gl.createProgram();
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(prog); gl.useProgram(prog);
    var buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    var loc = gl.getAttribLocation(prog, 'p');
    gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    var tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T].forEach(function (p) { gl.texParameteri(gl.TEXTURE_2D, p, gl.CLAMP_TO_EDGE); });
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    var u = {};
    ['px', 'sharp', 'sat', 'con', 'bri'].forEach(function (n) { u[n] = gl.getUniformLocation(prog, n); });

    canvas.style.cssText = 'position:absolute;pointer-events:none;object-fit:contain;background:#000;';
    video.insertAdjacentElement('afterend', canvas);
    function place() {
        canvas.style.left = video.offsetLeft + 'px';
        canvas.style.top = video.offsetTop + 'px';
        canvas.style.width = video.offsetWidth + 'px';
        canvas.style.height = video.offsetHeight + 'px';
        canvas.style.zIndex = getComputedStyle(video).zIndex;
    }
    place();
    var ro = new ResizeObserver(place); ro.observe(video);
    video.style.opacity = '0';

    var r = { video: video, canvas: canvas, ro: ro, stop: false };
    function frame() {
        if (r.stop) return;
        var w = video.videoWidth, h = video.videoHeight;
        if (w && h) {
            if (canvas.width !== w || canvas.height !== h) {
                canvas.width = w; canvas.height = h; gl.viewport(0, 0, w, h);
            }
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, video);
            gl.uniform2f(u.px, 1 / w, 1 / h);
            gl.uniform1f(u.sharp, S.sharpness / 10);
            gl.uniform1f(u.sat, S.saturation / 100);
            gl.uniform1f(u.con, S.contrast / 100);
            gl.uniform1f(u.bri, S.brightness / 100);
            gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        }
        if (video.requestVideoFrameCallback) video.requestVideoFrameCallback(frame);
        else requestAnimationFrame(frame);
    }
    if (video.requestVideoFrameCallback) video.requestVideoFrameCallback(frame); else requestAnimationFrame(frame);
    R = r;
    log('filtros de vídeo ativos (WebGL)');
}
function detach() {
    if (!R) return;
    R.stop = true; R.ro.disconnect(); R.canvas.remove(); R.video.style.opacity = '';
    R = null;
}
function isStream(v) { return v.srcObject && typeof MediaStream !== 'undefined' && v.srcObject instanceof MediaStream; }
document.addEventListener('playing', function (e) {
    var v = e.target;
    if (v && v.tagName === 'VIDEO' && isStream(v)) attach(v);
}, true);
function refreshFilters() {
    var v = R ? R.video : [].slice.call(document.querySelectorAll('video')).filter(isStream)[0];
    if (!v) return;
    if (filtersActive()) { if (!R) attach(v); } else detach();
}

// ---------------------------------------------------------------- 4) painel
var RES = ['site', '720', '720HQ', '1080', '1080HQ', '1440'];
// Perfis de TV (versão do Tizen) vêm do processo principal via bxDesktopHost.
var TV = { list: [], current: null, choice: null };
if (window.bxDesktopHost) window.bxDesktopHost.profiles().then(function (r) {
    TV.list = r.list; TV.current = r.current; TV.choice = r.current; render();
});
var ITEMS = [
    { k: '_tv', label: 'Perfil da TV (Tizen)', tv: true },
    { k: 'resolution', label: 'Resolução automática', opts: RES, fmt: function (v) { return v === 'site' ? 'Padrão do site' : v.replace('HQ', 'p HQ').replace(/^(\d+)$/, '$1p'); }, reload: true },
    { k: 'h264', label: 'Perfil H.264', opts: ['high', 'auto'], fmt: function (v) { return v === 'high' ? 'High (melhor imagem)' : 'Automático'; }, reload: true },
    { k: 'hevc', label: 'HEVC / H.265', bool: true, reload: true },
    { k: 'sharpness', label: 'Nitidez', min: 0, max: 10, step: 1 },
    { k: 'saturation', label: 'Saturação', min: 50, max: 150, step: 5, pct: true },
    { k: 'contrast', label: 'Contraste', min: 50, max: 150, step: 5, pct: true },
    { k: 'brightness', label: 'Brilho', min: 50, max: 150, step: 5, pct: true },
    { k: 'stats', label: 'Overlay de estatísticas', bool: true, reload: true },
    { k: 'skipSplash', label: 'Pular vídeo de abertura', bool: true, reload: true },
    { k: '_reset', label: 'Restaurar padrões', action: true },
    { k: '_reload', label: 'Aplicar e recarregar', action: true }
];
var panel = null, sel = 0, dirty = false;
function fmt(it) {
    if (it.tv) {
        var p = TV.list.filter(function (x) { return x.id === TV.choice; })[0];
        if (!p) return '…';
        return p.label + (p.year ? ' (' + p.year + ')' : '') + (p.id === TV.current ? ' ✓' : ' · Enter aplica');
    }
    var v = S[it.k];
    if (it.action) return '';
    if (it.bool) return v ? 'Ligado' : 'Desligado';
    if (it.fmt) return it.fmt(v);
    return it.pct ? v + '%' : String(v);
}
function render() {
    if (!panel) return;
    var html = '<div style="font-size:34px;font-weight:700;margin-bottom:6px">Better xCloud · PC</div>' +
        '<div style="opacity:.6;font-size:20px;margin-bottom:22px">Teclado: ↑↓ escolher · ←→ alterar · Enter · F3/Esc fechar<br>' +
        'Controle: L3+R3 abre/fecha · direcional · A confirmar · B fechar · Mouse: clique em ‹ ›</div>';
    ITEMS.forEach(function (it, i) {
        var on = i === sel;
        html += '<div data-i="' + i + '" style="display:flex;justify-content:space-between;gap:40px;padding:14px 20px;border-radius:10px;cursor:pointer;' +
            (on ? 'background:#107c10;' : '') + '"><span>' + it.label + (it.reload ? ' <span style="opacity:.5;font-size:18px">↻</span>' : '') +
            '</span><span style="font-weight:600;display:flex;align-items:center;gap:14px">' + (it.action ? '' :
            '<span data-d="-1" style="padding:0 14px;border-radius:6px;background:rgba(255,255,255,.12)">‹</span>' +
            '<span style="min-width:180px;text-align:center">' + fmt(it) + '</span>' +
            '<span data-d="1" style="padding:0 14px;border-radius:6px;background:rgba(255,255,255,.12)">›</span>') +
            '</span></div>';
    });
    html += '<div style="opacity:.6;font-size:18px;margin-top:18px">↻ = vale após recarregar (F5). ' +
        'Escolha a resolução também em Configurações › Streaming do próprio site.</div>';
    var tvp = TV.list.filter(function (x) { return x.id === TV.choice; })[0];
    if (tvp) html += '<div style="opacity:.6;font-size:18px;margin-top:4px">' + tvp.label + ': ' + tvp.note + '</div>';
    if (dirty) html += '<div style="color:#9bf09b;font-size:20px;margin-top:8px">Há mudanças que precisam de recarga.</div>';
    panel.innerHTML = html;
}
function change(dir) {
    var it = ITEMS[sel];
    if (it.action) return;
    if (it.tv) {
        var ids = TV.list.map(function (x) { return x.id; });
        if (!ids.length) return;
        TV.choice = ids[(ids.indexOf(TV.choice) + dir + ids.length) % ids.length];
        render(); return;
    }
    if (it.bool) S[it.k] = !S[it.k];
    else if (it.opts) {
        var i = it.opts.indexOf(S[it.k]);
        S[it.k] = it.opts[(i + dir + it.opts.length) % it.opts.length];
    } else S[it.k] = Math.max(it.min, Math.min(it.max, S[it.k] + dir * it.step));
    if (it.reload) dirty = true;
    save(); refreshFilters(); render();
}
function activate() {
    var it = ITEMS[sel];
    if (it.k === '_reset') { for (var k in DEFAULTS) S[k] = DEFAULTS[k]; save(); dirty = true; refreshFilters(); render(); }
    else if (it.k === '_reload') location.reload();
    else if (it.tv) {
        if (TV.choice && TV.choice !== TV.current && window.bxDesktopHost) window.bxDesktopHost.setProfile(TV.choice);
    }
    else change(1);
}
function openPanel() {
    if (panel) return closePanel();
    panel = document.createElement('div');
    panel.id = 'bx-desktop-panel';
    panel.style.cssText = 'position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);z-index:2147483646;' +
        'background:rgba(16,16,16,.96);color:#fff;font:500 24px/1.3 "Segoe UI",sans-serif;padding:36px 40px;' +
        'border-radius:16px;min-width:760px;box-shadow:0 20px 60px rgba(0,0,0,.6);';
    panel.addEventListener('click', function (e) {
        var row = e.target.closest('[data-i]');
        if (!row) return;
        sel = +row.getAttribute('data-i');
        var d = e.target.closest('[data-d]');
        if (d) change(+d.getAttribute('data-d'));
        else if (ITEMS[sel].action) activate();
        else render();
    });
    document.body.appendChild(panel);
    padBlock = true;
    render();
}
function closePanel() { if (panel) { panel.remove(); panel = null; } }

window.addEventListener('keydown', function (e) {
    if (e.key === 'ColorF2Yellow' || e.keyCode === 405) {
        e.preventDefault(); e.stopImmediatePropagation(); openPanel(); return;
    }
    if (!panel) return;
    var k = e.key;
    var handled = true;
    if (k === 'ArrowUp') { sel = (sel + ITEMS.length - 1) % ITEMS.length; render(); }
    else if (k === 'ArrowDown') { sel = (sel + 1) % ITEMS.length; render(); }
    else if (k === 'ArrowLeft') change(-1);
    else if (k === 'ArrowRight') change(1);
    else if (k === 'Enter' || k === ' ') activate();
    else if (k === 'Escape' || k === 'Back' || e.keyCode === 10009) closePanel();
    else handled = false;
    if (handled) { e.preventDefault(); e.stopImmediatePropagation(); }
}, true);
['keyup', 'keypress'].forEach(function (t) {
    window.addEventListener(t, function (e) { if (panel) e.stopImmediatePropagation(); }, true);
});

// Controle: L3+R3 (apertar os dois analógicos) abre/fecha; com o painel aberto,
// direcional navega, A confirma, B fecha.
var padPrev = {};
// Enquanto o painel está aberto (e até soltar todos os botões depois de fechá-lo),
// o site e o jogo recebem um controle "parado": a navegação não vaza para o fundo.
var nativeGetPads = Navigator.prototype.getGamepads;
var padBlock = false;
function neutral(g) {
    if (!g) return g;
    return {
        id: g.id, index: g.index, connected: g.connected, mapping: g.mapping, timestamp: g.timestamp,
        axes: g.axes.map(function () { return 0; }),
        buttons: g.buttons.map(function () { return { pressed: false, touched: false, value: 0 }; }),
        vibrationActuator: g.vibrationActuator, hapticActuators: g.hapticActuators
    };
}
Navigator.prototype.getGamepads = function () {
    var pads = nativeGetPads.call(this);
    if (!padBlock) return pads;
    return Array.prototype.map.call(pads, neutral);
};
function anyPressed(pads) {
    for (var i = 0; i < pads.length; i++) {
        var g = pads[i];
        if (!g) continue;
        if (g.buttons.some(function (x) { return x.pressed; })) return true;
        if (g.axes.some(function (a) { return Math.abs(a) > 0.5; })) return true;
    }
    return false;
}
function padLoop() {
    var pads = nativeGetPads.call(navigator);
    if (padBlock && !panel && !anyPressed(pads)) padBlock = false;
    if (panel) padBlock = true;
    for (var i = 0; i < pads.length; i++) {
        var g = pads[i];
        if (!g || !g.connected) continue;
        var b = g.buttons.map(function (x) { return x.pressed; });
        var ax = g.axes || [];
        // analógico esquerdo também navega
        b[100] = ax[1] < -0.6; b[101] = ax[1] > 0.6; b[102] = ax[0] < -0.6; b[103] = ax[0] > 0.6;
        var prev = padPrev[g.index] || [];
        var down = function (n) { return b[n] && !prev[n]; };
        if ((down(10) && b[11]) || (down(11) && b[10])) openPanel();
        else if (panel) {
            if (down(12) || down(100)) { sel = (sel + ITEMS.length - 1) % ITEMS.length; render(); }
            else if (down(13) || down(101)) { sel = (sel + 1) % ITEMS.length; render(); }
            else if (down(14) || down(102)) change(-1);
            else if (down(15) || down(103)) change(1);
            else if (down(0)) activate();
            else if (down(1)) closePanel();
        }
        padPrev[g.index] = b;
    }
    requestAnimationFrame(padLoop);
}
requestAnimationFrame(padLoop);
window.addEventListener('gamepadconnected', function (e) { log('controle conectado:', e.gamepad.id, e.gamepad.mapping); });
window.addEventListener('gamepaddisconnected', function (e) { log('controle desconectado:', e.gamepad.id); });

log('melhorias carregadas', S);
})();
