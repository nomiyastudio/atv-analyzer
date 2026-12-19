import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const fixturePath = path.join(__dirname, 'fixtures', 'dummy_race.json');
const baselinePath = path.join(__dirname, 'expected', 'baseline.json');
const bookmarkletSrcPath = path.join(rootDir, 'bookmarklet_src.js');

let passed = 0;
let failed = 0;

function test(name, fn) {
    try {
        fn();
        passed++;
        console.log(`PASS: ${name}`);
    } catch (err) {
        failed++;
        console.error(`FAIL: ${name}`);
        console.error(err && err.stack ? err.stack : err);
    }
}

function deepClone(obj) {
    return JSON.parse(JSON.stringify(obj));
}

function createSandbox() {
    const elements = new Map();
    const makeEl = (id) => ({
        id,
        innerHTML: '',
        textContent: '',
        value: '',
        style: {},
        classList: {
            add() {},
            remove() {},
            toggle() { return false; },
            contains() { return false; }
        }
    });
    const getEl = (id) => {
        if (!elements.has(id)) elements.set(id, makeEl(id));
        return elements.get(id);
    };

    const windowObj = {
        addEventListener() {},
        alert(msg) { throw new Error('Unexpected alert: ' + msg); },
        console
    };
    const documentObj = {
        getElementById: getEl,
        querySelectorAll() { return []; },
        createElement() { return makeEl('created'); }
    };

    const context = {
        window: windowObj,
        document: documentObj,
        console,
        alert: windowObj.alert,
        Math,
        Date,
        Array,
        Object,
        String,
        Number,
        Boolean,
        RegExp,
        JSON,
        isNaN,
        parseInt,
        parseFloat,
        Infinity,
        NaN
    };
    windowObj.window = windowObj;
    windowObj.document = documentObj;
    vm.createContext(context);
    return { context, windowObj, getEl };
}

function loadScript(context, filename) {
    const fullPath = path.join(rootDir, filename);
    const code = fs.readFileSync(fullPath, 'utf8');
    vm.runInContext(code, context, { filename });
}

function assertIssueShape(result) {
    assert.ok(Array.isArray(result.errors), 'errors should be an array');
    assert.ok(Array.isArray(result.warnings), 'warnings should be an array');
    for (const item of [...result.errors, ...result.warnings]) {
        assert.ok(item.level === 'error' || item.level === 'warning', 'invalid level');
        assert.equal(typeof item.code, 'string');
        assert.ok(item.code.length > 0);
        assert.equal(typeof item.message, 'string');
        assert.ok(item.message.length > 0);
        assert.equal(typeof item.path, 'string');
        assert.ok(item.path.length > 0);
    }
}

function runStructuredPipeline(fixture) {
    const { context, windowObj } = createSandbox();
    loadScript(context, 'config.js');
    loadScript(context, 'course.js');
    loadScript(context, 'calculator.js');

    const race = fixture.Race;
    const target = {
        distance: race.RC_Distance || 2000,
        trackType: race.RC_TrackType || '芝',
        location: race.RC_Location || '不明',
        weightRule: race.RC_WeightRule || '馬齢',
        trackDetail: race.RC_TrackDetail || '標準',
        raceName: race.RC_RaceName || '',
        classRank: race.RC_ClassRank || 'F',
        is2yo: Boolean(race.RC_Is2Yo),
        raceMonth: race.RC_RaceMonth || 11
    };

    const courseData = windowObj.getCourseData(target.location, target.trackType, target.distance, target.classRank);
    const recommendedRatioId = courseData.ratioId;
    const predictedPace = windowObj.analyzeRacePaceFromStructured(fixture.Horses, target);
    target.predictedPace = predictedPace;

    const ratiosDef = [
        { f: 0.0, b: 1.0, id: '00' },
        { f: 0.1, b: 0.9, id: '01' },
        { f: 0.2, b: 0.8, id: '02' },
        { f: 0.3, b: 0.7, id: '03' },
        { f: 0.4, b: 0.6, id: '04' },
        { f: 0.5, b: 0.5, id: '05' }
    ];

    windowObj.processedData = {};
    const ratios = {};
    for (const ratio of ratiosDef) {
        const data = windowObj.calculateATVFromStructured(fixture.Horses, target, ratio);
        ratios[ratio.id] = data;
        windowObj.processedData[ratio.id] = { ...data, target };
    }

    const metrics = ['adjWeighted', 'adjCentral', 'weightedATV', 'centralATV'];
    const ratioIds = ['00', '01', '02', '03', '04', '05'];
    const scoreAnalysis = {
        threshold_050: windowObj.computeScoreAnalysis(metrics, ratioIds, '0.50'),
        threshold_ALL: windowObj.computeScoreAnalysis(metrics, ratioIds, 'ALL')
    };

    return JSON.parse(JSON.stringify({
        target,
        recommendedRatioId,
        predictedPace,
        ratios,
        scoreAnalysis
    }));
}

