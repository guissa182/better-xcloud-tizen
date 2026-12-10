// Melhorias de qualidade leves para o cliente novo (play.xbox.com) rodando NA TV
// pelo TizenBrew. Pensadas para TV de processador fraco: agem na negociação do
// stream (flags do próprio site e preferência de codec), sem processar vídeo
// localmente. O filtro de nitidez (pesado, na GPU) existe mas vem DESLIGADO.
//
// Define window.__bxTvEnhance(); o prelude chama. Painel abre no botão Azul.
(function () {
if (window.__bxTvEnhance) return;

var STORE = 'bxTv.settings';
var DEFAULTS = {
    resolution: 'site',  // site | 720 | 1080 | 1080HQ | 1440
    h264High: true,      // desliga o "Tizen H264 Main" (imagem melhor, custo ~zero)
    hevc: true,          // H.265 por hardware na TV (melhor qualidade por bitrate)
    stats: false,        // overlay de estatísticas (para conferir resolução/bitrate)
    sharpen: 0           // 0..5 nitidez na GPU — PESADO, pode travar TV fraca
};
var S = (function () {
    var s = {};
    try { s = JSON.parse(localStorage.getItem(STORE)) || {}; } catch (e) {}
    for (var k in DEFAULTS) if (!(k in s)) s[k] = DEFAULTS[k];
    return s;
})();
function save() { try { localStorage.setItem(STORE, JSON.stringify(S)); } catch (e) {} }
function log() { try { console.log.apply(console, ['[BxTV]'].concat([].slice.call(arguments))); } catch (e) {} }

// ---------------------------------------------------------------- flags do site
function overrides() {
    var o = {
        'streaming.settings.userRequestedResolution.isEnabled': true,
        'streaming.settings.userRequestedResolution.enableHQResolutions': true,
        'streaming.session.video.enableHevc': !!S.hevc,
        // O cliente de TV força perfil H.264 Main (mais leve, pior imagem). Desligar
        // deixa negociar o High, que é melhor sem custar mais à TV.
        'streaming.session.video.enableTizenH264MainSdpHack': !S.h264High,
        'streaming.session.video.enableDebugStatsOverlay': !!S.stats,
        'streaming.gate.showWifiWarnings': false
    };
    if (S.resolution !== 'site') {
        o['streaming.settings.userRequestedResolution.autoResolutionAlias.xGPU'] = S.resolution;
        o['streaming.settings.userRequestedResolution.autoResolutionAlias.nonXGPU'] =
            S.resolution === '1440' ? '1080HQ' : S.resolution;
    }
    return o;
}
var flagHits = 0; // quantas vezes as flags entraram na configuração do site (aparece no painel)
function patchConfig(root) {
    var hit = false, seen = 0;
    (function walk(o, depth) {
        if (!o || typeof o !== 'object' || depth > 14 || ++seen > 200000) return;
        var keys = Object.keys(o);
        for (var i = 0; i < keys.length; i++) {
            var k = keys[i];
            if (k.indexOf('streaming.') === 0 && o[k] && typeof o[k] === 'object' && 'value' in o[k]) {
                var ov = overrides();
                for (var name in ov) o[name] = { value: ov[name], variant: 'bx-tv' };
                hit = true;
                return;
            }
        }
        for (var j = 0; j < keys.length; j++) walk(o[keys[j]], depth + 1);
    })(root, 0);
    if (hit) flagHits++;
    return hit;
}
function installFlagHooks() {
    var nativeParse = JSON.parse;
    JSON.parse = function (text) {
        var r = nativeParse.apply(this, arguments);
        if (typeof text === 'string' && text.length > 200 &&
            text.indexOf('"streaming.') !== -1 && text.indexOf('"variant"') !== -1) {
            try { if (patchConfig(r)) log('flags aplicadas', overrides()); } catch (e) {}
        }
        return r;
    };
    var nativeJson = Response.prototype.json;
    Response.prototype.json = function () {
        return nativeJson.call(this).then(function (r) {
            try { if (r && typeof r === 'object') patchConfig(r); } catch (e) {}
            return r;
        });
    };
}

// ---------------------------------------------------------------- codec
function profileRank(c) {
    var m = /profile-level-id=([0-9a-f]{2})/i.exec(c.sdpFmtpLine || '');
    var p = m ? m[1].toLowerCase() : '';
    return p === '64' ? 0 : p === '4d' ? 1 : 2; // High, Main, Baseline
}
function reorder(codecs) {
    var h264 = codecs.filter(function (c) { return /h264/i.test(c.mimeType); });
    var others = codecs.filter(function (c) { return !/h264/i.test(c.mimeType); });
    if (S.h264High && h264.length) h264.sort(function (a, b) { return profileRank(a) - profileRank(b); });
    var lead = S.hevc ? others.filter(function (c) { return /h265|hevc/i.test(c.mimeType); }) : [];
    var rest = others.filter(function (c) { return lead.indexOf(c) === -1; });
    return lead.concat(h264, rest);
}
function installCodecHooks() {
    var proto = window.RTCRtpTransceiver && RTCRtpTransceiver.prototype;
    var nativeSet = proto && proto.setCodecPreferences;
    if (nativeSet) {
        proto.setCodecPreferences = function (codecs) {
            if (codecs && codecs.length) { try { codecs = reorder(codecs.slice()); } catch (e) {} }
            return nativeSet.call(this, codecs);
        };
    }
    if (window.RTCPeerConnection) {
        var nativeOffer = RTCPeerConnection.prototype.createOffer;
        RTCPeerConnection.prototype.createOffer = function () {
            try {
                var caps = RTCRtpReceiver.getCapabilities('video');
                if (caps && nativeSet) this.getTransceivers().forEach(function (t) {
                    if (t.receiver && t.receiver.track && t.receiver.track.kind === 'video')
                        nativeSet.call(t, reorder(caps.codecs.slice()));
                });
            } catch (e) {}
            return nativeOffer.apply(this, arguments);
        };
    }
}

// ---------------------------------------------------------------- nitidez (opcional, pesada)
var R = null;
var VS = 'attribute vec2 p;varying vec2 uv;void main(){uv=vec2(p.x*.5+.5,.5-p.y*.5);gl_Position=vec4(p,0.,1.);}';
var FS = ['precision mediump float;varying vec2 uv;uniform sampler2D t;uniform vec2 px;uniform float s;',
    'void main(){vec3 c=texture2D(t,uv).rgb;',
    'vec3 n=texture2D(t,uv-vec2(0.,px.y)).rgb,so=texture2D(t,uv+vec2(0.,px.y)).rgb;',
    'vec3 w=texture2D(t,uv-vec2(px.x,0.)).rgb,e=texture2D(t,uv+vec2(px.x,0.)).rgb;',
    'vec3 mn=min(c,min(min(n,so),min(w,e))),mx=max(c,max(max(n,so),max(w,e)));',
    'vec3 amp=sqrt(clamp(min(mn,1.-mx)/max(mx,1e-4),0.,1.));vec3 wt=amp*(-1./mix(8.,5.,s));',
    'gl_FragColor=vec4(clamp((c+(n+so+w+e)*wt)/(1.+4.*wt),0.,1.),1.);}'].join('');
function detach() { if (R) { R.stop = true; R.ro.disconnect(); R.canvas.remove(); R.video.style.opacity = ''; R = null; } }
function attach(video) {
    if (R && R.video === video) return;
    detach();
    if (!(S.sharpen > 0)) return;
    var canvas = document.createElement('canvas');
    var gl = canvas.getContext('webgl', { alpha: false, antialias: false, powerPreference: 'high-performance' });
    if (!gl) return;
    function sh(t, src) { var s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s); return s; }
    var prog = gl.createProgram();
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(prog); gl.useProgram(prog);
    var buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    var loc = gl.getAttribLocation(prog, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    var tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    var uPx = gl.getUniformLocation(prog, 'px'), uS = gl.getUniformLocation(prog, 's');
    canvas.style.cssText = 'position:absolute;pointer-events:none;background:#000';
    video.insertAdjacentElement('afterend', canvas);
    function place() { canvas.style.left = video.offsetLeft + 'px'; canvas.style.top = video.offsetTop + 'px'; canvas.style.width = video.offsetWidth + 'px'; canvas.style.height = video.offsetHeight + 'px'; canvas.style.zIndex = getComputedStyle(video).zIndex; }
    place(); var ro = new ResizeObserver(place); ro.observe(video); video.style.opacity = '0';
    var r = { video: video, canvas: canvas, ro: ro, stop: false }; R = r;
    function frame() {
        if (r.stop) return;
        var w = video.videoWidth, h = video.videoHeight;
        if (w && h) {
            if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; gl.viewport(0, 0, w, h); }
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, video);
            gl.uniform2f(uPx, 1 / w, 1 / h); gl.uniform1f(uS, S.sharpen / 5);
            gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        }
        video.requestVideoFrameCallback ? video.requestVideoFrameCallback(frame) : requestAnimationFrame(frame);
    }
    video.requestVideoFrameCallback ? video.requestVideoFrameCallback(frame) : requestAnimationFrame(frame);
    log('nitidez ligada (GPU)');
}
function isStream(v) { return v && v.srcObject && typeof MediaStream !== 'undefined' && v.srcObject instanceof MediaStream; }
function refreshSharpen() {
    var v = R ? R.video : [].slice.call(document.querySelectorAll('video')).filter(isStream)[0];
    if (!v) return;
    if (S.sharpen > 0) attach(v); else detach();
}

