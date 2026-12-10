// Better xCloud no PC simulando o ambiente TizenBrew de uma TV Samsung.
const { app, BrowserWindow, session, shell, ipcMain } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { PROFILES, DEFAULT_PROFILE, build } = require('./profiles');

const START_URL = 'https://www.xbox.com/pt-BR/play';
// Perfil da TV (versão do Tizen): --tizen=9.0 na linha de comando > variável BX_TIZEN >
// escolha salva pelo painel F3 > 8.0 (estável). Com 6.5/7.0 o xbox.com pede atualização.
const profileFile = () => path.join(app.getPath('userData'), 'tizen-profile.json');
function savedProfile() {
    try { return JSON.parse(fs.readFileSync(profileFile(), 'utf8')).id; } catch (e) { return null; }
}
const cliArg = process.argv.find((a) => a.startsWith('--tizen='));
const forcedProfile = (cliArg && cliArg.slice(8)) || process.env.BX_TIZEN || null;
let profile = build(forcedProfile || DEFAULT_PROFILE);
const TV_WIDTH = 1920; // a TV renderiza a página em 1920x1080 CSS px

app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
// Decodificação HEVC por hardware e H.265 no WebRTC (usado se ligado no painel F3).
app.commandLine.appendSwitch('enable-features', 'PlatformHEVCDecoderSupport,WebRtcAllowH265Receive');
app.commandLine.appendSwitch('ignore-gpu-blocklist');

let headersHooked = false;
function createWindow() {
    app.userAgentFallback = profile.ua;
    const ses = session.fromPartition('persist:tizen');
    ses.setUserAgent(profile.ua, (profile.languages || ['pt-BR', 'pt']).join(','));
    if (!headersHooked) {
        headersHooked = true;
        // O Chromium da TV não envia Client Hints: remove para não denunciar o PC.
        ses.webRequest.onBeforeSendHeaders((details, cb) => {
            const h = details.requestHeaders;
            for (const k of Object.keys(h)) {
                if (/^sec-ch-ua/i.test(k)) delete h[k];
            }
            h['User-Agent'] = profile.ua;
            cb({ requestHeaders: h });
        });
    }
    console.log(`[BxTizenDesktop] perfil ${profile.label} (${profile.year}) — ${profile.ua}`);

    const win = new BrowserWindow({
        width: 1280,
        height: 720,
        useContentSize: true,
        backgroundColor: '#000000',
        autoHideMenuBar: true,
        title: `Better xCloud — Samsung TV (${profile.label})`,
        webPreferences: {
            session: ses,
            preload: path.join(__dirname, 'preload.js'),
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: false,
            backgroundThrottling: false,
            additionalArguments: ['--bx-profile=' + Buffer.from(JSON.stringify(profile)).toString('base64')],
        },
    });
    win.setMenu(null);
    win.on('page-title-updated', (e) => {
        e.preventDefault();
        win.setTitle(`${win.webContents.getTitle()} — ${profile.label}`);
    });
    // Área do conteúdo sempre 16:9 (fora de tela cheia/maximizada), para a viewport ser
    // 1920x1080 como na TV. O setAspectRatio do Electron no Windows conta a moldura.
    const keep169 = () => {
        if (win.isFullScreen() || win.isMaximized()) return;
        const [cw, ch] = win.getContentSize();
        const want = Math.round(cw * 9 / 16);
        if (Math.abs(ch - want) > 1) win.setContentSize(cw, want);
    };
    keep169();
    win.on('resized', keep169);
    win.on('unmaximize', keep169);
    win.on('leave-full-screen', keep169);

    // Mantém a viewport em 1920 px de largura, como na TV.
    const fitZoom = () => {
        const [w] = win.getContentSize();
        win.webContents.setZoomFactor(w / TV_WIDTH);
    };
    win.on('resize', fitZoom);
    win.webContents.on('did-finish-load', fitZoom);
    win.webContents.on('zoom-changed', fitZoom);

    // Teclas da "TV" tratadas no processo principal.
    win.webContents.on('before-input-event', (e, input) => {
        if (input.type !== 'keyDown') return;
        if (input.key === 'F11') {
            win.setFullScreen(!win.isFullScreen());
            e.preventDefault();
        } else if (input.key === 'F12') {
            win.webContents.toggleDevTools();
            e.preventDefault();
        } else if (input.key === 'F5' || (input.control && input.key.toLowerCase() === 'r')) {
            win.webContents.reload();
            e.preventDefault();
        }
    });

    // Na TV não há abas: login e afins abrem na mesma janela; links externos vão pro navegador.
    win.webContents.setWindowOpenHandler(({ url }) => {
        if (/^https:\/\/([^/]+\.)?(xbox|microsoft|live|microsoftonline|msauth)\.(com|net)\//.test(url)) {
            win.loadURL(url);
        } else {
            shell.openExternal(url);
        }
        return { action: 'deny' };
    });

    win.loadURL(START_URL);
}

// Troca de perfil pelo painel F3: salva e reabre a janela com o novo user-agent.
ipcMain.handle('bx:profiles', () => ({
    current: profile.id,
    list: Object.keys(PROFILES).map((id) => ({ id, label: build(id).label, year: PROFILES[id].year, note: PROFILES[id].note })),
}));
ipcMain.handle('bx:set-profile', (e, id) => {
    if (!PROFILES[id]) return false;
    fs.writeFileSync(profileFile(), JSON.stringify({ id }));
    profile = build(id);
    const old = BrowserWindow.fromWebContents(e.sender);
    createWindow();
    if (old) old.destroy();
    return true;
});

app.whenReady().then(() => {
    if (!forcedProfile) profile = build(savedProfile() || DEFAULT_PROFILE);
    createWindow();
});
app.on('window-all-closed', () => app.quit());
