// ===================================================
// MF請求書連携 GAS WebApp (OAuth2版) v11
// Erima案件管理(Kintone App:182) → MoneyForward請求書API v3
// ===================================================
// デプロイ設定: ウェブアプリ / 次のユーザーとして実行: 自分 / アクセスできるユーザー: 全員
//
// 【ライブラリ】
//   OAuth2: 1B7FSrk5Zi6L1rSxxTDgDEUsPzlukDsi4KGuTMorsTQHhGBzBkMB4WLiH
//
// 【ScriptProperties (スクリプトプロパティ) に設定する値】
//   MF_CLIENT_ID         : MoneyForward OAuth2 クライアントID
//   MF_CLIENT_SECRET     : MoneyForward OAuth2 クライアントシークレット
//   KINTONE_API_TOKEN    : Kintone APIトークン (App:182 案件管理)
//   MF_TOKEN_AUTH_METHOD : (任意) 'post' にするとBasicヘッダーを使わずbodyで認証
//
// 【v11での変更点 (2026/11/28)】
//   - OAuth2エンドポイントを公式仕様に修正 (api.biz.moneyforward.com)
//   - scope を 'mfc/invoice/data.write' に修正（旧 'invoice' はv3では無効）
//   - トークン保存先を ScriptProperties に変更（認証が安定して持続する）
//   - 請求書作成を v3 正式エンドポイント POST /invoice_template_billings に変更
//   - 取引先解決: 顧客マスタ(178)のMF ID最優先 → 名前正規化突合 → 新規作ac成
//   - 支払期日: 顧客マスタの支払月・支払日から due_date を計算（無ければ翌月末）
//   - action: 'ping' / 'list_partners' / 'resolve_partner' を追加
// ===================================================

const MF_API_BASE    = 'https://invoice.moneyforward.com/api/v3';
const MF_AUTH_URL    = 'https://api.biz.moneyforward.com/authorize';
const MF_TOKEN_URL   = 'https://api.biz.moneyforward.com/token';
const MF_SCOPE       = 'mfc/invoice/data.write';
const KINTONE_DOMAIN = 'erima.cybozu.com';
const KINTONE_QUOTE_APP_ID    = '182'; // 見積管理（見積書）
const KINTONE_PROJECT_APP_ID  = '180'; // 案件管理（請求書）
const KINTONE_CUSTOMER_APP_ID = '178'; // 顧客・担当マスタ
const KINTONE_APP_ID = KINTONE_QUOTE_APP_ID; // 後方互換

function getKintoneApiToken() {
  return PropertiesService.getScriptProperties().getProperty('KINTONE_API_TOKEN');
}

function getMfOAuthService() {
  const props        = PropertiesService.getScriptProperties();
  const clientId     = props.getProperty('MF_CLIENT_ID');
  const clientSecret = props.getProperty('MF_CLIENT_SECRET');
  const service = OAuth2.createService('moneyforward_v3')
    .setAuthorizationBaseUrl(MF_AUTH_URL)
    .setTokenUrl(MF_TOKEN_URL)
    .setClientId(clientId)
    .setClientSecret(clientSecret)
    .setCallbackFunction('authCallback')
    .setPropertyStore(PropertiesService.getScriptProperties())
    .setScope(MF_SCOPE)
    .setParam('response_type', 'code');
  if (props.getProperty('MF_TOKEN_AUTH_METHOD') !== 'post') {
    service.setTokenHeaders({
      'Authorization': 'Basic ' + Utilities.base64Encode(clientId + ':' + clientSecret)
    });
  }
  return service;
}

function authCallback(request) {
  const service    = getMfOAuthService();
  const authorized = service.handleCallback(request);
  if (authorized) {
    return HtmlService.createHtmlOutput('<h2>認証OK</h2><p>このタブは閉じて構いません。Kintoneに戻って請求書発行をお試しください。</p>');
  } else {
    return HtmlService.createHtmlOutput('<h2>認証NG</h2><p>認証に失敗しました。もう一度お試しください。</p>');
  }
}

function getAuthorizationUrl() {
  const service = getMfOAuthService();
  if (!service.hasAccess()) {
    const url = service.getAuthorizationUrl();
    console.log('認証URL: ' + url);
    return url;
  }
  return 'すでに認証済みです';
}

function resetAuth() {
  getMfOAuthService().reset();
  console.log('認証情報をリセットしました');
}

function doPost(e) {
  try {
    const data   = JSON.parse(e.postData.contents);
    const action = data.action || 'create_invoice';
    if (action === 'debugInfo')       return jsonResponse({app: KINTONE_APP_ID, build: 'v23', hasItems: (typeof extractKintoneItems === 'function')});
    if (action === 'mfFetchQuoteLink') return fetchQuoteLinkAction(data);
    if (action === 'ping')            return jsonResponse({success: true, pong: true, version: 'v14', quoteApp: KINTONE_QUOTE_APP_ID, projectApp: KINTONE_PROJECT_APP_ID});
    if (action === 'inspectBilling')   return inspectBillingAction(data);
    if (action === 'setPaymentStatus') return setPaymentStatusAction(data);
    if (action === 'billingsSummary')  return billingsSummaryAction(data);
    if (action === 'create_invoice')  return createInvoice(data);
    if (action === 'resolve_partner') return resolvePartnerAction(data);
            if (action === 'mfCreateQuote')      return createQuoteAction(data);
    if (action === 'list_partners')   return listPartnersAction(data);
    if (action === 'mfCreateBillingFromProject') return createFromProjectAction(data.billing && data.billing.projectRecordId);
    if (action === 'mfConvertToBilling')          return createFromProjectAction(data.projectRecordId);
        if (action === 'mfCreateBillingMonthly') return createMonthlyBillingAction(data.billing);

    return jsonResponse({success: false, error: 'Unknown action: ' + action});
  } catch (err) {
    console.error('doPost error:', err);
    return jsonResponse({success: false, error: err.toString()});
  }
}

function doGet(e) {
  const params = e ? e.parameter : {};
  if (params.code || params.error) {
    return ContentService.createTextOutput('OAuth callback processed.')
      .setMimeType(ContentService.MimeType.TEXT);
  }
  const service = getMfOAuthService();
  if (!service.hasAccess()) {
    const authUrl = service.getAuthorizationUrl();
    return HtmlService.createHtmlOutput(
      '<h2>MoneyForward認証が必要です</h2>' +
      '<p><a href="' + authUrl + '" target="_blank">こちらをクリックして認証してください</a></p>'
    );
  }
  return ContentService.createTextOutput('MF Invoice GAS WebApp v11 is running. 認証済み。')
    .setMimeType(ContentService.MimeType.TEXT);
}

