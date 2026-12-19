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
            raceId: r.RC_RaceId || '',
            raceDate: r.RC_RaceDate || '',
            location: r.RC_Location || '不明',
            raceNo: r.RC_RaceNo || '',
            raceName: r.RC_RaceName || ''
        };
    }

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

    function validateStructuredInput(input, opts, strictness, errors, warnings) {
        const requiredLevel = (strictness === 'strict') ? 'error' : 'warning';
        const inputSchema = (input && typeof input === 'object' && typeof input.Schema === 'string') ? input.Schema : null;
        const raceObj = (input && typeof input === 'object' && input.Race && typeof input.Race === 'object' && !Array.isArray(input.Race))
            ? input.Race
            : null;
        const horsesArr = (input && typeof input === 'object' && Array.isArray(input.Horses)) ? input.Horses : null;

        if (!input || typeof input !== 'object' || input.Schema !== 'atv_v1' || !raceObj || !horsesArr) {
            pushIssue(errors, warnings, 'error', 'INVALID_SCHEMA', '入力データが atv_v1 構造化JSON形式ではありません。', 'Schema');
            return { fatal: true, needsInput: null, inputSchema, raceObj, horsesArr, raceMonth: null, is2yo: false };
        }

        const hasMonthOverride = (opts.raceMonthOverride !== undefined && opts.raceMonthOverride !== null && opts.raceMonthOverride !== '');
        if (hasMonthOverride && !isValidMonth(opts.raceMonthOverride)) {
            pushIssue(errors, warnings, 'error', 'INVALID_RACE_MONTH_OVERRIDE', '開催月の上書き指定は 1〜12 の整数である必要があります。', 'options.raceMonthOverride');
            return { fatal: true, needsInput: null, inputSchema, raceObj, horsesArr, raceMonth: null, is2yo: Boolean(raceObj.RC_Is2Yo) };
        }

        if (horsesArr.length === 0) {
            pushIssue(errors, warnings, 'error', 'NO_HORSES', '【データ抽出エラー】出走馬データが0頭です。入力JSONデータを確認してください。', 'Horses');
            return { fatal: true, needsInput: null, inputSchema, raceObj, horsesArr, raceMonth: null, is2yo: Boolean(raceObj.RC_Is2Yo) };
        }

        // Race required fields validation
        if (!isNonEmptyString(raceObj.RC_Location) || raceObj.RC_Location.trim() === '不明') {
            pushIssue(errors, warnings, requiredLevel, 'MISSING_RACE_LOCATION', '必須のレース条件「競馬場」が欠落しています（補完値: 不明）。', 'Race.RC_Location');
        }

        const validTrackTypes = ['芝', 'ダ', 'ダート'];
        if (!isNonEmptyString(raceObj.RC_TrackType) || !validTrackTypes.includes(raceObj.RC_TrackType.trim())) {
            pushIssue(errors, warnings, requiredLevel, 'MISSING_RACE_TRACK_TYPE', '必須のレース条件「馬場種別」が欠落または不正です（補完値: 芝）。', 'Race.RC_TrackType');
        }

        const distRaw = raceObj.RC_Distance;
        const distNum = (distRaw !== null && distRaw !== undefined && distRaw !== '') ? Number(distRaw) : NaN;
        if (!Number.isFinite(distNum) || distNum <= 0) {
            pushIssue(errors, warnings, requiredLevel, 'MISSING_RACE_DISTANCE', '必須のレース条件「距離」が欠落または不正です（補完値: 2000m）。', 'Race.RC_Distance');
        } else if (distNum < 800 || distNum > 4000) {
            pushIssue(errors, warnings, 'warning', 'OUT_OF_RANGE_RACE_DISTANCE', `レース距離が想定範囲(800〜4000m)外です: ${distNum}m`, 'Race.RC_Distance');
        }

        if (!isNonEmptyString(raceObj.RC_WeightRule)) {
            pushIssue(errors, warnings, requiredLevel, 'MISSING_RACE_WEIGHT_RULE', '必須のレース条件「負担条件」が欠落しています（補完値: 馬齢）。', 'Race.RC_WeightRule');
        }

        if (!isNonEmptyString(raceObj.RC_ClassRank)) {
            pushIssue(errors, warnings, requiredLevel, 'MISSING_RACE_CLASS_RANK', '必須のレース条件「クラス」が欠落しています（補完値: F）。', 'Race.RC_ClassRank');
        }

        if (!isNonEmptyString(raceObj.RC_TrackDetail)) {
            pushIssue(errors, warnings, 'warning', 'DEFAULT_FALLBACK_USED', 'コース詳細(RC_TrackDetail)が未指定のため既定値「標準」で補完しました。', 'Race.RC_TrackDetail');
        }

        // Race month determination & 2yo ambiguity check
        const is2yo = Boolean(raceObj.RC_Is2Yo);
        const weekMonths = Array.isArray(raceObj.RC_WeekMonths) ? raceObj.RC_WeekMonths : [];
        const validWeekMonths = weekMonths.filter(isValidMonth).map(Number);
        let raceMonth = null;

        if (hasMonthOverride) {
            raceMonth = Number(opts.raceMonthOverride);
        } else if (is2yo && validWeekMonths.includes(9) && validWeekMonths.includes(10)) {
            const needsInput = {
                code: 'AMBIGUOUS_2YO_RACE_MONTH',
                field: 'Race.RC_RaceMonth',
                message: '2歳戦で9月と10月が混在する開催週のため、番組上の開催月（9 または 10）を指定してください。',
                choices: [9, 10]
            };
            return { fatal: false, needsInput, inputSchema, raceObj, horsesArr, raceMonth: null, is2yo };
        } else if (isValidMonth(raceObj.RC_RaceMonth)) {
            raceMonth = Number(raceObj.RC_RaceMonth);
        } else if (validWeekMonths.length > 0) {
            raceMonth = validWeekMonths[validWeekMonths.length - 1];
            pushIssue(errors, warnings, 'warning', 'RACE_MONTH_INFERRED_FROM_WEEK', `開催月(RC_RaceMonth)が欠落しているため RC_WeekMonths の末尾(${raceMonth}月)で補完しました。`, 'Race.RC_RaceMonth');
        } else {
            raceMonth = 11;
            pushIssue(errors, warnings, requiredLevel, 'MISSING_RACE_MONTH', '必須のレース条件「開催月」が欠落しています（補完値: 11月）。', 'Race.RC_RaceMonth');
        }

        // Horse count check
        if (raceObj.RC_HorseCount !== undefined && raceObj.RC_HorseCount !== null && raceObj.RC_HorseCount !== '') {
            const expectedCount = Number(raceObj.RC_HorseCount);
            if (!Number.isInteger(expectedCount) || expectedCount !== horsesArr.length) {
                pushIssue(
                    errors,
                    warnings,
                    'warning',
                    'HORSE_COUNT_MISMATCH',
                    `出走頭数(RC_HorseCount=${raceObj.RC_HorseCount})と Horses 件数(${horsesArr.length})が一致しません。`,
                    'Race.RC_HorseCount'
                );
            }
        }

        // Horse-level and past-race validation
        const seenHorseNos = new Map();
        const validSexes = ['牡', '牝', 'セ', '牝馬', '牡馬'];

        for (let i = 0; i < horsesArr.length; i++) {
            const h = horsesArr[i];
            const hPath = `Horses[${i}]`;
            if (!h || typeof h !== 'object' || Array.isArray(h)) {
                pushIssue(errors, warnings, 'warning', 'INVALID_HORSE_PREFIX', `${hPath} がオブジェクト形式ではないため処理から除外されます。`, hPath);
                continue;
            }

            const hp = window.detectPrefix(h, /^(H\d+)_/);
            if (!hp) {
                pushIssue(errors, warnings, 'warning', 'INVALID_HORSE_PREFIX', `${hPath} に有効な接頭辞(Hnn_)が見つかりません（馬名・馬情報欠落のため計算対象外）。`, hPath);
                continue;
            }

            // Detect mixed prefixes inside the same horse object (e.g., H01_ + X01_)
            const mixedKeys = Object.keys(h).filter(function (k) {
                const m = k.match(/^([A-Z]\d+)_/);
                return m && m[1] !== hp;
            });
            if (mixedKeys.length > 0) {
                pushIssue(
                    errors,
                    warnings,
                    'warning',
                    'INVALID_HORSE_PREFIX',
                    `${hPath} 内に接頭辞 ${hp}_ と異なるキーが混在しています: ${mixedKeys.join(', ')}`,
                    hPath
                );
            }

            if (h[hp + '_IsScratched']) continue;

            const horseNoRaw = h[hp + '_HorseNo'];
            const hasHorseNo = (horseNoRaw !== null && horseNoRaw !== undefined && String(horseNoRaw).trim() !== '');
            if (!hasHorseNo) {
                pushIssue(errors, warnings, 'warning', 'MISSING_HORSE_NO', `${hPath} の馬番が欠落しています（補完値: -）。`, `${hPath}.${hp}_HorseNo`);
            } else {
                const noKey = String(horseNoRaw).trim();
                if (seenHorseNos.has(noKey)) {
                    pushIssue(
                        errors,
                        warnings,
                        'warning',
                        'DUPLICATE_HORSE_NO',
                        `馬番 ${noKey} が重複しています（${seenHorseNos.get(noKey)} と ${hPath}）。`,
                        `${hPath}.${hp}_HorseNo`
                    );
                } else {
                    seenHorseNos.set(noKey, hPath);
                }
            }

            const horseName = h[hp + '_HorseName'];
            if (!isNonEmptyString(horseName)) {
                pushIssue(errors, warnings, 'warning', 'MISSING_HORSE_NAME', `${hPath} の馬名が欠落しています（補完値: 不明）。`, `${hPath}.${hp}_HorseName`);
            }

            const sex = h[hp + '_Sex'];
            if (!isNonEmptyString(sex) || !validSexes.includes(sex.trim())) {
                pushIssue(errors, warnings, 'warning', 'MISSING_HORSE_SEX', `${hPath} の性別が欠落または不正です（補完値: 牡）。`, `${hPath}.${hp}_Sex`);
            }

            const ageRaw = h[hp + '_Age'];
            if (ageRaw === null || ageRaw === undefined || ageRaw === '' || !Number.isFinite(Number(ageRaw))) {
                pushIssue(errors, warnings, 'warning', 'MISSING_HORSE_AGE', `${hPath} の馬齢が欠落または不正です（補完値: 4）。`, `${hPath}.${hp}_Age`);
            } else {
                const ageNum = Number(ageRaw);
                if (ageNum < 2 || ageNum > 15) {
                    pushIssue(errors, warnings, 'warning', 'OUT_OF_RANGE_HORSE_AGE', `${hPath} の馬齢が想定範囲(2〜15歳)外です: ${ageNum}`, `${hPath}.${hp}_Age`);
                }
            }

            const cwRaw = h[hp + '_CarriedWeight'];
            if (cwRaw === null || cwRaw === undefined || cwRaw === '' || !Number.isFinite(Number(cwRaw))) {
                pushIssue(errors, warnings, 'warning', 'MISSING_CARRIED_WEIGHT', `${hPath} の斤量が欠落または不正です（補完値: 55.0kg）。`, `${hPath}.${hp}_CarriedWeight`);
            } else {
                const cwNum = Number(cwRaw);
                if (cwNum < 45.0 || cwNum > 70.0) {
                    pushIssue(errors, warnings, 'warning', 'OUT_OF_RANGE_CARRIED_WEIGHT', `${hPath} の斤量が想定範囲(45.0〜70.0kg)外です: ${cwNum}kg`, `${hPath}.${hp}_CarriedWeight`);
                }
            }

            const pastList = h[hp + '_PastRaces'];
            if (!Array.isArray(pastList)) continue;

            for (let j = 0; j < pastList.length; j++) {
                const p = pastList[j];
                const pPath = `${hPath}.${hp}_PastRaces[${j}]`;
                if (!p || typeof p !== 'object' || Array.isArray(p)) {
                    pushIssue(errors, warnings, 'warning', 'INVALID_PAST_RACE_PREFIX', `${pPath} がオブジェクト形式ではないためスキップされます。`, pPath);
                    continue;
                }

                const pp = window.detectPrefix(p, /^(H\d+_P\d+)_/);
                if (!pp || !pp.startsWith(hp + '_')) {
                    pushIssue(errors, warnings, 'warning', 'INVALID_PAST_RACE_PREFIX', `${pPath} の接頭辞(${pp || 'なし'})が馬接頭辞(${hp}_)と整合していません。`, pPath);
                    continue;
                }

                if (!isNonEmptyString(p[pp + '_TrackType'])) {
                    pushIssue(errors, warnings, 'warning', 'MISSING_PAST_RACE_TRACK_TYPE', `${pPath} の馬場種別が欠落しているためスキップされます。`, `${pPath}.${pp}_TrackType`);
                }

                const pDistRaw = p[pp + '_Distance'];
                if (pDistRaw === null || pDistRaw === undefined || pDistRaw === '' || !Number.isFinite(Number(pDistRaw)) || Number(pDistRaw) <= 0) {
                    pushIssue(errors, warnings, 'warning', 'MISSING_PAST_RACE_DISTANCE', `${pPath} の距離が欠落しているためスキップされます。`, `${pPath}.${pp}_Distance`);
                } else {
                    const pDistNum = Number(pDistRaw);
                    if (pDistNum < 800 || pDistNum > 4000) {
                        pushIssue(errors, warnings, 'warning', 'OUT_OF_RANGE_PAST_RACE_DISTANCE', `${pPath} の距離が想定範囲(800〜4000m)外です: ${pDistNum}m`, `${pPath}.${pp}_Distance`);
                    }
                }

                if (!isNonEmptyString(p[pp + '_RaceDate'])) {
                    pushIssue(errors, warnings, 'warning', 'DEFAULT_FALLBACK_PAST_DATE', `${pPath} の日付が欠落しているため既定値「不明」で補完しました。`, `${pPath}.${pp}_RaceDate`);
                }

                if (!isNonEmptyString(p[pp + '_Location'])) {
                    pushIssue(errors, warnings, 'warning', 'DEFAULT_FALLBACK_PAST_LOCATION', `${pPath} の競馬場が欠落しているため既定値「不明」で補完しました。`, `${pPath}.${pp}_Location`);
                }

                if (!isNonEmptyString(p[pp + '_SurfaceCond'])) {
                    pushIssue(errors, warnings, 'warning', 'DEFAULT_FALLBACK_PAST_SURFACE_COND', `${pPath} の馬場状態が欠落しているため既定値「良」で補完しました。`, `${pPath}.${pp}_SurfaceCond`);
                }

                if (!isNonEmptyString(p[pp + '_ClassRank'])) {
                    pushIssue(errors, warnings, 'warning', 'DEFAULT_FALLBACK_PAST_CLASS_RANK', `${pPath} のクラスが欠落しているため既定値「F」で補完しました。`, `${pPath}.${pp}_ClassRank`);
                }

                const pWeightRaw = p[pp + '_CarriedWeight'];
                if (pWeightRaw === null || pWeightRaw === undefined || pWeightRaw === '' || !Number.isFinite(Number(pWeightRaw))) {
                    pushIssue(errors, warnings, 'warning', 'DEFAULT_FALLBACK_PAST_WEIGHT', `${pPath} の斤量が欠落しているため今回斤量で補完しました。`, `${pPath}.${pp}_CarriedWeight`);
                } else {
                    const pWeightNum = Number(pWeightRaw);
                    if (pWeightNum < 45.0 || pWeightNum > 70.0) {
                        pushIssue(errors, warnings, 'warning', 'OUT_OF_RANGE_PAST_WEIGHT', `${pPath} の斤量が想定範囲(45.0〜70.0kg)外です: ${pWeightNum}kg`, `${pPath}.${pp}_CarriedWeight`);
                    }
                }

                const f3fRaw = p[pp + '_Front3F'];
                if (f3fRaw !== null && f3fRaw !== undefined && f3fRaw !== '') {
                    const f3fNum = parseFloat(f3fRaw);
                    if (isNaN(f3fNum) || f3fNum < 20.0 || f3fNum > 60.0) {
                        pushIssue(errors, warnings, 'warning', 'OUT_OF_RANGE_FRONT3F', `${pPath} の前3Fが想定範囲(20.0〜60.0秒)外です: ${f3fRaw}`, `${pPath}.${pp}_Front3F`);
                    }
                }

                const f3bRaw = p[pp + '_Back3F'];
                if (f3bRaw !== null && f3bRaw !== undefined && f3bRaw !== '') {
                    const f3bNum = parseFloat(f3bRaw);
                    if (isNaN(f3bNum) || f3bNum < 20.0 || f3bNum > 60.0) {
                        pushIssue(errors, warnings, 'warning', 'OUT_OF_RANGE_BACK3F', `${pPath} の後3Fが想定範囲(20.0〜60.0秒)外です: ${f3bRaw}`, `${pPath}.${pp}_Back3F`);
                    }
                }

                const pHeadRaw = p[pp + '_HorseCount'];
                let pHeadNum = null;
                if (pHeadRaw !== null && pHeadRaw !== undefined && pHeadRaw !== '') {
                    pHeadNum = Number(pHeadRaw);
                    if (!Number.isInteger(pHeadNum) || pHeadNum < 1 || pHeadNum > 28) {
                        pushIssue(errors, warnings, 'warning', 'OUT_OF_RANGE_PAST_HORSE_COUNT', `${pPath} の頭数が想定範囲(1〜28頭)外です: ${pHeadRaw}`, `${pPath}.${pp}_HorseCount`);
                        pHeadNum = null;
                    }
                }

                const corners = p[pp + '_Corners'];
                if (Array.isArray(corners) && corners.length > 0) {
                    const badCorner = corners.some(function (c) {
                        const cn = Number(c);
                        if (!Number.isInteger(cn) || cn < 1) return true;
                        if (pHeadNum !== null && cn > pHeadNum) return true;
                        return false;
                    });
                    if (badCorner) {
                        pushIssue(errors, warnings, 'warning', 'OUT_OF_RANGE_PAST_CORNERS', `${pPath} のコーナー通過順が頭数範囲外または不正です: ${JSON.stringify(corners)}`, `${pPath}.${pp}_Corners`);
                    }
                }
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

        const validation = validateStructuredInput(input, opts, strictness, errors, warnings);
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
                        distance: raceObj.RC_Distance || 2000,
                        trackType: raceObj.RC_TrackType || '芝',
                        trackDetail: raceObj.RC_TrackDetail || '標準',
                        weightRule: raceObj.RC_WeightRule || '馬齢',
                        classRank: raceObj.RC_ClassRank || 'F',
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
                        distance: raceObj.RC_Distance || 2000,
                        trackType: raceObj.RC_TrackType || '芝',
                        trackDetail: raceObj.RC_TrackDetail || '標準',
                        weightRule: raceObj.RC_WeightRule || '馬齢',
                        classRank: raceObj.RC_ClassRank || 'F',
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
                    distance: raceObj.RC_Distance || 2000,
                    trackType: raceObj.RC_TrackType || '芝',
                    location: raceObj.RC_Location || '不明',
                    weightRule: raceObj.RC_WeightRule || '馬齢',
                    trackDetail: raceObj.RC_TrackDetail || '標準',
                    raceName: raceObj.RC_RaceName || '',
                    classRank: raceObj.RC_ClassRank || 'F',
                    is2yo: validation.is2yo,
                    raceMonth: validation.raceMonth,
                    predictedPace: null
                } : null
            };
        }

        const target = {
            distance: raceObj.RC_Distance || 2000,
            trackType: raceObj.RC_TrackType || '芝',
            location: raceObj.RC_Location || '不明',
            weightRule: raceObj.RC_WeightRule || '馬齢',
            trackDetail: raceObj.RC_TrackDetail || '標準',
            raceName: raceObj.RC_RaceName || '',
            classRank: raceObj.RC_ClassRank || 'F',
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

        const predictedPace = window.analyzeRacePaceFromStructured(horsesArr, target);
        target.predictedPace = predictedPace;

        const processedData = {};
        const formattedRatios = {};
        const seenCalcErrors = new Set();

        for (let i = 0; i < ratios.length; i++) {
            const ratioDef = ratios[i];
            const data = window.calculateATVFromStructured(horsesArr, target, ratioDef, { useDynamicPace: useDynamicPace });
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