// ---------------------------------------------------------------- painel (controle remoto)
var RES = ['site', '720', '1080', '1080HQ', '1440'];
var ITEMS = [
    { k: 'resolution', label: 'Resolução', opts: RES, fmt: function (v) { return v === 'site' ? 'Padrão do site' : v.replace('HQ', 'p HQ').replace(/^(\d+)$/, '$1p'); }, reload: true },
    { k: 'h264High', label: 'Perfil H.264 High', bool: true, reload: true },
    { k: 'hevc', label: 'HEVC / H.265', bool: true, reload: true },
    { k: 'stats', label: 'Mostrar estatísticas', bool: true, reload: true },
    { k: 'sharpen', label: 'Nitidez (pesado na TV)', min: 0, max: 5, step: 1 },
    { k: '_diag', label: 'Diagnóstico da TV', action: true },
    { k: '_reset', label: 'Restaurar padrões', action: true },
    { k: '_reload', label: 'Aplicar e recarregar', action: true }
];
var panel = null, sel = 0, dirty = false;
function fmt(it) {
    if (it.action) return '';
    var v = S[it.k];
    if (it.bool) return v ? 'Ligado' : 'Desligado';
    if (it.fmt) return it.fmt(v);
    return String(v);
}
function render() {
    if (!panel) return;
    var html = '<div style="font-size:40px;font-weight:700;margin-bottom:8px">Melhorias de stream</div>' +
        '<div style="opacity:.6;font-size:24px;margin-bottom:26px">Direcional: navegar · ◀▶: alterar · OK: confirmar · Voltar/Azul: fechar</div>';
    ITEMS.forEach(function (it, i) {
        var on = i === sel;
        html += '<div data-i="' + i + '" style="display:flex;justify-content:space-between;gap:48px;padding:16px 24px;border-radius:12px;font-size:30px;' +
            (on ? 'background:#107c10;' : '') + '"><span>' + it.label + (it.reload ? ' <span style="opacity:.5">↻</span>' : '') +
            '</span><span style="font-weight:600">' + (it.action ? '›' : '◀ ' + fmt(it) + ' ▶') + '</span></div>';
    });
    html += '<div style="opacity:.6;font-size:22px;margin-top:20px">↻ = vale após recarregar. HEVC e perfil High melhoram a imagem sem pesar na TV. ' +
        'A nitidez usa a GPU e pode travar.</div>';
    if (dirty) html += '<div style="color:#9bf09b;font-size:24px;margin-top:8px">Há mudanças. Use "Aplicar e recarregar".</div>';
    // Estado, para conferir na TV (que não tem console): versão do módulo, se as flags
    // entraram na configuração do site e se o site reconhece a TV (senão recusa o stream).
    html += '<div style="opacity:.5;font-size:20px;margin-top:14px">Módulo ' + (typeof BX_TIZEN_BUILD !== 'undefined' ? BX_TIZEN_BUILD : 'dev') +
        ' · Flags do site: ' + (flagHits ? 'aplicadas (' + flagHits + '×)' : 'ainda NÃO aplicadas') +
        ' · Modo TV: ' + (window.__bxTizenTvMode || '?') + '</div>';
    panel.innerHTML = html;
}
function change(dir) {
    var it = ITEMS[sel];
    if (it.action) return;
    if (it.bool) S[it.k] = !S[it.k];
    else if (it.opts) { var i = it.opts.indexOf(S[it.k]); S[it.k] = it.opts[(i + dir + it.opts.length) % it.opts.length]; }
    else S[it.k] = Math.max(it.min, Math.min(it.max, S[it.k] + dir * it.step));
    if (it.reload) dirty = true;
    save(); refreshSharpen(); render();
}
function activate() {
    var it = ITEMS[sel];
    if (it.k === '_reload') location.reload();
    else if (it.k === '_reset') { for (var k in DEFAULTS) S[k] = DEFAULTS[k]; save(); dirty = true; refreshSharpen(); render(); }
    else if (it.k === '_diag') { if (window.__bxTizenShowInfo) window.__bxTizenShowInfo(); }
    else change(1);
}
function openPanel() {
    if (panel) return closePanel();
    if (!document.body) return;
    panel = document.createElement('div');
    panel.id = 'bx-tv-panel';
    panel.style.cssText = 'position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);z-index:2147483646;' +
        'background:rgba(16,16,16,.97);color:#fff;font:500 30px/1.3 "Samsung One","Segoe UI",sans-serif;' +
        'padding:44px 52px;border-radius:18px;min-width:980px;border:3px solid #107c10;box-shadow:0 24px 70px rgba(0,0,0,.6)';
    document.body.appendChild(panel);
    sel = 0; render();
}
function closePanel() { if (panel) { panel.remove(); panel = null; } }
window.__bxTvOpenPanel = openPanel;