// --- Lightweight Mock DOM for bookmarklet extraction test ---
// bookmarklet_src.js の /* === COMMON_EXTRACT_START === */ 〜 /* === COMMON_EXTRACT_END === */ を直接読み取って実行する（window公開なし）
function makeEl({ tag = 'div', classes = [], text = '', attrs = {}, children = [] } = {}) {
    const el = {
        tagName: tag.toUpperCase(),
        className: classes.join(' '),
        textContent: text,
        attrs,
        children,
        classList: {
            contains(cls) { return el.className.split(/\s+/).filter(Boolean).includes(cls); }
        },
        getAttribute(name) { return Object.prototype.hasOwnProperty.call(attrs, name) ? attrs[name] : null; },
        cloneNode() {
            return makeEl({
                tag,
                classes: el.className.split(/\s+/).filter(Boolean),
                text: el.textContent,
                attrs: { ...attrs },
                children: el.children.map(c => c.cloneNode())
            });
        },
        remove() {},
        querySelector(selector) {
            return el.querySelectorAll(selector)[0] || null;
        },
        querySelectorAll(selector) {
            return queryMock(el, selector);
        }
    };
    return el;
}

function matchesSimple(el, token) {
    if (!token) return false;
    let rest = token.trim();
    const attrMatches = [];
    rest = rest.replace(/\[([^\]]+)\]/g, (_, expr) => {
        attrMatches.push(expr);
        return '';
    });
    rest = rest.replace(/:not\(([^)]+)\)/g, () => '');
    let tagPart = '';
    const classes = [];
    let idPart = '';
    const mId = rest.match(/#([A-Za-z0-9_-]+)/);
    if (mId) { idPart = mId[1]; rest = rest.replace(mId[0], ''); }
    rest = rest.replace(/\.([A-Za-z0-9_-]+)/g, (_, c) => { classes.push(c); return ''; });
    tagPart = rest.replace(':scope', '').trim();
    if (tagPart && tagPart !== '*' && el.tagName !== tagPart.toUpperCase()) return false;
    if (idPart && el.getAttribute('id') !== idPart) return false;
    for (const c of classes) {
        if (!el.classList.contains(c)) return false;
    }
    for (const a of attrMatches) {
        const mPrefix = a.match(/^([A-Za-z0-9_-]+)\^="([^"]+)"$/);
        const mSub = a.match(/^([A-Za-z0-9_-]+)\*="([^"]+)"$/);
        if (mPrefix) {
            const v = el.getAttribute(mPrefix[1]) || '';
            if (!v.startsWith(mPrefix[2])) return false;
        } else if (mSub) {
            const v = el.getAttribute(mSub[1]) || '';
            if (!v.includes(mSub[2])) return false;
        }
    }
    if (token.includes(':not(.Waku_Horse)') && el.classList.contains('Waku_Horse')) return false;
    if (token.includes(':not(.HorseName)') && el.classList.contains('HorseName')) return false;
    if (token.includes(':not(.Horse_Select)') && el.classList.contains('Horse_Select')) return false;
    if (token.includes(':not(.Horse_Info)') && el.classList.contains('Horse_Info')) return false;
    return true;
}