function createInvoice(data) {
  const service = getMfOAuthService();
  if (!service.hasAccess()) {
    return jsonResponse({
      success: false,
      auth_url: service.getAuthorizationUrl(),
      error: 'MoneyForward認証が必要です（エラー横のリンクから再認証してください）'
    });
  }
  const recordId = data.record_id;
  const record   = data.record || {};
  const customer = data.customer || {};
  try {
    const resolved = resolveMfPartner(customer, record);
    const invoice  = createMfBilling(resolved.department_id, record, customer);
    if (invoice && invoice.id) {
      updateKintoneRecord(recordId, invoice, KINTONE_PROJECT_APP_ID);
      return jsonResponse({
        success:            true,
        invoice_id:         invoice.id,
        invoice_url:        invoice.pdf_url || '',
        partner_id:         resolved.partner_id,
        department_id:      resolved.department_id,
        partner_created:    resolved.created,
        partner_resolved_by: resolved.resolved_by
      });
    }
    return jsonResponse({success: false, error: '請求書の作成に失敗しました', detail: JSON.stringify(invoice)});
  } catch (err) {
    console.error('createInvoice error:', err);
    return jsonResponse({success: false, error: err.toString()});
  }
}

function resolveMfPartner(customer, record) {
  if (customer.mf_partner_id && customer.mf_department_id) {
    return {
      partner_id:    customer.mf_partner_id,
      department_id: customer.mf_department_id,
      created:       false,
      resolved_by:   'kintone_master'
    };
  }
  const name = (customer.name || record['取引先'] || '').trim();
  if (!name) throw new Error('取引先名が空のため発行できません。案件の「☆取引先」と顧客マスタをご確認ください。');

  const target = normalizeName(name);
  let found = null;
  const byName = callMfApi('GET', MF_API_BASE + '/partners?per_page=100&name=' + encodeURIComponent(name));
  if (byName && byName.data) {
    found = byName.data.find(function(p) { return normalizeName(p.name) === target; }) || null;
  }
  if (!found) {
    for (let page = 1; page <= 30; page++) {
      const res = callMfApi('GET', MF_API_BASE + '/partners?per_page=100&page=' + page);
      if (!res || !res.data || res.data.length === 0) break;
      found = res.data.find(function(p) { return normalizeName(p.name) === target; }) || null;
      if (found) break;
      if (res.pagination && page >= res.pagination.total_pages) break;
    }
  }
  if (found) {
    let deptId = null;
    const depts = found.departments || [];
    const wantPerson = normalizeName(customer.person_name || '');
    const wantDept   = normalizeName(customer.person_dept || '');
    if (wantPerson) {
      const hitP = depts.filter(function(d) { return normalizeName(d.person_name || '') === wantPerson; })[0];
      if (hitP) deptId = hitP.id;
    }
    if (!deptId && wantDept) {
      const hitD = depts.filter(function(d) { return normalizeName(d.name || d.person_dept || '') === wantDept; })[0];
      if (hitD) deptId = hitD.id;
    }
    if (!deptId && !wantPerson && !wantDept && depts.length > 0) deptId = depts[0].id;
    if (!deptId) {
      const dept = callMfApi('POST', MF_API_BASE + '/partners/' + found.id + '/departments', buildDepartmentPayload(customer));
      deptId = dept.id;
    }
    return {partner_id: found.id, department_id: deptId, created: false, resolved_by: 'mf_name_match'};
  }

  const payload = {
    name:        name,
    name_suffix: '御中',
    departments: [buildDepartmentPayload(customer)]
  };
  if (customer.name_kana) payload.name_kana = customer.name_kana;
  if (customer.code)      payload.code      = String(customer.code).slice(0, 30);
  else if (customer.record_no) payload.code = 'ERM-' + customer.record_no;
  const pds = buildPaymentDeadlineSetting(customer);
  if (pds) payload.payment_deadline_setting = pds;

  const created = callMfApi('POST', MF_API_BASE + '/partners', payload);
  if (!created || !created.id) throw new Error('取引先の作成に失敗: ' + JSON.stringify(created));
  const deptId = (created.departments && created.departments.length > 0) ? created.departments[0].id : null;
  if (!deptId) throw new Error('取引先は作成されましたが部門IDが取得できませんでした: ' + created.id);
  return {partner_id: created.id, department_id: deptId, created: true, resolved_by: 'mf_created'};
}

function buildDepartmentPayload(customer) {
  const dept = {};
  const zip = String(customer.zip || '').replace(/[^0-9\-]/g, '');
  if (/^\d{3}-?\d{4}$/.test(zip)) dept.zip = zip;
  const tel = String(customer.tel || '').trim();
  if (/^(\+)?[0-9０-９\-－ー−]{7,30}$/.test(tel)) dept.tel = tel;
  // 住所：都道府県 / 住所1 / 住所2
  if (customer.prefecture && customer.prefecture !== 'その他') {
    dept.prefecture = String(customer.prefecture).slice(0, 20);
  }
  if (customer.address1) {
    let a1 = String(customer.address1).trim();
    const pref = extractPrefecture(a1);
    if (pref) {
      if (!dept.prefecture) dept.prefecture = pref;
      a1 = a1.slice(pref.length).trim(); // 住所1の先頭にある都道府県は除く
    }
    dept.address1 = a1.slice(0, 80);
  } else if (customer.address) {
    let a = String(customer.address).trim();
    const pref = extractPrefecture(a);
    if (pref) {
      if (!dept.prefecture) dept.prefecture = pref;
      a = a.slice(pref.length).trim();
    }
    dept.address1 = a.slice(0, 80);
  }
  if (customer.address2) dept.address2 = String(customer.address2).slice(0, 80);
  // 担当者
  if (customer.person_name)  dept.person_name  = String(customer.person_name).slice(0, 35);
  if (customer.person_title) dept.person_title = String(customer.person_title).slice(0, 35);
  if (customer.person_dept)  dept.person_dept  = String(customer.person_dept).slice(0, 35);
  // メール（TO / CC）
  const email = String(customer.email || '').trim();
  if (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) dept.email = email.slice(0, 250);
  const cc = String(customer.cc_emails || '').trim();
  if (cc) dept.cc_emails = cc.slice(0, 250);
  if (Object.keys(dept).length === 0) dept.person_name = 'ご担当者';
  return dept;
}

function buildPaymentDeadlineSetting(customer) {
  const monthMap = {'翌月': 'next_month', '翌々月': 'two_months_after', '翌翌々月': 'three_months_after'};
  const dueMonth = monthMap[customer.payment_month];
  if (!dueMonth) return null;
  let dueDate = -1;
  const m = String(customer.payment_day || '').match(/^(\d{1,2})日$/);
  if (m) dueDate = parseInt(m[1], 10);
  return {due_month: dueMonth, due_date: dueDate, contingency_day: 'move_to_earlier_day'};
}

