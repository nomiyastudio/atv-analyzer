(function () {
    'use strict';

    var BOOKMARKLET_MODE = 'send';

    /* === SEND_CONFIG_START === */
    var TARGET_ORIGIN = 'https://nomiyastudio.github.io';
    var TARGET_URL = TARGET_ORIGIN + '/atv-analyzer/?from=bm';
    /* === SEND_CONFIG_END === */

    /* === COMMON_EXTRACT_START === */

    function norm(str) {
        return (str || '').replace(/[\u00A0\u200B-\u200D\uFEFF]/g, ' ').replace(/\s+/g, ' ').trim();
    }

    function textOf(root, selector) {
        if (!root) return '';
        var el = root.querySelector(selector);
        return el ? norm(el.textContent) : '';
    }

    function detectClassRank(text) {
        if (!text) return null;
        if (/G1|Ｇ１|Jpn1|Ｊｐｎ１|\bGI\b|\bJpnI\b/i.test(text)) return 'S';
        if (/G2|Ｇ２|Jpn2|Ｊｐｎ２|G3|Ｇ３|Jpn3|Ｊｐｎ３|\bGII\b|\bGIII\b|\bJpnII\b|\bJpnIII\b/i.test(text)) return 'A';
        if (/(?:OP|ＯＰ|オープン|リステッド|\(L\)|（Ｌ）|\[L\]|［Ｌ］|(?:^|[\s\r\n(（])(?:L|Ｌ)(?:$|[\s\r\n)）]))/.test(text)) return 'B';
        if (/3勝|３勝|1600万|１６００万/.test(text)) return 'C';
        if (/2勝|２勝|1000万|１０００万/.test(text)) return 'D';
        if (/1勝|１勝|500万|５００万|５０0万/.test(text)) return 'E';
        if (/新馬|未勝利/.test(text)) return 'F';
        return null;
    }

    function detectGradeLabel(gradeRootEl, titleText, raceData02Text) {
        var gradeMap = {
            'Icon_GradeType1': 'G1',
            'Icon_GradeType2': 'G2',
            'Icon_GradeType3': 'G3',
            'Icon_GradeType4': 'Jpn1',
            'Icon_GradeType5': 'OP',
            'Icon_GradeType6': '1600万',
            'Icon_GradeType7': '1000万',
            'Icon_GradeType8': '500万',
            'Icon_GradeType9': '1勝',
            'Icon_GradeType10': 'Jpn1',
            'Icon_GradeType11': 'Jpn2',
            'Icon_GradeType12': 'Jpn3',
            'Icon_GradeType15': 'L',
            'Icon_GradeType16': '3勝',
            'Icon_GradeType17': '2勝',
            'Icon_GradeType18': '1勝'
        };
        var romanMap = { 'GI': 'G1', 'GII': 'G2', 'GIII': 'G3', 'JpnI': 'Jpn1', 'JpnII': 'Jpn2', 'JpnIII': 'Jpn3' };
        if (gradeRootEl) {
            var icons = gradeRootEl.querySelectorAll('.Icon_GradeType');
            for (var i = 0; i < icons.length; i++) {
                var clsList = (icons[i].className || '').split(/\s+/);
                for (var c = 0; c < clsList.length; c++) {
                    if (gradeMap[clsList[c]]) return gradeMap[clsList[c]];
                }
                var t = norm(icons[i].textContent);
                if (t) return romanMap[t] || t;
            }
        }
        var mTitle = (titleText || '').match(/\((G1|G2|G3|Jpn1|Jpn2|Jpn3|L|OP)\)/i);
        if (mTitle) return mTitle[1];
        var mData02 = (raceData02Text || '').match(/(オープン|3勝|３勝|2勝|２勝|1勝|１勝|新馬|未勝利)/);
        if (mData02) return mData02[1];
        return '';
    }

    function parseNumInt(str) {
        var m = (str || '').match(/-?\d+/);
        return m ? parseInt(m[0], 10) : null;
    }

    function parseNumFloat(str) {
        var m = (str || '').match(/-?\d+(?:\.\d+)?/);
        return m ? parseFloat(m[0]) : null;
    }

    function extractRaceData(horseCountFallback) {
        var urlParams = new URLSearchParams(location.search);
        var raceId = urlParams.get('race_id') || '';
        var title = document.title || '';

        var raceDate = '';
        var mDate = title.match(/(\d{4})年(\d{1,2})月(\d{1,2})日/);
        if (mDate) {
            raceDate = mDate[1] + '-' + String(mDate[2]).padStart(2, '0') + '-' + String(mDate[3]).padStart(2, '0');
        } else {
            var kdEl = document.querySelector('[id^="kaisaiDate:"]');
            var mKd = kdEl ? (kdEl.id || '').match(/kaisaiDate:(\d{4})(\d{2})(\d{2})/) : null;
            if (mKd) raceDate = mKd[1] + '-' + mKd[2] + '-' + mKd[3];
        }

        var nameBox = document.querySelector('.RaceList_NameBox');
        var raceNo = textOf(nameBox, '.RaceNum') || textOf(nameBox, '.Race_Num');
        var raceNameEl = (nameBox && (nameBox.querySelector('h1.RaceName, h1.Race_Name') || nameBox.querySelector('.RaceName, .Race_Name'))) || document.querySelector('h1.RaceName, h1.Race_Name, .RaceList_NameBox .Race_Name');
        var raceName = raceNameEl ? norm(raceNameEl.textContent) : '';

        var data01El = (nameBox && (nameBox.querySelector('.RaceData01') || nameBox.querySelector('.Race_Data'))) || document.querySelector('.RaceData01, .Race_Data');
        var data01Text = data01El ? norm(data01El.textContent) : '';
        var data02El = (nameBox && nameBox.querySelector('.RaceData02')) || document.querySelector('.RaceData02') || document.querySelector('#CourseInfo p.Race_Info') || document.querySelector('p.Race_Info');
        var data02Text = data02El ? norm(data02El.textContent) : '';

        var data02Spans = data02El ? Array.prototype.map.call(data02El.querySelectorAll('span'), function (s) {
            return norm(s.textContent);
        }).filter(Boolean) : [];

        var kaisaiInfo = '';
        var locationName = '不明';
        var mKaisai = data02Text.match(/(\d+回\s*[^\s]+\s*\d+日目)/);
        if (mKaisai) {
            kaisaiInfo = mKaisai[1];
            var mLoc = kaisaiInfo.match(/\d+回\s*([^\s]+)\s*\d+日目/);
            if (mLoc && mLoc[1]) locationName = mLoc[1].replace(/競馬$/, '');
        } else if (data02Spans.length >= 3 && /回$/.test(data02Spans[0]) && /日目$/.test(data02Spans[2])) {
            kaisaiInfo = data02Spans.slice(0, 3).join(' ');
            locationName = data02Spans[1].replace(/競馬$/, '');
        }
        if (locationName === '不明') {
            var spCourse = textOf(document, '.RaceChangeMenu_Group .Change_Btn.Course');
            if (spCourse) locationName = spCourse.replace(/競馬$/, '');
        }
        if (locationName === '不明') {
            var mTitleLoc = title.match(/(札幌|函館|福島|新潟|東京|中山|中京|京都|阪神|小倉|川崎|大井|船橋|浦和|盛岡|水沢|門別|園田|姫路|名古屋|笠松|金沢|高知|佐賀)\s*\d{1,2}R/);
            if (mTitleLoc) locationName = mTitleLoc[1];
        }
        if (locationName === '不明') {
            var locs = ['札幌', '函館', '福島', '新潟', '東京', '中山', '中京', '京都', '阪神', '小倉', '川崎', '大井', '船橋', '浦和', '盛岡', '水沢', '門別', '園田', '姫路', '名古屋', '笠松', '金沢', '高知', '佐賀'];
            var compact = data02Text.replace(/\s+/g, '');
            for (var li = 0; li < locs.length; li++) {
                if (compact.indexOf(locs[li]) !== -1) {
                    locationName = locs[li];
                    break;
                }
            }
        }

        var mStart = data01Text.match(/(\d{1,2}:\d{2})発走/) || data01Text.match(/^(\d{1,2}:\d{2})(?:\s|$)/);
        var startTime = mStart ? mStart[1] : '';

        var coursePartMatch = data01Text.match(/((?:障|芝|ダ|ダート)[^/]*)/);
        var coursePart = coursePartMatch ? norm(coursePartMatch[1]).replace(/\d+頭.*$/, '').trim() : data01Text;

        var mDist = coursePart.match(/(障|芝|ダ|ダート)(?:\s*(?:芝|ダート|ダ|外|内))?\s*(\d+)m/);
        var trackType = mDist ? mDist[1].replace('ダート', 'ダ') : '芝';
        var distance = mDist ? parseInt(mDist[2], 10) : 2000;

        var afterDist = mDist ? norm(coursePart.slice(mDist.index + mDist[0].length)) : '';
        var mTurn = afterDist.match(/(右|左|直線|直)/);
        var turnDir = mTurn ? mTurn[1] : '';
        var trackDetail = '標準';
        if (coursePart.indexOf('外') !== -1) trackDetail = '外';
        else if (coursePart.indexOf('内') !== -1) trackDetail = '内';
        var mCourseType = afterDist.match(/\b([A-D])\b/);
        var courseType = mCourseType ? mCourseType[1] : '';

        var surfaceCondRaw = textOf(data01El, '.Item03') || textOf(data01El, '.Item04');
        var surfaceCond = '';
        if (surfaceCondRaw) {
            var mCondEl = surfaceCondRaw.match(/(良|稍重|稍|重|不良|不)/);
            surfaceCond = mCondEl ? mCondEl[1].replace('稍重', '稍').replace('不良', '不') : surfaceCondRaw.replace(/^\/\s*/, '').replace(/^馬場[:：]\s*/, '').trim();
        }
        if (!surfaceCond) {
            var mCond = data01Text.match(/(?:^|[\s/：:])(良|稍重|稍|重|不良|不)(?=\s|\/|$)/);
            surfaceCond = mCond ? mCond[1].replace('稍重', '稍').replace('不良', '不') : '';
        }

        var weatherEl = data01El ? data01El.querySelector('.Icon_Weather02, .Icon_Weather') : null;
        var weather = weatherEl ? norm(weatherEl.getAttribute('title') || weatherEl.getAttribute('aria-label') || '') : '';
        if (!weather && data01El) {
            var weatherDataText = textOf(data01El, '.WeatherData');
            if (weatherDataText) {
                weather = weatherDataText.replace(/^天候[:：]\s*/, '').trim();
            } else {
                var mWeather = data01Text.match(/天候[:：]\s*([^\s/]+)/);
                if (mWeather) weather = mWeather[1];
            }
        }

        var windRaw = textOf(data01El, '.Item05');
        var wind = windRaw.replace(/^\/\s*/, '').trim();

        var ageCond = '';
        for (var si = 0; si < data02Spans.length; si++) {
            if (/歳/.test(data02Spans[si])) {
                ageCond = data02Spans[si];
                break;
            }
        }
        if (!ageCond) {
            var mAgeCond = data02Text.match(/((?:サラ系)?(?:障害)?[234２３４]歳(?:以上)?)/);
            if (mAgeCond) ageCond = mAgeCond[1];
        }
        var is2Yo = /2歳|２歳/.test(data02Text + ' ' + title);

        var gradeLabel = detectGradeLabel(nameBox || raceNameEl, title, data02Text);
        var classRank = detectClassRank(gradeLabel + ' ' + title + ' ' + data02Text) || 'F';

        var mWeightRule = data02Text.match(/(ハンデ|別定|定量|馬齢)/);
        var weightRule = mWeightRule ? mWeightRule[1] : '馬齢';

        var mHeadCount = data02Text.match(/(\d+)頭/) || data01Text.match(/(\d+)頭/);
        var horseCount = mHeadCount ? parseInt(mHeadCount[1], 10) : horseCountFallback;

        var dateListEls = document.querySelectorAll('#RaceList_DateList > dd');
        var weekMonths = [];
        var activeMonth = null;
        for (var di = 0; di < dateListEls.length; di++) {
            var dText = norm(dateListEls[di].textContent);
            var mm = dText.match(/(\d{1,2})(?:\/|月)/);
            if (mm) {
                var mVal = parseInt(mm[1], 10);
                if (mVal >= 1 && mVal <= 12) {
                    if (weekMonths.indexOf(mVal) === -1) weekMonths.push(mVal);
                    if (dateListEls[di].classList.contains('Active')) activeMonth = mVal;
                }
            }
        }
        if (dateListEls.length === 0) {
            var spCurDay = textOf(document, '.Change_Btn_DayWrap .Change_Day');
            var mSpCur = spCurDay.match(/(\d{1,2})(?:\/|月)/);
            if (mSpCur) {
                var curM = parseInt(mSpCur[1], 10);
                if (curM >= 1 && curM <= 12) {
                    activeMonth = curM;
                    if (weekMonths.indexOf(curM) === -1) weekMonths.push(curM);
                }
            }
            var spDayLinks = document.querySelectorAll('.Change_Btn_DayWrap .DayChange_List a');
            for (var sdi = 0; sdi < spDayLinks.length; sdi++) {
                var sdText = norm(spDayLinks[sdi].textContent);
                var mSd = sdText.match(/(\d{1,2})(?:\/|月)/);
                if (mSd) {
                    var sdVal = parseInt(mSd[1], 10);
                    if (sdVal >= 1 && sdVal <= 12 && weekMonths.indexOf(sdVal) === -1) {
                        weekMonths.push(sdVal);
                    }
                }
            }
        }
        if (activeMonth === null && mDate) {
            activeMonth = parseInt(mDate[2], 10);
        }
        if (activeMonth === null) {
            activeMonth = weekMonths.length > 0 ? weekMonths[weekMonths.length - 1] : 11;
        }
        if (weekMonths.length === 0) weekMonths.push(activeMonth);

        return {
            RC_RaceId: raceId,
            RC_RaceDate: raceDate,
            RC_RaceNo: raceNo,
            RC_RaceName: raceName,
            RC_Location: locationName,
            RC_KaisaiInfo: kaisaiInfo,
            RC_StartTime: startTime,
            RC_TrackType: trackType,
            RC_Distance: distance,
            RC_TurnDir: turnDir,
            RC_TrackDetail: trackDetail,
            RC_CourseType: courseType,
            RC_SurfaceCond: surfaceCond,
            RC_Weather: weather,
            RC_Wind: wind,
            RC_AgeCond: ageCond,
            RC_Is2Yo: is2Yo,
            RC_GradeLabel: gradeLabel,
            RC_ClassRank: classRank,
            RC_WeightRule: weightRule,
            RC_HorseCount: horseCount,
            RC_RaceMonth: activeMonth,
            RC_WeekMonths: weekMonths
        };
    }

    function extractPastRaces(dl, horseUid, hPrefix) {
        var pastLis = dl.querySelectorAll('dd.Past_Wrapper > ul.Past_Direction > li.Past');
        var list = [];
        for (var i = 0; i < pastLis.length; i++) {
            var li = pastLis[i];
            var runIdx = i + 1;
            var pPrefix = hPrefix + '_P' + String(runIdx).padStart(2, '0');
            var pastUid = horseUid + '_P' + String(runIdx).padStart(2, '0');

            var data01 = textOf(li, 'span.Data01');
            var mD01Date = data01.match(/(\d{2}\/\d{2})/);
            var pDate = mD01Date ? mD01Date[1] : '不明';
            var mD01R = data01.match(/(\d{1,2}R)/);
            var pRaceNo = mD01R ? mD01R[1] : '';
            var pLoc = norm(data01.replace(/\d{2}\/\d{2}/, '').replace(/\d{1,2}R/, ''));

            var data02Link = li.querySelector('span.Data02 a');
            var pastRaceId = '';
            if (data02Link) {
                var href = data02Link.getAttribute('href') || '';
                var mPid = href.match(/\/race\/(\d+)/) || href.match(/[?&]race_id=(\d+)/);
                if (mPid) pastRaceId = mPid[1];
            }
            var pRaceName = textOf(li, 'span.Data02 .RaceName a') || textOf(li, 'span.Data02 .RaceName') || textOf(li, 'span.Data02');
            var pGradeLabel = textOf(li, 'span.Icon_GradeType');
            var pRaceCond = textOf(li, 'span.Data03');
            var pClassRank = detectClassRank(pGradeLabel + ' ' + pRaceName + ' ' + pRaceCond) || 'F';

            var data09 = textOf(li, 'span.Data09');
            var mTrack = data09.match(/(障|芝|ダ|ダート)(?:\s*(?:芝|ダート|ダ|外|内))?\s*(\d+)/);
            var pTrackType = mTrack ? mTrack[1].replace('ダート', 'ダ') : '';
            var pDist = mTrack ? parseInt(mTrack[2], 10) : null;
            var isJumpRace = (pTrackType === '障');

            var pCourseDetail = textOf(li, 'span.Data10');
            var pIsOuter = /外/.test(pCourseDetail) || /(?:芝|ダ)\s*外/.test(data09);
            var pSurfaceCond = textOf(li, 'span.Data11') || '良';
            var pFinishTime = textOf(li, 'span.Data12');

            var pHorseCount = parseNumInt(textOf(li, 'span.Data05'));
            var pHorseNo = parseNumInt(textOf(li, 'span.Data06'));
            var pPopularity = parseNumInt(textOf(li, 'span.Data07'));
            var pFinishRank = parseNumInt(textOf(li, 'span.Data04'));

            var pJockeyName = textOf(li, 'span.Data14');
            var pCarriedWeight = parseNumFloat(textOf(li, 'span.Data15'));

            var pBodyWeight = parseNumInt(textOf(li, 'span.Data16'));
            var data17 = textOf(li, 'span.Data17');
            var mBwDiff = data17.match(/\(([+-]?\d+)\)/);
            var pBodyWeightDiff = mBwDiff ? parseInt(mBwDiff[1], 10) : null;

            var data19 = textOf(li, 'span.Data19');
            var mF3f = isJumpRace ? null : data19.match(/(\d{2,3}\.\d)/);
            var pFront3F = mF3f ? parseFloat(mF3f[1]) : null;

            var data21 = textOf(li, 'span.Data21');
            var mF3b = isJumpRace ? null : data21.match(/(\d{2,3}\.\d)/);
            var pBack3F = mF3b ? parseFloat(mF3b[1]) : null;

            var cornerEls = li.querySelectorAll('span.Data20 .Corner');
            var pCorners = [];
            for (var ci = 0; ci < cornerEls.length; ci++) {
                var cText = norm(cornerEls[ci].textContent);
                var mCorner = cText.match(/^(\d+)/);
                if (mCorner) pCorners.push(parseInt(mCorner[1], 10));
            }

            var data13 = textOf(li, 'span.Data13');
            var mPace = data13.match(/([SMH])/);
            var pPace = mPace ? mPace[1] : '';

            var pOpponent = textOf(li, 'span.Data22').replace(/^\((.+)\)$/, '$1');
            var data23 = textOf(li, 'span.Data23');
            var mTimeDiff = data23.match(/\(([+-]?\d+(?:\.\d+)?)\)/);
            var pTimeDiff = mTimeDiff ? parseFloat(mTimeDiff[1]) : null;

            var data24 = textOf(li, 'span.Data24');
            var pComment = /^[＊*]+$/.test(data24) ? '' : data24;

            var pObj = {};
            pObj[pPrefix + '_PastUid'] = pastUid;
            pObj[pPrefix + '_RunIndex'] = runIdx;
            pObj[pPrefix + '_PastRaceId'] = pastRaceId;
            pObj[pPrefix + '_RaceDate'] = pDate;
            pObj[pPrefix + '_Location'] = pLoc || '不明';
            pObj[pPrefix + '_RaceNo'] = pRaceNo;
            pObj[pPrefix + '_RaceName'] = pRaceName;
            pObj[pPrefix + '_GradeLabel'] = pGradeLabel;
            pObj[pPrefix + '_ClassRank'] = pClassRank;
            pObj[pPrefix + '_RaceCond'] = pRaceCond;
            pObj[pPrefix + '_TrackType'] = pTrackType;
            pObj[pPrefix + '_Distance'] = pDist;
            pObj[pPrefix + '_CourseDetail'] = pCourseDetail;
            pObj[pPrefix + '_IsOuter'] = pIsOuter;
            pObj[pPrefix + '_SurfaceCond'] = pSurfaceCond;
            pObj[pPrefix + '_FinishTime'] = pFinishTime;
            pObj[pPrefix + '_HorseCount'] = pHorseCount;
            pObj[pPrefix + '_HorseNo'] = pHorseNo;
            pObj[pPrefix + '_Popularity'] = pPopularity;
            pObj[pPrefix + '_FinishRank'] = pFinishRank;
            pObj[pPrefix + '_JockeyName'] = pJockeyName;
            pObj[pPrefix + '_CarriedWeight'] = pCarriedWeight;
            pObj[pPrefix + '_BodyWeight'] = pBodyWeight;
            pObj[pPrefix + '_BodyWeightDiff'] = pBodyWeightDiff;
            pObj[pPrefix + '_Front3F'] = pFront3F;
            pObj[pPrefix + '_Back3F'] = pBack3F;
            pObj[pPrefix + '_Corners'] = pCorners;
            pObj[pPrefix + '_Pace'] = pPace;
            pObj[pPrefix + '_Opponent'] = pOpponent;
            pObj[pPrefix + '_TimeDiff'] = pTimeDiff;
            pObj[pPrefix + '_Comment'] = pComment;

            list.push(pObj);
        }
        return list;
    }

    function extractRawHorse(dl, domIndex) {
        var wakuHorseEl = dl.querySelector('dt.Waku_Horse');
        var waku = null;
        var horseNo = null;
        if (wakuHorseEl) {
            waku = parseNumInt(textOf(dl, 'dt.orderfix:not(.Waku_Horse)'));
            horseNo = parseNumInt(norm(wakuHorseEl.textContent));
        } else {
            var spWakuEls = dl.querySelectorAll('dt.orderfix[class*="Waku"]:not(.HorseName)');
            if (spWakuEls.length >= 2) {
                waku = parseNumInt(norm(spWakuEls[0].textContent));
                horseNo = parseNumInt(norm(spWakuEls[1].textContent));
            } else {
                var spNumEl = spWakuEls[0] || dl.querySelector('dt.orderfix:not(.HorseName):not(.Horse_Select):not(.Horse_Info)');
                if (spNumEl) {
                    horseNo = parseNumInt(norm(spNumEl.textContent));
                    var mWakuCls = (spNumEl.className || '').match(/\bWaku([1-8])\b/);
                    if (mWakuCls) waku = parseInt(mWakuCls[1], 10);
                }
            }
        }

        var horseNameLink = dl.querySelector('dt.HorseName a') || dl.querySelector('dt.Horse02 a');
        var horseName = '';
        var horseId = '';
        if (horseNameLink) {
            horseName = norm(horseNameLink.textContent).replace(/\s+/g, '');
            var hHref = horseNameLink.getAttribute('href') || '';
            var mHid = hHref.match(/\/horse\/(\d+)/) || hHref.match(/[?&]horse_id=(\d+)/);
            if (mHid) horseId = mHid[1];
            if (!horseId) {
                var dbLink = dl.querySelector('dt.db_link a');
                if (dbLink) {
                    var mDbHid = (dbLink.getAttribute('href') || '').match(/\/horse\/(\d+)/);
                    if (mDbHid) horseId = mDbHid[1];
                }
            }
        } else {
            horseName = textOf(dl, 'dt.HorseName').replace(/\s+/g, '');
        }

        var isScratched = dl.classList.contains('Cancel');
        var hasBlinker = Boolean(dl.querySelector('dt.Horse02 .Mark'));

        var jockeyDd = dl.querySelector('dd.Jockey');
        var bareiText = textOf(jockeyDd, 'span.Barei');
        var sex = '牡';
        var age = 4;
        var coatColor = '';
        var mBarei = bareiText.match(/(牝|牡|セ)(\d+)(?:\s+(.+))?/);
        if (mBarei) {
            sex = mBarei[1];
            age = parseInt(mBarei[2], 10);
            coatColor = mBarei[3] ? norm(mBarei[3]) : '';
        }

        var jockeyMark = '';
        var carriedWeight = 55.0;
        var jockeyRecord = '';
        if (jockeyDd) {
            var directSpans = jockeyDd.querySelectorAll(':scope > span');
            for (var si = 0; si < directSpans.length; si++) {
                var sp = directSpans[si];
                if (sp.classList.contains('Barei')) continue;
                var spTxt = norm(sp.textContent);
                var mW = spTxt.match(/^([☆△▲★◇])?\s*(\d{2}\.\d)$/);
                if (mW) {
                    if (mW[1]) jockeyMark = mW[1];
                    carriedWeight = parseFloat(mW[2]);
                } else if (!jockeyRecord && spTxt) {
                    jockeyRecord = spTxt;
                }
            }
        }

        var jockeyLink = jockeyDd ? jockeyDd.querySelector('a') : null;
        var isJockeyChanged = Boolean(jockeyDd && jockeyDd.querySelector('.Change'));
        var jockeyRaw = jockeyLink ? norm(jockeyLink.textContent) : '';
        if (!jockeyMark) {
            var mJm = jockeyRaw.match(/([☆△▲★◇])/);
            if (mJm) jockeyMark = mJm[1];
        }
        var jockeyName = jockeyRaw.replace(/^替/, '').replace(/[☆△▲★◇]/g, '').trim();

        var horse06 = dl.querySelector('dt.Horse06');
        var runningStyle = textOf(horse06, '.Type');
        var intervalRaw = '';
        if (horse06) {
            var cloned06 = horse06.cloneNode(true);
            var typeEl = cloned06.querySelector('.Type');
            if (typeEl) typeEl.remove();
            intervalRaw = norm(cloned06.textContent);
        }
        var mInterval = intervalRaw.match(/(連闘|中\s*\d+\s*週|休\s*\d+\s*月|休\s*半年|半年\s*休)/);
        var raceInterval = mInterval ? mInterval[1].replace(/\s+/g, '') : intervalRaw;

        var dlText = norm(dl.textContent);
        var bodyWeight = null;
        var bodyWeightDiff = null;
        var wEl = dl.querySelector('dt.Horse07 .Weight, .Weight, dd.Weight, dt.Weight, .HorseWeight');
        var wSource = wEl ? norm(wEl.textContent) : '';
        if (!wSource && !dl.querySelector('dt.Horse07')) {
            var mWeightBlock = dlText.match(/(\d{3})\s*kg\s*(?:\(([+-]?\d+)\))?/);
            if (mWeightBlock) wSource = mWeightBlock[0];
        }
        if (wSource) {
            var mBw = wSource.match(/(\d{3})\s*kg(?:\s*\(([+-]?\d+)\))?/);
            if (mBw) {
                bodyWeight = parseInt(mBw[1], 10);
                if (mBw[2] !== undefined) bodyWeightDiff = parseInt(mBw[2], 10);
            }
        }

        var winOdds = null;
        var popularity = null;
        var popEl = dl.querySelector('.Popular, .Odds');
        var popSource = popEl ? norm(popEl.textContent) : '';
        if (!popSource) {
            var mPopFallback = dlText.match(/(\d+\.\d+)\s*\((\d+)人気\)/);
            if (mPopFallback) popSource = mPopFallback[0];
        }
        if (popSource) {
            var mPop = popSource.match(/(\d+\.\d+)\s*\((\d+)人気\)/);
            if (mPop) {
                winOdds = parseFloat(mPop[1]);
                popularity = parseInt(mPop[2], 10);
            }
        }

        var sire = textOf(dl, 'dt.Horse01');
        var mare = textOf(dl, 'dt.Horse03');
        var bms = textOf(dl, 'dt.Horse04').replace(/^\((.+)\)$/, '$1');

        var h05Els = dl.querySelectorAll('dt.Horse05');
        var h05Parts = [];
        if (h05Els.length >= 2) {
            for (var h05i = 0; h05i < h05Els.length; h05i++) {
                var h05t = norm(h05Els[h05i].textContent);
                if (h05t) h05Parts.push(h05t);
            }
        } else if (h05Els.length === 1) {
            var h05 = h05Els[0];
            var h05Spans = h05.querySelectorAll('span, p, div');
            if (h05Spans.length >= 3) {
                for (var hi = 0; hi < h05Spans.length; hi++) {
                    var pt = norm(h05Spans[hi].textContent);
                    if (pt && h05Parts.indexOf(pt) === -1) h05Parts.push(pt);
                }
            } else {
                h05Parts = (h05.textContent || '').split(/\n/).map(norm).filter(Boolean);
            }
        }
        var trainer = h05Parts[0] || '';
        var owner = h05Parts[1] || '';
        var breeder = h05Parts[2] || '';

        var performance = [];
        var perfRows = dl.querySelectorAll('dd.Performance tr');
        for (var pi = 0; pi < perfRows.length; pi++) {
            var cells = perfRows[pi].querySelectorAll('th, td');
            if (cells.length >= 5) {
                var lbl = norm(cells[0].textContent);
                var c1 = norm(cells[1].textContent);
                var c2 = norm(cells[2].textContent);
                var c3 = norm(cells[3].textContent);
                var c4 = norm(cells[4].textContent);
                if (lbl && /^\d+$/.test(c1)) {
                    performance.push(lbl + ':' + [c1, c2, c3, c4].join('-'));
                }
            }
        }

        var training = textOf(dl, 'dd.Past5_Stable_Time');
        var stableComment = textOf(dl, 'dd.Stable_Comment');
        var paddockReport = textOf(dl, 'dd.col-PaddockReport');

        var restNotes = [];
        var restLis = dl.querySelectorAll('dd.Past_Wrapper > ul.Past_Direction > li.Rest');
        for (var ri = 0; ri < restLis.length; ri++) {
            if (restLis[ri].querySelector('.Data26')) {
                var rt = norm(restLis[ri].textContent);
                if (rt) restNotes.push(rt);
            }
        }

        return {
            domIndex: domIndex,
            dl: dl,
            horseId: horseId,
            waku: waku,
            horseNo: horseNo,
            horseName: horseName,
            isScratched: isScratched,
            sex: sex,
            age: age,
            coatColor: coatColor,
            carriedWeight: carriedWeight,
            jockeyMark: jockeyMark,
            jockeyName: jockeyName,
            isJockeyChanged: isJockeyChanged,
            jockeyRecord: jockeyRecord,
            runningStyle: runningStyle,
            raceInterval: raceInterval,
            hasBlinker: hasBlinker,
            bodyWeight: bodyWeight,
            bodyWeightDiff: bodyWeightDiff,
            winOdds: winOdds,
            popularity: popularity,
            sire: sire,
            mare: mare,
            bms: bms,
            trainer: trainer,
            owner: owner,
            breeder: breeder,
            performance: performance,
            training: training,
            stableComment: stableComment,
            paddockReport: paddockReport,
            restNotes: restNotes
        };
    }

    function detectPageKind(hostname) {
        var host = String(hostname || '').toLowerCase();
        if (host === 'race.netkeiba.com') return 'jra_pc';
        if (host === 'race.sp.netkeiba.com') return 'jra_sp';
        if (host === 'nar.netkeiba.com') return 'nar_pc';
        if (host === 'nar.sp.netkeiba.com') return 'nar_sp';
        return 'unknown';
    }

    function sanitizeSourceUrl(href) {
        var raw = String(href || '');
        if (!raw) return '';
        try {
            var u = new URL(raw);
            var raceId = u.searchParams.get('race_id');
            return u.origin + u.pathname + (raceId ? ('?race_id=' + encodeURIComponent(raceId)) : '');
        } catch (e) {
            var noHash = raw.replace(/#.*$/, '');
            var qIdx = noHash.indexOf('?');
            if (qIdx === -1) return noHash;
            var base = noHash.slice(0, qIdx);
            var qs = noHash.slice(qIdx + 1).split('&');
            for (var i = 0; i < qs.length; i++) {
                var eq = qs[i].indexOf('=');
                var k = eq === -1 ? qs[i] : qs[i].slice(0, eq);
                if (k === 'race_id') {
                    var v = eq === -1 ? '' : qs[i].slice(eq + 1);
                    return v ? (base + '?race_id=' + v) : base;
                }
            }
            return base;
        }
    }

    function isSelfCheckBlank(val) {
        return val === null || val === undefined || (typeof val === 'string' && val.trim() === '');
    }

    function buildSelfCheck(horses) {
        var list = Array.isArray(horses) ? horses : [];
        var horseCount = list.length;
        var scratchedCount = 0;
        var pastRaceCount = 0;
        var missingHorseFieldCount = 0;
        var missingPastRaceFieldCount = 0;

        for (var i = 0; i < list.length; i++) {
            var h = list[i];
            if (!h || typeof h !== 'object') continue;
            var keys = Object.keys(h);
            var hp = '';
            for (var ki = 0; ki < keys.length; ki++) {
                var hm = keys[ki].match(/^(H\d+)_/);
                if (hm) {
                    hp = hm[1];
                    break;
                }
            }
            if (!hp) continue;

            var isScratched = h[hp + '_IsScratched'] === true;
            if (isScratched) scratchedCount++;

            var hNo = h[hp + '_HorseNo'];
            if (typeof hNo !== 'number' || !isFinite(hNo) || hNo <= 0) missingHorseFieldCount++;
            if (isSelfCheckBlank(h[hp + '_HorseName'])) missingHorseFieldCount++;
            if (isSelfCheckBlank(h[hp + '_Sex'])) missingHorseFieldCount++;
            var age = h[hp + '_Age'];
            if (typeof age !== 'number' || !isFinite(age) || age <= 0) missingHorseFieldCount++;
            var cw = h[hp + '_CarriedWeight'];
            if (typeof cw !== 'number' || !isFinite(cw) || cw <= 0) missingHorseFieldCount++;
            if (!isScratched && isSelfCheckBlank(h[hp + '_JockeyName'])) missingHorseFieldCount++;

            var pasts = Array.isArray(h[hp + '_PastRaces']) ? h[hp + '_PastRaces'] : [];
            pastRaceCount += pasts.length;
            for (var j = 0; j < pasts.length; j++) {
                var p = pasts[j];
                if (!p || typeof p !== 'object') continue;
                var pKeys = Object.keys(p);
                var pp = '';
                for (var pki = 0; pki < pKeys.length; pki++) {
                    var pm = pKeys[pki].match(/^(H\d+_P\d+)_/);
                    if (pm) {
                        pp = pm[1];
                        break;
                    }
                }
                if (!pp) continue;

                var pDate = p[pp + '_RaceDate'];
                if (isSelfCheckBlank(pDate) || pDate === '不明') missingPastRaceFieldCount++;
                var pLoc = p[pp + '_Location'];
                if (isSelfCheckBlank(pLoc) || pLoc === '不明') missingPastRaceFieldCount++;
                if (isSelfCheckBlank(p[pp + '_TrackType'])) missingPastRaceFieldCount++;
                var pDist = p[pp + '_Distance'];
                if (typeof pDist !== 'number' || !isFinite(pDist) || pDist <= 0) missingPastRaceFieldCount++;
                var pCw = p[pp + '_CarriedWeight'];
                if (typeof pCw !== 'number' || !isFinite(pCw) || pCw <= 0) missingPastRaceFieldCount++;
            }
        }

        return {
            horseCount: horseCount,
            scratchedCount: scratchedCount,
            pastRaceCount: pastRaceCount,
            missingHorseFieldCount: missingHorseFieldCount,
            missingPastRaceFieldCount: missingPastRaceFieldCount
        };
    }

    function extractAtvData() {
        var dlList = document.querySelectorAll('div.HorseList_Wrapper > dl.HorseList');
        if (!dlList || dlList.length === 0) {
            throw new Error('馬柱データが見つかりません。netkeibaの競馬新聞ページ（描画完了後）で実行してください。');
        }

        var race = extractRaceData(dlList.length);
        var rawHorses = [];
        for (var i = 0; i < dlList.length; i++) {
            rawHorses.push(extractRawHorse(dlList[i], i));
        }

        rawHorses.sort(function (a, b) {
            var aNo = (a.horseNo !== null && a.horseNo > 0) ? a.horseNo : (1000 + a.domIndex);
            var bNo = (b.horseNo !== null && b.horseNo > 0) ? b.horseNo : (1000 + b.domIndex);
            return aNo - bNo;
        });

        var usedCodes = {};
        var horses = [];
        for (var hi = 0; hi < rawHorses.length; hi++) {
            var rh = rawHorses[hi];
            var baseNum = (rh.horseNo !== null && rh.horseNo > 0) ? rh.horseNo : (hi + 1);
            while (usedCodes[baseNum]) {
                baseNum++;
            }
            usedCodes[baseNum] = true;

            var nn = String(baseNum).padStart(2, '0');
            var hPrefix = 'H' + nn;
            var horseUid = (race.RC_RaceId || 'RACE') + '_H' + nn;

            var hObj = {};
            hObj[hPrefix + '_HorseUid'] = horseUid;
            hObj[hPrefix + '_HorseId'] = rh.horseId;
            hObj[hPrefix + '_WakuNo'] = rh.waku;
            hObj[hPrefix + '_HorseNo'] = rh.horseNo;
            hObj[hPrefix + '_HorseName'] = rh.horseName;
            hObj[hPrefix + '_IsScratched'] = rh.isScratched;
            hObj[hPrefix + '_Sex'] = rh.sex;
            hObj[hPrefix + '_Age'] = rh.age;
            hObj[hPrefix + '_CoatColor'] = rh.coatColor;
            hObj[hPrefix + '_CarriedWeight'] = rh.carriedWeight;
            hObj[hPrefix + '_JockeyMark'] = rh.jockeyMark;
            hObj[hPrefix + '_JockeyName'] = rh.jockeyName;
            hObj[hPrefix + '_IsJockeyChanged'] = rh.isJockeyChanged;
            hObj[hPrefix + '_JockeyRecord'] = rh.jockeyRecord;
            hObj[hPrefix + '_RunningStyle'] = rh.runningStyle;
            hObj[hPrefix + '_RaceInterval'] = rh.raceInterval;
            hObj[hPrefix + '_HasBlinker'] = rh.hasBlinker;
            hObj[hPrefix + '_BodyWeight'] = rh.bodyWeight;
            hObj[hPrefix + '_BodyWeightDiff'] = rh.bodyWeightDiff;
            hObj[hPrefix + '_WinOdds'] = rh.winOdds;
            hObj[hPrefix + '_Popularity'] = rh.popularity;
            hObj[hPrefix + '_Sire'] = rh.sire;
            hObj[hPrefix + '_Mare'] = rh.mare;
            hObj[hPrefix + '_BroodmareSire'] = rh.bms;
            hObj[hPrefix + '_Trainer'] = rh.trainer;
            hObj[hPrefix + '_Owner'] = rh.owner;
            hObj[hPrefix + '_Breeder'] = rh.breeder;
            hObj[hPrefix + '_Performance'] = rh.performance;
            hObj[hPrefix + '_Training'] = rh.training;
            hObj[hPrefix + '_StableComment'] = rh.stableComment;
            hObj[hPrefix + '_PaddockReport'] = rh.paddockReport;
            hObj[hPrefix + '_RestNotes'] = rh.restNotes;
            hObj[hPrefix + '_PastRaces'] = extractPastRaces(rh.dl, horseUid, hPrefix);

            horses.push(hObj);
        }

        return {
            Schema: 'atv_v1',
            Meta: {
                extractedAt: new Date().toISOString(),
                extractorVersion: 1,
                pageKind: detectPageKind(location && location.hostname ? location.hostname : ''),
                sourceUrl: sanitizeSourceUrl(location && location.href ? location.href : ''),
                selfCheck: buildSelfCheck(horses)
            },
            Race: race,
            Horses: horses
        };
    }
    /* === COMMON_EXTRACT_END === */

    /* === COMMON_UI_START === */
    function showToast(message) {
        var existing = document.getElementById('atv-bm-toast');
        if (existing && existing.parentNode) {
            existing.parentNode.removeChild(existing);
        }
        var toast = document.createElement('div');
        toast.id = 'atv-bm-toast';
        toast.textContent = message;
        toast.style.cssText = 'position:fixed;top:16px;right:16px;z-index:2147483647;max-width:360px;padding:12px 16px;border-radius:8px;background:#1e293b;color:#ffffff;font-size:13px;line-height:1.5;box-shadow:0 6px 20px rgba(0,0,0,0.3);font-family:sans-serif;pointer-events:none;';
        (document.body || document.documentElement).appendChild(toast);
        setTimeout(function () {
            if (toast.parentNode) toast.parentNode.removeChild(toast);
        }, 3000);
    }
    /* === COMMON_UI_END === */

    /* === COPY_START === */
    function fallbackCopyText(text) {
        var ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.cssText = 'position:fixed;top:-9999px;left:-9999px;opacity:0;';
        (document.body || document.documentElement).appendChild(ta);
        ta.focus();
        ta.select();
        if (typeof ta.setSelectionRange === 'function') {
            ta.setSelectionRange(0, text.length);
        }
        var ok = false;
        try {
            ok = document.execCommand('copy');
        } catch (e) {
            ok = false;
        }
        if (ta.parentNode) ta.parentNode.removeChild(ta);
        return ok;
    }

    function copyJsonToClipboard(payload) {
        var jsonStr = JSON.stringify(payload);
        var race = payload.Race || {};
        var summaryParts = [race.RC_Location || '不明', race.RC_RaceNo || '', race.RC_RaceName || ''].filter(Boolean);
        var summary = summaryParts.join(' ') + ' / ' + (payload.Horses ? payload.Horses.length : 0) + '頭';
        function onSuccess() {
            showToast('ATV JSONをクリップボードにコピーしました (' + summary + ')');
        }
        function onFailure() {
            if (fallbackCopyText(jsonStr)) {
                onSuccess();
            } else {
                alert('クリップボードへのコピーに失敗しました。ページをアクティブにした状態で再実行してください。');
            }
        }
        if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
            navigator.clipboard.writeText(jsonStr).then(onSuccess, onFailure);
        } else {
            onFailure();
        }
    }
    /* === COPY_END === */

    /* === DOWNLOAD_START === */
    function buildProjectFileName(location, raceNo, raceName, dateStr) {
        var cleanRaceName = '';
        if (raceName) {
            cleanRaceName = String(raceName).replace(/[\\/:*?"<>|]/g, '').trim();
            if (cleanRaceName.length > 10) {
                cleanRaceName = cleanRaceName.substring(0, 10);
            }
        }
        var cleanRaceNo = '';
        if (raceNo) {
            var mNo = String(raceNo).match(/^(\d{1,2})R?$/);
            cleanRaceNo = mNo ? mNo[1].padStart(2, '0') + 'R' : String(raceNo).trim();
        }
        var parts = ['ATV', location || '不明'];
        if (cleanRaceNo) parts.push(cleanRaceNo);
        if (cleanRaceName) parts.push(cleanRaceName);
        parts.push(dateStr);
        return parts.join('_') + '.json';
    }

    function downloadJsonFile(payload) {
        var race = payload.Race || {};
        var now = new Date();
        var todayStr = String(now.getFullYear()) + String(now.getMonth() + 1).padStart(2, '0') + String(now.getDate()).padStart(2, '0');
        var dateStr = (race.RC_RaceDate && /^\d{4}-\d{2}-\d{2}$/.test(race.RC_RaceDate))
            ? race.RC_RaceDate.replace(/-/g, '')
            : todayStr;
        var fileName = buildProjectFileName(race.RC_Location, race.RC_RaceNo, race.RC_RaceName, dateStr);
        var jsonStr = JSON.stringify(payload, null, 2);
        var blob = new Blob([jsonStr], { type: 'application/json;charset=utf-8' });
        var url = URL.createObjectURL(blob);
        var a = document.createElement('a');
        a.href = url;
        a.download = fileName;
        a.style.display = 'none';
        (document.body || document.documentElement).appendChild(a);
        a.click();
        if (a.parentNode) a.parentNode.removeChild(a);
        setTimeout(function () {
            URL.revokeObjectURL(url);
        }, 3000);
        showToast('JSONをダウンロードしました: ' + fileName);
    }
    /* === DOWNLOAD_END === */

    /* === SEND_START === */
    function encodePayloadToBase64Url(jsonStr) {
        var bytes = new TextEncoder().encode(jsonStr);
        var bin = '';
        var chunkSize = 8192;
        for (var i = 0; i < bytes.length; i += chunkSize) {
            bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
        }
        return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    }

    function sendToAnalyzer(payload) {
        var win = null;
        var timer = null;
        var done = false;
        var jsonStr = JSON.stringify(payload);
        var openUrl = TARGET_URL;

        try {
            if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
                navigator.clipboard.writeText(jsonStr).catch(function () {});
            }
        } catch (e) {
        }

        try {
            var encoded = encodePayloadToBase64Url(jsonStr);
            if (encoded && encoded.length <= 500000) {
                openUrl = TARGET_URL + '#bm=' + encoded;
            }
        } catch (e) {
            openUrl = TARGET_URL;
        }

        function cleanup() {
            if (done) return;
            done = true;
            window.removeEventListener('message', onMessage);
            if (timer) clearTimeout(timer);
        }

        function onMessage(event) {
            if (event.origin !== TARGET_ORIGIN || !event.data) return;
            if (event.data.type === 'ATV_READY') {
                if (win && !win.closed) {
                    win.postMessage({ type: 'ATV_DATA', payload: payload }, TARGET_ORIGIN);
                }
            } else if (event.data.type === 'ATV_ACK') {
                cleanup();
            }
        }

        window.addEventListener('message', onMessage);
        timer = setTimeout(cleanup, 15000);

        win = window.open(openUrl, '_blank');
        if (!win) {
            cleanup();
            alert('ポップアップがブロックされました。ブラウザのポップアップを許可して再実行してください。');
        }
    }
    /* === SEND_END === */

    try {
        var data = extractAtvData();
        if (BOOKMARKLET_MODE === 'copy') {
            copyJsonToClipboard(data);
        } else if (BOOKMARKLET_MODE === 'download') {
            downloadJsonFile(data);
        } else {
            sendToAnalyzer(data);
        }
    } catch (err) {
        alert('データ抽出エラー: ' + (err && err.message ? err.message : err));
    }
})();
