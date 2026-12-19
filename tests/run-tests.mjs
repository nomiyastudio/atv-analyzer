import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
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

function createContext(loadUi = false, extraFiles = []) {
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
        Set,
        Map,
        Infinity,
        NaN,
        isNaN,
        parseInt,
        parseFloat
    };
    const ctx = vm.createContext(sandbox);
    const files = ['config.js', 'version.js', 'course.js', 'calculator.js', 'analysis-core.js'];
    if (loadUi) files.push('ui.js');
    for (const ef of extraFiles) {
        if (!files.includes(ef)) files.push(ef);
    }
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

async function test(name, fn) {
    try {
        await fn();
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

function summarizeCoreAbnormal(res) {
    return {
        status: res.status,
        errorCodes: [...new Set(res.audit.errors.map(e => e.code))],
        warningCodes: [...new Set(res.audit.warnings.map(w => w.code))],
        ratio02HorseCount: res.ratios['02'] ? res.ratios['02'].horses.length : 0,
        ratio02HorseNos: res.ratios['02'] ? res.ratios['02'].horses.map(h => h.horseNo) : []
    };
}

function stripGeneratedAt(res) {
    const copy = toPlain(res);
    if (copy.meta) delete copy.meta.generatedAt;
    return copy;
}

// 4. Core result schema and parity with baseline.normal (strict & lenient)
test('runAtvAnalysis matches baseline.normal and atv_result_v1 schema', () => {
    const { window } = createContext(false);
    for (const strictness of ['strict', 'lenient']) {
        const res = toPlain(window.runAtvAnalysis(clone(dummy), { strictness }));
        assert.strictEqual(res.status, 'ok');
        assert.strictEqual(res.needsInput, null);
        assert.strictEqual(res.meta.resultSchema, 'atv_result_v1');
        assert.strictEqual(res.meta.inputSchema, 'atv_v1');
        assert.strictEqual(typeof res.meta.systemVersion, 'string');
        assert.ok(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(res.meta.generatedAt), 'generatedAt must be ISO 8601');
        assert.strictEqual(res.meta.options.strictness, strictness);
        assert.strictEqual(res.meta.options.useDynamicPace, true);
        assert.strictEqual(res.meta.options.recommendedRatioId, baseline.normal.recommendedRatioId);
        assert.deepStrictEqual(res.meta.options.scoreProfile, EXPECTED_SCORE_PROFILE);
        assert.strictEqual(res.race.raceId, dummy.Race.RC_RaceId);
        assert.strictEqual(res.race.location, dummy.Race.RC_Location);
        assert.strictEqual(res.target.predictedPace, baseline.normal.predictedPace);
        assert.deepStrictEqual(res.audit.errors, []);
        assert.deepStrictEqual(res.audit.warnings, []);
        assert.deepStrictEqual(res.scores.settings, EXPECTED_SCORE_PROFILE);
        assert.deepStrictEqual(res.scores.ranking, baseline.normal.scoreAnalysis);

        for (const r of RATIOS) {
            const expectedHorses = baseline.normal.ratios[r.id].results;
            const actualHorses = res.ratios[r.id].horses;
            assert.strictEqual(actualHorses.length, expectedHorses.length);
            for (let i = 0; i < expectedHorses.length; i++) {
                assert.strictEqual(actualHorses[i].horseNo, expectedHorses[i].horseNo);
                assert.strictEqual(actualHorses[i].horseName, expectedHorses[i].horseName);
                assert.strictEqual(actualHorses[i].validCount, expectedHorses[i].validCount);
                assert.deepStrictEqual(actualHorses[i].metrics, {
                    weightedATV: expectedHorses[i].weightedATV,
                    centralATV: expectedHorses[i].centralATV,
                    adjWeighted: expectedHorses[i].adjWeighted,
                    adjCentral: expectedHorses[i].adjCentral
                });
                assert.deepStrictEqual(actualHorses[i].ranks, {
                    weightedRank: expectedHorses[i].weightedRank,
                    centralRank: expectedHorses[i].centralRank,
                    adjWeightedRank: expectedHorses[i].adjWeightedRank,
                    adjCentralRank: expectedHorses[i].adjCentralRank
                });
                assert.strictEqual(actualHorses[i].pastRaces.length, expectedHorses[i].pastRaces.filter(p => p.valid).length);
                assert.strictEqual(actualHorses[i].excludedPastRaces.length, expectedHorses[i].pastRaces.filter(p => !p.valid).length);
            }
        }
    }
});

// 5. Abnormal cases (strict & lenient) match Part 2 expectations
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
    test(`abnormal case "${caseName}" matches strict/lenient expectations`, () => {
        const { window } = createContext(false);
        const strictActual = toPlain(summarizeCoreAbnormal(window.runAtvAnalysis(buildInput(), { strictness: 'strict' })));
        const lenientActual = toPlain(summarizeCoreAbnormal(window.runAtvAnalysis(buildInput(), { strictness: 'lenient' })));
        assert.deepStrictEqual(strictActual, baseline.abnormal[caseName].strict);
        assert.deepStrictEqual(lenientActual, baseline.abnormal[caseName].lenient);
    });
}

test('audit entries have level/code/message/path and cover schema, mixed prefix, required race fields, and ranges', () => {
    const { window } = createContext(false);

    // Schema mismatch
    const badSchema = window.runAtvAnalysis({ Schema: 'bad_v0', Race: {}, Horses: [] }, { strictness: 'lenient' });
    assert.strictEqual(badSchema.status, 'error');
    assert.strictEqual(badSchema.audit.errors[0].code, 'INVALID_SCHEMA');
    for (const key of ['level', 'code', 'message', 'path']) {
        assert.ok(key in badSchema.audit.errors[0]);
    }

    // Mixed prefix causing missing horse name
    const mixed = clone(dummy);
    mixed.Horses[0].X01_HorseName = mixed.Horses[0].H01_HorseName;
    delete mixed.Horses[0].H01_HorseName;
    const mixedRes = window.runAtvAnalysis(mixed, { strictness: 'strict' });
    assert.strictEqual(mixedRes.status, 'ok');
    const mixedCodes = mixedRes.audit.warnings.map(w => w.code);
    assert.ok(mixedCodes.includes('INVALID_HORSE_PREFIX'));
    assert.ok(mixedCodes.includes('MISSING_HORSE_NAME'));

    // Missing required race fields: strict stops, lenient warns & falls back
    const missingRace = clone(dummy);
    delete missingRace.Race.RC_Location;
    delete missingRace.Race.RC_TrackType;
    delete missingRace.Race.RC_Distance;
    delete missingRace.Race.RC_WeightRule;
    delete missingRace.Race.RC_ClassRank;
    delete missingRace.Race.RC_RaceMonth;
    missingRace.Race.RC_WeekMonths = [];

    const mrStrict = window.runAtvAnalysis(missingRace, { strictness: 'strict' });
    assert.strictEqual(mrStrict.status, 'error');
    const errCodes = mrStrict.audit.errors.map(e => e.code);
    for (const c of ['MISSING_RACE_LOCATION', 'MISSING_RACE_TRACK_TYPE', 'MISSING_RACE_DISTANCE', 'MISSING_RACE_WEIGHT_RULE', 'MISSING_RACE_CLASS_RANK', 'MISSING_RACE_MONTH']) {
        assert.ok(errCodes.includes(c), `Missing error code ${c}`);
    }

    const mrLenient = window.runAtvAnalysis(missingRace, { strictness: 'lenient' });
    assert.strictEqual(mrLenient.status, 'ok');
    const warnCodes = mrLenient.audit.warnings.map(w => w.code);
    for (const c of ['MISSING_RACE_LOCATION', 'MISSING_RACE_TRACK_TYPE', 'MISSING_RACE_DISTANCE', 'MISSING_RACE_WEIGHT_RULE', 'MISSING_RACE_CLASS_RANK', 'MISSING_RACE_MONTH']) {
        assert.ok(warnCodes.includes(c), `Missing warning code ${c}`);
    }

    // Out-of-range numeric values & missing past-race fields
    const outRange = clone(dummy);
    outRange.Horses[0].H01_Age = 20;
    outRange.Horses[0].H01_CarriedWeight = 80;
    outRange.Horses[0].H01_PastRaces[0].H01_P01_Front3F = 10.0;
    outRange.Horses[0].H01_PastRaces[0].H01_P01_Back3F = 99.0;
    outRange.Horses[0].H01_PastRaces[0].H01_P01_Distance = null;
    const orRes = window.runAtvAnalysis(outRange, { strictness: 'strict' });
    assert.strictEqual(orRes.status, 'ok');
    const orWarnCodes = orRes.audit.warnings.map(w => w.code);
    assert.ok(orWarnCodes.includes('OUT_OF_RANGE_HORSE_AGE'));
    assert.ok(orWarnCodes.includes('OUT_OF_RANGE_CARRIED_WEIGHT'));
    assert.ok(orWarnCodes.includes('OUT_OF_RANGE_FRONT3F'));
    assert.ok(orWarnCodes.includes('OUT_OF_RANGE_BACK3F'));
    assert.ok(orWarnCodes.includes('MISSING_PAST_RACE_DISTANCE'));
});

test('consecutive core runs with different races do not leak state', () => {
    const { window } = createContext(false);
    const raceB = clone(dummy);
    raceB.Race.RC_RaceId = '202606020211';
    raceB.Race.RC_Location = '中山';
    raceB.Race.RC_Distance = 1600;
    raceB.Horses[0].H01_HorseName = 'ベガテスト';

    const firstA = stripGeneratedAt(window.runAtvAnalysis(clone(dummy)));
    const runB = stripGeneratedAt(window.runAtvAnalysis(raceB, {
        ratios: ['01', '03'],
        useDynamicPace: false,
        scoreProfile: { metrics: ['centralATV'], ratios: ['01', '03'], threshold: '1.00' }
    }));
    const secondA = stripGeneratedAt(window.runAtvAnalysis(clone(dummy)));

    assert.strictEqual(runB.race.location, '中山');
    assert.deepStrictEqual(Object.keys(runB.ratios), ['01', '03']);
    assert.strictEqual(runB.meta.options.useDynamicPace, false);
    assert.strictEqual(runB.meta.options.scoreProfile.threshold, '1.00');
    assert.deepStrictEqual(secondA, firstA);
    assert.deepStrictEqual(toPlain(window.processedData), {});
    assert.strictEqual(window.useDynamicPace, true);
});

test('2yo mixed Sep/Oct week returns needs_input in core and accepts raceMonthOverride', () => {
    const { window } = createContext(false);
    const race2yo = clone(dummy);
    race2yo.Race.RC_Is2Yo = true;
    race2yo.Race.RC_WeekMonths = [9, 10];
    race2yo.Race.RC_RaceMonth = null;

    const needs = toPlain(window.runAtvAnalysis(race2yo));
    assert.strictEqual(needs.status, 'needs_input');
    assert.strictEqual(needs.needsInput.code, 'AMBIGUOUS_2YO_RACE_MONTH');
    assert.deepStrictEqual(needs.needsInput.choices, [9, 10]);

    const sep = window.runAtvAnalysis(race2yo, { raceMonthOverride: 9 });
    assert.strictEqual(sep.status, 'ok');
    assert.strictEqual(sep.target.raceMonth, 9);

    const oct = window.runAtvAnalysis(race2yo, { raceMonthOverride: 10 });
    assert.strictEqual(oct.status, 'ok');
    assert.strictEqual(oct.target.raceMonth, 10);

    const bad = window.runAtvAnalysis(race2yo, { raceMonthOverride: 13 });
    assert.strictEqual(bad.status, 'error');
    assert.strictEqual(bad.audit.errors[0].code, 'INVALID_RACE_MONTH_OVERRIDE');
});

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

// 6. Part 2c UI integration & existing routes tests (mock DOM, synchronous setTimeout)
function createFullUiContext() {
    const elements = new Map();
    const makeClassList = () => {
        const set = new Set();
        return {
            add(c) { set.add(c); },
            remove(c) { set.delete(c); },
            toggle(c, force) {
                if (force === undefined) {
                    if (set.has(c)) { set.delete(c); return false; }
                    set.add(c); return true;
                }
                if (force) set.add(c); else set.delete(c);
                return Boolean(force);
            },
            contains(c) { return set.has(c); }
        };
    };
    const makeElement = (id) => ({
        id,
        innerHTML: '',
        innerText: '',
        value: '',
        checked: false,
        disabled: false,
        style: {},
        classList: makeClassList(),
        click() {},
        setAttribute() {},
        getAttribute() { return ''; }
    });

    const metricCbs = ['adjWeighted', 'adjCentral', 'weightedATV', 'centralATV'].map(v => ({ value: v, checked: false }));
    const ratioCbs = ['00', '01', '02', '03', '04', '05'].map(v => ({ value: v, checked: false }));
    const alerts = [];
    const downloads = [];

    const document = {
        getElementById(id) {
            if (!elements.has(id)) {
                const el = makeElement(id);
                if (id === 'month-prompt-modal') el.classList.add('hidden-element');
                if (id === 'scoreThreshold') el.value = '0.50';
                elements.set(id, el);
            }
            return elements.get(id);
        },
        querySelectorAll(sel) {
            if (sel === '.score-metric-cb:checked') return metricCbs.filter(c => c.checked);
            if (sel === '.score-ratio-cb:checked') return ratioCbs.filter(c => c.checked);
            if (sel === '.score-metric-cb') return metricCbs;
            if (sel === '.score-ratio-cb') return ratioCbs;
            return [];
        },
        createElement(tag) {
            const el = makeElement(tag);
            if (tag === 'a') {
                el.click = function () { downloads.push({ download: el.download, href: el.href }); };
            }
            return el;
        },
        body: {
            classList: makeClassList(),
            appendChild() {},
            removeChild() {}
        }
    };

    const location = { search: '', hash: '', pathname: '/atv-analyzer/' };
    const history = {
        replaceState(_s, _t, url) {
            location.hash = '';
            location.search = '';
            if (url) location.pathname = url;
        }
    };
    const window = {
        document,
        location,
        history,
        addEventListener() {},
        alert(msg) { alerts.push(msg); }
    };

    const sandbox = {
        window,
        document,
        location,
        history,
        URLSearchParams,
        TextDecoder,
        TextEncoder,
        Blob,
        URL: { createObjectURL: () => 'blob:mock', revokeObjectURL: () => {} },
        atob: (s) => Buffer.from(s, 'base64').toString('binary'),
        btoa: (s) => Buffer.from(s, 'binary').toString('base64'),
        setTimeout: (fn) => { fn(); return 0; },
        clearInterval: () => {},
        setInterval: () => 0,
        FileReader: class {
            readAsText(file) {
                this.onload({ target: { result: file._content, textContent: file._content } });
            }
        },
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
        Set,
        Map,
        Uint8Array,
        Infinity,
        NaN,
        isNaN,
        parseInt,
        parseFloat
    };
    const ctx = vm.createContext(sandbox);
    const files = ['config.js', 'version.js', 'course.js', 'parser.js', 'calculator.js', 'analysis-core.js', 'ui.js', 'main.js'];
    for (const file of files) {
        const code = fs.readFileSync(path.join(repoRoot, file), 'utf8');
        vm.runInContext(code, ctx, { filename: file });
    }
    return { window, document, alerts, downloads, metricCbs, ratioCbs };
}

await test('main.js structured UI run via core renders normal data, supports togglePaceMode, and keeps defaults', async () => {
    const { window, document, alerts, metricCbs, ratioCbs } = createFullUiContext();
    window.switchInputMode('json');
    document.getElementById('dataInput').value = JSON.stringify(dummy);

    await window.runAnalysis();
    assert.deepStrictEqual(alerts, []);
    assert.strictEqual(window.globalRatioId, '02');
    assert.strictEqual(window.lastAnalysisResult.status, 'ok');
    assert.strictEqual(document.getElementById('resultArea').innerHTML.includes('入力データの警告'), false);
    assert.ok(document.getElementById('tableContainer').innerHTML.includes('アストラウィンド'));
    assert.ok(document.getElementById('resultArea').innerHTML.includes('id="scoreThreshold" value="0.50"'));

    // Toggle pace mode preserves selected ratio and score settings
    window.globalRatioId = '04';
    metricCbs[0].checked = true;
    ratioCbs[4].checked = true;
    document.getElementById('scoreThreshold').value = 'ALL';
    window.togglePaceMode();
    assert.strictEqual(window.useDynamicPace, false);
    assert.strictEqual(window.globalRatioId, '04');
    assert.strictEqual(metricCbs[0].checked, true);
    assert.strictEqual(ratioCbs[4].checked, true);
    assert.strictEqual(document.getElementById('scoreThreshold').value, 'ALL');
    assert.strictEqual(window.lastAnalysisResult.meta.options.useDynamicPace, false);
});

await test('main.js 2yo mixed week opens month modal and completes after resolveMonth', async () => {
    const { window, document, alerts } = createFullUiContext();
    const race2yo = clone(dummy);
    race2yo.Race.RC_Is2Yo = true;
    race2yo.Race.RC_WeekMonths = [9, 10];
    race2yo.Race.RC_RaceMonth = null;

    window.switchInputMode('json');
    document.getElementById('dataInput').value = JSON.stringify(race2yo);

    const runPromise = window.runAnalysis();
    assert.strictEqual(document.getElementById('month-prompt-modal').classList.contains('hidden-element'), false);
    window.resolveMonth(10);
    await runPromise;

    assert.deepStrictEqual(alerts, []);
    assert.strictEqual(document.getElementById('month-prompt-modal').classList.contains('hidden-element'), true);
    assert.strictEqual(window.lastAnalysisResult.status, 'ok');
    assert.strictEqual(window.lastAnalysisResult.target.raceMonth, 10);
});

await test('main.js lenient UI shows warning card for non-fatal issues and stops on zeroHorses', async () => {
    const { window, document, alerts } = createFullUiContext();

    const dup = clone(dummy);
    dup.Horses[1].H02_HorseNo = 1;
    window.switchInputMode('json');
    document.getElementById('dataInput').value = JSON.stringify(dup);
    await window.runAnalysis();
    assert.deepStrictEqual(alerts, []);
    assert.strictEqual(window.lastAnalysisResult.status, 'ok');
    assert.ok(document.getElementById('resultArea').innerHTML.includes('入力データの警告'));
    assert.ok(document.getElementById('tableContainer').innerHTML.includes('アストラウィンド'));

    const zero = clone(dummy);
    zero.Horses = [];
    document.getElementById('dataInput').value = JSON.stringify(zero);
    await window.runAnalysis();
    assert.strictEqual(window.lastAnalysisResult.status, 'error');
    assert.ok(document.getElementById('resultArea').innerHTML.includes('解析停止'));
});

await test('main.js legacy manual input, bookmarklet hash, saveProject, and loadProject routes remain functional', async () => {
    const { window, document, alerts, downloads } = createFullUiContext();

    // Legacy route
    const d1 = [
        '2回 東京 6日目',
        '11R',
        'ダミー特別',
        '15:40発走 芝2000m (左)',
        '1\t1',
        'テストアルファ',
        '牡4 57.0 仮想太郎',
        '1\t2',
        'テストベータ',
        '牝4 55.0 仮想次郎'
    ].join('\n');
    const d2 = [
        '1\t1\t--',
        'テストアルファ',
        '牡4 57.0 仮想太郎',
        '04/12 東京 芝2000 良 14頭 1着',
        '前 35.1 (1-1-1-1) 後 34.8',
        '1\t2\t--',
        'テストベータ',
        '牝4 55.0 仮想次郎',
        '04/05 阪神 芝1800 良 14頭 2着',
        '前 35.3 (3-3-3-2) 後 34.4'
    ].join('\n');
    window.switchInputMode('legacy');
    document.getElementById('data1').value = d1;
    document.getElementById('data2').value = d2;
    await window.runAnalysis();
    assert.deepStrictEqual(alerts, []);
    assert.ok(document.getElementById('tableContainer').innerHTML.includes('テストアルファ'));

    // Bookmarklet hash decode & apply
    const b64url = Buffer.from(JSON.stringify(dummy), 'utf8').toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const decoded = window.decodeBmHashPayload('#bm=' + b64url);
    assert.ok(decoded && decoded.Schema === 'atv_v1');
    const applied = window.applyBookmarkletPayload(decoded);
    assert.strictEqual(applied, true);
    assert.strictEqual(window.currentInputMode, 'json');

    // saveProject in JSON mode
    window.saveProject();
    assert.strictEqual(downloads.length, 1);
    assert.strictEqual(downloads[0].download, 'ATV_東京_11R_ダミー特別_20260510.json');

    // loadProject switches mode and runs analysis
    const event = { target: { files: [{ _content: JSON.stringify(dummy) }], value: 'x' } };
    window.loadProject(event);
    assert.strictEqual(window.currentInputMode, 'json');
    assert.strictEqual(event.target.value, '');
    assert.strictEqual(window.lastAnalysisResult.status, 'ok');
});

// 7. Part 3a bookmarklet extractor Meta / selfCheck / build check tests
function loadExtractorContext(href = 'https://race.netkeiba.com/race/newspaper.html?race_id=202605010111&rf=top&token=secret#frag', mockDlList = []) {
    const parsedUrl = new URL(href);
    const alerts = [];
    const location = {
        href: parsedUrl.href,
        hostname: parsedUrl.hostname,
        origin: parsedUrl.origin,
        pathname: parsedUrl.pathname,
        search: parsedUrl.search
    };
    const document = {
        title: '2026年5月10日 東京11R ダミー特別(G3)',
        querySelectorAll(sel) {
            if (sel === 'div.HorseList_Wrapper > dl.HorseList') return mockDlList;
            return [];
        },
        querySelector() { return null; },
        getElementById() { return null; },
        createElement() { return { style: {}, textContent: '', setAttribute() {}, appendChild() {} }; },
        body: { appendChild() {}, removeChild() {} }
    };
    const window = {
        __ATV_EXTRACT_ONLY__: true,
        document,
        location,
        open() { throw new Error('window.open must not be called in extract-only mode'); },
        addEventListener() {},
        removeEventListener() {},
        alert(msg) { alerts.push(msg); }
    };
    const ctx = vm.createContext({
        window,
        document,
        location,
        URL,
        URLSearchParams,
        Date,
        JSON,
        Object,
        Array,
        String,
        Number,
        Boolean,
        RegExp,
        Error,
        isFinite,
        isNaN,
        parseInt,
        parseFloat,
        encodeURIComponent,
        alert: window.alert,
        navigator: {}
    });
    const code = fs.readFileSync(path.join(repoRoot, 'bookmarklet_src.js'), 'utf8');
    vm.runInContext(code, ctx, { filename: 'bookmarklet_src.js' });
    return { window, alerts, location };
}

function makeMockDl({ horseNo, waku, name, sexAge, weight, isScratched = false, pastRaces = [] }) {
    const makeEl = (text, cls = '', href = '') => ({
        textContent: text,
        className: cls,
        classList: { contains: (c) => cls.split(/\s+/).includes(c) },
        getAttribute: (k) => (k === 'href' ? href : ''),
        querySelector: () => null,
        querySelectorAll: () => [],
        cloneNode: () => ({ textContent: text, querySelector: () => null })
    });
    const pastLis = pastRaces.map(pr => ({
        querySelector(sel) {
            if (sel === 'span.Data01') return makeEl(pr.data01 || '');
            if (sel === 'span.Data09') return makeEl(pr.data09 || '');
            if (sel === 'span.Data11') return makeEl(pr.data11 || '');
            if (sel === 'span.Data15') return makeEl(pr.data15 || '');
            if (sel === 'span.Data19') return makeEl(pr.data19 || '');
            if (sel === 'span.Data21') return makeEl(pr.data21 || '');
            return null;
        },
        querySelectorAll() { return []; }
    }));
    const jockeyDd = {
        textContent: '',
        querySelector(sel) {
            if (sel === 'span.Barei') return makeEl(sexAge || '');
            return null;
        },
        querySelectorAll(sel) {
            if (sel === ':scope > span') return [makeEl(weight || '', '')];
            return [];
        }
    };
    return {
        textContent: '',
        classList: { contains: (c) => (c === 'Cancel' && isScratched) },
        querySelector(sel) {
            if (sel === 'dt.Waku_Horse') return makeEl(horseNo !== undefined && horseNo !== null ? String(horseNo) : '');
            if (sel === 'dt.orderfix:not(.Waku_Horse)') return makeEl(waku !== undefined && waku !== null ? String(waku) : '');
            if (sel === 'dt.HorseName a') return makeEl(name || '', '', '/horse/2022100001');
            if (sel === 'dd.Jockey') return jockeyDd;
            return null;
        },
        querySelectorAll(sel) {
            if (sel === 'dd.Past_Wrapper > ul.Past_Direction > li.Past') return pastLis;
            return [];
        }
    };
}

await test('bookmarklet_src.js exposes ATV_EXTRACTOR, detects pageKind, sanitizes sourceUrl, and counts selfCheck accurately', () => {
    const mockDls = [
        makeMockDl({
            horseNo: 1, waku: 1, name: '正常馬', sexAge: '牡4 鹿毛', weight: '57.0',
            pastRaces: [
                { data01: '04/12 東京 11R', data09: '芝2000', data11: '良', data15: '57.0', data19: '35.1', data21: '34.8' },
                { data01: '不明', data09: '', data11: '良', data15: '57.0', data19: '35.1', data21: '34.8' }
            ]
        }),
        makeMockDl({
            horseNo: 2, waku: 2, name: '', sexAge: '牝4', weight: '55.0',
            pastRaces: [
                { data01: '03/15 中山 10R', data09: '芝1800', data11: '良', data15: '55.0', data19: '35.2', data21: '34.9' }
            ]
        }),
        makeMockDl({
            horseNo: 3, waku: 3, name: '取消馬', sexAge: '牡5', weight: '58.0', isScratched: true,
            pastRaces: [
                { data01: '不明', data09: '', data11: '良', data15: '58.0', data19: '35.5', data21: '35.0' }
            ]
        })
    ];
    const { window, alerts } = loadExtractorContext(
        'https://race.netkeiba.com/race/newspaper.html?race_id=202605010111&rf=top&secret=abc#section',
        mockDls
    );
    assert.deepStrictEqual(alerts, []);
    assert.ok(window.ATV_EXTRACTOR && window.ATV_EXTRACTOR.version === 1);

    const extracted = toPlain(window.ATV_EXTRACTOR.extractAtvData());
    assert.strictEqual(extracted.Schema, 'atv_v1');
    assert.ok(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(extracted.Meta.extractedAt));
    assert.strictEqual(extracted.Meta.extractorVersion, 1);
    assert.strictEqual(extracted.Meta.pageKind, 'jra_pc');
    assert.strictEqual(extracted.Meta.sourceUrl, 'https://race.netkeiba.com/race/newspaper.html?race_id=202605010111');
    assert.deepStrictEqual(extracted.Meta.selfCheck, {
        horseCount: 3,
        scratchedCount: 1,
        pastRaceCount: 4,
        missingHorseFieldCount: 1,
        missingPastRaceFieldCount: 1
    });

    // Verify all 4 pageKind variants
    assert.strictEqual(loadExtractorContext('https://race.sp.netkeiba.com/?race_id=1').window.ATV_EXTRACTOR.detectPageKind(), 'jra_sp');
    assert.strictEqual(loadExtractorContext('https://nar.netkeiba.com/?race_id=1').window.ATV_EXTRACTOR.detectPageKind(), 'nar_pc');
    assert.strictEqual(loadExtractorContext('https://nar.sp.netkeiba.com/?race_id=1').window.ATV_EXTRACTOR.detectPageKind(), 'nar_sp');
    assert.strictEqual(loadExtractorContext('https://example.com/test?foo=bar').window.ATV_EXTRACTOR.buildSanitizedSourceUrl(), 'https://example.com/test');
});

await test('analysis-core.js accepts JSON with and without Meta and warns on Meta.selfCheck issues', () => {
    const { window } = createContext(false);

    const withoutMeta = clone(dummy);
    const resWithout = stripGeneratedAt(window.runAtvAnalysis(withoutMeta, { strictness: 'strict' }));
    assert.strictEqual(resWithout.status, 'ok');
    assert.deepStrictEqual(resWithout.audit.warnings, []);

    const withGoodMeta = clone(dummy);
    withGoodMeta.Meta = {
        extractedAt: '2026-12-19T07:55:00.000Z',
        extractorVersion: 1,
        pageKind: 'jra_pc',
        sourceUrl: 'https://race.netkeiba.com/race/newspaper.html?race_id=202605010111',
        selfCheck: {
            horseCount: 5,
            scratchedCount: 1,
            pastRaceCount: 21,
            missingHorseFieldCount: 0,
            missingPastRaceFieldCount: 0
        }
    };
    const resWithGood = stripGeneratedAt(window.runAtvAnalysis(withGoodMeta, { strictness: 'strict' }));
    assert.deepStrictEqual(resWithGood, resWithout);

    const withBadMeta = clone(withGoodMeta);
    withBadMeta.Meta.selfCheck = {
        horseCount: 4,
        scratchedCount: 0,
        pastRaceCount: 19,
        missingHorseFieldCount: 2,
        missingPastRaceFieldCount: 3
    };
    const resWithBad = window.runAtvAnalysis(withBadMeta, { strictness: 'strict' });
    assert.strictEqual(resWithBad.status, 'ok');
    const codes = resWithBad.audit.warnings.map(w => w.code);
    for (const c of [
        'META_SELF_CHECK_MISSING_HORSE_FIELDS',
        'META_SELF_CHECK_MISSING_PAST_RACE_FIELDS',
        'META_SELF_CHECK_HORSE_COUNT_MISMATCH',
        'META_SELF_CHECK_SCRATCHED_COUNT_MISMATCH',
        'META_SELF_CHECK_PAST_RACE_COUNT_MISMATCH'
    ]) {
        assert.ok(codes.includes(c), `Expected warning ${c}`);
    }
});

await test('tools/build-bookmarklets.mjs --check exits 0', () => {
    const res = spawnSync(process.execPath, [path.join(repoRoot, 'tools', 'build-bookmarklets.mjs'), '--check'], { encoding: 'utf8' });
    assert.strictEqual(res.status, 0, res.stderr || res.stdout);
});

// 8. Part 3b normalization and atv_v2 tests
const dummyV2Path = path.join(__dirname, 'fixtures', 'dummy_race_v2.json');
const dummyV2 = JSON.parse(fs.readFileSync(dummyV2Path, 'utf8'));

await test('atv_v2 fixture preserves all 87 fields and matches atv_v1 analysis results identically', () => {
    const { window } = createContext(false);

    // Field count & lossless conversion check
    const converted = toPlain(window.convertAtvV1ToV2(clone(dummy)));
    assert.deepStrictEqual(converted, dummyV2);
    assert.strictEqual(Object.keys(dummy.Race).length, 23);
    assert.strictEqual(Object.keys(dummyV2.race).length, 23);
    assert.strictEqual(Object.keys(dummy.Horses[0]).length, 33);
    assert.strictEqual(Object.keys(dummyV2.horses[0]).length, 33);
    assert.strictEqual(Object.keys(dummy.Horses[0].H01_PastRaces[0]).length, 31);
    assert.strictEqual(Object.keys(dummyV2.horses[0].pastRaces[0]).length, 31);

    // Exact parity across strict / lenient / dynamicPace off / custom options
    const optionSets = [
        { strictness: 'strict' },
        { strictness: 'lenient' },
        { strictness: 'strict', useDynamicPace: false },
        { ratios: ['01', '03', '05'], scoreProfile: { metrics: ['adjWeighted', 'centralATV'], ratios: ['01', '03', '05'], threshold: '1.00' } }
    ];
    for (const opts of optionSets) {
        const resV1 = stripGeneratedAt(window.runAtvAnalysis(clone(dummy), opts));
        const resV2 = stripGeneratedAt(window.runAtvAnalysis(clone(dummyV2), opts));
        assert.strictEqual(resV1.meta.inputSchema, 'atv_v1');
        assert.strictEqual(resV2.meta.inputSchema, 'atv_v2');
        delete resV1.meta.inputSchema;
        delete resV2.meta.inputSchema;
        assert.deepStrictEqual(resV2, resV1);
    }
});

await test('atv_v2 handles abnormal cases, 2yo needs_input, and meta.selfCheck warnings', () => {
    const { window } = createContext(false);

    // distance missing
    const distMissing = clone(dummyV2);
    distMissing.race.distance = null;
    const dmStrict = window.runAtvAnalysis(distMissing, { strictness: 'strict' });
    assert.strictEqual(dmStrict.status, 'error');
    assert.ok(dmStrict.audit.errors.some(e => e.code === 'MISSING_RACE_DISTANCE'));
    const dmLenient = window.runAtvAnalysis(distMissing, { strictness: 'lenient' });
    assert.strictEqual(dmLenient.status, 'ok');
    assert.ok(dmLenient.audit.warnings.some(w => w.code === 'MISSING_RACE_DISTANCE'));

    // duplicate horseNo & horseCount mismatch
    const warnCase = clone(dummyV2);
    warnCase.race.horseCount = 9;
    warnCase.horses[1].horseNo = 1;
    const warnRes = window.runAtvAnalysis(warnCase, { strictness: 'strict' });
    assert.strictEqual(warnRes.status, 'ok');
    const warnCodes = warnRes.audit.warnings.map(w => w.code);
    assert.ok(warnCodes.includes('HORSE_COUNT_MISMATCH'));
    assert.ok(warnCodes.includes('DUPLICATE_HORSE_NO'));

    // zero horses
    const zero = clone(dummyV2);
    zero.horses = [];
    const zeroRes = window.runAtvAnalysis(zero, { strictness: 'lenient' });
    assert.strictEqual(zeroRes.status, 'error');
    assert.ok(zeroRes.audit.errors.some(e => e.code === 'NO_HORSES'));

    // 2yo mixed week
    const race2yo = clone(dummyV2);
    race2yo.race.is2Yo = true;
    race2yo.race.weekMonths = [9, 10];
    race2yo.race.raceMonth = null;
    const needs = window.runAtvAnalysis(race2yo);
    assert.strictEqual(needs.status, 'needs_input');
    assert.strictEqual(needs.needsInput.code, 'AMBIGUOUS_2YO_RACE_MONTH');
    const resolved = window.runAtvAnalysis(race2yo, { raceMonthOverride: 10 });
    assert.strictEqual(resolved.status, 'ok');
    assert.strictEqual(resolved.target.raceMonth, 10);

    // meta.selfCheck warnings on v2
    const withBadMeta = clone(dummyV2);
    withBadMeta.meta = {
        extractedAt: '2026-12-19T07:55:00.000Z',
        extractorVersion: 1,
        pageKind: 'jra_pc',
        sourceUrl: 'https://race.netkeiba.com/race/newspaper.html?race_id=202605010111',
        selfCheck: { horseCount: 5, scratchedCount: 1, pastRaceCount: 21, missingHorseFieldCount: 1, missingPastRaceFieldCount: 0 }
    };
    const metaRes = window.runAtvAnalysis(withBadMeta, { strictness: 'strict' });
    assert.ok(metaRes.audit.warnings.some(w => w.code === 'META_SELF_CHECK_MISSING_HORSE_FIELDS'));
});

await test('main.js supports atv_v2 load/analyze/save keeping input format unchanged', async () => {
    const { window, document, alerts, downloads } = createFullUiContext();
    const capturedBlobs = [];
    const origBlob = Blob;
    // Save in v2 mode preserves schema: 'atv_v2' and uses identical filename rule
    window.switchInputMode('json');
    document.getElementById('dataInput').value = JSON.stringify(dummyV2);
    await window.runAnalysis();
    assert.deepStrictEqual(alerts, []);
    assert.strictEqual(window.lastAnalysisResult.status, 'ok');
    assert.strictEqual(window.lastAnalysisResult.meta.inputSchema, 'atv_v2');
    assert.ok(document.getElementById('tableContainer').innerHTML.includes('アストラウィンド'));

    window.saveProject();
    assert.strictEqual(downloads.length, 1);
    assert.strictEqual(downloads[0].download, 'ATV_東京_11R_ダミー特別_20260510.json');

    // loadProject accepts v2 JSON
    const event = { target: { files: [{ _content: JSON.stringify(dummyV2) }], value: 'v2' } };
    window.loadProject(event);
    assert.strictEqual(window.currentInputMode, 'json');
    assert.strictEqual(JSON.parse(document.getElementById('dataInput').value).schema, 'atv_v2');
    assert.strictEqual(window.lastAnalysisResult.meta.inputSchema, 'atv_v2');

    // loadProject & saveProject still accept v1 JSON with Meta intact
    const v1WithMeta = clone(dummy);
    v1WithMeta.Meta = {
        extractedAt: '2026-12-19T07:55:00.000Z',
        extractorVersion: 1,
        pageKind: 'jra_pc',
        sourceUrl: 'https://race.netkeiba.com/race/newspaper.html?race_id=202605010111',
        selfCheck: { horseCount: 5, scratchedCount: 1, pastRaceCount: 21, missingHorseFieldCount: 0, missingPastRaceFieldCount: 0 }
    };
    const eventV1 = { target: { files: [{ _content: JSON.stringify(v1WithMeta) }], value: 'v1' } };
    window.loadProject(eventV1);
    const reloadedV1 = JSON.parse(document.getElementById('dataInput').value);
    assert.strictEqual(reloadedV1.Schema, 'atv_v1');
    assert.deepStrictEqual(reloadedV1.Meta, v1WithMeta.Meta);
    assert.strictEqual(window.lastAnalysisResult.meta.inputSchema, 'atv_v1');
    assert.strictEqual(window.lastAnalysisResult.status, 'ok');
    window.saveProject();
    assert.strictEqual(downloads.length, 2);
    assert.strictEqual(downloads[1].download, 'ATV_東京_11R_ダミー特別_20260510.json');
});

console.log(`\nSummary: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