// 見積書：見積管理(182) → MF見積書
// 見積専用：kintone 見積管理(182) の items サブテーブル → MF /quotes の items
// ※ buildInvoiceItems は請求書側と共用で、price を持つ行を「整形済み」とみなす
//    ガードが入っている。kintoneの明細にも price があるため誤判定するので分離した。
function buildQuoteItems(record) {
  const rows = record['明細行'];
  const exciseMap = {
    '10%': 'ten_percent', '8%': 'eight_percent',
    '軽減8%': 'eight_percent_as_reduced_tax_rate',
    '非課税': 'tax_exemption', '対象外': 'untaxable', '0%': 'untaxable'
  };
  const num = function (x) { return parseFloat(String(x == null ? '' : x).replace(/[,，\s]/g, '')) || 0; };
  const items = [];
  if (rows && rows.length) {
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const qty = num(r['quantity']);
      const up  = num(r['unit_price']);
      if (qty <= 0 && up <= 0) continue;
      const parts = [r['作業区分'], r['仕様'], r['エリア'], r['サイズ']].filter(function (x) { return x; });
      const nm = (parts.join(' ') || String(r['detail'] || '') || '作業費').slice(0, 450);
      const item = { name: nm, quantity: qty, price: up, excise: exciseMap[String(r['excise'] || '10%')] || 'ten_percent' };
      if (r['unit'])   item.unit   = String(r['unit']).slice(0, 20);
      if (r['detail']) item.detail = String(r['detail']).slice(0, 450);
      if (r['配布期間']) item.detail = (item.detail ? item.detail + ' / ' : '') + '配布期間:' + r['配布期間'];
      items.push(item);
    }
  }
  if (items.length) return items;
  const amount = num(record['売上合計（税別）'] || record['金額']);
  const name   = (record['企画名'] || record['作業区分'] || '作業費').slice(0, 450);
  return [{ name: name, quantity: 1, price: amount, excise: 'ten_percent' }];
}

function createMfQuote(departmentId, record, customer) {
  const today   = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy-MM-dd');
  const dueDate = computeDueDate(customer);
  const items   = buildQuoteItems(record);
  const payload = {
    department_id: departmentId,
    quote_date:    today,
    expired_date:  (record['有効期限'] || dueDate),
    title:         (record['企画名'] || '見積書').slice(0, 200),
    memo:          (record['案件番号'] || '').slice(0, 450),
    items:         items
  };
  return callMfApi('POST', MF_API_BASE + '/quotes', payload);
}

// 請求書：案件管理(180) → MF請求書
function createMfBilling(departmentId, record, customer) {
  const today   = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy-MM-dd');
  const dueDate = computeDueDate(customer);
  const items   = buildInvoiceItems(record);
  const payload = {
    department_id: departmentId,
    billing_date:  today,
    due_date:      dueDate,
    title:         (record['企画名'] || '請求書').slice(0, 200),
    memo:          (record['案件番号'] || '').slice(0, 450),
    items:         items
  };
  const invoice = callMfApi('POST', MF_API_BASE + '/invoice_template_billings', payload);
  // APIレスポンスにdue_dateが含まれない場合に備えて、こちらで計算した値を必ず保持しておく
  if (invoice && !invoice.due_date) invoice.due_date = dueDate;
  return invoice;
}

// 案件明細(サブテーブル)の各行 → MF請求書の明細行配列
function buildLineItemsFromSubtable(rec) {
  const lines = [];
  const sub = rec['案件明細'] && rec['案件明細'].value;
  if (!sub || !sub.length) return lines;
  const projectName = (rec['project_name'] && rec['project_name'].value != null) ? String(rec['project_name'].value) : '';
  const fmtMd = function (s) { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || ''); return m ? (parseInt(m[2], 10) + '/' + parseInt(m[3], 10)) : ''; };
  sub.forEach(function (rowObj) {
    const row = rowObj.value || {};
    const rg  = function (c) { return (row[c] && row[c].value != null) ? String(row[c].value) : ''; };
    const num = function (c) { return parseFloat(rg(c).replace(/[,，]/g, '')) || 0; };
    const qty    = num('数量');
    const uprice = num('単価');
    const amount = num('金額');
    if (qty <= 0 && uprice <= 0 && amount <= 0) return;
    const name   = (projectName || rg('メール表示名') || rg('企画名') || (rg('作業区分') + ' ' + rg('仕様_1')).trim() || '作業費').slice(0, 450);
    const excise = /8\s*%|軽減/.test(rg('消費税')) ? 'eight_percent' : 'ten_percent';
    // 明細：配布期間・作業区分（仕様）とエリア・サイズを案件明細の項目から自動生成（手入力の「帳票用備考」には依存しない）
    const workName = rg('作業区分');
    const specName = rg('仕様_1');
    const workLabel = (workName && specName) ? (workName + '（' + specName + '）') : (workName || specName || '');
    const period = (rg('開始日') && rg('完了日')) ? (fmtMd(rg('開始日')) + '〜' + fmtMd(rg('完了日'))) : '';
    const workLine = [period, workLabel].filter(Boolean).join('　');
    const areaLine = [rg('エリア_0'), rg('サイズ')].filter(Boolean).join('　');
    const detail = [workLine, areaLine].filter(Boolean).join('\n').slice(0, 450);
    let item;
    if (qty > 0 && uprice > 0) {
      item = {name: name, quantity: qty, unit: rg('単位') || '', price: uprice, excise: excise};
    } else {
      item = {name: name, quantity: 1, price: amount, excise: excise};
    }
    if (detail) item.detail = detail;
    lines.push(item);
  });
  return lines;
}

function buildInvoiceItems(record) {
  // すでにMF形式へ整形済みの明細（price を持つ）はそのまま使う
  {
    const _r = record['明細行'];
    if (_r && _r.length && _r[0] && _r[0].price != null) return _r;
  }
  const rows = record['明細行'];
  if (rows && rows.length) {
    const exciseMap = {
      '10%': 'ten_percent', '8%': 'eight_percent',
      '軽減8%': 'eight_percent_as_reduced_tax_rate',
      '非課税': 'tax_exemption', '対象外': 'untaxable', '0%': 'untaxable'
    };
    const items = [];
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const num = function(x) { return parseFloat(String(x == null ? '' : x).replace(/[,，\s]/g, '')) || 0; };
      const qty = num(r['quantity']);
      const up  = num(r['unit_price']);
      if (qty <= 0 && up <= 0) continue;
      const parts = [r['作業区分'], r['仕様'], r['エリア'], r['サイズ']].filter(function(x) { return x; });
      const nm = (parts.join(' ') || String(r['detail'] || '') || '作業費').slice(0, 450);
      const item = { name: nm, quantity: qty, price: up, excise: exciseMap[String(r['excise'] || '10%')] || 'ten_percent' };
      if (r['unit'])   item.unit   = String(r['unit']).slice(0, 20);
      if (r['detail']) item.detail = String(r['detail']).slice(0, 450);
      if (r['配布期間']) item.detail = (item.detail ? item.detail + ' / ' : '') + '配布期間:' + r['配布期間'];
      items.push(item);
    }
    if (items.length) return items;
  }
  const raw    = String(record['売上合計（税別）'] || record['金額'] || '0').replace(/[,，]/g, '');
  const amount = parseFloat(raw) || 0;
  const name   = (record['企画名'] || record['作業区分'] || '作業費').slice(0, 450);
  return [{name: name, quantity: 1, price: amount, excise: 'ten_percent'}];
}

