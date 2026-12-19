# Gemini向けプロンプト: atv-analyzer v111からv115改修

以下をそのままAntigravityのGeminiへ渡す。

---

あなたは競馬予想HTMLツール atv-analyzer の改修担当です。現在のプロジェクトフォルダは SYSTEM_VERSION 111 の状態です。これを土台に、必要な箇所だけを修正して v115 へ改修してください。

## 背景と目的

v111 の後に、外部の自動実行環境（Muse）から画面なしで解析を呼ぶ前提の改修（v112〜v114）が別途行われましたが、その方針は再考中となったため採用しません。v115 は v111 を土台に、「純粋な改良」だけを追加した版とします。Muse向け機能は追加しないでください。普段の手動利用（ブックマークレット送信、JSON貼り付け、旧形式入力、画面表示と操作）と計算式・計算結果は変えないでください。

## 厳守事項

- コミットとプッシュは行わないこと。
- 計算結果が変わる変更をしないこと。回帰テストの期待値を書き換えて辻褄を合わせることは禁止。結果が変わったら作業を止めて報告すること。
- 普段の利用の画面表示・操作・入力形式（atv_v1、旧形式 d1_raw/d2_raw、ブックマークレット3種）を変えないこと。警告カードの追加表示だけが例外です。
- version.js 冒頭のコメントブロックは削除・省略せず丸ごと維持すること。SYSTEM_VERSION は通常の+1ではなく、指定どおり "115" に設定し、LAST_UPDATED を作業日時に更新すること。
- 次のMuse向け機能は追加しないこと: 画面なし実行の入口関数、結果JSON形式、スコア既定プロファイル、atv_v2形式の受け付け、内部正規化の公開、抽出器の外部公開。

## 作業手順（この順序で進めること）

### 1. 回帰テスト資産の作成（最初に行う）

- tests/ を新規作成すること。Node標準機能のみで動くこと（外部パッケージ禁止）。
- ダミー入力 tests/fixtures/dummy_race.json を作成すること。架空データで、5頭（うち取消1頭）、過去走合計21件程度、前半3F欠損と後半3F欠損を各1件含み、競馬場・距離・馬場状態・クラス・通過順にばらつきを持たせること。形式は atv_v1（Schema / Race / Horses、RC_・H01_・H01_P01_ 接頭辞）とすること。
- 期待値 tests/expected/baseline.json は、改修前の v111 コードでダミーを実行して生成すること。比率6通り・想定ペース・スコア分析の結果を含むこと。生成後にコード改修へ進み、以降この期待値は変更しないこと。
- tests/run-tests.mjs は、config.js / course.js / calculator.js 等を window の受け皿へ読み込んで実行し、baseline との一致を検証すること。

### 2. 表示エスケープ

- ui.js に escapeHtml を追加し、入力由来の文字列（馬名、レース名、騎手名、警告メッセージ等）をHTMLへ埋め込む全箇所へ適用すること。
- 通常データでの描画結果が改修前と一致することを確認すること。

### 3. 入力検証と警告カード

- input-validation.js を新規作成し、window.validateAtvInput(input) が { errors: [...], warnings: [...] } を返す形とすること。各項目は level / code / message / path を持つこと。index.html の読み込み順は calculator.js の後、ui.js の前にすること。
- 検証対象は atv_v1 形式（後述のMeta付き含む）とし、次の不備を検出すること。
  - Schema不一致、Horsesが空または欠落（errors）
  - 必須レース条件6項目（競馬場・馬場種別・距離・負担条件・クラス・開催月）の欠落（warnings。解析は既定値補完で継続する現行挙動を維持）
  - 馬番重複、頭数不一致（Race側の頭数とHorses件数の不一致）、接頭辞誤り、馬名欠落
  - 過去走の項目欠落と範囲逸脱（前半3F・後半3Fの異常値、距離・着順等の範囲外）
  - Meta.selfCheck がある場合、その欠落件数が0でないこと
- main.js は、構造化JSONの解析時に検証結果を受け取り、警告カードとして画面に表示すること。正常データでは警告カードを表示しないこと。errors の場合は解析を止めて理由を表示すること。既存の計算経路（calculateATVFromStructured 等）と2歳戦の開催月確認モーダル、推奨比率の自動適用など現行挙動は変えないこと。
- 旧形式入力（データ①・②、d1_raw/d2_raw JSON）の経路は変更しないこと。

### 4. ブックマークレットのMetaとselfCheck

- bookmarklet_src.js の抽出JSONにトップレベル Meta を追加すること。項目は extractedAt（ISO日時）、extractorVersion（1）、pageKind（jra_pc / jra_sp / nar_pc / nar_sp / unknown）、sourceUrl（race_id 以外のクエリとハッシュを除去）、selfCheck（horseCount、scratchedCount、pastRaceCount、missingHorseFieldCount、missingPastRaceFieldCount）とすること。
- 抽出条件（セレクタ・判定）は変えないこと。過去走の前半3F・後半3F欠損は selfCheck の必須欠落に含めないこと（実ページでも発生し解析側で規定処理されるため）。
- 旧ブックマークレット互換を維持すること。MetaなしJSONも従来どおり受け付け、再登録を強制しないこと。ブックマークレット3種（send / copy / download）の動作は現行どおりとすること。抽出器の外部公開（windowへの公開）はしないこと。

### 5. ブックマークレット生成の自動化

- tools/build-bookmarklets.mjs を新規作成すること。Node標準機能のみとし、bookmarklet_src.js から bookmarklet.txt（send / copy / download の3種）を生成すること。--check オプションで、生成結果と bookmarklet.txt の一致を検証できること。
- bookmarklet.txt を生成して同梱すること。

### 6. テストの追随

- tests/run-tests.mjs に、入力検証の異常系テスト（距離欠落で警告、馬番重複で警告、頭数不一致で警告、接頭辞誤りで警告、Schema不一致でエラー）、Meta selfCheck の件数テスト、ブックマークレット生成チェック、エスケープのテストを追加すること。
- Meta/selfCheck のテストは、抽出器を外部公開せずに行うこと。テスト側で bookmarklet_src.js の抽出区間を読み取って実行する形でよい。区切りマーカーを使う場合はコメントとして明記すること。

## 検証（完了条件）

1. node tests/run-tests.mjs が全件合格すること。
2. node tools/build-bookmarklets.mjs --check が合格すること。
3. 正常系ダミーの計算結果が、改修前 v111 コードで生成した baseline と一致すること（期待値の書き換えなし）。
4. 異常系で警告・エラーが返ることを直接実行で確認すること。
5. コード内に Muse 向け機能の痕跡（画面なし実行の入口関数、結果JSON形式名、スコア既定プロファイル名、atv_v2、抽出器の外部公開）が残っていないことを検索で確認すること。

## 報告形式

- 変更ファイル一覧と変更概要（新規作成したものが分かる形で）
- テスト結果（件数と合否、生成チェック結果）
- 異常系の直接確認結果
- 普段の利用に影響する変更があれば明記（警告カード追加以外なければ、その旨を明記）