function queryMock(root, selectorList) {
    const selectors = selectorList.split(',').map(s => s.trim()).filter(Boolean);
    const results = [];
    const seen = new Set();

    function allDescendants(node, out = []) {
        for (const ch of node.children || []) {
            out.push(ch);
            allDescendants(ch, out);
        }
        return out;
    }

    for (const sel of selectors) {
        const parts = sel.split(/\s*>\s*/).filter(Boolean);
        let candidates = [];
        if (parts.length === 1) {
            const chain = parts[0].split(/\s+/).filter(Boolean);
            if (chain.length === 1) {
                candidates = allDescendants(root).filter(el => matchesSimple(el, chain[0]));
            } else {
                let current = [root];
                for (const part of chain) {
                    const next = [];
                    for (const node of current) {
                        for (const desc of allDescendants(node)) {
                            if (matchesSimple(desc, part)) next.push(desc);
                        }
                    }
                    current = next;
                }
                candidates = current;
            }
        } else {
            let current = [root];
            for (const part of parts) {
                const subTokens = part.split(/\s+/).filter(Boolean);
                let next = [];
                if (subTokens.length === 1 && subTokens[0] === ':scope') {
                    next = current;
                } else {
                    for (const node of current) {
                        if (part.startsWith(':scope')) {
                            for (const ch of node.children || []) {
                                if (matchesSimple(ch, subTokens[subTokens.length - 1])) next.push(ch);
                            }
                        } else if (parts[0] === part && !part.startsWith(':scope')) {
                            const descMatch = allDescendants(node).filter(el => matchesSimple(el, subTokens[0]));
                            let cur2 = descMatch;
                            for (let si = 1; si < subTokens.length; si++) {
                                const n2 = [];
                                for (const d of cur2) {
                                    for (const dd of allDescendants(d)) {
                                        if (matchesSimple(dd, subTokens[si])) n2.push(dd);
                                    }
                                }
                                cur2 = n2;
                            }
                            next.push(...cur2);
                        } else {
                            for (const ch of node.children || []) {
                                if (matchesSimple(ch, subTokens[0])) next.push(ch);
                            }
                        }
                    }
                }
                current = next;
            }
            candidates = current;
        }
        for (const c of candidates) {
            if (!seen.has(c)) {
                seen.add(c);
                results.push(c);
            }
        }
    }
    return results;
}

function buildPastLi({ date = '05/03 東京 11R', track = '芝2000', f3f = '35.6', f3b = '34.4', weight = '57.0' } = {}) {
    const children = [
        makeEl({ tag: 'span', classes: ['Data01'], text: date }),
        makeEl({ tag: 'span', classes: ['Data02'], text: 'テスト賞', children: [makeEl({ tag: 'a', text: 'テスト賞', attrs: { href: '/race/202605010111' } })] }),
        makeEl({ tag: 'span', classes: ['Data03'], text: '4歳以上3勝' }),
        makeEl({ tag: 'span', classes: ['Data04'], text: '1' }),
        makeEl({ tag: 'span', classes: ['Data05'], text: '14頭' }),
        makeEl({ tag: 'span', classes: ['Data06'], text: '3番' }),
        makeEl({ tag: 'span', classes: ['Data07'], text: '2人気' }),
        makeEl({ tag: 'span', classes: ['Data09'], text: track }),
        makeEl({ tag: 'span', classes: ['Data10'], text: '左' }),
        makeEl({ tag: 'span', classes: ['Data11'], text: '良' }),
        makeEl({ tag: 'span', classes: ['Data12'], text: '1:59.2' }),
        makeEl({ tag: 'span', classes: ['Data13'], text: 'M' }),
        makeEl({ tag: 'span', classes: ['Data14'], text: 'テスト騎手' }),
        makeEl({ tag: 'span', classes: ['Data15'], text: weight }),
        makeEl({ tag: 'span', classes: ['Data16'], text: '488' }),
        makeEl({ tag: 'span', classes: ['Data17'], text: '(+2)' }),
        makeEl({ tag: 'span', classes: ['Data19'], text: f3f }),
        makeEl({ tag: 'span', classes: ['Data20'], children: [makeEl({ tag: 'span', classes: ['Corner'], text: '1' }), makeEl({ tag: 'span', classes: ['Corner'], text: '1' })] }),
        makeEl({ tag: 'span', classes: ['Data21'], text: f3b }),
        makeEl({ tag: 'span', classes: ['Data22'], text: '(ライバル)' }),
        makeEl({ tag: 'span', classes: ['Data23'], text: '(-0.2)' }),
        makeEl({ tag: 'span', classes: ['Data24'], text: '' })
    ];
    return makeEl({ tag: 'li', classes: ['Past'], children });
}