function extractKintoneItems(rec) {
  const tbl = rec && rec['items'];
  if (!tbl || !tbl.value || !tbl.value.length) return [];
  return tbl.value.map(function(row) {
    const val = row.value || {};
    const out = {};
    Object.keys(val).forEach(function(k) {
      out[k] = (val[k] && val[k].value != null) ? val[k].value : '';
    });
    return out;
  });
}

function computeDueDate(customer) {
  const monthAdd = {'翌月': 1, '翌々月': 2, '翌翌々月': 3}[customer.payment_month] || 1;
  const now = new Date();
  let d;
  const m = String(customer.payment_day || '').match(/^(\d{1,2})日$/);
  if (m) {
    const day     = parseInt(m[1], 10);
    const lastDay = new Date(now.getFullYear(), now.getMonth() + monthAdd + 1, 0).getDate();
    d = new Date(now.getFullYear(), now.getMonth() + monthAdd, Math.min(day, lastDay));
  } else {
    d = new Date(now.getFullYear(), now.getMonth() + monthAdd + 1, 0);
  }
  return Utilities.formatDate(d, 'Asia/Tokyo', 'yyyy-MM-dd');
}

function resolvePartnerAction(data) {
  const service = getMfOAuthService();
  if (!service.hasAccess()) {
    return jsonResponse({success: false, auth_url: service.getAuthorizationUrl(), error: 'MoneyForward認証が必要です'});
  }
  try {
    const allowCreate = data.allow_create === true;
    const customer    = data.customer || {};
    if (!allowCreate) {
      const name   = (customer.name || '').trim();
      if (!name) return jsonResponse({success: false, error: '顧客名が空です'});
      const target = normalizeName(name);
      const byName = callMfApi('GET', MF_API_BASE + '/partners?per_page=100&name=' + encodeURIComponent(name));
      const found  = (byName && byName.data) ? (byName.data.find(function(p){ return normalizeName(p.name) === target; }) || null) : null;
      if (!found) return jsonResponse({success: true, matched: false});
      return jsonResponse({
        success: true, matched: true,
        partner_id: found.id,
        department_id: (found.departments && found.departments[0]) ? found.departments[0].id : null
      });
    }
    const resolved = resolveMfPartner(customer, {});
    return jsonResponse({success: true, matched: true, partner_id: resolved.partner_id, department_id: resolved.department_id, created: resolved.created});
  } catch (err) {
    return jsonResponse({success: false, error: err.toString()});
  }
}

function listPartnersAction(data) {
  const service = getMfOAuthService();
  if (!service.hasAccess()) {
    return jsonResponse({success: false, auth_url: service.getAuthorizationUrl(), error: 'MoneyForward認証が必要です'});
  }
  try {
    const page = parseInt(data.page, 10) || 1;
    const res  = callMfApi('GET', MF_API_BASE + '/partners?per_page=100&page=' + page);
    const slim = (res.data || []).map(function(p) {
      return {
        id: p.id, code: p.code || '', name: p.name, name_kana: p.name_kana || '',
        department_ids: (p.departments || []).map(function(d) { return d.id; })
      };
    });
    return jsonResponse({success: true, page: page, pagination: res.pagination, partners: slim});
  } catch (err) {
    return jsonResponse({success: false, error: err.toString()});
  }
}

function normalizeName(s) {
  return String(s || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s　]+/g, '')
    .replace(/\(株\)/g, '株式会社')
    .replace(/\(有\)/g, '有限会社')
    .replace(/\(同\)/g, '合同会社');
}

function extractPrefecture(address) {
  const prefs = ['北海道','青森県','岩手県','宮城県','秋田県','山形県','福島県','茨城県','栃木県','群馬県','埼玉県','千葉県','東京都','神奈川県','新潟県','富山県','石川県','福井県','山梨県','長野県','岐阜県','静岡県','愛知県','三重県','滋賀県','京都府','大阪府','兵庫県','奈良県','和歌山県','鳥取県','島根県','岡山県','広島県','山口県','徳島県','香川県','愛媛県','高知県','福岡県','佐賀県','長崎県','熊本県','大分県','宮崎県','鹿児島県','沖縄県'];
  for (let i = 0; i < prefs.length; i++) {
    if (address.indexOf(prefs[i]) === 0) return prefs[i];
  }
  return null;
}


function updateQuoteRecord(recordId, quote, shareUrl) {
  const url = 'https://' + KINTONE_DOMAIN + '/k/v1/record.json';
  // mf_quotation_link は顧客に送るMF共有リンク（手で貼り付け）なので、ここでは上書きしない
  const rec = {
    mf_quote_id: {value: (quote && quote.id) ? String(quote.id) : ''}
  };
  if (shareUrl) rec.mf_quote_share_url = {value: String(shareUrl)};
  const options = {
    method: 'PUT', contentType: 'application/json',
    headers: {'X-Cybozu-API-Token': getKintoneApiToken()},
    payload: JSON.stringify({app: parseInt(KINTONE_QUOTE_APP_ID), id: parseInt(recordId), record: rec}),
    muteHttpExceptions: true
  };
  return JSON.parse(UrlFetchApp.fetch(url, options).getContentText());
}

function extractQuoteShareUrl(q) {
  if (!q) return '';
  const keys = ['acceptance_url', 'share_url', 'shared_url', 'public_url', 'document_url', 'web_url', 'online_url', 'quote_url'];
  for (let i = 0; i < keys.length; i++) {
    if (q[keys[i]]) return String(q[keys[i]]);
  }
  const hit = Object.keys(q).filter(function (k) {
    return typeof q[k] === 'string' && q[k].indexOf('/quotes/received/') > -1;
  });
  return hit.length ? String(q[hit[0]]) : '';
}

