import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..');

const fixturePath = path.join(__dirname, 'fixtures', 'dummy_race.json');
const baselinePath = path.join(__dirname, 'expected', 'baseline.json');

const RATIOS = [
    { f: 0.0, b: 1.0, id: '00' },
    { f: 0.1, b: 0.9, id: '01' },
    { f: 0.2, b: 0.8, id: '02' },
    { f: 0.3, b: 0.7, id: '03' },
    { f: 0.4, b: 0.6, id: '04' },
    { f: 0.5, b: 0.5, id: '05' }
];

const EXPECTED_SCORE_PROFILE = {
    metrics: ['adjWeighted', 'adjCentral', 'weightedATV', 'centralATV'],
    ratios: ['00', '01', '02', '03', '04', '05'],
    threshold: 'ALL'
};

function createContext(loadUi = false) {
    const elements = new Map();
    const document = {
        getElementById(id) {
            if (!elements.has(id)) {
                elements.set(id, { id, innerHTML: '', value: '', classList: { add() {}, remove() {}, toggle() {} } });
            }
            return elements.get(id);
        },
        querySelectorAll() { return []; },
        createElement() { return { style: {}, textContent: '', appendChild() {} }; },
        body: { classList: { toggle() {} } }
    };
    const window = {
        document,
        addEventListener() {},
        alert(msg) { throw new Error('Unexpected alert: ' + msg); }
    };
    const sandbox = {
        window,
        document,
        console,
        Math,
        Date,
        JSON,
        Object,
        Array,
        String,
        Number,
        Boolean,
        RegExp,
        Error,
        Infinity,
        NaN,
        isNaN,
        parseInt,
        parseFloat
    };
    const ctx = vm.createContext(sandbox);
    const files = ['config.js', 'course.js', 'calculator.js'];
    if (loadUi) files.push('ui.js');
    for (const file of files) {
        const code = fs.readFileSync(path.join(repoRoot, file), 'utf8');
        vm.runInContext(code, ctx, { filename: file });
    }
    return { ctx, window, document };
}

// Mirrors main.js detectRaceMonthFromStructured for headless execution
function detectRaceMonthFromStructured(raceObj) {
    const is2yo = Boolean(raceObj && raceObj.RC_Is2Yo);
    const weekMonths = Array.isArray(raceObj && raceObj.RC_WeekMonths) ? raceObj.RC_WeekMonths : [];
    let raceMonth = null;
    if (is2yo && weekMonths.includes(9) && weekMonths.includes(10)) {
        throw new Error('2歳戦の9月/10月混在週のためヘッドレス実行では月を特定できません。');
    } else if (raceObj && raceObj.RC_RaceMonth) {
        raceMonth = raceObj.RC_RaceMonth;
    } else if (weekMonths.length > 0) {
        raceMonth = weekMonths[weekMonths.length - 1];
    } else {
        raceMonth = 11;
    }
    return { is2yo, month: raceMonth };
}

// Mirrors main.js buildTargetFromStructured
function buildTargetFromStructured(raceObj, monthData) {
    return {
        distance: raceObj.RC_Distance || 2000,
        trackType: raceObj.RC_TrackType || '芝',
        location: raceObj.RC_Location || '不明',
        weightRule: raceObj.RC_WeightRule || '馬齢',
        trackDetail: raceObj.RC_TrackDetail || '標準',
        raceName: raceObj.RC_RaceName || '',
        classRank: raceObj.RC_ClassRank || 'F',
        is2yo: monthData.is2yo,
        raceMonth: monthData.month
    };
}

function runStructuredInWindow(window, payload) {
    const monthData = detectRaceMonthFromStructured(payload.Race);
    const target = buildTargetFromStructured(payload.Race, monthData);

    let recommendedRatioId = '02';
    if (target.location && target.location !== '不明') {
        try {
            const tCourse = window.getCourseData(target.location, target.trackType, target.distance, target.classRank || 'F');
            if (tCourse && tCourse.ratioId) {
                recommendedRatioId = tCourse.ratioId;
            }
        } catch (e) {
        }
    }

    const predictedPace = window.analyzeRacePaceFromStructured(payload.Horses, target);
    target.predictedPace = predictedPace;

    const ratios = {};
    window.processedData = {};
    for (const ratio of RATIOS) {
        const data = window.calculateATVFromStructured(payload.Horses, target, ratio);
        window.processedData[ratio.id] = { ...data, target };
        ratios[ratio.id] = data;
    }

    const profile = window.ATV_CONFIG.AUTO_SCORE_PROFILE || EXPECTED_SCORE_PROFILE;
    const scoreAnalysis = window.computeScoreAnalysis(profile.metrics, profile.ratios, profile.threshold);

    return {
        target,
        recommendedRatioId,
        predictedPace,
        ratios,
        scoreAnalysis
    };
}