function buildHorseDl({ waku = '1', horseNo = '1', horseName = 'テストウマ', horseId = '2022100001', cancelled = false, sexAge = '牡4', weight = '57.0', jockey = '架空騎手', pasts = [] } = {}) {
    const dlClasses = cancelled ? ['HorseList', 'Cancel'] : ['HorseList'];
    const nameChildren = horseName ? [makeEl({ tag: 'a', text: horseName, attrs: { href: `/horse/${horseId}` } })] : [];
    const jockeyChildren = [
        makeEl({ tag: 'span', classes: ['Barei'], text: sexAge }),
        makeEl({ tag: 'span', text: weight })
    ];
    if (jockey) jockeyChildren.push(makeEl({ tag: 'a', text: jockey }));
    return makeEl({
        tag: 'dl',
        classes: dlClasses,
        children: [
            makeEl({ tag: 'dt', classes: ['orderfix'], text: waku }),
            makeEl({ tag: 'dt', classes: ['orderfix', 'Waku_Horse'], text: horseNo }),
            makeEl({ tag: 'dt', classes: ['HorseName'], children: nameChildren }),
            makeEl({ tag: 'dd', classes: ['Jockey'], children: jockeyChildren }),
            makeEl({
                tag: 'dd',
                classes: ['Past_Wrapper'],
                children: [makeEl({ tag: 'ul', classes: ['Past_Direction'], children: pasts })]
            })
        ]
    });
}

function runBookmarkletExtract(urlStr, horsesDls) {
    const src = fs.readFileSync(bookmarkletSrcPath, 'utf8');
    const startMarker = '/* === COMMON_EXTRACT_START === */';
    const endMarker = '/* === COMMON_EXTRACT_END === */';
    const s = src.indexOf(startMarker);
    const e = src.indexOf(endMarker);
    assert.ok(s !== -1 && e > s, 'COMMON_EXTRACT markers must exist in bookmarklet_src.js');
    const extractCode = src.slice(s + startMarker.length, e);

    const parsedUrl = new URL(urlStr);
    const docRoot = makeEl({
        tag: 'body',
        children: [
            makeEl({
                tag: 'div',
                classes: ['RaceList_NameBox'],
                children: [
                    makeEl({ tag: 'div', classes: ['RaceNum'], text: '11R' }),
                    makeEl({ tag: 'h1', classes: ['RaceName'], text: '架空ステークス' }),
                    makeEl({ tag: 'div', classes: ['RaceData01'], text: '15:40発走 / 芝2000m (左) / 天候:晴 / 良' }),
                    makeEl({ tag: 'div', classes: ['RaceData02'], text: '2回 東京 12日目 サラ系3歳以上 別定 5頭' })
                ]
            }),
            makeEl({ tag: 'div', classes: ['HorseList_Wrapper'], children: horsesDls })
        ]
    });
    const documentObj = {
        title: '架空ステークス | 2026年5月31日 東京11R',
        querySelector: (sel) => docRoot.querySelector(sel),
        querySelectorAll: (sel) => docRoot.querySelectorAll(sel)
    };
    const windowObj = {};
    const ctx = {
        window: windowObj,
        document: documentObj,
        location: {
            href: parsedUrl.href,
            hostname: parsedUrl.hostname,
            search: parsedUrl.search,
            hash: parsedUrl.hash
        },
        URL,
        URLSearchParams,
        Date,
        Array,
        Object,
        String,
        Number,
        Boolean,
        RegExp,
        Math,
        isNaN,
        isFinite,
        parseInt,
        parseFloat,
        encodeURIComponent
    };
    vm.createContext(ctx);
    const result = vm.runInContext(`(function(){${extractCode}\nreturn extractAtvData();})()`, ctx);
    assert.equal(typeof windowObj.extractAtvData, 'undefined', 'extractAtvData must not be exposed on window');
    assert.equal(typeof ctx.extractAtvData, 'undefined', 'extractAtvData must not leak to global');
    return result;
}

