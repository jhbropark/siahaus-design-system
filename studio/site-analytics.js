(function () {
  'use strict';

  var MEASUREMENT_ID = 'G-FFGE099JDE';
  var ADS_ID = 'AW-18499844443';
  var ADS_CONVERSION = 'AW-18499844443/0FlfCPm9hJwdENvytPVE';
  var FORM_ID = 'siahaus-project-brief';
  var FORM_ENDPOINT = 'https://formspree.io/f/xaeqleva';
  var LEAD_RELAY_ENDPOINT = 'https://script.google.com/macros/s/AKfycbyNd7HahWaM1sArcknVzvSKrEyhp0sm7Q2NdUlBPSj86HASOzk8MAQuco0LNqwvK-Xi/exec';
  var ATTRIBUTION_KEY = 'siahaus_attribution_v1';
  var CONSENT_KEY = 'siahaus_privacy_consent_v1';
  var CONSENT_VERSION = '2026-12-23';
  var PIXEL_ID = 'CzHuLfvuBEePBkXdSJ8k5U';
  var pixelReady = false;
  var measured = new Set();
  var attribution = {};
  var UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content'];
  var analyticsReady = false;
  var TRACKER_VERSION = 'siahaus-tracker-v2';
  var FLOW_ID;
  var LANDING_KEY = 'siahaus_campaign_landing_v2';
  function consentedFlowId() {
    var key = 'siahaus-flow-id-v2';
    var value;
    try { value = sessionStorage.getItem(key); } catch (_) {}
    if (value) return value;
    value = 'sia_flow_' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
    try { sessionStorage.setItem(key, value); } catch (_) {}
    return value;
  }

  function cleanPageUrl() { return window.location.pathname || '/'; }
  // GA4 needs the host. Keep CRM page_url and landing_page path-only.
  function analyticsPageUrl() { return window.location.origin + cleanPageUrl(); }
  function cleanReferrer() { try { var ref = document.referrer ? new URL(document.referrer) : null; return ref ? ref.origin : ''; } catch (_) { return ''; } }
  function readSafeCampaign(params) {
    var result = {};
    UTM_KEYS.forEach(function (key) { var value = (params.get(key) || '').trim(); if (value && /^[a-zA-Z0-9_.-]{1,80}$/.test(value)) result[key] = value; });
    return result;
  }
  // Resolve only after opt-in. Do not decorate links or store anything before it.
  function campaignEntry(firstOptIn) {
    var current = new URLSearchParams(window.location.search);
    var entry = { tags: readSafeCampaign(current), path: cleanPageUrl(), context: 'current' };
    if (!firstOptIn || !document.referrer ||
        Array.from(current.keys()).some(function (key) { return /^(utm_|oppref$|gclid$|dclid$|fbclid$|msclkid$|wbraid$|gbraid$)/i.test(key); })) return entry;
    try {
      var ref = new URL(document.referrer);
      var params = ref.searchParams;
      if (ref.origin !== window.location.origin || !/^\/services\/media-facade\/?$/.test(ref.pathname) ||
          params.has('qa') || UTM_KEYS.some(function (key) { return params.getAll(key).length > 1; })) return entry;
      var tags = readSafeCampaign(params);
      if (tags.utm_source === 'openai_ads' && tags.utm_medium === 'cpc' && tags.utm_campaign === 'siahaus_media_facade' && tags.utm_content) {
        return { tags: tags, path: ref.pathname, context: 'previous_page' };
      }
    } catch (_) { /* Missing or invalid referrer is not advertising evidence. */ }
    return entry;
  }

  function trackCampaignLanding(entry) {
    if (!analyticsReady || !window.gtag || !Object.keys(entry.tags).length) return;
    var marker = JSON.stringify([entry.path, entry.tags]);
    try {
      if (sessionStorage.getItem(LANDING_KEY) === marker) return;
      sessionStorage.setItem(LANDING_KEY, marker);
    } catch (_) { /* Storage is optional; loadAnalytics runs once per document. */ }
    track('campaign_landing', Object.assign({}, entry.tags, { landing_path: entry.path, campaign_context: entry.context }));
  }

  function readConsent() {
    try {
      var saved = JSON.parse(localStorage.getItem(CONSENT_KEY) || 'null');
      if (saved && saved.value === 'declined') return 'declined';
      return saved && saved.version === CONSENT_VERSION && saved.value === 'accepted' ? 'accepted' : '';
    } catch (_) { return ''; }
  }

  function saveConsent(value) {
    try { localStorage.setItem(CONSENT_KEY, JSON.stringify({ value: value, version: CONSENT_VERSION, saved_at: new Date().toISOString() })); } catch (_) {}
  }

  // Attribution uses only a service label, never a click id or a prompt URL.
  function getSource(utm) {
    var ref = '';
    try { ref = new URL(document.referrer).hostname.toLowerCase(); } catch (_) {}
    var labels = { 'chatgpt.com': 'chatgpt', 'chat.openai.com': 'chatgpt', 'chatgpt': 'chatgpt',
      'claude.ai': 'claude', 'claude': 'claude', 'gemini.google.com': 'gemini', 'gemini': 'gemini',
      'perplexity.ai': 'perplexity', 'perplexity': 'perplexity', 'copilot.microsoft.com': 'copilot', 'copilot': 'copilot',
      'grok.com': 'grok', 'grok': 'grok', 'ai_search': 'ai_search_unidentified' };
    var raw = (utm.utm_source || '').toLowerCase().replace(/^www\./, '');
    var byRef = ref.replace(/^www\./, '');
    var ad = new URLSearchParams(window.location.search).get('oppref');
    if (ad && ad.trim()) return { lead_source: 'openai_ads', ai_source: 'openai_ads', source_evidence: 'ad_click_parameter' };
    if (raw) return { lead_source: Object.hasOwn(labels, raw) ? labels[raw] : utm.utm_source,
      ai_source: Object.hasOwn(labels, raw) ? labels[raw] : '', source_evidence: 'utm' };
    if (byRef.indexOf('.') >= 0 && Object.hasOwn(labels, byRef)) {
      return { lead_source: labels[byRef], ai_source: labels[byRef], source_evidence: 'referrer' };
    }
    return null;
  }

  function startPixel() {
    if (!analyticsReady || pixelReady) return;
    try {
      var needsSDK = !window.oaiq;
      if (needsSDK) {
        var q = function () { q.q.push(arguments); };
        q.q = [];
        window.oaiq = q;
      }
      window.oaiq('consent', true);
      window.oaiq('init', { pixelId: PIXEL_ID });
      if (needsSDK) {
        var sdk = document.createElement('script');
        sdk.async = true;
        sdk.src = 'https://bzrcdn.openai.com/sdk/oaiq.min.js';
        document.head.appendChild(sdk);
      }
      pixelReady = true;
    } catch (_) { /* A blocked tag must not block inquiries. */ }
  }

  function measureLead(id) {
    if (!pixelReady || !analyticsReady || !id || measured.has(id)) return;
    try {
      measured.add(id);
      window.oaiq('measure', 'lead_created', { type: 'customer_action' }, { event_id: id, opt_out: true });
    } catch (_) { /* Measurement errors do not change form status. */ }
  }

  function revokeMeasurement() {
    analyticsReady = false;
    pixelReady = false;
    try { if (window.oaiq) window.oaiq('consent', false); } catch (_) {}
    attribution = {};
    FLOW_ID = undefined;
    try {
      [ATTRIBUTION_KEY, 'siahaus-flow-id-v2', LANDING_KEY, 'siahaus_tracking_health_ping_v1'].forEach(function (key) { sessionStorage.removeItem(key); });
    } catch (_) {}
    window['ga-disable-' + MEASUREMENT_ID] = true;
    window['ga-disable-' + ADS_ID] = true;
  }

  function loadAnalytics(firstOptIn) {
    if (analyticsReady || window.location.protocol !== 'https:' || !/^(www\.)?sia\.haus$/.test(window.location.hostname)) return;
    // Restore tags only after an explicit opt-in, including cross-tab withdrawal.
    window['ga-disable-' + MEASUREMENT_ID] = false;
    window['ga-disable-' + ADS_ID] = false;
    analyticsReady = true;
    FLOW_ID = consentedFlowId();
    var entry = campaignEntry(firstOptIn);
    attribution = readAttribution(entry);
    startPixel();
    window.dataLayer = window.dataLayer || [];
    window.gtag = window.gtag || function () { window.dataLayer.push(arguments); };
    window.gtag('js', new Date());
    var gaOptions = { send_page_view: false, page_title: document.title, page_location: analyticsPageUrl(), page_referrer: cleanReferrer(), tracking_domain: window.location.hostname };
    var utm = entry.tags;
    if (utm.utm_source) {
      gaOptions.campaign_source = utm.utm_source;
      if (utm.utm_medium) gaOptions.campaign_medium = utm.utm_medium;
      if (utm.utm_campaign) gaOptions.campaign_name = utm.utm_campaign;
      if (utm.utm_content) gaOptions.campaign_content = utm.utm_content;
    }
    window.gtag('config', MEASUREMENT_ID, gaOptions);
    window.gtag('config', ADS_ID);
    track('page_view', { page_path: window.location.pathname, page_title: document.title });
    var gaScript = document.createElement('script');
    gaScript.async = true;
    gaScript.src = 'https://www.googletagmanager.com/gtag/js?id=' + MEASUREMENT_ID;
    document.head.appendChild(gaScript);
    trackCampaignLanding(entry);
    try {
      if (!sessionStorage.getItem('siahaus_tracking_health_ping_v1')) {
        window.gtag('event', 'tracking_health_ping', {
          site_id: 'siahaus', tracking_domain: window.location.hostname,
          page_path: window.location.pathname, page_location: analyticsPageUrl(), consent_state: 'granted', tracking_ready: 'ga4_loaded'
        });
        sessionStorage.setItem('siahaus_tracking_health_ping_v1', '1');
      }
    } catch (_) {}
  }

  function showConsentBanner() {
    if (document.getElementById('privacy-consent-banner')) return;
    var banner = document.createElement('aside');
    banner.id = 'privacy-consent-banner';
    banner.setAttribute('role', 'dialog');
    banner.setAttribute('aria-label', '분석 및 광고 태그 동의');
    banner.innerHTML = '<div class="privacy-consent-copy"><strong>사이트 이용 안내</strong><p>사이트 개선과 광고 성과 측정을 위해 Google Analytics, Google Ads와 OpenAI Ads 픽셀을 사용합니다. 선택 동의 없이도 문의할 수 있습니다. <a href="/privacy">개인정보 처리 안내</a></p></div><div class="privacy-consent-actions"><button type="button" data-consent="declined">필수 기능만</button><button type="button" class="is-primary" data-consent="accepted">동의하고 계속</button></div>';
    var style = document.createElement('style');
    style.textContent = '#privacy-consent-banner{position:fixed;z-index:100;left:20px;right:20px;bottom:20px;display:flex;align-items:center;justify-content:space-between;gap:20px;padding:18px 20px;background:#050505;color:#fff;box-shadow:0 12px 32px rgba(0,0,0,.2);font-size:13px}#privacy-consent-banner p{margin:5px 0 0;color:#ccc;line-height:1.6}#privacy-consent-banner a{color:#fff;text-decoration:underline;text-underline-offset:3px}.privacy-consent-actions{display:flex;gap:8px;flex:0 0 auto}.privacy-consent-actions button{border:1px solid #666;background:transparent;color:#fff;padding:10px 13px;font:inherit;cursor:pointer}.privacy-consent-actions button.is-primary{border-color:#fff;background:#fff;color:#050505}@media(max-width:640px){#privacy-consent-banner{left:12px;right:12px;bottom:12px;display:block}.privacy-consent-actions{margin-top:14px}}';
    document.head.appendChild(style);
    banner.querySelectorAll('[data-consent]').forEach(function (button) {
      button.addEventListener('click', function () {
        var value = button.getAttribute('data-consent');
        var firstOptIn = readConsent() === '';
        saveConsent(value);
        banner.remove();
        if (value === 'accepted') {
          loadAnalytics(firstOptIn);
          populateAttribution();
        } else {
          revokeMeasurement();
          if (document.getElementById('measurement-settings')) window.location.reload();
        }
      });
    });
    document.body.appendChild(banner);
  }

  function readAttribution(entry) {
    var now = new Date().toISOString();
    var saved = {};
    try { saved = JSON.parse(sessionStorage.getItem(ATTRIBUTION_KEY) || '{}'); } catch (_) {}
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) saved = {};
    var source = getSource(entry.tags);
    if (source) {
      UTM_KEYS.forEach(function (key) { delete saved[key]; });
      Object.assign(saved, source);
    }
    if (!saved.first_seen_at) saved.first_seen_at = now;
    if (!saved.landing_page || entry.tags.utm_source) saved.landing_page = entry.path;
    if (!saved.referrer) saved.referrer = cleanReferrer();
    saved.last_seen_at = now;
    var serviceTag = serviceTagForPage();
    if (!saved.service_tag || serviceTag !== 'general_inquiry') saved.service_tag = serviceTag;
    Object.assign(saved, entry.tags);
    try { sessionStorage.setItem(ATTRIBUTION_KEY, JSON.stringify(saved)); } catch (_) {}
    return saved;
  }

  function track(name, params) {
    if (!analyticsReady || !window.gtag) return;
    params = params || {};
    var status = params.submission_status || '';
    var stageMap = { project_view: 'project_view', brief_click: 'cta_click', brief_start: 'form_start', brief_submit_success: 'submit_accepted', generate_lead: 'lead_generated' };
    var conversionStage = params.conversion_stage || (name === 'brief_submit' ? (status === 'error' ? 'submit_error' : 'submit_attempt') : (stageMap[name] || name));
    var leadType = params.lead_type || (name === 'project_view' ? 'project_interest' : (name === 'generate_lead' || name.indexOf('brief') === 0 ? 'inquiry' : 'website'));
    var source = attribution.lead_source || 'website';
    var standardName = ({ brief_click: 'cta_click', brief_start: 'form_start', brief_submit: 'lead_intent' }[name] || name);
    var common = { site_id: 'siahaus', event_name: name, standard_event: standardName, form_id: FORM_ID, tracking_domain: window.location.hostname, page_path: window.location.pathname, page_location: analyticsPageUrl(), lead_source: params.lead_source || source, ai_source: attribution.ai_source || '(none)', source_evidence: attribution.source_evidence || 'unidentified', lead_type: leadType, conversion_stage: conversionStage, flow_id: FLOW_ID, event_id: 'sia_evt_' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10), consent_analytics: 'granted', tracker_version: TRACKER_VERSION };
    try { window.gtag('event', standardName, Object.assign(common, params)); } catch (_) {}
  }

  function projectSlug(href) {
    var match = String(href || '').match(/\/projects\/([^/?#]+)/);
    return match ? match[1] : '';
  }

  function serviceTagForPage() {
    if (/^\/project-budget(?:\.html)?\/?$/.test(window.location.pathname)) return 'media-facade';
    var params = new URLSearchParams(window.location.search);
    var tagged = params.get('service_tag') || params.get('service');
    if (tagged) return tagged.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
    var match = window.location.pathname.match(/^\/services\/([^/?#]+)/i);
    return match ? match[1].toLowerCase() : 'general_inquiry';
  }

  function newLeadId() {
    return 'sia-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  }

  function setHidden(form, name, value) {
    var field = form.querySelector('[name="' + name + '"]');
    if (field) field.value = value || '';
  }

  function populateAttribution() {
    var form = document.querySelector('.brief-form');
    if (!form) return;
    setHidden(form, 'service_tag', attribution.service_tag || serviceTagForPage());
    setHidden(form, 'landing_page', attribution.landing_page || cleanPageUrl());
    setHidden(form, 'page_url', cleanPageUrl());
    ['referrer', 'first_seen_at', 'last_seen_at'].concat(UTM_KEYS).forEach(function (key) { setHidden(form, key, attribution[key]); });
  }

  // Reuse the project brief's submit path; never persist contact or worksheet data.
  function bindContactFields(form) {
    var request = form.querySelector('#request-call');
    var wrap = form.querySelector('#call-number');
    var phone = form.querySelector('[name="phone"]');
    if (!request || !wrap || !phone) return;
    function validatePhone() {
      var value = phone.value.trim();
      var digits = value.replace(/[^0-9]/g, '');
      var valid = /^\+?[0-9][0-9 ().-]*[0-9]$/.test(value) &&
        digits.length >= 8 && digits.length <= 15 && !/^0+$/.test(digits);
      phone.setCustomValidity(request.checked && phone.value && !valid ? '전화번호를 지역번호와 함께 확인해 주세요.' : '');
    }
    function updatePhone() {
      var enabled = request.checked;
      wrap.hidden = !enabled;
      phone.disabled = !enabled;
      phone.required = enabled;
      if (!enabled) phone.value = '';
      validatePhone();
    }
    request.addEventListener('change', updatePhone);
    phone.addEventListener('input', validatePhone);
    updatePhone();
    return function () { updatePhone(); };
  }

  function prepareBudgetBrief(form, data) {
    var description = (data.get('description') || '').trim();
    var share = form.querySelector('#share-total');
    var summary = form.querySelector('#share-label');
    var lines = ['미디어 파사드 예산 상담 요청'];
    if (share && share.checked && summary && summary.textContent) {
      lines.push('고객 입력 기준 합계: ' + summary.textContent + ' · 공식 견적 아님');
    }
    if (description) lines.push(description);
    data.set('description', lines.join('\n'));
    data.set('service_tag', 'media-facade');
  }

  // Budget briefs have a one-way relay, not an authoritative CRM receipt.
  // Derive the ledger lookup ID locally; never forward the email link reference.
  async function budgetKitMarker() {
    var timer;
    try {
      var ref = sessionStorage.getItem('kit.ref.v2');
      var at = sessionStorage.getItem('kit.ref.at.v2');
      var age = Date.now() - Number(at);
      if (!/^[a-f0-9]{32}$/.test(ref) || !/^\d{13}$/.test(at) || age < 0 || age >= 30 * 60 * 1000) return '';
      var digest = await Promise.race([
        window.crypto.subtle.digest('SHA-256', new TextEncoder().encode(ref)),
        new Promise(function (resolve) { timer = setTimeout(function () { resolve(null); }, 500); })
      ]);
      if (!digest) return '';
      var bytes = new Uint8Array(digest, 0, 16);
      return 'kit:' + Array.from(bytes, function (n) { return n.toString(16).padStart(2, '0'); }).join('');
    } catch (_) { return ''; }
    finally { if (timer) clearTimeout(timer); }
  }

  function init() {
    var consent = readConsent();
    var search = new URLSearchParams(window.location.search);
    var skipMeasurement = search.has('qa') || /^(qa|test)(_|$)/i.test(search.get('utm_source') || '');
    var settings = document.getElementById('measurement-settings');
    if (settings && !skipMeasurement) settings.addEventListener('click', showConsentBanner);
    window.addEventListener('storage', function (event) {
      if ((event.key === CONSENT_KEY || !event.key) && readConsent() !== 'accepted') {
        revokeMeasurement();
        populateAttribution();
      }
    });
    if (!skipMeasurement) {
      if (consent === 'accepted') loadAnalytics();
      else if (!consent) showConsentBanner();
    }

    document.querySelectorAll('a[data-budget-link]').forEach(function (link) {
      link.addEventListener('click', function () {
        track('resource_click', { resource: 'project-budget', cta_location: link.getAttribute('data-budget-link') });
      });
    });

    populateAttribution();
    document.querySelectorAll('a[href*="/projects/"]').forEach(function (link) {
      link.addEventListener('click', function () { track('project_view', { project_slug: projectSlug(link.getAttribute('href')), cta_location: link.closest('.case-card') ? 'case_studies' : 'portfolio' }); }, { once: true });
    });
    document.querySelectorAll('a[href*="#brief"]').forEach(function (link) {
      link.addEventListener('click', function () { track('brief_click', { cta_location: link.classList.contains('project-contact-cta') ? 'project_detail' : 'navigation' }); }, { once: true });
    });

    var form = document.querySelector('.brief-form');
    if (!form) return;
    var isBudget = form.id === 'budget-consult';
    var contactCheck = bindContactFields(form);
    var fields = form.querySelector('#consult-fields');
    var note = form.querySelector('.brief-note');
    var followup = form.querySelector('.brief-followup');
    var submit = form.querySelector('.brief-submit');
    var selectedService = '';
    var purpose = form.querySelector('[name="purpose"]');
    var lastChoice = '';
    document.querySelectorAll('[data-service][data-purpose]').forEach(function (link) {
      link.addEventListener('click', function () {
        if (!purpose || (purpose.value && purpose.value !== lastChoice)) return;
        selectedService = link.getAttribute('data-service');
        lastChoice = link.getAttribute('data-purpose');
        purpose.value = lastChoice;
        setHidden(form, 'service_tag', selectedService);
      });
    });
    if (purpose) purpose.addEventListener('change', function () {
      selectedService = '';
      lastChoice = '';
      setHidden(form, 'service_tag', serviceTagForPage());
    });
    var submitting = false;
    var accepted = false;

    var started = false;
    form.addEventListener('focusin', function () {
      if (started) return;
      started = true;
      track('brief_start', { landing_page: attribution.landing_page });
    });

    form.addEventListener('submit', async function (event) {
      event.preventDefault();
      if (submitting || accepted) return;
      if (contactCheck) contactCheck();
      if (!form.reportValidity()) return;
      submitting = true;
      if (submit) { submit.disabled = true; submit.textContent = '접수 중…'; }
      var data = new FormData(form);
      if (skipMeasurement) data.set('qa', 'true');
      var allowedAtSubmit = analyticsReady && data.get('qa') !== 'true';
      if (data.get('phone')) {
        data.set('phone', data.get('phone').trim());
        data.set('callback_requested', 'yes');
      }
      var leadId = newLeadId();
      var relayAttemptedAt = new Date().toISOString();
      data.set('lead_id', leadId);
      data.set('service_tag', selectedService || attribution.service_tag || serviceTagForPage());
      if (isBudget) prepareBudgetBrief(form, data);
      data.set('relay_version', 'v2');
      data.set('relay_attempted_at', relayAttemptedAt);
      data.set('relay_client_status', 'pending');
      data.set('relay_status', 'pending');
      data.set('submitted_at', relayAttemptedAt);
      data.set('tracking_domain', window.location.hostname);
      data.set('lead_source', attribution.lead_source || 'website');
      if (attribution.ai_source) data.set('ai_source', attribution.ai_source);
      if (attribution.source_evidence) data.set('source_evidence', attribution.source_evidence);
      data.set('lead_type', 'inquiry');
      data.set('conversion_stage', 'submit_attempt');
      data.set('page_url', cleanPageUrl());
      track('brief_submit', { submission_status: 'attempt', service_tag: data.get('service_tag'), lead_id: leadId });
      try {
        var response = await fetch(FORM_ENDPOINT, { method: 'POST', body: data, headers: { Accept: 'application/json' } });
        if (!response.ok) throw new Error('form_submit_failed');
        var receipt = await response.json();
        if (!receipt || receipt.ok === false || (receipt.errors && receipt.errors.length) || !(receipt.ok === true || receipt.next)) throw new Error('form_not_accepted');
        accepted = true;
        if (allowedAtSubmit && data.get('qa') !== 'true') measureLead(leadId);
        data.set('conversion_stage', 'submit_accepted');
        var relayPayload = new URLSearchParams();
        // New contacts stay in the original Formspree receipt. Keep the legacy
        // email path for regular briefs. Match the CRM record by lead_id only.
        data.forEach(function (value, key) {
          if (typeof value !== 'string' || key === 'phone') return;
          if (isBudget && (key === 'email' || key === 'description')) return;
          relayPayload.append(key, value);
        });
        if (isBudget || data.get('callback_requested') === 'yes') {
          var lookup = isBudget ? '미디어 파사드 예산 상담' : data.get('description');
          relayPayload.set('description', lookup + (data.get('callback_requested') === 'yes' ? '\n전화 상담 요청' : '') +
            '\n' + (isBudget ? '상담 내용과 연락처' : '전화번호') + ': Formspree 원문 확인 (Lead ID ' + leadId + ')');
        }
        if (isBudget && data.get('qa') !== 'true') {
          var marker = await budgetKitMarker();
          if (marker) {
            relayPayload.set('description', relayPayload.get('description') + '\n자료 출처: ' + marker);
            if (!relayPayload.get('utm_content')) relayPayload.set('utm_content', marker);
          }
        }
        var relayStatus = 'failed';
        var relayClientStatus = 'failed';
        try {
          var beaconQueued = navigator.sendBeacon && navigator.sendBeacon(LEAD_RELAY_ENDPOINT, relayPayload);
          if (beaconQueued) {
            relayStatus = 'beacon_queued';
            relayClientStatus = 'beacon_queued';
          } else {
            await fetch(LEAD_RELAY_ENDPOINT, { method: 'POST', body: relayPayload, mode: 'no-cors', keepalive: true });
            relayStatus = 'fetch_fallback_queued';
            relayClientStatus = 'fetch_fallback_queued';
          }
        } catch (_) {
          relayStatus = 'failed';
          relayClientStatus = 'failed';
        }
        data.set('relay_status', relayStatus);
        data.set('relay_client_status', relayClientStatus);
        if (allowedAtSubmit) track('brief_submit_success', { submission_status: 'success', lead_source: attribution.lead_source || 'website', lead_id: leadId, service_tag: data.get('service_tag'), qa: data.get('qa') === 'true', relay_status: relayStatus, relay_client_status: relayClientStatus, landing_page: attribution.landing_page, utm_source: attribution.utm_source || '(none)', utm_medium: attribution.utm_medium || '(none)', utm_campaign: attribution.utm_campaign || '(none)', utm_content: attribution.utm_content || '(none)' });
        if (allowedAtSubmit) track('generate_lead', { submission_status: 'success', lead_source: attribution.lead_source || 'website', lead_id: leadId, service_tag: data.get('service_tag'), qa: data.get('qa') === 'true', relay_status: relayStatus, relay_client_status: relayClientStatus, landing_page: attribution.landing_page, utm_source: attribution.utm_source || '(none)', utm_medium: attribution.utm_medium || '(none)', utm_campaign: attribution.utm_campaign || '(none)', utm_content: attribution.utm_content || '(none)' });
        try {
          if (allowedAtSubmit && analyticsReady && window.gtag) window.gtag('event', 'conversion', { site_id: 'siahaus', event_name: 'conversion', tracking_domain: window.location.hostname, page_path: window.location.pathname, send_to: ADS_CONVERSION, value: 1.0, currency: 'KRW' });
        } catch (_) {}
        if (isBudget && fields) {
          form.reset();
          var intro = document.getElementById('consult-intro');
          if (intro) intro.hidden = true;
          fields.hidden = true;
        }
        if (note) {
          note.textContent = (isBudget ? '예산 상담 요청이 접수되었습니다.' : '브리프가 접수되었습니다.') + ' 영업일 기준 2일 안에 1차 회신드립니다.';
          note.setAttribute('data-state', 'success');
        }
        if (followup) followup.hidden = false;
        form.querySelectorAll('input, select, textarea, button').forEach(function (field) { field.disabled = true; });
      } catch (error) {
        submitting = false;
        if (accepted) return;
        track('brief_submit', { submission_status: 'error', service_tag: attribution.service_tag || serviceTagForPage() });
        if (submit) { submit.disabled = false; submit.textContent = '다시 보내기 ↗'; }
        if (note) { note.setAttribute('data-state', 'error'); note.textContent = '접수 여부를 확인하지 못했습니다. 입력한 내용을 확인하고 다시 보내거나 sia@sia.haus로 문의해 주세요.'; }
      }
    });
    if (isBudget && fields) fields.disabled = false;
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
}
)();
