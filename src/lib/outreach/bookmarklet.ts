import {
  isDirectoryDomain,
  normalizeWebsiteUrl,
  type ParsedLeadInput,
} from "@/lib/outreach/parsers";

/**
 * Clutch 整页一键采集浏览器书签脚本（Bookmarklet）与批数据编解码工具。
 *
 * 为什么采用 `window.open(origin + "/outreach#batch=...")` 而不是跨域 `fetch`：
 *  1. 绝不向浏览器书签暴露任何长期 API Token；
 *  2. 不受源站（如 clutch.co）严格的 `connect-src` CSP 策略拦截；
 *  3. 直接复用用户当前浏览器已在 ClientFlow 个人正式站登录的 HttpOnly 会话。
 */

export type BookmarkletLeadPayload = {
  n: string;
  w: string;
  l?: string;
  s?: string;
  e?: string;
  u?: string;
};

function encodeBase64UrlUtf8(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function decodeBase64UrlUtf8(encoded: string): string {
  const base64 = encoded.replace(/-/g, "+").replace(/_/g, "/");
  const padding = (4 - (base64.length % 4)) % 4;
  const binary = atob(base64.padEnd(base64.length + padding, "="));
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

export function encodeBookmarkletBatch(items: BookmarkletLeadPayload[]): string {
  return encodeBase64UrlUtf8(JSON.stringify(items.slice(0, 60)));
}

/**
 * 解析 URL Hash `#batch=...` 或直接粘贴的编码串，并执行规范化与域名去重。
 */
export function decodeBookmarkletBatch(rawHashOrEncoded: string): ParsedLeadInput[] {
  const trimmed = rawHashOrEncoded.trim();
  if (!trimmed) return [];

  const encoded = trimmed.startsWith("#")
    ? trimmed.replace(/^#(?:batch=)?/, "")
    : trimmed.replace(/^batch=/, "");

  if (!encoded) return [];

  try {
    const parsed = JSON.parse(decodeBase64UrlUtf8(encoded)) as unknown;
    if (!Array.isArray(parsed)) return [];

    const seen = new Set<string>();
    const results: ParsedLeadInput[] = [];

    for (const item of parsed) {
      if (results.length >= 60 || !item || typeof item !== "object") continue;
      const record = item as Record<string, unknown>;
      const rawWebsite = typeof record.w === "string" ? record.w : "";
      const normalized = normalizeWebsiteUrl(rawWebsite);
      if (!normalized || isDirectoryDomain(normalized.normalizedDomain)) {
        continue;
      }
      if (seen.has(normalized.normalizedDomain)) continue;
      seen.add(normalized.normalizedDomain);

      const rawName = typeof record.n === "string" ? record.n.trim() : "";
      results.push({
        companyName: (rawName || normalized.normalizedDomain).slice(0, 200),
        websiteUrl: normalized.websiteUrl,
        normalizedDomain: normalized.normalizedDomain,
        source: "bookmarklet",
        ...(typeof record.u === "string" && record.u.trim()
          ? { sourceUrl: record.u.trim().slice(0, 500) }
          : {}),
        ...(typeof record.l === "string" && record.l.trim()
          ? { location: record.l.trim().slice(0, 160) }
          : {}),
        ...(typeof record.s === "string" && record.s.trim()
          ? { teamSize: record.s.trim().slice(0, 80) }
          : {}),
        ...(typeof record.e === "string" && record.e.includes("@")
          ? { contactEmail: record.e.trim().toLowerCase().slice(0, 200) }
          : {}),
      });
    }

    return results;
  } catch {
    return [];
  }
}

/**
 * 生成可拖入浏览器书签栏的 `javascript:(...)` 多目录通用一键采集脚本。
 * 兼容 Clutch、Make.com、n8n、Zapier、Xero、QuickBooks、WCAworld、NCBFAA、BIFA、JCtrans 等目录页，以及任意独立机构官网。
 */
export function buildClutchBookmarkletCode(origin: string): string {
  const safeOrigin = origin.replace(/\/+$/, "");

  const scriptBody = `
(function(){
  var targetOrigin = ${JSON.stringify(safeOrigin)};
  var host = location.hostname.toLowerCase();
  var items = [];
  var seen = {};
  var blockedHosts = ['clutch.co','linkedin.com','facebook.com','fb.com','twitter.com','x.com','instagram.com','youtube.com','youtu.be','tiktok.com','pinterest.com','google.com','apple.com','make.com','n8n.io','zapier.com','xero.com','intuit.com','wcaworld.com','ncbfaa.org','bifa.org','jctrans.com','apollo.io','cookiebot.com','onetrust.com','trustpilot.com','g2.com','capterra.com','zendesk.com','intercom.io','hubspot.com','calendly.com'];
  var directoryHosts = ['make.com','n8n.io','zapier.com','xero.com','intuit.com','wcaworld.com','ncbfaa.org','bifa.org','jctrans.com'];
  function isBlockedHost(h){
    for(var i=0;i<blockedHosts.length;i++){
      var b = blockedHosts[i];
      if(h === b || h.slice(-b.length - 1) === '.' + b) return true;
    }
    return false;
  }
  function isKnownDirectory(h){
    for(var i=0;i<directoryHosts.length;i++){
      var d = directoryHosts[i];
      if(h === d || h.slice(-d.length - 1) === '.' + d) return true;
    }
    return false;
  }
  function unwrap(href){
    try{
      var u = new URL(href, location.href);
      if(u.hostname === 'r.clutch.co'){
        return u.searchParams.get('u') || u.searchParams.get('url') || href;
      }
      return u.href;
    }catch(e){ return href; }
  }
  function pushItem(name, url, loc, size, email){
    try{
      var raw = unwrap(url);
      var parsed = new URL(raw);
      if(parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return;
      var h = parsed.hostname.toLowerCase().replace(/^www\\./, '');
      if(!h || isBlockedHost(h)) return;
      if(seen[h]) return;
      seen[h] = 1;
      items.push({n:(name||h).trim().slice(0,180), w:parsed.origin + (parsed.pathname === '/' ? '' : parsed.pathname), l:loc||undefined, s:size||undefined, e:email||undefined, u:location.href});
    }catch(e){}
  }
  function cleanLoc(raw){
    var s = (raw || '').replace(/\\s+/g, ' ').trim();
    s = s.replace(/^(location|位置|headquarters)\\s*[:：]?\\s*/i, '').trim();
    s = s.replace(/\\s*\\+\\s*\\d+\\s*(locations?|offices?)\\s*$/i, '').trim();
    if(!s || s.length < 2 || s.length > 100) return '';
    if(/^[$€£¥]/.test(s) || /\\/\\s*hr\\b/i.test(s) || /^undisclosed$/i.test(s)) return '';
    if(/^\\d[\\d,\\s\\-–+]*(\\s*employees?)?$/i.test(s)) return '';
    if(/^\\d+(\\.\\d+)?\\s*(\\(\\d+\\s*reviews?\\))?$/i.test(s)) return '';
    return s;
  }
  function extractMetaVal(card, prop){
    var el = card.querySelector('meta[itemprop="' + prop + '"], [itemprop="' + prop + '"]');
    if(!el) return '';
    return cleanLoc(el.getAttribute('content') || el.textContent || '');
  }
  function extractLoc(card){
    if(!card) return '';
    var city = extractMetaVal(card, 'addressLocality');
    if(city){
      var region = extractMetaVal(card, 'addressRegion');
      var country = extractMetaVal(card, 'addressCountry');
      var parts = [city];
      if(region && region.toLowerCase() !== city.toLowerCase()) parts.push(region);
      else if(country && country.toLowerCase() !== city.toLowerCase()) parts.push(country);
      var combined = cleanLoc(parts.join(', '));
      if(combined) return combined;
    }
    var locSel = '.provider__highlights-item.location .locality, .provider__highlights-item.location, .locality, .provider__highlights-item--location, [data-content*="location" i], [aria-label*="location" i], [title*="location" i], .location';
    var locEl = null;
    try{
      locEl = card.querySelector(locSel);
    }catch(e){
      locEl = card.querySelector('.provider__highlights-item.location .locality, .provider__highlights-item.location, .locality, .provider__highlights-item--location, [data-content*="Location"], [data-content*="location"], .location');
    }
    if(locEl){
      var directLoc = cleanLoc(locEl.textContent);
      if(directLoc) return directLoc;
    }
    var hl = card.querySelectorAll('.provider__highlights-item, .module-list .list-item');
    for(var j=0;j<hl.length;j++){
      var item = hl[j];
      var cls = (item.className || '') + ' ' + (item.getAttribute('data-content') || '') + ' ' + (item.getAttribute('aria-label') || '') + ' ' + (item.getAttribute('title') || '');
      if(/(min-project|hourly|rate|employees|reviews?|rating|project)/i.test(cls)) continue;
      var candidate = cleanLoc(item.textContent);
      if(candidate) return candidate;
    }
    return '';
  }
  function extractSize(card){
    if(!card) return '';
    var sizeEl = null;
    try{
      sizeEl = card.querySelector('.employees-count, .provider__highlights-item--employees, .provider__highlights-item.employees, [data-content*="employees" i]');
    }catch(e){
      sizeEl = card.querySelector('.employees-count, .provider__highlights-item--employees, .provider__highlights-item.employees, [data-content*="employees"], [data-content*="Employees"]');
    }
    return sizeEl ? (sizeEl.textContent || '').replace(/\\s+/g, ' ').trim() : '';
  }
  function extractCardName(card, anchor){
    if(card){
      var heading = card.querySelector('h1, h2, h3, h4, [class*="name"], [class*="title"], strong');
      if(heading && heading.textContent){
        var t = heading.textContent.replace(/\\s+/g, ' ').trim();
        if(t.length >= 2 && t.length <= 120) return t;
      }
    }
    var aText = (anchor && anchor.textContent ? anchor.textContent : '').replace(/\\s+/g, ' ').trim();
    if(aText && !/^(visit|website|site|learn more|view|open|官网|访问)$/i.test(aText) && aText.length <= 100){
      return aText;
    }
    return '';
  }
  if(host.indexOf('clutch.co') !== -1){
    var cards = document.querySelectorAll('li.provider, li.provider-row, [data-provider-id], .provider-list-item, .directory-list li');
    cards.forEach(function(card){
      var ext = card.querySelector('a[href*="r.clutch.co/redirect"], a.website-link__item, a[data-link_text="Visit Website"], a[target="_blank"][rel*="nofollow"]');
      if(!ext) return;
      var titleEl = card.querySelector('h3 a, .company_info a, .provider__title a, h2 a');
      pushItem(titleEl ? titleEl.textContent : '', ext.getAttribute('href'), extractLoc(card), extractSize(card));
    });
    if(items.length === 0){
      document.querySelectorAll('a[href*="r.clutch.co/redirect"]').forEach(function(a){
        var row = a.closest('li, article, div');
        var title = row && row.querySelector('h2, h3, .company_info') ? row.querySelector('h2, h3, .company_info').textContent : '';
        pushItem(title, a.getAttribute('href'), extractLoc(row), extractSize(row));
      });
    }
  } else if(isKnownDirectory(host)) {
    var anchors = document.querySelectorAll('a[href^="http://"], a[href^="https://"]');
    anchors.forEach(function(a){
      if(items.length >= 60) return;
      var href = a.getAttribute('href') || '';
      if(/(privacy|terms|cookie|policy|support|status|docs|blog|login|signup|register)/i.test(href)) return;
      var card = a.closest('article, li, tr, [class*="card"], [class*="partner"], [class*="member"], [class*="item"], section, div');
      var mailEl = card ? card.querySelector('a[href^="mailto:"]') : null;
      var mail = mailEl ? mailEl.getAttribute('href').replace(/^mailto:/i,'').split('?')[0] : '';
      pushItem(extractCardName(card, a), href, extractLoc(card), extractSize(card), mail);
    });
  } else {
    var mailEl = document.querySelector('a[href^="mailto:"]');
    var mail = mailEl ? mailEl.getAttribute('href').replace(/^mailto:/i,'').split('?')[0] : '';
    pushItem(document.title.split(/[|\\-–—]/)[0] || host, location.href, '', '', mail);
  }
  if(items.length === 0){
    alert('ClientFlow: 未在当前页面检测到可用的机构官网外链（请等待目录列表加载完成，或在目标机构详情页/官网内点击）。');
    return;
  }
  var json = JSON.stringify(items.slice(0, 60));
  var bytes = new TextEncoder().encode(json);
  var bin = '';
  for(var i=0;i<bytes.length;i++){ bin += String.fromCharCode(bytes[i]); }
  var b64 = btoa(bin).replace(/\\+/g,'-').replace(/\\//g,'_').replace(/=+$/,'');
  var dest = targetOrigin + '/outreach#batch=' + b64;
  var win = window.open(dest, '_blank');
  if(!win){
    if(navigator.clipboard && navigator.clipboard.writeText){
      navigator.clipboard.writeText(b64);
      alert('ClientFlow: 浏览器拦截了弹窗，已将 ' + items.length + ' 条线索编码复制到剪贴板，请回到 ClientFlow 外联页粘贴导入。');
    } else {
      prompt('ClientFlow: 请复制下方编码并粘贴到外联页导入（共 ' + items.length + ' 条）：', b64);
    }
  }
})();`.replace(/\s*\n\s*/g, "");

  return `javascript:${scriptBody}`;
}

export const buildUniversalDirectoryBookmarkletCode = buildClutchBookmarkletCode;