const fixture = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));
const baseline = JSON.parse(fs.readFileSync(baselinePath, 'utf8'));

// 1. 回帰テスト
test('fixture: 5 horses (1 scratched), 21 past races, 1 missing Front3F, 1 missing Back3F', () => {
    assert.equal(fixture.Schema, 'atv_v1');
    assert.equal(fixture.Horses.length, 5);
    let scratched = 0;
    let totalPast = 0;
    let missingFront = 0;
    let missingBack = 0;
    for (const h of fixture.Horses) {
        const hp = Object.keys(h)[0].split('_')[0];
        if (h[hp + '_IsScratched']) scratched++;
        const pasts = h[hp + '_PastRaces'];
        totalPast += pasts.length;
        for (const p of pasts) {
            const pp = Object.keys(p)[0].match(/^(H\d+_P\d+)_/)[1];
            if (p[pp + '_Front3F'] === null) missingFront++;
            if (p[pp + '_Back3F'] === null) missingBack++;
        }
    }
    assert.equal(scratched, 1);
    assert.equal(totalPast, 21);
    assert.equal(missingFront, 1);
    assert.equal(missingBack, 1);
});

test('regression: structured calculation matches v111 baseline exactly', () => {
    const actual = runStructuredPipeline(fixture);
    assert.deepStrictEqual(actual, baseline);
});

// 2. 入力検証テスト
const valSandbox = createSandbox();
loadScript(valSandbox.context, 'input-validation.js');
const validateAtvInput = valSandbox.windowObj.validateAtvInput;

test('validation: valid atv_v1 fixture returns no errors and no warnings', () => {
    const res = validateAtvInput(deepClone(fixture));
    assertIssueShape(res);
    assert.equal(res.errors.length, 0);
    assert.equal(res.warnings.length, 0);
});

test('validation: missing RC_Distance returns warning', () => {
    const data = deepClone(fixture);
    delete data.Race.RC_Distance;
    const res = validateAtvInput(data);
    assertIssueShape(res);
    assert.equal(res.errors.length, 0);
    assert.ok(res.warnings.some(w => w.code === 'MISSING_RACE_FIELD' && w.path === 'Race.RC_Distance'));
});

test('validation: missing each of the 6 required race conditions returns warning', () => {
    const fields = ['RC_Location', 'RC_TrackType', 'RC_Distance', 'RC_WeightRule', 'RC_ClassRank', 'RC_RaceMonth'];
    for (const field of fields) {
        const data = deepClone(fixture);
        delete data.Race[field];
        const res = validateAtvInput(data);
        assertIssueShape(res);
        assert.equal(res.errors.length, 0);
        assert.ok(res.warnings.some(w => w.code === 'MISSING_RACE_FIELD' && w.path === `Race.${field}`), `missing ${field}`);
    }
});