function fetchQuoteLinkAction(data) {
  try {
    const recordId = data.recordId || data.record_id;
    if (!recordId) return jsonResponse({ok: false, message: '見積レコードIDがありません'});
    const rec = fetchKintoneRecord(KINTONE_QUOTE_APP_ID, recordId);
    const quoteId = (rec['mf_quote_id'] && rec['mf_quote_id'].value) ? String(rec['mf_quote_id'].value) : '';
    if (!quoteId) return jsonResponse({ok: false, message: 'MF見積書IDが未設定です。先に「MF見積書を作成」を実行してください。'});
    const q = callMfApi('GET', MF_API_BASE + '/quotes/' + quoteId);
    const link = extractQuoteShareUrl(q);
    if (!link) {
      return jsonResponse({ok: false, keys: Object.keys(q || {}), message: 'MF側に共有リンクが見つかりませんでした。MFの見積書で「共有リンク」を発行してから、もう一度押してください。'});
    }
    updateQuoteRecord(recordId, q, link);
    return jsonResponse({ok: true, link: link, message: '共有リンクを取り込みました'});
  } catch (e) {
    return jsonResponse({ok: false, message: e.message});
  }
}

function updateKintoneRecord(recordId, invoice, appId) {
  // 注意(2026-12-11修正): 従来はここで appId 引数を無視し、常に KINTONE_APP_ID
  // (= KINTONE_QUOTE_APP_ID = 182、見積管理アプリ) に書き込んでいたバグがあった。
  // createFromProjectAction / createInvoice はどちらも KINTONE_PROJECT_APP_ID(180)
  // の recordId を渡しているため、実際には存在しない/無関係なapp182のレコードへ
  // 書き込もうとして失敗し、mf_billing_id・支払期日が案件管理(180)側に
  // 反映されていなかった。appId を実際に使うよう修正。
  const targetApp = parseInt(appId || KINTONE_PROJECT_APP_ID, 10);
  const url     = 'https://' + KINTONE_DOMAIN + '/k/v1/record.json';
  const dueDate = invoice.due_date || '';
  const record  = {
    mf_billing_id:  {value: invoice.id || ''},
    mf_billing_url: {value: invoice.pdf_url || ''}
  };
  if (dueDate) record['支払期日'] = {value: dueDate};
  const payload = {
    app: targetApp,
    id:  parseInt(recordId, 10),
    record: record
  };
  const options = {
    method:          'PUT',
    contentType:     'application/json',
    headers:         {'X-Cybozu-API-Token': getKintoneApiToken()},
    payload:         JSON.stringify(payload),
    muteHttpExceptions: true
  };
  const res = UrlFetchApp.fetch(url, options);
  if (dueDate && targetApp === parseInt(KINTONE_PROJECT_APP_ID, 10)) {
    try { syncDueDateToNyukinKanri(recordId, dueDate); } catch (e) { console.error('syncDueDateToNyukinKanri failed:', e); }
  }
  return JSON.parse(res.getContentText());
}

// -------------------------------------------------------
// 入金管理アプリ(231)へ支払期日(入金期限)を反映
// 「案件管理レコード番号」(フィールドコード:数値)で案件管理(180)の
// レコードと紐づく入金管理レコードを検索し、見つかった全件の
// 「入金期限」を更新する。
// -------------------------------------------------------
function syncDueDateToNyukinKanri(projectRecordId, dueDate) {
  const NYUKIN_KANRI_APP_ID = 231;
  const records = fetchKintoneRecordsByQuery(
    NYUKIN_KANRI_APP_ID,
    '数値 = ' + parseInt(projectRecordId, 10)
  );
  records.forEach(function (rec) {
    const url     = 'https://' + KINTONE_DOMAIN + '/k/v1/record.json';
    const payload = {
      app:    NYUKIN_KANRI_APP_ID,
      id:     parseInt(rec['レコード番号'].value, 10),
      record: {'入金期限': {value: dueDate}}
    };
    UrlFetchApp.fetch(url, {
      method:             'PUT',
      contentType:        'application/json',
      headers:            {'X-Cybozu-API-Token': getKintoneApiToken()},
      payload:            JSON.stringify(payload),
      muteHttpExceptions: true
    });
  });
  return records.length;
}

function callMfApi(method, url, payload) {
  const service     = getMfOAuthService();
  const accessToken = service.getAccessToken();
  const options = {
    method:      method.toLowerCase(),
    contentType: 'application/json',
    headers: {
      'Authorization': 'Bearer ' + accessToken,
      'Accept':        'application/json'
    },
    muteHttpExceptions: true
  };
  if (payload) options.payload = JSON.stringify(payload);
  const res        = UrlFetchApp.fetch(url, options);
  const statusCode = res.getResponseCode();
  const text       = res.getContentText();
  if (statusCode >= 200 && statusCode < 300) return JSON.parse(text);
  throw new Error('MF API Error ' + statusCode + ': ' + text);
}


