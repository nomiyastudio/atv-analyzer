window.validateAtvInput = function(input) {
    const errors = [];
    const warnings = [];

    const addIssue = (level, code, message, path) => {
        const issue = { level, code, message, path };
        if (level === 'error') {
            errors.push(issue);
        } else {
            warnings.push(issue);
        }
    };

    const isBlank = (val) => val === null || val === undefined || (typeof val === 'string' && val.trim() === '');

    if (!input || typeof input !== 'object' || Array.isArray(input)) {
        addIssue('error', 'INVALID_INPUT', '入力データがJSONオブジェクトではありません。', '$');
        return { errors, warnings };
    }

    if (input.Schema !== 'atv_v1') {
        addIssue('error', 'SCHEMA_MISMATCH', `Schemaが atv_v1 と一致しません（受信値: ${String(input.Schema)}）。`, 'Schema');
    }

    const hasValidRace = Boolean(input.Race && typeof input.Race === 'object' && !Array.isArray(input.Race));
    if (!hasValidRace) {
        addIssue('error', 'MISSING_RACE', 'Raceオブジェクトが欠落しているか不正です。', 'Race');
    }

    if (!Array.isArray(input.Horses)) {
        addIssue('error', 'MISSING_HORSES', 'Horses配列が欠落しているか不正です。', 'Horses');
    } else if (input.Horses.length === 0) {
        addIssue('error', 'EMPTY_HORSES', 'Horses配列が空です。', 'Horses');
    }

    if (errors.length > 0) {
        return { errors, warnings };
    }

    const race = input.Race;
    const validTrackTypes = ['芝', 'ダ', 'ダート'];
    const validClassRanks = ['S', 'A', 'B', 'C', 'D', 'E', 'F'];

    const raceKeys = Object.keys(race);
    for (let i = 0; i < raceKeys.length; i++) {
        const k = raceKeys[i];
        if (!k.startsWith('RC_')) {
            addIssue('warning', 'INVALID_RACE_PREFIX', `Race内のキー "${k}" は接頭辞 RC_ で始まっていません。`, `Race.${k}`);
        }
    }

    if (isBlank(race.RC_Location) || race.RC_Location === '不明') {
        addIssue('warning', 'MISSING_RACE_FIELD', '必須レース条件「競馬場 (RC_Location)」が欠落しています。既定値で継続します。', 'Race.RC_Location');
    }

    if (isBlank(race.RC_TrackType)) {
        addIssue('warning', 'MISSING_RACE_FIELD', '必須レース条件「馬場種別 (RC_TrackType)」が欠落しています。既定値で継続します。', 'Race.RC_TrackType');
    } else if (!validTrackTypes.includes(race.RC_TrackType)) {
        addIssue('warning', 'INVALID_RACE_FIELD', `必須レース条件「馬場種別 (RC_TrackType)」の値が不正です（値: ${String(race.RC_TrackType)}）。`, 'Race.RC_TrackType');
    }

    if (isBlank(race.RC_Distance)) {
        addIssue('warning', 'MISSING_RACE_FIELD', '必須レース条件「距離 (RC_Distance)」が欠落しています。既定値で継続します。', 'Race.RC_Distance');
    } else {
        const dist = Number(race.RC_Distance);
        if (!Number.isFinite(dist) || dist < 800 || dist > 4000) {
            addIssue('warning', 'INVALID_RACE_FIELD', `必須レース条件「距離 (RC_Distance)」が範囲外です（値: ${String(race.RC_Distance)}）。`, 'Race.RC_Distance');
        }
    }

    if (isBlank(race.RC_WeightRule)) {
        addIssue('warning', 'MISSING_RACE_FIELD', '必須レース条件「負担条件 (RC_WeightRule)」が欠落しています。既定値で継続します。', 'Race.RC_WeightRule');
    }

    if (isBlank(race.RC_ClassRank)) {
        addIssue('warning', 'MISSING_RACE_FIELD', '必須レース条件「クラス (RC_ClassRank)」が欠落しています。既定値で継続します。', 'Race.RC_ClassRank');
    } else if (!validClassRanks.includes(race.RC_ClassRank)) {
        addIssue('warning', 'INVALID_RACE_FIELD', `必須レース条件「クラス (RC_ClassRank)」の値が不正です（値: ${String(race.RC_ClassRank)}）。`, 'Race.RC_ClassRank');
    }

    if (isBlank(race.RC_RaceMonth)) {
        addIssue('warning', 'MISSING_RACE_FIELD', '必須レース条件「開催月 (RC_RaceMonth)」が欠落しています。既定値で継続します。', 'Race.RC_RaceMonth');
    } else {
        const month = Number(race.RC_RaceMonth);
        if (!Number.isInteger(month) || month < 1 || month > 12) {
            addIssue('warning', 'INVALID_RACE_FIELD', `必須レース条件「開催月 (RC_RaceMonth)」が不正です（値: ${String(race.RC_RaceMonth)}）。`, 'Race.RC_RaceMonth');
        }
    }

    if (!isBlank(race.RC_HorseCount)) {
        const declaredCount = Number(race.RC_HorseCount);
        if (Number.isFinite(declaredCount) && declaredCount > 0 && declaredCount !== input.Horses.length) {
            addIssue('warning', 'HORSE_COUNT_MISMATCH', `Raceの頭数 (${declaredCount}) とHorses件数 (${input.Horses.length}) が一致しません。`, 'Race.RC_HorseCount');
        }
    }

    const seenHorsePrefixes = new Set();
    const horseNoOccurrences = new Map();
    const horseMeta = [];

    for (let i = 0; i < input.Horses.length; i++) {
        const h = input.Horses[i];
        const basePath = `Horses[${i}]`;
        if (!h || typeof h !== 'object' || Array.isArray(h)) {
            addIssue('warning', 'INVALID_HORSE_OBJECT', `Horses[${i}] がオブジェクトではありません。`, basePath);
            continue;
        }

        const keys = Object.keys(h);
        const prefixSet = new Set();
        let hasInvalidPrefixKey = false;
        for (let ki = 0; ki < keys.length; ki++) {
            const m = keys[ki].match(/^(H\d{2,})_/);
            if (!m) {
                hasInvalidPrefixKey = true;
            } else {
                prefixSet.add(m[1]);
            }
        }

        const hp = prefixSet.size > 0 ? Array.from(prefixSet)[0] : '';
        if (keys.length === 0 || hasInvalidPrefixKey || prefixSet.size !== 1) {
            addIssue('warning', 'INVALID_HORSE_PREFIX', `${basePath} のキー接頭辞（H01_ 等）が不正または混在しています。`, basePath);
        }

        if (hp) {
            if (seenHorsePrefixes.has(hp)) {
                addIssue('warning', 'INVALID_HORSE_PREFIX', `${basePath} の接頭辞 "${hp}_" が他の馬と重複しています。`, basePath);
            } else {
                seenHorsePrefixes.add(hp);
            }
        }

        if (!hp) continue;

        const horseName = h[hp + '_HorseName'];
        if (isBlank(horseName)) {
            addIssue('warning', 'MISSING_HORSE_NAME', `${basePath} (${hp}) の馬名が欠落しています。`, `${basePath}.${hp}_HorseName`);
        }

        const horseNoRaw = h[hp + '_HorseNo'];
        if (!isBlank(horseNoRaw)) {
            const noKey = String(horseNoRaw).trim();
            if (!horseNoOccurrences.has(noKey)) {
                horseNoOccurrences.set(noKey, []);
            }
            horseNoOccurrences.get(noKey).push({ index: i, path: `${basePath}.${hp}_HorseNo`, horseNo: noKey });
        }

        const carriedWeightRaw = h[hp + '_CarriedWeight'];
        if (!isBlank(carriedWeightRaw)) {
            const w = Number(carriedWeightRaw);
            if (!Number.isFinite(w) || w < 40 || w > 70) {
                addIssue('warning', 'OUT_OF_RANGE_HORSE_FIELD', `${basePath} の斤量が範囲外です（値: ${String(carriedWeightRaw)}）。`, `${basePath}.${hp}_CarriedWeight`);
            }
        }

        const ageRaw = h[hp + '_Age'];
        if (!isBlank(ageRaw)) {
            const age = Number(ageRaw);
            if (!Number.isFinite(age) || age < 2 || age > 20) {
                addIssue('warning', 'OUT_OF_RANGE_HORSE_FIELD', `${basePath} の馬齢が範囲外です（値: ${String(ageRaw)}）。`, `${basePath}.${hp}_Age`);
            }
        }

        horseMeta.push({ horse: h, hp, basePath });
    }

    for (const [horseNo, entries] of horseNoOccurrences.entries()) {
        if (entries.length > 1) {
            for (let ei = 0; ei < entries.length; ei++) {
                addIssue('warning', 'DUPLICATE_HORSE_NO', `馬番 ${horseNo} が重複しています（${entries.length}件）。`, entries[ei].path);
            }
        }
    }

    for (let mi = 0; mi < horseMeta.length; mi++) {
        const { horse, hp, basePath } = horseMeta[mi];
        const pastRaces = horse[hp + '_PastRaces'];
        const pastListPath = `${basePath}.${hp}_PastRaces`;

        if (pastRaces === undefined || pastRaces === null) {
            continue;
        }
        if (!Array.isArray(pastRaces)) {
            addIssue('warning', 'INVALID_PAST_RACES', `${pastListPath} が配列ではありません。`, pastListPath);
            continue;
        }

        const expectedParentPrefixRe = new RegExp(`^(${hp}_P\\d{2,})_`);
        for (let j = 0; j < pastRaces.length; j++) {
            const p = pastRaces[j];
            const pPath = `${pastListPath}[${j}]`;
            if (!p || typeof p !== 'object' || Array.isArray(p)) {
                addIssue('warning', 'INVALID_PAST_OBJECT', `${pPath} がオブジェクトではありません。`, pPath);
                continue;
            }

            const pKeys = Object.keys(p);
            const ppSet = new Set();
            let hasBadPastPrefix = false;
            for (let pki = 0; pki < pKeys.length; pki++) {
                const m = pKeys[pki].match(expectedParentPrefixRe);
                if (!m) {
                    hasBadPastPrefix = true;
                } else {
                    ppSet.add(m[1]);
                }
            }

            const pp = ppSet.size > 0 ? Array.from(ppSet)[0] : '';
            if (pKeys.length === 0 || hasBadPastPrefix || ppSet.size !== 1) {
                addIssue('warning', 'INVALID_PAST_PREFIX', `${pPath} のキー接頭辞（${hp}_P01_ 等）が不正または混在しています。`, pPath);
            }

            let lookupPrefix = pp;
            if (!lookupPrefix) {
                for (let pki = 0; pki < pKeys.length; pki++) {
                    const fallbackMatch = pKeys[pki].match(/^(H\d{2,}_P\d{2,})_/);
                    if (fallbackMatch) {
                        lookupPrefix = fallbackMatch[1];
                        break;
                    }
                }
            }
            if (!lookupPrefix) continue;

            const rDate = p[lookupPrefix + '_RaceDate'];
            if (isBlank(rDate) || rDate === '不明') {
                addIssue('warning', 'MISSING_PAST_FIELD', `${pPath} の日付 (RaceDate) が欠落しています。`, `${pPath}.${lookupPrefix}_RaceDate`);
            }

            const loc = p[lookupPrefix + '_Location'];
            if (isBlank(loc) || loc === '不明') {
                addIssue('warning', 'MISSING_PAST_FIELD', `${pPath} の競馬場 (Location) が欠落しています。`, `${pPath}.${lookupPrefix}_Location`);
            }

            const trackType = p[lookupPrefix + '_TrackType'];
            if (isBlank(trackType)) {
                addIssue('warning', 'MISSING_PAST_FIELD', `${pPath} の馬場種別 (TrackType) が欠落しています。`, `${pPath}.${lookupPrefix}_TrackType`);
            }

            const distRaw = p[lookupPrefix + '_Distance'];
            if (isBlank(distRaw)) {
                addIssue('warning', 'MISSING_PAST_FIELD', `${pPath} の距離 (Distance) が欠落しています。`, `${pPath}.${lookupPrefix}_Distance`);
            } else {
                const dist = Number(distRaw);
                const maxPastDist = (trackType === '障') ? 4500 : 4000;
                if (!Number.isFinite(dist) || dist < 800 || dist > maxPastDist) {
                    addIssue('warning', 'OUT_OF_RANGE_PAST_FIELD', `${pPath} の距離 (Distance) が範囲外です（値: ${String(distRaw)}）。`, `${pPath}.${lookupPrefix}_Distance`);
                }
            }

            const cwRaw = p[lookupPrefix + '_CarriedWeight'];
            if (isBlank(cwRaw)) {
                addIssue('warning', 'MISSING_PAST_FIELD', `${pPath} の斤量 (CarriedWeight) が欠落しています。`, `${pPath}.${lookupPrefix}_CarriedWeight`);
            } else {
                const cw = Number(cwRaw);
                if (!Number.isFinite(cw) || cw < 40.0 || cw > 70.0) {
                    addIssue('warning', 'OUT_OF_RANGE_PAST_FIELD', `${pPath} の斤量 (CarriedWeight) が範囲外です（値: ${String(cwRaw)}）。`, `${pPath}.${lookupPrefix}_CarriedWeight`);
                }
            }

            const f3fRaw = p[lookupPrefix + '_Front3F'];
            if (!isBlank(f3fRaw)) {
                const f3f = Number(f3fRaw);
                if (!Number.isFinite(f3f) || f3f < 25.0 || f3f > 60.0) {
                    addIssue('warning', 'OUT_OF_RANGE_PAST_FIELD', `${pPath} の前半3F (Front3F) が範囲外です（値: ${String(f3fRaw)}）。`, `${pPath}.${lookupPrefix}_Front3F`);
                }
            }

            const f3bRaw = p[lookupPrefix + '_Back3F'];
            if (!isBlank(f3bRaw)) {
                const f3b = Number(f3bRaw);
                if (!Number.isFinite(f3b) || f3b < 25.0 || f3b > 60.0) {
                    addIssue('warning', 'OUT_OF_RANGE_PAST_FIELD', `${pPath} の後半3F (Back3F) が範囲外です（値: ${String(f3bRaw)}）。`, `${pPath}.${lookupPrefix}_Back3F`);
                }
            }

            let validHorseCount = null;
            const hcRaw = p[lookupPrefix + '_HorseCount'];
            if (!isBlank(hcRaw)) {
                const hc = Number(hcRaw);
                if (!Number.isInteger(hc) || hc < 1 || hc > 28) {
                    addIssue('warning', 'OUT_OF_RANGE_PAST_FIELD', `${pPath} の頭数 (HorseCount) が範囲外です（値: ${String(hcRaw)}）。`, `${pPath}.${lookupPrefix}_HorseCount`);
                } else {
                    validHorseCount = hc;
                }
            }

            const frRaw = p[lookupPrefix + '_FinishRank'];
            if (!isBlank(frRaw)) {
                const fr = Number(frRaw);
                if (!Number.isInteger(fr) || fr < 1 || fr > 28 || (validHorseCount !== null && fr > validHorseCount)) {
                    addIssue('warning', 'OUT_OF_RANGE_PAST_FIELD', `${pPath} の着順 (FinishRank) が範囲外です（値: ${String(frRaw)}）。`, `${pPath}.${lookupPrefix}_FinishRank`);
                }
            }

            const corners = p[lookupPrefix + '_Corners'];
            if (Array.isArray(corners)) {
                for (let ci = 0; ci < corners.length; ci++) {
                    const pos = Number(corners[ci]);
                    if (!Number.isInteger(pos) || pos < 1 || (validHorseCount !== null && pos > validHorseCount)) {
                        addIssue('warning', 'OUT_OF_RANGE_PAST_FIELD', `${pPath} の通過順 (Corners[${ci}]) が範囲外です（値: ${String(corners[ci])}）。`, `${pPath}.${lookupPrefix}_Corners[${ci}]`);
                    }
                }
            }
        }
    }

    if (input.Meta && typeof input.Meta === 'object' && input.Meta.selfCheck && typeof input.Meta.selfCheck === 'object') {
        const sc = input.Meta.selfCheck;
        if (typeof sc.missingHorseFieldCount === 'number' && sc.missingHorseFieldCount > 0) {
            addIssue('warning', 'META_SELF_CHECK_MISSING_HORSE_FIELDS', `ブックマークレット抽出セルフチェックで出走馬必須項目の欠落が ${sc.missingHorseFieldCount} 件検出されました。`, 'Meta.selfCheck.missingHorseFieldCount');
        }
        if (typeof sc.missingPastRaceFieldCount === 'number' && sc.missingPastRaceFieldCount > 0) {
            addIssue('warning', 'META_SELF_CHECK_MISSING_PAST_FIELDS', `ブックマークレット抽出セルフチェックで過去走必須項目の欠落が ${sc.missingPastRaceFieldCount} 件検出されました。`, 'Meta.selfCheck.missingPastRaceFieldCount');
        }
    }

    return { errors, warnings };
};