test('validation: duplicate horse number returns warning', () => {
    const data = deepClone(fixture);
    data.Horses[1].H02_HorseNo = 1;
    const res = validateAtvInput(data);
    assertIssueShape(res);
    assert.equal(res.errors.length, 0);
    assert.ok(res.warnings.some(w => w.code === 'DUPLICATE_HORSE_NO'));
});

test('validation: horse count mismatch returns warning', () => {
    const data = deepClone(fixture);
    data.Race.RC_HorseCount = 8;
    const res = validateAtvInput(data);
    assertIssueShape(res);
    assert.equal(res.errors.length, 0);
    assert.ok(res.warnings.some(w => w.code === 'HORSE_COUNT_MISMATCH' && w.path === 'Race.RC_HorseCount'));
});

test('validation: invalid horse prefix and past prefix return warning', () => {
    const data = deepClone(fixture);
    data.Horses[0].BAD_Key = 'x';
    data.Horses[1].H02_PastRaces[0].H99_P01_Extra = 'y';
    const res = validateAtvInput(data);
    assertIssueShape(res);
    assert.equal(res.errors.length, 0);
    assert.ok(res.warnings.some(w => w.code === 'INVALID_HORSE_PREFIX'));
    assert.ok(res.warnings.some(w => w.code === 'INVALID_PAST_PREFIX'));
});

test('validation: missing horse name returns warning', () => {
    const data = deepClone(fixture);
    data.Horses[0].H01_HorseName = '';
    const res = validateAtvInput(data);
    assertIssueShape(res);
    assert.equal(res.errors.length, 0);
    assert.ok(res.warnings.some(w => w.code === 'MISSING_HORSE_NAME' && w.path === 'Horses[0].H01_HorseName'));
});

test('validation: out-of-range past race values return warnings', () => {
    const data = deepClone(fixture);
    const p = data.Horses[0].H01_PastRaces[0];
    p.H01_P01_Front3F = 99.9;
    p.H01_P01_Back3F = 10.0;
    p.H01_P01_Distance = 5000;
    p.H01_P01_FinishRank = 99;
    const res = validateAtvInput(data);
    assertIssueShape(res);
    assert.equal(res.errors.length, 0);
    assert.ok(res.warnings.some(w => w.path.endsWith('H01_P01_Front3F')));
    assert.ok(res.warnings.some(w => w.path.endsWith('H01_P01_Back3F')));
    assert.ok(res.warnings.some(w => w.path.endsWith('H01_P01_Distance')));
    assert.ok(res.warnings.some(w => w.path.endsWith('H01_P01_FinishRank')));
});

test('validation: Meta.selfCheck non-zero missing counts return warnings', () => {
    const data = deepClone(fixture);
    data.Meta = {
        extractedAt: '2026-12-19T10:00:00.000Z',
        extractorVersion: 1,
        pageKind: 'jra_pc',
        sourceUrl: 'https://race.netkeiba.com/race/shutuba_past.html?race_id=202605021111',
        selfCheck: {
            horseCount: 5,
            scratchedCount: 1,
            pastRaceCount: 21,
            missingHorseFieldCount: 2,
            missingPastRaceFieldCount: 1
        }
    };
    const res = validateAtvInput(data);
    assertIssueShape(res);
    assert.equal(res.errors.length, 0);
    assert.ok(res.warnings.some(w => w.code === 'META_SELF_CHECK_MISSING_HORSE_FIELDS'));
    assert.ok(res.warnings.some(w => w.code === 'META_SELF_CHECK_MISSING_PAST_FIELDS'));
});

test('validation: Schema mismatch returns error', () => {
    const data = deepClone(fixture);
    data.Schema = 'atv_invalid';
    const res = validateAtvInput(data);
    assertIssueShape(res);
    assert.ok(res.errors.some(e => e.code === 'SCHEMA_MISMATCH' && e.path === 'Schema'));
});