// ---------------------------------------------------------------
// 見積管理(App:182)の「MF見積書を作成」ボタン用
// ---------------------------------------------------------------
function createQuoteAction(data) {
  const service = getMfOAuthService();
    if (!service.hasAccess()) {
        return jsonResponse({ok: false, auth_url: service.getAuthorizationUrl(), message: 'MoneyForward認証が必要です。管理者で再認証してください。'});
          }
     var recordId = data.recordId || data.record_id || (data.data && (data.data.recordId || data.data.record_id));
    try {
      if (!recordId) return jsonResponse({ok: false, message: '見積レコードIDが取得できませんでした'});
            var rec = fetchKintoneRecord(KINTONE_APP_ID, recordId);
                          var g = function (c) { return (rec[c] && rec[c].value != null) ? String(rec[c].value) : ''; };
                              var record = {
                                    '取引先':           g('name_partner'),
                                          '案件番号':         g('partner_id'),
                                                '企画名':           g('title'),
                                                      '作業区分':         g('作業区分'),
                                                            '売上合計（税別）': g('受注合計税抜') || '0',
        '明細行':           extractKintoneItems(rec),
        '有効期限':         g('expired_date')
                                                                };
                                                                    var customer = {
                                                                          name:         g('name_partner'),
                                                                                zip:          g('zip'),
                                                                                      tel:          g('TEL'),
                                                                                            person_name:  g('person_name'),
                                                                                                  person_title: g('person_title'),
                                                                                                        person_dept:  g('department_name'),
        address1:     g('address1'),
        address2:     g('address2'),
        prefecture:   g('都道府県'),
                                                                                                              email:        g('メールアドレス'),
                                                                                                                    cc_emails:    ''
                                                                                                                        };
                                                                                                                            // CCメールアドレスがあれば追加
                                                                                                                                var ccFields = ['CCまとめ_0','CCまとめ_1','CCまとめ_2','CCまとめ_3','CCまとめ_4','CCまとめ_5'];
                                                                                                                                    var ccList = ccFields.map(function(k){return g(k);}).filter(function(x){return x;});
                                                                                                                                        if (ccList.length > 0) customer.cc_emails = ccList.join(',');
                                                                                                                                            // 顧客コードで顧客マスタ(178)から追加情報取得
                                                                                                                                                var custCode = g('顧客コード');
                                                                                                                                                    try {
                                                                                                                                                          if (custCode) {
                                                                                                                                                                  var cRec = fetchKintoneRecordByQuery('178', 'コード = "' + custCode + '"');
                                                                                                                                                                          if (cRec) {
                                                                                                                                                                                    var cg = function(c){return (cRec[c]&&cRec[c].value!=null)?String(cRec[c].value):'';};
                                                                                                                                                                                              if (!customer.zip)  customer.zip  = cg('郵便番号');
                                                                                                                                                                                                        if (!customer.tel)  customer.tel  = cg('電話番号') || cg('携帯番号');
                                                                                                                                                                                                                }
                                                                                                                                                                                                                      }
                                                                                                                                                                                                                          } catch(e) { console.log('顧客マスタ参照スキップ: ' + e.message); }

                                                                                                                                                                                                                              var resolved = resolveMfPartner(customer, record);
                                                                                                                                                                                                                                  var invoice = createMfQuote(resolved.department_id, record, customer);
                                                                                                                                                                                                                                      if (invoice && invoice.id) {
        var writeBackError = ''; try { updateQuoteRecord(recordId, invoice, extractQuoteShareUrl(invoice)); } catch (we) { writeBackError = we.message || String(we); console.error('updateQuoteRecord error:', we); }
        return jsonResponse({ok: true, url: invoice.pdf_url || '', billingId: invoice.id, shareUrl: invoice.pdf_url || '', message: writeBackError ? ('MF見積書は作成できましたが、kintoneへの書き戻しに失敗しました：' + writeBackError + ' ／ もう一度押すとMFに二重に作られます。ご注意ください。') : 'MF見積書を作成しました'});
                                                                                                                                                                                                                                                      }
                                                                                                                                                                                                                                                          return jsonResponse({ok: false, error: '見積書の作成に失敗しました'});
                                                                                                                                                                                                                                                            } catch (err) {
                                                                                                                                                                                                                                                                console.error('createQuoteAction error:', err);
                                                                                                                                                                                                                                                                    return jsonResponse({ok: false, message: err.message || err.toString(), error: err.message || err.toString()});
                                                                                                                                                                                                                                                                      }
                                                                                                                                                                                                                                                                      }
// -------------------------------------------------------
// パネルボタン(erima-180-invoice.js)用: 案件レコードから請求書発行
// 応答は {ok, url, billingId, shareUrl, message} 形式で返す
// -------------------------------------------------------
function createFromProjectAction(projectRecordId) {
  const service = getMfOAuthService();
  if (!service.hasAccess()) {
    return jsonResponse({ok: false, auth_url: service.getAuthorizationUrl(), message: 'MoneyForward認証が必要です。管理者で再認証してください。'});
  }
  try {
    if (!projectRecordId) return jsonResponse({ok: false, message: '案件レコードIDが取得できませんでした'});
    const rec = fetchKintoneRecord(KINTONE_PROJECT_APP_ID, projectRecordId);
    const g = function (c) { return (rec[c] && rec[c].value != null) ? String(rec[c].value) : ''; };
    const record = {
      '取引先':          g('name_partner'),
      '案件番号':        g('project_number'),
      '企画名':          g('project_name'),
      '作業区分':        g('作業区分'),
      '売上合計（税別）': g('売上合計_税別') || '0'
    };
    // 担当者・連絡先は案件(180)の「担当者（部門）」セクションから取得
    const ccList = ['メールアドレス_0','メールアドレス_1','メールアドレス_2','メールアドレス_3','メールアドレス_4','メールアドレス_5']
      .map(function (k) { return g(k); }).filter(function (x) { return x; });
    let customer = {
      name:         g('name_partner'),
      zip:          g('zip'),
      tel:          g('電話番号') || g('携帯番号'),
      person_name:  g('person_name'),
      person_title: g('person_title'),
      person_dept:  g('department_name'),
      email:        g('担当者メールアドレス'),
      cc_emails:    ccList.join(',')
    };
    const custCode = g('顧客コード');
    try {
      if (custCode) {
        const cms = fetchKintoneRecordsByQuery(178, 'レコード番号 = "' + custCode + '" limit 1');
        if (cms && cms.length) {
          const c = cms[0];
          const cg = function (code) { return (c[code] && c[code].value != null) ? String(c[code].value) : ''; };
          if (cg('name')) customer.name = cg('name');
          customer.name_kana        = cg('name_kana');
          customer.zip              = cg('郵便番号') || customer.zip;
          customer.tel              = cg('代表番号') || customer.tel;
          // 住所は顧客マスタ(178)が正。住所1=住所 / 住所2=建物・号室
          customer.address1         = cg('住所') || customer.address1;
          customer.address2         = cg('建物・号室') || customer.address2;
          customer.payment_month    = cg('支払月');
          customer.payment_day      = cg('支払日');
          customer.mf_partner_id    = cg('mf_partner_id');
          customer.mf_department_id = cg('mf_department_id');
          customer.record_no        = cg('レコード番号');
        }
      }
    } catch (e) { /* 顧客マスタ(178)が読めない場合は名前突合にフォールバック */ }
    record['明細行'] = buildLineItemsFromSubtable(rec);
    const resolved = resolveMfPartner(customer, record);
    const invoice  = createMfBilling(resolved.department_id, record, customer);
    if (invoice && invoice.id) {
      updateKintoneRecord(projectRecordId, invoice, KINTONE_PROJECT_APP_ID);
      if (customer.record_no && (customer.mf_partner_id !== resolved.partner_id || customer.mf_department_id !== resolved.department_id)) {
        try { writeBackCustomerMf(customer.record_no, resolved.partner_id, resolved.department_id); } catch (e) {}
      }
      return jsonResponse({ok: true, url: invoice.pdf_url || '', billingId: invoice.id, shareUrl: ''});
    }
    return jsonResponse({ok: false, message: '請求書の作成に失敗しました'});
  } catch (err) {
    console.error('createFromProjectAction error:', err);
    return jsonResponse({ok: false, message: err.toString()});
  }
}

function fetchKintoneRecord(app, id) {
  const url = 'https://' + KINTONE_DOMAIN + '/k/v1/record.json?app=' + app + '&id=' + id;
  const res = UrlFetchApp.fetch(url, {method: 'get', headers: {'X-Cybozu-API-Token': getKintoneApiToken()}, muteHttpExceptions: true});
  const j = JSON.parse(res.getContentText());
  if (!j.record) throw new Error('案件レコード取得に失敗しました: ' + res.getContentText());
  return j.record;
}

function getKintoneApiToken178() {
  return PropertiesService.getScriptProperties().getProperty('KINTONE_API_TOKEN_178');
}

