/*
 * erima-180-invoice.js  ☆案件管理（180）「この案件の請求書を発行する」ボタン  2026-11-13（11-14 請求書パネル内へ移動・色を統一／12-17 再発行対応）
 *
 *  詳細画面の上に金色の［この案件の請求書を発行する］ボタンを出す。
 *  押すと内容を確認 → GAS → MF請求書API v3 で MF請求書を発行し、
 *  案件の「MF請求書（発行URL）」「MF請求書ID」に貼ってから画面を読み直す。
 *
 *   ・見積管理(182)に MF見積書つきの見積がある案件 … mfConvertToBilling（見積→請求に変換）
 *   ・それ以外 …………………………………………………… mfCreateBillingFromProject（案件明細から作成）
 *  発行済み（MF請求書URLあり）の案件では、押すと「開く」か「最新の内容で再発行する」かを選べる。
 *  （2026-12-17：以前は発行済みだと開くことしかできず、期間や金額が変わった案件を
 *   作り直す手段がなかったため、再発行できるように修正）
 *  GAS_URL / GAS_SECRET は 業務システム設定(211) から読む（JSには書かない）。
 */
(function () {
  'use strict';

  var CFG = {
    QUOTE_APP: 182,
    SETTINGS_APP: 211,
    MF_BILLING_BASE: 'https://invoice.moneyforward.com/billings/',
    BTN_ID: 'e5-invoice-btn',
  };

  function api(path, method, body) { return kintone.api(kintone.api.url(path, true), method, body); }
  function v(r, c) { return r[c] && r[c].value != null ? r[c].value : ''; }
  function ymd(d) { return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  function addDays(d, n) { var x = new Date(d.getTime()); x.setDate(x.getDate() + n); return x; }
  function endOfNextMonth(d) { return new Date(d.getFullYear(), d.getMonth() + 2, 0); }
  function yen(n) { return '¥' + Number(n || 0).toLocaleString(); }

  var settingsCache = null;
  function settings() {
    if (settingsCache) return Promise.resolve(settingsCache);
    return api('/k/v1/records', 'GET', { app: CFG.SETTINGS_APP, query: 'limit 50' }).then(function (r) {
      var s = {};
      r.records.forEach(function (x) { s[x.setting_key.value] = String(x.setting_value.value || '').trim(); });
      settingsCache = s;
      return s;
    });
  }

  function gas(action, data) {
    return settings().then(function (s) {
      if (!s.GAS_URL || !s.GAS_SECRET || /^PASTE/.test(s.GAS_SECRET)) throw new Error('業務システム設定の GAS_URL / GAS_SECRET が入っていません');
      return fetch('https://script.google.com/macros/s/AKfycby1tZZp4KyvEvlS9gcAd4szlwcrWuxJvZAbt7d0BbJXZgZi1O7CDCKmICdv97uBKo8O/exec', { /* v11固定: 2026-11-28 パネル→v11 */
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(Object.assign({ action: action, secret: s.GAS_SECRET }, data)),
      }).then(function (r) { return r.json(); }).then(function (res) {
        if (!res.ok) throw new Error(res.message || 'うまくいきませんでした');
        return res;
      });
    });
  }

  // 見積管理の MF見積書ID（無ければ空）
  function findQuote(projectNo) {
    if (!projectNo) return Promise.resolve(null);
    return api('/k/v1/records', 'GET', {
      app: CFG.QUOTE_APP, query: 'project_number = "' + projectNo + '" order by $id desc limit 5',
    }).then(function (r) {
      for (var i = 0; i < r.records.length; i++) {
        var q = r.records[i];
        var id = v(q, 'mf_quote_id');
        if (!id) { var m = String(v(q, 'mf_quotation_link')).match(/\/quotes\/([A-Za-z0-9_-]+)/); id = m ? m[1] : ''; }
        if (id) return { quoteId: id, recordId: q.$id.value };
      }
      return null;
    }).catch(function () { return null; });
  }

  var EXCISE = { '10%': 'ten_percent', '8%': 'eight_percent', '8%(軽減税率)': 'eight_percent_as_reduced_tax_rate', '5%': 'five_percent', '非課税': 'untaxable', '不課税': 'non_taxable', '免税': 'tax_exemption' };

  // ---- 2026-12-13 変更：エリア別内訳の展開 ----
  // 案件明細の「品目詳細」に  #AREAS=[{"a":"磐田市","q":25000,"p":3.9,"d":"2026-11-30"}, ...]  があれば、その明細1行を、エリアごとの請求書行に展開する。
  // 展開後の合計（Σ q×p）が、その明細行の単価×数量と一致しないときは展開せず、従来どおり1行で出す。
  var AREAS_RE = /^#AREAS=(.*)$/m;
  function parseAreas(detailText) {
    var m = AREAS_RE.exec(detailText || '');
    if (!m) return { areas: null, rest: detailText || '' };
    var areas = null;
    try { areas = JSON.parse(m[1]); } catch (e) { areas = null; }
    var rest = String(detailText).replace(AREAS_RE, '').replace(/\n{2,}/g, '\n').replace(/^\n|\n$/g, '');
    return { areas: Array.isArray(areas) && areas.length ? areas : null, rest: rest };
  }
  function buildItems(rec) {
    var items = [];
    (v(rec, '案件明細') || []).map(function (row) { return row.value; })
      .filter(function (x) { return v(x, '企画名') || v(x, '作業区分'); })
      .forEach(function (x) {
        var parsed = parseAreas(v(x, '品目詳細'));
        var detail = [parsed.rest, v(x, '帳票用備考')].filter(Boolean).join('\n');
        var excise = EXCISE[v(x, '消費税') || '10%'] || 'ten_percent';
        var deliv = v(x, '完了日') || v(x, '納品日') || '';
        var rowTotal = Number(v(x, '数量') || 0) * Number(v(x, '単価') || 0);
        var expanded = null;
        if (parsed.areas) {
          var sum = parsed.areas.reduce(function (s, a) { return s + Math.round(Number(a.q) * Number(a.p)); }, 0);
          if (sum === Math.round(rowTotal)) expanded = parsed.areas;
        }
        if (expanded) {
          expanded.forEach(function (a) {
            items.push({ name: a.a + ' 配布代', detail: '', unit: '部', quantity: Number(a.q), price: Number(a.p), excise: excise, delivery_date: a.d || deliv });
          });
        } else {
          items.push({ name: v(x, '企画名') || v(x, '作業区分'), detail: detail, unit: v(x, '単位'), quantity: Number(v(x, '数量') || 0), price: Number(v(x, '単価') || 0), excise: excise, delivery_date: deliv });
        }
      });
    return items;
  }

  function buildBilling(rec) {
    var today = new Date();
    var pay = v(rec, '支払方法');
    var due = pay === '都度支払い' ? addDays(today, 7) : endOfNextMonth(today);
    var items = buildItems(rec);
    var sales = items.map(function (i) { return i.delivery_date; }).filter(Boolean).sort().pop() || v(rec, 'project_end_date') || ymd(today);
    return {
      projectRecordId: rec.$id.value,
      projectNumber: v(rec, 'project_number'),
      departmentId: v(rec, 'department_id'),
      partnerId: v(rec, 'partner_id'),
      partnerName: v(rec, 'name_partner'),
      title: v(rec, 'project_name'),
      billingDate: ymd(today),
      dueDate: ymd(due),
      salesDate: sales,
      paymentMethod: pay,
      items: items,
    };
  }

  function css() {
    if (document.getElementById('e5-css')) return;
    var s = document.createElement('style');
    s.id = 'e5-css';
    s.textContent = [
      '#' + CFG.BTN_ID + '{display:inline-flex;align-items:center;gap:6px;background:#fff;color:#2b7fd4;border:2px solid #2b7fd4;border-radius:22px;padding:7px 20px;font-weight:bold;font-size:15px;cursor:pointer;margin:0}',
      '#' + CFG.BTN_ID + ':hover{background:#2b7fd4;color:#fff}',
      '#' + CFG.BTN_ID + '[disabled]{opacity:.6;cursor:wait}',
      '#' + CFG.BTN_ID + ' svg{width:16px;height:16px;flex:none}',
    ].join('');
    document.head.appendChild(s);
  }

  // 金色の請求書アイコン
  var ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><defs><linearGradient id="e5g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff6cc"/><stop offset="1" stop-color="#ffd54a"/></linearGradient></defs>' +
    '<path d="M6 2h9l5 5v14.5l-2-1.3-2 1.3-2-1.3-2 1.3-2-1.3-2 1.3-2-1.3V2z" fill="url(#e5g)" stroke="#7a5c00" stroke-width="1.2" stroke-linejoin="round"/>' +
    '<path d="M15 2v5h5" fill="none" stroke="#7a5c00" stroke-width="1.2" stroke-linejoin="round"/>' +
    '<path d="M8.5 11h7M8.5 14h7M8.5 17h4" stroke="#7a5c00" stroke-width="1.4" stroke-linecap="round"/></svg>';

  function confirmText(b, quote, reissue) {
    var total = b.items.reduce(function (s, i) { return s + i.quantity * i.price; }, 0);
    var lines = [
      reissue ? 'この案件のMF請求書を「最新の内容」で再発行します。よろしいですか？' : 'この案件のMF請求書を発行します。よろしいですか？',
    ];
    if (reissue) {
      lines.push('※既存の発行URLは、新しく発行する請求書のものに置き換わります（元の請求書はMF上にそのまま残ります）。');
    }
    lines.push(
      '',
      '取引先：' + b.partnerName,
      '件名：' + b.title,
      '請求日：' + b.billingDate + '　支払期限：' + b.dueDate + '（' + (b.paymentMethod || '支払方法未設定') + '）',
      '金額（税別）：' + yen(total) + '　明細 ' + b.items.length + '行',
      '作り方：' + (quote ? 'MF見積書から変換' : '案件明細から作成')
    );
    return lines.join('\n');
  }

  function issue(btn) {
    kintone.api(kintone.api.url('/k/v1/record', true), 'GET', { app: kintone.app.getId(), id: kintone.app.record.getId() }).then(function (r) {
      var rec = r.record;
      var url = v(rec, 'mf_billing_url');
      var reissue = false;
      if (url) {
        if (window.confirm('この案件はMF請求書を発行済みです。\nMF請求書を開きますか？\n\n（キャンセルすると、期間や金額など最新の案件内容で請求書を再発行できます）')) {
          window.open(url, '_blank');
          return null;
        }
        reissue = true;
      }
// department_id check removed (not required by MF API v3)
      var b = buildBilling(rec);
      if (!b.items.length) throw new Error('案件明細がありません');
      return findQuote(b.projectNumber).then(function (quote) {
        if (!window.confirm(confirmText(b, quote, reissue))) return null;
        btn.disabled = true;
        btn.lastChild.textContent = reissue ? ' 再発行中…' : ' 発行中…';
        var call = quote
          ? gas('mfConvertToBilling', { quoteId: quote.quoteId, quoteRecordId: quote.recordId, projectRecordId: b.projectRecordId })
          : gas('mfCreateBillingFromProject', { billing: b });
        return call.then(function (res) {
          var bid = res.billingId || '';
          var link = res.url || (bid ? CFG.MF_BILLING_BASE + bid : '');
          var upd = { mf_billing_id: { value: bid }, mf_billing_url: { value: link } };
          if (res.shareUrl) {
            upd.mf_billing_share_url = { value: res.shareUrl };
          } else if (reissue) {
            // 再発行時は古い共有リンクを残さない（新しい請求書には新しい共有リンクが必要なため）
            upd.mf_billing_share_url = { value: '' };
          }
          return api('/k/v1/record', 'PUT', { app: kintone.app.getId(), id: b.projectRecordId, record: upd }).then(function () {
            window.alert(reissue
              ? '最新の案件内容でMF請求書を再発行し、発行URLを差し替えました。\n先方へ送る際は、MFで新しい共有リンクを発行して「📋 共有リンクを貼り付け」で保存し、メール件名には「再送：」を付けてください。'
              : 'MF請求書を発行し、案件に発行URLを貼りました。\n送付用の共有リンクはMFで発行して「📋 共有リンクを貼り付け」で保存してください。');
            location.reload();
          });
        });
      });
    }).catch(function (e) {
      var m = (e && e.message) || String(e);
      if (/unknown|不明|未対応|action/i.test(m)) m += '\n（GASに mfCreateBillingFromProject がまだ追加されていない可能性があります）';
      window.alert('請求書を発行できませんでした：\n' + m);
    }).then(function () {
      btn.disabled = false;
      btn.lastChild.textContent = ' この案件の請求書を発行する';
    });
  }

  kintone.events.on('app.record.detail.show', function (event) {
    var space = kintone.app.record.getHeaderMenuSpaceElement();
    if (!space || document.getElementById(CFG.BTN_ID)) return event;
    css();
    var b = document.createElement('button');
    b.id = CFG.BTN_ID;
    b.type = 'button';
    b.title = 'この案件の内容でMF請求書を発行し、発行URLを案件に貼ります（発行済みの場合は再発行もできます）';
    b.innerHTML = ICON;
    b.appendChild(document.createTextNode(' この案件の請求書を発行する'));
    b.addEventListener('click', function () { issue(b); });
    // 11-14 再構成：請求書パネルの「① MF請求書（発行URL）」の行に置く。発行済みなら行に［MF請求書を開く］があるので出さない
    var issued = event.record.mf_billing_url && event.record.mf_billing_url.value;
    if (issued && document.getElementById('eb-panel')) return event;
    var placeInPanel = function () { var row = document.getElementById('eb-row1'); if (!row) return false; row.insertBefore(b, row.children[1] || null); return true; };
    if (!placeInPanel()) { space.appendChild(b); var tries = 0; var timer = setInterval(function () { if (placeInPanel() || ++tries > 40) clearInterval(timer); }, 250); }
    return event;
  });
})();