test('validation: empty or missing Horses returns error', () => {
    const dataEmpty = deepClone(fixture);
    dataEmpty.Horses = [];
    const resEmpty = validateAtvInput(dataEmpty);
    assertIssueShape(resEmpty);
    assert.ok(resEmpty.errors.some(e => e.code === 'EMPTY_HORSES'));

    const dataMissing = deepClone(fixture);
    delete dataMissing.Horses;
    const resMissing = validateAtvInput(dataMissing);
    assertIssueShape(resMissing);
    assert.ok(resMissing.errors.some(e => e.code === 'MISSING_HORSES'));
});

// 3. Meta / selfCheck テスト（抽出器の外部公開なし）
test('bookmarklet Meta: pageKind and sanitized sourceUrl', () => {
    const cases = [
        ['https://race.netkeiba.com/race/shutuba_past.html?race_id=202605021111&rf=top#hash', 'jra_pc', 'https://race.netkeiba.com/race/shutuba_past.html?race_id=202605021111'],
        ['https://race.sp.netkeiba.com/?pid=shutuba_past&race_id=202605021111&foo=bar#sec', 'jra_sp', 'https://race.sp.netkeiba.com/?race_id=202605021111'],
        ['https://nar.netkeiba.com/race/shutuba_past.html?race_id=202644010111&utm=x', 'nar_pc', 'https://nar.netkeiba.com/race/shutuba_past.html?race_id=202644010111'],
        ['https://nar.sp.netkeiba.com/?pid=shutuba_past&race_id=202644010111#a', 'nar_sp', 'https://nar.sp.netkeiba.com/?race_id=202644010111'],
        ['https://example.com/page?foo=1#bar', 'unknown', 'https://example.com/page']
    ];
    for (const [url, expectedKind, expectedSource] of cases) {
        const extracted = runBookmarkletExtract(url, [buildHorseDl()]);
        assert.equal(extracted.Schema, 'atv_v1');
        assert.equal(extracted.Meta.extractorVersion, 1);
        assert.ok(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(extracted.Meta.extractedAt));
        assert.equal(extracted.Meta.pageKind, expectedKind);
        assert.equal(extracted.Meta.sourceUrl, expectedSource);
    }
});

test('bookmarklet selfCheck: normal DOM ignores missing Front3F/Back3F', () => {
    const horses = [
        buildHorseDl({
            waku: '1', horseNo: '1', horseName: 'ウマイチ', jockey: '騎手A',
            pasts: [
                buildPastLi({ f3f: '-', f3b: '34.5' }),
                buildPastLi({ f3f: '35.0', f3b: '-' })
            ]
        }),
        buildHorseDl({
            waku: '2', horseNo: '2', horseName: 'ウマニ', jockey: '騎手B',
            pasts: [buildPastLi()]
        }),
        buildHorseDl({
            waku: '3', horseNo: '3', horseName: 'ウマサン', cancelled: true, jockey: '',
            pasts: []
        })
    ];
    const extracted = runBookmarkletExtract('https://race.netkeiba.com/race/shutuba_past.html?race_id=202605021111', horses);
    assert.deepStrictEqual(JSON.parse(JSON.stringify(extracted.Meta.selfCheck)), {
        horseCount: 3,
        scratchedCount: 1,
        pastRaceCount: 3,
        missingHorseFieldCount: 0,
        missingPastRaceFieldCount: 0
    });
});

test('bookmarklet selfCheck: counts missing required horse and past fields', () => {
    const horses = [
        buildHorseDl({
            waku: '1', horseNo: '', horseName: '', jockey: '',
            pasts: [
                buildPastLi({ date: '', track: '', weight: '' })
            ]
        })
    ];
    const extracted = runBookmarkletExtract('https://race.netkeiba.com/race/shutuba_past.html?race_id=202605021111', horses);
    // Horse missing: HorseNo, HorseName, JockeyName = 3
    // Past missing: RaceDate ('不明'), Location ('不明'), TrackType (''), Distance (null), CarriedWeight (null) = 5
    assert.equal(extracted.Meta.selfCheck.horseCount, 1);
    assert.equal(extracted.Meta.selfCheck.scratchedCount, 0);
    assert.equal(extracted.Meta.selfCheck.pastRaceCount, 1);
    assert.equal(extracted.Meta.selfCheck.missingHorseFieldCount, 3);
    assert.equal(extracted.Meta.selfCheck.missingPastRaceFieldCount, 5);
});