// Teclas do painel capturadas antes do site, para não mexer na tela de trás.
window.addEventListener('keydown', function (e) {
    if (!panel) return;
    var c = e.keyCode, k = e.key;
    var handled = true;
    if (c === 38 || k === 'ArrowUp') { sel = (sel + ITEMS.length - 1) % ITEMS.length; render(); }
    else if (c === 40 || k === 'ArrowDown') { sel = (sel + 1) % ITEMS.length; render(); }
    else if (c === 37 || k === 'ArrowLeft') change(-1);
    else if (c === 39 || k === 'ArrowRight') change(1);
    else if (c === 13 || k === 'Enter') activate();
    else if (c === 10009 || c === 406 || k === 'Escape') closePanel();
    else handled = false;
    if (handled) { e.preventDefault(); e.stopImmediatePropagation(); }
}, true);
['keyup', 'keypress'].forEach(function (t) {
    window.addEventListener(t, function (e) { if (panel) e.stopImmediatePropagation(); }, true);
});

window.__bxTvEnhance = function () {
    try { installFlagHooks(); } catch (e) { log('erro flags', e); }
    try { installCodecHooks(); } catch (e) { log('erro codec', e); }
    document.addEventListener('playing', function (e) {
        if (e.target && e.target.tagName === 'VIDEO' && isStream(e.target) && S.sharpen > 0) attach(e.target);
    }, true);
    log('melhorias da TV carregadas', S);
};
})();
