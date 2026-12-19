import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const srcPath = path.join(rootDir, 'bookmarklet_src.js');
const outPath = path.join(rootDir, 'bookmarklet.txt');

function extractSection(src, sectionName) {
    const startMarker = `/* === ${sectionName}_START === */`;
    const endMarker = `/* === ${sectionName}_END === */`;
    const startIdx = src.indexOf(startMarker);
    const endIdx = src.indexOf(endMarker);
    if (startIdx === -1 || endIdx === -1 || endIdx <= startIdx) {
        throw new Error(`マーカー区間が見つかりません: ${sectionName}`);
    }
    return src.slice(startIdx + startMarker.length, endIdx);
}

function minifyLines(sectionText) {
    return sectionText
        .split(/\r?\n/)
        .map(line => line.trim())
        .filter(line => line.length > 0)
        .join('');
}

function buildOneLiner(parts, callExpr, label) {
    const body = parts.map(minifyLines).join('') + callExpr;
    const jsCode = `(function () {'use strict';${body}})();`;
    new vm.Script(jsCode, { filename: `bookmarklet_${label}.js` });
    return 'javascript:' + jsCode;
}

function generateBookmarkletText(src) {
    const sendConfig = extractSection(src, 'SEND_CONFIG');
    const commonExtract = extractSection(src, 'COMMON_EXTRACT');
    const commonUi = extractSection(src, 'COMMON_UI');
    const copySection = extractSection(src, 'COPY');
    const downloadSection = extractSection(src, 'DOWNLOAD');
    const sendSection = extractSection(src, 'SEND');

    const sendLine = buildOneLiner(
        [sendConfig, commonExtract, sendSection],
        "try {var data = extractAtvData();sendToAnalyzer(data);} catch (err) {alert('データ抽出エラー: ' + (err && err.message ? err.message : err));}",
        'send'
    );
    const copyLine = buildOneLiner(
        [commonExtract, commonUi, copySection],
        "try {var data = extractAtvData();copyJsonToClipboard(data);} catch (err) {alert('データ抽出エラー: ' + (err && err.message ? err.message : err));}",
        'copy'
    );
    const downloadLine = buildOneLiner(
        [commonExtract, commonUi, downloadSection],
        "try {var data = extractAtvData();downloadJsonFile(data);} catch (err) {alert('データ抽出エラー: ' + (err && err.message ? err.message : err));}",
        'download'
    );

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

    return lines.join('\r\n');
}

const isCheck = process.argv.includes('--check');
const src = fs.readFileSync(srcPath, 'utf8');
const generated = generateBookmarkletText(src);

if (isCheck) {
    if (!fs.existsSync(outPath)) {
        console.error('CHECK FAILED: bookmarklet.txt が存在しません。');
        process.exit(1);
    }
    const existing = fs.readFileSync(outPath, 'utf8');
    const normGen = generated.replace(/\r\n/g, '\n');
    const normExt = existing.replace(/\r\n/g, '\n');
    if (normGen !== normExt) {
        console.error('CHECK FAILED: bookmarklet.txt が bookmarklet_src.js の生成結果と一致しません。');
        process.exit(1);
    }
    console.log('OK: bookmarklet.txt matches bookmarklet_src.js (send / copy / download syntax valid)');
    process.exit(0);
}

fs.writeFileSync(outPath, generated, 'utf8');
console.log(`Generated: ${outPath} (${generated.length} chars)`);
