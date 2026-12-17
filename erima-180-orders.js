window.__eoIsPost = function(n) { return /^ポスティング_/.test(String(n || '')); };
/*
 * 2026-12-08 変更点：案件カードの編集モード開始を「ダブルクリック」→「クリック1回」に変更。
 *   （sec.addEventListener('dblclick', ...) → 'click' の1箇所のみ。保存の仕組み・他の挙動は一切変更なし）
 */
/*
 * ☆案件管理(180)  案件一覧（1案件1行・アコーディオン）＋ 案件内発注フォーム  2026-11-17 本番版
 *  （【TEST】215/216で確認した erima-test-orders.js と同じ中身。CONFだけ本番の番号）
 *  - 一覧：カスタマイズビュー「★案件一覧（発注）」に描画
 *  - 発注：その場のフォームから発注管理(185)へレコードを作成し、原価合計を案件に反映
 *  - メール：Kmailerの「★新発注メール」「★新注文メール」を選んだ状態で送信画面を開く
 * - 2026-11-17 メール画面は別タブではなく、この一覧の上のウィンドウ（ポップアップ）内で開く（完了報告書と同じ）
 *   ・「送信せずに送信済みにする」ボタン（別でやり取りしている場合）：発注＝発注書送付＝済、注文＝注文書送付＝済
 *   ・発注先マスタ(13)の「発注メール＝送らない」の発注先は、一覧で「メール対象外」と表示し、発注作成時に送付対象外にする
 *  本番に入れるときは CONF のアプリ番号だけを差し替える
 * 2026-11-17 MF請求書（発行・共有リンク）を一覧の案件内に追加／過去の完了報告書（完了報告ファイル・報告書送付＝済）は完了扱い／過去の案件単位の指示書（エリア表）も指示書として表示
 * 2026-11-18 作業区分「クーポン利用」：クーポン管理(219)の番号を確認（顧客一致・期限内・未使用）→ 額面（税別）を値引き → 利用済に。案件から「クーポンを発行」も可
 * 2026-11-18 作業区分「お値引き」：発注不要（発注先・発注単価を登録しない／下段は「発注不要（お値引き）」／未発注に数えない）
 * 2026-11-19 入稿データのURLは表・裏の2欄（最初から表示）＋ファイル添付も可。明細に「入稿期日」を追加（印刷の欄と、発注メール前の画面で入力）
 * 2026-11-19 発注メール：送る前に「担当者からの一言」（任意）を入力 → 発注管理(185)の「担当者からの一言」に保存 → ★新発注メール本文に反映
 * 2026-11-20 署名：注文メール（お客様宛）は下北沢オフィスの行を削除。発注メール（発注先宛）は 会社名／担当：苗字／info@／TEL の4行のみ。担当者名はフルネームではなく苗字だけ
 * 2026-11-20 一覧：案件を開くと、ほかに開いていた案件は自動で閉じる（編集中の案件だけは開いたまま）
 * 2026-11-20 未発注の行の単価：明細に発注単価が入っていればそれを「（発注予定）」として表示（無いときだけ案件の販売単価）
 */
(function () {
  'use strict';
  var CONF = {
    ORDER_APP: 185,        // 発注管理
    MASTER_APP: 13,        // 発注先マスタ
    HIST_APP: 185,         // 発注実績の参照元（読み取りのみ）
    FREQ_APP: 180,         // 作業区分・仕様のよく使う順（読み取りのみ）
    CUSTOMER_APP: 178,     // 顧客・担当マスタ（読み取りのみ）
    LEGACY_MAX_ID: 3321,      // このレコード番号以下の案件は「以前からある案件」。既存の明細の企画名は手入力扱いで自動変更しない
    CASE_QUERY: 'project_status not in ("失注") and (注文日 >= FROM_TODAY(-120, DAYS) or 作成日時 >= FROM_TODAY(-60, DAYS))', // 一覧に読み込む案件（注文日が4か月以内か、2か月以内に作成）
    VIEW_NAME: '★案件一覧（発注）',
    TPL_ORDER: '★新発注メール',
    TPL_CUSTOMER: '★新注文メール',
    TPL_INVOICE: '★請求書送付メール', // 2026-11-28 請求書をメールで送る（お客様宛）
    SIGN_FIXED: [
      '本社：〒107-0062 東京都港区南青山4-18-11 フォレストヒルズイーストウィング2F',
      'TEL：03-4500-8866　Mail：info@erima.co'
    ],
    // 発注メール（発注先宛）の署名。「担当：苗字」の行は自動で入る
    SIGN_ORDER_HEAD: 'エリアマーケット株式会社',
    SIGN_ORDER_TAIL: ['info@erima.co', '03-4500-8866'],
    // 姓と名の間に空白がない人の苗字（空白がある人は空白の前が苗字になる）
    SURNAMES: { '森雄大': '森', '加藤智徳': '加藤' }
  };
  var KINDS = ['デザイン', '印刷', 'ポスティング', '新聞折込'];
  var MULTI = { 'ポスティング': true, '新聞折込': true };
  var TAG = { 'デザイン': 'デ', '印刷': '印', 'ポスティング': 'ポ', '新聞折込': '折' };
  var CASE_APP = kintone.app.getId();

  // ---------- 共通 ----------
  function api(path, method, body) { return kintone.api(kintone.api.url(path, true), method, body); }
  function el(tag, attrs, kids) {
    var e = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (k === 'style') e.style.cssText = attrs[k];
      else if (k === 'text') e.textContent = attrs[k];
      else if (k.indexOf('on') === 0) e.addEventListener(k.slice(2), attrs[k]);
      else e.setAttribute(k, attrs[k]);
    });
    (kids || []).forEach(function (c) { if (c != null) e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return e;
  }
  function yen(n) { return '¥' + Math.round(Number(n) || 0).toLocaleString(); }
  function num(n) { return (Number(n) || 0).toLocaleString(); }
  function d0(s) { if (!s) return null; var p = s.split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function today() { var t = new Date(); return new Date(t.getFullYear(), t.getMonth(), t.getDate()); }
  function md(s) { if (!s) return '—'; var d = d0(s); return d.getFullYear() + '/' + (d.getMonth() + 1) + '/' + d.getDate() + '(' + '日月火水木金土'[d.getDay()] + ')'; }
  function ymd(d) { return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  function diff(a, b) { return Math.round((b - a) / 86400000); }
  async function getAll(app, query, fields) {
    var out = [], last = 0;
    for (;;) {
      var q = (query ? '(' + query + ') and ' : '') + '$id > ' + last + ' order by $id asc limit 500';
      var body = { app: app, query: q };
      if (fields) body.fields = fields.concat(['$id']);
      var r = await api('/k/v1/records', 'GET', body);
      out = out.concat(r.records);
      if (r.records.length < 500) return out;
      last = r.records[r.records.length - 1].$id.value;
    }
  }

  // ---------- データの読み替え ----------
  function kindOfDetail(k) {
    if (k === 'ポスティング' || k === 'サンプリング') return ['ポスティング'];
    if (k === '新聞折込') return ['新聞折込'];
    if (k === '印刷') return ['印刷'];
    if (k === 'デザイン') return ['デザイン'];
    if (k === 'POS＋印刷') return ['ポスティング', '印刷'];
    return ['他'];
  }
  function caseInfo(r) {
    var kinds = {}, ds = [], de = [], dl = [];
    (r.案件明細.value || []).forEach(function (row) {
      var v = row.value;
      kindOfDetail(v.作業区分.value).forEach(function (k) { kinds[k] = true; });
      var isDist = v.作業区分.value === 'ポスティング' || v.作業区分.value === 'POS＋印刷' || v.作業区分.value === 'サンプリング';
      if (isDist) { if (v.開始日.value) ds.push(v.開始日.value); if (v.完了日.value) de.push(v.完了日.value); }
      if (v.作業区分.value === '新聞折込' && v.完了日.value) { ds.push(v.開始日.value || v.完了日.value); de.push(v.完了日.value); } // 2026-12-11 開始日が入力されていれば明細通りに使う。通常どおり開始日が空なら完了日のみ（従来通り）
      if (v.納品日.value) dl.push(v.納品日.value);
    });
    if (r.デザイン.value === '有') kinds['デザイン'] = true;
    if (r.印刷.value === '有') kinds['印刷'] = true;
    ds.sort(); de.sort(); dl.sort();
    var dist = kinds['ポスティング'] || kinds['新聞折込'];
    return {
      kinds: kinds,
      start: ds[0] || (dist ? r.project_start_date.value : '') || '',
      end: de[de.length - 1] || (dist ? r.project_end_date.value : '') || '',
      deliver: dl[0] || r.納品日メール記載用.value || ''
    };
  }
  function normOrders(o) {
    // 1レコード＝1発注。旧形式（Customineで作成）は発注先と印刷発注先を分けて扱う
    var v = o, list = [];
    var shiji = v.指示書状態 ? v.指示書状態.value : ((v.エリア表添付.value || []).length ? '添付済' : '未対応');
    if (v.発注先名.value) {
      var k = v.作業種別 && v.作業種別.value ? v.作業種別.value : (v.仕様.value === '新聞折込' ? '新聞折込' : 'ポスティング');
      list.push({ id: v.$id.value, kind: k, company: v.発注先名.value, area: v.エリア_0.value, qty: v.発注数量1.value, price: v.発注単価1.value, pf: '発注単価1', skipWhy: v.対象外理由 ? (v.対象外理由.value || '') : '', need: v.要再送 ? v.要再送.value : '', cid: v.案件のレコード番号 ? v.案件のレコード番号.value : '',
        cost: Number(v.発注合計.value) || 0, files: (v.エリア表添付 && v.エリア表添付.value) || [], shiji: shiji, key: v.更新キー ? v.更新キー.value : '', sent: sentOf(v), matome: ((v.まとめ添付 && v.まとめ添付.value) || []).length, start: v.開始日.value, end: v.完了日.value });
    }
    if (v.発注先名_0.value) {
      list.push({ id: v.$id.value, kind: '印刷', company: v.発注先名_0.value, area: '', qty: v.印刷発注数量.value, price: v.印刷発注原価.value, pf: '印刷発注原価', cid: v.案件のレコード番号 ? v.案件のレコード番号.value : '',
        cost: Number(v.印刷発注合計.value) || 0, shiji: '—', key: v.更新キー ? v.更新キー.value : '', sent: sentOf(v) });
    }
    return list;
  }
  function stepsOf(r, info) {
    var t = today();
    // 注文書は廃止。注文メールを送ったか、過去に注文書ファイルを作った案件を「済」にする
    var orderOk = !!(r.注文メール送信日時 && r.注文メール送信日時.value) || (r.注文書ファイル.value || []).length > 0 || (r.注文書送付 && (r.注文書送付.value || []).length > 0);
    var nyuko = hasPrintData(r) || (r.添付ファイル.value || []).length > 0 || (r.添付ファイル_0.value || []).length > 0 || !!(r.入稿確認 && r.入稿確認.value);
    var nohin = (r.納品連絡.value || []).length > 0 || (info.deliver && d0(info.deliver) <= t);
    var seikyu = (r.請求データ.value || []).length > 0 || !!(r.mf_billing_url && r.mf_billing_url.value); // 2026-11-26 MF請求書を発行済みなら「請求書」済みにする（手動チェックだけで判定して矛盾していたのを修正）
    var nyukin = (r.入金.value || []).length > 0;
    var kanryo = (r.報告メール送付_0.value || []).length > 0 || r.状態.value === '完了報告済み' || (r.完了報告 && (r.完了報告.value || []).length > 0) || (r.報告書送付 && (r.報告書送付.value || []).length > 0);
    // 2026-11-18 入稿済みの判定：入稿データの添付があるか、タグを押して済みにしたもの。
    //  すでに納品・完了している案件は、入稿も済んでいるとみなす（昔の「印刷＝無・デザイン＝無なら済み」という判定はやめた）
    if (!nyuko && (nohin || kanryo)) nyuko = true;
    return [['注文書', orderOk], ['入稿', nyuko], ['納品', nohin], ['請求書', seikyu], ['入金', nyukin], ['完了', kanryo]];
  }

  // ---------- スタイル ----------
  function css() {
    if (document.getElementById('eo-css')) return;
    var s = el('style', { id: 'eo-css' });
    s.textContent = [
      '#eo-root{font-size:13px;color:#222;max-width:1400px;padding:8px 16px 40px}',
      '#eo-root .eo-filters{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0 12px;align-items:center}',
      '#eo-root .eo-fb{border:1px solid #ccc;background:#fff;border-radius:16px;padding:4px 12px;cursor:pointer}',
      '#eo-root .eo-fb.on{background:#222;color:#fff;border-color:#222}',
      '#eo-root .eo-row{display:grid;grid-template-columns:28px minmax(0,2.2fr) minmax(250px,1.5fr) minmax(0,1.7fr) minmax(0,2fr) minmax(0,1fr);gap:10px;border:1px solid #e3e3e3;border-radius:6px;padding:10px;margin-bottom:6px;background:#fff;align-items:center}',
      '#eo-root .eo-row.warn{background:#fff1f1;border-color:#f3c2c2}',
      '#eo-root .eo-row{cursor:pointer;transition:box-shadow .15s,border-color .15s}',
      '#eo-root .eo-row:hover{border-color:#FFB200;box-shadow:0 1px 6px rgba(0,0,0,.08)}',
      '#eo-root .eo-row.open{border-color:#FFB200;border-left:4px solid #FFB200}',
      '#eo-root .eo-arrow{cursor:pointer;font-size:16px;color:#666;user-select:none;text-align:center}',
      '#eo-root .eo-no{color:#888;font-size:11px}',
      '#eo-root .eo-client{font-size:13px;color:#222;margin-top:2px}',
      '#eo-root .eo-client a{color:#222;text-decoration:none;border-bottom:1px dotted #888}',
      '#eo-root .eo-client a:hover{color:#1a5fb4;border-bottom-color:#1a5fb4}',
      '#eo-root .eo-lbl{display:inline-block;font-size:10px;color:#666;border:1px solid #ccc;border-radius:3px;padding:0 4px;margin-right:6px;vertical-align:1px}',
      '#eo-root .eo-name{font-weight:bold;font-size:14px}',
      '#eo-root .eo-name a{color:#1a5fb4;text-decoration:underline;text-underline-offset:3px}',
      '#eo-root .eo-name a:hover{color:#0d3d75;text-decoration-thickness:2px}',
      '#eo-root .eo-name a::after{content:"↗";font-size:11px;margin-left:3px;text-decoration:none;display:inline-block}',
      '#eo-root .eo-tag{display:inline-block;width:18px;height:18px;line-height:18px;text-align:center;border-radius:3px;font-size:11px;margin-right:3px;border:1px solid #bbb;color:#555}',
      '#eo-root .eo-tag.on{border-color:#FFB200;color:#222;background:#FFB200}',
      '#eo-root .eo-end{font-weight:bold;color:#c00}',
      '#eo-root .eo-bar{height:6px;background:#eee;border-radius:3px;margin-top:4px;overflow:hidden}',
      '#eo-root .eo-bar i{display:block;height:100%;background:#FFB200}',
      '#eo-root .eo-steps{display:flex;gap:3px;flex-wrap:wrap}',
      '#eo-root .eo-st{font-size:11px;padding:2px 6px;border-radius:10px;border:1px solid #ddd;color:#999}',
      '#eo-root .eo-st.done{background:#2e9d5b;border-color:#2e9d5b;color:#fff}',
      '#eo-root .eo-st.next{border:2px solid #2e9d5b;color:#2e9d5b;font-weight:bold}',
      '#eo-root .eo-st.bad{background:transparent;border:2px solid #d63031;color:#d63031;font-weight:bold}', // 2026-11-26 加藤さん指定：未完了は赤文字（塗りつぶしではなく縁取り）に統一
      '@keyframes eo-blink{0%,49%{opacity:1}50%,100%{opacity:.2}}',
      '#eo-root .eo-st.blink{animation:eo-blink 1s linear infinite;cursor:pointer;border:2px solid #2e9d5b;color:#2e9d5b;font-weight:bold}',
      '#eo-root .eo-st.blink:hover{animation:none;background:#2e9d5b;color:#fff}',
      '#eo-root .eo-st.undo{cursor:pointer}',
      '#eo-root .eo-btn{transition:background .12s,border-color .12s,opacity .12s}',
      '#eo-root .eo-btn:not(.pri):not(.mail):not(.eo-del):hover{background:#FFF3CC;border-color:#FFB200}',
      '#eo-root .eo-btn.pri:hover,#eo-root .eo-btn.mail:hover{opacity:.75}',
      '#eo-root .eo-clip:hover{background:#FFF3CC !important;border-radius:6px}',
      '#eo-root a.eo-note:hover{color:#d63031}',
      '#eo-root .eo-fdel{border:none;background:transparent;color:#999;font-size:15px;font-weight:bold;cursor:pointer;padding:0 6px;line-height:1}',
      '#eo-root .eo-fdel:hover{color:#fff;background:#d63031;border-radius:50%}',
      '#eo-root .eo-sup>div{margin-bottom:2px;line-height:1.4}',
      '#eo-root .eo-red{color:#c00;font-weight:bold}',
      '#eo-root .eo-money{text-align:right}',
      '#eo-root .eo-detail{border:1px solid #e3e3e3;border-top:none;margin:-6px 0 8px;padding:12px 16px;background:#fcfcfc;border-radius:0 0 6px 6px}',
      '#eo-root .eo-sec{border:1px solid #e3e3e3;border-radius:6px;margin:8px 0;background:#fff}',
      '#eo-root .eo-sech{display:flex;justify-content:space-between;align-items:center;padding:6px 10px;border-bottom:1px solid #eee;font-weight:bold}',
      '#eo-root table.eo-t{width:100%;border-collapse:collapse}',
      '#eo-root table.eo-t th,#eo-root table.eo-t td{padding:5px 8px;border-bottom:1px solid #f0f0f0;text-align:left;font-size:12px}',
      '#eo-root table.eo-t td.r,#eo-root table.eo-t th.r{text-align:right}',
      '#eo-root .eo-btn{border:1px solid #bbb;background:#fff;border-radius:4px;padding:4px 10px;cursor:pointer;font-size:12px}',
      '#eo-root .eo-btn.pri{background:#222;color:#fff;border-color:#222}',
      '#eo-root .eo-btn.mail{background:#FFB200;border-color:#FFB200;color:#222;font-weight:bold}',
      '#eo-root .eo-sum{display:flex;gap:24px;justify-content:flex-end;padding:8px 4px;font-size:13px}',
      '.eo-modal-bg{position:fixed;inset:0;background:rgba(0,0,0,.35);z-index:10000;display:flex;align-items:flex-start;justify-content:center;overflow:auto;padding:40px 16px}',
      '.eo-modal{background:#fff;border-radius:8px;width:640px;max-width:100%;padding:18px 20px;font-size:13px;color:#222}',
      '.eo-modal h3{margin:0 0 12px;font-size:16px}',
      '.eo-modal label{display:block;font-size:12px;color:#555;margin:10px 0 3px}',
      '.eo-modal input[type=text],.eo-modal input[type=number],.eo-modal input[type=date]{width:100%;box-sizing:border-box;padding:6px 8px;border:1px solid #ccc;border-radius:4px;font-size:13px}',
      '.eo-modal .eo-grid{display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px}',
      '.eo-cand{display:inline-block;border:1px solid #FFB200;border-radius:14px;padding:4px 10px;margin:3px 4px 0 0;cursor:pointer;background:#fffaf0}',
      '.eo-cand.sel{background:#FFB200}',
      '.eo-cand small{color:#666;margin-left:4px}',
      '.eo-modal .eo-act{display:flex;justify-content:flex-end;gap:8px;margin-top:16px}',
      '.eo-modal .eo-btn{border:1px solid #bbb;background:#fff;border-radius:4px;padding:6px 14px;cursor:pointer;font-size:13px}',
      '.eo-modal .eo-btn.pri{background:#222;color:#fff;border-color:#222}',
      '.eo-modal .eo-red{color:#c00;font-weight:bold}',
      '#eo-root .eo-kv{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:6px 16px}',
      '#eo-root .eo-kv>div,#eo-root .eo-kv>label{display:flex;align-items:center;gap:8px;font-size:13px}',
      '#eo-root .eo-k{display:inline-block;min-width:72px;font-size:11px;color:#777}',
      '#eo-root .eo-ok{color:#2e9d5b;font-weight:bold}',
      '#eo-root .eo-edit input,#eo-root .eo-edit select,#eo-root .eo-edit-t input,#eo-root .eo-edit-t select,#eo-root textarea{border:1px solid #ccc;border-radius:4px;padding:4px 6px;font-size:13px}',
      '#eo-root .eo-edit input[type=text],#eo-root .eo-edit input[type=date],#eo-root .eo-edit select{flex:1;min-width:0}',
      '#eo-root .eo-rows{display:flex;flex-direction:column;gap:10px;margin-top:10px}',
      '#eo-root .eo-rowcard{border:1px solid #e3e3e3;border-radius:6px;padding:8px 10px;background:#fff}',
      '#eo-root .eo-rowcard{transition:background .12s,border-color .12s,box-shadow .12s}',
      '#eo-root .eo-rowcard:hover{background:#FFF8E1;border-color:#FFB200;box-shadow:0 0 0 2px rgba(255,178,0,.35)}',
      '#eo-root .eo-rowhead{display:flex;justify-content:space-between;align-items:center;margin-bottom:6px}',
      '#eo-root .eo-chipline{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:4px 0}',
      '#eo-root .eo-chip{border:1px solid #ccc;background:#fff;border-radius:14px;padding:3px 12px;font-size:12px;cursor:pointer}',
      '#eo-root .eo-chip:hover{border-color:#FFB200}',
      '#eo-root .eo-chip.on{background:#FFB200;border-color:#FFB200;font-weight:bold}',
      '#eo-root .eo-chip.more{border-style:dashed;color:#666}',
      '#eo-root .eo-rowgrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:6px 12px;margin-top:6px}',
      '#eo-root .eo-rowgrid label{display:flex;flex-direction:column;gap:2px}',
      '#eo-root .eo-rowgrid label.wide{grid-column:span 2}',
      '#eo-root .eo-rowgrid input{border:1px solid #ccc;border-radius:4px;padding:4px 6px;font-size:13px}',
      '#eo-root.eo-editing .eo-filters,#eo-root.eo-editing .eo-row:not(.eo-focus),#eo-root.eo-editing .eo-detail:not(.eo-focus){opacity:.3;filter:grayscale(1);cursor:pointer}',
      '#eo-root.eo-editing .eo-detail.eo-focus>*:not(.editing){opacity:.45}',
      '#eo-root .eo-sec.editing{border:3px solid #E65100;box-shadow:0 0 0 5px rgba(230,81,0,.15);position:relative}',
      '#eo-root .eo-sec.editing>.eo-sech{background:repeating-linear-gradient(-45deg,#FFB200 0 14px,#FFC533 14px 28px);color:#222;font-weight:bold;font-size:14px}',
      '#eo-root .eo-sec.editing>.eo-sech>span:first-child::before{content:"";display:inline-block;width:10px;height:10px;border-radius:50%;background:#E65100;margin-right:8px;vertical-align:middle;animation:eoPulse 1.2s infinite}',
      '@keyframes eoPulse{0%,100%{opacity:1}50%{opacity:.25}}',
      '#eo-root.eo-editing .eo-case:not(.eo-focus){opacity:.3;filter:grayscale(1);cursor:pointer}',
      '#eo-root .eo-case.eo-focus{border-color:#E65100;border-left-color:#E65100}',
      '#eo-root .eo-sec.eo-dbl{cursor:pointer;transition:border-color .15s,box-shadow .15s}',
      '#eo-root .eo-sec.eo-dbl:hover{border-color:#FFB200;box-shadow:0 0 0 3px rgba(255,178,0,.18)}',
      '#eo-root .eo-sec.eo-dbl:hover .eo-dblhint{color:#222;background:#FFB200}',
      '#eo-root .eo-dblhint{font-size:12px;font-weight:normal;color:#888;border:1px dashed #ccc;border-radius:12px;padding:2px 10px;user-select:none}',
      '.eo-toast{position:fixed;left:50%;bottom:28px;transform:translateX(-50%);z-index:10060;background:#222;color:#fff;padding:12px 20px;border-radius:8px;border-left:6px solid #FFB200;font-size:14px;box-shadow:0 6px 18px rgba(0,0,0,.25);transition:opacity .6s}',
      '#eo-root .eo-editbar{position:sticky;top:114px;z-index:50;display:flex;align-items:center;gap:10px;background:#222;color:#fff;padding:8px 12px;border-radius:6px;margin:-2px 0 10px}',
      '#eo-root .eo-editbar .eo-btn{background:#fff;color:#222}',
      '#eo-root .eo-editbar .eo-btn.pri{background:#FFB200;border-color:#FFB200;font-weight:bold}',
      '#eo-root .eo-editlbl{background:#FFB200;color:#222;font-weight:bold;border-radius:3px;padding:1px 8px;font-size:12px}',
      '#eo-root .eo-editsub{font-size:12px;color:#ccc}',
      '#eo-root .eo-rowcard:focus-within{border-color:#FFB200;box-shadow:inset 4px 0 0 #FFB200}',
      '#eo-floatclose-global{position:fixed;right:22px;bottom:22px;z-index:2000;padding:13px 26px;border:none;border-radius:999px;background:#FFB200;color:#222;font-weight:bold;font-size:14px;box-shadow:0 4px 16px rgba(0,0,0,.35);cursor:pointer}',
      '#eo-floatclose-global:hover{background:#ffc733}',
      '#eo-floatclose-global:active{transform:translateY(1px)}',
      '#eo-root .eo-rowsum{margin-left:10px;font-size:12px;color:#666}',
      '#eo-root .eo-rowgrid input:focus,#eo-root .eo-edit input:focus,#eo-root .eo-edit select:focus,#eo-root textarea:focus{outline:2px solid #FFB200;border-color:#FFB200}',
      '#eo-root .eo-warnline{display:flex;gap:12px;align-items:center;justify-content:space-between;margin-top:8px;padding:8px 10px;border:1px solid #f3c2c2;border-radius:6px}',
      '#eo-root table.eo-ord td{vertical-align:top}',
      '#eo-root table.eo-ord td.eo-rowcell{border-right:1px solid #f0f0f0}',
      '#eo-root table.eo-ord tr.eo-unord td:not(.eo-rowcell){background:#fff6f6}',
      '#eo-root .eo-orph{margin:8px 10px 10px;padding:8px 10px;border:1px dashed #e0a0a0;border-radius:6px}',
      '#eo-root .eo-orphrow{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:6px;font-size:12px}',
      '.eo-ac{position:absolute;z-index:10050;background:#fff;border:1px solid #ccc;border-radius:6px;box-shadow:0 4px 12px rgba(0,0,0,.15);max-height:320px;overflow:auto;font-size:13px}',
      '.eo-ac-i{padding:6px 10px;cursor:pointer;white-space:nowrap}',
      '.eo-ac-i span{color:#888;font-size:11px}',
      '.eo-ac-i:hover,.eo-ac-i.on{background:#fff4d6}',
      '#eo-root .eo-case{border:1px solid #e3e3e3;border-radius:8px;margin-bottom:8px;background:#fff;overflow:hidden;transition:box-shadow .15s}',
      '#eo-root .eo-case>.eo-row{border:none;border-radius:0;margin:0}',
      '#eo-root .eo-case>.eo-row.open{border:none}',
      '#eo-root .eo-case:hover{border-color:#FFB200}',
      '#eo-root .eo-case.open{border:2px solid #FFB200;border-left:8px solid #FFB200;box-shadow:0 4px 14px rgba(0,0,0,.10);margin:14px 0 18px}',
      '#eo-root .eo-case.open>.eo-row{border-bottom:1px dashed #FFB200}',
      '#eo-root .eo-case>.eo-detail{border:none;border-radius:0;margin:0;background:#fffcf3;padding:12px 16px 16px}',
      '#eo-root .eo-case>.eo-detail .eo-sec{background:#fff}',
      '#eo-root .eo-vn{display:inline-block;margin-left:6px;font-size:10px;font-weight:normal;line-height:14px;border:1px solid #aaa;border-radius:8px;padding:0 5px;color:#555;background:#fff}',
      '#eo-root .eo-vn.two{border-color:#d32f2f;color:#d32f2f;font-weight:bold}',
      '#eo-root .eo-vnlegend .eo-vn{margin-left:0}',
      // 入力欄は背景と明らかに違う色にする（加藤さん指定 2026-11-17）
      '#eo-root input[type=text],#eo-root input[type=number],#eo-root input[type=date],#eo-root input:not([type]),#eo-root select,#eo-root textarea,.eo-modal input[type=text],.eo-modal input[type=number],.eo-modal input[type=date],.eo-modal select,.eo-modal textarea{background:#E3F0FF !important;border-color:#7FAEE6 !important}',
      '.eo-note{font-size:11px;color:#888}'
    ].join('\n');
    document.head.appendChild(s);
  }

  // ---------- 一覧 ----------
  var STATE = { filter: 'all', user: '', open: {}, editing: {} };
  // 2026-11-20 新しく開く案件（id）と編集中の案件だけを開いた状態にする
  function openOnly(id) {
    Object.keys(STATE.open).forEach(function (k) { if (String(k) !== String(id) && !STATE.editing[k]) delete STATE.open[k]; });
    STATE.open[id] = true;
  }
  var CACHE = { cases: [], orders: {} };
  var NOMAIL = {}; // 発注先マスタで「発注メール＝送らない」の会社名（省略名も）

  // 発注メールを送ったか：新しいテンプレートの送信日時。なければ、これまでの「発注書送付＝済」「送付対象外」を見る
  function sentOf(v) {
    if (v.発注メール送信日時 && v.発注メール送信日時.value) return v.発注メール送信日時.value;
    if (v.発注書送付 && (v.発注書送付.value || []).length) return 'old';
    if (v.送付対象外 && (v.送付対象外.value || []).length) return 'skip';
    return '';
  }
  async function loadData() {
    // 検索ボックス（URLのquery）で絞り込まれているときは、その条件で読み込む（期間の制限は外す。失注は除外）
    var searchCond = '';
    try { searchCond = kintone.app.getQueryCondition() || ''; } catch (e) { searchCond = ''; }
    var caseQuery = searchCond ? 'project_status not in ("失注") and (' + searchCond + ')' : CONF.CASE_QUERY;
    var cases = await getAll(CASE_APP, caseQuery, null);
    cases.sort(function (a, b) { return (b.注文日.value || '').localeCompare(a.注文日.value || '') || (+b.$id.value - +a.$id.value); });
    var ids = cases.map(function (c) { return c.$id.value; });
    var orders = {};
    for (var i = 0; i < ids.length; i += 100) {
      var chunk = ids.slice(i, i + 100);
      var os = await getAll(CONF.ORDER_APP, '案件のレコード番号 in (' + chunk.join(',') + ')', null);
      os.forEach(function (o) { var k = o.案件のレコード番号.value; (orders[k] = orders[k] || []).push(o); });
    }
    CACHE.cases = cases; CACHE.orders = orders;
    setTimeout(function () { try { loadFreq().catch(function () {}); } catch (e) { /* ignore */ } }, 1500); // 編集用の集計を先読み
    try {
      var ms = await getAll(CONF.MASTER_APP, '発注メール in ("送らない")', ['会社名', '省略名']);
      NOMAIL = {};
      ms.forEach(function (m) { if (m.会社名.value) NOMAIL[m.会社名.value] = true; if (m.省略名.value) NOMAIL[m.省略名.value] = true; });
    } catch (e) { console.error(e); }
  }

  // ---------- 受注明細と発注のひも付け（1受注＝1発注・1指示書。POS＋印刷だけは配布と印刷の2発注） ----------
  // 2026-11-18 発注が不要な作業区分（お値引き）。発注先・発注単価は登録せず、下段は「発注不要」と表示する
  var NO_ORDER = { 'お値引き': 1, 'クーポン利用': 1, '配送料': 1 };
  // 2026-11-18 クーポン：クーポン管理(219)の番号を明細に入れると、額面（税別）を値引きして「利用済」にする（1クーポン1回限り）
  var COUPON_KIND = 'クーポン利用', COUPON_APP = 219, COUPON_MONTHS = 3;
  var CF = { no: 'クーポン番号', cust: '顧客コード', custName: '顧客名', amount: '数値', issued: '日付', expire: '日付_0', used: '日付_1', status: 'ドロップダウン',
    type: 'ラジオボタン', campaign: '文字列__1行__0', fromCase: '文字列__1行__1', usedCase: '文字列__1行__2', memo: '文字列__複数行_' };
  var PENDING_COUPONS = [], ORIG_COUPONS = [], RELEASE_COUPONS = [];
  async function couponFind(no) {
    var res = await api('/k/v1/records', 'GET', { app: COUPON_APP, query: CF.no + ' = "' + String(no).replace(/["\\]/g, '') + '"' });
    return res.records[0] || null;
  }
  // 使えないときは理由の文章を返す（使えるときは空文字）。r は案件（project_number・partner_id を見る）
  function couponCheck(c, r) {
    if (!c) return 'このクーポン番号は見つかりません';
    var st = c[CF.status].value, pn = r.project_number ? r.project_number.value : '';
    if (st === '利用済') return (pn && c[CF.usedCase].value === pn) ? '' : 'このクーポンは利用済みです' + (c[CF.usedCase].value ? '（案件 ' + c[CF.usedCase].value + '）' : '');
    if (st === '無効' || st === '期限切れ') return 'このクーポンは「' + st + '」です';
    var pid = r.partner_id ? r.partner_id.value : '';
    if (!pid) return 'この案件に取引先（顧客）が入っていないため、クーポンを確認できません';
    if (String(c[CF.cust].value) !== String(pid)) return 'このクーポンは別のお客様' + (c[CF.custName] && c[CF.custName].value ? '（' + c[CF.custName].value + '）' : '') + 'に発行されたものです';
    if (c[CF.expire].value && c[CF.expire].value < ymd(today())) return '有効期限（' + c[CF.expire].value + '）を過ぎています';
    if (!(Number(c[CF.amount].value) > 0)) return 'このクーポンは額面が入っていません';
    return '';
  }
  function couponUse(c, r) {
    var rec = {};
    rec[CF.status] = { value: '利用済' }; rec[CF.usedCase] = { value: r.project_number ? r.project_number.value : '' }; rec[CF.used] = { value: ymd(today()) };
    return api('/k/v1/record', 'PUT', { app: COUPON_APP, id: c.$id.value, record: rec });
  }
  // この案件で使ったクーポンを「未使用」に戻す（ほかの案件で使われたものには触らない）
  async function couponRelease(no, r) {
    var c = await couponFind(no);
    if (!c || c[CF.status].value !== '利用済' || c[CF.usedCase].value !== (r.project_number ? r.project_number.value : '')) return;
    var rec = {};
    rec[CF.status] = { value: '未使用' }; rec[CF.usedCase] = { value: '' }; rec[CF.used] = { value: null };
    await api('/k/v1/record', 'PUT', { app: COUPON_APP, id: c.$id.value, record: rec });
  }
  function couponAddMonths(s, n) {
    var p = s.split('-'), y = Number(p[0]), m = Number(p[1]) - 1 + n, d = Number(p[2]);
    return ymd(new Date(y, m, Math.min(d, new Date(y, m + 1, 0).getDate())));
  }
  function couponNewNo() {
    var cs = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ', x = '', t = new Date();
    for (var i = 0; i < 4; i++) x += cs.charAt(Math.floor(Math.random() * cs.length));
    return 'CP' + ymd(t).slice(2).replace(/-/g, '') + '-' + x;
  }
  // 案件から、そのお客様にクーポンを発行する（金額・期限は手元で決める）
  async function openCouponIssue(r) {
    var pid = r.partner_id ? r.partner_id.value : '';
    if (!pid) { window.alert('この案件に取引先（顧客）が入っていないため、クーポンを発行できません。'); return; }
    var bg = el('div', { class: 'eo-modal-bg' }), m = el('div', { class: 'eo-modal' }); bg.appendChild(m);
    var close = function () { document.body.removeChild(bg); };
    var kanryo = (r.報告メール送付_0 && (r.報告メール送付_0.value || []).length > 0) || r.状態.value === '完了報告済み' || (r.完了報告 && (r.完了報告.value || []).length > 0) || (r.報告書送付 && (r.報告書送付.value || []).length > 0);
    m.appendChild(el('h3', { text: 'クーポンを発行する' }));
    m.appendChild(el('div', { text: 'お客様：' + (r.name_partner.value || '') + '　／　発行元の案件：' + r.project_number.value }));
    if (!kanryo) m.appendChild(el('div', { class: 'eo-red', style: 'margin-top:4px', text: '※この案件はまだ完了報告が済んでいません（発行はできます）' }));
    var have = el('div', { class: 'eo-note', style: 'margin:6px 0', text: '保有クーポンを確認しています…' });
    m.appendChild(have);
    api('/k/v1/records', 'GET', { app: COUPON_APP, query: CF.cust + ' = "' + pid + '" and ' + CF.status + ' in ("未使用") order by ' + CF.expire + ' asc' }).then(function (res) {
      have.textContent = res.records.length ? '未使用のクーポン：' + res.records.map(function (c) { return c[CF.no].value + '（' + yen(c[CF.amount].value) + '・' + c[CF.expire].value + 'まで）'; }).join('、') : '未使用のクーポンはありません';
    }).catch(function () { have.textContent = ''; });
    var st = 'border:1px solid #ccc;border-radius:4px;padding:5px 7px;font-size:14px';
    var amt = el('input', { type: 'number', min: '1', step: '1', placeholder: '例：3000', style: st + ';width:140px' });
    var exp = el('input', { type: 'date', value: couponAddMonths(ymd(today()), COUPON_MONTHS), style: st });
    var memo = el('input', { type: 'text', placeholder: '発行理由・メモ（任意）', style: st + ';width:100%;box-sizing:border-box' });
    var line = function (label, kids) { return el('div', { style: 'display:flex;align-items:center;gap:8px;margin-top:8px' }, [el('span', { class: 'eo-k', style: 'width:110px;flex:none', text: label })].concat(kids)); };
    m.appendChild(line('額面（税別）', [amt, '円']));
    m.appendChild(line('有効期限', [exp, el('span', { class: 'eo-note', text: '発行日から' + COUPON_MONTHS + 'ヶ月後を入れています（変更できます）' })]));
    m.appendChild(line('メモ', [memo]));
    var msg = el('div', { class: 'eo-red', style: 'margin-top:6px' });
    var ok = el('button', { class: 'eo-btn pri', text: '発行する', onclick: async function () {
      var a = Number(amt.value);
      if (!(a > 0)) { msg.textContent = '額面（税別）を1円以上で入れてください'; return; }
      if (!exp.value || exp.value < ymd(today())) { msg.textContent = '有効期限を今日以降で入れてください'; return; }
      ok.disabled = true; msg.textContent = '';
      try {
        var no = couponNewNo(), rec = {};
        rec[CF.no] = { value: no }; rec[CF.cust] = { value: pid }; rec[CF.amount] = { value: String(Math.round(a)) };
        rec[CF.issued] = { value: ymd(today()) }; rec[CF.expire] = { value: exp.value }; rec[CF.used] = { value: null };
        rec[CF.status] = { value: '未使用' }; rec[CF.type] = { value: '個別発行' };
        rec[CF.fromCase] = { value: r.project_number.value }; rec[CF.memo] = { value: memo.value };
        var res = await api('/k/v1/record', 'POST', { app: COUPON_APP, record: rec });
        m.innerHTML = '';
        m.appendChild(el('h3', { text: 'クーポンを発行しました' }));
        m.appendChild(el('div', { style: 'font-size:22px;font-weight:bold;letter-spacing:1px;margin:8px 0', text: no }));
        m.appendChild(el('div', { text: yen(a) + '（税別）お値引き　／　有効期限 ' + exp.value + '　／　1回限り' }));
        m.appendChild(el('div', { style: 'margin-top:12px;display:flex;gap:6px' }, [
          el('button', { class: 'eo-btn', text: '番号をコピー', onclick: function () { try { navigator.clipboard.writeText(no); this.textContent = 'コピーしました'; } catch (e) { /* noop */ } } }),
          el('a', { class: 'eo-btn', href: '/k/' + COUPON_APP + '/show#record=' + res.id, target: '_blank', text: 'クーポン管理で開く' }),
          el('button', { class: 'eo-btn', text: '閉じる', onclick: close })]));
      } catch (e) { console.error(e); ok.disabled = false; msg.textContent = '発行できませんでした：' + ((e && e.message) || e); }
    } });
    m.appendChild(msg);
    m.appendChild(el('div', { style: 'margin-top:10px' }, [ok, el('button', { class: 'eo-btn', text: '閉じる', onclick: close })]));
    document.body.appendChild(bg);
    setTimeout(function () { amt.focus(); }, 0);
  }
  var VENDOR_FIELDS = ['発注先', '印刷発注先', '発注単価', '印刷原価'];
  function rowKey(r, row) {
    var k = row.value.更新キー ? row.value.更新キー.value : '';
    return (k && !/_$/.test(k)) ? k : r.project_number.value + '_r' + row.id;
  }
  // ---------- 2026-11-26 振り分け発注（1つの受注を複数社に数量を分けて発注する）加藤さん指定 ----------
  //  明細の「詳細オプション」に「振分=会社~数量~単価|会社~数量~単価」で持つ。発注管理の更新キーは 明細キー_s1, _s2 …
  function splitsOf(v) {
    var op = optParse(v && v.詳細オプション ? v.詳細オプション.value : '');
    if (!op.振分) return [];
    // 2026-11-27 空の行（会社・数量・単価がすべて未入力）も残す。
    //  以前はここで空行を捨てていたため、「＋ 振分先を追加」で空行を足しても再描画で消えてしまい、
    //  ボタンを押しても何も起きないように見えていた（明細が未入力のまま「複数社に分けて発注する」を押した場合も同じ）。
    return op.振分.split('|').map(function (q) { var pp = q.split('~'); return { company: (pp[0] || '').trim(), qty: (pp[1] || '').trim(), price: (pp[2] || '').trim() }; });
  }
  function splitsStr(list) { return list.map(function (q) { return [q.company || '', q.qty || '', q.price || ''].join('~'); }).join('|'); }
  function splitKey(key, n) { return key + '_s' + (n + 1); }
  function escRe(t) { return String(t).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
  // 明細の発注枠（配布／印刷／振り分け）を並べる。sl は 'main' | 'print' | 'split:n'
  function rowSlots(x) {
    var v = x.row.value, out = [], fk = formKind(x.kind);
    var pv = function (f) { return (f && f.value !== null && f.value !== undefined) ? f.value : ''; };
    if (x.splits && x.splits.length) x.splits.forEach(function (q) { out.push({ sl: 'split:' + q.n, n: q.n, label: '振分' + (q.n + 1), order: q.order, company: q.def.company, qty: q.def.qty, price: q.def.price, key: q.key, fk: fk }); });
    else out.push({ sl: 'main', label: x.kind === 'POS＋印刷' ? '配布' : '', order: x.main, company: v.発注先 ? (v.発注先.value || '') : '', qty: v.数量 ? v.数量.value : '', price: pv(v.発注単価), key: x.key, fk: fk });
    if (x.kind === 'POS＋印刷') out.push({ sl: 'print', label: '印刷', order: x.print, company: v.印刷発注先 ? (v.印刷発注先.value || '') : '', qty: v.数量 ? v.数量.value : '', price: pv(v.印刷原価), key: x.key + '_print', fk: '印刷' });
    return out;
  }
  function slotLack(r, x, q) {
    var lack = [];
    if (!(Number(q.qty) || 0)) lack.push('部数');
    if (q.price === '' || q.price === null || q.price === undefined) lack.push('発注単価');
    if (q.fk !== 'デザイン' && q.fk !== '印刷' && !String((x.row.value.エリア_0 && x.row.value.エリア_0.value) || (r.エリア && r.エリア.value) || '').trim()) lack.push('配布エリア');
    return lack;
  }
  // 指示書・入稿データを入れる先の発注（振り分けなら全部）
  function mainOrders(x) { return (x.splits && x.splits.length) ? x.splits.map(function (q) { return q.order; }).filter(Boolean) : (x.main ? [x.main] : []); }
  // 明細の数量・発注先・単価を変えたら、連動する発注（発注管理）もそろえる
  async function syncRowsToOrders(r, rows, AN) {
    if (!AN) return false;
    var did = false;
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i]; if (!row.id) continue;
      var x = AN.lk.rows.filter(function (q) { return q.row.id === row.id; })[0]; if (!x) continue;
      var v = row.value, jobs = [];
      if (!(x.splits && x.splits.length)) { if (x.main) jobs.push([x.main, { 発注先名: v.発注先 && v.発注先.value, 発注数量1: v.数量 && v.数量.value }]); }
      else { var defs = splitsOf(v); x.splits.forEach(function (q, n) { if (q.order && defs[n]) jobs.push([q.order, { 発注先名: defs[n].company, 発注数量1: defs[n].qty, 発注単価1: defs[n].price }]); }); }
      if (x.print) jobs.push([x.print, x.print.pf === '印刷発注原価' ? { 発注先名_0: v.印刷発注先 && v.印刷発注先.value, 印刷発注数量: v.数量 && v.数量.value } : { 発注先名: v.印刷発注先 && v.印刷発注先.value, 発注数量1: v.数量 && v.数量.value }]);
      for (var j = 0; j < jobs.length; j++) {
        var o = jobs[j][0], want = jobs[j][1], rec = {};
        var cur = { 発注先名: o.company, 発注先名_0: o.company, 発注数量1: o.qty, 印刷発注数量: o.qty, 発注単価1: o.price };
        Object.keys(want).forEach(function (k) { var w = want[k]; if (w === undefined || w === null || w === '') return; if (String(cur[k]) !== String(w)) rec[k] = { value: w }; });
        if (Object.keys(rec).length) { await api('/k/v1/record', 'PUT', { app: CONF.ORDER_APP, id: o.id, record: rec }); console.log('[orders] 発注' + o.id + ' を明細に合わせて更新', Object.keys(rec).join('、')); did = true; }
      }
    }
    if (did) await syncCost(r.$id.value);
    return did;
  }
  // 2026-11-17 過去の案件：明細ごとの指示書が無くても、案件の「指示書（エリア表など）」や発注側の指示書があれば済とみなす
  function shijiOf(row, r, main) {
    var s = rowShiji(row);
    if (s !== '未対応') return s;
    if (r && r.エリア表 && (r.エリア表.value || []).length && !(r.案件明細.value || []).some(function (x) { return x.value.明細添付 && (x.value.明細添付.value || []).length; })) return '添付済';
    if (main && (main.shiji === '添付済' || main.shiji === '別送済')) return main.shiji;
    // 2026-12-13 ツリード新聞折込：発注明細のExcel（まとめ添付）を付けた発注メールを送ったら、指示書は送付済み（添付済）として扱う
    if (main && main.matome && main.sent && main.sent !== 'skip') return '添付済';
    return s;
  }
  function fileLink(f) {
    return el('a', { href: 'javascript:void(0)', class: 'eo-note', title: 'ダウンロード', text: '📎 ' + f.name, onclick: async function () {
      try {
        var b = await (await fetch('/k/v1/file.json?fileKey=' + encodeURIComponent(f.fileKey), { headers: { 'X-Requested-With': 'XMLHttpRequest' } })).blob();
        var u = URL.createObjectURL(b), a = document.createElement('a');
        a.href = u; a.download = f.name; document.body.appendChild(a); a.click(); a.remove();
        setTimeout(function () { URL.revokeObjectURL(u); }, 5000);
      } catch (e) { alert('ダウンロードできませんでした'); }
    } });
  }
  function rowShiji(row) {
    var o = optParse(row.value.詳細オプション ? row.value.詳細オプション.value : '');
    return o.指示書 || ((row.value.明細添付 && (row.value.明細添付.value || []).length) ? '添付済' : '未対応');
  }
  function linkRows(r, list) {
    var used = {};
    var rows = (r.案件明細.value || []).map(function (row) {
      var key = rowKey(r, row), alt = r.project_number.value + '_r' + row.id;
      var splitRe = new RegExp('^(' + escRe(key) + '|' + escRe(alt) + ')_s\\d+$');
      var mine = list.filter(function (x) { return [key, alt, key + '_print', alt + '_print'].indexOf(x.key) >= 0 || splitRe.test(x.key); });
      mine.forEach(function (x) { used[x.id + '/' + x.kind] = true; });
      var kind = row.value.作業区分.value; if (row.value.エリア_0 && row.value.エリア_0.value === '配送料') kind = '配送料'; /* 2026-12-13 ツリード新聞折込の配送料行は発注の対象外 */
      var isPrint = function (x) { return /_print$/.test(x.key) || x.kind === '印刷'; };
      var isSplit = function (x) { return /_s\d+$/.test(x.key); };
      var main = kind === '印刷' ? (mine.filter(function (x) { return !isSplit(x); })[0] || null) : (mine.filter(function (x) { return !isPrint(x) && !isSplit(x); })[0] || null);
      var print = kind === 'POS＋印刷' ? (mine.filter(function (x) { return isPrint(x) && !isSplit(x); })[0] || null) : null;
      // 2026-11-26 振り分け発注：明細の振分定義ごとに、発注（_s1, _s2…）をひも付ける
      var splits = splitsOf(row.value).map(function (d, n) { var k1 = splitKey(key, n), k2 = splitKey(alt, n); return { n: n, def: d, key: k1, order: mine.filter(function (x) { return x.key === k1 || x.key === k2; })[0] || null }; });
      if (splits.length && !main) main = splits.every(function (q) { return q.order; }) ? splits[0].order : null; // 全部発注済みなら「発注済み」扱い
      // 2026-11-26 発注が必要かどうかは formKind（発注フォームの有無）で判定（印刷・デザイン・Web・広告・コンサル・街頭配布も対象に含める）
      return { row: row, key: key, kind: kind, main: main, print: print, splits: splits, shiji: shijiOf(row, r, main), dist: !!kind && !NO_ORDER[kind] && !!formKind(kind) };
    });
    var orphans = list.filter(function (x) { return !used[x.id + '/' + x.kind]; });
    return { rows: rows, orphans: orphans };
  }
  function formKind(k) {
    if (k === 'POS＋印刷' || k === 'ポスティング' || k === 'サンプリング' || k === '街頭配布') return 'ポスティング';
    if (k === '新聞折込' || k === '印刷' || k === 'デザイン') return k;
    if (k === 'Web・広告') return 'Web系';
    if (k === 'コンサルティング') return 'コンサル';
    return '';
  }

  function analyze(r) {
    var info = caseInfo(r);
    var recs = CACHE.orders[r.$id.value] || [];
    var list = [];
    recs.forEach(function (o) { list = list.concat(normOrders(o)); });
    var byKind = {};
    list.forEach(function (x) { (byKind[x.kind] = byKind[x.kind] || []).push(x); });
    var lk = linkRows(r, list);
    var unordered = [], noShiji = false;
    lk.rows.forEach(function (x) {
      if (!x.dist) return;
      if (!x.main || (x.kind === 'POS＋印刷' && !x.print)) unordered.push(x.kind);
      if (x.shiji === '未対応') noShiji = true;
    });
    var oldCost = (r.発注金額合計_税別 && Number(r.発注金額合計_税別.value)) || 0; // 2026-11-30 旧運用（発注管理にレコードがない案件）は案件側の原価欄を使う
    var cost = (recs.length ? recs.reduce(function (s, o) { return s + (Number(o.発注総計.value) || 0); }, 0) : oldCost) + (Number(r.その他経費.value) || 0);
    var sales = Number(r.売上合計_税別.value) || 0;
    return { lk: lk, info: info, list: list, byKind: byKind, unordered: unordered, noShiji: noShiji, cost: cost, sales: sales,
      gross: sales - cost, rate: sales ? (sales - cost) / sales : 0 };
  }

  function passFilter(r, a) {
    var f = STATE.filter, t = today();
    if (STATE.user) { var u = (r.user_name.value || []).map(function (x) { return x.code; }); if (u.indexOf(STATE.user) < 0) return false; }
    if (f === 'unordered') return a.unordered.length > 0 || a.noShiji;
    if (f === 'active') {
      if (!a.info.start) return false;
      var s = d0(a.info.start), e = d0(a.info.end || a.info.start);
      return (s <= t && t <= e) || (diff(t, s) >= 0 && diff(t, s) <= 7);
    }
    if (f === 'posting') return !!a.info.kinds['ポスティング'];
    if (f === 'insert') return !!a.info.kinds['新聞折込'];
    // 2026-11-21 都度払い（支払方法＝都度支払い）で、まだ請求書を出していない案件（請求データ＝済でもMF請求書もない）
    if (f === 'tsudo') return !!(r.支払方法 && r.支払方法.value === '都度支払い') && !((r.請求データ.value || []).length) && !(r.mf_billing_id && r.mf_billing_id.value);
    return true;
  }

  function schedCell(a) {
    var i = a.info, t = today(), box = el('div');
    // 2026-12-08 「配布数合計」として印刷・ポスティング・新聞折込などをひとまとめに合算すると、
    //   印刷部数と配布部数を取り違えて見えてしまう（印刷45,000部＋ポスティング40,000部＋新聞折込5,000部
    //   ＝90,000部、のように実態と違う数字になる）ため、作業区分ごとに数量をそのまま並べる形にした。
    //   対象は「数量」が意味を持つ区分（お値引き・クーポン利用・デザイン・Web・広告・コンサルティングは部数で
    //   語るものではないため対象外）。
    var QTY_KIND_SKIP = { 'お値引き': 1, 'クーポン利用': 1, 'デザイン': 1, 'Web・広告': 1, 'コンサルティング': 1 };
    var qtyByKind = {}, kindOrder = [], hasNonBu = {};
    // 2026-12-08 複雑な案件で、明細を分けずに合計金額を単価へまとめて入れる「単位＝式」の行があると、
    //   数量（部数の意味を持たない）まで「部」として合算されてしまい実態と合わなくなる。
    //   そのため、単位が「部」以外の行が1つでもある作業区分は、その区分の表示自体を出さないようにした。
    ((a.lk && a.lk.rows) || []).forEach(function (x) {
      var kind = x.kind;
      if (!kind || QTY_KIND_SKIP[kind]) return;
      var unit = x.row.value.単位 && x.row.value.単位.value;
      if (unit !== '部') { hasNonBu[kind] = true; return; }
      var q = Number(x.row.value.数量 && x.row.value.数量.value) || 0;
      if (!q) return;
      if (!(kind in qtyByKind)) { qtyByKind[kind] = 0; kindOrder.push(kind); }
      qtyByKind[kind] += q;
    });
    var qtyTxt = kindOrder.filter(function (k) { return !hasNonBu[k]; })
      .map(function (k) { return k + ' ' + num(qtyByKind[k]) + '部'; }).join('／');
    if (qtyTxt) box.appendChild(el('div', { style: 'font-weight:bold;white-space:nowrap', text: qtyTxt }));
    // 2026-11-18 配布期間だけを1行で出す（完了日の赤太字はやめる）。配布がない案件だけ納品日を出す
    if (!i.start) { if (i.deliver) box.appendChild(el('div', { style: 'white-space:nowrap', text: '納品 ' + md(i.deliver) })); box.appendChild(el('div', { class: 'eo-note', text: '配布日程なし' })); return box; }
    box.appendChild(el('div', { style: 'white-space:nowrap', text: '配布 ' + md(i.start) + '〜' + md(i.end || i.start) }));
    var s = d0(i.start), e = d0(i.end || i.start), label, pct;
    if (t < s) { label = '開始まで' + diff(t, s) + '日'; pct = 0; }
    else if (t <= e) { var total = Math.max(1, diff(s, e) + 1); label = '配布中・残' + diff(t, e) + '日'; pct = Math.round((diff(s, t) + 1) / total * 100); }
    else { label = '配布終了'; pct = 100; }
    box.appendChild(el('div', { class: 'eo-note', text: label }));
    var bar = el('div', { class: 'eo-bar' }, [el('i', { style: 'width:' + pct + '%' })]);
    box.appendChild(bar);
    return box;
  }

  async function setNyuko(r, on) {
    var root = document.getElementById('eo-root');
    try {
      await api('/k/v1/record', 'PUT', { app: CASE_APP, id: r.$id.value, record: { 入稿確認: { value: on ? '済' : '' } } });
      await refreshOne(root, r.$id.value);
    } catch (e) { console.error(e); window.alert('変更できませんでした：' + ((e && e.message) || e)); }
  }
  function stepsCell(r, a) {
    var st = stepsOf(r, a.info), box = el('div', { class: 'eo-steps' }), nextMarked = false;
    // 2026-11-18 注文メール：未送信は赤・送信済みは緑／発注：未発注は赤・発注済みは緑
    st[0] = (!st[0][1] && custSkipOf(r)) ? ['注文メールなし', false, 'none'] : ['注文メール', st[0][1], st[0][1] ? '' : 'bad'];
    // 2026-11-26 加藤さん指定：未完了のタグは色をそろえて赤文字で表示し、「未〜」のラベルにする（納品・請求書・入金・完了）
    var ST_LABELS = { '納品': '未納品', '請求書': '未請求', '入金': '未入金', '完了': '未完了' };
    st.forEach(function (s) { if (ST_LABELS[s[0]] && !s[1]) { s[0] = ST_LABELS[s[0]]; s[2] = 'bad'; } });
    // 2026-11-26 加藤さん指定：「完了」タグは濃い塗りつぶしでわかりにくいので、完了報告の送付状況をそのまま文言にする
    st.forEach(function (s) { if (s[0] === '完了' && s[1]) s[0] = '完了報告 送付済み'; });
    // 2026-11-26 発注が必要な行の判定を linkRows 側の x.dist に統一（formKind ベース。詳しくは linkRows 参照）
    var distRows = a.lk.rows.filter(function (x) { return x.dist; });
    var missing = distRows.filter(function (x) { return !x.main || (x.kind === 'POS＋印刷' && !x.print); });
    var ordTag = missing.length ? [missing.length < distRows.length ? '一部未発注' : '未発注', false, 'bad'] : (a.list.length ? ['発注済み', true, ''] : ['発注', false, 'none']);
    st.splice(1, 0, ordTag);
    // 2026-11-18 印刷を請け負っていない案件は、入稿のタグを「お客様入稿手配」と表示する（点滅・クリックなし）
    if (!a.info.kinds['印刷']) st.forEach(function (s, i) { if (s[0] === '入稿') st[i] = ['お客様入稿手配', false, 'none']; });
    st.forEach(function (s) {
      var cls = 'eo-st';
      if (s[1]) cls += ' done'; else if (s[2] === 'bad') cls += ' bad'; else if (s[2] !== 'none' && !nextMarked) { cls += ' next'; nextMarked = true; }
      var sp = el('span', { class: cls, text: s[0] });
      if (s[0] === 'お客様入稿手配') sp.title = '印刷を請け負っていない案件です（チラシはお客様が手配します）';
      // 2026-11-18 入稿：まだなら点滅。クリックすると「入稿済み」に変わる
      if (s[0] === '入稿') {
        var stop = function (ev) { ev.stopPropagation(); ev.preventDefault(); };
        if (!s[1]) {
          sp.className = 'eo-st blink';
          sp.title = 'クリックすると「入稿済み」にします';
          sp.addEventListener('dblclick', stop);
          sp.addEventListener('click', function (ev) { stop(ev); setNyuko(r, true); });
        } else {
          sp.textContent = '入稿済み';
          sp.title = '入稿データが添付されているか、すでに納品・完了しているため「入稿済み」です';
          if (r.入稿確認 && r.入稿確認.value) {
            sp.className += ' undo';
            sp.title = 'もう一度クリックすると「入稿」に戻ります';
            sp.addEventListener('dblclick', stop);
            sp.addEventListener('click', function (ev) { stop(ev); setNyuko(r, false); }); // もう一度押すと、確認なしで「入稿」に戻る
          }
        }
      }
      box.appendChild(sp);
    });
    box.appendChild(el('div', { class: 'eo-acts' }, [billButton(r)]));
    return box;
  }

  function supCell(a) {
    // 受注（明細）ごとに発注先を表示。未発注・指示書なし・ひも付いていない発注は赤字
    var box = el('div', { class: 'eo-sup' });
    a.lk.rows.forEach(function (x) {
      if (!x.kind) return;
      var line = el('div', null, [el('span', { class: 'eo-note', text: x.kind + '　' })]);
      var names = mainOrders(x).concat(x.print ? [x.print] : []).map(function (o) { return o.company; });
      if (names.length) line.appendChild(document.createTextNode(names.join('、')));
      if (x.dist && (!x.main || (x.kind === 'POS＋印刷' && !x.print))) line.appendChild(el('span', { class: 'eo-red', text: names.length ? '　一部未発注' : '未発注' }));
      else if (!names.length) line.appendChild(el('span', { class: 'eo-note', text: NO_ORDER[x.kind] ? '発注不要' : '—' }));
      if (x.dist && x.shiji === '未対応') line.appendChild(el('div', { class: 'eo-red', text: '指示書 未対応' }));
      box.appendChild(line);
    });
    if (a.lk.orphans.length) box.appendChild(el('div', { class: 'eo-red', text: '未ひも付けの発注 ' + a.lk.orphans.length + '件' }));
    return box;
  }

  
function memoCell(r, a) {
  var box = el('div', { class: 'eo-memo' });
  var MEMO_CSS = 'border:1px dashed #c9a227;background:#fffdf3;border-radius:4px;padding:4px 6px;font-size:11px;line-height:1.4;min-width:150px;max-width:400px;box-sizing:border-box;cursor:pointer;margin-left:8px;';
  function renderView() {
    var v = (r.shared_memo && r.shared_memo.value) || '';
    if (!v) {
      box.innerHTML = '';
      box.style.cssText = 'cursor:pointer;margin-left:8px;font-size:11px;color:#b8860b;white-space:nowrap;text-decoration:underline;';
      box.appendChild(el('div', { text: '＋共有メモを入力' }));
      box.onclick = renderEdit;
      return;
    }
    box.style.cssText = MEMO_CSS;
    box.innerHTML = '';
    box.appendChild(el('div', { style: 'font-weight:bold;color:#8a6d00;margin-bottom:2px;', text: '共有メモ' }));
    box.appendChild(el('div', { style: 'white-space:pre-wrap;color:#333', text: v }));
    box.onclick = renderEdit;
  }
  function renderEdit(ev) {
    if (ev) { ev.stopPropagation(); }
    box.onclick = null;
    box.innerHTML = '';
    box.appendChild(el('div', { style: 'font-weight:bold;color:#8a6d00;margin-bottom:2px;', text: '共有メモ' }));
    var ta = document.createElement('textarea');
    ta.value = (r.shared_memo && r.shared_memo.value) || '';
    ta.style.cssText = 'width:100%;box-sizing:border-box;font-size:11px;min-height:46px;';
    ta.addEventListener('click', function (e) { e.stopPropagation(); });
    ta.addEventListener('keydown', function (e) { e.stopPropagation(); });
    box.appendChild(ta);
    var btnRow = el('div', { style: 'text-align:right;margin-top:2px;' });
    var cancelBtn = el('button', { type: 'button', text: 'キャンセル', style: 'font-size:11px;margin-right:4px;' });
    var saveBtn = el('button', { type: 'button', text: '保存', style: 'font-size:11px;' });
    btnRow.appendChild(cancelBtn); btnRow.appendChild(saveBtn);
    box.appendChild(btnRow);
    cancelBtn.addEventListener('click', function (e) { e.stopPropagation(); renderView(); });
    saveBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      saveBtn.disabled = true; saveBtn.textContent = '保存中…';
      api('/k/v1/record', 'PUT', { app: CASE_APP, id: r.$id.value, record: { shared_memo: { value: ta.value } } }).then(function () {
        r.shared_memo = { value: ta.value };
        renderView();
      }).catch(function (err) {
        alert('メモの保存に失敗しました: ' + (err && err.message ? err.message : err));
        saveBtn.disabled = false; saveBtn.textContent = '保存';
      });
    });
    ta.focus();
  }
  renderView();
  return box;
}

function moneyCell(r, a) {
    var box = el('div', { class: 'eo-money' });
    box.appendChild(el('div', { style: 'font-weight:bold', text: yen(a.sales) }));
    box.appendChild(el('div', { class: a.rate < 0.1 ? 'eo-red' : '', text: '粗利率 ' + (a.sales ? Math.round(a.rate * 100) + '%' : '—') }));
    box.appendChild(el('div', { class: 'eo-note', text: (r.user_name.value || []).map(function (u) { return u.name; }).join('、') }));
    return box;
  }

  // 2026-11-17 編集中にほかの場所（ほかの案件・絞り込みボタン）をクリックしたら、「閉じる」を押さなくても
  // 保存して閉じ、そのままクリックした場所へ移動する（加藤さん指定）
  function jumpText(n) { return (n.textContent || '').replace(/\s+/g, '').slice(0, 40); }
  function jumpInstall(root) {
    if (root.__eoJump) return;
    root.__eoJump = true;
    var h = function (ev) {
      var j = STATE.jump;
      if (j && Date.now() - j.at > 20000) { STATE.jump = null; j = null; }
      if (ev.type === 'dblclick') { if (j) { j.dbl = true; ev.preventDefault(); ev.stopPropagation(); } return; }
      if (!ev.isTrusted || !root.classList.contains('eo-editing')) return;
      var focus = root.querySelector('.eo-case.eo-focus');
      var t = ev.target;
      if (!focus || !t || !t.closest || focus.contains(t)) return;
      if (!t.closest('.eo-case, .eo-filters')) return;
      if (t.closest('a[href]')) return; // リンクはそのまま開く
      ev.preventDefault(); ev.stopPropagation();
      if (j) return; // すでに移動の準備中
      var closeBtn = focus.querySelector('.eo-editbar .eo-btn.pri');
      if (!closeBtn) return;
      var cs = t.closest('.eo-case'), base = cs || root, path = [], n = t;
      while (n && n !== base) { var p = n.parentNode; if (!p) break; path.unshift(Array.prototype.indexOf.call(p.children, n)); n = p; }
      STATE.jump = { at: Date.now(), inCase: !!cs, rid: cs ? (cs.dataset.rid || '') : '', path: path, tag: t.tagName, text: jumpText(t), vy: cs ? cs.getBoundingClientRect().top : 0, dbl: false };
      closeBtn.click(); // 保存して閉じる（保存後に一覧を描き直し、jumpApply で移動する）
    };
    root.addEventListener('click', h, true);
    root.addEventListener('dblclick', h, true);
  }
  function jumpApply(root) {
    var j = STATE.jump; if (!j) return;
    var tries = 0, scrolled = false;
    (function attempt() {
      if (STATE.jump !== j) return;
      var base = j.inCase ? (j.rid ? root.querySelector('.eo-case[data-rid="' + j.rid + '"]') : null) : root;
      if (!base) { STATE.jump = null; return; }
      if (j.inCase && !scrolled) {
        // クリックした案件が、クリックしたときと同じ高さに来るようにする
        scrolled = true;
        var want = Math.max(110, Math.min(j.vy, window.innerHeight - 160));
        window.scrollTo(0, Math.max(0, base.getBoundingClientRect().top + window.pageYOffset - want));
      }
      var n = base;
      for (var i = 0; n && i < j.path.length; i++) n = n.children[j.path[i]];
      if (n && n.tagName === j.tag && jumpText(n) === j.text) {
        STATE.jump = null;
        try { n.click(); if (j.dbl) n.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true })); } catch (e) { console.error(e); }
        return;
      }
      if (++tries < 15) setTimeout(attempt, 100); else STATE.jump = null;
    })();
  }
  // ---------- 2026-11-19 並び順（選んだものはこのブラウザに覚えておく） ----------
  var SORTS = [['order', '注文日が新しい順'], ['start', '配布開始日が近い順'], ['deliver', '納品日が近い順'], ['end', '配布完了日が新しい順'], ['updated', '最近さわった順'], ['partner', '取引先ごと']];
  function curSort() {
    if (!STATE.sort) { try { STATE.sort = localStorage.getItem('erima180-sort') || 'order'; } catch (e) { STATE.sort = 'order'; } }
    if (!SORTS.some(function (s) { return s[0] === STATE.sort; })) STATE.sort = 'order';
    return STATE.sort;
  }
  function sortCases(cases) {
    var mode = curSort(), td = ymd(today());
    var byOrder = function (a, b) { return (b.注文日.value || '').localeCompare(a.注文日.value || '') || (+b.$id.value - +a.$id.value); };
    var list = cases.slice();
    if (mode === 'order') return list.sort(byOrder);
    if (mode === 'updated') return list.sort(function (a, b) { return String(b.更新日時.value || '').localeCompare(String(a.更新日時.value || '')) || byOrder(a, b); });
    if (mode === 'partner') return list.sort(function (a, b) { return String(a.name_partner.value || '').localeCompare(String(b.name_partner.value || ''), 'ja') || byOrder(a, b); });
    var info = {};
    list.forEach(function (r) { try { info[r.$id.value] = caseInfo(r); } catch (e) { info[r.$id.value] = { start: '', end: '', deliver: '' }; } });
    // g＝グループ（0が上）、k＝そのグループの中での並び（小さいほど上）
    var key = function (r) {
      var i = info[r.$id.value], s = i.start || '', e = i.end || s, d = i.deliver || '';
      if (mode === 'start') {
        if (!s) return [2, ''];
        if (e >= td) return [0, s];            // これから始まる・配布中：開始日が早い順
        return [1, inv(e)];                    // 配布が終わった案件：終わったのが新しい順で下にまとめる
      }
      if (mode === 'deliver') {
        if (!d) return [2, ''];
        if (d >= td) return [0, d];            // これから納品：近い順
        return [1, inv(d)];                    // 納品済み：新しい順で下に
      }
      // end：配布完了日が新しい順（終わったばかりが上）
      if (!e) return [2, ''];
      if (e <= td) return [0, inv(e)];
      return [1, e];                           // まだ終わっていない案件：完了が近い順で下に
    };
    var keys = {};
    list.forEach(function (r) { keys[r.$id.value] = key(r); });
    return list.sort(function (a, b) {
      var x = keys[a.$id.value], y = keys[b.$id.value];
      return (x[0] - y[0]) || String(x[1]).localeCompare(String(y[1])) || byOrder(a, b);
    });
  }
  // 日付（YYYY-MM-DD）を「新しいほど小さい」文字列に変える（降順に並べるため）
  function inv(d) { return String(99999999 - Number(String(d).replace(/-/g, ''))); }

// 2026-11-21 案件の段階（一覧の背景色で大局をつかむ。加藤さん指定）
//  1 入力・手配中：発注登録・注文メール・発注メールのどれかが残っている
//  2 履行中：入力が終わり、完了報告待ち
//  3 請求待ち：完了報告を送った（請求書がまだ）
//  4 完了：請求書まで終わった
var STAGES = { 1: ['入力・手配中', '#fdecec', '#e53935'], 2: ['履行中', '#e9f2fd', '#1e88e5'], 3: ['請求待ち', '#fff4e0', '#fb8c00'], 4: ['完了', '#eeeeee', '#9e9e9e'] };
function stageOf(r, a) {
  var st = stepsOf(r, a.info);
  var seikyu = st[3][1], kanryo = st[5][1];
  var orderOk = st[0][1] || custSkipOf(r);
  var missing = a.lk.rows.some(function (x) { return x.dist && (!x.main || (x.kind === 'POS＋印刷' && !x.print)); });
  var unsent = a.list.some(function (o) { return !o.sent && !NOMAIL[o.company]; });
  if (!(orderOk && !missing && !unsent)) return 1;
  if (!kanryo) return 2;
  if (!seikyu) return 3;
  return 4;
}
function stageCss() {
  if (document.getElementById('eo-stage-css')) return;
  var s = document.createElement('style'); s.id = 'eo-stage-css';
  s.textContent = [1, 2, 3, 4].map(function (n) { return '#eo-root .eo-case.stg' + n + ',#eo-root .eo-case.stg' + n + '>.eo-row{background:' + STAGES[n][1] + '}#eo-root .eo-case.stg' + n + '{border-left:8px solid ' + STAGES[n][2] + '}'; }).join('') +
    '#eo-root .eo-case.stg4>.eo-row{opacity:.6}#eo-root .eo-case.open>.eo-row{opacity:1}' +
    '#eo-root .eo-stgbar{display:flex;gap:6px;flex-wrap:wrap;margin:0 0 8px}#eo-root .eo-stgbtn{border:1px solid #ccc;border-left-width:8px;border-radius:6px;padding:4px 12px;font-weight:bold;cursor:pointer;font-size:13px}#eo-root .eo-stgbtn.on{outline:2px solid #333}' +
    '#eo-root .eo-stglbl{display:inline-block;margin-left:6px;padding:0 8px;border-radius:10px;color:#fff;font-size:11px;font-weight:bold;vertical-align:middle}';
  document.head.appendChild(s);
}
function render(root) {
    root.innerHTML = '';
    root.classList.remove('eo-editing');
    var users = {};
    CACHE.cases.forEach(function (r) { (r.user_name.value || []).forEach(function (u) { users[u.code] = u.name; }); });
    var fb = el('div', { class: 'eo-filters' });
    [['all', 'すべて'], ['unordered', '配布未発注あり'], ['active', '配布中・今週開始'], ['posting', 'ポスティング'], ['insert', '新聞折込'], ['tsudo', '都度払い未請求']].forEach(function (f) {
      fb.appendChild(el('button', { class: 'eo-fb' + (STATE.filter === f[0] ? ' on' : ''), text: f[1], onclick: function () { STATE.filter = f[0]; render(root); } }));
    });
    var sel = el('select', { class: 'eo-fb', onchange: function () { STATE.user = this.value; render(root); } }, [el('option', { value: '', text: '担当者別：全員' })]);
    Object.keys(users).forEach(function (c) { var o = el('option', { value: c, text: users[c] }); if (STATE.user === c) o.selected = true; sel.appendChild(o); });
    fb.appendChild(sel);
    var sortSel = el('select', { class: 'eo-fb', title: '案件の並び順', onchange: function () { STATE.sort = this.value; try { localStorage.setItem('erima180-sort', STATE.sort); } catch (e) { /* noop */ } render(root); } });
    SORTS.forEach(function (s) { var o = el('option', { value: s[0], text: '並び順：' + s[1] }); if (curSort() === s[0]) o.selected = true; sortSel.appendChild(o); });
    fb.appendChild(sortSel);
    fb.appendChild(el('button', { class: 'eo-fb', text: '↻ 再読み込み', onclick: function () { boot(root); } }));
    fb.appendChild(el('button', { class: 'eo-fb eo-newcase', text: '＋ 新規案件', onclick: function () { openNewCase(root); } }));
    root.appendChild(fb);
    stageCss();
    var cnt = { 1: 0, 2: 0, 3: 0, 4: 0 }, SG = {};
    CACHE.cases.forEach(function (r) { var a0 = analyze(r); if (!passFilter(r, a0)) return; var g = stageOf(r, a0); SG[r.$id.value] = g; cnt[g]++; });
    var sb = el('div', { class: 'eo-stgbar' }, [el('span', { class: 'eo-stgbtn' + (!STATE.stage ? ' on' : ''), style: 'background:#fff;border-left-color:#333', text: '全段階（' + (cnt[1] + cnt[2] + cnt[3] + cnt[4]) + '）', onclick: function () { STATE.stage = 0; render(root); } })]);
    [1, 2, 3, 4].forEach(function (n) { sb.appendChild(el('span', { class: 'eo-stgbtn' + (STATE.stage === n ? ' on' : ''), style: 'background:' + STAGES[n][1] + ';border-left-color:' + STAGES[n][2], text: STAGES[n][0] + '（' + cnt[n] + '）', onclick: function () { STATE.stage = (STATE.stage === n ? 0 : n); render(root); } })); });
    root.appendChild(sb);

    var shown = 0;
    sortCases(CACHE.cases).forEach(function (r) {
      var a = analyze(r);
      if (!passFilter(r, a)) return;
      var stg = SG[r.$id.value] || stageOf(r, a);
      if (STATE.stage && stg !== STATE.stage) return;
      shown++;
      var warn = a.unordered.length > 0 || a.noShiji;
      var tags = el('div', { style: 'margin-top:4px' });
      ['印', 'ポ', '折', 'デ', '他'].forEach(function (t) {
        var on = (t === '他') ? !!a.info.kinds['他'] : !!a.info.kinds[Object.keys(TAG).filter(function (k) { return TAG[k] === t; })[0]];
        tags.appendChild(el('span', { class: 'eo-tag' + (on ? ' on' : ''), text: t }));
      });
      var arrow = el('div', { class: 'eo-arrow', text: '▶' });
      var row = el('div', { class: 'eo-row' + (warn ? ' warn' : '') }, [
        arrow,
        el('div', null, [
          el('div', { class: 'eo-no' }, [r.project_number.value, el('span', { class: 'eo-stglbl', style: 'background:' + STAGES[stg][2], text: STAGES[stg][0] })]),
          el('div', { class: 'eo-name' }, [el('a', { href: '/k/' + CASE_APP + '/show#record=' + r.$id.value, target: '_blank', title: '案件の詳細を開く（編集はこの画面から）', text: r.project_name.value })]),
          el('div', { class: 'eo-client' }, [el('span', { class: 'eo-lbl', text: '取引先' }),
            r.partner_id.value ? el('a', { href: '/k/' + CONF.CUSTOMER_APP + '/show#record=' + r.partner_id.value, target: '_blank', title: '顧客管理を開く', text: r.name_partner.value || '（取引先未入力）' })
              : el('span', { text: r.name_partner.value || '（取引先未入力）' })]), tags
        ]),
        schedCell(a), stepsCell(r, a), supCell(a), moneyCell(r, a), memoCell(r, a)
      ]);
      var detail = el('div', { class: 'eo-detail', style: 'display:none' });
      // 案件の枠のどこを押しても開閉する（リンク・ボタン・入力欄を押したときは除く）
      row.addEventListener('click', function (ev) {
        if (ev.target.closest('a,button,input,select,textarea,label')) return;
        toggle();
      });
      function toggle() {
        var open = detail.style.display === 'none';
        detail.style.display = open ? 'block' : 'none';
        arrow.textContent = open ? '▼' : '▶';
        row.classList.toggle('open', open);
        wrap.classList.toggle('open', open);
        if (open) {
          // 2026-11-20 触っている案件以外は閉じる（編集中の案件は入力が消えないよう開いたまま）
          var topBefore = row.getBoundingClientRect().top;
          Array.prototype.forEach.call(root.querySelectorAll('.eo-case.open'), function (w) {
            if (w !== wrap && !STATE.editing[w.dataset.rid] && typeof w._eoClose === 'function') w._eoClose();
          });
          STATE.open[r.$id.value] = true; renderDetail(detail, r, a, root);
          // 上の案件が閉じて位置がずれた分、押した案件が同じ位置に見えるよう戻す
          var moved = row.getBoundingClientRect().top - topBefore;
          if (moved) window.scrollBy(0, moved);
        } else delete STATE.open[r.$id.value];
      }
      function closeMe() {
        detail.style.display = 'none'; detail.innerHTML = '';
        arrow.textContent = '▶';
        row.classList.remove('open'); wrap.classList.remove('open');
        delete STATE.open[r.$id.value];
      }
      // 案件の行と、開いたときの詳細を1つの枠にまとめる（どこまでがこの案件か分かるように）
      var wrap = el('div', { class: 'eo-case stg' + stg + (warn ? ' warn' : '') }, [row, detail]);
      wrap.dataset.rid = r.$id.value;
      wrap._eoClose = closeMe;
      root.appendChild(wrap);
      if (STATE.open[r.$id.value]) { detail.style.display = 'block'; arrow.textContent = '▼'; row.classList.add('open'); wrap.classList.add('open'); renderDetail(detail, r, a, root); }
    });
    if (!shown) root.appendChild(el('div', { class: 'eo-note', style: 'padding:20px', text: '該当する案件はありません' }));
    jumpInstall(root); jumpApply(root);
  }

  // ---------- 詳細 ----------
  // 作業区分（明細）ごとに番号と色を揃える（加藤さん指定 2026-11-17）
var NCOL = ['#E53935', '#1E88E5', '#43A047', '#8E24AA', '#FB8C00', '#00897B', '#6D4C41', '#D81B60'];
function ncol(i) { return NCOL[i % NCOL.length]; }
function nchar(i) { return i < 20 ? String.fromCharCode(0x2460 + i) : String(i + 1); }
// 発注済みの協力会社を変更する（加藤さん指定 2026-11-17）。発注メールは自動で再送しない
async function changeVendor(o, isPrint, r, rowObj, root, slot) {
  await loadMaster();
  var names = (MASTER || []).map(function (m) { return m.会社名.value; }).filter(Boolean);
  var bg = el('div', { class: 'eo-modal-bg' }); var m = el('div', { class: 'eo-modal' }); bg.appendChild(m);
  var close = function () { document.body.removeChild(bg); };
  m.appendChild(el('h3', { text: '発注先を変更する（' + (isPrint ? '印刷' : '配布') + '）' }));
  m.appendChild(el('div', { class: 'eo-note', text: '現在：' + o.company + '　※変更しても発注メールは自動で再送されません' }));
  var sel = el('select', null, [el('option', { value: '', text: '― 変更先を選ぶ ―' })].concat(names.map(function (nm) { return el('option', { value: nm, text: nm }); })));
  m.appendChild(sel);
  var ok = el('button', { class: 'eo-btn pri', text: '変更する', onclick: async function () {
    if (!sel.value || sel.value === o.company) return;
    if (!confirm('発注先を「' + o.company + '」から「' + sel.value + '」に変更します。よろしいですか？')) return;
    ok.disabled = true;
    try {
      if (slot && /^split:/.test(slot.sl)) {
        // 2026-11-26 振り分け発注：発注管理の発注先名と、明細の振分定義の会社をそろえる
        await api('/k/v1/record', 'PUT', { app: CONF.ORDER_APP, id: o.id, record: { 発注先名: { value: sel.value } } });
        if (rowObj && rowObj.value) await putRows(r, function (rw, v) { if (rw.id !== rowObj.id) return; var op2 = optParse(v.詳細オプション ? v.詳細オプション.value : ''); var sp2 = splitsOf({ 詳細オプション: { value: optStr(op2) } }); if (sp2[slot.n]) { sp2[slot.n].company = sel.value; op2.振分 = splitsStr(sp2); v.詳細オプション = { value: optStr(op2) }; if (slot.n === 0) v.発注先 = { value: sel.value }; } });
      } else if (!isPrint) {
        await api('/k/v1/record', 'PUT', { app: CONF.ORDER_APP, id: o.id, record: { 発注先名: { value: sel.value } } });
        if (rowObj && rowObj.value) { rowObj.value.発注先 = { type: 'SINGLE_LINE_TEXT', value: sel.value }; await putRows(r, null); } // 上段（明細）の発注先もそろえる
      } else {
        // 2026-11-26 修正：印刷の発注先は発注管理（印刷発注先名）を変え、上段（明細）の印刷発注先もそろえる（以前は案件側に無い項目へ書いていて失敗していた）
        var pfld = {}; pfld[o.pf === '印刷発注原価' ? '発注先名_0' : '発注先名'] = { value: sel.value }; // 旧形式（配布と印刷が1レコード）だけ印刷発注先名の欄
        await api('/k/v1/record', 'PUT', { app: CONF.ORDER_APP, id: o.id, record: pfld });
        if (rowObj && rowObj.value) {
          var sfld = (rowObj.value.作業区分 && rowObj.value.作業区分.value === '印刷') ? '発注先' : '印刷発注先'; // 作業区分「印刷」は明細の発注先、POS＋印刷は印刷発注先
          rowObj.value[sfld] = { type: 'SINGLE_LINE_TEXT', value: sel.value }; await putRows(r, null);
        }
      }
      close(); await refreshOne(root, r.$id.value);
    } catch (e) { alert('変更に失敗しました: ' + (e.message || e)); ok.disabled = false; }
  } });
  m.appendChild(el('div', { style: 'margin-top:10px' }, [ok, el('button', { class: 'eo-btn', text: '閉じる', onclick: close })]));
  document.body.appendChild(bg);
}
// 協力会社（発注先マスタ）をその場で登録する（加藤さん指定 2026-11-17）。入力補助つき
var VENDOR_KINDS = ['ポスティング', '印刷', '新聞折込', 'デザイン', '街頭配布', 'その他'];
async function openVendorRegister(onDone) {
  await loadMaster();
  var bg = el('div', { class: 'eo-modal-bg' }); var m = el('div', { class: 'eo-modal' }); bg.appendChild(m);
  var close = function () { document.body.removeChild(bg); };
  m.appendChild(el('h3', { text: '協力会社を新規登録する' }));
  m.appendChild(el('div', { class: 'eo-note', text: (typeof onDone === 'function' ? '発注先マスタに新規登録します。登録した会社は、そのまま選定欄に入ります。' : '登録だけを行います。明細への割り当ては「発注する」で行います。') }));
  var nm = el('input', { type: 'text', placeholder: '会社名（必須）' });
  var hint = el('div', { class: 'eo-note', style: 'min-height:16px;margin-top:4px' });
  var kindList = el('datalist', { id: 'eo-vk-list' }, VENDOR_KINDS.map(function (k) { return el('option', { value: k }); }));
  var gy = el('input', { type: 'text', placeholder: '業種（候補から選ぶか入力）', list: 'eo-vk-list' });
  var ar = el('input', { type: 'text', placeholder: '対応エリア（例：練馬区・江戸川区）' });
  attachArea(ar);
  function existing(name) { return (MASTER || []).filter(function (x) { return x.会社名.value === name; }); }
  function similar(name) {
    var q = name.replace(/\s|株式会社|有限会社/g, '');
    if (!q) return [];
    return (MASTER || []).filter(function (x) { var v = (x.会社名.value || '').replace(/\s|株式会社|有限会社/g, ''); return v && (v.indexOf(q) >= 0 || q.indexOf(v) >= 0); }).slice(0, 6).map(function (x) { return x.会社名.value; });
  }
  nm.addEventListener('input', function () {
    var v = nm.value.trim();
    if (!v) { hint.textContent = ''; return; }
    if (existing(v).length) { hint.style.color = '#d32f2f'; hint.textContent = '同じ名前の会社が既に登録されています。登録すると重複します。'; return; }
    var s = similar(v); hint.style.color = '#666';
    hint.textContent = s.length ? '似た名前：' + s.join(' ／ ') : '';
  });
  m.appendChild(el('label', null, ['会社名', nm]));
  m.appendChild(hint);
  m.appendChild(el('label', null, ['業種', gy, kindList]));
  m.appendChild(el('label', null, ['対応エリア（区・市を入力すると候補が出ます）', ar]));
  var ok = el('button', { class: 'eo-btn pri', text: '登録する', onclick: async function () {
    var name = nm.value.trim();
    if (!name) { alert('会社名を入力してください'); return; }
    if (existing(name).length) { alert('「' + name + '」は既に登録されています。登録できません。'); return; }
    ok.disabled = true;
    try {
      await api('/k/v1/record', 'POST', { app: CONF.MASTER_APP, record: { 会社名: { value: name }, 業種: { value: gy.value.trim() }, 対応エリア: { value: ar.value.trim() } } });
      MASTER = null; alert('「' + name + '」を登録しました。発注先の候補に反映されます。'); close(); if (typeof onDone === 'function') onDone(name);
    } catch (e) { alert('登録に失敗しました: ' + (e.message || e)); ok.disabled = false; }
  } });
  m.appendChild(el('div', { style: 'margin-top:10px' }, [ok, el('button', { class: 'eo-btn', text: '閉じる', onclick: close })]));
  document.body.appendChild(bg);
  setTimeout(function () { nm.focus(); }, 0);
}
// 協力会社を選定・登録する（加藤さん指定 2026-11-17）。選定＝明細の発注先に入れる（保存すると下の「発注・指示書」に反映）／登録＝発注先マスタへ新規登録
function vendorPickText(k, val) {
  var a = val('発注先'), b = val('印刷発注先');
  if (/^POS.印刷$/.test(k)) return (a || b) ? '選定済：配布＝' + (a || '未選定') + '／印刷＝' + (b || '未選定') : '';
  return a ? '選定済：' + a : '';
}
async function openVendorPick(k, val, setVal, redraw, saveNow) {
  await loadMaster();
  var two = /^POS.印刷$/.test(k);
  var all = (MASTER || []).filter(function (x) { return x.会社名 && x.会社名.value; });
  var names = all.map(function (x) { return x.会社名.value; });
  // 2026-11-21 候補は「最近発注した協力会社」順（同じ作業の発注を先に）→ マスタで業種が合う会社 → その他（加藤さん指定）
  var recent = [];
  try { recent = (await api('/k/v1/records', 'GET', { app: CONF.ORDER_APP, fields: ['発注先名', '作業種別'], query: '発注先名 != "" order by $id desc limit 500' })).records; } catch (eR) { console.error(eR); }
  function sorted(kind) {
    var seen = {}, out = [], inMaster = {};
    names.forEach(function (n) { inMaster[n] = 1; });
    var add = function (n) { if (n && inMaster[n] && !seen[n]) { seen[n] = 1; out.push(n); } };
    recent.forEach(function (o) { if (kind && o.作業種別 && o.作業種別.value === kind) add(o.発注先名.value); });
    recent.forEach(function (o) { add(o.発注先名.value); });
    all.forEach(function (x) { var g = (x.業種 && x.業種.value) || ''; if (kind && g.indexOf(kind) >= 0) add(x.会社名.value); });
    names.forEach(add);
    return out;
  }
  var bg = el('div', { class: 'eo-modal-bg' }); var m = el('div', { class: 'eo-modal' }); bg.appendChild(m);
  var close = function () { document.body.removeChild(bg); };
  m.appendChild(el('h3', { text: '協力会社を選定・登録する' }));
  m.appendChild(el('div', { class: 'eo-note', text: '「選定して保存する」を押すと、編集中の内容と一緒にそのまま保存され、下の「発注・指示書」の発注先に反映されます。部数・発注単価・配布エリアが入っていれば、保存と同時に発注データも作られます（発注メールは一覧の行から送ります）。' }));
  var slots = two ? [['発注先', '配布の協力会社', 'ポスティング'], ['印刷発注先', '印刷の協力会社', '印刷']] : [['発注先', '協力会社', formKind(k)]];
  var inps = [];
  slots.forEach(function (s, i) {
    var dl = el('datalist', { id: 'eo-vp-list' + i }, sorted(s[2]).map(function (n) { return el('option', { value: n }); }));
    var inp = el('input', { type: 'text', placeholder: '会社名を入力して候補から選ぶ（空にすると選定を外します）', value: val(s[0]) });
    inp.setAttribute('list', 'eo-vp-list' + i);
    inps.push(inp);
    var reg = el('button', { class: 'eo-btn', text: '＋ 新規登録', onclick: function () {
      openVendorRegister(function (name) { names.push(name); dl.appendChild(el('option', { value: name })); inp.value = name; });
    } });
    m.appendChild(el('label', null, [s[1], inp, dl]));
    /* 2026-11-30 新規登録ボタンを非表示（登録APIの不具合のため） */ // m.appendChild(el('div', { class: 'eo-note', style: 'margin:2px 0 8px' }, ['候補にない会社は ', reg]));
  });
  var ok = el('button', { class: 'eo-btn pri', text: '選定して保存する', onclick: function () {
    var vals = inps.map(function (x) { return x.value.trim(); });
    for (var i = 0; i < vals.length; i++) {
      if (vals[i] && names.indexOf(vals[i]) < 0) { alert('「' + vals[i] + '」は発注先マスタにありません。候補から選ぶか、発注先マスタに登録してください。'); return; }
    }
    slots.forEach(function (s, i) { setVal(s[0], vals[i]); });
    close(); redraw();
    if (typeof saveNow === 'function') saveNow(); // 選定したらそのまま保存する（加藤さん指定 2026-11-17）
  } });
  m.appendChild(el('div', { style: 'margin-top:10px' }, [ok, el('button', { class: 'eo-btn', text: '閉じる', onclick: close })]));
  document.body.appendChild(bg);
  setTimeout(function () { inps[0].focus(); }, 0);
}
// 2026-11-21 発注データを作るのに足りない項目（部数・発注単価・配布エリア）
function lackOf(r, v, sl, fk) {
  var pf = sl === 'print' ? v.印刷原価 : v.発注単価;
  var lack = [];
  if (!(Number(v.数量 && v.数量.value) || 0)) lack.push('部数');
  if (!(pf && pf.value !== null && pf.value !== undefined && pf.value !== '')) lack.push('発注単価');
  if (fk !== 'デザイン' && fk !== '印刷' && !String((v.エリア_0 && v.エリア_0.value) || (r.エリア && r.エリア.value) || '').trim()) lack.push('配布エリア');
  return lack;
}
var AUTO_TRIED = {};
// 2026-11-21 発注データを作る前に「送信しない」を選んだ記録（明細の詳細オプションに残す。後で発注データができたら自動で送付対象外にする）
function rowMailKey(slot) { return slot === 'print' ? '印刷発注メール' : '発注メール'; }
function rowMailSkipped(row, slot) { var v = row.value || row; return optParse(v.詳細オプション ? v.詳細オプション.value : '')[rowMailKey(slot)] === '送信しない'; }
async function setRowMailSkip(r, row, slot, on, root) {
  try {
    await putRows(r, function (rw, v) { if (rw.id !== row.id) return; var o = optParse(v.詳細オプション ? v.詳細オプション.value : ''); o[rowMailKey(slot)] = on ? '送信しない' : ''; v.詳細オプション = { value: optStr(o) }; });
    await refreshOne(root, r.$id.value);
  } catch (e) { console.error(e); alert('記録できませんでした：' + (e.message || e)); }
}
// 2026-11-21 明細の詳細オプションに1項目だけ記録する（空で削除）
async function setRowOpt(r, row, key, val, root) {
  try {
    await putRows(r, function (rw, v) { if (rw.id !== row.id) return; var o = optParse(v.詳細オプション ? v.詳細オプション.value : ''); o[key] = val; v.詳細オプション = { value: optStr(o) }; });
    await refreshOne(root, r.$id.value);
  } catch (e) { console.error(e); alert('記録できませんでした：' + (e.message || e)); }
}
function renderDetail(box, r, a, root) {
  // 2026-11-21 開いたとき、選定済みで入力がそろっているのに発注データが無い明細があれば作る（以前に選定した案件など）
  if (!AUTO_TRIED[r.$id.value] && a.lk.rows.some(function (x) { if (NO_ORDER[x.kind]) return false; return rowSlots(x).some(function (q) { return !q.order && q.company && q.fk && !slotLack(r, x, q).length; }); })) {
    AUTO_TRIED[r.$id.value] = true;
    autoOrders(r.$id.value).then(function (n) { if (n) refreshOne(root, r.$id.value); });
  }
    box.innerHTML = '';
    box.appendChild(el('div', { style: 'display:flex;justify-content:space-between;align-items:center' }, [
      el('div', { class: 'eo-note', text: (r.注文メール送信日時 && r.注文メール送信日時.value) ? '注文メール送信：' + new Date(r.注文メール送信日時.value).toLocaleString() : ((r.注文書送付 && (r.注文書送付.value || []).length) ? '注文メール：送信済み扱い（メール以外でやり取り）' : (custSkipOf(r) ? '注文メール：送らない' : '注文メール未送信')) }),
      el('div', { style: 'display:flex;gap:6px;flex-wrap:wrap' }, [
        el('button', { class: 'eo-btn', text: '🕘 履歴', title: 'この案件を誰が立ち上げ、誰がいつどこを編集したか、メールをいつ送ったかを表示します', onclick: function () { openHistory(r); } }),
        el('button', { class: 'eo-btn', text: '🎫 クーポンを発行', title: 'このお客様に、次回使えるお値引きクーポン（税別・1回限り）を発行します', onclick: function () { openCouponIssue(r); } }),
        el('button', { class: 'eo-btn', text: '⧉ この案件を複製（一時停止中）', title: '複製機能は一時的に無効化されています', style: 'opacity:.5;cursor:not-allowed', onclick: function () { alert('「この案件を複製」機能は現在一時的に無効化されています。'); } }),
        el('button', { class: 'eo-btn', text: '✉ この案件について連絡（お客様宛）', onclick: function () { openContact('customer', r, root); } }),
        custMailBox(r, root)
      ])
    ]));
    // 2026-12-13 ツリード（233）から取り込んだ案件には、編集は233で行う旨を表示する
    if (/^(新聞折込_.+店_\d+週|ポスティング_.+店_\d+年\d+月)$/.test((r.project_name && r.project_name.value) || '') && String((r.name_partner && r.name_partner.value) || '').indexOf('Treead') >= 0) {
      box.appendChild(el('div', { style: 'margin:8px 0;padding:8px 12px;border:2px solid #2E7BD6;border-radius:6px;background:#EAF3FF;color:#123;font-weight:bold' }, ['📥 ' + (window.__eoIsPost(r.project_name && r.project_name.value) ? 'ポスティング' : 'ツリード') + '専用受発注システム（' + (window.__eoIsPost(r.project_name && r.project_name.value) ? '236' : '233') + '）から取り込んだ案件です。内容の変更は、' + (window.__eoIsPost(r.project_name && r.project_name.value) ? '236' : '233') + '（', el('a', { href: window.__eoIsPost(r.project_name && r.project_name.value) ? '/k/236/' : '/k/233/', target: '_blank', text: window.__eoIsPost(r.project_name && r.project_name.value) ? 'Treead_ポスティング受発注' : 'Treead_新聞折込受発注' }), '）で行ってください。ここで直すと、次の取り込みで上書きされます。']));
    }
    box.appendChild(caseEditor(r, root));
    // 受注明細ごとに「指示書」と「発注」を1行で見る（1受注＝1発注・1指示書）
    var sec = el('div', { class: 'eo-sec' }, [el('div', { class: 'eo-sech' }, [
      el('span', null, ['受注ごとの発注・指示書', el('span', { class: 'eo-note', text: '　1受注＝1発注・1指示書（POS＋印刷は配布と印刷の2発注）' })])])]);
    var t = el('table', { class: 'eo-t eo-ord' });
    t.appendChild(el('tr', null, ['受注（明細）', '指示書／入稿データ', '発注先', '部数', '単価', '原価', '発注番号', '発注メール'].map(function (h, i) { return el('th', { class: (i >= 3 && i <= 5) ? 'r' : '', text: h }); })));
    if (!a.lk.rows.length) t.appendChild(el('tr', null, [el('td', { colspan: '8', class: 'eo-note', text: '明細がありません。「案件の内容」の編集で明細を追加してください' })]));
    a.lk.rows.forEach(function (x, idx) {
      var v = x.row.value;
      var slots = rowSlots(x); // 2026-11-26 振り分け発注は振分ごとに1行
      slots.forEach(function (q, si) {
        var o = q.order, slotArg = q.sl, fk = q.fk;
        var isPrintSlot = q.sl === 'print' || x.kind === '印刷';
        var tr = el('tr', { class: (x.dist && !o) ? 'eo-unord' : '' });
        if (si === 0) {
          tr.appendChild(el('td', { rowspan: String(slots.length), class: 'eo-rowcell', style: 'border-left:6px solid ' + ncol(idx) }, [
            el('div', null, [el('b', { style: 'color:' + ncol(idx), text: nchar(idx) + ' 明細' + (idx + 1) + '　' }), v.企画名.value || x.kind || '（作業区分なし）']),
            el('div', { class: 'eo-note', text: [x.kind, v.仕様_1.value, v.エリア_0.value, v.数量.value ? num(v.数量.value) + (v.単位.value || '部') : ''].filter(Boolean).join(' ／ ') }),
            (x.splits && x.splits.length) ? el('div', { class: 'eo-note', style: 'color:#0a3f7c;font-weight:bold', text: '振り分け発注（' + x.splits.length + '社）' }) : null]));
          tr.appendChild(shijiCell(r, x, root, slots.length));
        }
        var lbl = el('span', { class: 'eo-lbl', style: 'color:' + ncol(idx) + ';font-weight:bold;border-color:' + ncol(idx), text: nchar(idx) + (q.label ? ' ' + q.label : '') });
        if (o) {
          tr.appendChild(el('td', null, [lbl, o.company, ' ', el('button', { class: 'eo-btn', text: '変更', title: '発注先を変更します', onclick: function () { changeVendor(o, isPrintSlot, r, x.row, root, q); } })]));
          tr.appendChild(el('td', { class: 'r', text: num(o.qty) }));
          tr.appendChild(el('td', { class: 'r', text: '@' + o.price }));
          tr.appendChild(el('td', { class: 'r', text: yen(o.cost) }));
          tr.appendChild(el('td', null, [el('a', { href: '/k/' + CONF.ORDER_APP + '/show#record=' + o.id, target: '_blank', text: 'No.' + o.id })]));
          tr.appendChild(el('td', null, [orderMailCell(o, root)].concat((o.sent === 'skip' || NOMAIL[o.company]) ? [] : [el('button', { class: 'eo-btn eo-contact', title: 'この発注先に、発注メール以外の連絡（進捗確認・変更・中止など）を送ります', text: '✉ 連絡', onclick: function () { openContact('vendor', o, root); } })])));
        } else {
          var openGo = function () { openForm(r, fk, root, x.row, slotArg, x.key, { thenMail: true }); };
          var selC = q.company;
          if (!NO_ORDER[x.kind] && selC) {
            var lackS = slotLack(r, x, q);
            tr.appendChild(el('td', null, [lbl, selC].concat(lackS.length ? [el('div', { class: 'eo-red', style: 'font-size:12px', text: lackS.join('・') + 'が未入力（「未送信→送る」で入れられます）' })] : [])));
          } else if (NO_ORDER[x.kind]) tr.appendChild(el('td', null, [lbl, el('span', { class: 'eo-note', style: 'font-weight:bold', text: '発注不要（' + x.kind + '）' })]));
          else tr.appendChild(el('td', null, [lbl, el('span', { class: x.dist ? 'eo-red' : 'eo-note', text: '未発注　' }),
            el('button', { class: 'eo-btn pri', style: 'background:#d63031 !important;border-color:#d63031 !important;color:#fff !important', title: '発注内容（発注先・部数・単価・期間）を保存します。保存後、この行の「発注メール」欄からメールを送れます', text: '発注メールを送る', onclick: function () { openForm(r, fk, root, x.row, slotArg, x.key); } })]));
          var pvQty = q.qty ? num(q.qty) : '';
          var pvPrice = (v.単価 && v.単価.value) ? v.単価.value : '';
          var pvOrdP = (q.price !== null && q.price !== undefined && q.price !== '') ? q.price : '';
          tr.appendChild(el('td', { class: 'r eo-note', text: pvQty }));
          tr.appendChild(el('td', { class: 'r eo-note', text: pvOrdP !== '' ? '@' + pvOrdP + '（発注予定）' : (pvPrice ? '@' + pvPrice + '（販売単価）' : '') }));
          tr.appendChild(el('td', { class: 'r eo-note', text: '—' }));
          tr.appendChild(el('td', { class: 'eo-note', text: '—' }));
          tr.appendChild((!NO_ORDER[x.kind] && selC && rowMailSkipped(x.row, slotArg)) ? el('td', null, [el('span', { style: 'display:inline-block;padding:3px 10px;border-radius:4px;background:#777;color:#fff;font-weight:bold;font-size:12px;white-space:nowrap', text: '発注メールなし（送信しない）' }), el('div', { style: 'margin-top:2px' }, [el('a', { href: 'javascript:void(0)', class: 'eo-note', style: 'text-decoration:underline;white-space:nowrap', text: '取り消す', title: '「送信しない」を取り消して、未送信に戻します', onclick: function () { setRowMailSkip(r, x.row, slotArg, false, root); } })])]) : (!NO_ORDER[x.kind] && selC) ? el('td', null, [el('button', { class: 'eo-btn pri', style: 'background:#d63031 !important;border-color:#d63031 !important;color:#fff !important', title: '発注内容を確認・保存して、発注メールを開きます', text: '未送信→送る', onclick: openGo }), el('div', { style: 'margin-top:4px' }, [el('button', { class: 'eo-btn', style: 'font-size:12px;padding:2px 10px;white-space:nowrap', title: '発注メールは送らない（電話・別連絡で済ませる）として記録します', text: '送信しない', onclick: function () { setRowMailSkip(r, x.row, slotArg, true, root); } })])]) : el('td', { class: 'eo-note', text: '—' }));
        }
        t.appendChild(tr);
      });
    });
    sec.appendChild(t);
    // 2026-12-13 同じ発注先の発注が2件以上あれば、1通にまとめて送るボタンを出す
    var bgp = {};
    a.lk.rows.forEach(function (x) { rowSlots(x).forEach(function (q) { var o = q.order; if (!o || NO_ORDER[x.kind] || NOMAIL[o.company] || o.sent) return; var gk = o.company + '|' + o.kind; (bgp[gk] = bgp[gk] || []).push(o); }); });
    var bgBox = el('div', { style: 'margin-top:6px' });
    Object.keys(bgp).forEach(function (gk) {
      var g = bgp[gk]; if (g.length < 2) return;
      var gt = 0; g.forEach(function (o) { gt += Number(o.qty) || 0; });
      bgBox.appendChild(el('button', { class: 'eo-btn pri', style: 'background:#d63031 !important;border-color:#d63031 !important;color:#fff !important;margin:0 8px 6px 0', title: 'この発注先の未送信の発注をすべて、1通のメール（Excel1つ付き）にまとめて送ります', text: '📧 ' + g[0].company + ' へ ' + g.length + '件（' + num(gt) + '部）を1通でまとめて送る', onclick: function () { openOrderMail(g[0], root, false, g); } }));
    });
    if (bgBox.childNodes.length) sec.appendChild(el('div', { style: 'margin:8px 0' }, [el('div', { class: 'eo-note', text: '同じ発注先の発注は、1通にまとめて送れます（上の表の「未送信→送る」からは1件ずつ送れます）' }), bgBox]));
    // どの受注にもひも付いていない発注（以前の方法で作った発注など）
    if (a.lk.orphans.length) {
      var ob = el('div', { class: 'eo-orph' }, [el('div', { class: 'eo-red', text: '⚠ どの受注（明細）にもひも付いていない発注が ' + a.lk.orphans.length + ' 件あります。正しい明細を選んでひも付けてください。' })]);
      a.lk.orphans.forEach(function (o) {
        var sel = el('select', null, [el('option', { value: '', text: '― ひも付ける明細を選ぶ ―' })]);
        a.lk.rows.forEach(function (x, idx) {
          var name = '明細' + (idx + 1) + '：' + (x.row.value.企画名.value || x.kind);
          if (x.kind === 'POS＋印刷') {
            sel.appendChild(el('option', { value: x.key, text: name + '（配布）' }));
            sel.appendChild(el('option', { value: x.key + '_print', text: name + '（印刷）' }));
          } else sel.appendChild(el('option', { value: x.key, text: name }));
        });
        var b = el('button', { class: 'eo-btn', text: 'ひも付ける', onclick: async function () {
          if (!sel.value) return;
          b.disabled = true;
          await api('/k/v1/record', 'PUT', { app: CONF.ORDER_APP, id: o.id, record: { 更新キー: { value: sel.value } } });
          await refreshOne(root, r.$id.value);
        } });
        ob.appendChild(el('div', { class: 'eo-orphrow' }, [
          el('a', { href: '/k/' + CONF.ORDER_APP + '/show#record=' + o.id, target: '_blank', text: 'No.' + o.id }),
          el('span', { text: '　' + o.kind + '　' + o.company + '　' + (o.area || '') + '　' + num(o.qty) + '部 @' + o.price + '　' + yen(o.cost) }),
          sel, b]));
      });
      sec.appendChild(ob);
    }
    box.appendChild(sec);
    box.appendChild(el('div', { class: 'eo-note', style: 'margin-top:4px', text: '※作業を増やすときは「案件の内容」の編集で明細を追加すると、ここに発注の行が出ます' }));
    box.appendChild(el('div', { class: 'eo-sum' }, [
      el('span', null, ['原価合計 ', el('b', { text: yen(a.cost) })]),
      el('span', null, ['粗利 ', el('b', { text: yen(a.gross) })]),
      el('span', { class: a.rate < 0.1 ? 'eo-red' : '' }, ['粗利率 ', el('b', { text: a.sales ? Math.round(a.rate * 100) + '%' : '—' })])
    ]));
  }

  // ---------- 案件の内容（一覧の中で表示・編集） ----------
  var FORM = null;
  async function loadForm() {
    if (!FORM) FORM = (await api('/k/v1/app/form/fields', 'GET', { app: CASE_APP })).properties;
    return FORM;
  }
  function optsOf(prop) {
    if (!prop || !prop.options) return [];
    return Object.keys(prop.options).sort(function (a, b) { return prop.options[a].index - prop.options[b].index; });
  }
  var BASIC = [
    ['project_name', '案件名', 'text'], ['状態', '進捗', 'select'], ['person_name', '先方担当者', 'text'],
    ['注文日', '注文日', 'date'], ['project_start_date', '案件開始日', 'date'], ['project_end_date', '案件終了日', 'date'],
    ['エリア', 'エリア（市区町村）', 'text'], ['仕様', '配布方法', 'select'], ['納品日メール記載用', '納品日', 'date']
  ];
  // 2026-11-18 上（案件全体）と下（明細）で同じ内容を二重に持たない：
  //  案件開始日・案件終了日・エリア・配布方法・納品日は入力欄をなくし、保存のたびに明細から自動で入れる
  var DERIVED = { project_start_date: 1, project_end_date: 1, エリア: 1, 仕様: 1, 納品日メール記載用: 1 };
  function deriveBasic(rowVals, P) {
    var g = function (v, c) { return v && v[c] && v[c].value ? String(v[c].value) : ''; };
    var ds = [], de = [], dl = [], areas = [], spec = '';
    (rowVals || []).forEach(function (v) {
      var k = g(v, '作業区分'), s = g(v, '開始日'), e = g(v, '完了日'), n = g(v, '納品日'), a = g(v, 'エリア_0').trim(), sp = g(v, '仕様_1');
      if (s) ds.push(s); else if (k === '新聞折込' && e) ds.push(e);
      if (e) de.push(e);
      if (n) dl.push(n);
      if (a && areas.indexOf(a) < 0) areas.push(a);
      if (!spec && (k === 'ポスティング' || k === 'POS＋印刷' || k === 'サンプリング' || k === '新聞折込')) spec = k === '新聞折込' ? '新聞折込' : sp;
    });
    ds.sort(); de.sort(); dl.sort();
    var out = {};
    if (ds.length) out.project_start_date = ds[0];
    if (de.length) out.project_end_date = de[de.length - 1];
    if (dl.length) out.納品日メール記載用 = dl[0];
    if (areas.length) out.エリア = areas.join('、');
    if (spec && (!P || (P.仕様 && P.仕様.options && P.仕様.options[spec]))) out.仕様 = spec;
    return out;
  }
  function applyDerived(rec, rowVals, P) {
    try { var dv = deriveBasic(rowVals, P); Object.keys(dv).forEach(function (k) { rec[k] = { value: dv[k] }; }); } catch (e) { console.error(e); }
  }
  var CHECKS = [['請求データ', '請求書'], ['入金', '入金'], ['納品連絡', '納品連絡'], ['報告メール送付_0', '完了報告']];
  var MEMOS = [['内容', '案件備考'], ['内容_0', '社内メモ']];
  var ROWCOLS = [
    ['作業区分', '作業区分', 'select', 110], ['仕様_1', '仕様', 'select', 110], ['企画名', '企画名（自動）', 'text', 200],
    ['エリア_0', 'エリア', 'text', 120], ['サイズ', 'サイズ', 'text', 50], ['数量', '数量', 'number', 80],
    ['単位', '単位', 'text', 40], ['単価', '単価', 'number', 70], ['納品日', '納品日', 'date', 130],
    ['開始日', '開始日', 'date', 130], ['完了日', '完了日', 'date', 130], ['詳細オプション', '詳細', 'hidden', 160]
  ];
  // 作業区分ごとの選択肢（加藤さん指定 2026-11-16）
  var POSTING_SPECS = ['軒並み配布', '集合限定配布', '戸建限定配布', 'エリアフリー', '事業所限定配布', 'フリーペーパー'];
  var PRINT_SPECS = ['両面カラー印刷', '片面カラー印刷', '両面白黒印刷', '片面白黒印刷'];
  // ポスティングはB4以上がポストに入らないため「原寸（折った後のサイズ）」で選ぶ
  var POSTING_SIZES = ['A4', 'A5', 'B5', 'B4', 'A4（A5）', 'B4（B5）', 'A3（A4）', 'A3（A5）', 'B3（B4）', 'B3（B5）', 'A2（A4）', 'B2（B4）', 'ハガキ'];
  var INSERT_SIZES = ['B4', 'A4', 'B5', 'A5', 'B3', 'A3', 'B2', 'A2'];
  var TAXO = {
    'ポスティング': { specs: POSTING_SPECS.concat(['その他']), specFree: true, size: true, sizes: POSTING_SIZES, sizeFree: true },
    'POS＋印刷': { specs: POSTING_SPECS.concat(['その他']), specFree: true, size: true, sizes: POSTING_SIZES, sizeFree: true, print: true, note: '印刷価格を見せない場合のセット。発注先2＝ポスティング会社と印刷会社の2社に別々に発注します' },
    '新聞折込': { specs: ['新聞折込', 'フリーペーパー'], size: true, sizes: INSERT_SIZES },
    '印刷': { specs: PRINT_SPECS, size: true, fold: true },
    'デザイン': { specs: ['デザイン', '企画＋デザイン', '文字・画像修正'] },
    '街頭配布': { specs: ['道路使用許可あり', '道路使用許可なし'], label: '道路使用許可' },
    'Web・広告': { specs: ['LP制作', 'リスティング広告', 'META広告', 'LINE構築', 'MEO対策', 'SNS運用代行'] },
    'コンサルティング': { specs: [] },
    'その他': { specs: ['配送', 'イベントスペース', '軽作業'], free: true },
    'クーポン利用': { specs: [], coupon: true, note: 'クーポン番号を入れて「クーポンを適用」を押すと、額面（税別）が自動で値引きされます（1クーポン1回限り）。発注は不要です' },
    'お値引き': { specs: [], note: '発注は不要です（発注先・発注単価は登録しません）。単価はマイナスで入力してください（例：-0.3）' }
  };
  var SIZES = ['A4', 'B4', 'A3', 'B3', 'A5', 'B5', 'A2', 'B2', 'ハガキ'];
  var FOLD_SIZES = ['B4', 'A3', 'B3', 'A2', 'B2'];
  // 詳細オプション（例「印刷=両面カラー印刷; 折加工=あり; 内容=羽田空港まで」）の読み書き
  function optParse(s) {
    var o = {};
    (s || '').split(';').forEach(function (p) { var i = p.indexOf('='); if (i > 0) o[p.slice(0, i).trim()] = p.slice(i + 1).trim(); });
    return o;
  }
  function optStr(o) { return Object.keys(o).filter(function (k) { return o[k]; }).map(function (k) { return k + '=' + o[k]; }).join('; '); }

  // 作業区分・仕様の「よく使う順」（本番☆案件管理の過去2年の明細を数える。読み取りのみ）
  var FREQ = null;
  // 2026-11-17 高速化：「よく使う順」の集計（過去2年分の案件を読む）はブラウザに1日保存し、一覧を開いた直後に裏で先読みする
  var FREQ_P = null, FREQ_KEY = 'erima180-freq-v1';
  function loadFreq() {
    if (FREQ) return Promise.resolve(FREQ);
    if (!FREQ_P) FREQ_P = loadFreqInner(false).then(function (f) { FREQ_P = null; return f; }, function (e) { FREQ_P = null; throw e; });
    return FREQ_P;
  }
  async function loadFreqInner(forceFetch) {
    var kc = {}, sc = {}, sk = {}, cached = null;
    if (!forceFetch) { try { cached = JSON.parse(localStorage.getItem(FREQ_KEY) || 'null'); } catch (e0) { cached = null; } }
    if (cached && cached.kc && cached.sc && cached.sk) {
      kc = cached.kc; sc = cached.sc; sk = cached.sk;
      if (!(Date.now() - cached.at < 86400000)) setTimeout(function () { loadFreqInner(true).catch(function () {}); }, 3000);
    } else try {
      var since = ymd(new Date(Date.now() - 730 * 86400000));
      var recs = await getAll(CONF.FREQ_APP, '注文日 >= "' + since + '"', ['案件明細']);
      recs.forEach(function (x) {
        (x.案件明細.value || []).forEach(function (row) {
          var k = row.value.作業区分.value, s = row.value.仕様_1.value;
          if (k) kc[k] = (kc[k] || 0) + 1;
          if (s) { sc[s] = (sc[s] || 0) + 1; if (k) { sk[k] = sk[k] || {}; sk[k][s] = (sk[k][s] || 0) + 1; } }
        });
      });
      try { localStorage.setItem(FREQ_KEY, JSON.stringify({ at: Date.now(), kc: kc, sc: sc, sk: sk })); } catch (e2) { /* ignore */ }
    } catch (e) { console.warn('よく使う順の集計に失敗', e); }
    var sortBy = function (all, cnt) { return all.slice().sort(function (a, b) { return (cnt[b] || 0) - (cnt[a] || 0); }); };
    FREQ = {
      kinds: function (all) { return sortBy(all, kc); },
      specs: function (k, all) {
        if (!k || !sk[k]) return sortBy(all, sc);
        var used = sortBy(all.filter(function (s) { return sk[k][s]; }), sk[k]);
        return used.concat(sortBy(all.filter(function (s) { return !sk[k][s]; }), sc));
      }
    };
    return FREQ;
  }

  // 企画名を作業区分などから自動で作る（MF請求書の品目名になるため空にしない）
  // 企画名を自動で作り直してよいか（false＝固定）。
  //  ・手で書き換えた行（手入力）は固定 ・「自動」に戻した行は自動
  //  ・以前からある案件（LEGACY_MAX_ID以下）の既存の明細は、MF請求書の品目名にも使われているので固定のまま
  function nameLocked(row, r) {
    var v = row.value || row;
    var o = optParse(v.詳細オプション ? v.詳細オプション.value : '');
    if (o.企画名 === '手入力') return true;
    if (o.企画名 === '自動') return false;
    return !!(row.id && r && r.$id && Number(r.$id.value) <= CONF.LEGACY_MAX_ID && v.企画名 && v.企画名.value);
  }
  function autoKikaku(v, r) {
    var g = function (c) { return v[c] ? (v[c].value || '') : ''; };
    var k = g('作業区分'), sp = g('仕様_1'), size = g('サイズ'), op = optParse(g('詳細オプション'));
    var d = g('開始日') || g('完了日') || g('納品日') || (r.注文日 ? r.注文日.value : '');
    var mon = d ? (Number(d.split('-')[1]) + '月 ') : ''; var _s = g('開始日'), _e = g('完了日'); if (_s && _e && _s.slice(0, 7) !== _e.slice(0, 7)) mon = Number(_s.split('-')[1]) + '月-' + Number(_e.split('-')[1]) + '月 '; // 2026-11-17 配布期間が月を跨ぐときは「11月-12月」
    var paren = function (parts) { var s = parts.filter(Boolean).join(' '); return s ? '（' + s + '）' : ''; };
    var fold = op.折加工 ? '折加工' + op.折加工 : '';
    if (!k) return '';
    if (sp === 'その他' && op.内容) sp = op.内容;
    if (k === 'ポスティング' || k === 'サンプリング') return mon + k + paren([sp, size]);
    if (k === 'POS＋印刷') return mon + 'ポスティング＋印刷' + paren([sp, size, op.印刷]);
    if (k === '新聞折込') return mon + '新聞折込' + paren([sp !== '新聞折込' ? sp : '', size]);
    if (k === '印刷') return '印刷' + paren([size, sp, fold]);
    if (k === 'デザイン') return sp === 'デザイン' || !sp ? 'チラシデザイン' : sp;
    if (k === '街頭配布') return mon + '街頭配布' + paren([sp]);
    if (k === 'Web・広告') return sp || 'Web・広告';
    if (k === 'その他') return (sp || 'その他') + (op.内容 ? '（' + op.内容 + '）' : '');
    if (k === COUPON_KIND) return 'クーポンご利用' + (g('クーポン番号') ? '（' + g('クーポン番号') + '）' : '');
    return k + paren([sp]);
  }

  // 2026-12-08 画面のどこをスクロールしていても常に押せる「閉じる」ボタン（右下固定）
  //   ・編集中のときだけ表示する／押すと今編集中の案件の本物の「閉じる」ボタンをクリックする
  //   ・一覧の再描画で caseEditor が何度呼ばれても、ボタンは1つだけ使い回す（シングルトン）
  function getFloatClose() {
    var fc = document.getElementById('eo-floatclose-global');
    if (!fc) {
      fc = document.createElement('button');
      fc.id = 'eo-floatclose-global';
      fc.type = 'button';
      fc.textContent = '閉じる';
      fc.title = '入力した内容は自動で保存されています。押すと編集を終えます';
      fc.style.display = 'none';
      fc.addEventListener('click', function () {
        if (document.querySelector('.eo-modal-bg')) return; // モーダル表示中は無視（誤操作防止）
        var real = document.querySelector('#eo-root.eo-editing .eo-editbar .eo-btn.pri');
        if (real) real.click();
      });
      document.body.appendChild(fc);
    }
    return fc;
  }

  function caseEditor(r, root) {
    var sec = el('div', { class: 'eo-sec' });
    var headLbl = el('span', { text: '案件の内容' });
    var head = el('div', { class: 'eo-sech' }, [headLbl]);
    var body = el('div', { style: 'padding:8px 10px' });
    // 編集ボタンは置かず、「案件の内容」の枠をダブルクリックすると編集になる
    // 2026-12-08 クリック1回で編集できるようになったため、実態と合わなくなった
    //   「✎ ダブルクリックで編集」ヒントは削除した
    sec.appendChild(head); sec.appendChild(body);
    var editing = STATE.editing[r.$id.value] === true;
    // 編集中の案件だけを目立たせ、ほかの案件は薄くする（クリックすると保存して閉じ、そこへ移動する）
    function focusMode(on) {
      var det = sec.closest('.eo-detail');
      var row = det ? det.previousElementSibling : null;
      root.classList.toggle('eo-editing', on);
      if (det) det.classList.toggle('eo-focus', on);
      if (row) row.classList.toggle('eo-focus', on);
      var cs = sec.closest('.eo-case');
      if (cs) cs.classList.toggle('eo-focus', on);
      sec.classList.toggle('editing', on);
      // 見出しで「いまここを編集している」とはっきり示す
      headLbl.textContent = on ? '✎ あなたはこの領域を編集中です（入力した内容は自動で保存されます）' : '案件の内容';
      getFloatClose().style.display = on ? '' : 'none';
    }
    function draw() {
      body.innerHTML = '';
      sec.classList.toggle('eo-dbl', !editing);
      setTimeout(function () { focusMode(editing); }, 0);
      if (editing) drawEdit(); else drawView();
    }
    function drawView() {
      var g = el('div', { class: 'eo-kv' });
      var dvView = deriveBasic((r.案件明細.value || []).map(function (x) { return x.value; }), null);
      BASIC.forEach(function (f) {
        var v = r[f[0]] ? r[f[0]].value : '';
        if (DERIVED[f[0]] && dvView[f[0]]) v = dvView[f[0]]; // 明細から自動
        g.appendChild(el('div', null, [el('span', { class: 'eo-k', text: f[1] }), el('span', { class: 'eo-v', text: (f[2] === 'date' ? (v ? md(v) : '—') : (v || '—')) })]));
      });
      CHECKS.forEach(function (c) {
        var on = r[c[0]] && (r[c[0]].value || []).length > 0;
        g.appendChild(el('div', null, [el('span', { class: 'eo-k', text: c[1] }), el('span', { class: on ? 'eo-v eo-ok' : 'eo-v', text: on ? '済' : '未' })]));
      });
      body.appendChild(g);
      var t = el('table', { class: 'eo-t', style: 'margin-top:8px' });
      t.appendChild(el('tr', null, ROWCOLS.map(function (c) { return el('th', { text: c[1] }); }).concat([el('th', { class: 'r', text: '金額' })])));
      var mismatch = 0;
      (r.案件明細.value || []).forEach(function (row) {
        var v = row.value;
        var locked = nameLocked(row, r);
        var want = autoKikaku(v, r);
        var bad = !locked && want && want !== v.企画名.value;
        if (bad) mismatch++;
        t.appendChild(el('tr', null, ROWCOLS.map(function (c) {
          var x = v[c[0]] ? v[c[0]].value : '';
          if (c[0] === '企画名') {
            return el('td', null, [el('span', { class: bad ? 'eo-red' : '', text: x || '—' }),
              locked ? el('span', { class: 'eo-lbl', style: 'margin-left:6px', text: '手入力' }) : null,
              bad ? el('div', { class: 'eo-note', text: '内容に合わせると →「' + want + '」' }) : null]);
          }
          return el('td', { class: c[2] === 'number' ? 'r' : '', text: c[2] === 'date' ? (x ? md(x) : '—') : (c[2] === 'number' ? num(x) : (x || '—')) });
        }).concat([el('td', { class: 'r', text: yen(v.金額.value) })])));
      });
      body.appendChild(t);
      if (mismatch) {
        var fixBtn = el('button', { class: 'eo-btn pri', text: '企画名を内容に合わせて更新する' });
        fixBtn.addEventListener('click', async function () {
          fixBtn.disabled = true; fixBtn.textContent = '更新しています…';
          try {
            var P = await loadForm(), sub = P.案件明細.fields;
            var rowsPut = (r.案件明細.value || []).map(function (row) {
              var v = {}, src = row.value;
              var locked = nameLocked(row, r);
              Object.keys(sub).forEach(function (code) {
                var t2 = sub[code].type, cur = src[code];
                if (t2 === 'CALC' || !cur) return;
                if (t2 === 'FILE') v[code] = { value: (cur.value || []).map(function (f) { return { fileKey: f.fileKey }; }) };
                else v[code] = { value: cur.value === '' && (t2 === 'DATE' || t2 === 'NUMBER') ? null : cur.value };
              });
              if (!locked) { var w = autoKikaku(src, r); if (w) v.企画名 = { value: w }; }
              return { id: row.id, value: v };
            });
            await api('/k/v1/record', 'PUT', { app: CASE_APP, id: r.$id.value, record: { 案件明細: { value: rowsPut } } });
            await boot(root);
          } catch (e) { console.error(e); fixBtn.disabled = false; fixBtn.textContent = '更新できませんでした。もう一度押してください'; }
        });
        body.appendChild(el('div', { class: 'eo-warnline' }, [
          el('span', { class: 'eo-red', text: '⚠ 企画名が明細の内容（作業区分・仕様・サイズなど）と合っていない行が ' + mismatch + ' 件あります。' }), fixBtn]));
      }
      MEMOS.forEach(function (m) {
        var v = r[m[0]] ? r[m[0]].value : '';
        if (v) body.appendChild(el('div', { style: 'margin-top:6px' }, [el('span', { class: 'eo-k', text: m[1] }), el('span', { style: 'white-space:pre-wrap', text: v })]));
      });
    }
    async function drawEdit() {
      var P = await loadForm();
      var inputs = {};
      var g = el('div', { class: 'eo-kv eo-edit' });
      BASIC.forEach(function (f) {
        if (DERIVED[f[0]]) return; // 明細から自動で入るので、ここでは入力しない
        var v = r[f[0]] ? r[f[0]].value : '';
        var inp;
        if (f[2] === 'select') {
          inp = el('select', null, [el('option', { value: '', text: '—' })]);
          optsOf(P[f[0]]).forEach(function (o) { var op = el('option', { value: o, text: o }); if (o === v) op.selected = true; inp.appendChild(op); });
        } else inp = el('input', { type: f[2], value: v || '' });
        inputs[f[0]] = inp;
        if (f[0] === 'エリア') attachArea(inp);
        g.appendChild(el('label', null, [el('span', { class: 'eo-k', text: f[1] }), inp]));
      });
      CHECKS.forEach(function (c) {
        var cb = el('input', { type: 'checkbox' });
        cb.checked = r[c[0]] && (r[c[0]].value || []).length > 0;
        inputs[c[0]] = cb;
        g.appendChild(el('label', null, [el('span', { class: 'eo-k', text: c[1] }), el('span', null, [cb, ' 済'])]));
      });
      body.appendChild(g);
      // 明細
      var rows = (r.案件明細.value || []).map(function (row) { return { id: row.id, value: row.value }; });
      // 2026-11-17 発注単価を上段（明細）にも出し、下段の発注（発注管理）と必ずそろえる
      var pendOrd = {}, AN0 = null;
      try { AN0 = analyze(r); } catch (e) { console.error(e); }
      function ordOf(row, slot) {
        if (!AN0 || !row.id) return null;
        var x = AN0.lk.rows.filter(function (q) { return q.row.id === row.id; })[0];
        return x ? (slot === 'print' ? x.print : x.main) : null;
      }
      // 2026-11-18 お値引き・クーポン利用の明細の完了日（必須）の初期値：ほかの明細のいちばん遅い完了日 → 案件終了日 → 今日（完了月＝計上月のため、案件の完了に合わせる）
      function noOrdDone() {
        var d = '';
        rows.forEach(function (o) { var k2 = o.value.作業区分 && o.value.作業区分.value, e = o.value.完了日 && o.value.完了日.value; if (!NO_ORDER[k2] && e && e > d) d = e; });
        return d || (r.project_end_date && r.project_end_date.value) || ymd(today());
      }
      var t = el('div', { class: 'eo-rows' });
      var sub = P.案件明細.fields;
      var FQ = await loadFreq();
      // ---------- 2026-11-26 明細の入力中に、その行の「指示書／入稿データ」「発注先の変更」「発注メール」をその場で扱う（加藤さん指定：保存後に下段で操作する2段階をなくす） ----------
      var PANEL_API = {};      // saveNow / isDirty / flush を後で入れる（保存処理の定義後）
      var panelHosts = {};     // 明細行 → 行内パネルの置き場
      function orderPanel(row, i) {
        var host = el('div', { class: 'eo-vnreg eo-inline-ord', style: 'grid-column:span 3;margin-top:8px;border-top:1px dashed #bbb;padding-top:6px' });
        panelHosts[i] = { host: host, row: row };
        // 保存前の操作をブロック：未保存の入力があるときは先に保存してから押し直してもらう
        host.addEventListener('click', function (ev) {
          if (ev.target.closest && ev.target.closest('.eo-inline-ord-ok')) return; // 自分で保存してから動くボタン
          if (!ev.target.closest || !ev.target.closest('button, a, input, .eo-cand')) return;
          if (PANEL_API.isDirty && PANEL_API.isDirty()) { ev.stopPropagation(); ev.preventDefault(); PANEL_API.flush(); toast('入力内容を保存しています。保存が終わってから、もう一度押してください'); }
        }, true);
        fillPanel(host, row, i);
        return host;
      }
      function refreshPanels() {
        Object.keys(panelHosts).forEach(function (i) { var h = panelHosts[i]; if (h.host && document.body.contains(h.host)) fillPanel(h.host, h.row, Number(i)); });
      }
      function fillPanel(host, row, i) {
        host.innerHTML = '';
        var k = row.value.作業区分 ? row.value.作業区分.value : '';
        if (!k || NO_ORDER[k]) return;
        var title = el('div', { style: 'font-weight:bold;color:#0a3f7c;margin-bottom:4px', text: '▼ この明細の指示書・発注メール' });
        host.appendChild(title);
        if (!row.id) { host.appendChild(el('div', { class: 'eo-note', text: '自動保存されると（数秒後）、ここに指示書の添付と発注メールの操作が出ます' })); return; }
        var A = null, x = null;
        try { A = analyze(r); x = A.lk.rows.filter(function (q) { return String(q.row.id) === String(row.id); })[0]; } catch (e) { console.error(e); }
        if (!x) { host.appendChild(el('div', { class: 'eo-note', text: '（保存後に表示されます）' })); return; }
        // ① 指示書／入稿データ（下段と同じ部品を使う）
        var tbl = el('table', { class: 'eo-t eo-ord', style: 'width:auto;margin:0' });
        tbl.appendChild(el('tr', null, [el('th', { text: '指示書／入稿データ' })]));
        tbl.appendChild(el('tr', null, [shijiCell(r, x, root, 1)]));
        host.appendChild(tbl);
        // ② 発注先・発注メール（POS＋印刷は配布と印刷の2つ）
        rowSlots(x).forEach(function (q) {
          var o = q.order, v = x.row.value, fk = q.fk, slotArg = q.sl;
          var line = el('div', { style: 'display:flex;align-items:center;gap:8px;margin-top:6px;flex-wrap:wrap' });
          line.appendChild(el('span', { class: 'eo-k', style: 'width:auto;min-width:0;flex:none;font-weight:bold;color:#111', text: '発注' + (q.label ? '（' + q.label + '）' : '') }));
          if (o) {
            line.appendChild(el('span', { style: 'font-weight:bold', text: o.company }));
            line.appendChild(el('button', { type: 'button', class: 'eo-btn', text: '変更', title: '発注先を変更します（発注メールは自動で再送しません）', onclick: function () { changeVendor(o, q.sl === 'print' || x.kind === '印刷', r, x.row, root, q); } }));
            line.appendChild(el('a', { href: '/k/' + CONF.ORDER_APP + '/show#record=' + o.id, target: '_blank', class: 'eo-note', text: '発注No.' + o.id + '　' + num(o.qty) + '部 @' + o.price }));
            line.appendChild(orderMailCell(o, root));
            if (!(o.sent === 'skip' || NOMAIL[o.company])) line.appendChild(el('button', { type: 'button', class: 'eo-btn eo-contact', text: '✉ 連絡', title: 'この発注先に、発注メール以外の連絡を送ります', onclick: function () { openContact('vendor', o, root); } }));
          } else {
            var selC = q.company;
            if (!selC) { line.appendChild(el('span', { class: 'eo-note', text: '上の「協力会社」を選ぶと、ここから発注メールを送れます' })); }
            else if (!fk) { line.appendChild(el('span', { class: 'eo-note', text: selC + '（この作業区分は発注データを作りません）' })); }
            else {
              var lack = slotLack(r, x, q);
              line.appendChild(el('span', { style: 'font-weight:bold', text: selC + (q.qty ? '　' + num(q.qty) + '部' : '') + (q.price !== '' ? ' @' + q.price : '') }));
              if (lack.length) line.appendChild(el('span', { class: 'eo-red', style: 'font-size:12px', text: lack.join('・') + 'が未入力です（入力すると送れます）' }));
              var go = el('button', { type: 'button', class: 'eo-btn pri eo-inline-ord-ok', style: 'background:#d63031 !important;border-color:#d63031 !important;color:#fff !important', text: '保存して発注メールを送る', title: '入力内容を保存し、発注データ（発注管理）を作って、そのまま発注メールの画面を開きます' });
              go.onclick = async function () {
                go.disabled = true; go.textContent = '保存しています…';
                try {
                  await PANEL_API.saveNow();
                  await autoOrders(r.$id.value);
                  var cid = r.$id.value;
                  await refreshOne(root, cid); // 一覧側を読み直す（編集中の状態はそのまま）
                  var r2 = CACHE.cases.filter(function (c) { return String(c.$id.value) === String(cid); })[0];
                  var lst = []; (CACHE.orders[cid] || []).forEach(function (q2) { lst = lst.concat(normOrders(q2)); });
                  var x2 = r2 ? linkRows(r2, lst).rows.filter(function (q2) { return String(q2.row.id) === String(row.id); })[0] : null;
                  var s2 = x2 ? rowSlots(x2).filter(function (q2) { return q2.sl === slotArg; })[0] : null;
                  var o2 = s2 ? s2.order : null;
                  if (!o2) { toast('発注データを作れませんでした。部数・発注単価・配布エリアを確認してください'); return; }
                  if (NOMAIL[o2.company]) { toast('発注No.' + o2.id + ' を作りました（' + o2.company + ' は発注メールを送らない発注先です）'); return; }
                  openOrderMail(o2, root);
                } catch (e) { console.error(e); window.alert('発注メールの準備ができませんでした：' + ((e && e.message) || e)); go.disabled = false; go.textContent = '保存して発注メールを送る'; }
              };
              if (!lack.length) line.appendChild(go);
              var skipB = el('button', { type: 'button', class: 'eo-btn', style: 'font-size:12px;padding:2px 10px', text: '送信しない', title: '発注メールは送らない（電話・別連絡で済ませる）として記録します', onclick: function () { setRowMailSkip(r, x.row, slotArg, true, root); } });
              if (rowMailSkipped(x.row, slotArg)) line.appendChild(el('span', { class: 'eo-note', text: '発注メールなし（送信しない）' })); else line.appendChild(skipB);
            }
          }
          host.appendChild(line);
        });
      }
      var INPCOLS = ROWCOLS.filter(function (c) { return c[2] !== 'select' && c[2] !== 'hidden'; });
      // よく使う順に並べたタブ（上位だけ表示し、残りは「ほか」で開く）
      function chipLine(label, order, cur, onPick, openAll) {
        var line = el('div', { class: 'eo-chipline' }, [el('span', { class: 'eo-k', text: label })]);
        var TOP = 6;
        var shown = openAll ? order : order.slice(0, TOP);
        if (cur && shown.indexOf(cur) < 0) shown = shown.concat([cur]);
        shown.forEach(function (o) {
          line.appendChild(el('button', { type: 'button', class: 'eo-chip' + (o === cur ? ' on' : ''), text: o, onclick: function () { onPick(o === cur ? '' : o); } }));
        });
        if (!openAll && order.length > TOP) {
          line.appendChild(el('button', { type: 'button', class: 'eo-chip more', text: 'ほか ' + (order.length - TOP) + '件 ▾', onclick: function () {
            line.parentNode.replaceChild(chipLine(label, order, cur, onPick, true), line);
          } }));
        }
        return line;
      }
      function drawRows() {
        t.innerHTML = ''; panelHosts = {};
        rows.forEach(function (row, i) {
          var card = el('div', { class: 'eo-rowcard' });
          var val = function (c) { return row.value[c] ? (row.value[c].value || '') : ''; };
          // 企画名は「手入力で固定」した行以外、常に内容から自動で作る
          if (row.auto === undefined) row.auto = !nameLocked(row, r);
          var nameInp = null, nameLbl = null;
          function setVal(code, v) {
            row.value[code] = { type: sub[code].type, value: v };
            if (code !== '企画名' && row.auto) {
              var nv = autoKikaku(row.value, r);
              row.value.企画名 = { type: 'SINGLE_LINE_TEXT', value: nv };
              if (nameInp) nameInp.value = nv;
            }
          }
          card.appendChild(el('div', { class: 'eo-rowhead' }, [
            el('span', null, [el('b', { style: 'color:' + ncol(i), text: nchar(i) + ' 明細 ' + (i + 1) }), el('span', { class: 'eo-rowsum', text: [val('作業区分'), val('仕様_1')].filter(Boolean).join(' ／ ') || '作業区分を選んでください' })]),
            el('button', { type: 'button', class: 'eo-btn', text: '削除', onclick: async function () {
              if (!confirm('この明細行を削除しますか？（すぐに自動保存されます）')) return;
              var cn = val('作業区分') === COUPON_KIND ? val('クーポン番号') : '';
              if (cn) { try { await couponRelease(cn, r); } catch (e) { window.alert('クーポンを「未使用」に戻せなかったため、削除を中止しました：' + ((e && e.message) || e)); return; } }
              rows.splice(i, 1); touched = true; drawRows(); autoSoon();
            } })
          ]));
          var k = val('作業区分');
          var op = optParse(val('詳細オプション'));
          var setOp = function () { setVal('詳細オプション', optStr(op)); };
          card.appendChild(chipLine('作業区分', FQ.kinds(Object.keys(TAXO)), k, function (v) {
            if (k === COUPON_KIND && v !== k && val('クーポン番号')) { window.alert('クーポンが適用済みです。先に「適用を取り消す」を押してから、作業区分を変えてください。'); return; }
            if (v !== k) { setVal('仕様_1', ''); op = {}; setOp(); }
            if (NO_ORDER[v] && !ordOf(row, 'main') && !ordOf(row, 'print')) VENDOR_FIELDS.forEach(function (c) { if (sub[c] && row.value[c] && row.value[c].value) row.value[c] = { type: sub[c].type, value: '' }; });
            if (NO_ORDER[v] && sub.完了日 && !val('完了日')) row.value.完了日 = { type: sub.完了日.type, value: noOrdDone() };
            setVal('作業区分', v); drawRows();
          }, true));
          var tx = TAXO[k];
          // 作業区分ごとに「発注先が1社か2社か」を表示（加藤さん指定 2026-11-17）
          (function () {
            var cl = card.querySelector('.eo-chipline'); if (!cl) return;
            Array.prototype.forEach.call(cl.querySelectorAll('.eo-chip'), function (b) {
              var two = !!(TAXO[b.textContent] && TAXO[b.textContent].print);
              b.appendChild(el('span', { class: 'eo-vn' + (two ? ' two' : ''), text: NO_ORDER[b.textContent] ? '発注なし' : (two ? '発注先2' : '発注先1') }));
            });
            card.appendChild(el('div', { class: 'eo-note eo-vnlegend', style: 'margin:2px 0 4px 80px' }, [
              el('span', { class: 'eo-vn', text: '発注先1' }), ' ＝ 発注は1社　　',
              el('span', { class: 'eo-vn two', text: '発注先2' }), ' ＝ 発注は2社（ポスティング会社＋印刷会社）'
            ]));
          })();
          if (tx) {
            if (tx.note) card.appendChild(el('div', { class: 'eo-note', style: 'margin:2px 0 4px 80px', text: '※' + tx.note }));
            if (tx.specs.length) card.appendChild(chipLine(tx.label || '仕様', FQ.specs(k, tx.specs), val('仕様_1'), function (v) { setVal('仕様_1', v); drawRows(); }, true));
            if (tx.free && val('仕様_1')) {
              var fi = el('input', { type: 'text', value: op.内容 || '', placeholder: '内容を入力（企画名の（ ）に入ります）', style: 'flex:1;min-width:200px;border:1px solid #ccc;border-radius:4px;padding:4px 6px' });
              fi.addEventListener('change', function () { op.内容 = fi.value.trim(); setOp(); });
              card.appendChild(el('div', { class: 'eo-chipline' }, [el('span', { class: 'eo-k', text: '内容' }), fi]));
            }
            if (tx.print) card.appendChild(chipLine('印刷', PRINT_SPECS, op.印刷 || '', function (v) { op.印刷 = v; setOp(); drawRows(); }, true));
            if (tx.specFree && val('仕様_1') === 'その他') {
              var sf = el('input', { type: 'text', value: op.内容 || '', placeholder: '仕様を入力（企画名の（ ）に入ります）', style: 'flex:1;min-width:200px;border:1px solid #ccc;border-radius:4px;padding:4px 6px' });
              sf.addEventListener('change', function () { op.内容 = sf.value.trim(); setOp(); });
              card.appendChild(el('div', { class: 'eo-chipline' }, [el('span', { class: 'eo-k', text: '仕様の内容' }), sf]));
            }
            if (tx.size) {
              var sizes = tx.sizes || SIZES;
              var curSize = val('サイズ');
              var isOther = tx.sizeFree && (row.sizeOther || (curSize && sizes.indexOf(curSize) < 0));
              card.appendChild(chipLine('サイズ', tx.sizeFree ? sizes.concat(['その他']) : sizes, isOther ? 'その他' : curSize, function (v) {
                if (v === 'その他') { row.sizeOther = true; setVal('サイズ', ''); }
                else { row.sizeOther = false; setVal('サイズ', v); }
                if (FOLD_SIZES.indexOf(v) < 0) { delete op.折加工; setOp(); }
                drawRows();
              }, true));
              if (isOther) {
                var zi = el('input', { type: 'text', value: curSize, placeholder: 'サイズを入力（例：A4変形、DM封筒）', style: 'flex:1;min-width:200px;border:1px solid #ccc;border-radius:4px;padding:4px 6px' });
                zi.addEventListener('change', function () { setVal('サイズ', zi.value.trim()); });
                card.appendChild(el('div', { class: 'eo-chipline' }, [el('span', { class: 'eo-k', text: 'サイズ入力' }), zi]));
              }
            }
            if (tx.fold && FOLD_SIZES.indexOf(val('サイズ')) >= 0) card.appendChild(chipLine('折加工', ['あり', 'なし'], op.折加工 || '', function (v) { op.折加工 = v; setOp(); drawRows(); }, true));
          }
          if (k === COUPON_KIND) (function () {
            var cmsg = el('span', { class: 'eo-note', style: 'margin-left:8px' });
            if (!sub.クーポン番号) { card.appendChild(el('div', { class: 'eo-red', text: 'フォームの明細に「クーポン番号」欄がないため、クーポンを使えません。' })); return; }
            var cno = val('クーポン番号');
            if (cno) {
              card.appendChild(el('div', { class: 'eo-chipline' }, [el('span', { class: 'eo-k', text: 'クーポン' }),
                el('b', { text: '適用済：' + cno + '　' + yen(Number(val('単価')) * (Number(val('数量')) || 1)) + '（税別）　' }),
                el('button', { type: 'button', class: 'eo-btn', text: '適用を取り消す', onclick: async function () {
                  if (!confirm('クーポン ' + cno + ' の適用を取り消して「未使用」に戻しますか？')) return;
                  try { await couponRelease(cno, r); setVal('クーポン番号', ''); setVal('単価', ''); touched = true; drawRows(); autoSoon(); }
                  catch (e) { console.error(e); window.alert('取り消せませんでした：' + ((e && e.message) || e)); }
                } }), cmsg]));
              return;
            }
            var cin2 = el('input', { type: 'text', placeholder: 'クーポン番号（例：CP261118-7KQ4）', style: 'width:230px;flex:none;border:1px solid #ccc;border-radius:4px;padding:4px 6px' });
            var cbtn = el('button', { type: 'button', class: 'eo-btn pri', text: 'クーポンを適用', onclick: async function () {
              var no = cin2.value.trim().toUpperCase();
              cmsg.className = 'eo-red';
              if (!no) { cmsg.textContent = 'クーポン番号を入れてください'; return; }
              if (rows.some(function (o) { return o !== row && o.value.クーポン番号 && o.value.クーポン番号.value === no; })) { cmsg.textContent = 'このクーポンは、この案件のほかの明細ですでに使っています'; return; }
              cbtn.disabled = true; cmsg.className = 'eo-note'; cmsg.textContent = '確認しています…';
              try {
                var c = await couponFind(no), er = couponCheck(c, r);
                if (er) { cmsg.className = 'eo-red'; cmsg.textContent = er; cbtn.disabled = false; return; }
                if (c[CF.status].value !== '利用済') await couponUse(c, r);
                setVal('数量', '1'); setVal('単位', '式'); setVal('単価', String(-Math.abs(Number(c[CF.amount].value))));
                if (sub.消費税) setVal('消費税', '10%');
                setVal('クーポン番号', no);
                if (!val('完了日')) setVal('完了日', noOrdDone());
                touched = true; drawRows(); autoSoon();
              } catch (e) { console.error(e); cmsg.className = 'eo-red'; cmsg.textContent = '確認できませんでした：' + ((e && e.message) || e); cbtn.disabled = false; }
            } });
            cin2.addEventListener('keydown', function (ev) { if (ev.key === 'Enter') { ev.preventDefault(); cbtn.click(); } });
            card.appendChild(el('div', { class: 'eo-chipline' }, [el('span', { class: 'eo-k', text: 'クーポン番号' }), cin2, cbtn, cmsg]));
            // 2026-11-18 このお客様の未使用クーポンを並べる：1枚ずつでも、まとめて全部でも使える（明細は1クーポン1行で増える）
            var hold = el('div', { class: 'eo-chipline', style: 'flex-wrap:wrap' }, [el('span', { class: 'eo-k', text: '保有クーポン' }), el('span', { class: 'eo-note', text: '確認しています…' })]);
            card.appendChild(hold);
            var fillRow = function (rw, c) {
              var S = function (code, v) { if (sub[code]) rw.value[code] = { type: sub[code].type, value: v }; };
              S('作業区分', COUPON_KIND); S('仕様_1', ''); S('数量', '1'); S('単位', '式'); S('単価', String(-Math.abs(Number(c[CF.amount].value)))); S('消費税', '10%'); S('クーポン番号', c[CF.no].value); if (!(rw.value.完了日 && rw.value.完了日.value)) S('完了日', noOrdDone());
              rw.auto = true; S('企画名', autoKikaku(rw.value, r));
            };
            var useMany = async function (list) {
              Array.prototype.forEach.call(hold.querySelectorAll('button'), function (b) { b.disabled = true; });
              cbtn.disabled = true;
              var done = 0;
              try {
                for (var ci = 0; ci < list.length; ci++) {
                  var c = await couponFind(list[ci][CF.no].value), er = couponCheck(c, r); // 押す直前の状態をもう一度確かめる
                  if (er) throw new Error(list[ci][CF.no].value + '：' + er);
                  if (c[CF.status].value !== '利用済') await couponUse(c, r);
                  var target = row;
                  if (done > 0) { var nv = {}; ROWCOLS.forEach(function (rc2) { nv[rc2[0]] = { type: sub[rc2[0]].type, value: '' }; }); target = { value: nv, auto: true }; rows.splice(rows.indexOf(row) + done, 0, target); }
                  fillRow(target, c); done++;
                }
              } catch (e) { console.error(e); window.alert((done ? done + '枚は適用しました。残りは適用できませんでした：' : 'クーポンを適用できませんでした：') + ((e && e.message) || e)); }
              if (done) { touched = true; autoSoon(); }
              drawRows();
            };
            (function () {
              var pid = r.partner_id ? r.partner_id.value : '';
              if (!pid) { hold.lastChild.textContent = '取引先（顧客）が入っていないため、確認できません'; return; }
              api('/k/v1/records', 'GET', { app: COUPON_APP, query: CF.cust + ' = "' + pid + '" and ' + CF.status + ' in ("未使用") and ' + CF.expire + ' >= "' + ymd(today()) + '" order by ' + CF.expire + ' asc limit 100' }).then(function (res) {
                var inUse = {}; rows.forEach(function (o) { var n = o.value.クーポン番号 && o.value.クーポン番号.value; if (n) inUse[n] = true; });
                var list = res.records.filter(function (c) { return !inUse[c[CF.no].value] && Number(c[CF.amount].value) > 0; });
                hold.removeChild(hold.lastChild);
                if (!list.length) { hold.appendChild(el('span', { class: 'eo-note', text: 'このお客様の未使用クーポンはありません' })); return; }
                list.forEach(function (c) {
                  hold.appendChild(el('button', { type: 'button', class: 'eo-chip', title: 'このクーポンを、この明細に適用します', text: c[CF.no].value + '　' + yen(c[CF.amount].value) + '（' + c[CF.expire].value + 'まで）', onclick: function () { useMany([c]); } }));
                });
                if (list.length > 1) {
                  var sum = list.reduce(function (t, c) { return t + Number(c[CF.amount].value); }, 0);
                  hold.appendChild(el('button', { type: 'button', class: 'eo-btn pri', style: 'margin-left:6px', title: '未使用のクーポンをすべて適用します（クーポン1枚につき明細が1行できます）', text: 'すべて使う（' + list.length + '枚・計 ' + yen(sum) + '）', onclick: function () { if (confirm(list.length + '枚のクーポン（計 ' + yen(sum) + '・税別）をすべてこの案件に適用しますか？')) useMany(list); } }));
                }
              }).catch(function (e) { console.error(e); hold.lastChild.textContent = '保有クーポンを確認できませんでした'; });
            })();
          })();
          var grid = el('div', { class: 'eo-rowgrid' });
          INPCOLS.forEach(function (c) {
            var inp = el('input', { type: c[2], value: val(c[0]) });
            if (c[0] === 'エリア_0') attachArea(inp);
            if (c[0] === '企画名') {
              nameInp = inp;
              inp.placeholder = '作業区分を選ぶと自動で入ります';
              inp.addEventListener('input', function () {
                if (inp.value === '') { row.auto = true; op.企画名 = '自動'; } else { row.auto = false; op.企画名 = '手入力'; }
                setOp();
                if (nameLbl) nameLbl.textContent = row.auto ? '企画名（自動）' : '企画名（手入力で固定・空にすると自動に戻る）';
              });
            }
            inp.addEventListener('change', function () { setVal(c[0], inp.value); });
            var lbl = el('span', { class: 'eo-k', text: c[0] === '企画名' ? (row.auto ? '企画名（自動）' : '企画名（手入力で固定・空にすると自動に戻る）') : c[1] });
            if (c[0] === '企画名') nameLbl = lbl;
            grid.appendChild(el('label', { class: c[0] === '企画名' ? 'wide' : '' }, [lbl, inp]));
          });
          var vendorBtn = el('button', { class: 'eo-btn', text: '＋ 協力会社を選定・登録', onclick: function () {
            if (vendorBtn.disabled) return;
            var orig = vendorBtn.textContent;
            vendorBtn.disabled = true;
            vendorBtn.textContent = '読み込み中...';
            Promise.resolve(openVendorPick(k, val, setVal, drawRows, function () { return PANEL_API.saveNow(); })).catch(function (e) { console.error(e); alert('候補の読み込みに失敗しました。もう一度お試しください。'); }).then(function () {
            vendorBtn.disabled = false;
            vendorBtn.textContent = orig;
          });
        } });
        var vn = el('div', { class: 'eo-vnreg', style: 'grid-column:span 3' }, [vendorBtn, el('span', { style: 'margin-left:10px;color:#111;font-weight:bold;font-size:15px', text: /^POS.印刷$/.test(k) ? '' : vendorPickText(k, val) })]);
          var noOrd = !!NO_ORDER[k] && !ordOf(row, 'main') && !ordOf(row, 'print');
          if (noOrd) vn = el('div', { class: 'eo-vnreg', style: 'grid-column:span 3' }, [el('span', { class: 'eo-note', style: 'font-weight:bold', text: '発注不要（' + k + '）　発注先・発注単価は登録しません' })]);
          (noOrd ? [] : /^POS.印刷$/.test(k) ? [['発注単価', '配布の発注単価', 'main'], ['印刷原価', '印刷の発注単価', 'print']] : [['発注単価', '発注単価（原価）', 'main']]).forEach(function (ps) {
            if (!sub[ps[0]]) return;
            var o = ordOf(row, ps[2]);
            var has = !!o && o.price !== null && o.price !== undefined && o.price !== '';
            // 発注済みなら発注（発注管理）の単価が正。明細側がずれていたらそろえる
            if (has && String(val(ps[0])) !== String(o.price)) row.value[ps[0]] = { type: 'NUMBER', value: String(o.price) };
            var pin = el('input', { type: 'number', step: '0.01', style: 'width:90px', value: has ? o.price : val(ps[0]) });
            pin.addEventListener('change', function () {
              if (o && pin.value === '') { pin.value = has ? o.price : ''; return; } // 発注済みの単価は空にしない
              setVal(ps[0], pin.value);
              if (o) { o.price = pin.value; has = true; pendOrd[o.id + '/' + o.pf] = { id: o.id, pf: o.pf, value: pin.value }; }
            });
            // 2026-11-18 POS＋印刷：配布の会社と印刷の会社を、それぞれこの場で自由に選べる
            var twoV = /^POS.印刷$/.test(k), kids = [];
            if (twoV) {
              var cf = ps[2] === 'print' ? '印刷発注先' : '発注先', ck = ps[2] === 'print' ? '印刷' : 'ポスティング';
              kids.push(el('span', { class: 'eo-k', style: 'white-space:nowrap;width:auto;min-width:0;flex:none;font-weight:bold;color:#111', text: ps[2] === 'print' ? '印刷会社' : '配布会社' }));
              if (o) {
                kids.push(el('span', { style: 'font-weight:bold;color:#111;font-size:14px;width:220px;flex:none;overflow:hidden;text-overflow:ellipsis;white-space:nowrap', title: (o.company || '') + '（発注済みです。発注先を変えるときは、下の発注の行の「変更」を使ってください）', text: o.company || '' }));
              } else {
                var dlId = 'eo-vc-' + i + '-' + ps[2];
                var dl = el('datalist', { id: dlId });
                var cin = el('input', { type: 'text', placeholder: '会社名を入力して候補から選ぶ', style: 'width:220px;flex:none', value: val(cf) });
                cin.setAttribute('list', dlId);
                loadMaster().then(function () {
                  var hit = [], rest = [];
                  (MASTER || []).forEach(function (m) { var nm = m.会社名 && m.会社名.value; if (!nm) return; var g = (m.業種 && m.業種.value) || ''; (g.indexOf(ck) >= 0 ? hit : rest).push(nm); });
                  hit.concat(rest).forEach(function (n) { dl.appendChild(el('option', { value: n })); });
                }).catch(function (e) { console.error(e); });
                cin.addEventListener('change', function () {
                  var nv = cin.value.trim();
                  var names = (MASTER || []).map(function (m) { return m.会社名 ? m.会社名.value : ''; });
                  if (nv && MASTER && names.indexOf(nv) < 0) { window.alert('「' + nv + '」は発注先マスタにありません。候補から選ぶか、「＋ 協力会社を選定・登録」から登録してください。'); cin.value = val(cf); return; }
                  setVal(cf, nv);
                });
                kids.push(cin); kids.push(dl);
              }
            }
            kids.push(el('span', { class: 'eo-k', style: 'white-space:nowrap;width:auto;min-width:0;flex:none', text: twoV ? '単価' : ps[1] }));
            kids.push('@'); kids.push(pin);
            kids.push(el('span', { class: 'eo-note', style: 'white-space:nowrap', title: o ? 'ここを直すと、発注（発注管理）の単価も同じ値に変わります' : '「発注メールを送る」で発注を作るときの単価になります', text: o ? '発注No.' + o.id + ' と連動' : '発注時の単価になります' }));
            vn.appendChild(el('div', { style: 'display:flex;align-items:center;gap:6px;margin-top:6px;flex-wrap:nowrap;white-space:nowrap' }, kids));
          });
          // 2026-11-26 振り分け発注（1受注→複数社）加藤さん指定：会社・数量・単価をそれぞれ入力。発注済みの振分は発注管理と連動
          if (!noOrd && !/^POS.印刷$/.test(k)) (function () {
            var sp = splitsOf(row.value);
            var box = el('div', { style: 'margin-top:6px' });
            var ordS = function (n) { if (!AN0 || !row.id) return null; var x = AN0.lk.rows.filter(function (q) { return q.row.id === row.id; })[0]; var q2 = x && x.splits ? x.splits[n] : null; return q2 ? q2.order : null; };
            if (!sp.length) {
              box.appendChild(el('button', { type: 'button', class: 'eo-btn', style: 'font-size:12px', text: '複数社に分けて発注する（振り分け）', title: '1つの受注を、複数の会社に数量を分けて発注します（例：綜合印刷 80万部＋プリントパック 8万部）', onclick: function () {
                op.振分 = splitsStr([{ company: val('発注先'), qty: val('数量'), price: val('発注単価') }, { company: '', qty: '', price: '' }]); setOp(); touched = true; dirty = true; drawRows(); autoSoon();
              } }));
            } else {
              Array.prototype.forEach.call(vn.children, function (c) { c.style.display = 'none'; }); // 1社用の欄は隠す
              box.appendChild(el('div', { style: 'font-weight:bold;color:#0a3f7c' }, ['振り分け発注　', el('span', { class: 'eo-note', text: '受注 ' + (num(val('数量')) || '—') + (val('単位') || '部') + ' を複数社に分けて発注します' })]));
              var dlId = 'eo-split-dl-' + i, dl = el('datalist', { id: dlId });
              loadMaster().then(function () { (MASTER || []).forEach(function (m) { var nm = m.会社名 && m.会社名.value; if (nm) dl.appendChild(el('option', { value: nm })); }); }).catch(function (e) { console.error(e); });
              box.appendChild(dl);
              var commit = function () {
                op.振分 = splitsStr(sp); setOp();
                if (sp[0]) { if (sp[0].company) row.value.発注先 = { type: 'SINGLE_LINE_TEXT', value: sp[0].company }; row.value.発注単価 = { type: 'NUMBER', value: sp[0].price }; } // 互換：明細の発注先・発注単価は1件目
              };
              var totEl = el('div', { style: 'margin-top:4px;font-size:12px' });
              var drawTotal = function () { var tot = sp.reduce(function (t2, q) { return t2 + (Number(q.qty) || 0); }, 0), qn = Number(val('数量')) || 0; totEl.className = tot === qn ? 'eo-note' : 'eo-red'; totEl.textContent = '振り分け合計 ' + num(tot) + ' ／ 受注数量 ' + num(qn) + (tot === qn ? '　✓ 一致' : '　⚠ 受注数量と一致していません'); };
              var tbl = el('table', { class: 'eo-t', style: 'width:auto;margin-top:4px' });
              tbl.appendChild(el('tr', null, ['振分', '発注先（会社）', '数量', '発注単価', '発注', ''].map(function (h) { return el('th', { text: h }); })));
              sp.forEach(function (q, n) {
                var o = ordS(n);
                var ci = el('input', { type: 'text', value: q.company, placeholder: '会社名を入力して候補から選ぶ', style: 'width:220px' }); ci.setAttribute('list', dlId);
                ci.addEventListener('change', function () {
                  var nv = ci.value.trim(), names = (MASTER || []).map(function (m) { return m.会社名 ? m.会社名.value : ''; });
                  if (nv && MASTER && names.indexOf(nv) < 0) { window.alert('「' + nv + '」は発注先マスタにありません。候補から選ぶか、「＋ 協力会社を選定・登録」から登録してください。'); ci.value = q.company; return; }
                  q.company = nv; commit();
                  if (o && nv) pendOrd[o.id + '/発注先名'] = { id: o.id, pf: '発注先名', value: nv }; // 発注済みなら発注管理の発注先も変える
                });
                var qi = el('input', { type: 'number', value: q.qty, style: 'width:100px' });
                qi.addEventListener('change', function () { q.qty = qi.value; commit(); if (o) pendOrd[o.id + '/発注数量1'] = { id: o.id, pf: '発注数量1', value: qi.value }; drawTotal(); });
                var pi = el('input', { type: 'number', step: '0.01', value: q.price, style: 'width:80px' });
                pi.addEventListener('change', function () { q.price = pi.value; commit(); if (o) pendOrd[o.id + '/発注単価1'] = { id: o.id, pf: '発注単価1', value: pi.value }; });
                var del = el('button', { type: 'button', class: 'eo-btn', text: '削除', onclick: function () {
                  if (o && !confirm('この振分には発注No.' + o.id + ' があります。振分を消しても発注データは残ります（不要なら発注管理で取り消してください）。消しますか？')) return;
                  sp.splice(n, 1); commit(); touched = true; dirty = true; drawRows(); autoSoon();
                } });
                tbl.appendChild(el('tr', null, [el('td', { style: 'font-weight:bold', text: String(n + 1) }), el('td', null, [ci]), el('td', null, [qi]), el('td', null, ['@ ', pi]), el('td', { class: o ? 'eo-note' : 'eo-red', text: o ? '発注No.' + o.id + ' と連動' : '未発注' }), el('td', null, [del])]));
              });
              box.appendChild(tbl);
              drawTotal(); box.appendChild(totEl);
              box.appendChild(el('div', { style: 'margin-top:4px;display:flex;gap:6px;flex-wrap:wrap' }, [
                el('button', { type: 'button', class: 'eo-btn', text: '＋ 振分先を追加', onclick: function () { sp.push({ company: '', qty: '', price: '' }); commit(); drawRows(); } }),
                el('button', { type: 'button', class: 'eo-btn', text: '振り分けをやめる（1社に戻す）', onclick: function () {
                  if (sp.some(function (q, n) { return ordS(n); }) && !confirm('発注済みの振分があります。発注データは残ります。1社に戻しますか？')) return;
                  delete op.振分; setOp(); touched = true; dirty = true; drawRows(); autoSoon();
                } })
              ]));
              box.appendChild(el('div', { class: 'eo-note', text: '※ 保存すると、各振分の「発注メールを送る」が下の「この明細の指示書・発注メール」に出ます。発注済みの振分で会社・数量・単価を変えると、発注管理の発注も同じ内容に変わります（発注メールは自動では再送されません）' }));
            }
            vn.appendChild(box);
          })();
          grid.appendChild(vn);
          if (!noOrd) grid.appendChild(orderPanel(row, i)); // 2026-11-26 行内の指示書・発注メール
        card.appendChild(grid);
          t.appendChild(card);
        });
      }
      // 2026-11-17 入力補助：MF見積書URL・見積管理URL・メールや見積の文章から明細を自動入力（保存するまで確定しない）
      body.appendChild(assistBox(function (list, mode) {
        var blank = rows.every(function (rw) { return !(rw.value.作業区分 && rw.value.作業区分.value) && !(rw.value.数量 && rw.value.数量.value); });
        if (mode === 'replace' || blank) rows.length = 0;
        list.forEach(function (o) {
          var v = {}; ROWCOLS.forEach(function (c) { v[c[0]] = { type: sub[c[0]].type, value: '' }; });
          Object.keys(o).forEach(function (k) { if (sub[k] && o[k] !== '' && o[k] != null) v[k] = { type: sub[k].type, value: o[k] }; });
          if (sub.消費税 && !(v.消費税 && v.消費税.value)) v.消費税 = { type: 'DROP_DOWN', value: '10%' };
          if (!v.単位.value) v.単位.value = '部';
          var row = { value: v };
          if (o.企画名) { row.auto = false; } else { row.auto = true; v.企画名 = { type: 'SINGLE_LINE_TEXT', value: autoKikaku(v, r) || '' }; }
          rows.push(row);
        });
        drawRows();
      }));
      drawRows();
      body.appendChild(t);
      body.appendChild(el('button', { class: 'eo-btn', style: 'margin-top:6px', text: '＋ 明細を追加', onclick: function () {
        var v = {}; ROWCOLS.forEach(function (c) { v[c[0]] = { type: sub[c[0]].type, value: '' }; });
        v.単位.value = '部';
        if (sub.消費税) { var tx = optsOf(sub.消費税).filter(function (o) { return o.indexOf('10') >= 0; })[0] || optsOf(sub.消費税)[0]; v.消費税 = { type: 'DROP_DOWN', value: tx }; }
        rows.push({ value: v }); drawRows();
      } }));
      MEMOS.forEach(function (m) {
        var ta = el('textarea', { rows: '2', style: 'width:100%;box-sizing:border-box;overflow:hidden;resize:none;line-height:1.5' });
        ta.value = r[m[0]] ? r[m[0]].value : '';
        inputs[m[0]] = ta;
        // 2026-11-18 入力した行数に合わせて、欄の高さを自動で広げる・縮める
        (function (box) {
          var fit = function () { box.style.height = 'auto'; box.style.height = (box.scrollHeight + 2) + 'px'; };
          box.addEventListener('input', fit);
          setTimeout(fit, 0); setTimeout(fit, 300);
        })(ta);
        body.appendChild(el('label', { style: 'display:block;margin-top:8px' }, [el('span', { class: 'eo-k', text: m[1] }), ta]));
      });
      var msg = el('div', { class: 'eo-red', style: 'margin-top:6px' });
      var save = el('button', { class: 'eo-btn pri', style: 'display:none', text: '閉じる', title: '入力した内容は自動で保存されています。押すと編集を終えます' }); // 2026-11-26 右下の黒い「閉じる」は出さない（上の黄色いバーの「閉じる」だけ）加藤さん指定
      var autoNote = el('span', { class: 'eo-note', style: 'align-self:center' });
      // 2026-12-08 協力会社選定などのモーダルを開いている最中は、他の仕組み（別のカスタマイズ等）からの
      // プログラム的なクリックで誤って編集パネルが閉じ、入力中の選択が失われることがあるため、
      // モーダル表示中は「閉じる」「保存せずに閉じる」を無視する（加藤さん報告の不具合対応）
      function modalOpen() { return !!document.querySelector('.eo-modal-bg'); }
      var cancel = el('button', { class: 'eo-btn', style: 'display:none', text: '保存せずに閉じる', title: '自動保存された内容はそのまま残ります。まだ保存されていない入力は破棄して閉じます', onclick: function () { if (modalOpen()) return; clearTimeout(autoTimer); editing = false; delete STATE.editing[r.$id.value]; refreshOne(root, r.$id.value); } });
      body.appendChild(msg);
      body.appendChild(el('div', { style: 'display:flex;gap:8px;justify-content:flex-end;margin-top:8px' }, [autoNote, cancel, save]));
      // 画面の上に固定される「編集中」バー（どの案件を触っているか常に見える）
      var bar = el('div', { class: 'eo-editbar' }, [
        el('span', { class: 'eo-editlbl', text: '✎ あなたはこの案件を編集中です' }),
        el('b', { text: r.project_name.value }),
        el('span', { class: 'eo-editsub', text: (r.name_partner.value || '') + '　' + r.project_number.value }),
        el('div', { style: 'margin-left:auto;display:flex;gap:8px' }, [
          el('button', { type: 'button', class: 'eo-btn', style: 'display:none', text: '保存せずに閉じる', onclick: function () { cancel.click(); } }),
          el('button', { type: 'button', class: 'eo-btn pri', text: '閉じる', onclick: function () { save.click(); } })
        ])
      ]);
      body.insertBefore(bar, body.firstChild);
      // 2026-11-17 自動保存（加藤さん指定）：入力・選択が変わると少し待って自動で保存する。「保存して閉じる」は保存して編集を終える
      var saving = false, again = false, closeAfter = false, autoTimer = null;
      // 2026-11-17 閉じるを速く：触っていなければ保存しない／保存済みと同じ内容なら送り直さない
      var touched = false, lastSig = null, didPut = false;
      // 2026-11-26 dirty＝まだ保存していない入力がある（行内の「発注・指示書」操作は、保存が終わってから行う）
      var dirty = false;
      var markTouched = function (ev) {
        if (ev.target && ev.target.closest && ev.target.closest('.eo-inline-ord')) return; // 行内の「発注・指示書」の操作は入力ではない
        if (ev.type === 'click' && ev.target && ev.target.closest && (ev.target === save || ev.target.closest('.eo-editbar'))) return;
        touched = true; dirty = true;
      };
      ['input', 'change', 'click'].forEach(function (tp) { body.addEventListener(tp, markTouched, true); });
      async function doSave(auto) {
        clearTimeout(autoTimer);
        if (!auto && rows.some(function (row) { var v = row.value; return v.作業区分 && v.作業区分.value === COUPON_KIND && !(v.クーポン番号 && v.クーポン番号.value); })) {
          msg.textContent = '「クーポン利用」の明細にクーポン番号がありません。番号を入れて「クーポンを適用」を押すか、その明細を削除してください。';
          return;
        }
        if (!auto) closeAfter = true;
        if (saving) { again = true; return; }
        saving = true; again = false;
        msg.textContent = '';
        if (closeAfter) { save.disabled = true; save.textContent = '保存しています…'; } else autoNote.textContent = '自動保存しています…';
        try {
          var rec = {};
          BASIC.forEach(function (f) { if (DERIVED[f[0]]) return; rec[f[0]] = { value: inputs[f[0]].value || (f[2] === 'date' ? null : '') }; });
          applyDerived(rec, rows.map(function (x) { return x.value; }), P);
          CHECKS.forEach(function (c) { rec[c[0]] = { value: inputs[c[0]].checked ? ['済'] : [] }; });
          MEMOS.forEach(function (m) { rec[m[0]] = { value: inputs[m[0]].value }; });
          rows.forEach(function (row) {
            var locked = nameLocked(row, r);
            var cur = row.value.企画名 ? row.value.企画名.value : '';
            if (!locked || !cur) row.value.企画名 = { type: 'SINGLE_LINE_TEXT', value: autoKikaku(row.value, r) || cur };
          });
          rec.案件明細 = { value: rows.map(function (row) {
            var v = {};
            Object.keys(sub).forEach(function (code) {
              var t2 = sub[code].type;
              if (t2 === 'CALC') return;
              var cur = row.value[code];
              if (!cur) return;
              if (t2 === 'FILE') v[code] = { value: (cur.value || []).map(function (f) { return { fileKey: f.fileKey }; }) };
              else if ((t2 === 'DATE' || t2 === 'NUMBER') && cur.value === '') v[code] = { value: null };
              else v[code] = { value: cur.value };
            });
            return row.id ? { id: row.id, value: v } : { value: v };
          }) };
          var sig = JSON.stringify(rec);
          if (touched && sig !== lastSig) {
            await api('/k/v1/record', 'PUT', { app: CASE_APP, id: r.$id.value, record: rec }); lastSig = sig; didPut = true;
            // 2026-11-26 保存した内容を一覧側の案件データ（r）にもその場で反映する：行内の「指示書」「発注メール」の操作が、古い内容で上書きしないように
            try {
              var fr = (await api('/k/v1/record', 'GET', { app: CASE_APP, id: r.$id.value })).record;
              Object.keys(fr).forEach(function (k) { r[k] = fr[k]; });
              if (fr.案件明細 && fr.案件明細.value.length === rows.length) rows.forEach(function (row, i) { if (!row.id) row.id = fr.案件明細.value[i].id; });
              refreshPanels();
            } catch (eF) { console.error(eF); }
          }
          dirty = false;
          // 発注済みの明細で単価を直したときは、発注（発注管理）の単価も同じ値にする
          var pk = Object.keys(pendOrd);
          for (var pi = 0; pi < pk.length; pi++) {
            var po = pendOrd[pk[pi]], orc = {};
            orc[po.pf] = { value: po.value };
            await api('/k/v1/record', 'PUT', { app: CONF.ORDER_APP, id: po.id, record: orc });
            if (pendOrd[pk[pi]] === po) delete pendOrd[pk[pi]];
          // 2026-11-19 発注単価を直したら、案件の原価合計（発注金額合計）も発注管理の合計で計算し直す（発注管理で保存し直さなくてよいように）
          try { await syncCost(r.$id.value); } catch (eS) { console.error(eS); }
            didPut = true;
          }
          // 2026-11-26 明細の数量・発注先を変えたら、連動する発注（発注管理）もそろえる（単価と同じ扱い）加藤さん指定
          if (didPut) { try { if (await syncRowsToOrders(r, rows, AN0)) refreshPanels(); } catch (eO) { console.error(eO); } }
          if (closeAfter && !again) { editing = false; delete STATE.editing[r.$id.value]; var madeN = didPut ? await autoOrders(r.$id.value) : 0; if (didPut || madeN) await refreshOne(root, r.$id.value); else rerender(root); return; }
          // 自動保存：新しく足した明細に行番号を付け直す（次の保存で行が作り直されないように）
          if (rows.some(function (row) { return !row.id; })) {
            var fresh = (await api('/k/v1/record', 'GET', { app: CASE_APP, id: r.$id.value })).record.案件明細.value;
            if (fresh.length === rows.length) rows.forEach(function (row, i) { row.id = fresh[i].id; });
          }
          var nd = new Date(); autoNote.textContent = '✓ 自動保存しました ' + ('0' + nd.getHours()).slice(-2) + ':' + ('0' + nd.getMinutes()).slice(-2);
          saving = false;
          if (again || closeAfter) doSave(!closeAfter);
        } catch (e) {
          STATE.jump = null; // 保存できなかったときは、ほかの場所への移動を取り消す
          console.error(e);
          var detail = e && e.errors ? Object.keys(e.errors).map(function (k) { return k.replace(/^record\./, '').replace(/\.value/g, '') + '：' + e.errors[k].messages.join(' '); }).join(' / ') : (e.message || '');
          msg.textContent = (closeAfter ? '保存できませんでした：' : '自動保存できませんでした（入力を続けると、もう一度保存します）：') + detail;
          save.disabled = false; save.textContent = '閉じる'; autoNote.textContent = '';
          if (closeAfter) cancel.style.display = '';
          saving = false; closeAfter = false;
        }
      }
      save.addEventListener('click', function () { if (modalOpen()) return; doSave(false); });
      function autoSoon() { clearTimeout(autoTimer); autoTimer = setTimeout(function () { if (editing && document.body.contains(body) && !modalOpen()) doSave(true); else if (editing && modalOpen()) autoSoon(); }, 1200); }
      body.addEventListener('change', function (ev) { if (ev.target && ev.target.closest && ev.target.closest('.eo-inline-ord')) return; autoSoon(); }); // 行内の「発注・指示書」の操作（ファイル選択など）は自動保存の対象にしない
      body.addEventListener('click', function (ev) { if (ev.target.closest && ev.target.closest('.eo-inline-ord')) return; if (ev.target.closest && ev.target.closest('.eo-chip, .eo-rowhead button')) autoSoon(); });
      // 2026-11-26 保存を今すぐ終える（行内の「発注メールを送る」などの前に使う）
      async function saveNow() {
        clearTimeout(autoTimer);
        if (saving) await new Promise(function (res) { var tm = setInterval(function () { if (!saving) { clearInterval(tm); res(); } }, 100); });
        await doSave(true);
        if (saving) await new Promise(function (res) { var tm = setInterval(function () { if (!saving) { clearInterval(tm); res(); } }, 100); });
      }
      PANEL_API.saveNow = saveNow;
      PANEL_API.isDirty = function () { return dirty || saving; };
      PANEL_API.flush = function () { clearTimeout(autoTimer); doSave(true); };
    }
    sec.addEventListener('click', function (ev) {
      if (editing) return;
      if (ev.target.closest('a,button,input,select,textarea')) return;
      try { window.getSelection().removeAllRanges(); } catch (e) { /* noop */ }
      editing = true; STATE.editing[r.$id.value] = true; draw();
      setTimeout(function () { var y = sec.getBoundingClientRect().top + window.pageYOffset - 110; window.scrollTo({ top: y, behavior: 'smooth' }); }, 50);
    });
    draw();
    return sec;
  }

  // 明細（受注）の行をまとめて保存する（変えたい行だけ mutate で手を入れる）
  async function putRows(r, mutate) {
    var P = await loadForm(), sub = P.案件明細.fields;
    var rowsPut = (r.案件明細.value || []).map(function (row) {
      var v = {}, src = row.value;
      Object.keys(sub).forEach(function (code) {
        var t2 = sub[code].type, cur = src[code];
        if (t2 === 'CALC' || !cur) return;
        if (t2 === 'FILE') v[code] = { value: (cur.value || []).map(function (f) { return { fileKey: f.fileKey }; }) };
        else v[code] = { value: cur.value === '' && (t2 === 'DATE' || t2 === 'NUMBER') ? null : cur.value };
      });
      if (mutate) mutate(row, v);
      return { id: row.id, value: v };
    });
    await api('/k/v1/record', 'PUT', { app: CASE_APP, id: r.$id.value, record: { 案件明細: { value: rowsPut } } });
  }
  // 受注1件の指示書を登録（明細の「添付ファイル（この明細）」に保存）し、ひも付いた発注にも反映する
  async function setRowShiji(r, x, state, file, root) {
    // 2026-11-18 複数ファイルをまとめて添付できる（file は1件でも、複数でもよい）
    var fl = !file ? [] : ((typeof File !== 'undefined' && file instanceof File) ? [file] : [].slice.call(file));
    var newKeys = [];
    for (var i = 0; i < fl.length; i++) newKeys.push(await uploadFile(fl[i]));
    await putRows(r, function (row, v) {
      if (row.id !== x.row.id) return;
      var op = optParse(v.詳細オプション ? v.詳細オプション.value : '');
      op.指示書 = state;
      v.詳細オプション = { value: optStr(op) };
      if (newKeys.length) v.明細添付 = { value: (v.明細添付 ? v.明細添付.value : []).concat(newKeys.map(function (k) { return { fileKey: k }; })) };
    });
    var mos = mainOrders(x); // 2026-11-26 振り分け発注なら全部の発注に入れる
    for (var mi = 0; mi < mos.length; mi++) {
      var mo = mos[mi];
      var rec = { 指示書状態: { value: state }, 指示書表示: { value: state === '別送済' ? '指示書は別途お送りしております' : (state === 'なし' ? '指示書はありません' : '') } };
      if (fl.length) {
        var k2 = [];
        for (var j = 0; j < fl.length; j++) k2.push(await uploadFile(fl[j]));
        var cur = await api('/k/v1/record', 'GET', { app: CONF.ORDER_APP, id: mo.id });
        rec.エリア表添付 = { value: (cur.record.エリア表添付.value || []).map(function (f) { return { fileKey: f.fileKey }; }).concat(k2.map(function (k) { return { fileKey: k }; })) };
      }
      await api('/k/v1/record', 'PUT', { app: CONF.ORDER_APP, id: mo.id, record: rec });
      if (fl.length) await askNotify(mo);
    }
    if (root) await refreshOne(root, r.$id.value);
  }
  // 2026-11-18 発注メールの送信後に添付を変えたとき：発注先に知らせるか聞く。はい＝発注メール欄に赤い「再送」を出す／いいえ＝送付済みのまま
  async function askNotify(o) {
    if (!o || !o.sent || o.sent === 'skip' || NOMAIL[o.company]) return;
    if (!window.confirm('発注メールは送信済みです。\n添付の変更を発注先（' + (o.company || '') + '）に知らせますか？\n\n「OK」…発注メール欄に赤い「再送」が出ます（押すと再送メールの画面が開きます）\n「キャンセル」…送付済みのままにします')) return;
    try { await api('/k/v1/record', 'PUT', { app: CONF.ORDER_APP, id: o.id, record: { 要再送: { value: new Date().toISOString() } } }); }
    catch (e) { console.error(e); window.alert('再送の印を付けられませんでした：' + ((e && e.message) || e)); }
  }
  // 添付した指示書を1つ削除する（明細の添付と、ひも付いた発注の添付の両方から外す）
  async function removeRowFile(r, x, f, root) {
    if (!window.confirm('添付ファイル「' + f.name + '」を削除しますか？\n（発注メールにも添付されなくなります）')) return;
    try {
      var left = 0;
      await putRows(r, function (row, v) {
        if (row.id !== x.row.id) return;
        var keep = (v.明細添付 ? v.明細添付.value : []).filter(function (q) { return q.fileKey !== f.fileKey; });
        left = keep.length;
        v.明細添付 = { value: keep };
        var op = optParse(v.詳細オプション ? v.詳細オプション.value : '');
        if (!left && op.指示書 === '添付済') { delete op.指示書; v.詳細オプション = { value: optStr(op) }; }
      });
      var mos = mainOrders(x); // 2026-11-26 振り分け発注なら全部の発注から外す
      for (var mi = 0; mi < mos.length; mi++) {
        var mo = mos[mi];
        var cur = await api('/k/v1/record', 'GET', { app: CONF.ORDER_APP, id: mo.id });
        var of = cur.record.エリア表添付.value || [], hit = -1;
        for (var i = 0; i < of.length; i++) if (of[i].name === f.name && String(of[i].size) === String(f.size)) { hit = i; break; }
        if (hit < 0) for (var j = 0; j < of.length; j++) if (of[j].name === f.name) { hit = j; break; }
        var rec = {};
        if (hit >= 0) { of.splice(hit, 1); rec.エリア表添付 = { value: of.map(function (q) { return { fileKey: q.fileKey }; }) }; }
        if (!left && !of.length && cur.record.指示書状態 && cur.record.指示書状態.value === '添付済') { rec.指示書状態 = { value: '未対応' }; rec.指示書表示 = { value: '' }; }
        if (Object.keys(rec).length) await api('/k/v1/record', 'PUT', { app: CONF.ORDER_APP, id: mo.id, record: rec });
        if (hit >= 0) await askNotify(mo);
      }
      if (root) await refreshOne(root, r.$id.value);
    } catch (e) { console.error(e); window.alert('削除できませんでした：' + ((e && e.message) || e)); }
  }
  function shijiCell(r, x, root, rowspan) {
    var td = el('td', { rowspan: String(rowspan), class: 'eo-rowcell' });
    if (x.kind === '印刷') { td.appendChild(printDataBlock(r, x, root)); return td; } // 2026-11-18 印刷は入稿データを添付できる
    if (!x.dist) { td.appendChild(el('span', { class: 'eo-note', text: '不要' })); return td; }
    // 2026-11-18 指示書を目立たせる：状態を色つきのラベルで、ファイル名を太字で表示
    td.style.background = x.shiji === '未対応' ? '#FDECEA' : '#FFF8E1';
    td.style.borderLeft = '4px solid ' + (x.shiji === '未対応' ? '#d63031' : '#FFB200');
    var strongLink = function (f) { var a = fileLink(f); a.className = ''; a.style.cssText = 'font-weight:bold;font-size:13px;color:#0b57d0;text-decoration:underline;word-break:break-all'; return a; };
    var SH = { '添付済': ['✔ 指示書 添付済', '#1e8e3e'], '別送済': ['✔ 指示書 別送済', '#0b57d0'], '未対応': ['⚠ 指示書 未対応', '#d63031'], 'なし': ['指示書なし（不要）', '#777'] }[x.shiji] || [x.shiji, '#555'];
    if (x.shiji === 'なし') { td.style.background = '#F3F3F3'; td.style.borderLeft = '4px solid #999'; }
    var files = x.row.value.明細添付 ? (x.row.value.明細添付.value || []) : [];
    td.appendChild(el('div', { style: 'margin-bottom:4px' }, [el('span', { style: 'display:inline-block;padding:3px 10px;border-radius:4px;font-weight:bold;font-size:13px;color:#fff;white-space:nowrap;background:' + SH[1], text: SH[0] })]));
    files.forEach(function (f) {
      td.appendChild(el('div', { style: 'display:flex;align-items:flex-start;gap:2px' }, [strongLink(f),
        el('button', { type: 'button', class: 'eo-fdel', title: 'この添付ファイルを削除', text: '×', onclick: function () { removeRowFile(r, x, f, root); } })]));
    });
    if (!files.length && r.エリア表 && (r.エリア表.value || []).length) {
      td.appendChild(el('div', { class: 'eo-note', text: '案件の指示書：' }));
      r.エリア表.value.forEach(function (f) { td.appendChild(el('div', null, [strongLink(f)])); });
    }
    var fi = el('input', { type: 'file', multiple: 'multiple', style: 'display:none', onchange: function () { if (this.files.length) setRowShiji(r, x, '添付済', this.files, root); } });
    td.appendChild(fi);
    var btns = el('div', { style: 'margin-top:4px;display:flex;gap:4px' });
    if (x.shiji !== '別送済') btns.appendChild(el('button', { class: 'eo-btn', text: '別送済', onclick: function () { setRowShiji(r, x, '別送済', null, root); } }));
    // 2026-11-18 指示書がもともと無い受注のための「なし」。押すと赤い警告が消える
    if (x.shiji !== 'なし' && !files.length) btns.appendChild(el('button', { class: 'eo-btn', text: 'なし', title: 'この受注には指示書がない（不要）として記録します。発注メールには「指示書はありません」と入ります', onclick: function () { setRowShiji(r, x, 'なし', null, root); } }));
    if (x.shiji === 'なし') btns.appendChild(el('button', { class: 'eo-btn', text: '「なし」を取り消す', onclick: function () { setRowShiji(r, x, '未対応', null, root); } }));
    // クリップの絵（黄色・背景は透過）。押すと指示書を添付する
    var CLIP = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 40" width="' + (files.length ? 12 : 17) + '" height="' + (files.length ? 20 : 28) + '" style="vertical-align:middle" aria-hidden="true"><path d="M5 10V29a7 7 0 0 0 14 0V9a5 5 0 0 0-10 0V26h4V10" fill="none" stroke="#FFB200" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    var clipBtn = el('button', { type: 'button', class: files.length ? 'eo-btn' : 'eo-clip', title: files.length ? '指示書を追加（複数まとめて選べます）' : '指示書を添付（複数まとめて選べます）', onclick: function () { fi.click(); } });
    clipBtn.innerHTML = CLIP + (files.length ? ' 追加' : '');
    if (!files.length) clipBtn.style.cssText = 'background:transparent;border:none;padding:0 8px;cursor:pointer;line-height:1';
    btns.style.alignItems = 'center';
    btns.appendChild(clipBtn);
    td.appendChild(btns);
    if (x.kind === 'POS＋印刷') td.appendChild(printDataBlock(r, x, root)); // 2026-11-18 POS＋印刷の印刷分の入稿データ
    return td;
  }

  // ---------- 2026-11-18 印刷の入稿データ（複数可）。明細に保存し、印刷の発注（発注管理の「エリア表添付」）にも入れるので、発注メールにダウンロードリンクが付く ----------
  var PD_NOTE = '（印刷用の入稿データ）';
  function printOrdersOf(x) {
    var os = x.kind === '印刷' ? mainOrders(x) : (x.kind === 'POS＋印刷' && x.print ? [x.print] : []);
    return os.filter(function (o) { return o && o.pf !== '印刷発注原価'; }); // 旧形式（配布と印刷が1レコード）の発注には入れない
  }
  function printOrderOf(x) { return printOrdersOf(x)[0] || null; }
  function printFilesOf(x) {
    if (x.kind === '印刷') return x.row.value.明細添付 ? (x.row.value.明細添付.value || []) : [];
    var o = printOrderOf(x);
    return o ? (o.files || []) : [];
  }
  function hasPrintData(r) {
    return (r.案件明細.value || []).some(function (row) {
      var v = row.value;
      if (!v.作業区分) return false;
      var k = v.作業区分.value;
      if (k === '印刷' && v.明細添付 && (v.明細添付.value || []).length > 0) return true;
      return (k === '印刷' || k === 'POS＋印刷') && urlsOf(v).length > 0; // 2026-11-18 入稿データがURLの場合
    });
  }
  async function addPrintData(r, x, files, root) {
    try {
      var fl = [].slice.call(files), pos = printOrdersOf(x), i;
      if (x.kind === '印刷') {
        var nk = [];
        for (i = 0; i < fl.length; i++) nk.push(await uploadFile(fl[i]));
        await putRows(r, function (row, v) {
          if (row.id !== x.row.id) return;
          v.明細添付 = { value: (v.明細添付 ? v.明細添付.value : []).concat(nk.map(function (k) { return { fileKey: k }; })) };
        });
      }
      for (var pi2 = 0; pi2 < pos.length; pi2++) { var po = pos[pi2];
        var k2 = [];
        for (i = 0; i < fl.length; i++) k2.push(await uploadFile(fl[i]));
        var cur = await api('/k/v1/record', 'GET', { app: CONF.ORDER_APP, id: po.id });
        await api('/k/v1/record', 'PUT', { app: CONF.ORDER_APP, id: po.id, record: {
          指示書表示: { value: PD_NOTE },
          エリア表添付: { value: (cur.record.エリア表添付.value || []).map(function (f) { return { fileKey: f.fileKey }; }).concat(k2.map(function (k) { return { fileKey: k }; })) } } });
        await askNotify(po);
      }
    } catch (e) { console.error(e); window.alert('入稿データを添付できませんでした：' + ((e && e.message) || e)); }
    if (root) await refreshOne(root, r.$id.value);
  }
  async function removePrintData(r, x, f, root) {
    if (!window.confirm('入稿データ「' + f.name + '」を削除しますか？\n（発注メールのダウンロードリンクからも外れます）')) return;
    try {
      if (x.kind === '印刷') {
        await putRows(r, function (row, v) {
          if (row.id !== x.row.id) return;
          v.明細添付 = { value: (v.明細添付 ? v.明細添付.value : []).filter(function (q) { return q.fileKey !== f.fileKey; }) };
        });
      }
      var pos = printOrdersOf(x);
      for (var pi2 = 0; pi2 < pos.length; pi2++) { var po = pos[pi2];
        var cur = await api('/k/v1/record', 'GET', { app: CONF.ORDER_APP, id: po.id });
        var of = cur.record.エリア表添付.value || [], hit = -1, i;
        for (i = 0; i < of.length; i++) if (of[i].fileKey === f.fileKey) { hit = i; break; }
        if (hit < 0) for (i = 0; i < of.length; i++) if (of[i].name === f.name && String(of[i].size) === String(f.size)) { hit = i; break; }
        if (hit < 0) for (i = 0; i < of.length; i++) if (of[i].name === f.name) { hit = i; break; }
        if (hit >= 0) {
          of.splice(hit, 1);
          await api('/k/v1/record', 'PUT', { app: CONF.ORDER_APP, id: po.id, record: {
            指示書表示: { value: of.length ? PD_NOTE : '' },
            エリア表添付: { value: of.map(function (q) { return { fileKey: q.fileKey }; }) } } });
          await askNotify(po);
        }
      }
    } catch (e) { console.error(e); window.alert('削除できませんでした：' + ((e && e.message) || e)); }
    if (root) await refreshOne(root, r.$id.value);
  }
  var PD_URLS = ['入稿URL1', '入稿URL2'];
  function urlLinesOf(v) {
    var o = [];
    PD_URLS.forEach(function (c, n) { if (v && v[c] && v[c].value) o.push(['表', '裏'][n] + '：' + String(v[c].value)); });
    return o;
  }
  function urlsOf(v) {
    var o = [];
    PD_URLS.forEach(function (c) { if (v && v[c] && v[c].value) o.push(String(v[c].value)); });
    return o;
  }
  // 入稿データのURLを明細に保存し、印刷の発注があれば発注（発注管理）の「入稿データURL」にも入れる（発注メールに載る）
  async function setPrintUrl(r, x, code, url, root) {
    try {
      var all = null;
      await putRows(r, function (row, v) {
        if (row.id !== x.row.id) return;
        v[code] = { value: url };
        all = urlLinesOf(v);
      });
      var pos = printOrdersOf(x);
      for (var pi2 = 0; pi2 < pos.length; pi2++) { var po = pos[pi2];
        await api('/k/v1/record', 'PUT', { app: CONF.ORDER_APP, id: po.id, record: { 入稿データURL: { value: (all || []).join('\n') } } });
        await askNotify(po);
      }
    } catch (e) { console.error(e); window.alert('入稿データのURLを保存できませんでした：' + ((e && e.message) || e)); }
    if (root) await refreshOne(root, r.$id.value);
  }
  // 2026-11-19 入稿期日を明細に保存する
  async function setNyukoKijitsu(r, rowId, date, root) {
    try { await putRows(r, function (row, v) { if (row.id === rowId) v.入稿期日 = { value: date || null }; }); }
    catch (e) { console.error(e); window.alert('入稿期日を保存できませんでした：' + ((e && e.message) || e)); }
    if (root) await refreshOne(root, r.$id.value);
  }
  // 印刷の発注から、元の案件と印刷の明細行を探す（発注メールの前に入稿期日を聞くため）
  async function nyukoRowOf(o) {
    try {
      if (!o || !o.cid || o.kind !== '印刷') return null;
      var rec = (await api('/k/v1/record', 'GET', { app: CASE_APP, id: o.cid })).record;
      var rows = (rec.案件明細.value || []).filter(function (row) { var k = row.value.作業区分 && row.value.作業区分.value; return k === '印刷' || k === 'POS＋印刷'; });
      var hit = rows.filter(function (row) { return o.key && rowKey(rec, row) === o.key; })[0] || (rows.length === 1 ? rows[0] : null);
      if (!hit) return null;
      return { rec: rec, row: hit, date: (hit.value.入稿期日 && hit.value.入稿期日.value) || '' };
    } catch (e) { console.error(e); return null; }
  }
  function printDataBlock(r, x, root) {
    var pp = x.kind === 'POS＋印刷';
    var box = el('div', { style: pp ? 'margin-top:8px;padding-top:6px;border-top:1px dashed #bbb' : '' });
    var files = printFilesOf(x), po = printOrderOf(x);
    var tot = files.length + urlsOf(x.row.value).length; // ファイルとURLの合計
    var chip = el('span', { style: 'display:inline-block;padding:3px 10px;border-radius:4px;font-weight:bold;font-size:13px;color:#fff;white-space:nowrap;background:' + (tot ? '#1e8e3e' : '#999'), text: tot ? '✔ 入稿データ 添付済（' + tot + '件）' : '入稿データ 未添付' });
    // 2026-11-21 入稿データを「添付しない」選択（明細の詳細オプションに記録。取り消せる）
    var pdNone = !tot && optParse(x.row.value.詳細オプション ? x.row.value.詳細オプション.value : '').入稿データ === '添付しない';
    if (pdNone) {
      chip.textContent = '入稿データなし（添付しない）'; chip.style.background = '#777';
      box.appendChild(el('div', { style: 'margin-bottom:4px' }, [chip, ' ', el('a', { href: 'javascript:void(0)', class: 'eo-note', style: 'text-decoration:underline;white-space:nowrap', text: '取り消す', title: '「添付しない」を取り消して、未添付に戻します', onclick: function () { setRowOpt(r, x.row, '入稿データ', '', root); } })]));
      return box;
    }
    box.appendChild(el('div', { style: 'margin-bottom:4px;display:flex;align-items:center;gap:6px;flex-wrap:wrap' }, [chip].concat((!tot && x.row.id) ? [el('button', { type: 'button', class: 'eo-btn', style: 'font-size:12px;padding:2px 10px;white-space:nowrap', title: 'この印刷は入稿データを添付しない（別送・不要など）として記録します', text: '添付しない', onclick: function () { setRowOpt(r, x.row, '入稿データ', '添付しない', root); } })] : [])));
    files.forEach(function (f) {
      var a = fileLink(f); a.className = ''; a.style.cssText = 'font-weight:bold;font-size:13px;color:#0b57d0;text-decoration:underline;word-break:break-all';
      box.appendChild(el('div', { style: 'display:flex;align-items:flex-start;gap:2px' }, [a,
        el('button', { type: 'button', class: 'eo-fdel', title: 'この入稿データを削除', text: '×', onclick: function () { removePrintData(r, x, f, root); } })]));
    });
    // 2026-11-19 入稿データのURLは「表」「裏」の2つ。入力欄は最初から見せる（ファイルの添付も併用できる）
    var PD_LABELS = ['表', '裏'];
    PD_URLS.forEach(function (code, n) {
      var cur = x.row.value[code] ? (x.row.value[code].value || '') : '';
      var lab = el('span', { style: 'flex:none;font-size:12px;font-weight:bold;color:#444;border:1px solid #999;border-radius:3px;padding:0 5px;margin-right:4px;line-height:20px', text: PD_LABELS[n] });
      if (cur) {
        box.appendChild(el('div', { style: 'display:flex;align-items:flex-start;gap:2px;margin-top:3px' }, [lab,
          el('a', { href: cur, target: '_blank', rel: 'noopener', title: cur, style: 'font-weight:bold;font-size:13px;color:#0b57d0;text-decoration:underline;word-break:break-all', text: '🔗 ' + (cur.length > 42 ? cur.slice(0, 42) + '…' : cur) }),
          el('button', { type: 'button', class: 'eo-fdel', title: 'このURLを削除', text: '×', onclick: function () { if (window.confirm('入稿データ（' + PD_LABELS[n] + '）のURLを削除しますか？\n' + cur)) setPrintUrl(r, x, code, '', root); } })]));
        return;
      }
      if (!x.row.id) return;
      var inp = el('input', { type: 'url', placeholder: PD_LABELS[n] + 'のURL（https://…）を貼り付け', style: 'flex:1;min-width:0;box-sizing:border-box;font-size:12px;padding:3px 6px;border:1px solid #bbb;border-radius:4px' });
      var busy = false;
      var save = function () {
        var u = inp.value.trim();
        if (!u || busy) return;
        if (!/^https?:\/\//i.test(u)) { window.alert('URLは http:// か https:// で始まるものを貼り付けてください'); return; }
        busy = true; inp.disabled = true;
        setPrintUrl(r, x, code, u, root);
      };
      inp.addEventListener('change', save);
      inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); save(); } });
      box.appendChild(el('div', { style: 'display:flex;align-items:center;margin-top:4px' }, [lab, inp]));
    });
    if (x.row.id) {
      box.appendChild(el('div', { class: 'eo-note', text: 'URLを貼り付けてEnterで登録されます' }));
      // 2026-11-19 入稿期日（印刷データをいつまでに入稿するか）。前日17時の催促メールの基準になる
      var kd = el('input', { type: 'date', title: '印刷データをいつまでに入稿するか', style: 'font-size:12px;padding:2px 6px;border:1px solid #bbb;border-radius:4px' });
      kd.value = x.row.value.入稿期日 ? (x.row.value.入稿期日.value || '') : '';
      kd.addEventListener('change', function () { kd.disabled = true; setNyukoKijitsu(r, x.row.id, kd.value, root); });
      box.appendChild(el('div', { style: 'display:flex;align-items:center;gap:6px;margin-top:6px' }, [el('span', { style: 'font-size:12px;font-weight:bold;color:#444', text: '入稿期日' }), kd]));
    }
    var fi = el('input', { type: 'file', multiple: 'multiple', style: 'display:none', onchange: function () {
      if (!this.files.length) return;
      chip.textContent = 'アップロード中…'; chip.style.background = '#FFB200'; btn.disabled = true;
      addPrintData(r, x, this.files, root);
    } });
    box.appendChild(fi);
    var btn = el('button', { type: 'button', class: 'eo-note', style: 'display:block;margin-top:4px;background:none;border:none;padding:0;cursor:pointer;text-decoration:underline;font-size:11px', title: 'URLではなく、ファイルそのものを添付します（複数まとめて選べます）', text: files.length ? 'ファイルを追加で添付する' : 'ファイルで添付する', onclick: function () { fi.click(); } });
    box.appendChild(btn);
    if (!(po && NOMAIL[po.company])) box.appendChild(el('div', { class: 'eo-note', text: po ? '発注メールにダウンロードリンクが入ります' : '発注を保存すると、発注メールにダウンロードリンクが入ります' }));
    return box;
  }

  async function setShiji(orderId, state, file, root) {
    var rec = { 指示書状態: { value: state }, 指示書表示: { value: state === '別送済' ? '指示書は別途お送りしております' : (state === 'なし' ? '指示書はありません' : '') } };
    if (file) {
      var key = await uploadFile(file);
      var cur = await api('/k/v1/record', 'GET', { app: CONF.ORDER_APP, id: orderId });
      rec.エリア表添付 = { value: (cur.record.エリア表添付.value || []).map(function (f) { return { fileKey: f.fileKey }; }).concat([{ fileKey: key }]) };
    }
    await api('/k/v1/record', 'PUT', { app: CONF.ORDER_APP, id: orderId, record: rec });
    await boot(root, true);
  }
  async function uploadFile(file) {
    var fd = new FormData();
    fd.append('__REQUEST_TOKEN__', kintone.getRequestToken());
    fd.append('file', file, file.name);
    var res = await fetch('/k/v1/file.json', { method: 'POST', headers: { 'X-Requested-With': 'XMLHttpRequest' }, body: fd });
    var j = await res.json();
    if (!j.fileKey) throw new Error('ファイルのアップロードに失敗しました');
    return j.fileKey;
  }

  // ---------- 社内担当者名・署名 ----------
  // 署名の名前は「メールを送る人（いまログインしている人）」にする
  //  ログイン名が取れないときだけ、顧客マスタの顧客担当 → 案件の社内担当 の順で代わりに使う
  function surnameOf(full) {
    var s = String(full || '').replace(/^[\s\u3000]+|[\s\u3000]+$/g, '');
    if (!s) return '';
    var key = s.replace(/[\s\u3000]+/g, '');
    if (CONF.SURNAMES[key]) return CONF.SURNAMES[key];
    return s.split(/[\s\u3000]+/)[0];
  }
  async function staffOf(r) {
    var name = '';
    try { var me = kintone.getLoginUser(); name = (me && me.name) || ''; } catch (e) { /* noop */ }
    if (!name && r.partner_id.value) {
      try {
        var c = await api('/k/v1/records', 'GET', { app: CONF.CUSTOMER_APP, query: 'レコード番号 = ' + r.partner_id.value, fields: ['顧客担当'] });
        if (c.records.length && c.records[0].顧客担当.value.length) name = c.records[0].顧客担当.value[0].name;
      } catch (e) { /* 読めないときは案件の社内担当で代用 */ }
    }
    if (!name && (r.user_name.value || []).length) name = r.user_name.value[0].name;
    name = surnameOf(name); // 2026-11-20 フルネームではなく苗字だけ
    var sign = ['エリアマーケット株式会社　' + name].concat(CONF.SIGN_FIXED).join('\n'); // 注文メール（お客様宛）
    var signOrder = [CONF.SIGN_ORDER_HEAD, '担当：' + name].concat(CONF.SIGN_ORDER_TAIL).join('\n'); // 発注メール（発注先宛）
    return { name: name, sign: sign, signOrder: signOrder };
  }

  // ---------- 発注フォーム ----------
  var MASTER = null, HIST = null;
  async function loadMaster() {
    if (!MASTER) MASTER = await getAll(CONF.MASTER_APP, '', ['会社名', '業種', '対応エリア', '発注先コード']);
    if (!HIST) HIST = await getAll(CONF.HIST_APP, '発注日 >= "' + ymd(new Date(Date.now() - 730 * 86400000)) + '"', ['発注先名', '発注先名_0', 'エリア_0', '発注単価1', '印刷発注原価', '発注日', '仕様', '作業種別']);
    return MASTER;
  }
  // ---------- エリア入力の補助（全国の市区町村・政令市の区。データは erima-area-data.js） ----------
  var AREA_LIST = null;
  function areaList() {
    if (AREA_LIST) return AREA_LIST;
    var cnt = {}, cntName = {};
    var items = (window.ERIMA_AREAS || []).map(function (s) {
      var p = s.split('|');
      var short = (/市$/.test(p[1]) ? p[1] : '') + p[2];
      cnt[short] = (cnt[short] || 0) + 1;
      cntName[p[2]] = (cntName[p[2]] || 0) + 1;
      return { pref: p[0], city: p[1], name: p[2], short: short };
    });
    items.forEach(function (it) {
      // 同じ名前が全国に複数あるとき（東京都中央区、府中市など）は都道府県名を付けて入れる
      // 東京23区のように市名が付かない区も、同じ区名が他の市にあれば「東京都中央区」のように都道府県名を付ける
      it.value = (cnt[it.short] > 1 || (it.short === it.name && cntName[it.name] > 1)) ? it.pref + it.short : it.short;
      it.label = it.pref + ' ' + (it.city ? it.city + ' ' : '') + it.name;
      it.key = it.pref + it.city + it.name;
    });
    AREA_LIST = items;
    return items;
  }
  function areaSearch(q) {
    q = (q || '').trim();
    if (!q) return [];
    var res = [];
    areaList().forEach(function (it) {
      var s = -1;
      if (it.name === q || it.short === q || it.value === q) s = 0;
      else if (it.name.indexOf(q) === 0) s = 1;
      else if (it.short.indexOf(q) === 0 || it.city.indexOf(q) === 0 || it.pref.indexOf(q) === 0) s = 2;
      else if (it.key.indexOf(q) >= 0) s = 3;
      if (s >= 0) res.push({ it: it, s: s });
    });
    res.sort(function (a, b) { return a.s - b.s; });
    return res.slice(0, 20).map(function (x) { return x.it; });
  }
  // 「稲城市・多摩市」のように複数書ける。候補は最後に入力中の地名に対して出す
  function attachArea(input) {
    var box = null, sel = -1, items = [];
    function lastToken() { var m = input.value.match(/[^・、,，\s]*$/); return m ? m[0] : ''; }
    function close() { if (box) { box.remove(); box = null; } sel = -1; }
    function pick(it) {
      var v = input.value, tok = lastToken();
      input.value = v.slice(0, v.length - tok.length) + it.value;
      close();
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    }
    function draw() {
      close();
      var tok = lastToken();
      items = areaSearch(tok);
      if (!tok || !items.length) return;
      box = el('div', { class: 'eo-ac' });
      items.forEach(function (it) {
        var d = el('div', { class: 'eo-ac-i' }, [el('b', { text: it.value }), el('span', { text: '　' + it.label })]);
        d.addEventListener('mousedown', function (e) { e.preventDefault(); pick(it); });
        box.appendChild(d);
      });
      var rc = input.getBoundingClientRect();
      box.style.left = (rc.left + window.pageXOffset) + 'px';
      box.style.top = (rc.bottom + window.pageYOffset + 2) + 'px';
      box.style.minWidth = Math.max(rc.width, 280) + 'px';
      document.body.appendChild(box);
    }
    input.setAttribute('autocomplete', 'off');
    input.addEventListener('input', function (e) { if (e.isTrusted) draw(); });
    input.addEventListener('blur', function () { setTimeout(close, 150); });
    input.addEventListener('keydown', function (e) {
      if (!box) return;
      var nodes = box.querySelectorAll('.eo-ac-i');
      if (e.key === 'ArrowDown') { sel = Math.min(sel + 1, nodes.length - 1); e.preventDefault(); }
      else if (e.key === 'ArrowUp') { sel = Math.max(sel - 1, 0); e.preventDefault(); }
      else if (e.key === 'Enter' && sel >= 0) { e.preventDefault(); pick(items[sel]); return; }
      else if (e.key === 'Escape') { close(); return; }
      else return;
      [].forEach.call(nodes, function (n, i) { n.classList.toggle('on', i === sel); });
      if (nodes[sel]) nodes[sel].scrollIntoView({ block: 'nearest' });
    });
  }
  // 発注実績・対応エリアと照合するための言い換え（「横浜市瀬谷区」→「瀬谷区」なども含める）
  function areaKeys(a) {
    var keys = [];
    (a || '').split(/[・、,，\s]+/).forEach(function (t) {
      if (!t) return;
      var b = t.replace(/^(東京都|北海道|京都府|大阪府|.{2,3}県)/, '');
      var w = b.match(/^.+?市(.+区)$/);
      [t, b, w ? w[1] : ''].forEach(function (k) { if (k && keys.indexOf(k) < 0) keys.push(k); });
    });
    return keys;
  }

  // 2026-11-17 印刷の候補：配布エリアや配布（ポスティング）の実績は見ない。印刷として発注した実績と、発注先マスタで「印刷」に〇の会社から出す
  function printCandidates() {
    var inMaster = {}, res = {};
    MASTER.forEach(function (m) { inMaster[m.会社名.value] = m; });
    HIST.forEach(function (h) {
      var comp = '', pr = '';
      if (h.発注先名_0.value) comp = h.発注先名_0.value;
      else if (h.作業種別 && h.作業種別.value === '印刷') { comp = h.発注先名.value; pr = h.発注単価1.value; }
      if (!comp || !inMaster[comp]) return;
      var x = res[comp] = res[comp] || { company: comp, count: 0, last: '', price: '' };
      x.count++;
      if ((h.発注日.value || '') >= x.last) { x.last = h.発注日.value || ''; x.price = (pr === null || pr === undefined) ? '' : pr; }
    });
    MASTER.forEach(function (m) {
      var comp = m.会社名.value;
      if (comp && !res[comp] && (m.業種.value || []).indexOf('印刷') >= 0) res[comp] = { company: comp, count: 0, last: '', price: '' };
    });
    return Object.keys(res).map(function (k) { return res[k]; }).sort(function (p, q) { return q.count - p.count; });
  }
  function candidates(kind, area) {
    if (kind === '印刷') return printCandidates();
    var ok = {};
    MASTER.forEach(function (m) { if (!kind || (m.業種.value || []).indexOf(kind) >= 0) ok[m.会社名.value] = m; });
    var res = {};
    var a = (area || '').trim();
    if (!a) return [];
    var keys = areaKeys(a);
    var hit = function (txt) { return keys.some(function (k) { return (txt || '').indexOf(k) >= 0; }); };
    HIST.forEach(function (h) {
      var comp = kind === '印刷' && h.発注先名_0.value ? h.発注先名_0.value : h.発注先名.value;
      if (!comp || !ok[comp]) return;
      if (!hit(h.エリア_0.value)) return;
      var x = res[comp] = res[comp] || { company: comp, count: 0, last: '', price: '' };
      x.count++;
      if ((h.発注日.value || '') >= x.last) { x.last = h.発注日.value || ''; x.price = kind === '印刷' && h.発注先名_0.value ? '' : h.発注単価1.value; }
    });
    Object.keys(ok).forEach(function (comp) {
      var ar = ok[comp].対応エリア.value || '';
      if (!res[comp] && ar.split(/\n/).some(function (x) { return x && (hit(x) || keys.some(function (k) { return k.indexOf(x) >= 0; })); })) res[comp] = { company: comp, count: 0, last: '', price: '' };
    });
    return Object.keys(res).map(function (k) { return res[k]; }).sort(function (p, q) { return q.count - p.count; });
  }

  async function openForm(r, kind, root, rowObj, slot, rowKeyStr, opt) {
    await loadMaster();
    var info = caseInfo(r);
    var row = rowObj ? rowObj.value : (r.案件明細.value || []).map(function (x) { return x.value; }).filter(function (v) { return kindOfDetail(v.作業区分.value).indexOf(kind) >= 0; })[0];
    // 2026-11-26 振り分け発注（slot = 'split:n'）：会社・数量・単価は明細の振分定義から
    var spm = /^split:(\d+)$/.exec(slot || ''), spN = spm ? Number(spm[1]) : -1;
    var sdef = spm && row ? (splitsOf(row)[spN] || { company: '', qty: '', price: '' }) : null;
    var st = { company: '', price: '' };
    var bg = el('div', { class: 'eo-modal-bg' });
    var m = el('div', { class: 'eo-modal' });
    bg.appendChild(m);
    var close = function () { document.body.removeChild(bg); };
    m.appendChild(el('h3', { text: kind + 'を発注する　' + r.project_name.value }));
    var area = el('input', { type: 'text', placeholder: '例：稲城市、瀬谷区（候補から選べます）', value: (row && row.エリア_0.value) || r.エリア.value || '' });
    attachArea(area);
    var candBox = el('div');
    var chosen = el('div', { style: 'margin-top:6px;font-weight:bold' });
    var other = el('input', { type: 'text', placeholder: '会社名で検索（' + kind + 'の会社のみ）' });
    var otherList = el('div');
    var qty = el('input', { type: 'number', value: sdef ? (sdef.qty || '') : ((row && row.数量.value) || '') });
    var price = el('input', { type: 'number', step: '0.01', value: '' });
    var costOut = el('div', { style: 'font-weight:bold;padding-top:6px', text: '¥0' });
    var ds = el('input', { type: 'date', value: (row && row.開始日.value) || info.start || '' });
    var de = el('input', { type: 'date', value: (row && row.完了日.value) || info.end || '' });
    var dl = el('input', { type: 'date', value: (row && row.納品日.value) || info.deliver || '' });
    var rowFiles = row && row.明細添付 ? (row.明細添付.value || []) : [];
    var rs0 = rowObj ? rowShiji(rowObj) : '';
    var shijiMode = !MULTI[kind] ? 'なし' : (rs0 === '別送済' ? '別送' : (rs0 === 'なし' ? '不要' : (rs0 === '未対応' && rowObj ? 'あとで' : '添付')));
    var fileIn = el('input', { type: 'file', multiple: 'multiple' });
    function choose(comp, pr) {
      st.company = comp;
      if (pr !== '' && pr != null) { price.value = pr; }
      chosen.textContent = '発注先：' + comp + (NOMAIL[comp] ? '（ネット印刷など、発注メールを送らない発注先です）' : '');
      [].forEach.call(candBox.querySelectorAll('.eo-cand'), function (c) { c.classList.toggle('sel', c.getAttribute('data-c') === comp); });
      calc();
    }
    function calc() { costOut.textContent = yen((Number(qty.value) || 0) * (Number(price.value) || 0)); }
    function drawCand() {
      candBox.innerHTML = '';
      var cs = candidates(kind, area.value);
      if (!cs.length) { candBox.appendChild(el('div', { class: 'eo-note', text: area.value ? 'このエリアの候補はありません。下の「その他の会社」から選んでください' : 'エリアを入力すると候補が出ます' })); return; }
      cs.slice(0, 20).forEach(function (c) {
        var tag = el('span', { class: 'eo-cand', 'data-c': c.company, onclick: function () { choose(c.company, c.price); } }, [c.company,
          el('small', { text: (c.count ? (kind === '印刷' ? '印刷の実績' : '実績') + c.count + '件' + (c.price !== '' ? '・前回単価@' + c.price + '円' : '') : (kind === '印刷' ? 'マスタで印刷に〇' : 'マスタの対応エリア')) + (NOMAIL[c.company] ? '・発注メールなし' : '') })]);
        candBox.appendChild(tag);
      });
    }
    var timer;
    area.addEventListener('input', function () { clearTimeout(timer); timer = setTimeout(drawCand, 250); });
    other.addEventListener('input', function () {
      otherList.innerHTML = '';
      var q = other.value.trim(); if (!q) return;
      MASTER.filter(function (x) { return (!kind || (x.業種.value || []).indexOf(kind) >= 0) && x.会社名.value.indexOf(q) >= 0; }).slice(0, 15).forEach(function (x) {
        otherList.appendChild(el('span', { class: 'eo-cand', onclick: function () { choose(x.会社名.value, ''); } }, [x.会社名.value]));
      });
      if (!otherList.childNodes.length) otherList.appendChild(el('div', { class: 'eo-note', text: '発注先マスタで「' + kind + '」に〇が付いた会社に見つかりません' }));
    });
    qty.addEventListener('input', calc); price.addEventListener('input', calc);

    // 2026-11-17 明細の発注先・発注単価を初期値に。POS＋印刷の「印刷」は配布の発注先（アトなど）を引き継がず、明細の「印刷発注先」だけを見る
    var preC = sdef ? sdef.company : (slot === 'print' ? (row && row.印刷発注先 ? row.印刷発注先.value : '') : (row && row.発注先 ? row.発注先.value : ''));
    var preP = sdef ? sdef.price : (slot === 'print' ? (row && row.印刷原価 && row.印刷原価.value !== null && row.印刷原価.value !== undefined ? row.印刷原価.value : '') : (row && row.発注単価 && row.発注単価.value !== null ? row.発注単価.value : ''));
    if (preC && !st.company) { try { choose(preC, preP); } catch (e) { /* noop */ } }
    if (kind === '印刷') { area.value = ''; } else { m.appendChild(el('label', { text: '① 配布エリア（市区町村）' })); m.appendChild(area); }
    m.appendChild(el('label', { text: kind === '印刷' ? '① 印刷会社の候補（配布の発注先とは別に登録します。タグを押すと印刷会社が入ります）' : '② 発注先の候補（タグを押すと発注先と前回単価が入ります）' })); m.appendChild(candBox);
    m.appendChild(el('label', { text: 'その他の会社（発注先マスタから検索）' })); m.appendChild(other); m.appendChild(otherList); m.appendChild(chosen);
    m.appendChild(el('div', { class: 'eo-grid' }, [
      el('div', null, [el('label', { text: kind === '印刷' ? '② 部数' : '③ 部数' }), qty]), el('div', null, [el('label', { text: '単価（税別）' }), price]), el('div', null, [el('label', { text: '原価（自動）' }), costOut])
    ]));
    if (kind === '印刷') { ds.value = ''; de.value = ''; m.appendChild(el('div', { class: 'eo-grid' }, [el('div', null, [el('label', { text: '印刷物の納品日' }), dl])])); }
    else m.appendChild(el('div', { class: 'eo-grid' }, [
      el('div', null, [el('label', { text: kind === '新聞折込' ? '折込日（開始）' : '配布開始日' }), ds]),
      el('div', null, [el('label', { text: kind === '新聞折込' ? '折込日（終了）' : '配布終了日' }), de]),
      el('div', null, [el('label', { text: 'チラシ納品日' }), dl])
    ]));
    // 指示書の添付・発注メールは、保存したあと一覧の行から行う（この画面では保存だけ）
    //  受注側ですでに指示書が付いている／別送済みの場合は、その状態をそのまま発注に引き継ぐ
    m.appendChild(el('div', { class: 'eo-note', style: 'margin-top:10px', text: MULTI[kind]
      ? '※ここでは発注内容の保存だけを行います。指示書の添付と発注メールの送信は、保存後に一覧の「指示書」「発注メール」欄から行えます' + (rs0 ? '（この受注の指示書：' + rs0 + '）' : '')
      : '※ここでは発注内容の保存だけを行います。発注メールは、保存後に一覧の「発注メール」欄から送れます' }));
    var msg = el('div', { class: 'eo-red', style: 'margin-top:8px' });
    m.appendChild(msg);
    var go = el('button', { class: 'eo-btn pri', text: '保存する' });
    m.appendChild(el('div', { class: 'eo-act' }, [el('button', { class: 'eo-btn', text: 'キャンセル', onclick: close }), go]));
    document.body.appendChild(bg);
    drawCand();

    go.addEventListener('click', async function () {
      msg.textContent = '';
      if (!area.value.trim() && kind !== 'デザイン' && kind !== '印刷') { msg.textContent = '配布エリアを入力してください'; return; }
      if (!st.company) { msg.textContent = '発注先を選んでください'; return; }
      if (!qty.value || price.value === '') { msg.textContent = '部数と単価を入力してください'; return; }
      go.disabled = true; go.textContent = '保存しています…';
      try {
        var id = await createOrder(r, kind, {
          company: st.company, area: area.value.trim(), qty: Number(qty.value), price: Number(price.value),
          start: ds.value, end: de.value, deliver: dl.value, mode: shijiMode, files: fileIn.files, row: row, rowFiles: rowFiles, key: rowKeyStr ? (sdef ? splitKey(rowKeyStr, spN) : rowKeyStr + (slot === 'print' ? '_print' : '')) : ''
        });
        // 2026-11-17 発注した単価・発注先を、受注（明細）側にも入れる（上段と下段を必ずそろえる）
        if (rowObj && sdef) {
          // 振り分け：振分定義の会社・数量・単価を発注した内容にそろえる
          await putRows(r, function (rw, v) { if (rw.id !== rowObj.id) return; var op2 = optParse(v.詳細オプション ? v.詳細オプション.value : ''); var sp2 = splitsOf({ 詳細オプション: { value: optStr(op2) } }); if (sp2[spN]) { sp2[spN].company = st.company; sp2[spN].qty = String(Number(qty.value)); sp2[spN].price = String(Number(price.value)); op2.振分 = splitsStr(sp2); v.詳細オプション = { value: optStr(op2) }; if (spN === 0) { v.発注先 = { value: st.company }; v.発注単価 = { value: String(Number(price.value)) }; } } });
        } else if (rowObj) {
          rowObj.value[slot === 'print' ? '印刷原価' : '発注単価'] = { type: 'NUMBER', value: String(Number(price.value)) };
          rowObj.value[slot === 'print' ? '印刷発注先' : '発注先'] = { type: 'SINGLE_LINE_TEXT', value: st.company };
          await putRows(r, null);
        }
        // 受注（明細）側の指示書も同じ状態にそろえる
        if (rowObj && MULTI[kind]) {
          var st2 = shijiMode === '別送' ? '別送済' : ((shijiMode === '添付' && (fileIn.files.length || rowFiles.length)) ? '添付済' : rs0);
          if (st2 && (st2 !== rs0 || fileIn.files.length)) {
            var nk = fileIn.files.length ? await uploadFile(fileIn.files[0]) : null;
            await putRows(r, function (rw, v) {
              if (rw.id !== rowObj.id) return;
              var op2 = optParse(v.詳細オプション ? v.詳細オプション.value : ''); op2.指示書 = st2; v.詳細オプション = { value: optStr(op2) };
              if (nk) v.明細添付 = { value: (v.明細添付 ? v.明細添付.value : []).concat([{ fileKey: nk }]) };
            });
          }
        }
        close();
        await refreshOne(root, r.$id.value);
        if (opt && opt.thenSkip) { var lstS = []; (CACHE.orders[r.$id.value] || []).forEach(function (q) { lstS = lstS.concat(normOrders(q)); }); var noS = lstS.filter(function (q) { return String(q.id) === String(id); })[0]; if (noS) { await setOrderMailSkip(noS, root, true); toast('発注番号 No.' + id + ' を保存しました（発注メールは送信しない）'); return; } } // 2026-11-21 「送信しない」から来たら保存して送付対象外に
        if (opt && opt.thenMail) { var lstM = []; (CACHE.orders[r.$id.value] || []).forEach(function (q) { lstM = lstM.concat(normOrders(q)); }); var noM = lstM.filter(function (q) { return String(q.id) === String(id) && q.kind === kind; })[0] || lstM.filter(function (q) { return String(q.id) === String(id); })[0]; if (noM && !NOMAIL[noM.company]) { openOrderMail(noM, root); return; } } // 2026-11-21 「未送信→送る」から来たら保存後そのまま発注メールへ
        toast('発注番号 No.' + id + ' を保存しました。指示書の添付と発注メールは一覧のこの行から行えます');
      } catch (e) {
        console.error(e);
        // 2026-11-17 どの項目がだめだったかを出す／発注は保存済みならそう伝える（二重発注を防ぐ）
        var det = '';
        try { if (e && e.errors) det = Object.keys(e.errors).map(function (k) { return k.replace(/^record\./, '').replace(/\.value$/, '') + '：' + ((e.errors[k].messages || []).join(' ')); }).join('／'); } catch (e2) { /* noop */ }
        if (id) {
          msg.textContent = '発注は保存しました（発注番号 No.' + id + '）。ただし案件側の更新でエラー：' + (e.message || '') + (det ? '（' + det + '）' : '') + '　※もう一度保存すると二重になります。閉じて一覧を確認してください';
          go.disabled = true; go.textContent = '保存済み';
        } else {
          msg.textContent = '保存できませんでした：' + (e.message || JSON.stringify(e)) + (det ? '（' + det + '）' : '');
          go.disabled = false; go.textContent = '保存する';
        }
      }
    });
  }

  // 2026-11-21 明細で協力会社を選定して保存したら、その場で発注データ（発注管理）を作る（加藤さん指定）
  //  - 部数・発注単価・配布エリアがそろっている明細だけ作る（足りない明細は知らせて、入力後に保存し直すと作られる）
  //  - 発注メールは自動では送らない。一覧のこの行の「発注メール」欄から送る（発注メール＝送らない会社は「メール対象外」）
  async function autoOrders(caseId) {
    var made = [], skip = [];
    try {
      var r = (await api('/k/v1/record', 'GET', { app: CASE_APP, id: caseId })).record;
      var recs = await getAll(CONF.ORDER_APP, '案件のレコード番号 in (' + caseId + ')', null);
      var list = []; recs.forEach(function (o) { list = list.concat(normOrders(o)); });
      var lk = linkRows(r, list), info = caseInfo(r);
      for (var i = 0; i < lk.rows.length; i++) {
        var x = lk.rows[i], v = x.row.value;
        if (NO_ORDER[x.kind]) continue;
        var slots = rowSlots(x); // 2026-11-26 振り分け発注は振分ごとに発注を作る
        for (var s = 0; s < slots.length; s++) {
          var q = slots[s];
          if (q.order) continue; // 発注済み
          var comp = q.company;
          if (!comp) continue; // 未選定
          var fk = q.fk;
          var name = '明細' + (i + 1) + (q.label ? '（' + q.label + '）' : '');
          if (!fk) continue;
          var price = (q.price !== null && q.price !== undefined && q.price !== '') ? Number(q.price) : null;
          var qty = Number(q.qty) || 0;
          var area = String((v.エリア_0 && v.エリア_0.value) || (r.エリア && r.エリア.value) || '').trim();
          var lack = slotLack(r, x, q);
          if (lack.length) { skip.push(name + '（' + lack.join('・') + 'が未入力）'); continue; }
          var rs0 = rowShiji(x.row);
          var mode = !MULTI[fk] ? 'なし' : (rs0 === '別送済' ? '別送' : (rs0 === 'なし' ? '不要' : (rs0 === '未対応' ? 'あとで' : '添付')));
          var isP = fk === '印刷';
          var id = await createOrder(r, fk, {
            company: comp, area: isP ? '' : area, qty: qty, price: price,
            start: isP ? '' : ((v.開始日 && v.開始日.value) || info.start || ''),
            end: isP ? '' : ((v.完了日 && v.完了日.value) || info.end || ''),
            deliver: (v.納品日 && v.納品日.value) || info.deliver || '',
            mode: mode, files: [], row: v, rowFiles: (v.明細添付 ? (v.明細添付.value || []) : []),
            key: q.key
          });
          made.push(name + ' ' + comp + '（No.' + id + '）');
        }
      }
    } catch (e) { console.error(e); skip.push('自動作成でエラー：' + (e.message || '')); }
    var msgs = [];
    if (made.length) msgs.push('発注データを作りました：' + made.join('、') + '。発注メールはこの行の「発注メール」欄から送れます');
    if (skip.length) msgs.push('発注データをまだ作っていない明細：' + skip.join('、') + '。入力して保存すると作られます');
    if (msgs.length) toast(msgs.join('　／　'));
    return made.length;
  }

  // 画面下に数秒だけ出るお知らせ
  function toast(text) {
    var t = el('div', { class: 'eo-toast', text: text });
    document.body.appendChild(t);
    setTimeout(function () { t.style.opacity = '0'; }, 4500);
    setTimeout(function () { if (t.parentNode) t.parentNode.removeChild(t); }, 5200);
  }

  async function createOrder(r, kind, p) {
    var staff = await staffOf(r);
    var keys = [];
    if (MULTI[kind] && p.mode === '添付') {
      if (p.files && p.files.length) { for (var i = 0; i < p.files.length; i++) keys.push(await uploadFile(p.files[i])); }
      else {
        // 案件の指示書をそのまま付ける（一度ダウンロードしてアップロードし直す）
        var fs = (p.rowFiles && p.rowFiles.length) ? p.rowFiles : (r.エリア表.value || []);
        for (var j = 0; j < fs.length; j++) {
          var blob = await (await fetch('/k/v1/file.json?fileKey=' + encodeURIComponent(fs[j].fileKey), { headers: { 'X-Requested-With': 'XMLHttpRequest' } })).blob();
          keys.push(await uploadFile(new File([blob], fs[j].name, { type: fs[j].contentType })));
        }
      }
    }
    // 2026-11-18 印刷：受注（明細）に付けた入稿データを、発注にも入れる
    var pdCopied = false;
    if (kind === '印刷' && p.row && p.row.作業区分 && p.row.作業区分.value === '印刷' && p.rowFiles && p.rowFiles.length) {
      for (var pj = 0; pj < p.rowFiles.length; pj++) {
        var pblob = await (await fetch('/k/v1/file.json?fileKey=' + encodeURIComponent(p.rowFiles[pj].fileKey), { headers: { 'X-Requested-With': 'XMLHttpRequest' } })).blob();
        keys.push(await uploadFile(new File([pblob], p.rowFiles[pj].name, { type: p.rowFiles[pj].contentType })));
      }
      pdCopied = true;
    }
    var shiji = !MULTI[kind] ? '未対応' : (p.mode === '添付' ? (keys.length ? '添付済' : '未対応') : (p.mode === '別送' ? '別送済' : (p.mode === '不要' ? 'なし' : '未対応')));
    var showTxt = shiji === '別送済' ? '指示書は別途お送りしております' : shiji === 'なし' ? '指示書はありません' : (shiji === '未対応' && MULTI[kind] ? '指示書は追ってお送りします' : '');
    if (pdCopied) showTxt = PD_NOTE;
    var exist = await api('/k/v1/records', 'GET', { app: CONF.ORDER_APP, query: '案件のレコード番号 = ' + r.$id.value + ' order by 行 desc limit 1', fields: ['行'] });
    var line = exist.records.length ? (Number(exist.records[0].行.value) || 0) + 1 : 1;
    var t = ymd(today());
    var rec = {
      案件管理: { value: r.project_number.value },
      行: { value: line },
      更新キー: { value: p.key || ('NEW-' + r.project_number.value + '-' + Date.now()) },
      作業種別: { value: kind },
      発注先名: { value: p.company },
      送付対象外: { value: (NOMAIL[p.company] || (p.row && rowMailSkipped(p.row, /_print$/.test(p.key || '') ? 'print' : 'main'))) ? ['対象外'] : [] },
      対象外理由: { value: NOMAIL[p.company] ? '発注先マスタで発注メール対象外' : ((p.row && rowMailSkipped(p.row, /_print$/.test(p.key || '') ? 'print' : 'main')) ? '手動：発注メールは送らない' : '') },
      企画名: { value: (p.row && p.row.企画名.value) || r.project_name.value },
      エリア_0: { value: p.area },
      発注数量1: { value: p.qty },
      入稿データURL: { value: (kind === '印刷' && p.row) ? urlLinesOf(p.row).join('\n') : '' },
      発注単価1: { value: p.price },
      開始日: { value: p.start || null },
      完了日: { value: p.end || null },
      納品日: { value: p.deliver || null },
      注文日: { value: t },
      発注日: { value: t },
      サイズ: { value: (p.row && p.row.サイズ.value) || '' },
      消費税税率: { value: Number(r.消費税率.value) || 10 },
      社内担当: { value: (r.user_name.value || []).map(function (u) { return { code: u.code }; }) },
      指示書状態: { value: shiji },
      指示書表示: { value: showTxt },
      社内担当者名: { value: staff.name },
      署名: { value: staff.signOrder },
      エリア表添付: { value: keys.map(function (k) { return { fileKey: k }; }) }
    };
    if (kind === '新聞折込') rec.仕様 = { value: '新聞折込' };
    else if (kind === '印刷' && p.row && p.row.作業区分.value === 'POS＋印刷') { var pop = optParse(p.row.詳細オプション ? p.row.詳細オプション.value : ''); if (PRINT_SPECS.indexOf(pop.印刷) >= 0) rec.仕様 = { value: pop.印刷 }; } // 2026-11-17 POS＋印刷の印刷発注は、配布の仕様ではなく印刷の仕様を入れる
    else if (p.row && p.row.仕様_1.value) rec.仕様 = { value: p.row.仕様_1.value };
    if (kind === 'ポスティング' && r.仕様.value) rec.配布方法 = { value: r.仕様.value };
    var res = await api('/k/v1/record', 'POST', { app: CONF.ORDER_APP, record: rec });
    await syncCost(r.$id.value);
    return res.id;
  }

  // 案件の「発注金額合計（税別）」を発注管理の合計で更新（本番のCustomineと同じ計算）
  async function syncCost(caseId) {
    var os = await getAll(CONF.ORDER_APP, '案件のレコード番号 = ' + caseId, ['発注合計', '印刷発注合計']);
    var sum = os.reduce(function (s, o) { return s + (Number(o.発注合計.value) || 0) + (Number(o.印刷発注合計.value) || 0); }, 0);
    await api('/k/v1/record', 'PUT', { app: CASE_APP, id: caseId, record: { 発注金額合計_税別: { value: sum } } });
  }

  // ---------- メール ----------
  // 新しいタブでレコードを開いたあと、Kmailerのテンプレートを自動で選ぶための目印（60秒だけ有効）
  function setOpenTpl(app, id, tpl) {
    try { localStorage.setItem('erimaOpenTpl', JSON.stringify({ app: String(app), id: String(id), tpl: tpl, at: Date.now() })); } catch (e) { /* 使えないときは手でテンプレートを選ぶ */ }
  }
  function takeOpenTpl(app, id) {
    try {
      var o = JSON.parse(localStorage.getItem('erimaOpenTpl') || 'null');
      if (o && o.app === String(app) && o.id === String(id) && Date.now() - o.at < 60000) { localStorage.removeItem('erimaOpenTpl'); return o.tpl; }
    } catch (e) { /* noop */ }
    return null;
  }
  // 新しいタブは押した瞬間に開いておき、準備ができたら行き先を入れる（あとから開くとポップアップとして止められるため）
  function openTab(w, url) {
    if (w && !w.closed) w.location.href = url; else window.open(url, '_blank');
  }
  // ---------- MF請求書（2026-11-17 詳細画面の「請求書（MF）」パネルを一覧へ） ----------
  // 発行：見積管理(182)にMF見積書があれば変換、なければ案件明細から作成（GAS経由。GAS_URL／GAS_SECRETは業務システム設定(211)）
  var BILL = { QUOTE_APP: 182, SETTINGS_APP: 211, BASE: 'https://invoice.moneyforward.com/billings/' };
  var BILL_SETTINGS = null;
  var EXCISE = { '10%': 'ten_percent', '8%': 'eight_percent', '8%(軽減税率)': 'eight_percent_as_reduced_tax_rate', '5%': 'five_percent', '非課税': 'untaxable', '不課税': 'non_taxable', '免税': 'tax_exemption' };
  function fv(r, c) { return r[c] && r[c].value != null ? r[c].value : ''; }
  async function billGas(action, data) {
    if (!BILL_SETTINGS) {
      var s = {}, res = await api('/k/v1/records', 'GET', { app: BILL.SETTINGS_APP, query: 'limit 50' });
      res.records.forEach(function (x) { s[x.setting_key.value] = String(x.setting_value.value || '').trim(); });
      BILL_SETTINGS = s;
    }
    var S = BILL_SETTINGS;
    if (!S.GAS_URL || !S.GAS_SECRET || /^PASTE/.test(S.GAS_SECRET)) throw new Error('業務システム設定の GAS_URL / GAS_SECRET が入っていません');
    var j = await (await fetch(S.GAS_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(Object.assign({ action: action, secret: S.GAS_SECRET }, data)) })).json();
    if (!j.ok) throw new Error(j.message || 'うまくいきませんでした');
    return j;
  }
  async function findMfQuote(no) {
    if (!no) return null;
    try {
      var res = await api('/k/v1/records', 'GET', { app: BILL.QUOTE_APP, query: 'project_number = "' + no + '" order by $id desc limit 5' });
      for (var i = 0; i < res.records.length; i++) {
        var q = res.records[i], id = fv(q, 'mf_quote_id');
        if (!id) { var m = String(fv(q, 'mf_quotation_link')).match(/\/quotes\/([A-Za-z0-9_-]+)/); id = m ? m[1] : ''; }
        if (id) return { quoteId: id, recordId: q.$id.value };
      }
    } catch (e) { /* noop */ }
    return null;
  }
  function buildBill(rec) {
    var now = new Date(), pay = fv(rec, '支払方法');
    var due = pay === '都度支払い' ? new Date(now.getFullYear(), now.getMonth(), now.getDate() + 7) : new Date(now.getFullYear(), now.getMonth() + 2, 0);
    var items = (fv(rec, '案件明細') || []).map(function (row) { return row.value; })
      .filter(function (x) { return fv(x, '企画名') || fv(x, '作業区分'); })
      .map(function (x) {
        return { name: fv(x, '企画名') || fv(x, '作業区分'), detail: [fv(x, '品目詳細'), fv(x, '帳票用備考')].filter(Boolean).join('\n'),
          unit: fv(x, '単位'), quantity: Number(fv(x, '数量') || 0), price: Number(fv(x, '単価') || 0),
          excise: EXCISE[fv(x, '消費税') || '10%'] || 'ten_percent', delivery_date: fv(x, '完了日') || fv(x, '納品日') || '' };
      });
    var sales = items.map(function (i) { return i.delivery_date; }).filter(Boolean).sort().pop() || fv(rec, 'project_end_date') || ymd(now);
    return { projectRecordId: rec.$id.value, projectNumber: fv(rec, 'project_number'), departmentId: fv(rec, 'department_id'), partnerId: fv(rec, 'partner_id'),
      partnerName: fv(rec, 'name_partner'), title: fv(rec, 'project_name'), billingDate: ymd(now), dueDate: ymd(due), salesDate: sales, paymentMethod: pay, items: items,
      prefecture: fv(rec, '都道府県') };
  }
  function isUrl(s) { return /^https?:\/\/\S+$/.test(String(s || '').trim()); }
  // ---------- 2026-11-17 案件入力の補助（URL・文章 → 案件明細） ----------
  function guessKind(s) {
    if (/折込|新聞/.test(s)) return '新聞折込';
    if (/ポスティング|配布|投函/.test(s)) return 'ポスティング';
    if (/デザイン|制作|作成|版下/.test(s)) return 'デザイン';
    if (/印刷|プリント/.test(s)) return '印刷';
    if (/街頭|手配り|ティッシュ/.test(s)) return '街頭配布';
    return 'その他';
  }
  function quoteItemsToRows(items) {
    return (items || []).map(function (row) {
      var x = row.value, g = function (c) { return x[c] ? (x[c].value == null ? '' : x[c].value) : ''; };
      return { 企画名: g('items_name'), 作業区分: g('作業区分'), 仕様_1: g('仕様'), 納品日: g('納品日'), 開始日: g('開始希望日'), 完了日: g('完了希望日'),
        エリア_0: g('エリア'), サイズ: g('サイズ'), 数量: g('quantity'), 単位: g('unit'), 単価: g('unit_price'), 発注単価: g('発注単価'),
        印刷原価: g('印刷原価'), 帳票用備考: g('案件備考'), 消費税: g('excise') || '10%', 品目詳細: g('detail') };
    }).filter(function (o) { return o.企画名 || o.作業区分 || o.数量; });
  }
  // ---------- 2026-11-17 文章（自然文）から案件を読む ----------
  // 例）コモダ印刷菰田様のプリンス新学院テスト入力校で18000部を立川市に3円を11/20納品、11/23～28配布で3円請け、サンウェーブへ1.8円発注です
  async function parseSentence(text) {
    var s = String(text || '')
      .replace(/[０-９．，＠：／（）]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); })
      .replace(/　/g, ' ').replace(/\s+/g, ' ').trim();
    var mq = s.match(/([\d,]+)\s*(部|枚)/);
    if (!mq || !/(納品|配布|投函|折込|発注|請け|受け|受注)/.test(s)) return null;
    var qty = Number(mq[1].replace(/,/g, ''));
    var unit = mq[2];
    var t0 = new Date();
    var mkDate = function (m, d) {
      m = Number(m); d = Number(d);
      if (!m || !d) return '';
      var y = t0.getFullYear();
      var dt = new Date(y, m - 1, d);
      if (dt < new Date(t0.getFullYear(), t0.getMonth() - 2, t0.getDate())) dt = new Date(y + 1, m - 1, d);
      return dt.getFullYear() + '-' + ('0' + (dt.getMonth() + 1)).slice(-2) + '-' + ('0' + dt.getDate()).slice(-2);
    };
    var out = {};
    var mDel = s.match(/(\d{1,2})\/(\d{1,2})\s*(?:に|日)?\s*納品/);
    if (mDel) out.納品日 = mkDate(mDel[1], mDel[2]);
    var mDist = s.match(/(\d{1,2})\/(\d{1,2})\s*[～~〜\-ー－]\s*(?:(\d{1,2})\/)?(\d{1,2})\s*(?:日)?\s*(?:に|で|の)?\s*(?:配布|投函|折込|ポスティング)/);
    if (mDist) {
      out.開始日 = mkDate(mDist[1], mDist[2]);
      out.完了日 = mkDate(mDist[3] || mDist[1], mDist[4]);
      if (out.完了日 && out.開始日 && out.完了日 < out.開始日) out.完了日 = mkDate(Number(mDist[3] || mDist[1]) + 1, mDist[4]);
    } else {
      var mOne = s.match(/(\d{1,2})\/(\d{1,2})\s*(?:に|で)?\s*(?:配布|投函|折込)/);
      if (mOne) out.完了日 = mkDate(mOne[1], mOne[2]);
    }
    // 発注先と発注単価（「サンウェーブへ1.8円発注」「サンウェーブに@1.8で発注」）
    var orderName = '', orderPrice = '';
    var mOrd = s.match(/([^\s、,。]+?)\s*(?:へ|に|さんへ|さんに)\s*@?\s*([\d.]+)\s*円?\s*(?:で)?\s*発注/);
    if (mOrd) { orderName = mOrd[1].replace(/^(?:で|、)/, ''); orderPrice = mOrd[2]; }
    var sNoOrd = mOrd ? s.replace(mOrd[0], '') : s;
    // 受注単価（「3円請け」優先、なければ最初の「〇円」「@〇」）
    var price = '';
    var mSell = sNoOrd.match(/@?\s*([\d.]+)\s*円\s*(?:で)?\s*(?:請け|受け|受注)/) || sNoOrd.match(/@\s*([\d.]+)/) || sNoOrd.match(/([\d.]+)\s*円/);
    if (mSell) price = mSell[1];
    // 取引先・案件名（「〇〇様の△△で」）
    var partnerHint = '', person = '', projectName = '';
    var mHead = s.match(/^(.+?)(?:様|さま|さん|御中)\s*の\s*(.+?)\s*(?:で|を|、|,|に)/);
    if (mHead) { partnerHint = mHead[1].trim(); projectName = mHead[2].trim(); }
    // エリア（市区町村）
    var mArea = sNoOrd.replace(partnerHint, '').replace(projectName, '').match(/([^\s\d、,。をにでのへはがとも@円部枚.]{1,7}?[都道府県市区町村])(?:に|で|の|へ|、|\s|$)/);
    var area = mArea ? mArea[1] : '';
    var size = (s.match(/([AB][0-9](?:変形)?)/) || [])[1] || '';
    var kind = guessKind(sNoOrd.replace(partnerHint, ''));
    var spec = '';
    if (kind === 'ポスティング') {
      if (/集合/.test(s)) spec = '集合限定配布';
      else if (/戸建/.test(s)) spec = '戸建限定配布';
      else if (/事業所/.test(s)) spec = '事業所限定配布';
      else if (/エリアフリー/.test(s)) spec = 'エリアフリー';
      else if (/軒並み/.test(s)) spec = '軒並み配布';
    }
    var row = { 作業区分: kind, 数量: qty, 単位: unit === '枚' && kind !== '印刷' ? '部' : unit, 単価: price, エリア_0: area, サイズ: size };
    if (spec) row.仕様_1 = spec;
    Object.keys(out).forEach(function (k) { if (out[k]) row[k] = out[k]; });
    if (orderName) {
      var comp = orderName;
      try {
        var q = orderName.replace(/"/g, '').replace(/^(株式会社|有限会社)/, '').replace(/(株式会社|有限会社)$/, '');
        var mr = await api('/k/v1/records', 'GET', { app: CONF.MASTER_APP, query: '会社名 like "' + q + '" or 省略名 like "' + q + '" limit 5', fields: ['会社名'] });
        if (mr.records.length) comp = mr.records[0].会社名.value;
      } catch (e) { /* マスタにないときは書いた名前のまま */ }
      row.発注先 = comp;
      if (orderPrice) row.発注単価 = orderPrice;
    }
    return { from: '文章', rows: [row], partnerHint: partnerHint, projectName: projectName, orderNote: orderName ? ('発注先：' + row.発注先 + (orderPrice ? ' @' + orderPrice : '')) : '' };
  }
  // 取引先の候補を「〇〇印刷菰田」→「〇〇印刷」のように短くしながら顧客管理で探す
  async function findPartner(hint) {
    var h = String(hint || '').replace(/"/g, '').replace(/^(株式会社|有限会社)/, '').trim();
    for (var len = h.length; len >= 2; len--) {
      var q = h.slice(0, len);
      var res = await api('/k/v1/records', 'GET', { app: CONF.CUSTOMER_APP, query: 'name like "' + q + '" or name_kana like "' + q + '" order by 更新日時 desc limit 5', fields: ['$id', 'name'] });
      if (res.records.length) return { list: res.records, rest: h.slice(len).trim(), q: q };
    }
    return null;
  }
  async function readAssist(text) {
    var s = String(text || '').trim();
    var mQ = s.match(/moneyforward\.com\/quotes\/([A-Za-z0-9_-]+)/);
    var mK = s.match(/\/k\/182\/show#record=(\d+)/);
    if (mQ || mK) {
      var rec;
      if (mK) rec = (await api('/k/v1/record', 'GET', { app: 182, id: mK[1] })).record;
      else {
        var res = await api('/k/v1/records', 'GET', { app: 182, query: 'mf_quote_id = "' + mQ[1] + '" order by $id desc limit 1' });
        if (!res.records.length) res = await api('/k/v1/records', 'GET', { app: 182, query: 'mf_quotation_link like "' + mQ[1] + '" order by $id desc limit 1' });
        if (!res.records.length) throw new Error('このMF見積書の見積が見積管理(182)に見つかりません');
        rec = res.records[0];
      }
      return { from: '見積管理 No.' + rec.$id.value, rows: quoteItemsToRows(rec.items ? rec.items.value : []), quote: rec };
    }
    var sen = await parseSentence(s);
    if (sen) return sen;
    var items = parseBillText(s);
    return { from: '文章', rows: items.map(function (it) {
      var src = it.name || '';
      var kind = guessKind(src);
      var area = (src.split(/[\s　、,・]+/).filter(function (w) { return /[都道府県市区町村]$/.test(w) && w.length >= 2; })[0]) || '';
      var size = (src.match(/([AB][0-9](?:変形)?)/) || [])[1] || '';
      var o = { 作業区分: kind, 数量: it.quantity, 単位: it.unit || (kind === '印刷' ? '枚' : '部'), 単価: it.price, エリア_0: area, サイズ: size };
      if (['ポスティング', '新聞折込', '印刷'].indexOf(kind) < 0) o.企画名 = src;
      return o;
    }) };
  }
  // ---------- 2026-11-17 一覧から新規案件（入力補助だけで作る） ----------
  // ---------- 2026-11-18 案件を複製（期間だけ空にして、ほかの内容は引き継ぐ） ----------
  //  引き継がない：納品日・開始日・完了日、発注（発注管理のレコード）、メール送信・請求・入金・完了報告などの状況
  var DUP_SKIP = { エリア表: 1, 入稿確認: 1, 注文メール対象外: 1, メール送信履歴: 1, project_number: 1, お問い合わせNoコピーフィールド: 1, 営業管理のレコードNo: 1, 入金: 1, 請求データ: 1, 注文書送付: 1, 報告書送付: 1, 報告メール送付_0: 1, 納品連絡: 1,
    注文メール送信日時: 1, mf_billing_url: 1, mf_billing_share_url: 1, mf_billing_id: 1, invoice_list: 1, quotation_list: 1, 完了報告: 1, 注文書ファイル: 1, 注文書ファイル名: 1, 納品画像: 1,
    再送表示: 1, 再送案内: 1, 注文内容まとめ: 1, 合計金額表示: 1, 請求年月キー: 1, 反響数_0: 1, QR読み込み数: 1, 発注金額合計_税別: 1, 発注管理URL: 1,
    project_start_date: 1, project_end_date: 1, 納品日メール記載用: 1, 案件明細: 1 };
  var DUP_TYPES = { SINGLE_LINE_TEXT: 1, MULTI_LINE_TEXT: 1, RICH_TEXT: 1, NUMBER: 1, DROP_DOWN: 1, RADIO_BUTTON: 1, CHECK_BOX: 1, MULTI_SELECT: 1, LINK: 1, DATE: 1, TIME: 1, DATETIME: 1,
    USER_SELECT: 1, ORGANIZATION_SELECT: 1, GROUP_SELECT: 1, FILE: 1 };
  var DUP_BUSY = false;
  async function dupFiles(list) {
    var keys = [];
    for (var i = 0; i < (list || []).length; i++) {
      var f = list[i];
      var blob = await (await fetch('/k/v1/file.json?fileKey=' + encodeURIComponent(f.fileKey), { headers: { 'X-Requested-With': 'XMLHttpRequest' } })).blob();
      keys.push({ fileKey: await uploadFile(new File([blob], f.name, { type: f.contentType })) });
    }
    return keys;
  }
  async function dupValue(prop, cur) {
    var tp = prop.type, v = cur.value;
    if (tp === 'FILE') return await dupFiles(v);
    if (tp === 'USER_SELECT' || tp === 'ORGANIZATION_SELECT' || tp === 'GROUP_SELECT') return (v || []).map(function (u) { return { code: u.code }; });
    if ((tp === 'NUMBER' || tp === 'DATE' || tp === 'TIME' || tp === 'DATETIME') && (v === '' || v === undefined)) return null;
    if ((tp === 'DROP_DOWN' || tp === 'RADIO_BUTTON') && v && prop.options && !prop.options[v]) return undefined; // 今は無い選択肢は入れない
    return v;
  }
  // 複製するときに、新しい案件の納品日・配布開始日・配布完了日を先に入れてもらう（明細ごと）
  function dupAskDates(r0, sub) {
    return new Promise(function (resolve) {
      var rows = r0.案件明細.value || [];
      var bg = el('div', { class: 'eo-modal-bg' }), m = el('div', { class: 'eo-modal' }); bg.appendChild(m);
      var done = function (v) { document.body.removeChild(bg); resolve(v); };
      var COLS = [['納品日', '納品日'], ['開始日', '配布開始日'], ['完了日', '配布完了日']];
      m.appendChild(el('h3', { text: '案件を複製する　' + (r0.project_name.value || '') }));
      m.appendChild(el('div', { class: 'eo-note', text: '新しい案件の日付を入れてください。明細（内容・数量・エリアなど）は引き継ぎますが、発注先・発注単価は引き継ぎません（添付ファイル、発注、メール送信・請求・入金などの状況も引き継ぎません）。数量やエリアを確定させたあと、発注先を選んでください。' }));
      var inps = rows.map(function (row, i) {
        var v = row.value, o = {};
        m.appendChild(el('div', { style: 'margin-top:12px;font-weight:bold', text: (rows.length > 1 ? '明細' + (i + 1) + '　' : '') + ((v.企画名 && v.企画名.value) || (v.作業区分 && v.作業区分.value) || '') }));
        m.appendChild(el('div', { class: 'eo-grid' }, COLS.map(function (c) {
          var inp = el('input', { type: 'date' });
          o[c[0]] = inp;
          if (i === 0) inp.addEventListener('change', function () { inps.forEach(function (x, k) { if (k > 0 && !x[c[0]].value) x[c[0]].value = inp.value; }); }); // 1つ目の日付を、空いているほかの明細にも入れる
          return el('div', null, [el('label', { text: c[1] + (sub[c[0]] && sub[c[0]].required ? '（必須）' : '') }), inp]);
        })));
        return o;
      });
      var msg = el('div', { class: 'eo-red', style: 'margin-top:8px' });
      m.appendChild(msg);
      var ok = el('button', { class: 'eo-btn pri', text: '複製する', onclick: function () {
        var out = inps.map(function (x) { return { 納品日: x.納品日.value, 開始日: x.開始日.value, 完了日: x.完了日.value }; });
        for (var i = 0; i < out.length; i++) {
          var lbl = out.length > 1 ? '明細' + (i + 1) + 'の' : '';
          for (var q = 0; q < COLS.length; q++) if (sub[COLS[q][0]] && sub[COLS[q][0]].required && !out[i][COLS[q][0]]) { msg.textContent = lbl + COLS[q][1] + 'を入れてください（必須です）'; return; }
          if (out[i].開始日 && out[i].完了日 && out[i].開始日 > out[i].完了日) { msg.textContent = lbl + '配布完了日が配布開始日より前になっています'; return; }
        }
        done(out);
      } });
      m.appendChild(el('div', { class: 'eo-act' }, [el('button', { class: 'eo-btn', text: 'キャンセル', onclick: function () { done(null); } }), ok]));
      document.body.appendChild(bg);
    });
  }
  async function duplicateCase(r0, root) {
    if (DUP_BUSY) return;
    var dates = await dupAskDates(r0, (await loadForm()).案件明細.fields);
    if (!dates) return;
    DUP_BUSY = true;
    toast('複製しています…');
    try {
      var P = await loadForm();
      var r = (await api('/k/v1/record', 'GET', { app: CASE_APP, id: r0.$id.value })).record;
      var dest = {};
      Object.keys(P).forEach(function (k) { if (P[k].lookup) (P[k].lookup.fieldMappings || []).forEach(function (m) { dest[m.field] = true; }); });
      var rec = {}, codes = Object.keys(P);
      for (var i = 0; i < codes.length; i++) {
        var c = codes[i], p = P[c];
        if (DUP_SKIP[c] || dest[c] || !DUP_TYPES[p.type] || p.type === 'FILE' || !r[c]) continue; // 添付ファイルは引き継がない
        var nv = await dupValue(p, r[c]);
        if (nv !== undefined) rec[c] = { value: nv };
      }
      var sub = P.案件明細.fields, an = null, rowsNew = [], DATES = { 納品日: 1, 開始日: 1, 完了日: 1 };
      try { an = analyze(r0); } catch (e) { console.error(e); }
      var src = r.案件明細.value || [];
      for (var j = 0; j < src.length; j++) {
        var row = src[j], v = {}, sc = Object.keys(sub);
        for (var q = 0; q < sc.length; q++) {
          var code = sc[q], sp = sub[code];
          if (sp.type === 'CALC' || !DUP_TYPES[sp.type] || sp.type === 'FILE' || !row.value[code]) continue;
          if (DATES[code]) { v[code] = { value: (dates[j] && dates[j][code]) || null }; continue; }
          if (code === '更新キー' || code === '日程表示' || code === '入稿URL1' || code === '入稿URL2' || code === '発注先' || code === '発注単価' || code === '印刷発注先' || code === '印刷原価') { v[code] = { value: '' }; continue; }
          var sv = await dupValue(sp, row.value[code]);
          if (sv !== undefined) v[code] = { value: sv };
        }
        // 指示書「別送済」は新しい案件ではまだ送っていないので、未対応に戻す
        if (v.詳細オプション) { var op = optParse(v.詳細オプション.value || ''); if (op.指示書) { delete op.指示書; v.詳細オプション = { value: optStr(op) }; } }
        // 2026-12-11 協力会社・発注単価の自動引き継ぎは廃止（上のスキップ条件で発注先・発注単価・印刷発注先・印刷原価を空にしている）
        //         // 企画名（自動のもの）は新しい日付に合わせて作り直す
        if (!nameLocked(row, r0)) { try { var nk = autoKikaku(v, r); if (nk) v.企画名 = { value: nk }; } catch (e) { console.error(e); } }
        rowsNew.push({ value: v });
      }
      rec.案件明細 = { value: rowsNew };
      var dS = dates.map(function (d) { return d.開始日; }).filter(Boolean).sort(), dE = dates.map(function (d) { return d.完了日; }).filter(Boolean).sort();
      if (P.project_start_date && dS.length) rec.project_start_date = { value: dS[0] };
      if (P.project_end_date && dE.length) rec.project_end_date = { value: dE[dE.length - 1] };
      rec.状態 = { value: '受注' };
      rec.注文日 = { value: ymd(today()) };
      if (rec.project_status && rec.project_status.value === '失注') delete rec.project_status;
      applyDerived(rec, rowsNew.map(function (x) { return x.value; }), P);
      var created = null, number = null;
      for (var tries = 0; tries < 3 && !created; tries++) {
        number = await nextProjectNumber();
        rec.project_number = { value: number };
        try { created = await api('/k/v1/record', 'POST', { app: CASE_APP, record: rec }); }
        catch (e) { var tx = JSON.stringify(e.errors || e.message || e); if (!(/project_number|重複/.test(tx)) || tries === 2) throw new Error((e.message || '') + ' ' + tx.slice(0, 400)); }
      }
      toast('複製しました（No ' + number + '）。数量やエリアを変える場合は、このまま直してください');
      openOnly(created.id);
      STATE.editing[created.id] = true;
      await loadData(); render(root);
      setTimeout(function () {
        var a = root.querySelector('.eo-name a[href$="record=' + created.id + '"]');
        if (a) a.closest('.eo-case').scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 200);
    } catch (e) {
      console.error(e);
      window.alert('複製できませんでした：' + ((e && e.message) || e));
    }
    DUP_BUSY = false;
  }
  // ---------- 2026-11-18 履歴：誰が立ち上げ、誰がいつどこを編集したか／メールをいつ誰が送ったか ----------
  function stampNow() {
    var d = new Date(), z = function (n) { return ('0' + n).slice(-2); };
    return d.getFullYear() + '/' + z(d.getMonth() + 1) + '/' + z(d.getDate()) + ' ' + z(d.getHours()) + ':' + z(d.getMinutes());
  }
  async function logMail(caseId, kind, info) {
    if (!caseId) return;
    try {
      var cur = (await api('/k/v1/record', 'GET', { app: CASE_APP, id: caseId })).record.メール送信履歴;
      if (!cur) return;
      var line = stampNow() + '｜' + (kintone.getLoginUser().name || '') + '｜' + kind + (info ? '｜' + info : '');
      await api('/k/v1/record', 'PUT', { app: CASE_APP, id: caseId, record: { メール送信履歴: { value: (cur.value ? cur.value + '\n' : '') + line } } });
    } catch (e) { console.error(e); }
  }
  // kintoneの変更履歴（レコード画面の「変更履歴」と同じもの）を読む
  async function getChanges(app, id, maxPages) {
    var out = [], rev = null;
    for (var p = 0; p < (maxPages || 20); p++) {
      var res = await fetch('/k/api/app/' + app + '/record/' + id + '/getChange.json', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
        body: JSON.stringify({ size: 10, revision: rev, __REQUEST_TOKEN__: kintone.getRequestToken() }) });
      var j = await res.json();
      if (!j.result) throw new Error(j.message || '変更履歴を取得できませんでした');
      var cs = j.result.changes || [];
      out = out.concat(cs);
      if (!j.result.olderExists || !cs.length) break;
      var nx = Number(cs[cs.length - 1].revision) - 1;
      if (!(nx >= 1)) break;
      rev = String(nx);
    }
    return out;
  }
  function histVal(fd) {
    if (!fd) return '';
    var s = '';
    if (fd.values) s = fd.values.map(function (x) { return x.name || x.value || x.code || ''; }).join('、');
    else if (fd.value && fd.value.value !== undefined && fd.value.value !== null) s = String(fd.value.value);
    if (fd.type === 'DATETIME' && s) { try { s = new Date(s).toLocaleString(); } catch (e) { /* noop */ } }
    s = s.replace(/\s+/g, ' ').trim();
    return s.length > 70 ? s.slice(0, 70) + '…' : s;
  }
  var HIST_NOISE = /メール用|自動|^署名|^社内担当者名|請求年月キー|通知タイトル|更新キー|詳細オプション|行番号/;
  async function openHistory(r) {
    mailModalCss();
    var ov = el('div', { class: 'eo-mm-ov' });
    var esc = function (e) { if (e.key === 'Escape') close(); };
    function close() { ov.remove(); document.removeEventListener('keydown', esc); }
    document.addEventListener('keydown', esc);
    ov.addEventListener('click', function (e) { if (e.target === ov) close(); });
    var bd = el('div', { class: 'eo-ct-bd', style: 'overflow:auto;max-height:76vh' }, [el('div', { class: 'eo-note', text: '読み込み中…' })]);
    ov.appendChild(el('div', { class: 'eo-ct-box', style: 'width:min(900px,96vw)' }, [
      el('div', { class: 'eo-mm-hd' }, [
        el('div', null, [el('b', { text: '🕘 履歴' }), el('div', { class: 'eo-mm-info', text: (r.project_number ? r.project_number.value + ' ' : '') + (r.project_name.value || '') })]),
        el('button', { class: 'eo-mm-x', title: '閉じる', text: '×', onclick: close })
      ]),
      bd
    ]));
    document.body.appendChild(ov);
    var dt = function (s) { try { return new Date(s).toLocaleString(); } catch (e) { return s || ''; } };
    var head = function (text) { return el('div', { style: 'font-weight:bold;margin:14px 0 6px;padding-bottom:3px;border-bottom:2px solid #FFB200', text: text }); };
    try {
      var id = r.$id.value;
      var rec = (await api('/k/v1/record', 'GET', { app: CASE_APP, id: id })).record;
      var all = [];
      (await getChanges(CASE_APP, id, 30)).forEach(function (c) { all.push({ src: '案件', c: c }); });
      var seen = {};
      var ords = (CACHE.orders[id] || []).map(function (o) { return o.$id.value; }).filter(function (x) { if (seen[x]) return false; seen[x] = true; return true; });
      for (var i = 0; i < ords.length; i++) {
        try { (await getChanges(CONF.ORDER_APP, ords[i], 10)).forEach(function (c) { all.push({ src: '発注No.' + ords[i], c: c }); }); } catch (e) { console.error(e); }
      }
      all.sort(function (a, b) { return String(b.c.date).localeCompare(String(a.c.date)); });
      bd.innerHTML = '';
      // 1) 立ち上げ
      bd.appendChild(head('立ち上げ（この案件を入力した人）'));
      bd.appendChild(el('div', null, [el('b', { text: (rec.作成者 && rec.作成者.value ? rec.作成者.value.name : '—') }), '　' + dt(rec.作成日時.value)]));
      // 2) メール送信
      bd.appendChild(head('メールの送信'));
      var logLines = ((rec.メール送信履歴 && rec.メール送信履歴.value) || '').split('\n').filter(Boolean).reverse();
      bd.appendChild(el('div', { class: 'eo-note', text: '送った人の記録（2026/11/18以降に、この一覧から送ったもの）' }));
      if (!logLines.length) bd.appendChild(el('div', { text: '記録なし' }));
      logLines.forEach(function (l) { var p = l.split('｜'); bd.appendChild(el('div', null, [p[0] + '　', el('b', { text: p[1] || '' }), '　' + p.slice(2).join('　')])); });
      bd.appendChild(el('div', { class: 'eo-note', style: 'margin-top:8px', text: '送信日時の記録（Kmailerが送信したときに入る日時）' }));
      var sends = [];
      all.forEach(function (x) { (x.c.fields || []).forEach(function (f) { if (/メール送信日時/.test(f.label || '') && histVal(f.newField)) sends.push((f.label || '').replace('送信日時', '') + 'を送信　' + histVal(f.newField) + '　（' + x.src + '）'); }); });
      if (!sends.length) bd.appendChild(el('div', { text: '記録なし' }));
      sends.forEach(function (s) { bd.appendChild(el('div', { text: s })); });
      // 3) 編集履歴
      bd.appendChild(head('編集の履歴（新しい順）'));
      var shown = 0;
      all.forEach(function (x) {
        var c = x.c, lines = [];
        (c.rows || []).forEach(function (rw) { if (rw.oldOrder === -1) lines.push('明細を追加'); else if (rw.newOrder === -1) lines.push('明細を削除'); });
        (c.fields || []).forEach(function (f) {
          // 2026-11-18 タグやリンクで切り替えた印（入稿チェック・注文メールを送らない）も履歴に出す
          var lb0 = f.label || '';
          if (/^入稿確認/.test(lb0)) { lines.push(histVal(f.newField) ? '入稿チェック：「入稿済み」にした' : '入稿チェック：「入稿済み」を取り消した（入稿に戻した）'); return; }
          if (/^注文メール対象外/.test(lb0)) { lines.push(histVal(f.newField) ? '注文メール：「送らない」にした' : '注文メール：「送らない」を取り消した'); return; }
          if (/^要再送/.test(lb0)) { if (histVal(f.newField)) lines.push('発注メール：送信後に添付を変更（再送の印を付けた）'); return; }
          if (f.type === 'CALC' || HIST_NOISE.test(f.label || '')) return;
          var a = histVal(f.oldField), b = histVal(f.newField);
          if (a === b) return;
          lines.push((f.label || '') + '：' + (a || '（空）') + ' → ' + (b || '（空）'));
        });
        if (c.action) lines.push('ステータスを変更');
        if (!lines.length) return;
        shown++;
        bd.appendChild(el('div', { style: 'padding:6px 0;border-bottom:1px solid #eee' }, [
          el('div', null, [dt(c.date) + '　', el('b', { text: (c.creator && c.creator.name) || '' }), el('span', { class: 'eo-note', text: '　' + x.src })]),
          el('div', { style: 'margin-left:14px;color:#444;white-space:pre-wrap', text: lines.join('\n') })
        ]));
      });
      if (!shown) bd.appendChild(el('div', { text: '編集の記録はありません' }));
      bd.appendChild(el('div', { class: 'eo-note', style: 'margin-top:10px', text: '※「ERIMA」は、Kmailerなどの連携が自動で書き込んだものです。メール用の自動項目や計算項目の変化は省いています。' }));
    } catch (e) {
      console.error(e);
      bd.innerHTML = '';
      bd.appendChild(el('div', { class: 'eo-red', text: '履歴を読み込めませんでした：' + ((e && e.message) || e) }));
    }
  }
  async function nextProjectNumber() {
    var res = await api('/k/v1/records', 'GET', { app: CASE_APP, query: 'order by $id desc limit 50', fields: ['project_number'] });
    var max = 0;
    res.records.forEach(function (x) { var m = String(x.project_number.value || '').match(/_(\d+)$/); if (m) max = Math.max(max, Number(m[1])); });
    var n = String(max + 1);
    return ymd(today()).replace(/-/g, '') + '_' + ('000000' + n).slice(-Math.max(6, n.length));
  }
  function openNewCase(root, preset) {
    mailModalCss();
    var st = { partnerId: '', partnerName: '', person: '', staff: null, quote: null, rows: [] };
    var ov = el('div', { class: 'eo-mm-ov' });
    var esc = function (e) { if (e.key === 'Escape') close(); };
    function close() { ov.remove(); document.removeEventListener('keydown', esc); }
    document.addEventListener('keydown', esc);
    var msg = el('div', { class: 'eo-note', style: 'margin-top:6px' });
    // 取引先（顧客管理178から検索）
    var pIn = el('input', { type: 'text', class: 'eo-nc-in', placeholder: '取引先名かフリガナの一部を入力して選ぶ' });
    var pList = el('div', { class: 'eo-nc-cands' });
    var pSel = el('div', { class: 'eo-note' });
    var timer = null;
    function setPartner(id, name) { st.partnerId = id; st.partnerName = name; pIn.value = name; pList.innerHTML = ''; pSel.textContent = id ? '✔ 顧客管理 No.' + id + ' を選びました' : ''; }
    pIn.addEventListener('input', function () {
      st.partnerId = ''; pSel.textContent = '';
      clearTimeout(timer);
      var q = pIn.value.trim().replace(/"/g, '');
      if (!q) { pList.innerHTML = ''; return; }
      timer = setTimeout(async function () {
        try {
          var res = await api('/k/v1/records', 'GET', { app: CONF.CUSTOMER_APP, query: '(name like "' + q + '" or name_kana like "' + q + '") order by 更新日時 desc limit 10', fields: ['$id', 'name'] });
          pList.innerHTML = '';
          if (!res.records.length) pList.appendChild(el('div', { class: 'eo-note', text: '顧客管理に見つかりません（先に顧客管理で登録してください）' }));
          res.records.forEach(function (x) { pList.appendChild(el('button', { type: 'button', class: 'eo-chip', text: x.name.value, onclick: function () { setPartner(x.$id.value, x.name.value); } })); });
        } catch (e) { /* noop */ }
      }, 250);
    });
    var nIn = el('input', { type: 'text', class: 'eo-nc-in', placeholder: '例）〇〇様 見学会2612' });
    var prev = el('div');
    function drawPrev() {
      prev.innerHTML = '';
      if (!st.rows.length) return;
      var tb = el('table', { class: 'eo-nc-tb' }, [el('tr', null, ['作業区分', '企画名', 'エリア', 'サイズ', '数量', '単価', ''].map(function (h) { return el('th', { text: h }); }))]);
      st.rows.forEach(function (o, i) {
        tb.appendChild(el('tr', null, [o.作業区分 || '', o.企画名 || '（自動）', o.エリア_0 || '', o.サイズ || '', num(o.数量) + (o.単位 || ''), o.単価 === '' || o.単価 == null ? '' : '@' + o.単価]
          .map(function (x) { return el('td', { text: String(x) }); })
          .concat([el('td', null, [el('button', { type: 'button', class: 'eo-btn', text: '×', onclick: function () { st.rows.splice(i, 1); drawPrev(); } })])])));
      });
      prev.appendChild(tb);
      prev.appendChild(el('div', { class: 'eo-note', text: '細かい内容（仕様・日程など）は、作成後に一覧の案件をダブルクリックして直せます' }));
    }
    // 2026-11-17 先方担当（取引先の担当者）
    var perIn = el('input', { type: 'text', class: 'eo-nc-in', placeholder: '例）菰田（「様」は不要）' });
    perIn.addEventListener('input', function () { st.person = perIn.value.trim(); });
    var assist = assistBox(function (list, mode, res) {
      if (mode === 'replace') st.rows = [];
      st.rows = st.rows.concat(list);
      if (res && res.quote) {
        var q = res.quote, v = function (k) { return q[k] ? q[k].value : ''; };
        st.quote = q;
        if (v('partner_id')) setPartner(v('partner_id'), v('name_partner'));
        if (!nIn.value) nIn.value = v('project_name') || v('title') || '';
        st.person = v('person_name') || ''; perIn.value = st.person;
        var sf = (v('案件担当者名') || []).map(function (u) { return { code: u.code }; });
        st.staff = sf.length ? sf : null;
        if (v('project_number')) { msg.className = 'eo-red'; msg.textContent = '⚠ この見積はすでに案件化されています（No ' + v('project_number') + '）。重ねて作らないよう確認してください'; }
      }
      // 2026-11-17 文章から読んだ取引先・案件名・日程・発注先を反映
      if (res && res.partnerHint && !st.partnerId) {
        findPartner(res.partnerHint).then(function (fp) {
          if (!fp) { pIn.value = res.partnerHint; pIn.dispatchEvent(new Event('input')); return; }
          if (fp.list.length === 1) setPartner(fp.list[0].$id.value, fp.list[0].name.value);
          else { pIn.value = fp.q; pIn.dispatchEvent(new Event('input')); }
          if (fp.rest && !st.person) { st.person = fp.rest.replace(/(様|さま|さん)$/, ''); perIn.value = st.person; }
        }).catch(function () { /* noop */ });
      }
      if (res && res.projectName && !nIn.value) nIn.value = res.projectName;
      if (res && res.from === '文章' && list[0]) {
        var r0 = list[0], info = [];
        if (r0.納品日) info.push('納品 ' + md(r0.納品日));
        if (r0.開始日 || r0.完了日) info.push('配布 ' + (r0.開始日 ? md(r0.開始日) + '〜' : '') + md(r0.完了日));
        if (res.orderNote) info.push(res.orderNote + '（作成後、一覧の［発注］を押すと入った状態で開きます）');
        if (info.length) { msg.className = 'eo-note'; msg.textContent = '読み取り：' + info.join('／'); }
      }
      drawPrev();
    });
    var go = el('button', { class: 'eo-btn pri', text: 'この内容で反映する' });
    go.addEventListener('click', async function () {
      msg.className = 'eo-red';
      if (!st.partnerId) { msg.textContent = '取引先を候補から選んでください'; return; }
      if (!nIn.value.trim()) { msg.textContent = '案件名を入れてください'; return; }
      go.disabled = true; go.textContent = '反映中…'; msg.className = 'eo-note'; msg.textContent = '反映しています…';
      try {
        var P = await loadForm(), sub = P.案件明細.fields;
        var rows = st.rows.map(function (o) {
          var v = {};
          Object.keys(o).forEach(function (k) { if (sub[k] && o[k] !== '' && o[k] != null && (!sub[k].options || sub[k].options[o[k]])) v[k] = { value: o[k] }; });
          if (!v.消費税) v.消費税 = { value: '10%' };
          if (!v.単位) v.単位 = { value: '部' };
          if (!v.企画名) { var tmp = {}; Object.keys(v).forEach(function (k) { tmp[k] = { value: v[k].value }; }); v.企画名 = { value: autoKikaku(tmp, { 注文日: { value: ymd(today()) } }) || '' }; }
          return { value: v };
        });
        var rec = {
          顧客コード: { value: st.partnerId }, name_partner: { value: st.partnerName }, project_name: { value: nIn.value.trim() },
          person_name: { value: (perIn.value || st.person || '').trim() }, user_name: { value: st.staff || [{ code: kintone.getLoginUser().code }] },
          状態: { value: '受注' }, 注文日: { value: ymd(today()) }, 案件明細: { value: rows }
        };
        // 2026-11-17 顧客管理で選んだ担当者の連絡先も入れる（氏名を変えていなければ）
        if (st.preset && String(st.preset.partnerId) === String(st.partnerId)) {
          var pz = st.preset;
          var put = function (k, val) { if (P[k] && val != null && val !== '' && (!P[k].options || P[k].options[val])) rec[k] = { value: val }; };
          put('partner_link', location.origin + '/k/' + CONF.CUSTOMER_APP + '/show#record=' + pz.partnerId);
          if (pz.person_name && rec.person_name.value === pz.person_name) {
            put('department_id', pz.rowId); put('ご担当者名', pz.person_name);
            put('担当者メールアドレス', pz.email); put('電話番号', pz.tel); put('携帯番号', pz.mobile);
            put('zip', pz.zip); put('prefecture', pz.prefecture); put('address1', pz.address1); put('address2', pz.address2);
            put('department_name', pz.department_name); put('person_title', pz.person_title);
            put('CCまとめ', pz.ccAll); put('請求書送付メール', pz.invoiceMail);
            (pz.cc || []).forEach(function (c, i) { put('関係者_CC' + (i + 1), c.name); put('メールアドレス_' + i, c.email); });
          }
        }
        if (st.quote) rec.内容_0 = { value: '☆見積管理 #' + st.quote.$id.value + '（' + ((st.quote.title && st.quote.title.value) || '') + '）から作成しました。' };
        try { applyDerived(rec, (rec.案件明細.value || []).map(function (x) { return x.value; }), P); } catch (e) { console.error(e); }
        var created = null, number = null;
        for (var tries = 0; tries < 3 && !created; tries++) {
          number = await nextProjectNumber();
          rec.project_number = { value: number };
          try { created = await api('/k/v1/record', 'POST', { app: CASE_APP, record: rec }); }
          catch (e) { var tx = JSON.stringify(e.errors || e.message || e); if (!(/project_number|重複/.test(tx)) || tries === 2) throw new Error((e.message || '') + ' ' + tx.slice(0, 300)); }
        }
        if (st.quote && !(st.quote.project_number && st.quote.project_number.value)) {
          try { await api('/k/v1/record', 'PUT', { app: 182, id: st.quote.$id.value, record: { project_number: { value: number }, 状況: { value: '契約' } } }); } catch (e) { console.error(e); }
        }
        close();
        toast('案件を作りました（No ' + number + '）');
        openOnly(created.id);
        await loadData(); render(root);
        setTimeout(function () {
          var a = root.querySelector('.eo-name a[href$="record=' + created.id + '"]');
          if (a) a.closest('.eo-case').scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 200);
      } catch (e) { go.disabled = false; go.textContent = '案件を作成する'; msg.className = 'eo-red'; msg.textContent = '作れませんでした：' + ((e && e.message) || e); }
    });
    ov.appendChild(el('div', { class: 'eo-ct-box', style: 'width:min(880px,96vw)' }, [
      el('div', { class: 'eo-mm-hd' }, [el('b', { text: '＋ 新規案件' }), el('button', { class: 'eo-mm-x', title: '閉じる', text: '×', onclick: close })]),
      el('div', { class: 'eo-ct-bd' }, [
        assist,
        el('div', { class: 'eo-nc-row' }, [el('b', { class: 'eo-nc-lb', text: '取引先' }), el('div', { style: 'flex:1' }, [pIn, pList, pSel])]),
        el('div', { class: 'eo-nc-row' }, [el('b', { class: 'eo-nc-lb', text: '先方担当' }), perIn, el('span', { class: 'eo-note', text: '様', style: 'margin-left:4px' })]), el('div', { class: 'eo-nc-row' }, [el('b', { class: 'eo-nc-lb', text: '案件名' }), nIn]),
        prev,
        el('div', { style: 'display:flex;justify-content:flex-end;gap:8px;margin-top:10px' }, [el('button', { class: 'eo-btn', text: '閉じる', onclick: close }), go]),
        msg
      ])
    ]));
    // 2026-11-17 顧客管理(178)の［＋案件登録］から来たときは取引先・担当者を入れた状態で開く
    if (preset) {
      setPartner(String(preset.partnerId), preset.name);
      if (preset.person_name) { st.person = preset.person_name; perIn.value = preset.person_name; }
      st.preset = preset;
      msg.className = 'eo-note';
      msg.textContent = '顧客管理から：' + preset.name + (preset.person_name ? ' ／ ' + preset.person_name + ' 様' : '（担当者指定なし）') + ' で作成します。案件名を入れてください';
      setTimeout(function () { try { nIn.focus(); } catch (e) { /* noop */ } }, 50);
    }
    document.body.appendChild(ov);
  }

  function assistBox(apply) {
    mailModalCss();
    var ta = el('textarea', { rows: '3', class: 'eo-as-ta', placeholder: 'MF見積書のURL／見積管理のURL／メールや見積の文章を貼り付け\n例）ポスティング 練馬区 10,000部 @4.8　チラシ印刷 A4両面カラー 10,000枚 単価2.1円' });
    var msg = el('span', { class: 'eo-note' });
    var go = async function (mode) {
      msg.className = 'eo-note'; msg.textContent = '読み取り中…';
      try {
        var res = await readAssist(ta.value);
        if (!res.rows.length) throw new Error('明細を読み取れませんでした（「品目 数量部 @単価」の形が読み取りやすいです）');
        apply(res.rows, mode, res);
        msg.textContent = res.from + 'から ' + res.rows.length + '行を読み取りました。内容を確認してください';
      } catch (e) { msg.className = 'eo-red'; msg.textContent = (e && e.message) || String(e); }
    };
    return el('div', { class: 'eo-assist' }, [
      el('div', { class: 'eo-assist-hd', text: '【準備中】入力補助：URLや文章から明細を自動入力（まだ準備中です。読み取り結果は正確でないことがあります）' }),
      ta,
      el('div', { style: 'display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:6px' }, [
        el('button', { type: 'button', class: 'eo-btn pri', text: '読み取って明細に追加', onclick: function () { go('add'); } }),
        el('button', { type: 'button', class: 'eo-btn', text: '今の明細と入れ替える', onclick: function () { if (confirm('今の明細を消して、読み取った内容に入れ替えますか？（保存するまで確定しません）')) go('replace'); } }),
        msg
      ])
    ]);
  }

  // 2026-11-17 文章から明細（品目・数量・単位・単価）を読み取る
  function parseBillText(text) {
    var z2h = function (s) { return s.replace(/[０-９．，＠：]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); }).replace(/\u3000/g, ' '); };
    var n = function (s) { return Number(String(s).replace(/,/g, '')) || 0; };
    var UNITS = '部|枚|件|式|個|本|冊|セット|世帯|箇所|ヶ所|か所|時間|日|回|点|台|名|人|ページ|P';
    var out = [];
    String(text || '').split(/\r?\n/).forEach(function (raw) {
      var s = z2h(raw).trim();
      if (!s || /合計|小計|消費税|税込|総額|振込|お支払/.test(s)) return;
      var qty = null, unit = '', price = null, name = '';
      var mq = s.match(new RegExp('([\\d,]+(?:\\.\\d+)?)\\s*(' + UNITS + ')(?![a-zA-Z])'));
      if (mq) { qty = n(mq[1]); unit = mq[2]; }
      var mp = s.match(/(?:@|単価\s*:?\s*)([\d,]+(?:\.\d+)?)/) || s.match(/([\d,]+(?:\.\d+)?)\s*円\s*\/\s*(?:部|枚|件|個)/);
      if (mp) price = n(mp[1]);
      if (qty == null && price == null) {
        var cols = s.split(/\t|\s{2,}|\s*[|｜]\s*/).map(function (x) { return x.trim(); }).filter(Boolean);
        var nums = cols.map(function (x) { return /^[\d,]+(\.\d+)?円?$/.test(x) ? n(x.replace('円', '')) : null; });
        var idx = nums.map(function (v, i) { return v == null ? -1 : i; }).filter(function (i) { return i >= 0; });
        if (cols.length >= 3 && idx.length >= 2) { name = cols.slice(0, idx[0]).join(' '); qty = nums[idx[0]]; price = nums[idx[1]]; unit = ''; }
        else {
          var ma = s.match(/([\d,]+)\s*円/);
          if (!ma) return;
          qty = 1; unit = '式'; price = n(ma[1]);
        }
      }
      if (price == null) {
        var am = (s.match(/([\d,]+)\s*円/g) || []).map(function (x) { return n(x.replace('円', '')); }).pop();
        price = am && qty ? Math.round(am / qty * 100) / 100 : 0;
      }
      if (qty == null) { qty = 1; unit = unit || '式'; }
      if (!name) {
        var cut = mq ? mq.index : (mp ? mp.index : s.search(/[\d@]/));
        name = (cut > 0 ? s.slice(0, cut) : s).replace(/^[・\-－\*●■□◆◇○\s]+/, '').replace(/[・:：\-－\s]+$/, '').trim();
      }
      out.push({ name: name || '品目', quantity: qty, unit: unit, price: price });
    });
    return out;
  }

  // 2026-11-17 請求書（MF）は案件の行（ピンクの帯）のボタンから小さいウィンドウで操作する
  function billButton(r) {
    mailModalCss();
    // 2026-11-28 発行 → 請求書をメールで送る → 請求書送付済み（請求書メール送信日時で判定）
    var issued = fv(r, 'mf_billing_url'), sent = fv(r, '請求書メール送信日時');
    var label = !issued ? '🧾 請求書を発行' : (sent ? '✔ 請求書送付済み' : '✉ 請求書をメールで送る');
    var b = el('button', { type: 'button', class: 'eo-billbtn' + (issued ? ' is-issued' : '') + (sent ? ' is-done' : ''), title: 'MF請求書の発行・メール送付', text: label });
    b.addEventListener('click', function (ev) {
      ev.preventDefault(); ev.stopPropagation();
      // 2026-11-28 未発行→発行パネル／発行済み→いきなりメール送付画面（URL貼り付け＋CC＋一言）／送付済み→再送
      if (!issued) return openBill(r);
      return openInvoiceMail(r, document.getElementById('eo-root'), null, !!sent);
    });
    b.addEventListener('dblclick', function (ev) { ev.stopPropagation(); });
    return b;
  }
  function openBill(r) {
    mailModalCss();
    var root = document.getElementById('eo-root');
    var ov = el('div', { class: 'eo-mm-ov' });
    var esc = function (e) { if (e.key === 'Escape') close(); };
    function close() { ov.remove(); document.removeEventListener('keydown', esc); }
    document.addEventListener('keydown', esc);
    ov.addEventListener('click', function (e) { if (e.target === ov) close(); });
    ov.appendChild(el('div', { class: 'eo-ct-box', style: 'width:min(960px,96vw)' }, [
      el('div', { class: 'eo-mm-hd' }, [
        el('div', null, [el('b', { text: '🧾 請求書（MF）' }), el('div', { class: 'eo-mm-info', text: (r.project_name.value || '') + ' ／ ' + (r.name_partner.value || '') })]),
        el('button', { class: 'eo-mm-x', title: '閉じる', text: '×', onclick: close })
      ]),
      el('div', { class: 'eo-ct-bd eo-bill-pop' }, [billingPanel(r, root, close)])
    ]));
    document.body.appendChild(ov);
  }
  function billingPanel(r, root, onDone) {
    mailModalCss();
    var note = el('span', { class: 'eo-note' });
    var reload = function () { if (onDone) onDone(); loadData().then(function () { render(root); }); };
    var issued = fv(r, 'mf_billing_url'), share = fv(r, 'mf_billing_share_url');
    var row1 = el('div', { class: 'eo-bill-row' }, [el('b', { class: 'eo-bill-lb', text: '① MF請求書（発行URL）' })]);
    if (issued) {
      row1.appendChild(el('a', { class: 'eo-btn', href: issued, target: '_blank', rel: 'noopener', text: '🧾 MF請求書を開く' }));
    } else {
      var ib = el('button', { class: 'eo-btn pri', text: '🧾 この案件の請求書を発行する' });
      ib.addEventListener('click', async function () {
        try {
          var rec = (await api('/k/v1/record', 'GET', { app: CASE_APP, id: r.$id.value })).record;
          if (fv(rec, 'mf_billing_url')) { note.textContent = 'すでに発行済みです'; reload(); return; }
          // department_id check removed
          var b = buildBill(rec);
          if (!b.items.length) throw new Error('案件明細がありません');
          var quote = await findMfQuote(b.projectNumber);
          var total = b.items.reduce(function (s, i) { return s + i.quantity * i.price; }, 0);
          if (!confirm(['この案件のMF請求書を発行します。よろしいですか？', '', '取引先：' + b.partnerName, '件名：' + b.title,
            '請求日：' + b.billingDate + '　支払期限：' + b.dueDate + '（' + (b.paymentMethod || '支払方法未設定') + '）',
            '金額（税別）：' + yen(total) + '　明細 ' + b.items.length + '行', '作り方：' + (quote ? 'MF見積書から変換' : '案件明細から作成')].join('\n'))) return;
          ib.disabled = true; ib.textContent = '発行中…';
          var res = quote ? await billGas('mfConvertToBilling', { quoteId: quote.quoteId, quoteRecordId: quote.recordId, projectRecordId: b.projectRecordId })
            : await billGas('mfCreateBillingFromProject', { billing: b });
          var bid = res.billingId || '';
          var upd = { mf_billing_id: { value: bid }, mf_billing_url: { value: res.url || (bid ? BILL.BASE + bid : '') } };
          if (res.shareUrl) upd.mf_billing_share_url = { value: res.shareUrl };
          await api('/k/v1/record', 'PUT', { app: CASE_APP, id: b.projectRecordId, record: upd });
          toast('MF請求書を発行しました。送付用の共有リンクはMFで発行して「共有リンクを貼り付け」で保存してください');
          reload();
        } catch (e) {
          ib.disabled = false; ib.textContent = '🧾 この案件の請求書を発行する';
          var m = (e && e.message) || String(e);
          if (/unknown|不明|未対応|action/i.test(m)) m += '（GASに mfCreateBillingFromProject がまだ追加されていない可能性があります）';
          note.className = 'eo-red'; note.textContent = '発行できませんでした：' + m;
        }
      });
      row1.appendChild(ib);
      row1.appendChild(el('span', { class: 'eo-note', text: '都度支払いの案件は、見積管理の［案件化］で自動で入ります' }));
    }
    var row2 = el('div', { class: 'eo-bill-row' }, [el('b', { class: 'eo-bill-lb', text: '② 請求書送付用URL（共有リンク）' })]);
    if (share) {
      row2.appendChild(el('button', { class: 'eo-btn', text: '📎 送付用URLをコピー', onclick: function () {
        navigator.clipboard.writeText(share).then(function () { note.className = 'eo-note'; note.textContent = 'コピーしました'; }, function () { prompt('このURLをコピーしてください', share); });
      } }));
      row2.appendChild(el('span', { class: 'eo-note', style: 'word-break:break-all', text: share }));
    }
    var save = async function (u) {
      try { await api('/k/v1/record', 'PUT', { app: CASE_APP, id: r.$id.value, record: { mf_billing_share_url: { value: u } } }); toast('共有リンクを保存しました'); reload(); }
      catch (e) { note.className = 'eo-red'; note.textContent = '保存できませんでした：' + ((e && e.message) || e); }
    };
    row2.appendChild(el('button', { class: 'eo-btn', text: share ? '📋 共有リンクを貼り直す' : '📋 共有リンクを貼り付け', title: 'MF請求書で「共有リンク」を発行してコピーしてから押してください', onclick: function () {
      var ask = function () {
        var s = prompt('MF請求書の共有リンク（URL）を貼り付けてください', '');
        if (s === null) return;
        if (!isUrl(s)) { note.className = 'eo-red'; note.textContent = 'URLではないようです'; return; }
        save(s.trim());
      };
      if (!navigator.clipboard || !navigator.clipboard.readText) return ask();
      navigator.clipboard.readText().then(function (s) {
        if (isUrl(s) && confirm('クリップボードのURLを送付用URLとして保存します。\n\n' + s.trim())) return save(s.trim());
        ask();
      }, ask);
    } }));
    var head = el('div', { class: 'eo-bill-hd', text: '🧾 請求書（MF）　支払方法：' + (fv(r, '支払方法') || '未設定') });

    // ---- 2026-11-17 URLを貼り付けて自動判定（見積書URL→請求書を発行／請求書URL→発行URL／共有リンク→送付用URL） ----
    var urlIn = el('input', { type: 'text', class: 'eo-bill-in', placeholder: 'MFの見積書・請求書・共有リンクのURLを貼り付け' });
    var urlBtn = el('button', { class: 'eo-btn', text: '読み取る' });
    async function afterIssue(res) {
      var bid = res.billingId || '';
      var upd = { mf_billing_id: { value: bid }, mf_billing_url: { value: res.url || (bid ? BILL.BASE + bid : '') } };
      if (res.shareUrl) upd.mf_billing_share_url = { value: res.shareUrl };
      await api('/k/v1/record', 'PUT', { app: CASE_APP, id: r.$id.value, record: upd });
      toast('MF請求書を発行しました。送付用の共有リンクはMFで発行して貼り付けてください');
      reload();
    }
    function fail(e) { note.className = 'eo-red'; note.textContent = 'できませんでした：' + ((e && e.message) || e); }
    urlBtn.addEventListener('click', async function () {
      var u = urlIn.value.trim();
      if (!isUrl(u)) { note.className = 'eo-red'; note.textContent = 'URLを貼り付けてください'; return; }
      var mS = u.match(/\/billings\/received\//), mQ = u.match(/\/quotes\/([A-Za-z0-9_-]+)/), mB = u.match(/\/billings\/([A-Za-z0-9_-]+)/);
      try {
        if (mS || (!mQ && !mB)) {
          if (!confirm('送付用URL（共有リンク）として保存します。\n\n' + u)) return;
          await api('/k/v1/record', 'PUT', { app: CASE_APP, id: r.$id.value, record: { mf_billing_share_url: { value: u } } });
          toast('共有リンクを保存しました'); reload();
        } else if (mQ) {
          if (fv(r, 'mf_billing_url') && !confirm('この案件はすでに請求書を発行済みです。それでも見積書から新しく請求書を発行しますか？')) return;
          if (!confirm('このMF見積書から請求書を発行します。よろしいですか？\n\n' + u)) return;
          urlBtn.disabled = true; urlBtn.textContent = '発行中…';
          var qr = await api('/k/v1/records', 'GET', { app: BILL.QUOTE_APP, query: 'mf_quote_id = "' + mQ[1] + '" limit 1', fields: ['$id'] }).catch(function () { return { records: [] }; });
          var res = await billGas('mfConvertToBilling', { quoteId: mQ[1], quoteRecordId: qr.records.length ? qr.records[0].$id.value : '', projectRecordId: r.$id.value });
          await afterIssue(res);
        } else {
          if (!confirm('MF請求書（発行URL）として保存します。\n\n' + u)) return;
          await api('/k/v1/record', 'PUT', { app: CASE_APP, id: r.$id.value, record: { mf_billing_url: { value: u }, mf_billing_id: { value: mB[1] } } });
          toast('発行URLを保存しました'); reload();
        }
      } catch (e) { urlBtn.disabled = false; urlBtn.textContent = '読み取る'; fail(e); }
    });
    var row0 = el('div', { class: 'eo-bill-row' }, [el('b', { class: 'eo-bill-lb', text: 'URLを貼り付け' }), urlIn, urlBtn]);

    // ---- 2026-11-28 ③ 請求書をメールで送る（共有リンク＋宛先TO/CC選択＋担当者からの一言 → Kmailer）→ 送信で「請求書送付済み」 ----
    var sentAt = fv(r, '請求書メール送信日時');
    var row3 = el('div', { class: 'eo-bill-row' }, [el('b', { class: 'eo-bill-lb', text: '③ 請求書をメールで送る' })]);
    if (sentAt) {
      row3.appendChild(el('span', { style: 'display:inline-block;padding:3px 10px;border-radius:4px;background:#1e8e3e;color:#fff;font-weight:bold;font-size:12px;white-space:nowrap', text: '✔ 請求書送付済み　' + new Date(sentAt).toLocaleString() }));
      row3.appendChild(el('button', { class: 'eo-btn', text: 'もう一度送る（再送）', onclick: function () { openInvoiceMail(r, root, onDone, true); } }));
    } else if (issued) {
      row3.appendChild(el('button', { class: 'eo-btn pri', text: '✉ 請求書をメールで送る', onclick: function () { openInvoiceMail(r, root, onDone, false); } }));
      row3.appendChild(el('span', { class: 'eo-note', text: '共有リンクの貼り付け・宛先の選択・担当者からの一言 → メール送信に進みます' }));
    } else {
      row3.appendChild(el('span', { class: 'eo-note', text: '先に①で請求書を発行してください' }));
    }

    var parts = [head, row0, row1, row2, row3];
    parts.push(note);
    return el('div', { class: 'eo-bill' }, parts);
  }

  // ---------- 2026-11-28 請求書送付メール：共有リンク・宛先（TO/CC/送らない）・担当者からの一言を決めて Kmailer（★請求書送付メール）へ ----------
  async function openInvoiceMail(r, root, closeParent, resend) {
    mailModalCss();
    var rec;
    try { rec = (await api('/k/v1/record', 'GET', { app: CASE_APP, id: r.$id.value })).record; }
    catch (e) { toast('案件を読み込めませんでした'); return; }
    var gv = function (c) { return rec[c] && rec[c].value != null ? String(rec[c].value) : ''; };
    // 宛先の仕組み：kMailerのメールセット「☆案件管理(180)」は To=担当者メールアドレス / Cc=CCまとめ / Bcc=社内控え で固定。
    // そこでこの画面では TO＝担当者メール（お客様の主担当・固定表示）、CC＝メールアドレス1〜6からチェックで選び CCまとめ に書き込む。
    var toAddr = gv('担当者メールアドレス');
    var toName = gv('ご担当者名') || gv('person_name');
    var ccCands = [];
    ['メールアドレス_0', 'メールアドレス_1', 'メールアドレス_2', 'メールアドレス_3', 'メールアドレス_4', 'メールアドレス_5'].forEach(function (c, i) {
      if (gv(c)) ccCands.push({ addr: gv(c), name: 'CC' + (i + 1) });
    });
    // 2026-11-29 案件側にTOが無い場合は顧客マスタ(178)の「担当者（部門）」から自動補完
    var toFrom = toAddr ? '案件' : '';
    if (!toAddr) {
      var custNo = gv('顧客コード');
      if (custNo) {
        try {
          var cres = await api('/k/v1/records', 'GET', { app: CONF.CUSTOMER_APP, query: 'レコード番号 = "' + custNo + '" limit 1' });
          var crec = (cres.records || [])[0];
          var drows = (crec && crec.department && crec.department.value) || [];
          if (drows.length) {
            var d0 = drows[0].value || {};
            var dv = function (c) { return d0[c] && d0[c].value != null ? String(d0[c].value) : ''; };
            if (dv('email')) { toAddr = dv('email'); toFrom = '顧客マスタ'; }
            if (!toName) toName = dv('person_name');
            ['cc_emails','cc_emails2','cc_emails3','cc_emails4','cc_emails5','cc_emails6'].forEach(function (c, i) {
              var a = dv(c);
              if (a && !ccCands.some(function (x) { return x.addr === a; })) ccCands.push({ addr: a, name: '顧客マスタCC' + (i + 1) });
            });
          }
        } catch (e) { console.error(e); }
      }
    }
    if (!toAddr) { window.alert('宛先メールアドレスが見つかりませんでした。\n案件の「担当者（部門）」のメールアドレス(TO)、または顧客マスタ（取引先）の担当者メールアドレスを登録してください。'); return; }
    var fmtJ = function (v) { if (!v) return ''; var dd = new Date(v); if (isNaN(dd.getTime())) return ''; var p2 = function (n) { return (n < 10 ? '0' : '') + n; }; return dd.getFullYear() + '/' + p2(dd.getMonth() + 1) + '/' + p2(dd.getDate()) + ' ' + p2(dd.getHours()) + ':' + p2(dd.getMinutes()); };
    var prevSent = gv('請求書メール送信日時');
    var ov = el('div', { class: 'eo-mm-ov' });
    function close() { document.removeEventListener('keydown', esc); ov.remove(); }
    function esc(e) { if (e.key === 'Escape') close(); }
    document.addEventListener('keydown', esc);
    var msg = el('span', { class: 'eo-red', style: 'font-size:13px' });
    var urlIn = el('input', { type: 'text', placeholder: 'MF請求書の「共有リンク」URLを貼り付け', style: 'width:100%;box-sizing:border-box;padding:7px 10px;border:1px solid #999;border-radius:6px;font-size:13px;margin-top:4px' });
    urlIn.value = gv('mf_billing_share_url');
    // 2026-12-17 期間・金額などが変わった案件向け：発行済みの請求書を、最新の案件内容で作り直す（再発行）
    var reissueBtn = el('button', { class: 'eo-btn', style: 'align-self:flex-start', text: '🔁 案件の最新内容で請求書を作り直す（再発行）' });
    reissueBtn.addEventListener('click', async function () {
      if (!window.confirm('案件の最新内容（期間・金額など）でMF請求書を作り直します。\n既存の発行URL・共有リンク・送付済み状態はリセットされ、新しい請求書に置き換わります（元の請求書はMF上にそのまま残ります）。\n\nよろしいですか？')) return;
      reissueBtn.disabled = true; reissueBtn.textContent = '再発行中…';
      try {
        var rec2 = (await api('/k/v1/record', 'GET', { app: CASE_APP, id: r.$id.value })).record;
        var b2 = buildBill(rec2);
        if (!b2.items.length) throw new Error('案件明細がありません');
        var quote2 = await findMfQuote(b2.projectNumber);
        var total2 = b2.items.reduce(function (s, i) { return s + i.quantity * i.price; }, 0);
        if (!window.confirm(['この内容で再発行します。よろしいですか？', '', '取引先：' + b2.partnerName, '件名：' + b2.title,
          '請求日：' + b2.billingDate + '　支払期限：' + b2.dueDate + '（' + (b2.paymentMethod || '支払方法未設定') + '）',
          '金額（税別）：' + yen(total2) + '　明細 ' + b2.items.length + '行', '作り方：' + (quote2 ? 'MF見積書から変換' : '案件明細から作成')].join('\n'))) {
          reissueBtn.disabled = false; reissueBtn.textContent = '🔁 案件の最新内容で請求書を作り直す（再発行）';
          return;
        }
        var res2 = quote2 ? await billGas('mfConvertToBilling', { quoteId: quote2.quoteId, quoteRecordId: quote2.recordId, projectRecordId: b2.projectRecordId })
          : await billGas('mfCreateBillingFromProject', { billing: b2 });
        var bid2 = res2.billingId || '';
        await api('/k/v1/record', 'PUT', { app: CASE_APP, id: b2.projectRecordId, record: {
          mf_billing_id: { value: bid2 },
          mf_billing_url: { value: res2.url || (bid2 ? BILL.BASE + bid2 : '') },
          mf_billing_share_url: { value: res2.shareUrl || '' },
          請求書メール送信日時: { value: '' }
        } });
        toast('最新の内容でMF請求書を再発行しました。新しい共有リンクを貼り付けてから、件名に「再送」を付けて送ってください');
        close();
        openInvoiceMail(r, root, closeParent, true);
      } catch (e) {
        reissueBtn.disabled = false; reissueBtn.textContent = '🔁 案件の最新内容で請求書を作り直す（再発行）';
        var m2 = (e && e.message) || String(e);
        msg.textContent = '再発行できませんでした：' + m2;
      }
    });
    // CC候補のチェックボックス（既定ですべてチェック）
    var ccRows = ccCands.map(function (c) {
      var cb = el('input', { type: 'checkbox' }); cb.checked = true;
      return { c: c, cb: cb, row: el('label', { style: 'display:flex;gap:8px;align-items:center;padding:2px 0;font-size:13px;cursor:pointer' }, [cb, el('span', { text: c.addr + (c.name ? '（' + c.name + '）' : '') })]) };
    });
    var ta = el('textarea', { style: 'width:100%;box-sizing:border-box;height:110px;font-size:14px;line-height:1.6;padding:8px 10px;border:1px solid #999;border-radius:6px;resize:vertical;margin-top:4px', placeholder: '例）本日、請求書をお送りいたします。ご確認のほどよろしくお願いいたします。（空欄ならメールには出ません）' });
    var go = el('button', { class: 'eo-mm-btn', style: 'background:#FFB200;border-color:#FFB200;color:#222;font-weight:bold', text: 'メール画面へ進む →' });
    // 2026-11-29 MFから直接送付済みの案件向け：メールを送らずに「請求書送付済み」にする
    var mark = el('button', { class: 'eo-mm-btn', style: 'background:#fff;border-color:#2E9D5B;color:#2E9D5B;font-weight:bold', text: '✔ 送付済みにする（メールは送らない）' });
    mark.addEventListener('click', async function () {
      if (!window.confirm('メールを送らずに「請求書送付済み」にします。\nマネーフォワードから直接送付した場合などにお使いください。\n\nよろしいですか？')) return;
      mark.disabled = true; go.disabled = true; msg.textContent = '';
      var rec3 = { 請求書メール送信日時: { value: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z') } };
      var u2 = urlIn.value.trim();
      if (u2 && isUrl(u2)) rec3.mf_billing_share_url = { value: u2 };
      try {
        await api('/k/v1/record', 'PUT', { app: CASE_APP, id: r.$id.value, record: rec3 });
      } catch (e) {
        mark.disabled = false; go.disabled = false;
        msg.textContent = '保存できませんでした：' + ((e && e.message) || e);
        return;
      }
      close(); if (closeParent) closeParent();
      try { await refreshOne(root, r.$id.value); } catch (e) {}
      toast('請求書送付済みにしました');
    });
    go.addEventListener('click', async function () {
      var u = urlIn.value.trim();
      if (!isUrl(u)) { msg.textContent = '請求書の共有リンク（URL）を貼り付けてください'; return; }
      var ccs = ccRows.filter(function (x) { return x.cb.checked; }).map(function (x) { return x.c.addr; });
      var hito = ta.value.trim();
      go.disabled = true; msg.textContent = '';
      try {
        await api('/k/v1/record', 'PUT', { app: CASE_APP, id: r.$id.value, record: {
          mf_billing_share_url: { value: u },
          担当者メールアドレス: { value: gv('担当者メールアドレス') || toAddr },   // kMailerの宛先(To)は案件側を見るため書き戻す
          person_name: { value: gv('person_name') || toName },                      // 本文の「◯◯ 様」用
          CCまとめ: { value: ccs.join(',') },               // kMailerのCc（メールセットのCc項目）
          請求書メールTO: { value: toAddr },                 // 記録用
          請求書メールCC: { value: ccs.join(',') },           // 記録用
          請求書メール一言: { value: hito ? '■担当者より\n' + hito : '' }
        } });
      } catch (e) {
        go.disabled = false;
        msg.textContent = '保存できませんでした：' + ((e && e.message) || e);
        return;
      }
      close(); if (closeParent) closeParent();
      mailModal({
        title: resend ? '✉ 請求書送付メールを再送（お客様宛）' : '✉ 請求書送付メール（お客様宛）',
        info: (gv('project_number') ? gv('project_number') + ' ' : '') + gv('project_name') + ' ／ ' + gv('name_partner') + ' ／ TO: ' + toAddr,
        app: CASE_APP, id: r.$id.value, tpl: CONF.TPL_INVOICE, root: root,
        log: { caseId: r.$id.value, kind: resend ? '請求書メール（再送）' : '請求書メール', info: 'TO:' + toAddr + (ccs.length ? ' CC:' + ccs.join(',') : '') + (hito ? '｜一言：' + hito.replace(/\n/g, ' ') : '') },
        onSent: function () {
          api('/k/v1/record', 'PUT', { app: CASE_APP, id: r.$id.value, record: { 請求書メール送信日時: { value: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z') } } }).catch(function (e) { console.error(e); });
        }
      });
    });
    var ccBlock = ccRows.length
      ? [el('b', { style: 'font-size:13px', text: 'CC（チェックした人に送ります）' })].concat(ccRows.map(function (x) { return x.row; }))
      : [el('b', { style: 'font-size:13px', text: 'CC' }), el('span', { class: 'eo-note', text: 'CC候補（メールアドレス1〜6）は未登録です' })];
    ov.appendChild(el('div', { class: 'eo-ct-box', style: 'width:min(720px,94vw)' }, [
      el('div', { class: 'eo-mm-hd' }, [
        el('div', null, [el('b', { text: resend ? '✉ 請求書をメールで再送する' : '✉ 請求書をメールで送る' }), el('div', { class: 'eo-mm-info', text: gv('project_name') + ' ／ ' + gv('name_partner') })]),
        el('button', { class: 'eo-mm-x', title: '閉じる', text: '×', onclick: close })
      ]),
      el('div', { style: 'padding:14px 16px;display:flex;flex-direction:column;gap:12px;background:#fff' }, [
        el('div', { style: 'border-bottom:1px solid #eee;padding-bottom:10px' }, [
          reissueBtn,
          el('div', { class: 'eo-note', style: 'font-size:12px;margin-top:4px', text: '期間や金額など案件の内容が変わった場合は、ここから最新の内容で請求書を作り直せます' })
        ]),
        el('div', null, [el('b', { style: 'font-size:13px', text: '請求書URL（MFの共有リンク）' }), urlIn]),
        el('div', null, [el('b', { style: 'font-size:13px', text: '宛先（TO）' }), el('div', { style: 'font-size:13px;padding:2px 0', text: toAddr + (toName ? '（' + toName + '）' : '') + (toFrom === '顧客マスタ' ? '　※顧客マスタから取得' : '') })]),
        el('div', null, ccBlock),
        el('div', null, [el('b', { style: 'font-size:13px', text: '担当者からの一言（任意・メール本文に入ります）' }), ta]),
        el('div', { style: 'border-top:1px solid #ddd;padding-top:10px' }, [
          el('b', { style: 'font-size:13px', text: '送付日時' }),
          el('div', { style: 'font-size:13px;padding:2px 0', text: '今回：' + fmtJ(new Date()) + '　（送信した時点で記録されます）' }),
          prevSent ? el('div', { class: 'eo-note', style: 'font-size:12px', text: '前回の送付：' + fmtJ(prevSent) }) : el('span', { class: 'eo-note', style: 'font-size:12px', text: '前回の送付：なし（今回が初回です）' })
        ]),
        el('div', { style: 'display:flex;gap:10px;align-items:center;flex-wrap:wrap' }, [go, mark, msg])
      ])
    ]));
    document.body.appendChild(ov);
    ov.addEventListener('click', function (e) { if (e.target === ov) close(); });
  }

  // 2026-11-17 発注メール欄：送信済み／メール対象外（発注先マスタ）／未送信→送る
  // 2026-11-18 再送：送信済みの発注メール・注文メールをもう一度送る。2回目以降は件名に【再送】、本文の先頭に再送の旨を入れる
  var RESEND_MARK = '【再送】';
  var RESEND_VENDOR = '※本メールは再送です。先にお送りした内容から変更がある場合は、本メールの内容を正としてご対応をお願いいたします。';
  var RESEND_CUSTOMER = '※本メールは再送です。先にお送りした内容から変更がある場合は、本メールの内容が最新となります。';
  function custSentOf(r) { return !!((r.注文メール送信日時 && r.注文メール送信日時.value) || (r.注文書送付 && (r.注文書送付.value || []).length)); }
  // 2026-11-18 注文メール：未送信は赤いボタン、送付済みは緑の「注文メール送付済み」＋その下に「再送」
  function custSkipOf(r) { return !!(r.注文メール対象外 && r.注文メール対象外.value); }
  async function setCustMailSkip(r, root, on) {
    try {
      await api('/k/v1/record', 'PUT', { app: CASE_APP, id: r.$id.value, record: { 注文メール対象外: { value: on ? '送らない' : '' } } });
      await refreshOne(root, r.$id.value);
    } catch (e) { console.error(e); window.alert('変更できませんでした：' + ((e && e.message) || e)); }
  }
  function custMailBox(r, root) {
    var lk = function (text, title, fn) { return el('a', { href: 'javascript:void(0)', class: 'eo-note', style: 'text-decoration:underline;white-space:nowrap', title: title, text: text, onclick: fn }); };
    // お客様へ注文メールを送らない案件：グレーで表示し、取り消せる
    if (!custSentOf(r) && custSkipOf(r)) return el('span', { style: 'display:inline-block;text-align:left;vertical-align:middle;line-height:1.3' }, [
      el('span', { style: 'display:inline-block;padding:3px 10px;border-radius:4px;background:#777;color:#fff;font-weight:bold;font-size:12px;white-space:nowrap', text: '注文メールなし（送らない）' }),
      el('div', null, [lk('取り消す', '「送らない」を取り消して、未送信に戻します', function () { setCustMailSkip(r, root, false); })])
    ]);
    if (!custSentOf(r)) return el('span', { style: 'display:inline-block;text-align:left;vertical-align:middle;line-height:1.3' }, [
      el('button', { class: 'eo-btn pri', style: 'background:#d63031 !important;border-color:#d63031 !important;color:#fff !important', text: '注文メール送付（お客様宛）', onclick: function () { sendCustomerMail(r, root, false); } }),
      el('div', { style: 'margin-top:2px' }, [lk('送らない', 'この案件はお客様へ注文メールを送らない（電話・別連絡で済ませる）として記録します', function () { setCustMailSkip(r, root, true); })])
    ]);
    var when = (r.注文メール送信日時 && r.注文メール送信日時.value) ? new Date(r.注文メール送信日時.value).toLocaleString() : '';
    return el('span', { style: 'display:inline-block;text-align:left;vertical-align:middle;line-height:1.3' }, [
      el('span', { style: 'display:inline-block;padding:3px 10px;border-radius:4px;background:#1e8e3e;color:#fff;font-weight:bold;font-size:12px;white-space:nowrap', text: '✔ 注文メール送付済み' }),
      el('div', null, [
        el('a', { href: 'javascript:void(0)', class: 'eo-note', style: 'text-decoration:underline;white-space:nowrap', title: 'お客様へ、再送の旨を付けて注文メールをもう一度送ります', text: '再送', onclick: function () { sendCustomerMail(r, root, true); } }),
        el('span', { class: 'eo-note', text: when ? '　' + when : '' })
      ])
    ]);
  }
  function resendLink(o, root) {
    mailModalCss();
    return el('a', { href: 'javascript:void(0)', class: 'eo-note', style: 'margin-left:6px;text-decoration:underline;white-space:nowrap', title: '同じ発注先へ、再送の旨を付けて発注メールをもう一度送ります', text: '再送', onclick: function () { openOrderMail(o, root, true); } });
  }
  async function setOrderMailSkip(o, root, on) {
    try {
      await api('/k/v1/record', 'PUT', { app: CONF.ORDER_APP, id: o.id, record: { 送付対象外: { value: on ? ['対象外'] : [] }, 対象外理由: { value: on ? '手動：発注メールは送らない' : '' } } });
      if (o.cid) await refreshOne(root, o.cid); else await boot(root);
    } catch (e) { console.error(e); window.alert('変更できませんでした：' + ((e && e.message) || e)); }
  }
  function orderMailCell(o, root) {
    // 2026-11-18 送付済みは緑の背景で「発注メール送付済み」と表示する
    var sentBadge = function () { return el('span', { style: 'display:inline-block;padding:3px 10px;border-radius:4px;background:#1e8e3e;color:#fff;font-weight:bold;font-size:12px;white-space:nowrap', text: '✔ 発注メール送付済み' }); };
    var needRe = !!o.need && !NOMAIL[o.company] && (o.sent === 'old' || (o.sent && o.sent !== 'skip' && new Date(o.need).getTime() > new Date(o.sent).getTime()));
    if (needRe) {
      mailModalCss();
      return el('span', null, [
        el('button', { type: 'button', class: 'eo-btn pri', style: 'background:#d63031 !important;border-color:#d63031 !important;color:#fff !important;font-weight:bold', title: '送信後に添付を変更しました。押すと、再送の旨を付けた発注メールの画面が開きます', text: '再送', onclick: function () { openOrderMail(o, root, true); } }),
        el('div', { class: 'eo-red', style: 'font-size:11px;margin-top:2px', text: '送信後に変更あり' }),
        el('div', { class: 'eo-note', text: o.sent === 'old' ? '前回：送付済み' : '前回：' + new Date(o.sent).toLocaleString() })
      ]);
    }
    if (o.sent === 'old') return el('span', null, [sentBadge()].concat(NOMAIL[o.company] ? [] : [resendLink(o, root)]));
    // 2026-11-18 発注メールを送らない発注：手で「送らない」にしたものはグレーで表示し、取り消せる
    if (o.sent === 'skip') {
      if (NOMAIL[o.company] || !/^手動/.test(o.skipWhy || '')) return el('span', { class: 'eo-note', text: 'メール対象外' });
      return el('span', null, [
        el('span', { style: 'display:inline-block;padding:3px 10px;border-radius:4px;background:#777;color:#fff;font-weight:bold;font-size:12px;white-space:nowrap', text: '発注メールなし（送らない）' }),
        el('div', { style: 'margin-top:2px' }, [el('a', { href: 'javascript:void(0)', class: 'eo-note', style: 'text-decoration:underline;white-space:nowrap', text: '取り消す', title: '「送らない」を取り消して、未送信に戻します', onclick: function () { setOrderMailSkip(o, root, false); } })])
      ]);
    }
    if (o.sent) return el('span', null, [sentBadge()].concat(NOMAIL[o.company] ? [] : [resendLink(o, root)]).concat([el('div', { class: 'eo-note', style: 'margin-top:2px', text: new Date(o.sent).toLocaleString() })]));
    if (NOMAIL[o.company]) return el('span', { class: 'eo-note', title: '発注先マスタで「発注メール＝送らない」の発注先です', text: 'メール対象外' });
    mailModalCss();
    return el('span', null, [
      el('a', { href: 'javascript:void(0)', class: 'eo-unsent', title: '押すと発注メールの送信画面が開きます', text: '未送信→送る', onclick: function () { openOrderMail(o, root); } }),
      el('div', { style: 'margin-top:2px' }, [el('button', { class: 'eo-btn', style: 'font-size:12px;padding:2px 10px;white-space:nowrap', title: 'この発注はメールを送らない（電話・別連絡で済ませる）として記録します', text: '送信しない', onclick: function () { setOrderMailSkip(o, root, true); } })])
    ]);
  }

  // 2026-11-17 メール画面を別タブで開かず、この一覧の上のウィンドウ内に案件／発注のレコード画面を埋め込んでKmailerを開く
  // 2026-12-13 同じ発注先の発注を1通にまとめて送る：代表の発注のメール送信日時が入ったら、まとめた残りの発注も「送付済み」にする
  function watchBulkSent(repId, restIds, root, state) {
    var n = 0, busy = false;
    var iv = setInterval(async function () {
      if (busy) return;
      if (state.closedAt && Date.now() - state.closedAt > 120000) { clearInterval(iv); return; }
      busy = true; n++;
      try {
        var r0 = (await api('/k/v1/record', 'GET', { app: CONF.ORDER_APP, id: repId })).record;
        var dt = r0.発注メール送信日時 && r0.発注メール送信日時.value;
        if (dt) {
          clearInterval(iv);
          await api('/k/v1/records', 'PUT', { app: CONF.ORDER_APP, records: restIds.map(function (id) { return { id: id, record: { 発注メール送信日時: { value: dt } } }; }) });
          if (root) { try { await loadData(); render(root); } catch (e2) { console.error(e2); } }
          toast('まとめて送った ' + (restIds.length + 1) + ' 件の発注を「送付済み」にしました');
        }
      } catch (e) { console.error(e); }
      busy = false;
      if (n > 400) clearInterval(iv);
    }, 4000);
  }
  function mailModalCss() {
    if (document.getElementById('eo-mm-css')) return;
    var s = document.createElement('style');
    s.id = 'eo-mm-css';
    s.textContent = [
      '.eo-mm-ov{position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:10000;display:flex;align-items:center;justify-content:center;}',
      '.eo-mm-box{background:#fff;border-radius:10px;width:96vw;height:94vh;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 10px 40px rgba(0,0,0,.3);font-size:13px;color:#222;}',
      '.eo-mm-hd{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:10px 18px;border-bottom:3px solid #FFB200;flex-wrap:wrap;}',
      '.eo-mm-hd b{font-size:16px;}',
      '.eo-mm-info{color:#555;font-size:12px;}',
      '.eo-mm-bar{display:flex;gap:8px;align-items:center;flex-wrap:wrap;}',
      '.eo-mm-btn{padding:7px 12px;border-radius:6px;border:1px solid #888;background:#fff;color:#333;font-weight:bold;cursor:pointer;font-size:13px;}',
      '.eo-mm-btn:hover{background:#f3f3f3;}',
      '.eo-mm-btn[disabled]{opacity:.5;cursor:wait;}',
      '.eo-mm-x{border:none;background:none;font-size:24px;cursor:pointer;color:#666;}',
      '.eo-mm-msg{padding:0 18px;font-size:12px;color:#c0392b;}',
      '.eo-mm-frame{flex:1;width:100%;border:0;min-height:0;}',
      '#eo-root a.eo-unsent{display:inline-block;padding:3px 10px;border-radius:4px;background:#d63031;color:#fff !important;font-weight:bold;text-decoration:none !important;white-space:nowrap;}',
      '#eo-root a.eo-unsent:hover{background:#b02020;}',
      '#eo-root .eo-contact{margin-left:6px;padding:2px 8px;font-size:12px;}',
      '.eo-bill-pop .eo-bill-hd{font-weight:bold;margin-bottom:6px;}',
      '.eo-nc-row{display:flex;gap:10px;align-items:flex-start;margin-top:10px;}',
      '.eo-nc-lb{min-width:70px;padding-top:6px;}',
      '.eo-nc-in{flex:1;width:100%;box-sizing:border-box;padding:6px 8px;border:1px solid #bbb;border-radius:6px;font-size:14px;}',
      '.eo-nc-cands{display:flex;flex-wrap:wrap;gap:4px;margin-top:4px;}',
      '.eo-nc-cands .eo-chip,.eo-ct-bd .eo-btn{padding:4px 10px;border:1px solid #bbb;border-radius:14px;background:#fff;cursor:pointer;font-size:12px;}',
      '.eo-ct-bd .eo-btn.pri{background:#FFB200;border-color:#FFB200;color:#222;font-weight:bold;border-radius:6px;padding:6px 14px;font-size:13px;}',
      '.eo-nc-tb{border-collapse:collapse;width:100%;margin-top:10px;font-size:12px;}',
      '.eo-nc-tb th{text-align:left;color:#666;border-bottom:1px solid #ddd;padding:3px;}',
      '.eo-nc-tb td{border-bottom:1px solid #eee;padding:3px;}',
      '.eo-ct-bd .eo-note{color:#666;font-size:12px;}',
      '.eo-ct-bd .eo-red{color:#c0392b;font-size:12px;}',
      '#eo-root .eo-fb.eo-newcase{background:#FFB200;border-color:#FFB200;color:#222;font-weight:bold;}',
      '.eo-assist{border:2px solid #d63031;border-radius:8px;padding:8px 12px;margin:10px 0;background:#fff;}',
      '.eo-assist-hd{font-weight:bold;color:#d63031;margin-bottom:6px;}',
      '.eo-as-ta{width:100%;box-sizing:border-box;padding:6px 8px;border:1px solid #bbb;border-radius:6px;font-size:13px;}',
      '.eo-assist .eo-red{color:#c0392b;font-size:12px;}',
      '.eo-assist .eo-note{color:#555;font-size:12px;}',
      '.eo-bill-pop .eo-bill-row{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:10px;}',
      '.eo-bill-pop .eo-bill-lb{min-width:200px;}',
      '.eo-bill-pop .eo-bill-tb td:first-child input{width:100% !important;box-sizing:border-box;}',
      '.eo-bill-pop .eo-bill-in{flex:1;min-width:300px;padding:6px 8px;border:1px solid #bbb;border-radius:6px;font-size:13px;}',
      '.eo-bill-pop .eo-bill-ta{width:100%;box-sizing:border-box;padding:6px 8px;border:1px solid #bbb;border-radius:6px;font-size:13px;}',
      '.eo-bill-pop .eo-bill-tb{border-collapse:collapse;margin-top:8px;width:100%;}',
      '.eo-bill-pop .eo-bill-tb th{font-size:12px;color:#666;text-align:left;border-bottom:1px solid #ddd;padding:3px;}',
      '.eo-bill-pop .eo-bill-tb td{padding:3px;border-bottom:1px solid #eee;font-size:13px;}',
      '.eo-bill-pop .eo-bill-tb td.r{text-align:right;white-space:nowrap;}',
      '.eo-bill-pop .eo-bill-tb input{padding:3px 5px;border:1px solid #ccc;border-radius:4px;font-size:13px;}',
      '.eo-bill-pop .eo-btn{padding:6px 12px;border:1px solid #3d7cc9;border-radius:6px;background:#fff;color:#3d7cc9;font-weight:bold;cursor:pointer;text-decoration:none;font-size:13px;}',
      '.eo-bill-pop .eo-btn:hover,.eo-bill-pop .eo-btn.pri{background:#3d7cc9;color:#fff;}',
      '.eo-bill-pop .eo-note{color:#777;font-size:12px;}',
      '.eo-bill-pop .eo-red{color:#c0392b;font-size:12px;}',
      '#eo-root .eo-steps > div{display:inline-block;margin-right:6px;vertical-align:top;}',
      '#eo-root .eo-billbtn{display:inline-block;margin-top:6px;padding:3px 9px;border-radius:12px;font-size:12px;cursor:pointer;border:1px solid #3d7cc9;color:#3d7cc9;background:#fff;white-space:nowrap;}',
      '#eo-root .eo-billbtn:hover{background:#3d7cc9;color:#fff;}',
      '#eo-root .eo-billbtn.is-issued{border-color:#e67e22;color:#e67e22;}',
      '#eo-root .eo-billbtn.is-done{border-color:#999;color:#666;}',
      '.eo-ct-box{background:#fff;border-radius:10px;width:min(560px,94vw);max-height:90vh;overflow:auto;box-shadow:0 10px 40px rgba(0,0,0,.3);font-size:13px;color:#222;}',
      '.eo-ct-bd{padding:14px 18px;}',
      '.eo-ct-list{display:flex;flex-direction:column;gap:8px;margin-top:10px;}',
      '.eo-ct-item{text-align:left;padding:10px 12px;border:1px solid #ccc;border-left:5px solid #FFB200;border-radius:6px;background:#fff;cursor:pointer;font-size:14px;}',
      '.eo-ct-item:hover{background:#fff8e6;}',
      '.eo-ct-item small{display:block;color:#777;font-size:11px;margin-top:2px;}'
    ].join('\n');
    document.head.appendChild(s);
  }
  function mailModal(opt) {
    mailModalCss();
    setOpenTpl(opt.app, opt.id, opt.tpl);
    var ov = el('div', { class: 'eo-mm-ov' });
    var changed = false;
    var esc = function (e) { if (e.key === 'Escape') close(); };
    function close() {
      ov.remove();
      if (schedTimer) clearInterval(schedTimer); if (opt.bulk) opt.bulk.state.closedAt = Date.now();
      document.removeEventListener('keydown', esc);
      // Kmailerで送信すると送信日時が入るので、閉じたら一覧を読み直す
      if (opt.root) { loadData().then(function () { render(opt.root); }).catch(function (e) { console.error(e); }); }
    }
    document.addEventListener('keydown', esc);
    var msg = el('div', { class: 'eo-mm-msg' });
    var skip = opt.onSkip ? el('button', { class: 'eo-mm-btn', text: '✔ 送信せずに送信済みにする', title: '別でやり取りしているので、メールは送らずに送信済みにします' }) : null;
    if (skip) skip.addEventListener('click', async function () {
      if (!window.confirm(opt.skipConfirm)) return;
      skip.disabled = true;
      try { await opt.onSkip(); changed = true; close(); }
      catch (e) { skip.disabled = false; msg.textContent = '更新できませんでした：' + ((e && e.message) || e); }
    });
    var frame = el('iframe', { class: 'eo-mm-frame', src: '/k/' + opt.app + '/show#record=' + opt.id });
    if (opt.bulk) {
      (function () {
        var rows = opt.bulk.rows, hito = opt.bulk.hito || '', repRec = null, fin = false, t0 = Date.now();
        api('/k/v1/record', 'GET', { app: CONF.ORDER_APP, id: opt.id }).then(function (r0) { repRec = r0.record; }).catch(function (e) { console.error(e); });
        watchBulkSent(opt.id, rows.slice(1).map(function (x) { return x.id; }), opt.root, opt.bulk.state);
        var bt = setInterval(function () {
          if (fin || Date.now() - t0 > 180000) { clearInterval(bt); return; }
          var d = fdoc(); if (!d || !repRec) return;
          var body = null, subj = null, ta = d.querySelectorAll('textarea'), ip = d.querySelectorAll('input'), i;
          for (i = 0; i < ta.length; i++) if (/kmailer-editor-body/.test((ta[i].name || '') + (ta[i].id || '') + (ta[i].className || ''))) body = ta[i];
          for (i = 0; i < ip.length; i++) if (/kmailer-editor-subject/.test((ip[i].name || '') + (ip[i].id || '') + (ip[i].className || ''))) subj = ip[i];
          if (!body || !subj) return;
          var tpl = body.value;
          if (tpl.indexOf('発注番号　：') < 0) { if (tpl.indexOf('配布エリア（全') >= 0) fin = true; return; }
          var ia = tpl.indexOf('{{#担当者からの一言}}'), ib = tpl.indexOf('{{#まとめ添付}}'), ic = tpl.indexOf('本メールをもって発注とさせていただきます。');
          if (ia < 0 || ib < 0 || ic < 0) { fin = true; return; }
          var fd = function (s) { return s ? String(s).replace(/-/g, '/') : ''; };
          var tot = 0, amt = 0;
          var lines = rows.map(function (x, k) { tot += Number(x.qty) || 0; amt += Number(x.cost) || 0; return '■' + (k + 1) + ' ' + x.area + '　' + num(x.qty) + '部 × @' + x.price + '円 ＝ ' + num(x.cost) + '円'; }).join('\n');
          var dv = repRec.納品日 && repRec.納品日.value;
          var txt = tpl.slice(0, ia) + (hito ? '■担当者より\n' + hito + '\n\n' : '') + '――――――――――――――\n案件名　　：{{project_name}}\n作業　　　：{{作業種別}}\n配布期間　：' + fd(repRec.開始日.value) + '〜' + fd(repRec.完了日.value) + '\n' + (dv ? 'チラシ納品：' + fd(dv) + '\n' : '') + '\n配布エリア（全' + rows.length + 'エリア／計' + num(tot) + '部／計' + num(amt) + '円・税別）\n' + lines + '\n――――――――――――――\n\n' + tpl.slice(ib, ic + '本メールをもって発注とさせていただきます。'.length) + '\n\n{{署名}}';
          var w = frame.contentWindow;
          Object.getOwnPropertyDescriptor(w.HTMLInputElement.prototype, 'value').set.call(subj, '{{再送表示}}【発注】{{project_name}}／{{作業種別}}' + rows.length + 'エリア計' + num(tot) + '部');
          subj.dispatchEvent(new w.Event('input', { bubbles: true }));
          Object.getOwnPropertyDescriptor(w.HTMLTextAreaElement.prototype, 'value').set.call(body, txt);
          body.dispatchEvent(new w.Event('input', { bubbles: true }));
          fin = true;
        }, 400);
      })();
    }

    // ---------- 2026-11-18 送る日時：1回目（メール作成）では日時に触れず、2回目（確認画面）で「今すぐ／翌日午前8時／日時指定」を選ぶ ----------
    var sched = el('div', { style: 'display:none;padding:8px 14px;border-bottom:1px solid #f0d58a;background:#FFF8E1;font-size:13px;gap:8px;align-items:center;flex-wrap:wrap' });
    var schedTimer = null, schedBusy = false, schedMode = '', schedText = '', hideStyle = null;
    function fdoc() { try { return frame.contentDocument; } catch (e) { return null; } }
    function fbtn(txt) {
      var d = fdoc(); if (!d) return null;
      var bs = d.querySelectorAll('button');
      for (var i = 0; i < bs.length; i++) if ((bs[i].textContent || '').replace(/\s+/g, '') === txt) return bs[i];
      return null;
    }
    function pause(ms) { return new Promise(function (res) { setTimeout(res, ms); }); }
    function fwait(fn, ms) {
      return new Promise(function (res) {
        var t0 = Date.now();
        (function loop() {
          var v = null; try { v = fn(); } catch (e) { v = null; }
          if (v) return res(v);
          if (Date.now() - t0 > (ms || 6000)) return res(null);
          setTimeout(loop, 200);
        })();
      });
    }
    function fset(inp, v) {
      var w = frame.contentWindow, ds = Object.getOwnPropertyDescriptor(w.HTMLInputElement.prototype, 'value');
      inp.focus(); ds.set.call(inp, v);
      inp.dispatchEvent(new w.Event('input', { bubbles: true })); inp.dispatchEvent(new w.Event('change', { bubbles: true }));
      inp.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      inp.blur(); inp.dispatchEvent(new w.FocusEvent('focusout', { bubbles: true }));
    }
    // date='YYYY-MM-DD', time='HH:MM' で予約にする。date が空なら予約をやめて「今すぐ送る」に戻す
    async function reserve(date, time) {
      if (schedBusy) return;
      schedBusy = true; msg.textContent = '';
      try {
        var back = fbtn('メール作成画面に戻る'); if (back) back.click();
        var cb = await fwait(function () { return fdoc().getElementById('does-datetime-reserve'); });
        if (!cb) throw new Error('メール作成画面に戻れませんでした');
        if (!!date !== cb.checked) { cb.click(); await pause(600); }
        if (date) {
          var di = await fwait(function () { return fdoc().getElementById('kmailer-reservation-date'); });
          var ti = fdoc().querySelector('input[name="reservation-time"]');
          if (!di || !ti) throw new Error('予約日時の欄が見つかりません');
          fset(di, date); await pause(700); fset(ti, time); await pause(900);
          if (di.value !== date || ti.value !== time) throw new Error('予約日時を入力できませんでした');
          schedText = date.replace(/-/g, '/') + ' ' + time;
        }
        var cf = await fwait(function () { var b = fbtn('メールを確認する'); return (b && !b.disabled) ? b : null; }, 4000);
        if (!cf) throw new Error('確認画面に進めませんでした');
        cf.click();
      } catch (e) {
        console.error(e);
        if (hideStyle && hideStyle.parentNode) hideStyle.parentNode.removeChild(hideStyle); // うまくいかないときは、Kmailerの予約欄をそのまま使えるように戻す
        msg.textContent = '送る日時を切り替えられませんでした：' + ((e && e.message) || e) + '　下の画面の「送信予約日時を指定する」で直接指定してください';
      }
      schedBusy = false;
    }
    function p2(n) { return ('0' + n).slice(-2); }
    function drawSched() {
      sched.innerHTML = '';
      if (!schedMode) { sched.style.display = 'none'; return; }
      sched.style.display = 'flex';
      if (schedMode === 'rsv') {
        sched.appendChild(el('b', { style: 'color:#b26a00', text: '⏰ 送信予約：' + (schedText || '日時指定') }));
        sched.appendChild(el('span', { text: '下の「メール送信を予約する」を押すと、この日時に送られます' }));
        sched.appendChild(el('button', { class: 'eo-mm-btn', text: '予約をやめて今すぐ送るに戻す', onclick: function () { reserve('', ''); } }));
        return;
      }
      var tm = new Date(); tm.setDate(tm.getDate() + 1);
      var tmDate = tm.getFullYear() + '-' + p2(tm.getMonth() + 1) + '-' + p2(tm.getDate());
      var dtIn = el('input', { type: 'datetime-local', value: tmDate + 'T08:00', style: 'padding:3px 6px;border:1px solid #bbb;border-radius:4px;font-size:13px' });
      sched.appendChild(el('b', { text: '今すぐ送る → 下の「メールを送信する」を押す' }));
      sched.appendChild(el('span', { style: 'color:#777', text: '｜あとで送る：' }));
      sched.appendChild(el('button', { class: 'eo-mm-btn', title: '翌日の午前8時に送る予約にします', text: '⏰ 翌日 午前8時（' + (tm.getMonth() + 1) + '/' + tm.getDate() + '（' + '日月火水木金土'.charAt(tm.getDay()) + '））', onclick: function () { reserve(tmDate, '08:00'); } }));
      sched.appendChild(dtIn);
      sched.appendChild(el('button', { class: 'eo-mm-btn', title: '左の日時に送る予約にします', text: 'この日時で予約', onclick: function () {
        var m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(dtIn.value || '');
        if (!m) { msg.textContent = '日時を入れてください'; return; }
        if (new Date(dtIn.value).getTime() <= Date.now()) { msg.textContent = '予約日時は、いまより先の日時にしてください'; return; }
        reserve(m[1], m[2]);
      } }));
    }
    schedTimer = setInterval(function () {
      var d = fdoc(), mode = '';
      if (d) {
        var hs = d.querySelectorAll('h1');
        for (var i = 0; i < hs.length; i++) {
          var tx = (hs[i].textContent || '').replace(/\s+/g, '');
          if (tx === 'この内容でメールを送信します') mode = 'now';
          else if (tx === 'この内容でメール送信を予約します') mode = 'rsv';
        }
      }
      if (schedBusy) return;
      if (mode !== schedMode) { schedMode = mode; drawSched(); }
    }, 500);
    frame.addEventListener('load', function () {
      try {
        var d = frame.contentDocument, s = d.createElement('style');
        s.textContent = '#erima-hd{display:none !important;}' + '#erima-mail-modal,#erima-plan-ask,.erima-plan-section{display:none !important;}'; // 2026-11-18 この窓の中では発注管理の古い案内（発注メールを送りましょう／いつ送りますか）は出さない
        d.head.appendChild(s);
        // 2026-11-18 1回目（メール作成）の画面では「送信予約日時を指定する」を見せない（日時は確認画面の上の帯で選ぶ）
        hideStyle = d.createElement('style');
        hideStyle.textContent = 'div:has(> div > label > #does-datetime-reserve){position:absolute !important;left:-9999px !important;opacity:0 !important;}';
        d.head.appendChild(hideStyle);
        // 2026-11-18 Kmailerの「メールを送信する」を押した人と時刻を、案件の「メール送信履歴」に残す
        d.addEventListener('click', function (ev) {
          var b = ev.target && ev.target.closest ? ev.target.closest('button') : null;
          var bt = b ? (b.textContent || '').replace(/\s+/g, '') : '';
          if (!b || (bt !== 'メールを送信する' && bt !== 'メール送信を予約する') || !opt.log || opt.__logged) return;
          opt.__logged = true;
          logMail(opt.log.caseId, opt.log.kind + (bt === 'メール送信を予約する' ? '（送信予約 ' + schedText + '）' : ''), opt.log.info);
          if (opt.onSent) { try { opt.onSent(bt === 'メール送信を予約する'); } catch (e2) { console.error(e2); } } // 2026-11-28 請求書メールなどの「送信済み」マーク用
        }, true);
      } catch (e) { /* noop */ }
    });
    var box = el('div', { class: 'eo-mm-box' }, [
      el('div', { class: 'eo-mm-hd' }, [
        el('div', null, [el('b', { text: opt.title }), el('div', { class: 'eo-mm-info', text: opt.info || '' })]),
        el('div', { class: 'eo-mm-bar' }, [
          el('span', { class: 'eo-mm-info', text: skip ? '下の画面で送信して閉じる／送らない場合は →' : '下の画面で内容を確認・修正して送信してください' }),
          skip,
          el('button', { class: 'eo-mm-btn', text: '閉じる', onclick: close }),
          el('button', { class: 'eo-mm-x', title: '閉じる', text: '×', onclick: close })
        ])
      ]),
      msg,
      sched,
      frame
    ]);
    ov.appendChild(box);
    document.body.appendChild(ov);
  }

  // 2026-11-17 この案件について連絡：Kmailerのテンプレート（タイトルが「連絡｜」で始まるもの）を選んで、ウィンドウ内で送る
  var CONTACT_TPL_APP = { customer: 189, vendor: 190 };
  var CONTACT_CACHE = {};
  async function openContact(who, x, root) {
    mailModalCss();
    var ov = el('div', { class: 'eo-mm-ov' });
    var esc = function (e) { if (e.key === 'Escape') close(); };
    function close() { ov.remove(); document.removeEventListener('keydown', esc); }
    document.addEventListener('keydown', esc);
    ov.addEventListener('click', function (e) { if (e.target === ov) close(); });
    var list = el('div', { class: 'eo-ct-list' }, [el('div', { class: 'eo-note', text: '読み込み中…' })]);
    var info = who === 'customer'
      ? (x.project_name.value || '') + ' ／ ' + (x.name_partner.value || '')
      : '発注番号 No.' + x.id + ' ／ ' + (x.company || '') + (x.kind ? ' ／ ' + x.kind : '');
    ov.appendChild(el('div', { class: 'eo-ct-box' }, [
      el('div', { class: 'eo-mm-hd' }, [
        el('div', null, [el('b', { text: who === 'customer' ? '✉ この案件について連絡（お客様宛）' : '✉ 発注先へ連絡' }), el('div', { class: 'eo-mm-info', text: info })]),
        el('button', { class: 'eo-mm-x', title: '閉じる', text: '×', onclick: close })
      ]),
      el('div', { class: 'eo-ct-bd' }, [el('div', { text: 'どの連絡を送りますか？（選ぶとメール作成画面が開きます。○の部分はそこで書き換えてください）' }), list])
    ]));
    document.body.appendChild(ov);
    try {
      if (!CONTACT_CACHE[who]) {
        var res = await api('/k/v1/records', 'GET', { app: CONTACT_TPL_APP[who], query: 'order by priority asc limit 100', fields: ['title', 'subject'] });
        CONTACT_CACHE[who] = res.records.filter(function (y) { return (y.title.value || '').indexOf('連絡｜') === 0; });
      }
      list.innerHTML = '';
      if (!CONTACT_CACHE[who].length) list.appendChild(el('div', { class: 'eo-red', text: 'Kmailerに「連絡｜」で始まるテンプレートがありません' }));
      CONTACT_CACHE[who].forEach(function (y) {
        list.appendChild(el('button', { class: 'eo-ct-item', onclick: function () { close(); goContact(who, x, y.title.value); } }, [
          y.title.value.replace(/^連絡｜/, ''), el('small', { text: '件名：' + y.subject.value.replace(/\{\{[^}]+\}\}/g, '…') })
        ]));
      });
    } catch (e) { list.innerHTML = ''; list.appendChild(el('div', { class: 'eo-red', text: '読み込めませんでした：' + ((e && e.message) || e) })); }
  }
  async function goContact(who, x, tpl) {
    try {
      if (who === 'customer') {
        var st = await staffOf(x);
        await api('/k/v1/record', 'PUT', { app: CASE_APP, id: x.$id.value, record: { 社内担当者名: { value: st.name }, 署名: { value: st.sign } } });
      } else {
        var st2 = await staffOf({ partner_id: { value: '' }, user_name: { value: [] } });
        if (st2.name) await api('/k/v1/record', 'PUT', { app: CONF.ORDER_APP, id: x.id, record: { 社内担当者名: { value: st2.name }, 署名: { value: st2.signOrder } } });
      }
    } catch (e) { console.error(e); }
    mailModal(who === 'customer'
      ? { title: '✉ ' + tpl.replace(/^連絡｜/, '') + '（お客様宛）', info: (x.project_name.value || '') + ' ／ ' + (x.name_partner.value || ''), app: CASE_APP, id: x.$id.value, tpl: tpl, log: { caseId: x.$id.value, kind: tpl, info: 'お客様宛' } }
      : { title: '✉ ' + tpl.replace(/^連絡｜/, '') + '（発注先宛）', info: '発注番号 No.' + x.id + ' ／ ' + (x.company || ''), app: CONF.ORDER_APP, id: x.id, tpl: tpl, log: { caseId: x.cid, kind: tpl, info: '発注No.' + x.id + ' ' + (x.company || '') } });
  }

  // 2026-11-19 担当者からの一言：発注メールを開く前に入力（任意）。本文の「■担当者より」に入る。毎回空欄から始める（空欄ならメールには何も出ない）
  function askHitokoto(o, resend, nk) {
    return new Promise(function (res) {
      mailModalCss();
      var ov = el('div', { class: 'eo-mm-ov' });
      var ta = el('textarea', { style: 'width:100%;box-sizing:border-box;height:130px;font-size:14px;line-height:1.6;padding:8px 10px;border:1px solid #999;border-radius:6px;resize:vertical', placeholder: '例）今回は集合住宅を優先でお願いします。' });
      function done(v) { document.removeEventListener('keydown', esc); ov.remove(); res(v); }
      function esc(e) { if (e.key === 'Escape') done(null); }
      document.addEventListener('keydown', esc);
      var go = el('button', { class: 'eo-mm-btn', style: 'background:#FFB200;border-color:#FFB200;color:#222', text: 'メール画面へ進む →', onclick: function () {
        var hv = ta.value.replace(/\s+$/, '');
        if (nk && kd && kd.value !== nk.date) {
          go.disabled = true;
          putRows(nk.rec, function (row, vv) { if (row.id === nk.row.id) vv.入稿期日 = { value: kd.value || null }; }).then(function () { done(hv); }, function (e) { console.error(e); go.disabled = false; window.alert('入稿期日を保存できませんでした：' + ((e && e.message) || e)); });
        } else done(hv);
      } });
      var kd = null, kBox = null;
      if (nk) {
        kd = el('input', { type: 'date', style: 'font-size:14px;padding:4px 8px;border:1px solid #999;border-radius:6px' });
        kd.value = nk.date;
        kBox = el('div', { style: 'margin:0 0 12px;padding:8px 10px;border:2px solid #FFB200;border-radius:6px' }, [
          el('div', { style: 'font-weight:bold;margin-bottom:4px', text: '📅 入稿期日（印刷データをいつまでに入稿するか）' }), kd]);
      }
      var cancel = el('button', { class: 'eo-mm-btn', text: 'やめる', onclick: function () { done(null); } });
      var box = el('div', { style: 'background:#fff;border-radius:10px;width:min(580px,92vw);padding:18px 20px;box-shadow:0 10px 40px rgba(0,0,0,.3);font-size:13px;color:#222' }, [
        el('div', { style: 'font-size:16px;font-weight:bold;border-bottom:3px solid #FFB200;padding-bottom:8px;margin-bottom:10px', text: '✉ 担当者からの一言（任意）' }),
        el('div', { class: 'eo-mm-info', style: 'margin-bottom:8px', text: '発注番号 No.' + o.id + ' ／ ' + (o.company || '') + (resend ? ' ／ 再送' : '') }),
        ta,
        el('div', { class: 'eo-mm-info', style: 'margin:8px 0 12px', text: '入力すると、発注メール本文に「■担当者より」として入ります。空欄のまま進めば何も入りません。' }),
        el('div', { style: 'display:flex;gap:8px;justify-content:flex-end' }, [cancel, go])
      ]);
      if (kBox) box.insertBefore(kBox, box.lastChild);
      ov.appendChild(box);
      document.body.appendChild(ov);
      ta.focus();
    });
  }
  async function openOrderMail(o, root, resend, bulk) {
    var orderId = o.id;
    var nk = await nyukoRowOf(o);
    var hitokoto = await askHitokoto(o, resend, nk);
    if (nk && hitokoto !== null && root) { try { refreshOne(root, String(o.cid)); } catch (e2) { console.error(e2); } }
    if (hitokoto === null) return;
    // 再送のときだけ【再送】と再送の旨を入れる（初回は必ず空にする）
    try {
      await api('/k/v1/record', 'PUT', { app: CONF.ORDER_APP, id: orderId, record: { 再送表示: { value: resend ? RESEND_MARK : '' }, 再送案内: { value: resend ? RESEND_VENDOR : '' }, 担当者からの一言: { value: hitokoto } } });
    } catch (e) { console.error(e); alert('再送の表示を切り替えられなかったため、メール画面を開きませんでした：' + ((e && e.message) || e)); return; }
    // 送る直前に、署名を送る人の名前に書き換える（発注を保存した人と送る人が違っても正しくなる）
    try {
      var staff = await staffOf({ partner_id: { value: '' }, user_name: { value: [] } });
      if (staff.name) await api('/k/v1/record', 'PUT', { app: CONF.ORDER_APP, id: orderId, record: { 社内担当者名: { value: '発注担当' }, 署名: { value: String(staff.signOrder || '').replace(/担当：[^\r\n]*/, '発注担当') } } }); // 2026-12-13 発注メールの署名は個人名ではなく「発注担当」
    } catch (e) { console.error(e); }
    mailModal({
      title: resend ? '✉ ★新発注メールを再送する（発注先宛て・件名に【再送】が付きます）' : '✉ ★新発注メールを送る（発注先宛て）',
      info: '発注番号 No.' + orderId + ' ／ ' + (o.company || '') + (o.kind ? ' ／ ' + o.kind : ''),
      app: CONF.ORDER_APP, id: orderId, tpl: CONF.TPL_ORDER, root: root, bulk: bulk ? { rows: bulk, hito: hitokoto, state: {} } : null,
      log: { caseId: o.cid, kind: resend ? '発注メール（再送）' : '発注メール', info: '発注No.' + orderId + ' ' + (o.company || '') + (bulk ? '（他' + (bulk.length - 1) + '件まとめ）' : '') },
      skipConfirm: '発注先へメールを送らずに「送信済み」にしますか？\n（別でやり取りしている場合に使います。発注書送付＝済 になります）',
      onSkip: resend ? null : function () { return api('/k/v1/record', 'PUT', { app: CONF.ORDER_APP, id: orderId, record: { 発注書送付: { value: ['済'] } } }); }
    });
  }
  async function sendCustomerMail(r, root, resend) {
    var staff = await staffOf(r);
    // 2026-11-17 明細（作業区分）が2件以上のときは ①②… の番号を付ける
    var detailRows = r.案件明細.value || [];
    var MARU = '①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳';
    var lines = detailRows.map(function (x, idx) {
      var v = x.value;
      var no = detailRows.length > 1 ? (MARU.charAt(idx) || '(' + (idx + 1) + ')') : '';
      var period = v.作業区分.value === '新聞折込' ? md(v.完了日.value) : (v.開始日.value ? md(v.開始日.value) + '〜' + md(v.完了日.value) : '');
      return [
        (no ? no + '内容　　：' : '内容　　　：') + (v.企画名.value || '') + '（' + v.作業区分.value + (v.仕様_1.value ? '・' + v.仕様_1.value : '') + '）',
        v.エリア_0.value ? '配布エリア：' + v.エリア_0.value : null,
        period ? '配布期間　：' + period : null,
        '部数　　　：' + num(v.数量.value) + (v.単位.value || '部'),
        '単価　　　：' + v.単価.value + '円',
        '金額　　　：' + num(v.金額.value) + '円（税別）'
      ].filter(Boolean).join('\n');
    }).join('\n\n');
    // 2026-11-19 明細ごとの指示書（明細添付）を案件本体の「エリア表」へ写す（お客様宛の注文メールは「エリア表」を添付するため）
    var shijiFiles = [];
    detailRows.forEach(function (x) { ((x.value.明細添付 && x.value.明細添付.value) || []).forEach(function (f) { shijiFiles.push(f); }); });
    var curShiji = r.エリア表.value || [];
    var shijiSig = function (l) { return l.map(function (f) { return f.name + ':' + f.size; }).sort().join('|'); };
    if (shijiFiles.length && shijiSig(shijiFiles) !== shijiSig(curShiji)) {
      try {
        var shijiNew = await dupFiles(shijiFiles);
        await api('/k/v1/record', 'PUT', { app: CASE_APP, id: r.$id.value, record: { エリア表: { value: shijiNew } } });
      } catch (e) { console.error(e); alert('指示書を注文メールに付ける準備ができなかったため、メール画面を開きませんでした：' + ((e && e.message) || e)); return; }
    }
    var hasShiji = shijiFiles.length > 0 || curShiji.length > 0;
    await api('/k/v1/record', 'PUT', { app: CASE_APP, id: r.$id.value, record: {
      社内担当者名: { value: staff.name }, 署名: { value: staff.sign }, 注文内容まとめ: { value: lines },
      指示書見出し: { value: hasShiji ? '▼ 指示書' : '' },
      合計金額表示: { value: num(r.売上合計_税別.value) },
      再送表示: { value: resend ? RESEND_MARK : '' }, 再送案内: { value: resend ? RESEND_CUSTOMER : '' } } });
    mailModal({
      title: resend ? '✉ 注文メールを再送（お客様宛・件名に【再送】が付きます）' : '✉ 注文メール送付（お客様宛）',
      info: (r.project_number ? r.project_number.value + ' ' : '') + (r.project_name.value || '') + ' ／ ' + (r.name_partner.value || ''),
      app: CASE_APP, id: r.$id.value, tpl: CONF.TPL_CUSTOMER, root: root,
      log: { caseId: r.$id.value, kind: resend ? '注文メール（再送）' : '注文メール', info: 'お客様宛' },
      skipConfirm: 'お客様へ注文メールを送らずに「送信済み」にしますか？\n（別でやり取りしている場合に使います。注文書＝済 になります）',
      onSkip: resend ? null : function () { return api('/k/v1/record', 'PUT', { app: CASE_APP, id: r.$id.value, record: { 注文書送付: { value: ['済'] } } }); }
    });
  }

  function dialogOpen() {
    var all = document.querySelectorAll('*');
    for (var j = 0; j < all.length; j++) if (all[j].childElementCount === 0 && all[j].textContent.trim() === 'メールテンプレート') return true;
    return false;
  }
  // Kmailerの「メールを作成する」を押してテンプレートを選んだ状態にする（本番180のしくみを流用）
  function openMailTemplate(TPL) {
    // 2026-11-19 テンプレートを選び終えるまで画面を押せないようにする（準備中に押して、別のテンプレートで送ってしまうのを防ぐ）
    var shield = document.createElement('div');
    shield.style.cssText = 'position:fixed;top:0;left:0;right:0;bottom:0;z-index:2147483647;background:rgba(255,255,255,.55);display:flex;align-items:flex-start;justify-content:center;cursor:wait';
    var shieldMsg = document.createElement('div');
    shieldMsg.style.cssText = 'margin-top:14px;padding:10px 18px;border:2px solid #FFB200;border-radius:8px;background:#fff;color:#222;font-weight:bold;font-size:14px';
    shieldMsg.textContent = '「' + TPL + '」を準備しています…（そのままお待ちください）';
    shield.appendChild(shieldMsg);
    document.body.appendChild(shield);
    var unshield = function (ok) {
      if (shield.parentNode) shield.parentNode.removeChild(shield);
      if (!ok) window.alert('テンプレート「' + TPL + '」を自動で選べませんでした。\n「メールテンプレート」で「' + TPL + '」を手で選んでから送ってください。');
    };
    var curTpl = function () {
      var all = document.querySelectorAll('*');
      for (var j = 0; j < all.length; j++) {
        var e = all[j];
        if (e.childElementCount === 0 && e.textContent.trim() === 'メールテンプレート') {
          var p = e, tr = null;
          for (var k = 0; k < 4 && p && !tr; k++) { p = p.parentElement; tr = p && p.querySelector('button'); }
          return tr ? tr.textContent.trim() : null;
        }
      }
      return null;
    };
    // 違うテンプレートのまま「メールを確認する」を押したときは、進む前に確かめる
    document.addEventListener('click', function (ev) {
      var b = ev.target && ev.target.closest ? ev.target.closest('button') : null;
      if (!b || b.textContent.trim() !== 'メールを確認する') return;
      var now = curTpl();
      if (now === null || now === TPL) return;
      if (!window.confirm('メールテンプレートが「' + now + '」になっています。\n（この画面は「' + TPL + '」を送るためのものです）\n\nこのテンプレートのまま進めますか？')) { ev.preventDefault(); ev.stopPropagation(); ev.stopImmediatePropagation(); }
    }, true);
    var tries0 = 0;
    var t0 = setInterval(function () {
      tries0++;
      var btns = document.querySelectorAll('.kintone-app-record-headermenu-space button'), mb = null;
      for (var i = 0; i < btns.length; i++) if (btns[i].textContent.trim() === 'メールを作成する') mb = btns[i];
      if (!mb) { if (tries0 > 40) { clearInterval(t0); unshield(false); } return; }
      clearInterval(t0);
      // Kmailerのボタンは表示直後だと押しても反応しないことがあるため、少し待ってから押し、開かなければ押し直す
      var clicks = 0;
      var clickOnce = function () {
        clicks++;
        mb.click();
        setTimeout(function () { if (!dialogOpen() && clicks < 4) clickOnce(); }, 2500);
      };
      setTimeout(clickOnce, 1500);
      var tries = 0;
      var timer = setInterval(function () {
        tries++;
        if (tries > 80) { clearInterval(timer); unshield(false); return; }
        var trig = null, all = document.querySelectorAll('*');
        for (var j = 0; j < all.length; j++) {
          var e = all[j];
          if (e.childElementCount === 0 && e.textContent.trim() === 'メールテンプレート') {
            var p = e;
            for (var k = 0; k < 4 && p && !trig; k++) { p = p.parentElement; trig = p && p.querySelector('button'); }
            break;
          }
        }
        if (!trig) return;
        if (trig.textContent.trim() === TPL) { clearInterval(timer); unshield(true); return; }
        var spans = document.querySelectorAll('span'), opt = null;
        for (var s = 0; s < spans.length; s++) if (spans[s].childElementCount === 0 && spans[s].textContent.trim() === TPL && !trig.contains(spans[s])) opt = spans[s];
        if (opt) { ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'].forEach(function (t) { opt.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, view: window })); }); return; }
        if (trig.getAttribute('aria-expanded') !== 'true') trig.click();
      }, 300);
    }, 250);
  }

  // ---------- 起動 ----------
  // 2026-11-17 閉じるを速く：全件を読み直さず、編集した1件（とその発注）だけ読み直して描き直す
  function rerender(root) {
    var y = window.pageYOffset;
    render(root);
    if (!STATE.jump) window.scrollTo(0, y);
  }
  async function refreshOne(root, id) {
    try {
      var res = await Promise.all([
        api('/k/v1/record', 'GET', { app: CASE_APP, id: id }),
        getAll(CONF.ORDER_APP, '案件のレコード番号 in (' + id + ')', null)
      ]);
      var idx = -1;
      CACHE.cases.forEach(function (c, i) { if (String(c.$id.value) === String(id)) idx = i; });
      if (idx < 0) { await boot(root); return; }
      CACHE.cases[idx] = res[0].record;
      CACHE.cases.sort(function (a, b) { return (b.注文日.value || '').localeCompare(a.注文日.value || '') || (+b.$id.value - +a.$id.value); });
      if (res[1].length) CACHE.orders[id] = res[1]; else delete CACHE.orders[id];
      var keepY = window.pageYOffset; // 2026-11-21 読み直しても画面の位置を動かさない
      rerender(root);
      if (!STATE.jump) window.scrollTo(0, keepY);
    } catch (e) { console.error(e); await boot(root); }
  }
  async function boot(root) {
    css();
    root.innerHTML = '<div style="padding:20px;color:#888">読み込み中…</div>';
    try { await loadData(); render(root); }
    catch (e) { console.error(e); root.innerHTML = '<div style="padding:20px;color:#c00">読み込みに失敗しました：' + (e.message || JSON.stringify(e)) + '</div>'; }
  }

  // kintone標準の追加・編集画面で保存したときも、企画名を内容に合わせる（企画名を手で書き換えた行は固定する）
  var ORIG_NAME = {};
  kintone.events.on(['app.record.create.show', 'app.record.edit.show'], function (event) {
    ORIG_NAME = {};
    if (event.record.案件明細) event.record.案件明細.value.forEach(function (row) { if (row.id) ORIG_NAME[row.id] = row.value.企画名.value; });
    return event;
  });
  kintone.events.on(['app.record.create.submit', 'app.record.edit.submit', 'app.record.index.edit.submit'], function (event) {
    if (!event.record.案件明細 || !event.record.案件明細.value[0] || !event.record.案件明細.value[0].value.詳細オプション) return event;
    event.record.案件明細.value.forEach(function (row) {
      var v = row.value, op = optParse(v.詳細オプション.value);
      var typed = row.id && ORIG_NAME[row.id] !== undefined ? v.企画名.value !== ORIG_NAME[row.id] : false;
      if (typed && v.企画名.value) { op.企画名 = '手入力'; v.詳細オプション.value = optStr(op); return; }
      if (nameLocked(row, event.record) && v.企画名.value) return;
      var w = autoKikaku(v, event.record);
      if (w) v.企画名.value = w;
    });
    return event;
  });

  // 2026-11-18 お値引きの明細は発注不要：kintone標準の追加・編集画面で保存したときも、発注先・発注単価を空にする
  kintone.events.on(['app.record.create.submit', 'app.record.edit.submit'], function (event) {
    try {
      ((event.record.案件明細 && event.record.案件明細.value) || []).forEach(function (row) {
        var v = row.value;
        if (!v.作業区分 || !NO_ORDER[v.作業区分.value]) return;
        VENDOR_FIELDS.forEach(function (c) { if (v[c] && v[c].value) v[c].value = ''; });
      });
    } catch (e) { console.error(e); }
    return event;
  });

  // 2026-11-18 標準の編集画面でクーポンの明細を消した・番号を変えたときは、保存後にそのクーポンを「未使用」に戻す
  kintone.events.on(['app.record.create.show', 'app.record.edit.show'], function (event) {
    ORIG_COUPONS = []; RELEASE_COUPONS = [];
    if (event.type === 'app.record.edit.show') ((event.record.案件明細 && event.record.案件明細.value) || []).forEach(function (row) {
      var v = row.value;
      if (v.作業区分 && v.作業区分.value === COUPON_KIND && v.クーポン番号 && v.クーポン番号.value) ORIG_COUPONS.push(String(v.クーポン番号.value).trim().toUpperCase());
    });
    return event;
  });
  // 2026-11-18 クーポン利用：kintone標準の追加・編集画面でも、クーポン番号を必須にして確認し、額面を値引きして「利用済」にする
  kintone.events.on(['app.record.create.submit', 'app.record.edit.submit'], function (event) {
    var rc = event.record;
    var cr = ((rc.案件明細 && rc.案件明細.value) || []).filter(function (row) { return row.value.作業区分 && row.value.作業区分.value === COUPON_KIND; });
    PENDING_COUPONS = [];
    var nowNos = cr.map(function (row) { return row.value.クーポン番号 ? String(row.value.クーポン番号.value || '').trim().toUpperCase() : ''; });
    RELEASE_COUPONS = ORIG_COUPONS.filter(function (n) { return nowNos.indexOf(n) < 0; });
    if (!cr.length || !cr[0].value.クーポン番号) return event;
    var nos = cr.map(function (row) { return String(row.value.クーポン番号.value || '').trim().toUpperCase(); });
    if (nos.some(function (n) { return !n; })) { event.error = '「クーポン利用」の明細には、クーポン番号を入れてください。'; return event; }
    if (nos.some(function (n, i) { return nos.indexOf(n) !== i; })) { event.error = '同じクーポン番号が2つの明細に入っています。'; return event; }
    return Promise.all(nos.map(couponFind)).then(function (cs) {
      for (var i = 0; i < cs.length; i++) {
        var er = couponCheck(cs[i], rc);
        if (er) { event.error = 'クーポン ' + nos[i] + '：' + er; return event; }
      }
      cs.forEach(function (c, i) {
        var v = cr[i].value;
        v.クーポン番号.value = nos[i]; v.数量.value = '1';
        if (v.企画名 && /^クーポンご利用/.test(v.企画名.value || '')) v.企画名.value = 'クーポンご利用（' + nos[i] + '）'; v.単価.value = String(-Math.abs(Number(c[CF.amount].value)));
        if (v.単位) v.単位.value = '式';
        if (c[CF.status].value !== '利用済') PENDING_COUPONS.push(c);
      });
      return event;
    }).catch(function (e) { console.error(e); event.error = 'クーポンを確認できませんでした。もう一度保存してください。'; return event; });
  });
  kintone.events.on(['app.record.create.submit.success', 'app.record.edit.submit.success'], function (event) {
    var list = PENDING_COUPONS, rel = RELEASE_COUPONS; PENDING_COUPONS = []; RELEASE_COUPONS = [];
    if (!list.length && !rel.length) return event;
    return Promise.all(list.map(function (c) { return couponUse(c, event.record); }).concat(rel.map(function (n) { return couponRelease(n, event.record); }))).then(function () { return event; }, function (e) { console.error(e); window.alert('案件は保存しましたが、クーポンを「利用済」にできませんでした。クーポン管理で確認してください。'); return event; });
  });

  // 2026-11-18 kintone標準の追加・編集画面（旧案件管理）で保存したときも、案件開始日・終了日・エリア・配布方法・納品日を明細に合わせる
  kintone.events.on(['app.record.create.submit', 'app.record.edit.submit'], function (event) {
    try {
      var rc = event.record;
      if (!rc.案件明細) return event;
      var dv = deriveBasic((rc.案件明細.value || []).map(function (x) { return x.value; }), FORM);
      if (!FORM) delete dv.仕様; // 選択肢を確かめられないときは配布方法を触らない
      Object.keys(dv).forEach(function (k) { if (rc[k]) rc[k].value = dv[k]; });
    } catch (e) { console.error(e); }
    return event;
  });

  // 2026-11-17 kintone標準の追加・編集画面にも入力補助を出す
  kintone.events.on(['app.record.create.show', 'app.record.edit.show'], function (event) {
    setTimeout(async function () {
      var space = kintone.app.record.getHeaderMenuSpaceElement();
      if (!space || document.getElementById('eo-assist-std')) return;
      var P = await loadForm();
      var sub = P.案件明細.fields;
      var box = assistBox(function (list, mode) {
        var obj = kintone.app.record.get(), rec = obj.record;
        var cur = rec.案件明細.value || [];
        var blank = cur.every(function (rw) { return !(rw.value.作業区分 && rw.value.作業区分.value) && !(rw.value.数量 && rw.value.数量.value); });
        if (mode === 'replace' || blank) cur = [];
        list.forEach(function (o) {
          var v = {};
          Object.keys(sub).forEach(function (code) { var ty = sub[code].type; v[code] = { type: ty, value: ty === 'FILE' ? [] : '' }; });
          Object.keys(o).forEach(function (k) { if (sub[k] && o[k] !== '' && o[k] != null) v[k].value = String(o[k]); });
          if (v.消費税 && !v.消費税.value) v.消費税.value = '10%';
          if (v.単位 && !v.単位.value) v.単位.value = '部';
          if (!o.企画名 && v.企画名) v.企画名.value = autoKikaku(v, rec) || '';
          cur.push({ value: v });
        });
        rec.案件明細.value = cur;
        kintone.app.record.set(obj);
      });
      box.id = 'eo-assist-std';
      space.appendChild(box);
    }, 300);
    return event;
  });

  function erimaPresetNewCase(root) {
    var d = null;
    try { var raw = localStorage.getItem('erimaNewCaseFrom178'); if (raw) { localStorage.removeItem('erimaNewCaseFrom178'); d = JSON.parse(raw); } } catch (e) { d = null; }
    if (!d || Date.now() - d.ts > 5 * 60 * 1000) return;
    openNewCase(root, d);
  }

  kintone.events.on('app.record.index.show', function (event) {
    if (event.viewName !== CONF.VIEW_NAME) return event;
    var root = document.getElementById('eo-root');
    if (root) { boot(root); erimaPresetNewCase(root); }
    return event;
  });

  // 新しいタブで開いたレコードで、Kmailerのテンプレートを自動選択（案件管理・発注管理の両方で動く）
  kintone.events.on('app.record.detail.show', function (event) {
    var tpl = takeOpenTpl(CASE_APP, event.record.$id.value);
    if (tpl) openMailTemplate(tpl);
    return event;
  });
})();

// 2026-12-13 ツリード取り込み案件：案件の詳細・編集画面の上にも注意書きを出す
(function () {
  kintone.events.on(['app.record.detail.show', 'app.record.edit.show'], function (ev) {
    try {
      var r = ev.record;
      if (!/^(新聞折込_.+店_\d+週|ポスティング_.+店_\d+年\d+月)$/.test((r.project_name && r.project_name.value) || '')) return ev;
      if (String((r.name_partner && r.name_partner.value) || '').indexOf('Treead') < 0) return ev;
      var sp = kintone.app.record.getHeaderMenuSpaceElement();
      if (!sp || sp.querySelector('.eo-from233')) return ev;
      var d = document.createElement('div');
      d.className = 'eo-from233';
      d.style.cssText = 'margin:6px 10px;padding:8px 12px;border:2px solid #2E7BD6;border-radius:6px;background:#EAF3FF;color:#123;font-weight:bold;font-size:14px';
      var PPn = window.__eoIsPost(r.project_name && r.project_name.value);
      d.innerHTML = '📥 ' + (PPn ? 'ポスティング' : 'ツリード') + '専用受発注システム（' + (PPn ? '236' : '233') + '）から取り込んだ案件です。内容の変更は、' + (PPn ? '236' : '233') + '（<a href="' + (PPn ? '/k/236/' : '/k/233/') + '" target="_blank">' + (PPn ? 'Treead_ポスティング受発注' : 'Treead_新聞折込受発注') + '</a>）で行ってください。ここで直すと、次の取り込みで上書きされます。';
      sp.appendChild(d);
    } catch (e) { console.error(e); }
    return ev;
  });
})();

