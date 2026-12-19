import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..');

const srcPath = path.join(repoRoot, 'bookmarklet_src.js');
const outPath = path.join(repoRoot, 'bookmarklet.txt');
const checkMode = process.argv.includes('--check');

function extractSection(src, name) {
    const startMarker = `/* === ${name}_START === */`;
    const endMarker = `/* === ${name}_END === */`;
    const s = src.indexOf(startMarker);
    const e = src.indexOf(endMarker);
    if (s === -1 || e === -1 || e <= s) {
        throw new Error(`bookmarklet_src.js にマーカー ${name} が見つかりません。`);
    }
    const body = src.slice(s + startMarker.length, e);
    return body
        .split(/\r?\n/)
        .map(line => line.trim())
        .filter(Boolean)
        .join('');
}

function buildOneLine(parts, runnerCall) {
    const jsBody = `(function () {'use strict';${parts.join('')}try {var data = extractAtvData();${runnerCall}(data);} catch (err) {alert('データ抽出エラー: ' + (err && err.message ? err.message : err));}})();`;
    // Syntax check generated JS using Node's vm.Script
    new vm.Script(jsBody, { filename: `bookmarklet-${runnerCall}.js` });
    return `javascript:${jsBody}`;
}

function buildDocument(src) {
    const sendConfig = extractSection(src, 'SEND_CONFIG');
    const commonExtract = extractSection(src, 'COMMON_EXTRACT');
    const commonUi = extractSection(src, 'COMMON_UI');
    const copySection = extractSection(src, 'COPY');
    const downloadSection = extractSection(src, 'DOWNLOAD');
    const sendSection = extractSection(src, 'SEND');

    const sendLine = buildOneLine([sendConfig, commonExtract, sendSection], 'sendToAnalyzer');
    const copyLine = buildOneLine([commonExtract, commonUi, copySection], 'copyJsonToClipboard');
    const downloadLine = buildOneLine([commonExtract, commonUi, downloadSection], 'downloadJsonFile');

    const lines = [
        '================================================================================',
        'ATV ブックマークレット一覧（netkeiba 競馬新聞ページ用）',
        '================================================================================',
        '',
        '【対象ページ】',
        '  netkeiba の競馬新聞ページ（PC版 / スマホ版、JRA / NAR 対応）',
        '  ※馬柱の描画が完了した状態で実行してください。',
        '',
        '【登録方法（共通）】',
        '  1. 各セクションの「javascript:(function () ...」で始まる1行をすべてコピーします。',
        '     （行の上でトリプルクリックすると、1行丸ごと安全に選択できます）',
        '  2. ブラウザでブックマークを新規作成（または既存ブックマークを編集）します。',
        '  3. 名前に【推奨ブックマーク名】を参考にした分かりやすい名前を入力します。',
        '  4. URL（アドレス）欄に、コピーしたコードを貼り付けて保存します。',
        '',
        '【収録ブックマークレット】',
        '  [1] ATV解析ツールへ自動送信（既存） : ATVを開いて解析まで自動実行',
        '  [2] JSONをクリップボードにコピー   : ATVを開かず、JSON文字列をコピーのみ',
        '  [3] JSONファイルを直接ダウンロード : ATVを開かず、.jsonファイルを直接保存',
        '',
        '',
        '================================================================================',
        '[1] ATV解析ツールへ自動送信（既存）',
        '================================================================================',
        '■ 動作',
        '  netkeiba 競馬新聞ページからレース・出走馬・過去走データ（atv_v1 JSON）を抽出し、',
        '  ATV解析ツール（https://nomiyastudio.github.io/atv-analyzer/）を新しいタブで開いて',
        '  データを自動入力・解析実行します（補助としてクリップボードにもコピーします）。',
        '',
        '■ 用途',
        '  ・その場でそのまま ATV 解析を実行したいときの通常用。',
        '',
        '■ 補足・注意点',
        '  ・新しいタブを開くため、初回はブラウザのポップアップ許可が必要になる場合があります。',
        '  ・データ量が非常に多い場合、URLハッシュ経由から postMessage 経由へ自動フォールバックします。',
        '',
        '■ 推奨ブックマーク名',
        '  ATV解析へ送信',
        '',
        '■ ブックマークレットコード（下の1行をそのままコピー）',
        '',
        sendLine,
        '',
        '',
        '================================================================================',
        '[2] JSONをクリップボードにコピーのみ（新規）',
        '================================================================================',
        '■ 動作',
        '  ATV解析ツールのページは開かず、抽出した atv_v1 JSON 文字列（1行JSON）を',
        '  クリップボードへコピーします。完了時は画面右上に通知トーストを表示します。',
        '',
        '■ 用途',
        '  ・ローカル環境の ATV（index.html）や開いている ATV タブの「JSON」入力欄へ貼り付けたいとき。',
        '  ・他のツールやメモ、チャット等へ JSON データをそのまま貼り付けたいとき。',
        '',
        '■ 補足・注意点',
        '  ・ATV側の「解析データ（JSON）」タブにある「📋 貼付」ボタン、または入力欄への貼り付けで利用できます。',
        '  ・Clipboard API が制限される環境では自動で execCommand(\'copy\') にフォールバックします。',
        '  ・ページが非アクティブだとコピーに失敗する場合があります。',
        '',
        '■ 推奨ブックマーク名',
        '  ATV JSONコピー',
        '',
        '■ ブックマークレットコード（下の1行をそのままコピー）',
        '',
        copyLine,
        '',
        '',
        '================================================================================',
        '[3] JSONファイルを直接ダウンロード（新規）',
        '================================================================================',
        '■ 動作',
        '  ATV解析ツールのページは開かず、抽出した atv_v1 JSON（2スペース整形済み）を',
        '  .json ファイルとして直接ダウンロードします。完了時は画面右上に通知トーストを表示します。',
        '',
        '■ 用途',
        '  ・ATV を開かずに複数レース分のデータファイルをまとめて保存・アーカイブしたいとき。',
        '  ・後で ATV の「📂 データ読込」ボタンから読み込んで解析したいとき。',
        '',
        '■ 出力ファイル名規則（ATV本体の「💾 データ保存」と同一）',
        '  ATV_<競馬場>_<レース番号(2桁+R)>_<レース名(最大10文字)>_<開催日YYYYMMDD>.json',
        '  例: ATV_東京_11R_日本ダービー_20260531.json',
        '  ※ページから開催日が取得できない場合は実行日の YYYYMMDD を使用します。',
        '',
        '■ 補足・注意点',
        '  ・生成ファイルは ATV の「📂 データ読込」ボタンでそのまま読み込めます。',
        '  ・ブラウザ設定によっては保存先指定ダイアログやダウンロード確認が表示される場合があります。',
        '',
        '■ 推奨ブックマーク名',
        '  ATV JSON保存',
        '',
        '■ ブックマークレットコード（下の1行をそのままコピー）',
        '',
        downloadLine,
        ''
    ];

    return {
        text: lines.join('\r\n'),
        modes: {
            send: sendLine,
            copy: copyLine,
            download: downloadLine
        }
    };
}