function fetchKintoneRecordsByQuery(app, query, token) {
  const url = 'https://' + KINTONE_DOMAIN + '/k/v1/records.json?app=' + app + '&query=' + encodeURIComponent(query);
  const res = UrlFetchApp.fetch(url, {method: 'get', headers: {'X-Cybozu-API-Token': (token || getKintoneApiToken())}, muteHttpExceptions: true});
  const j = JSON.parse(res.getContentText());
  if (!j.records) throw new Error('records read failed: ' + res.getResponseCode() + ' : ' + res.getContentText().slice(0,300));
  return j.records;
}

function writeBackCustomerMf(recNo, pid, did) {
  const url = 'https://' + KINTONE_DOMAIN + '/k/v1/record.json';
  const payload = {app: 178, id: parseInt(recNo), record: {mf_partner_id: {value: pid}, mf_department_id: {value: did}}};
  const res = UrlFetchApp.fetch(url, {method: 'put', contentType: 'application/json', headers: {'X-Cybozu-API-Token': getKintoneApiToken()}, payload: JSON.stringify(payload), muteHttpExceptions: true});
  return JSON.parse(res.getContentText());
}

function fetchKintoneRecordByQuery(app, query) {
  const rs = fetchKintoneRecordsByQuery(app, query + ' limit 1');
  return (rs && rs.length) ? rs[0] : null;
}

// 2026-11-29 請求書の入金ステータス参照・更新（案件管理180の入金管理用。見積側とは無関係）
function inspectBillingAction(data) {
  const service = getMfOAuthService();
  if (!service.hasAccess()) return jsonResponse({ok: false, message: 'MoneyForward認証が必要です'});
  try {
    const id = data && (data.billingId || data.billing_id);
    if (!id) return jsonResponse({ok: false, message: '請求書IDが指定されていません'});
    const b = callMfApi('GET', MF_API_BASE + '/billings/' + id);
    return jsonResponse({
      ok: true,
      payment_status: b && b.payment_status,
      due_date:       b && b.due_date,
      billing_date:   b && b.billing_date,
      sales_date:     b && b.sales_date,
      posting_status: b && b.posting_status,
      email_status:   b && b.email_status,
      billing_number: b && b.billing_number,
      keys: b ? Object.keys(b) : []
    });
  } catch (err) { return jsonResponse({ok: false, message: String(err).slice(0, 300)}); }
}

function setPaymentStatusAction(data) {
  const service = getMfOAuthService();
  if (!service.hasAccess()) return jsonResponse({ok: false, message: 'MoneyForward認証が必要です'});
  const id = data && (data.billingId || data.billing_id);
  if (!id) return jsonResponse({ok: false, message: '請求書IDが指定されていません'});
  // 取得は日本語、更新は数字。0=未設定 / 1=未入金 / 2=入金済
  const map = {'未設定': '0', '未入金': '1', '入金済': '2', '入金済み': '2', '0': '0', '1': '1', '2': '2'};
  const raw = (data && data.value != null) ? String(data.value) : '2';
  const value = map[raw] || '2';
  try {
    const res = callMfApi('PUT', MF_API_BASE + '/billings/' + id + '/payment_status', {payment_status: value});
    return jsonResponse({ok: true, billingId: id, payment_status: res && res.payment_status});
  } catch (err) { return jsonResponse({ok: false, billingId: id, message: String(err).slice(0, 300)}); }
}

// 複数の請求書の入金ステータス・支払期日をまとめて取得する（kintoneへの取り込み用）
function billingsSummaryAction(data) {
  const service = getMfOAuthService();
  if (!service.hasAccess()) return jsonResponse({ok: false, message: 'MoneyForward認証が必要です'});
  const ids = (data && data.billingIds) || [];
  const out = [];
  for (let i = 0; i < ids.length && i < 100; i++) {
    try {
      const b = callMfApi('GET', MF_API_BASE + '/billings/' + ids[i]);
      out.push({id: ids[i], payment_status: b && b.payment_status, due_date: b && b.due_date, posting_status: b && b.posting_status, billing_number: b && b.billing_number});
    } catch (e) { out.push({id: ids[i], error: String(e).slice(0, 120)}); }
  }
  return jsonResponse({ok: true, billings: out});
}

function jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}


// ============================================================
// 月次一括請求（サイト払い）☆案件管理(180) [月次一括請求（サイト払い）] の「発行する」ボタン用　2026-12-07
//   action: 'mfCreateBillingMonthly'
//   ・「集計する」で表示した請求年月キーごとのグループ（顧客コード＋対象月）を、1グループ＝1枚のMF請求書にまとめて発行する
//   ・請求日＝対象月の末日 / 支払期日＝顧客マスタ(178)の「支払月」「支払日」から、請求日を基準に自動計算
//   ・取引先(MF側)の解決・明細行の組み立ては、単件発行(createFromProjectAction)と同じ既存ロジックをそのまま再利用する
//   ・発行できたグループの案件レコードすべてに mf_billing_id / mf_billing_url を書き戻す（次回の集計対象から外れる）
//   ・発行直前に対象案件を再取得し、すでに mf_billing_id が付いているもの（他の操作で個別発行済み等）は除外する
// ============================================================
function createMonthlyBillingAction(billing) {
  try {
    const b = billing || {};
    const targetYm = String(b.targetYm || '').trim();
    if (!/^\d{6}$/.test(targetYm)) return jsonResponse({ ok: false, message: '対象の年月が正しくありません。' });
    const groups = Array.isArray(b.groups) ? b.groups : [];
    if (!groups.length) return jsonResponse({ ok: false, message: '対象のグループがありません。' });

    const results = groups.map(function (g) {
      try {
        return billOneMonthlyGroup_(targetYm, g);
      } catch (err) {
        console.error('billOneMonthlyGroup_ error:', err);
        return { key: g && g.key, code: g && g.code, ok: false, message: String((err && err.message) || err) };
      }
    });
    return jsonResponse({ ok: true, results: results });
  } catch (err) {
    console.error('createMonthlyBillingAction error:', err);
    return jsonResponse({ ok: false, message: err.toString() });
  }
}

