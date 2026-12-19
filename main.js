window.ALLOWED_BM_ORIGINS = [
    'https://race.netkeiba.com',
    'https://race.sp.netkeiba.com',
    'https://nar.netkeiba.com',
    'https://nar.sp.netkeiba.com'
];
window.ALLOWED_BM_ORIGIN = window.ALLOWED_BM_ORIGINS[0];
window.legacyD1Raw = null;
window.lastAnalysisContext = null;
window.currentInputMode = 'legacy';
window.isInitialFromBm = (new URLSearchParams(location.search).get('from') === 'bm') || /^#bm=/.test(location.hash || '');

window.switchInputMode = function(mode) {
    const normalizedMode = (mode === 'json') ? 'json' : 'legacy';
    window.currentInputMode = normalizedMode;

    const legacyRadio = document.getElementById('inputMode-legacy');
    const jsonRadio = document.getElementById('inputMode-json');
    const legacyContainer = document.getElementById('legacyInputsContainer');
    const jsonContainer = document.getElementById('jsonInputsContainer');

    if (legacyRadio) legacyRadio.checked = (normalizedMode === 'legacy');
    if (jsonRadio) jsonRadio.checked = (normalizedMode === 'json');
    if (legacyContainer) legacyContainer.classList.toggle('hidden-element', normalizedMode !== 'legacy');
    if (jsonContainer) jsonContainer.classList.toggle('hidden-element', normalizedMode !== 'json');
};

window.isStructuredAtvV1 = function(obj) {
    return Boolean(obj && typeof obj === 'object' && obj.Schema === 'atv_v1' && obj.Race && Array.isArray(obj.Horses));
};

window.isStructuredAtvV2 = function(obj) {
    return Boolean(obj && typeof obj === 'object' && obj.schema === 'atv_v2' && obj.race && Array.isArray(obj.horses));
};

window.isStructuredAtvData = function(obj) {
    return window.isStructuredAtvV1(obj) || window.isStructuredAtvV2(obj);
};

window.isLegacyAtvData = function(obj) {
    return Boolean(obj && typeof obj === 'object' && typeof obj.d1_raw === 'string' && typeof obj.d2_raw === 'string');
};

window.extractLegacyFileMeta = function(d1) {
    let location = "不明";
    let raceNo = "";
    let raceName = "";

    const lines = (d1 || "").split('\n').map(l => l.trim());
    for (let i = 0; i < lines.length; i++) {
        let line = lines[i];

        let mLoc = line.match(/(\d+)回\s+([^\s]+)\s+\d+日目/);
        if (mLoc && mLoc[2]) {
            location = mLoc[2].replace("競馬", "");
        }

        let mNo = line.match(/^(\d{1,2})R$/);
        if (mNo) {
            raceNo = mNo[1].padStart(2, '0') + "R";
            if (i + 2 < lines.length && lines[i + 2].includes("発走")) {
                raceName = lines[i + 1];
            }
        }
        if (location !== "不明" && raceNo && raceName) break;
    }

    if (location === "不明") {
        const locs = ["札幌", "函館", "福島", "新潟", "東京", "中山", "中京", "京都", "阪神", "小倉", "川崎", "大井", "船橋", "浦和", "盛岡", "水沢", "門別", "園田", "姫路", "名古屋", "笠松", "金沢", "高知", "佐賀"];
        let text = (d1 || "").replace(/\s+/g, "");
        for (let l of locs) {
            if (text.includes(l)) {
                location = l;
                break;
            }
        }
    }

    return { location, raceNo, raceName };
};