// 4. ブックマークレット生成チェック
test('bookmarklet build check: bookmarklet.txt matches bookmarklet_src.js', () => {
    const out = execFileSync(process.execPath, [path.join(rootDir, 'tools', 'build-bookmarklets.mjs'), '--check'], {
        encoding: 'utf8'
    });
    assert.ok(out.includes('OK:'));
});

// 5. 表示エスケープテスト
test('ui escapeHtml: escapes HTML special chars and neutralizes XSS across renderers', () => {
    const sb = createSandbox();
    loadScript(sb.context, 'config.js');
    loadScript(sb.context, 'course.js');
    loadScript(sb.context, 'calculator.js');
    loadScript(sb.context, 'ui.js');
    const w = sb.windowObj;

    assert.equal(
        w.escapeHtml('<script>alert("x&y\'z")</script>'),
        '&lt;script&gt;alert(&quot;x&amp;y&#39;z&quot;)&lt;/script&gt;'
    );

    const xssPayload = '"><img src=x onerror=alert(1)>';
    const xssFixture = deepClone(fixture);
    xssFixture.Race.RC_Location = '東京';
    xssFixture.Horses[0].H01_HorseName = xssPayload;
    xssFixture.Horses[0].H01_PastRaces[0].H01_P01_Location = xssPayload;

    const target = {
        distance: 2000,
        trackType: '芝',
        location: xssPayload,
        weightRule: '別定',
        trackDetail: '標準',
        raceName: xssPayload,
        classRank: 'A',
        is2yo: false,
        raceMonth: 5,
        predictedPace: 'MIDDLE'
    };

    w.processedData = {};
    for (const id of ['00', '01', '02', '03', '04', '05']) {
        w.processedData[id] = { ...baseline.ratios[id], target };
    }
    w.processedData['02'].results[0].horseName = xssPayload;
    w.processedData['03'].results[0].horseName = xssPayload;
    w.processedData['02'].results[0].pastRaces[0].pLoc = xssPayload;

    const summary = w.renderSummaryBlockHTML(target, false, xssPayload, xssPayload, 'pace-on', xssPayload, []);
    const pace = w.renderPaceBlockHTML(target);
    const ranking = w.renderAvgRanking('02');
    const log = w.renderDetailedLog('02');
    w.renderScoreResultTable(
        baseline.scoreAnalysis.threshold_050.map(h => ({ ...h, horseName: xssPayload })),
        ['00', '01', '02', '03', '04', '05'],
        ['adjWeighted'],
        4
    );
    const score = sb.getEl('scoreResultContainer').innerHTML;
    const warnCard = w.renderValidationCardHTML({
        errors: [],
        warnings: [{ level: 'warning', code: 'TEST', message: xssPayload, path: xssPayload }]
    });
    const stopCard = w.renderValidationStopUI({
        errors: [{ level: 'error', code: 'TEST', message: xssPayload, path: xssPayload }],
        warnings: []
    });

    for (const [label, html] of [
        ['summary', summary],
        ['pace', pace],
        ['ranking', ranking],
        ['log', log],
        ['score', score],
        ['warnCard', warnCard],
        ['stopCard', stopCard]
    ]) {
        assert.ok(!html.includes('<img src=x'), `${label} leaked raw <img>`);
        assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;'), `${label} did not escape payload`);
    }

    assert.equal(w.renderValidationCardHTML({ errors: [], warnings: [] }), '');
    assert.equal(w.renderValidationCardHTML(null), '');
});

console.log(`\nSummary: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