function firstDiffIndex(a, b) {
    const len = Math.min(a.length, b.length);
    for (let i = 0; i < len; i++) {
        if (a[i] !== b[i]) return i;
    }
    return a.length === b.length ? -1 : len;
}

const src = fs.readFileSync(srcPath, 'utf8');
const generated = buildDocument(src);

if (checkMode) {
    if (!fs.existsSync(outPath)) {
        console.error('DIFF: bookmarklet.txt が存在しません。');
        process.exit(1);
    }
    const current = fs.readFileSync(outPath, 'utf8');
    if (generated.text === current) {
        console.log(`OK: bookmarklet.txt is up to date (send=${generated.modes.send.length}, copy=${generated.modes.copy.length}, download=${generated.modes.download.length})`);
        process.exit(0);
    }
    const curLines = current.split(/\r?\n/);
    const genLines = generated.text.split(/\r?\n/);
    const maxLines = Math.max(curLines.length, genLines.length);
    const labelMap = { 42: '[1] send', 66: '[2] copy', 94: '[3] download' };
    let diffCount = 0;
    for (let i = 0; i < maxLines; i++) {
        const c = curLines[i] ?? '';
        const g = genLines[i] ?? '';
        if (c !== g) {
            diffCount++;
            const lineNo = i + 1;
            const label = labelMap[lineNo] || `line ${lineNo}`;
            const idx = firstDiffIndex(c, g);
            console.error(`DIFF at ${label}: currentLen=${c.length}, generatedLen=${g.length}, firstDiffOffset=${idx}`);
        }
    }
    console.error(`FAILED: ${diffCount} line(s) differ between bookmarklet.txt and generated output.`);
    process.exit(1);
}

fs.writeFileSync(outPath, generated.text, 'utf8');
console.log(`Generated bookmarklet.txt (send=${generated.modes.send.length}, copy=${generated.modes.copy.length}, download=${generated.modes.download.length})`);
