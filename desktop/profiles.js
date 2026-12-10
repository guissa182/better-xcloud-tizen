// Perfis de TV Samsung simulados. O "8.0" é o perfil estável/padrão (testado e funcionando).
// UAs de 9.0 e 10.0 seguem o padrão da Samsung (Chromium mais novo a cada ano) — são estimativas.
// "tv" = clone exato da sua TV, lido de minha-tv.json (dados da tela de diagnóstico, botão Azul).
const fs = require('node:fs');
const path = require('node:path');

const PROFILES = {
    '6.5': { year: 2022, chrome: '85.0.4183.93', model: 'QN55Q60B', note: 'xbox.com pede atualização' },
    '7.0': { year: 2023, chrome: '94.0.4606.31', model: 'QN55Q60C', note: 'xbox.com pede atualização' },
    '8.0': { year: 2024, chrome: '108.0.5359.1', model: 'QN55Q60D', note: 'estável (padrão)' },
    '9.0': { year: 2025, chrome: '120.0.6099.5', model: 'QN55Q60F', note: 'experimental' },
    '10.0': { year: 2026, chrome: '130.0.6723.6', model: 'QN55Q60H', note: 'experimental (UA estimado)' },
};
const DEFAULT_PROFILE = '8.0';

const MY_TV_FILE = path.join(__dirname, 'minha-tv.json');
let myTv = null;
try {
    myTv = JSON.parse(fs.readFileSync(MY_TV_FILE, 'utf8'));
    const m = /Tizen ([\d.]+)/.exec(myTv.ua) || [];
    PROFILES.tv = {
        year: myTv.year || (parseInt(String(myTv.modelCode || '').slice(0, 2), 10) + 2000) || 0,
        tizen: m[1] || '?',
        note: `clone da sua TV (${myTv.model || '?'})`,
    };
} catch (e) { /* sem minha-tv.json: perfil "tv" não aparece */ }

function build(id) {
    if (id === 'tv' && myTv) {
        const t = myTv;
        return {
            id: 'tv',
            label: `Minha TV (Tizen ${PROFILES.tv.tizen})`,
            year: PROFILES.tv.year,
            note: PROFILES.tv.note,
            tizenVersion: PROFILES.tv.tizen,
            ua: t.ua,
            model: t.model,
            modelFull: t.modelFull || t.model,
            firmware: t.firmware,
            infolink: t.infolink,
            modelCode: t.modelCode,
            platform: t.platform || 'Linux armv7l',
            hasTizen: t.tizen !== false,
            hasWebapis: t.webapis !== false,
            udPanel: t.udPanel !== false,
            screen: t.screen || [1920, 1080],
            decoding: t.decoding || null, // ex.: { "h264_1440p60": "sup", ... } copia o que a TV decodifica
            languages: t.languages || null,
            dpr: t.dpr || null,
        };
    }
    const tizen = PROFILES[id] && id !== 'tv' ? id : DEFAULT_PROFILE;
    const p = PROFILES[tizen];
    const yy = String(p.year).slice(2);
    return {
        id: tizen,
        label: `Tizen ${tizen}`,
        year: p.year,
        note: p.note,
        tizenVersion: tizen,
        ua: `Mozilla/5.0 (SMART-TV; LINUX; Tizen ${tizen}) AppleWebKit/537.36 ` +
            `(KHTML, like Gecko) ${p.chrome}/${tizen} TV Safari/537.36`,
        model: p.model,
        modelFull: `${p.model}AGXZD`,
        firmware: `T-PTMDEUC-1100.0`,
        infolink: `T-INFOLINK${p.year}-1000`,
        modelCode: `${yy}_PONTUSM_QTV`,
        platform: 'Linux armv7l',
        hasTizen: true,
        hasWebapis: true,
        udPanel: true,
        screen: [1920, 1080],
        decoding: null,
        languages: null,
        dpr: null,
    };
}

module.exports = { PROFILES, DEFAULT_PROFILE, build, MY_TV_FILE };