/** 1社・対象月ぶんの案件をまとめて1枚のMF請求書にする */
function billOneMonthlyGroup_(targetYm, g) {
  const custCode = String((g && g.code) || '').trim();
  const ids = (Array.isArray(g && g.ids) ? g.ids : []).map(String).filter(function (x) { return /^\d+$/.test(x); });
  if (!custCode || !ids.length) return { key: g && g.key, code: custCode, ok: false, message: '顧客コードまたは対象案件がありません。' };

  // 発行直前に最新状態を再取得（二重発行防止：他の操作で先に個別発行された分はここで除外される）
  const live = fetchKintoneRecordsByQuery(
    KINTONE_PROJECT_APP_ID,
        '$id in (' + ids.join(',') + ') limit ' + ids.length
  );
  const v = function (r, c) { return (r[c] && r[c].value != null) ? String(r[c].value) : ''; };
  const targets = live.filter(function (r) { return !v(r, 'mf_billing_id'); });
  if (!targets.length) {
    return { key: g && g.key, code: custCode, ok: true, already: true, message: 'この社・この月はすでに発行済みでした。' };
  }

  // 顧客マスタ(178)を取得（単件発行(createFromProjectAction)と同じフィールド構成）
      const cms = fetchKintoneRecordsByQuery(KINTONE_CUSTOMER_APP_ID, 'レコード番号 = "' + custCode + '" limit 1', getKintoneApiToken178());
  if (!cms || !cms.length) return { key: g && g.key, code: custCode, ok: false, message: '顧客マスタが見つかりません（' + custCode + '）。' };
  const c = cms[0];
  const cg = function (code) { return (c[code] && c[code].value != null) ? String(c[code].value) : ''; };
  const customer = {
    name: cg('name') || v(targets[0], 'name_partner') || '',
    name_kana: cg('name_kana'),
    zip: cg('郵便番号'),
    tel: cg('代表番号'),
    address1: cg('住所'),
    address2: cg('建物・号室'),
    payment_month: cg('支払月'),
    payment_day: cg('支払日'),
    mf_partner_id: cg('mf_partner_id'),
    mf_department_id: cg('mf_department_id'),
    record_no: cg('レコード番号')
  };
  if (!customer.name) return { key: g && g.key, code: custCode, ok: false, message: '取引先名が空のため発行できません。案件の「☆取引先」と顧客マスタをご確認ください。' };

  // 請求日＝対象月の末日 / 支払期日＝請求日を基準に、顧客マスタの支払月・支払日から計算
  const billingDate = lastDayOfMonth_(targetYm);
  const dueDate = computeDueDateFrom_(billingDate, customer);

// 案件ごとの明細行を作成（既存の「案件明細」サブテーブルをそのまま使い、数量・単価から小計をMF側で自動計算させる）
let items = [];
targets.forEach(function (r) {
  items = items.concat(buildLineItemsFromSubtable(r));
});
if (!items.length) return { key: g && g.key, code: custCode, ok: false, message: '明細が作成できませんでした。' };

  const resolved = resolveMfPartner(customer, toPlainRecord_(targets[0]));

  const payload = {
    department_id: resolved.department_id,
    billing_date: billingDate,
    due_date: dueDate,
        title: (targetYm.slice(0, 4) + '年' + targetYm.slice(4) + '月分　ご請求').slice(0, 200),
    memo: ('対象案件：' + targets.map(function (r) { return v(r, 'project_number'); }).join('、')).slice(0, 450),
    items: items
  };

  const invoice = callMfApi('POST', MF_API_BASE + '/invoice_template_billings', payload);
  if (!invoice || !invoice.id) return { key: g && g.key, code: custCode, ok: false, message: '請求書の作成に失敗しました。' };

  // 対象案件すべてに書き戻し（次回の集計対象から外す）
  const updates = targets.map(function (r) {
    return { id: r['$id'].value, record: { mf_billing_id: { value: invoice.id }, mf_billing_url: { value: invoice.pdf_url || '' } } };
  });
  updateKintoneRecordsBulk_(KINTONE_PROJECT_APP_ID, updates);

  // 顧客マスタのMF取引先ID/部門IDが未設定・変化していれば書き戻す（単件発行と同じ挙動）
  if (customer.record_no && (customer.mf_partner_id !== resolved.partner_id || customer.mf_department_id !== resolved.department_id)) {
    try { writeBackCustomerMf(customer.record_no, resolved.partner_id, resolved.department_id); } catch (e) {}
  }

  return {
    key: g && g.key, code: custCode, ok: true,
    billingId: invoice.id, url: invoice.pdf_url || '',
    count: targets.length, partner: customer.name
  };
}

/** yyyymm → その月の末日 (yyyy-MM-dd) */
function lastDayOfMonth_(ym) {
  const y = Number(ym.slice(0, 4)), m = Number(ym.slice(4, 6));
  const d = new Date(y, m, 0); // 翌月0日＝今月末日
  return Utilities.formatDate(d, 'Asia/Tokyo', 'yyyy-MM-dd');
}

/** 請求日（基準日）と顧客マスタの支払月・支払日から支払期日を計算
 *  computeDueDate(customer) と同じロジックだが、基準月を「今日」ではなく任意の請求日にできる版。
 *  月次一括請求は「対象月の末日」で締めるため、支払期日もその請求日を起点に計算する必要がある。 */
function computeDueDateFrom_(baseDateStr, customer) {
  const parts = String(baseDateStr).split('-').map(Number);
  const baseY = parts[0], baseM0 = parts[1] - 1; // 0-indexed month
  const monthAdd = { '翌月': 1, '翌々月': 2, '翌翌月': 3 }[customer.payment_month] || 1;
  let d;
  const m = String(customer.payment_day || '').match(/^(\d{1,2})日$/);
  if (m) {
    const day = parseInt(m[1], 10);
    const lastDay = new Date(baseY, baseM0 + monthAdd + 1, 0).getDate();
    d = new Date(baseY, baseM0 + monthAdd, Math.min(day, lastDay));
  } else {
    d = new Date(baseY, baseM0 + monthAdd + 1, 0);
  }
  return Utilities.formatDate(d, 'Asia/Tokyo', 'yyyy-MM-dd');
}

/** kintoneのレコード({value:...}形式)を {フィールドコード: 値} のプレーンオブジェクトに変換
 *  （buildInvoiceItems・resolveMfPartner など、単件発行で使っている既存関数にそのまま渡すため） */
function toPlainRecord_(rec) {
  const out = {};
  Object.keys(rec).forEach(function (k) {
    const f = rec[k];
    out[k] = (f && f.value != null) ? f.value : '';
  });
  return out;
}

/** 案件(180)への複数件書き戻しをまとめて実行 */
function updateKintoneRecordsBulk_(app, records) {
  const url = 'https://' + KINTONE_DOMAIN + '/k/v1/records.json';
  const options = {
    method: 'put',
    contentType: 'application/json',
    headers: { 'X-Cybozu-API-Token': getKintoneApiToken() },
    payload: JSON.stringify({ app: parseInt(app), records: records }),
    muteHttpExceptions: true
  };
  const res = UrlFetchApp.fetch(url, options);
  const code = res.getResponseCode();
  if (code < 200 || code >= 300) throw new Error('kintone書き戻し失敗: ' + code + ' : ' + res.getContentText());
  return JSON.parse(res.getContentText());
}