function toPlain(value) {
    return JSON.parse(JSON.stringify(value));
}

function clone(obj) {
    return JSON.parse(JSON.stringify(obj));
}

function replaceHorsePrefix(horseObj, fromPrefix, toPrefix) {
    const out = {};
    for (const [k, v] of Object.entries(horseObj)) {
        const nk = k.startsWith(fromPrefix + '_') ? toPrefix + k.slice(fromPrefix.length) : k;
        if (nk === toPrefix + '_PastRaces' && Array.isArray(v)) {
            out[nk] = v.map(pr => {
                const npr = {};
                for (const [pk, pv] of Object.entries(pr)) {
                    const npk = pk.startsWith(fromPrefix + '_') ? toPrefix + pk.slice(fromPrefix.length) : pk;
                    npr[npk] = pv;
                }
                return npr;
            });
        } else {
            out[nk] = v;
        }
    }
    return out;
}

function summarizeAbnormal(res) {
    const allAuditErrors = [];
    const perRatioSummary = {};
    for (const r of RATIOS) {
        const d = res.ratios[r.id];
        perRatioSummary[r.id] = {
            resultCount: d.results.length,
            horseNos: d.results.map(h => h.horseNo),
            horseNames: d.results.map(h => h.horseName),
            maxDisplayRaces: d.maxDisplayRaces,
            auditErrors: d.auditErrors,
            auditWarnings: d.auditWarnings
        };
        for (const err of d.auditErrors) {
            if (!allAuditErrors.includes(err)) allAuditErrors.push(err);
        }
    }
    return {
        target: res.target,
        recommendedRatioId: res.recommendedRatioId,
        predictedPace: res.predictedPace,
        allAuditErrors,
        perRatioSummary,
        ratio02: res.ratios['02'],
        scoreAnalysisCount: res.scoreAnalysis ? res.scoreAnalysis.length : 0
    };
}

const dummy = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));
const baseline = JSON.parse(fs.readFileSync(baselinePath, 'utf8'));

let passed = 0;
let failed = 0;

function test(name, fn) {
    try {
        fn();
        console.log(`PASS: ${name}`);
        passed++;
    } catch (err) {
        console.error(`FAIL: ${name}`);
        console.error(err && err.stack ? err.stack : err);
        failed++;
    }
}

// 1. Auto score profile configuration
test('config.js AUTO_SCORE_PROFILE matches required defaults', () => {
    const { window } = createContext(false);
    assert.deepStrictEqual(toPlain(window.ATV_CONFIG.AUTO_SCORE_PROFILE), EXPECTED_SCORE_PROFILE);
});

// 2. Normal 6 ratios, pace prediction, and score analysis against baseline
test('normal input matches baseline for all 6 ratios', () => {
    const { window } = createContext(false);
    const actual = toPlain(runStructuredInWindow(window, dummy));
    assert.deepStrictEqual(actual.target, baseline.normal.target);
    assert.strictEqual(actual.recommendedRatioId, baseline.normal.recommendedRatioId);
    for (const r of RATIOS) {
        assert.deepStrictEqual(actual.ratios[r.id], baseline.normal.ratios[r.id], `Mismatch in ratio ${r.id}`);
    }
});

test('normal input matches baseline for predictedPace and scoreAnalysis', () => {
    const { window } = createContext(false);
    const actual = toPlain(runStructuredInWindow(window, dummy));
    assert.strictEqual(actual.predictedPace, baseline.normal.predictedPace);
    assert.deepStrictEqual(actual.scoreAnalysis, baseline.normal.scoreAnalysis);
});

// 3. Determinism across repeated runs (same context and fresh context)
test('repeated execution produces identical results', () => {
    const { window } = createContext(false);
    const first = toPlain(runStructuredInWindow(window, clone(dummy)));
    const second = toPlain(runStructuredInWindow(window, clone(dummy)));
    assert.deepStrictEqual(second, first);

    const { window: freshWindow } = createContext(false);
    const third = toPlain(runStructuredInWindow(freshWindow, clone(dummy)));
    assert.deepStrictEqual(third, first);
});

// 4. Abnormal cases match recorded current behavior
const abnormalBuilders = {
    distanceMissing: () => {
        const p = clone(dummy);
        p.Race.RC_Distance = null;
        return p;
    },
    invalidPrefix: () => {
        const p = clone(dummy);
        p.Horses[0] = replaceHorsePrefix(p.Horses[0], 'H01', 'X01');
        return p;
    },
    duplicateHorseNo: () => {
        const p = clone(dummy);
        p.Horses[1].H02_HorseNo = 1;
        return p;
    },
    horseCountMismatch: () => {
        const p = clone(dummy);
        p.Race.RC_HorseCount = 10;
        return p;
    },
    zeroHorses: () => {
        const p = clone(dummy);
        p.Horses = [];
        return p;
    }
};