window.buildProjectFileName = function(location, raceNo, raceName, dateStr) {
    let cleanRaceName = "";
    if (raceName) {
        cleanRaceName = raceName.replace(/[\\/:*?"<>|]/g, "").trim();
        if (cleanRaceName.length > 10) {
            cleanRaceName = cleanRaceName.substring(0, 10);
        }
    }
    let cleanRaceNo = "";
    if (raceNo) {
        let mNo = String(raceNo).match(/^(\d{1,2})R?$/);
        cleanRaceNo = mNo ? mNo[1].padStart(2, '0') + "R" : String(raceNo).trim();
    }

    let fileNameParts = ["ATV", location || "不明"];
    if (cleanRaceNo) fileNameParts.push(cleanRaceNo);
    if (cleanRaceName) fileNameParts.push(cleanRaceName);
    fileNameParts.push(dateStr);

    return fileNameParts.join("_") + ".json";
};

window.saveProject = function() {
    const mode = window.currentInputMode || 'legacy';
    const now = new Date();
    const yyyy = now.getFullYear();
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    const dd = String(now.getDate()).padStart(2, '0');
    const todayStr = `${yyyy}${mm}${dd}`;

    let fileName = "";
    let outputData = null;

    if (mode === 'legacy') {
        const d1 = document.getElementById('data1').value;
        const d2 = document.getElementById('data2').value;
        if (!d1 || !d2) {
            alert("保存するデータ（入力欄）が不足しています。");
            return;
        }

        const meta = window.extractLegacyFileMeta(d1);
        fileName = window.buildProjectFileName(meta.location, meta.raceNo, meta.raceName, todayStr);

        let cleanRaceName = "";
        if (meta.raceName) {
            cleanRaceName = meta.raceName.replace(/[\\/:*?"<>|]/g, "").trim();
            if (cleanRaceName.length > 10) {
                cleanRaceName = cleanRaceName.substring(0, 10);
            }
        }

        outputData = {
            d1_raw: d1,
            d2_raw: d2,
            race_info: `${meta.location}${meta.raceNo}${cleanRaceName ? ' ' + cleanRaceName : ''}`,
            timestamp: now.toISOString(),
            version: window.SYSTEM_VERSION
        };
    } else {
        const rawInput = document.getElementById('dataInput').value.trim();
        if (!rawInput) {
            alert("保存するデータ（入力欄）が不足しています。");
            return;
        }

        let parsed;
        try {
            parsed = JSON.parse(rawInput);
        } catch (e) {
            alert("保存できるJSON形式ではありません。");
            return;
        }

        outputData = parsed;
        if (window.isStructuredAtvV1(parsed)) {
            const race = parsed.Race;
            const dateStr = (race.RC_RaceDate && /^\d{4}-\d{2}-\d{2}$/.test(race.RC_RaceDate))
                ? race.RC_RaceDate.replace(/-/g, '')
                : todayStr;
            fileName = window.buildProjectFileName(race.RC_Location, race.RC_RaceNo, race.RC_RaceName, dateStr);
        } else if (window.isStructuredAtvV2(parsed)) {
            const race = parsed.race;
            const dateStr = (race.raceDate && /^\d{4}-\d{2}-\d{2}$/.test(race.raceDate))
                ? race.raceDate.replace(/-/g, '')
                : todayStr;
            fileName = window.buildProjectFileName(race.location, race.raceNo, race.raceName, dateStr);
        } else if (window.isLegacyAtvData(parsed)) {
            const meta = window.extractLegacyFileMeta(parsed.d1_raw);
            fileName = window.buildProjectFileName(meta.location, meta.raceNo, meta.raceName, todayStr);
        } else {
            alert("サポートされていないJSON形式です。");
            return;
        }
    }

    const blob = new Blob([JSON.stringify(outputData, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);

    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
};

window.loadProject = function(event) {
    const file = event.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = function(e) {
        try {
            const data = JSON.parse(e.target.textContent || e.target.result);
            if (window.isStructuredAtvData(data)) {
                window.switchInputMode('json');
                document.getElementById('dataInput').value = JSON.stringify(data, null, 2);
                window.runAnalysis();
            } else if (window.isLegacyAtvData(data)) {
                window.switchInputMode('legacy');
                document.getElementById('data1').value = data.d1_raw;
                document.getElementById('data2').value = data.d2_raw;
                window.runAnalysis();
            } else {
                throw new Error("ファイル形式が正しくありません。");
            }
        } catch (err) {
            alert("読み込みに失敗しました: " + err.message);
        }
        event.target.value = '';
    };
    reader.readAsText(file);
};

window.pasteFromClipboard = async function(targetId) {
    try {
        const text = await navigator.clipboard.readText();
        document.getElementById(targetId).value = text;
    } catch (err) {
        alert("クリップボードの読み取りに失敗しました。\n手動で貼り付けてください。");
    }
};

window.promptRaceMonthModal = function() {
    return new Promise(resolve => {
        window.resolveMonthCallback = resolve;
        document.getElementById('month-prompt-modal').classList.remove('hidden-element');
    });
};

window.detectRaceMonthFromStructured = async function(raceObj) {
    const is2yo = Boolean(raceObj && raceObj.RC_Is2Yo);
    const weekMonths = Array.isArray(raceObj && raceObj.RC_WeekMonths) ? raceObj.RC_WeekMonths : [];
    let raceMonth = null;

    if (is2yo && weekMonths.includes(9) && weekMonths.includes(10)) {
        raceMonth = await window.promptRaceMonthModal();
    } else if (raceObj && raceObj.RC_RaceMonth) {
        raceMonth = raceObj.RC_RaceMonth;
    } else if (weekMonths.length > 0) {
        raceMonth = weekMonths[weekMonths.length - 1];
    } else {
        raceMonth = 11;
    }

    return { is2yo: is2yo, month: raceMonth };
};

window.buildTargetFromStructured = function(raceObj, monthData) {
    return {
        distance: raceObj.RC_Distance || 2000,
        trackType: raceObj.RC_TrackType || "芝",
        location: raceObj.RC_Location || "不明",
        weightRule: raceObj.RC_WeightRule || "馬齢",
        trackDetail: raceObj.RC_TrackDetail || "標準",
        raceName: raceObj.RC_RaceName || "",
        classRank: raceObj.RC_ClassRank || "F",
        is2yo: monthData.is2yo,
        raceMonth: monthData.month
    };
};

window.executeAnalysisCore = function(context, precomputedCoreOut, applyRecommendedRatio) {
    if (context && context.mode === 'structured' && typeof window.runAtvAnalysisInternal === 'function') {
        const coreOut = precomputedCoreOut || window.runAtvAnalysisInternal(context.input, {
            strictness: 'lenient',
            useDynamicPace: window.useDynamicPace,
            raceMonthOverride: context.raceMonthOverride
        });

        if (applyRecommendedRatio && coreOut.recommendedRatioId) {
            window.globalRatioId = coreOut.recommendedRatioId;
        }

        window.processedData = coreOut.processedData || {};
        window.lastAnalysisResult = coreOut.result;

        const hasAuditIssues = coreOut.result.status === 'error';
        const allAuditErrors = (coreOut.result.audit && Array.isArray(coreOut.result.audit.errors))
            ? coreOut.result.audit.errors.map(e => e.message)
            : [];
        const allAuditWarnings = (coreOut.result.audit && Array.isArray(coreOut.result.audit.warnings))
            ? coreOut.result.audit.warnings.map(w => w.message)
            : [];
        const renderTarget = coreOut.target || {
            distance: 2000,
            trackType: '芝',
            location: '不明',
            weightRule: '馬齢',
            trackDetail: '標準',
            raceName: '',
            classRank: 'F',
            predictedPace: null
        };

        window.renderUI(renderTarget, hasAuditIssues, allAuditErrors, allAuditWarnings);
        window.switchRatio(window.globalRatioId);
        return;
    }

    const ratios = [
        { f: 0.0, b: 1.0, id: '00' },
        { f: 0.1, b: 0.9, id: '01' },
        { f: 0.2, b: 0.8, id: '02' },
        { f: 0.3, b: 0.7, id: '03' },
        { f: 0.4, b: 0.6, id: '04' },
        { f: 0.5, b: 0.5, id: '05' }
    ];

    let globalHasAuditIssues = false;
    let allAuditErrors = [];
    window.processedData = {};

    ratios.forEach(ratio => {
        const data = (context.mode === 'structured')
            ? window.calculateATVFromStructured(context.horses, context.target, ratio)
            : window.calculateATV(context.horseBlocks, context.validHorseNames, context.target, ratio);
        window.processedData[ratio.id] = { ...data, target: context.target };

        if (data.auditErrors.length > 0 || data.auditWarnings.length > 0) {
            globalHasAuditIssues = true;
            data.auditErrors.forEach(err => {
                if (!allAuditErrors.includes(err)) {
                    allAuditErrors.push(err);
                }
            });
        }
    });

    window.renderUI(context.target, globalHasAuditIssues, allAuditErrors);
    window.switchRatio(window.globalRatioId);
};

window.runAnalysis = async function() {
    const mode = window.currentInputMode || 'legacy';
    const btn = document.getElementById('runBtn');
    const resultArea = document.getElementById('resultArea');

    let parsed = null;
    let isStructured = false;
    let legacyD1 = '';
    let legacyD2 = '';

    if (mode === 'legacy') {
        legacyD1 = document.getElementById('data1').value;
        legacyD2 = document.getElementById('data2').value;
        if (!legacyD1 || !legacyD2) {
            alert("データ①とデータ②の両方を入力してください。");
            return;
        }
    } else {
        const rawInput = document.getElementById('dataInput').value.trim();
        if (!rawInput) {
            alert("解析データ（JSON）を入力してください。");
            return;
        }

        try {
            parsed = JSON.parse(rawInput);
        } catch (e) {
            alert("入力データのJSON形式が正しくありません。\nブックマークレットから送信するか、正しいJSONを貼り付けてください。");
            return;
        }

        isStructured = window.isStructuredAtvData(parsed);
        const isLegacyJson = !isStructured && window.isLegacyAtvData(parsed);
        if (!isStructured && !isLegacyJson) {
            alert("サポートされていないJSON形式です。");
            return;
        }
        if (isLegacyJson) {
            legacyD1 = parsed.d1_raw;
            legacyD2 = parsed.d2_raw;
        }
    }

    btn.disabled = true;
    btn.innerText = "解析中...";
    resultArea.innerHTML = "";
    window.processedData = {};
    window.lastAnalysisContext = null;
    window.lastAnalysisResult = null;
    window.globalSortType = 'adjWeighted';
    window.globalSortDirection = 'asc';
    window.globalRatioId = '02';
    window.useDynamicPace = true;

    try {
        let monthData = null;
        let structuredProbe = null;
        let raceMonthOverride = null;

        if (isStructured) {
            structuredProbe = window.runAtvAnalysisInternal(parsed, {
                strictness: 'lenient',
                useDynamicPace: window.useDynamicPace
            });
            if (structuredProbe.result.status === 'needs_input' &&
                structuredProbe.result.needsInput &&
                structuredProbe.result.needsInput.code === 'AMBIGUOUS_2YO_RACE_MONTH') {
                raceMonthOverride = await window.promptRaceMonthModal();
                structuredProbe = null;
            }
        } else {
            monthData = await window.detectRaceMonth(legacyD1);
        }

        setTimeout(() => {
            try {
                let context = null;
                let target = null;

                if (isStructured) {
                    window.legacyD1Raw = null;
                    context = {
                        mode: 'structured',
                        input: parsed,
                        raceMonthOverride: raceMonthOverride
                    };
                    window.lastAnalysisContext = context;
                    window.executeAnalysisCore(context, structuredProbe, true);
                    return;
                } else {
                    window.legacyD1Raw = legacyD1;
                    const legacyParsed = window.parseAllData(legacyD1, legacyD2);
                    target = legacyParsed.target;
                    target.is2yo = monthData.is2yo;
                    target.raceMonth = monthData.month;
                    context = {
                        mode: 'legacy',
                        validHorseNames: legacyParsed.validHorseNames,
                        target: target,
                        horseBlocks: legacyParsed.horseBlocks
                    };
                }

                if (target.location && target.location !== "不明") {
                    try {
                        let tCourse = window.getCourseData(target.location, target.trackType, target.distance, target.classRank || "F");
                        if (tCourse && tCourse.ratioId) {
                            window.globalRatioId = tCourse.ratioId;
                        }
                    } catch (e) {
                    }
                }

                if (window.analyzeRacePace) {
                    target.predictedPace = window.analyzeRacePace(context.horseBlocks, context.validHorseNames, target);
                }

                window.lastAnalysisContext = context;
                window.executeAnalysisCore(context);

            } catch (e) {
                alert("エラーが発生しました: " + e.message);
                console.error(e);
            } finally {
                btn.disabled = false;
                btn.innerHTML = `<span class="btn-text-pc">▶ 解析実行</span><span class="btn-text-sp">▶ 解析</span>`;
            }
        }, 50);
    } catch (e) {
        alert("日付判定処理でエラーが発生しました: " + e.message);
        console.error(e);
        btn.disabled = false;
        btn.innerHTML = `<span class="btn-text-pc">▶ 解析実行</span><span class="btn-text-sp">▶ 解析</span>`;
    }
};

window.switchRatio = function(id) {
    window.globalRatioId = id;
    let radio = document.getElementById('ratio-' + id);
    if (radio) {
        radio.checked = true;
    }

    let tableContainer = document.getElementById('tableContainer');
    if (tableContainer) {
        tableContainer.innerHTML = window.renderAvgRanking(id);
    }

    let logContainer = document.getElementById('detailedLogContainer');
    if (logContainer) {
        logContainer.innerHTML = window.renderDetailedLog(id);
    }
};

window.handleHeaderClick = function(clickedSortType) {
    if (clickedSortType === 'currentWeight' || clickedSortType === 'pace') {
        if (window.globalSortType === clickedSortType) {
            window.globalSortDirection = (window.globalSortDirection === 'asc') ? 'desc' : 'asc';
        } else {
            window.globalSortType = clickedSortType;
            window.globalSortDirection = 'asc';
        }
    } else {
        window.globalSortDirection = 'asc';
        window.globalSortType = clickedSortType;
    }

    window.switchRatio(window.globalRatioId);
};

window.togglePaceMode = function() {
    window.useDynamicPace = !window.useDynamicPace;

    if (window.lastAnalysisContext && window.processedData && window.processedData['02']) {
        const prevRatioId = window.globalRatioId;
        const prevSortType = window.globalSortType;
        const prevSortDir = window.globalSortDirection;
        const checkedMetrics = Array.from(document.querySelectorAll('.score-metric-cb:checked')).map(cb => cb.value);
        const checkedRatios = Array.from(document.querySelectorAll('.score-ratio-cb:checked')).map(cb => cb.value);
        const thresholdEl = document.getElementById('scoreThreshold');
        const prevThreshold = thresholdEl ? thresholdEl.value : null;

        window.globalSortType = prevSortType;
        window.globalSortDirection = prevSortDir;
        window.globalRatioId = prevRatioId;

        window.executeAnalysisCore(window.lastAnalysisContext);

        document.querySelectorAll('.score-metric-cb').forEach(cb => {
            cb.checked = checkedMetrics.includes(cb.value);
        });
        document.querySelectorAll('.score-ratio-cb').forEach(cb => {
            cb.checked = checkedRatios.includes(cb.value);
        });
        const newThresholdEl = document.getElementById('scoreThreshold');
        if (newThresholdEl && prevThreshold !== null) {
            newThresholdEl.value = prevThreshold;
        }
        window.runScoreAnalysis();
    } else {
        window.runAnalysis();
    }
};

window.bmDataReceived = false;

window.decodeBmHashPayload = function(hashStr) {
    if (!hashStr || !/^#bm=/.test(hashStr)) return null;
    try {
        let b64 = hashStr.slice(4).replace(/-/g, '+').replace(/_/g, '/');
        while (b64.length % 4 !== 0) {
            b64 += '=';
        }
        const bin = atob(b64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) {
            bytes[i] = bin.charCodeAt(i);
        }
        const jsonStr = new TextDecoder('utf-8').decode(bytes);
        const parsed = JSON.parse(jsonStr);
        return window.isStructuredAtvData(parsed) ? parsed : null;
    } catch (e) {
        return null;
    }
};

window.applyBookmarkletPayload = function(payload) {
    if (window.bmDataReceived || !window.isStructuredAtvData(payload)) return false;
    window.bmDataReceived = true;

    window.switchInputMode('json');

    const inputEl = document.getElementById('dataInput');
    if (inputEl) {
        inputEl.value = JSON.stringify(payload, null, 2);
    }

    if (new URLSearchParams(location.search).get('from') === 'bm' || /^#bm=/.test(location.hash || '')) {
        try {
            history.replaceState(null, '', location.pathname);
        } catch (e) {
        }
    }

    window.runAnalysis();
    return true;
};

window.addEventListener('message', function(event) {
    if (!window.ALLOWED_BM_ORIGINS.includes(event.origin) || !event.data) return;
    if (event.data.type === 'ATV_DATA' && window.isStructuredAtvData(event.data.payload)) {
        if (window.bmDataReceived) return;

        if (event.source) {
            try {
                event.source.postMessage({ type: 'ATV_ACK' }, event.origin);
            } catch (e) {
            }
        }

        window.applyBookmarkletPayload(event.data.payload);
    }
});

window.switchInputMode(window.isInitialFromBm ? 'json' : 'legacy');

window.onload = function() {
    let versionDisplay = document.getElementById('version-display');
    if (versionDisplay && window.SYSTEM_VERSION && window.LAST_UPDATED) {
        versionDisplay.style.textAlign = "left";
        versionDisplay.style.height = "auto";
        versionDisplay.style.marginBottom = "20px";
        versionDisplay.innerHTML = `システムバージョン: v${window.SYSTEM_VERSION} <span style="font-size: 11px; color: #666; font-weight: normal; margin-left: 10px;">(最終更新: ${window.LAST_UPDATED})</span>`;
    }

    const hashPayload = window.decodeBmHashPayload(location.hash);
    if (hashPayload) {
        if (window.opener && !window.opener.closed) {
            window.ALLOWED_BM_ORIGINS.forEach(origin => {
                try {
                    window.opener.postMessage({ type: 'ATV_ACK' }, origin);
                } catch (e) {
                }
            });
        }
        window.applyBookmarkletPayload(hashPayload);
        return;
    }

    if (window.isInitialFromBm && window.opener) {
        let attempts = 0;
        const sendReady = () => {
            if (window.bmDataReceived || attempts >= 20 || !window.opener || window.opener.closed) {
                clearInterval(readyTimer);
                return;
            }
            attempts++;
            window.ALLOWED_BM_ORIGINS.forEach(origin => {
                try {
                    window.opener.postMessage({ type: 'ATV_READY' }, origin);
                } catch (e) {
                }
            });
        };
        sendReady();
        const readyTimer = setInterval(sendReady, 500);
    }
};
