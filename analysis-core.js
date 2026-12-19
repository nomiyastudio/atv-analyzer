(function () {
    'use strict';

    const RESULT_SCHEMA_VERSION = 'atv_result_v1';
    const DEFAULT_RATIOS = [
        { f: 0.0, b: 1.0, id: '00' },
        { f: 0.1, b: 0.9, id: '01' },
        { f: 0.2, b: 0.8, id: '02' },
        { f: 0.3, b: 0.7, id: '03' },
        { f: 0.4, b: 0.6, id: '04' },
        { f: 0.5, b: 0.5, id: '05' }
    ];
    const RATIO_BY_ID = DEFAULT_RATIOS.reduce(function (acc, item) {
        acc[item.id] = item;
        return acc;
    }, {});

    function normalizeRatiosOption(ratiosOpt) {
        if (!Array.isArray(ratiosOpt) || ratiosOpt.length === 0) {
            return DEFAULT_RATIOS.map(function (r) { return { id: r.id, f: r.f, b: r.b }; });
        }
        const normalized = [];
        for (let i = 0; i < ratiosOpt.length; i++) {
            const item = ratiosOpt[i];
            if (typeof item === 'string' && RATIO_BY_ID[item]) {
                const def = RATIO_BY_ID[item];
                normalized.push({ id: def.id, f: def.f, b: def.b });
            } else if (item && typeof item === 'object' && typeof item.id === 'string' && typeof item.f === 'number' && typeof item.b === 'number') {
                normalized.push({ id: item.id, f: item.f, b: item.b });
            }
        }
        return normalized.length > 0
            ? normalized
            : DEFAULT_RATIOS.map(function (r) { return { id: r.id, f: r.f, b: r.b }; });
    }

    function normalizeScoreProfile(scoreProfileOpt, ratios) {
        const configDefault = (window.ATV_CONFIG && window.ATV_CONFIG.AUTO_SCORE_PROFILE)
            ? window.ATV_CONFIG.AUTO_SCORE_PROFILE
            : {
                metrics: ['adjWeighted', 'adjCentral', 'weightedATV', 'centralATV'],
                ratios: ['00', '01', '02', '03', '04', '05'],
                threshold: 'ALL'
            };

        const src = (scoreProfileOpt && typeof scoreProfileOpt === 'object') ? scoreProfileOpt : {};
        const availableRatioIds = ratios.map(function (r) { return r.id; });
        const metrics = Array.isArray(src.metrics) && src.metrics.length > 0
            ? src.metrics.slice()
            : configDefault.metrics.slice();

        let scoreRatios;
        if (Array.isArray(src.ratios) && src.ratios.length > 0) {
            scoreRatios = src.ratios.slice();
        } else {
            const filtered = configDefault.ratios.filter(function (id) { return availableRatioIds.includes(id); });
            scoreRatios = filtered.length > 0 ? filtered : availableRatioIds.slice();
        }

        const threshold = (src.threshold !== undefined && src.threshold !== null && src.threshold !== '')
            ? src.threshold
            : configDefault.threshold;

        return { metrics, ratios: scoreRatios, threshold };
    }

    function classifyCalcAuditError(msg) {
        const text = String(msg || '');
        if (text.includes('未登録コース検出')) return 'UNREGISTERED_COURSE';
        if (text.includes('データ抽出エラー')) return 'NO_ACTIVE_HORSES';
        if (text.includes('異常値')) return 'ABNORMAL_ATV';
        if (text.includes('ソート異常')) return 'SORT_ERROR';
        return 'CALCULATION_ERROR';
    }

    function buildRaceSummary(raceObj) {
        const r = (raceObj && typeof raceObj === 'object' && !Array.isArray(raceObj)) ? raceObj : {};
        return {
            raceId: r.raceId || '',
            raceDate: r.raceDate || '',
            location: r.location || '不明',
            raceNo: r.raceNo || '',
            raceName: r.raceName || ''
        };
    }

    const RACE_FIELD_MAP_V1_TO_V2 = [
        ['RC_RaceId', 'raceId'],
        ['RC_RaceDate', 'raceDate'],
        ['RC_RaceNo', 'raceNo'],
        ['RC_RaceName', 'raceName'],
        ['RC_Location', 'location'],
        ['RC_KaisaiInfo', 'kaisaiInfo'],
        ['RC_StartTime', 'startTime'],
        ['RC_TrackType', 'trackType'],
        ['RC_Distance', 'distance'],
        ['RC_TurnDir', 'turnDir'],
        ['RC_TrackDetail', 'trackDetail'],
        ['RC_CourseType', 'courseType'],
        ['RC_SurfaceCond', 'surfaceCond'],
        ['RC_Weather', 'weather'],
        ['RC_Wind', 'wind'],
        ['RC_AgeCond', 'ageCond'],
        ['RC_Is2Yo', 'is2Yo'],
        ['RC_GradeLabel', 'gradeLabel'],
        ['RC_ClassRank', 'classRank'],
        ['RC_WeightRule', 'weightRule'],
        ['RC_HorseCount', 'horseCount'],
        ['RC_RaceMonth', 'raceMonth'],
        ['RC_WeekMonths', 'weekMonths']
    ];

    const HORSE_FIELD_MAP_V1_TO_V2 = [
        ['HorseUid', 'horseUid'],
        ['HorseId', 'horseId'],
        ['WakuNo', 'wakuNo'],
        ['HorseNo', 'horseNo'],
        ['HorseName', 'horseName'],
        ['IsScratched', 'isScratched'],
        ['Sex', 'sex'],
        ['Age', 'age'],
        ['CoatColor', 'coatColor'],
        ['CarriedWeight', 'carriedWeight'],
        ['JockeyMark', 'jockeyMark'],
        ['JockeyName', 'jockeyName'],
        ['IsJockeyChanged', 'isJockeyChanged'],
        ['JockeyRecord', 'jockeyRecord'],
        ['RunningStyle', 'runningStyle'],
        ['RaceInterval', 'raceInterval'],
        ['HasBlinker', 'hasBlinker'],
        ['BodyWeight', 'bodyWeight'],
        ['BodyWeightDiff', 'bodyWeightDiff'],
        ['WinOdds', 'winOdds'],
        ['Popularity', 'popularity'],
        ['Sire', 'sire'],
        ['Mare', 'mare'],
        ['BroodmareSire', 'broodmareSire'],
        ['Trainer', 'trainer'],
        ['Owner', 'owner'],
        ['Breeder', 'breeder'],
        ['Performance', 'performance'],
        ['Training', 'training'],
        ['StableComment', 'stableComment'],
        ['PaddockReport', 'paddockReport'],
        ['RestNotes', 'restNotes']
    ];

    const PAST_RACE_FIELD_MAP_V1_TO_V2 = [
        ['PastUid', 'pastUid'],
        ['RunIndex', 'runIndex'],
        ['PastRaceId', 'pastRaceId'],
        ['RaceDate', 'raceDate'],
        ['Location', 'location'],
        ['RaceNo', 'raceNo'],
        ['RaceName', 'raceName'],
        ['GradeLabel', 'gradeLabel'],
        ['ClassRank', 'classRank'],
        ['RaceCond', 'raceCond'],
        ['TrackType', 'trackType'],
        ['Distance', 'distance'],
        ['CourseDetail', 'courseDetail'],
        ['IsOuter', 'isOuter'],
        ['SurfaceCond', 'surfaceCond'],
        ['FinishTime', 'finishTime'],
        ['HorseCount', 'horseCount'],
        ['HorseNo', 'horseNo'],
        ['Popularity', 'popularity'],
        ['FinishRank', 'finishRank'],
        ['JockeyName', 'jockeyName'],
        ['CarriedWeight', 'carriedWeight'],
        ['BodyWeight', 'bodyWeight'],
        ['BodyWeightDiff', 'bodyWeightDiff'],
        ['Front3F', 'front3F'],
        ['Back3F', 'back3F'],
        ['Corners', 'corners'],
        ['Pace', 'pace'],
        ['Opponent', 'opponent'],
        ['TimeDiff', 'timeDiff'],
        ['Comment', 'comment']
    ];

    function cloneValue(val) {
        if (Array.isArray(val)) return val.map(cloneValue);
        if (val && typeof val === 'object') {
            const copy = {};
            const keys = Object.keys(val);
            for (let i = 0; i < keys.length; i++) {
                copy[keys[i]] = cloneValue(val[keys[i]]);
            }
            return copy;
        }
        return val;
    }

    function normalizeRaceFromV1(raceObj) {
        const out = {};
        for (let i = 0; i < RACE_FIELD_MAP_V1_TO_V2.length; i++) {
            const [srcKey, dstKey] = RACE_FIELD_MAP_V1_TO_V2[i];
            if (Object.prototype.hasOwnProperty.call(raceObj, srcKey)) {
                out[dstKey] = cloneValue(raceObj[srcKey]);
            }
        }
        return out;
    }

    function normalizePastRaceFromV1(p, hp, hPath, j) {
        const pPath = `${hPath}.${hp}_PastRaces[${j}]`;
        if (!p || typeof p !== 'object' || Array.isArray(p)) {
            return {
                pastRace: { _invalidPrefix: true },
                issue: { level: 'warning', code: 'INVALID_PAST_RACE_PREFIX', message: `${pPath} がオブジェクト形式ではないためスキップされます。`, path: pPath }
            };
        }
        const pp = window.detectPrefix(p, /^(H\d+_P\d+)_/);
        if (!pp || !pp.startsWith(hp + '_')) {
            return {
                pastRace: { _invalidPrefix: true },
                issue: { level: 'warning', code: 'INVALID_PAST_RACE_PREFIX', message: `${pPath} の接頭辞(${pp || 'なし'})が馬接頭辞(${hp}_)と整合していません。`, path: pPath }
            };
        }
        const out = {};
        for (let i = 0; i < PAST_RACE_FIELD_MAP_V1_TO_V2.length; i++) {
            const [suffix, dstKey] = PAST_RACE_FIELD_MAP_V1_TO_V2[i];
            const srcKey = pp + '_' + suffix;
            if (Object.prototype.hasOwnProperty.call(p, srcKey)) {
                out[dstKey] = cloneValue(p[srcKey]);
            }
        }
        return { pastRace: out, issue: null };
    }

    function normalizeHorseFromV1(h, i) {
        const hPath = `Horses[${i}]`;
        const diagIssues = [];
        if (!h || typeof h !== 'object' || Array.isArray(h)) {
            diagIssues.push({ level: 'warning', code: 'INVALID_HORSE_PREFIX', message: `${hPath} がオブジェクト形式ではないため処理から除外されます。`, path: hPath });
            return { horse: { _invalidPrefix: true }, diagIssues, meta: { hPath, hp: '', pastPaths: [], pastPrefixes: [] } };
        }
        const hp = window.detectPrefix(h, /^(H\d+)_/);
        if (!hp) {
            diagIssues.push({ level: 'warning', code: 'INVALID_HORSE_PREFIX', message: `${hPath} に有効な接頭辞(Hnn_)が見つかりません（馬名・馬情報欠落のため計算対象外）。`, path: hPath });
            return { horse: { _invalidPrefix: true }, diagIssues, meta: { hPath, hp: '', pastPaths: [], pastPrefixes: [] } };
        }
        const mixedKeys = Object.keys(h).filter(function (k) {
            const m = k.match(/^([A-Z]\d+)_/);
            return m && m[1] !== hp;
        });
        if (mixedKeys.length > 0) {
            diagIssues.push({ level: 'warning', code: 'INVALID_HORSE_PREFIX', message: `${hPath} 内に接頭辞 ${hp}_ と異なるキーが混在しています: ${mixedKeys.join(', ')}`, path: hPath });
        }

        const out = {};
        for (let k = 0; k < HORSE_FIELD_MAP_V1_TO_V2.length; k++) {
            const [suffix, dstKey] = HORSE_FIELD_MAP_V1_TO_V2[k];
            const srcKey = hp + '_' + suffix;
            if (Object.prototype.hasOwnProperty.call(h, srcKey)) {
                out[dstKey] = cloneValue(h[srcKey]);
            }
        }

        const pastInput = h[hp + '_PastRaces'];
        const pastPaths = [];
        const pastPrefixes = [];
        if (Array.isArray(pastInput)) {
            out.pastRaces = [];
            for (let j = 0; j < pastInput.length; j++) {
                const pr = pastInput[j];
                const normPr = normalizePastRaceFromV1(pr, hp, hPath, j);
                out.pastRaces.push(normPr.pastRace);
                if (normPr.issue) {
                    diagIssues.push(normPr.issue);
                }
                pastPaths.push(`${hPath}.${hp}_PastRaces[${j}]`);
                pastPrefixes.push((pr && typeof pr === 'object' && !Array.isArray(pr)) ? window.detectPrefix(pr, /^(H\d+_P\d+)_/) : '');
            }
        } else {
            out.pastRaces = [];
        }

        return { horse: out, diagIssues, meta: { hPath, hp, pastPaths, pastPrefixes } };
    }

    function normalizeRaceFromV2(raceObj) {
        const out = {};
        for (let i = 0; i < RACE_FIELD_MAP_V1_TO_V2.length; i++) {
            const dstKey = RACE_FIELD_MAP_V1_TO_V2[i][1];
            if (Object.prototype.hasOwnProperty.call(raceObj, dstKey)) {
                out[dstKey] = cloneValue(raceObj[dstKey]);
            }
        }
        return out;
    }

    function normalizePastRaceFromV2(p) {
        if (!p || typeof p !== 'object' || Array.isArray(p)) {
            return { _invalidPrefix: true };
        }
        const out = {};
        for (let i = 0; i < PAST_RACE_FIELD_MAP_V1_TO_V2.length; i++) {
            const dstKey = PAST_RACE_FIELD_MAP_V1_TO_V2[i][1];
            if (Object.prototype.hasOwnProperty.call(p, dstKey)) {
                out[dstKey] = cloneValue(p[dstKey]);
            }
        }
        return out;
    }

    function normalizeHorseFromV2(h, i) {
        const hPath = `horses[${i}]`;
        if (!h || typeof h !== 'object' || Array.isArray(h)) {
            return {
                horse: { _invalidPrefix: true },
                diagIssues: [{ level: 'warning', code: 'INVALID_HORSE_OBJECT', message: `${hPath} がオブジェクト形式ではないため処理から除外されます。`, path: hPath }],
                meta: { hPath, hp: '', pastPaths: [], pastPrefixes: [] }
            };
        }
        const out = {};
        for (let k = 0; k < HORSE_FIELD_MAP_V1_TO_V2.length; k++) {
            const dstKey = HORSE_FIELD_MAP_V1_TO_V2[k][1];
            if (Object.prototype.hasOwnProperty.call(h, dstKey)) {
                out[dstKey] = cloneValue(h[dstKey]);
            }
        }
        const pastInput = Array.isArray(h.pastRaces) ? h.pastRaces : [];
        const pastPaths = [];
        const pastPrefixes = [];
        out.pastRaces = pastInput.map(function (pr, j) {
            pastPaths.push(`${hPath}.pastRaces[${j}]`);
            pastPrefixes.push('');
            return normalizePastRaceFromV2(pr);
        });
        return { horse: out, diagIssues: [], meta: { hPath, hp: '', pastPaths, pastPrefixes } };
    }

    window.normalizeAtvInput = function(input) {
        if (!input || typeof input !== 'object' || Array.isArray(input)) {
            return { validSchema: false, inputSchema: null, meta: null, race: null, horses: null, diagnostics: { horseMetas: [], issues: [] } };
        }

        const isV1 = (input.Schema === 'atv_v1' && input.Race && typeof input.Race === 'object' && !Array.isArray(input.Race) && Array.isArray(input.Horses));
        const isV2 = (input.schema === 'atv_v2' && input.race && typeof input.race === 'object' && !Array.isArray(input.race) && Array.isArray(input.horses));

        if (!isV1 && !isV2) {
            const rawSchema = typeof input.Schema === 'string'
                ? input.Schema
                : (typeof input.schema === 'string' ? input.schema : null);
            return { validSchema: false, inputSchema: rawSchema, meta: null, race: null, horses: null, diagnostics: { horseMetas: [], issues: [] } };
        }

        if (isV1) {
            const meta = (input.Meta && typeof input.Meta === 'object' && !Array.isArray(input.Meta)) ? cloneValue(input.Meta) : null;
            const race = normalizeRaceFromV1(input.Race);
            const horses = [];
            const horseMetas = [];
            const issues = [];
            for (let i = 0; i < input.Horses.length; i++) {
                const res = normalizeHorseFromV1(input.Horses[i], i);
                horses.push(res.horse);
                horseMetas.push(res.meta);
                for (let d = 0; d < res.diagIssues.length; d++) issues.push(res.diagIssues[d]);
            }
            return { validSchema: true, inputSchema: 'atv_v1', meta, race, horses, diagnostics: { horseMetas, issues } };
        }

        const meta = (input.meta && typeof input.meta === 'object' && !Array.isArray(input.meta)) ? cloneValue(input.meta) : null;
        const race = normalizeRaceFromV2(input.race);
        const horses = [];
        const horseMetas = [];
        const issues = [];
        for (let i = 0; i < input.horses.length; i++) {
            const res = normalizeHorseFromV2(input.horses[i], i);
            horses.push(res.horse);
            horseMetas.push(res.meta);
            for (let d = 0; d < res.diagIssues.length; d++) issues.push(res.diagIssues[d]);
        }
        return { validSchema: true, inputSchema: 'atv_v2', meta, race, horses, diagnostics: { horseMetas, issues } };
    };

    window.convertAtvV1ToV2 = function(v1Input) {
        const normalized = window.normalizeAtvInput(v1Input);
        if (!normalized.validSchema || normalized.inputSchema !== 'atv_v1') {
            throw new Error('convertAtvV1ToV2: 入力データが有効な atv_v1 形式ではありません。');
        }
        const out = {
            schema: 'atv_v2'
        };
        if (normalized.meta) {
            out.meta = cloneValue(normalized.meta);
        }
        out.race = cloneValue(normalized.race);
        out.horses = normalized.horses.map(function (h) {
            const copy = cloneValue(h);
            delete copy._invalidPrefix;
            if (Array.isArray(copy.pastRaces)) {
                copy.pastRaces = copy.pastRaces.map(function (p) {
                    const pCopy = cloneValue(p);
                    delete pCopy._invalidPrefix;
                    return pCopy;
                });
            }
            return copy;
        });
        return out;
    };

    function formatRatioResult(ratioDef, data) {
        const list = Array.isArray(data && data.results) ? data.results : [];
        const horses = list.map(function (h) {
            const validPastRaces = [];
            const excludedPastRaces = [];
            const pastList = Array.isArray(h.pastRaces) ? h.pastRaces : [];

            for (let i = 0; i < pastList.length; i++) {
                const pr = pastList[i];
                if (pr && pr.valid) {
                    validPastRaces.push({
                        idx: pr.idx,
                        date: pr.date,
                        location: pr.pLoc,
                        trackType: pr.pTrack,
                        distance: pr.pDist,
                        surfaceCond: pr.pCond,
                        classRank: pr.pClassRank,
                        carriedWeight: pr.pWeight,
                        front3F: pr.f3f,
                        back3F: pr.f3b,
                        baseTime: pr.baseTime,
                        distMod: pr.distMod,
                        surfMod: pr.surfMod,
                        wghtMod: pr.wghtMod,
                        locMod: pr.locMod,
                        classMod: pr.classMod,
                        condMod: pr.condMod,
                        atv: pr.atv
                    });
                } else if (pr) {
                    excludedPastRaces.push({
                        idx: pr.idx,
                        date: pr.date,
                        reason: pr.reason
                    });
                }
            }

            return {
                horseId: h.horseId,
                horseNo: h.horseNo,
                horseName: h.horseName,
                age: h.age,
                sex: h.sex,
                currentWeight: h.currentWeight,
                styleClass: h.styleClass,
                styleName: h.styleName,
                avgPosRatio: h.avgPosRatio,
                avgPassedCount: h.avgPassedCount,
                validCount: h.validCount,
                metrics: {
                    weightedATV: h.weightedATV,
                    centralATV: h.centralATV,
                    adjWeighted: h.adjWeighted,
                    adjCentral: h.adjCentral
                },
                ranks: {
                    weightedRank: h.weightedRank,
                    centralRank: h.centralRank,
                    adjWeightedRank: h.adjWeightedRank,
                    adjCentralRank: h.adjCentralRank
                },
                pastRaces: validPastRaces,
                excludedPastRaces: excludedPastRaces
            };
        });

        return {
            ratioId: ratioDef.id,
            frontWeight: ratioDef.f,
            backWeight: ratioDef.b,
            maxDisplayRaces: (data && data.maxDisplayRaces) ? data.maxDisplayRaces : 5,
            horses: horses
        };
    }

    function buildResultEnvelope(params) {
        return {
            status: params.status,
            needsInput: params.needsInput || null,
            meta: {
                resultSchema: RESULT_SCHEMA_VERSION,
                systemVersion: window.SYSTEM_VERSION || '',
                inputSchema: params.inputSchema,
                generatedAt: params.generatedAt,
                options: params.effectiveOptions
            },
            race: params.race,
            target: params.target,
            ratios: params.ratios || {},
            scores: params.scores,
            audit: {
                errors: params.errors || [],
                warnings: params.warnings || []
            }
        };
    }

    function pushIssue(errors, warnings, level, code, message, path) {
        const entry = {
            level: level,
            code: code,
            message: message,
            path: path
        };
        if (level === 'error') {
            errors.push(entry);
        } else {
            warnings.push(entry);
        }
    }

    function isNonEmptyString(val) {
        return typeof val === 'string' && val.trim() !== '';
    }

    function isValidMonth(val) {
        const n = Number(val);
        return val !== null && val !== undefined && val !== '' && Number.isInteger(n) && n >= 1 && n <= 12;
    }

    function validateNormalizedInput(normalized, opts, strictness, errors, warnings) {
        const requiredLevel = (strictness === 'strict') ? 'error' : 'warning';
        const inputSchema = normalized.inputSchema;
        const isV1 = (inputSchema === 'atv_v1');
        const raceObj = normalized.race;
        const horsesArr = normalized.horses;
        const metaObj = normalized.meta;
        const rPrefix = isV1 ? 'Race.RC_' : 'race.';
        const mPrefix = isV1 ? 'Meta.' : 'meta.';
        const hRoot = isV1 ? 'Horses' : 'horses';
        const fKey = (v1Key, v2Key) => (isV1 ? v1Key : v2Key);

        if (!normalized.validSchema || !raceObj || !horsesArr) {
            pushIssue(errors, warnings, 'error', 'INVALID_SCHEMA', '入力データが atv_v1 または atv_v2 構造化JSON形式ではありません。', isV1 ? 'Schema' : 'schema');
            return { fatal: true, needsInput: null, inputSchema, raceObj, horsesArr, raceMonth: null, is2yo: false };
        }

        const hasMonthOverride = (opts.raceMonthOverride !== undefined && opts.raceMonthOverride !== null && opts.raceMonthOverride !== '');
        if (hasMonthOverride && !isValidMonth(opts.raceMonthOverride)) {
            pushIssue(errors, warnings, 'error', 'INVALID_RACE_MONTH_OVERRIDE', '開催月の上書き指定は 1〜12 の整数である必要があります。', 'options.raceMonthOverride');
            return { fatal: true, needsInput: null, inputSchema, raceObj, horsesArr, raceMonth: null, is2yo: Boolean(raceObj.is2Yo) };
        }

        if (horsesArr.length === 0) {
            pushIssue(errors, warnings, 'error', 'NO_HORSES', '【データ抽出エラー】出走馬データが0頭です。入力JSONデータを確認してください。', hRoot);
            return { fatal: true, needsInput: null, inputSchema, raceObj, horsesArr, raceMonth: null, is2yo: Boolean(raceObj.is2Yo) };
        }

        // Race required fields validation
        if (!isNonEmptyString(raceObj.location) || raceObj.location.trim() === '不明') {
            pushIssue(errors, warnings, requiredLevel, 'MISSING_RACE_LOCATION', '必須のレース条件「競馬場」が欠落しています（補完値: 不明）。', `${rPrefix}${fKey('Location', 'location')}`);
        }

        const validTrackTypes = ['芝', 'ダ', 'ダート'];
        if (!isNonEmptyString(raceObj.trackType) || !validTrackTypes.includes(raceObj.trackType.trim())) {
            pushIssue(errors, warnings, requiredLevel, 'MISSING_RACE_TRACK_TYPE', '必須のレース条件「馬場種別」が欠落または不正です（補完値: 芝）。', `${rPrefix}${fKey('TrackType', 'trackType')}`);
        }

        const distRaw = raceObj.distance;
        const distNum = (distRaw !== null && distRaw !== undefined && distRaw !== '') ? Number(distRaw) : NaN;
        if (!Number.isFinite(distNum) || distNum <= 0) {
            pushIssue(errors, warnings, requiredLevel, 'MISSING_RACE_DISTANCE', '必須のレース条件「距離」が欠落または不正です（補完値: 2000m）。', `${rPrefix}${fKey('Distance', 'distance')}`);
        } else if (distNum < 800 || distNum > 4000) {
            pushIssue(errors, warnings, 'warning', 'OUT_OF_RANGE_RACE_DISTANCE', `レース距離が想定範囲(800〜4000m)外です: ${distNum}m`, `${rPrefix}${fKey('Distance', 'distance')}`);
        }

        if (!isNonEmptyString(raceObj.weightRule)) {
            pushIssue(errors, warnings, requiredLevel, 'MISSING_RACE_WEIGHT_RULE', '必須のレース条件「負担条件」が欠落しています（補完値: 馬齢）。', `${rPrefix}${fKey('WeightRule', 'weightRule')}`);
        }

        if (!isNonEmptyString(raceObj.classRank)) {
            pushIssue(errors, warnings, requiredLevel, 'MISSING_RACE_CLASS_RANK', '必須のレース条件「クラス」が欠落しています（補完値: F）。', `${rPrefix}${fKey('ClassRank', 'classRank')}`);
        }

        if (!isNonEmptyString(raceObj.trackDetail)) {
            pushIssue(errors, warnings, 'warning', 'DEFAULT_FALLBACK_USED', `コース詳細(${isV1 ? 'RC_TrackDetail' : 'trackDetail'})が未指定のため既定値「標準」で補完しました。`, `${rPrefix}${fKey('TrackDetail', 'trackDetail')}`);
        }

        // Race month determination & 2yo ambiguity check
        const is2yo = Boolean(raceObj.is2Yo);
        const weekMonths = Array.isArray(raceObj.weekMonths) ? raceObj.weekMonths : [];
        const validWeekMonths = weekMonths.filter(isValidMonth).map(Number);
        let raceMonth = null;

        if (hasMonthOverride) {
            raceMonth = Number(opts.raceMonthOverride);
        } else if (is2yo && validWeekMonths.includes(9) && validWeekMonths.includes(10)) {
            const needsInput = {
                code: 'AMBIGUOUS_2YO_RACE_MONTH',
                field: `${rPrefix}${fKey('RaceMonth', 'raceMonth')}`,
                message: '2歳戦で9月と10月が混在する開催週のため、番組上の開催月（9 または 10）を指定してください。',
                choices: [9, 10]
            };
            return { fatal: false, needsInput, inputSchema, raceObj, horsesArr, raceMonth: null, is2yo };
        } else if (isValidMonth(raceObj.raceMonth)) {
            raceMonth = Number(raceObj.raceMonth);
        } else if (validWeekMonths.length > 0) {
            raceMonth = validWeekMonths[validWeekMonths.length - 1];
            pushIssue(errors, warnings, 'warning', 'RACE_MONTH_INFERRED_FROM_WEEK', `開催月(${isV1 ? 'RC_RaceMonth' : 'raceMonth'})が欠落しているため ${isV1 ? 'RC_WeekMonths' : 'weekMonths'} の末尾(${raceMonth}月)で補完しました。`, `${rPrefix}${fKey('RaceMonth', 'raceMonth')}`);
        } else {
            raceMonth = 11;
            pushIssue(errors, warnings, requiredLevel, 'MISSING_RACE_MONTH', '必須のレース条件「開催月」が欠落しています（補完値: 11月）。', `${rPrefix}${fKey('RaceMonth', 'raceMonth')}`);
        }

        // Horse count check
        if (raceObj.horseCount !== undefined && raceObj.horseCount !== null && raceObj.horseCount !== '') {
            const expectedCount = Number(raceObj.horseCount);
            if (!Number.isInteger(expectedCount) || expectedCount !== horsesArr.length) {
                pushIssue(
                    errors,
                    warnings,
                    'warning',
                    'HORSE_COUNT_MISMATCH',
                    `出走頭数(${isV1 ? 'RC_HorseCount' : 'horseCount'}=${raceObj.horseCount})と ${hRoot} 件数(${horsesArr.length})が一致しません。`,
                    `${rPrefix}${fKey('HorseCount', 'horseCount')}`
                );
            }
        }

        // Emit normalization diagnostics (e.g., v1 prefix errors / mixed prefixes)
        const diagIssues = (normalized.diagnostics && Array.isArray(normalized.diagnostics.issues)) ? normalized.diagnostics.issues : [];
        for (let d = 0; d < diagIssues.length; d++) {
            const di = diagIssues[d];
            pushIssue(errors, warnings, di.level, di.code, di.message, di.path);
        }

        // Horse-level and past-race validation on normalized representation
        const horseMetas = (normalized.diagnostics && Array.isArray(normalized.diagnostics.horseMetas)) ? normalized.diagnostics.horseMetas : [];
        const seenHorseNos = new Map();
        const validSexes = ['牡', '牝', 'セ', '牝馬', '牡馬'];

        for (let i = 0; i < horsesArr.length; i++) {
            const h = horsesArr[i];
            const metaInfo = horseMetas[i] || { hPath: `${hRoot}[${i}]`, hp: '', pastPaths: [], pastPrefixes: [] };
            const hPath = metaInfo.hPath;
            const hp = metaInfo.hp;
            const hField = (v1Suffix, v2Key) => (hp ? `${hPath}.${hp}_${v1Suffix}` : `${hPath}.${v2Key}`);

            if (!h || typeof h !== 'object' || h._invalidPrefix) continue;
            if (h.isScratched) continue;

            const horseNoRaw = h.horseNo;
            const hasHorseNo = (horseNoRaw !== null && horseNoRaw !== undefined && String(horseNoRaw).trim() !== '');
            if (!hasHorseNo) {
                pushIssue(errors, warnings, 'warning', 'MISSING_HORSE_NO', `${hPath} の馬番が欠落しています（補完値: -）。`, hField('HorseNo', 'horseNo'));
            } else {
                const noKey = String(horseNoRaw).trim();
                if (seenHorseNos.has(noKey)) {
                    pushIssue(
                        errors,
                        warnings,
                        'warning',
                        'DUPLICATE_HORSE_NO',
                        `馬番 ${noKey} が重複しています（${seenHorseNos.get(noKey)} と ${hPath}）。`,
                        hField('HorseNo', 'horseNo')
                    );
                } else {
                    seenHorseNos.set(noKey, hPath);
                }
            }

            if (!isNonEmptyString(h.horseName)) {
                pushIssue(errors, warnings, 'warning', 'MISSING_HORSE_NAME', `${hPath} の馬名が欠落しています（補完値: 不明）。`, hField('HorseName', 'horseName'));
            }

            if (!isNonEmptyString(h.sex) || !validSexes.includes(h.sex.trim())) {
                pushIssue(errors, warnings, 'warning', 'MISSING_HORSE_SEX', `${hPath} の性別が欠落または不正です（補完値: 牡）。`, hField('Sex', 'sex'));
            }

            const ageRaw = h.age;
            if (ageRaw === null || ageRaw === undefined || ageRaw === '' || !Number.isFinite(Number(ageRaw))) {
                pushIssue(errors, warnings, 'warning', 'MISSING_HORSE_AGE', `${hPath} の馬齢が欠落または不正です（補完値: 4）。`, hField('Age', 'age'));
            } else {
                const ageNum = Number(ageRaw);
                if (ageNum < 2 || ageNum > 15) {
                    pushIssue(errors, warnings, 'warning', 'OUT_OF_RANGE_HORSE_AGE', `${hPath} の馬齢が想定範囲(2〜15歳)外です: ${ageNum}`, hField('Age', 'age'));
                }
            }

            const cwRaw = h.carriedWeight;
            if (cwRaw === null || cwRaw === undefined || cwRaw === '' || !Number.isFinite(Number(cwRaw))) {
                pushIssue(errors, warnings, 'warning', 'MISSING_CARRIED_WEIGHT', `${hPath} の斤量が欠落または不正です（補完値: 55.0kg）。`, hField('CarriedWeight', 'carriedWeight'));
            } else {
                const cwNum = Number(cwRaw);
                if (cwNum < 45.0 || cwNum > 70.0) {
                    pushIssue(errors, warnings, 'warning', 'OUT_OF_RANGE_CARRIED_WEIGHT', `${hPath} の斤量が想定範囲(45.0〜70.0kg)外です: ${cwNum}kg`, hField('CarriedWeight', 'carriedWeight'));
                }
            }

            const pastList = Array.isArray(h.pastRaces) ? h.pastRaces : [];
            for (let j = 0; j < pastList.length; j++) {
                const p = pastList[j];
                if (!p || typeof p !== 'object' || p._invalidPrefix) continue;

                const pPath = metaInfo.pastPaths[j] || `${hPath}.pastRaces[${j}]`;
                const pp = metaInfo.pastPrefixes[j] || '';
                const pField = (v1Suffix, v2Key) => (pp ? `${pPath}.${pp}_${v1Suffix}` : `${pPath}.${v2Key}`);

                if (!isNonEmptyString(p.trackType)) {
                    pushIssue(errors, warnings, 'warning', 'MISSING_PAST_RACE_TRACK_TYPE', `${pPath} の馬場種別が欠落しているためスキップされます。`, pField('TrackType', 'trackType'));
                }

                const pDistRaw = p.distance;
                if (pDistRaw === null || pDistRaw === undefined || pDistRaw === '' || !Number.isFinite(Number(pDistRaw)) || Number(pDistRaw) <= 0) {
                    pushIssue(errors, warnings, 'warning', 'MISSING_PAST_RACE_DISTANCE', `${pPath} の距離が欠落しているためスキップされます。`, pField('Distance', 'distance'));
                } else {
                    const pDistNum = Number(pDistRaw);
                    if (pDistNum < 800 || pDistNum > 4000) {
                        pushIssue(errors, warnings, 'warning', 'OUT_OF_RANGE_PAST_RACE_DISTANCE', `${pPath} の距離が想定範囲(800〜4000m)外です: ${pDistNum}m`, pField('Distance', 'distance'));
                    }
                }

                if (!isNonEmptyString(p.raceDate)) {
                    pushIssue(errors, warnings, 'warning', 'DEFAULT_FALLBACK_PAST_DATE', `${pPath} の日付が欠落しているため既定値「不明」で補完しました。`, pField('RaceDate', 'raceDate'));
                }

                if (!isNonEmptyString(p.location)) {
                    pushIssue(errors, warnings, 'warning', 'DEFAULT_FALLBACK_PAST_LOCATION', `${pPath} の競馬場が欠落しているため既定値「不明」で補完しました。`, pField('Location', 'location'));
                }

                if (!isNonEmptyString(p.surfaceCond)) {
                    pushIssue(errors, warnings, 'warning', 'DEFAULT_FALLBACK_PAST_SURFACE_COND', `${pPath} の馬場状態が欠落しているため既定値「良」で補完しました。`, pField('SurfaceCond', 'surfaceCond'));
                }

                if (!isNonEmptyString(p.classRank)) {
                    pushIssue(errors, warnings, 'warning', 'DEFAULT_FALLBACK_PAST_CLASS_RANK', `${pPath} のクラスが欠落しているため既定値「F」で補完しました。`, pField('ClassRank', 'classRank'));
                }

                const pWeightRaw = p.carriedWeight;
                if (pWeightRaw === null || pWeightRaw === undefined || pWeightRaw === '' || !Number.isFinite(Number(pWeightRaw))) {
                    pushIssue(errors, warnings, 'warning', 'DEFAULT_FALLBACK_PAST_WEIGHT', `${pPath} の斤量が欠落しているため今回斤量で補完しました。`, pField('CarriedWeight', 'carriedWeight'));
                } else {
                    const pWeightNum = Number(pWeightRaw);
                    if (pWeightNum < 45.0 || pWeightNum > 70.0) {
                        pushIssue(errors, warnings, 'warning', 'OUT_OF_RANGE_PAST_WEIGHT', `${pPath} の斤量が想定範囲(45.0〜70.0kg)外です: ${pWeightNum}kg`, pField('CarriedWeight', 'carriedWeight'));
                    }
                }

                const f3fRaw = p.front3F;
                if (f3fRaw !== null && f3fRaw !== undefined && f3fRaw !== '') {
                    const f3fNum = parseFloat(f3fRaw);
                    if (isNaN(f3fNum) || f3fNum < 20.0 || f3fNum > 60.0) {
                        pushIssue(errors, warnings, 'warning', 'OUT_OF_RANGE_FRONT3F', `${pPath} の前3Fが想定範囲(20.0〜60.0秒)外です: ${f3fRaw}`, pField('Front3F', 'front3F'));
                    }
                }

                const f3bRaw = p.back3F;
                if (f3bRaw !== null && f3bRaw !== undefined && f3bRaw !== '') {
                    const f3bNum = parseFloat(f3bRaw);
                    if (isNaN(f3bNum) || f3bNum < 20.0 || f3bNum > 60.0) {
                        pushIssue(errors, warnings, 'warning', 'OUT_OF_RANGE_BACK3F', `${pPath} の後3Fが想定範囲(20.0〜60.0秒)外です: ${f3bRaw}`, pField('Back3F', 'back3F'));
                    }
                }

                const pHeadRaw = p.horseCount;
                let pHeadNum = null;
                if (pHeadRaw !== null && pHeadRaw !== undefined && pHeadRaw !== '') {
                    pHeadNum = Number(pHeadRaw);
                    if (!Number.isInteger(pHeadNum) || pHeadNum < 1 || pHeadNum > 28) {
                        pushIssue(errors, warnings, 'warning', 'OUT_OF_RANGE_PAST_HORSE_COUNT', `${pPath} の頭数が想定範囲(1〜28頭)外です: ${pHeadRaw}`, pField('HorseCount', 'horseCount'));
                        pHeadNum = null;
                    }
                }

                const corners = p.corners;
                if (Array.isArray(corners) && corners.length > 0) {
                    const badCorner = corners.some(function (c) {
                        const cn = Number(c);
                        if (!Number.isInteger(cn) || cn < 1) return true;
                        if (pHeadNum !== null && cn > pHeadNum) return true;
                        return false;
                    });
                    if (badCorner) {
                        pushIssue(errors, warnings, 'warning', 'OUT_OF_RANGE_PAST_CORNERS', `${pPath} のコーナー通過順が頭数範囲外または不正です: ${JSON.stringify(corners)}`, pField('Corners', 'corners'));
                    }
                }
            }
        }

        // Optional Meta/meta.selfCheck validation (skipped for legacy JSON without Meta)
        if (metaObj && metaObj.selfCheck && typeof metaObj.selfCheck === 'object' && !Array.isArray(metaObj.selfCheck)) {
            const sc = metaObj.selfCheck;
            let actualScratchedCount = 0;
            let actualPastRaceCount = 0;
            for (let i = 0; i < horsesArr.length; i++) {
                const h = horsesArr[i];
                if (!h || h._invalidPrefix) continue;
                if (h.isScratched) actualScratchedCount++;
                if (Array.isArray(h.pastRaces)) actualPastRaceCount += h.pastRaces.length;
            }
            if (typeof sc.missingHorseFieldCount === 'number' && sc.missingHorseFieldCount > 0) {
                pushIssue(errors, warnings, 'warning', 'META_SELF_CHECK_MISSING_HORSE_FIELDS', `抽出自己点検で必須項目欠落の馬が ${sc.missingHorseFieldCount} 件報告されています。`, `${mPrefix}selfCheck.missingHorseFieldCount`);
            }
            if (typeof sc.missingPastRaceFieldCount === 'number' && sc.missingPastRaceFieldCount > 0) {
                pushIssue(errors, warnings, 'warning', 'META_SELF_CHECK_MISSING_PAST_RACE_FIELDS', `抽出自己点検で必須項目欠落の過去走が ${sc.missingPastRaceFieldCount} 件報告されています。`, `${mPrefix}selfCheck.missingPastRaceFieldCount`);
            }
            if (typeof sc.horseCount === 'number' && sc.horseCount !== horsesArr.length) {
                pushIssue(errors, warnings, 'warning', 'META_SELF_CHECK_HORSE_COUNT_MISMATCH', `抽出自己点検の頭数(${sc.horseCount})と ${hRoot} 件数(${horsesArr.length})が一致しません。`, `${mPrefix}selfCheck.horseCount`);
            }
            if (typeof sc.scratchedCount === 'number' && sc.scratchedCount !== actualScratchedCount) {
                pushIssue(errors, warnings, 'warning', 'META_SELF_CHECK_SCRATCHED_COUNT_MISMATCH', `抽出自己点検の取消頭数(${sc.scratchedCount})と実件数(${actualScratchedCount})が一致しません。`, `${mPrefix}selfCheck.scratchedCount`);
            }
            if (typeof sc.pastRaceCount === 'number' && sc.pastRaceCount !== actualPastRaceCount) {
                pushIssue(errors, warnings, 'warning', 'META_SELF_CHECK_PAST_RACE_COUNT_MISMATCH', `抽出自己点検の過去走総数(${sc.pastRaceCount})と実件数(${actualPastRaceCount})が一致しません。`, `${mPrefix}selfCheck.pastRaceCount`);
            }
        }

        const fatal = errors.length > 0;
        return { fatal, needsInput: null, inputSchema, raceObj, horsesArr, raceMonth, is2yo };
    }

    window.runAtvAnalysisInternal = function(input, options) {
        const opts = (options && typeof options === 'object') ? options : {};
        const strictness = (opts.strictness === 'strict') ? 'strict' : 'lenient';
        const useDynamicPace = (opts.useDynamicPace !== undefined) ? Boolean(opts.useDynamicPace) : true;
        const ratios = normalizeRatiosOption(opts.ratios);
        const scoreProfile = normalizeScoreProfile(opts.scoreProfile, ratios);
        const hasMonthOverride = (opts.raceMonthOverride !== undefined && opts.raceMonthOverride !== null && opts.raceMonthOverride !== '');
        const raceMonthOverride = hasMonthOverride ? opts.raceMonthOverride : null;
        const generatedAt = new Date().toISOString();

        const errors = [];
        const warnings = [];

        const effectiveOptions = {
            ratios: ratios.map(function (r) { return r.id; }),
            useDynamicPace: useDynamicPace,
            strictness: strictness,
            raceMonthOverride: raceMonthOverride,
            recommendedRatioId: '02',
            scoreProfile: scoreProfile
        };

        const normalized = window.normalizeAtvInput(input);
        const validation = validateNormalizedInput(normalized, opts, strictness, errors, warnings);
        const { inputSchema, raceObj, horsesArr } = validation;

        if (validation.needsInput) {
            return {
                result: buildResultEnvelope({
                    status: 'needs_input',
                    needsInput: validation.needsInput,
                    inputSchema,
                    generatedAt,
                    effectiveOptions,
                    race: buildRaceSummary(raceObj),
                    target: {
                        distance: raceObj.distance || 2000,
                        trackType: raceObj.trackType || '芝',
                        trackDetail: raceObj.trackDetail || '標準',
                        weightRule: raceObj.weightRule || '馬齢',
                        classRank: raceObj.classRank || 'F',
                        is2yo: validation.is2yo,
                        raceMonth: null,
                        predictedPace: null
                    },
                    ratios: {},
                    scores: { settings: scoreProfile, ranking: [] },
                    errors,
                    warnings
                }),
                processedData: {},
                recommendedRatioId: '02',
                target: null
            };
        }

        if (validation.fatal) {
            return {
                result: buildResultEnvelope({
                    status: 'error',
                    needsInput: null,
                    inputSchema,
                    generatedAt,
                    effectiveOptions,
                    race: buildRaceSummary(raceObj),
                    target: raceObj ? {
                        distance: raceObj.distance || 2000,
                        trackType: raceObj.trackType || '芝',
                        trackDetail: raceObj.trackDetail || '標準',
                        weightRule: raceObj.weightRule || '馬齢',
                        classRank: raceObj.classRank || 'F',
                        is2yo: validation.is2yo,
                        raceMonth: validation.raceMonth,
                        predictedPace: null
                    } : null,
                    ratios: {},
                    scores: { settings: scoreProfile, ranking: [] },
                    errors,
                    warnings
                }),
                processedData: {},
                recommendedRatioId: '02',
                target: raceObj ? {
                    distance: raceObj.distance || 2000,
                    trackType: raceObj.trackType || '芝',
                    location: raceObj.location || '不明',
                    weightRule: raceObj.weightRule || '馬齢',
                    trackDetail: raceObj.trackDetail || '標準',
                    raceName: raceObj.raceName || '',
                    classRank: raceObj.classRank || 'F',
                    is2yo: validation.is2yo,
                    raceMonth: validation.raceMonth,
                    predictedPace: null
                } : null
            };
        }

        const target = {
            distance: raceObj.distance || 2000,
            trackType: raceObj.trackType || '芝',
            location: raceObj.location || '不明',
            weightRule: raceObj.weightRule || '馬齢',
            trackDetail: raceObj.trackDetail || '標準',
            raceName: raceObj.raceName || '',
            classRank: raceObj.classRank || 'F',
            is2yo: validation.is2yo,
            raceMonth: validation.raceMonth
        };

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
        effectiveOptions.recommendedRatioId = recommendedRatioId;

        const predictedPace = window.analyzeRacePaceFromNormalized(horsesArr, target);
        target.predictedPace = predictedPace;

        const processedData = {};
        const formattedRatios = {};
        const seenCalcErrors = new Set();

        for (let i = 0; i < ratios.length; i++) {
            const ratioDef = ratios[i];
            const data = window.calculateATVFromNormalized(horsesArr, target, ratioDef, { useDynamicPace: useDynamicPace });
            processedData[ratioDef.id] = Object.assign({}, data, { target: target });
            formattedRatios[ratioDef.id] = formatRatioResult(ratioDef, data);

            if (Array.isArray(data.auditErrors)) {
                for (let ei = 0; ei < data.auditErrors.length; ei++) {
                    const msg = data.auditErrors[ei];
                    if (!seenCalcErrors.has(msg)) {
                        seenCalcErrors.add(msg);
                        errors.push({
                            level: 'error',
                            code: classifyCalcAuditError(msg),
                            message: msg,
                            path: 'ratios.' + ratioDef.id
                        });
                    }
                }
            }
        }

        const scoreRankingRaw = window.computeScoreAnalysisFromData(
            processedData,
            scoreProfile.metrics,
            scoreProfile.ratios,
            scoreProfile.threshold
        );
        const scoreRanking = Array.isArray(scoreRankingRaw) ? scoreRankingRaw : [];

        const status = errors.length > 0 ? 'error' : 'ok';

        return {
            result: buildResultEnvelope({
                status,
                needsInput: null,
                inputSchema,
                generatedAt,
                effectiveOptions,
                race: buildRaceSummary(raceObj),
                target: {
                    distance: target.distance,
                    trackType: target.trackType,
                    trackDetail: target.trackDetail,
                    weightRule: target.weightRule,
                    classRank: target.classRank,
                    is2yo: target.is2yo,
                    raceMonth: target.raceMonth,
                    predictedPace: target.predictedPace
                },
                ratios: formattedRatios,
                scores: {
                    settings: scoreProfile,
                    ranking: scoreRanking
                },
                errors,
                warnings
            }),
            processedData,
            recommendedRatioId,
            target
        };
    };

    window.runAtvAnalysis = function(input, options) {
        return window.runAtvAnalysisInternal(input, options).result;
    };
})();