for (const [caseName, buildInput] of Object.entries(abnormalBuilders)) {
    test(`abnormal case "${caseName}" matches baseline behavior`, () => {
        const { window } = createContext(false);
        const actual = toPlain(summarizeAbnormal(runStructuredInWindow(window, buildInput())));
        assert.deepStrictEqual(actual, baseline.abnormal[caseName]);
    });
}

// 5. HTML escaping tests and initial UI state preservation
test('ui.js escapeHtml escapes special characters properly', () => {
    const { window } = createContext(true);
    assert.strictEqual(window.escapeHtml('<script>alert("x")</script> & \'y\''), '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;y&#39;');
    assert.strictEqual(window.escapeHtml(null), '');
    assert.strictEqual(window.escapeHtml(undefined), '');
    assert.strictEqual(window.escapeHtml(123), '123');
});

test('ui.js escapes untrusted input in all rendered HTML sections', () => {
    const { window, document } = createContext(true);
    const payload = clone(dummy);
    const xss = '<script>alert("x")</script>&\'test\'';
    const escapedXss = '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;&amp;&#39;test&#39;';

    payload.Horses[0].H01_HorseName = `テスト馬${xss}`;
    payload.Horses[0].H01_PastRaces[0].H01_P01_RaceDate = `04/12${xss}`;
    payload.Horses[0].H01_PastRaces[0].H01_P01_SurfaceCond = `良${xss}`;

    const run = runStructuredInWindow(window, payload);
    // Inject special characters into target/past location and excluded reason after course lookup
    run.target.location = xss;
    window.processedData['02'].target = run.target;
    const horse0Ratio02 = window.processedData['02'].results.find(h => h.horseNo === '1');
    assert.ok(horse0Ratio02, 'Expected horse #1 in ratio 02 results');
    const validRace = horse0Ratio02.pastRaces.find(r => r.valid);
    assert.ok(validRace, 'Expected at least one valid past race');
    validRace.pLoc = `場${xss}`;
    const excludedRace = horse0Ratio02.pastRaces.find(r => !r.valid);
    assert.ok(excludedRace, 'Expected at least one excluded past race');
    excludedRace.reason = `理由${xss}`;

    const summaryHtml = window.renderSummaryBlockHTML(run.target, false, '別定/ハンデ', '✓ ミドル', 'pace-on', `説明${xss}`, []);
    assert.ok(!summaryHtml.includes('<script>'));
    assert.ok(summaryHtml.includes(escapedXss));

    const paceHtml = window.renderPaceBlockHTML(run.target);
    assert.ok(!paceHtml.includes('<script>'));
    assert.ok(paceHtml.includes(`title="1. テスト馬${escapedXss}"`));
    assert.ok(paceHtml.includes(`>テスト馬${escapedXss}</span>`));

    const avgHtml = window.renderAvgRanking('02');
    assert.ok(!avgHtml.includes('<script>'));
    assert.ok(avgHtml.includes(`テスト馬${escapedXss}`));
    assert.ok(avgHtml.includes(`04/12${escapedXss}`));
    assert.ok(avgHtml.includes(`場${escapedXss}`));
    assert.ok(avgHtml.includes(`良${escapedXss}`));
    assert.ok(avgHtml.includes(`除外<br>(理由${escapedXss})`));

    const logHtml = window.renderDetailedLog('02');
    assert.ok(!logHtml.includes('<script>'));
    assert.ok(logHtml.includes(`(1) テスト馬${escapedXss}`));
    assert.ok(logHtml.includes(`<td>04/12${escapedXss}</td>`));
    assert.ok(logHtml.includes(`スキップ: 理由${escapedXss}`));

    window.renderScoreResultTable(run.scoreAnalysis, EXPECTED_SCORE_PROFILE.ratios, EXPECTED_SCORE_PROFILE.metrics, 4);
    const scoreHtml = document.getElementById('scoreResultContainer').innerHTML;
    assert.ok(!scoreHtml.includes('<script>'));
    assert.ok(scoreHtml.includes(`テスト馬${escapedXss}`));

    window.renderUI(run.target, true, [`監査エラー${xss}`]);
    const auditHtml = document.getElementById('resultArea').innerHTML;
    assert.ok(!auditHtml.includes('<script>'));
    assert.ok(auditHtml.includes(`監査エラー${escapedXss}`));
});

test('ui.js score block initial state remains unchecked and threshold 0.50', () => {
    const { window } = createContext(true);
    const html = window.renderScoreBlockHTML();
    assert.ok(html.includes('id="scoreThreshold" value="0.50"'));
    assert.ok(!/class="score-metric-cb"[^>]*checked/.test(html));
    assert.ok(!/class="score-ratio-cb"[^>]*checked/.test(html));
});

console.log(`\nSummary: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
