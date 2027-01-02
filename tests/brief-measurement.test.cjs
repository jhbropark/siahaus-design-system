// From repository root: node --test tests/brief-measurement.test.cjs
const {test} = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const {createHash, webcrypto} = require('node:crypto');
const path = require('node:path');
const fs = require('node:fs');
const script = fs.readFileSync(path.join(__dirname, '../studio/site-analytics.js'), 'utf8');
const key = 'siahaus_privacy_consent_v1';
function store() {
  const m = new Map();
  return {getItem:k=>m.get(k) ?? null, setItem:(k,v)=>m.set(k,v), removeItem:k=>m.delete(k)};
}
function boot(opts = {}) {
  const posted = [], relayed = [], sdk = [], tags = [], pixel = [], listeners = {};
  const sessionStorage = opts.storage || store(), localStorage = store();
  const consent = opts.consent ?? 'accepted';
  if (consent) localStorage.setItem(key,JSON.stringify({value:consent,version:opts.version || '2026-12-23'}));
  const element = () => ({addEventListener(k,fn){this[k]=fn},setAttribute(k,v){this[k]=v},remove(){}});
  const submit = element(), note = element(), purpose = element(), content = element(), settings = element();
  const buttons = ['accepted','declined'].map(value=>({...element(),getAttribute:()=>value}));
  const form = {...element(),id:opts.budget?'budget-consult':'',querySelector:s=>({
    '#share-total':{checked:!!opts.attach}, '#share-label':{textContent:'27,800,000원 (부가세 10% 가산)'}, '.brief-note':note,'.brief-submit':submit,'[name="purpose"]':purpose,'[name="utm_content"]':content})[s] || null,
    querySelectorAll:()=>[submit], reportValidity:()=>!opts.invalid};
  const document = {readyState:'complete',head:{appendChild:n=>{if(n.src)sdk.push(n.src)}},body:{appendChild(){}},title:'SIA',
    referrer:opts.ref || '',getElementById:id=>id==='measurement-settings' && opts.settings ? settings : null,querySelector:s=>s==='.brief-form'?form:null,querySelectorAll:()=>[],
    createElement:()=>({...element(),querySelectorAll:()=>buttons})};
  const window = {location:new URL((opts.origin||'https://www.sia.haus')+(opts.path||'/')+(opts.query||'')),addEventListener:(k,f)=>{listeners[k]=f},
    sessionStorage, crypto:opts.brokenCrypto ? {} : opts.slowCrypto ? {subtle:{digest:()=>new Promise(()=>{})}} : webcrypto, setInterval:()=>1, clearInterval(){},gtag:(...args)=>tags.push(args)};
  if(!opts.queue) window.oaiq=(...args)=>{if(opts.sdkError)throw Error('blocked');pixel.push(args)};
  class Payload extends Map {constructor(){super([['email','private@example.invalid'],['description','PRIVATE BODY'],['qa',opts.qa?'true':'false']]);if(content.value)this.set('utm_content',content.value);if(opts.callback)this.set('phone','010-0000-0000')}}
  const fetch = async (url,{body}) => {
    if (!url.startsWith('https://formspree.io/')) throw Error('No network in tests');
    posted.push(body);
    if(opts.network) throw Error('offline');
    return {ok:!opts.httpError,json:async()=>{if(opts.badJson)throw Error('not JSON');return opts.receipt || {ok:true}}};
  };
  vm.runInNewContext(script,{document,window,URL,URLSearchParams,TextEncoder,setTimeout,clearTimeout,localStorage,sessionStorage,fetch,FormData:Payload,navigator:{sendBeacon:(_,body)=>{relayed.push(body);return !opts.relayError}}});
  const send=()=>form.submit({preventDefault(){}});
  const measures=()=>pixel.filter(a=>a[0]==='measure');
  return {send,posted,relayed,measures,window,sdk,tags,pixel,note,submit,buttons,settings,sessionStorage,
    revoke:()=>{localStorage.removeItem(key);listeners.storage({key})}};
}
test('accepted receipt: one event, no customer fields, even when relay fails',async()=>{
  const t=boot({relayError:true});await Promise.all([t.send(),t.send()]);await t.send();
  assert.equal(t.posted.length,1);assert.equal(t.measures().length,1);assert.equal(t.note['data-state'],'success');
  assert.equal(JSON.stringify(t.measures()[0]),JSON.stringify(['measure','lead_created',{type:'customer_action'},{event_id:t.posted[0].get('lead_id'),opt_out:true}]));
  assert.equal(t.tags.filter(a=>a[1]==='generate_lead').length,1);
  assert.doesNotMatch(JSON.stringify(t.pixel),/private|@|PRIVATE BODY/);
});
test('SDK queued once with consent before init and source id',async()=>{
  const t=boot({queue:true});assert.equal(t.sdk.filter(s=>s==='https://bzrcdn.openai.com/sdk/oaiq.min.js').length,1);
  assert.equal(t.window.oaiq.q[0][0],'consent');assert.equal(t.window.oaiq.q[0][1],true);
  assert.equal(t.window.oaiq.q[1][1].pixelId,'CzHuLfvuBEePBkXdSJ8k5U');
  await t.send();assert.equal(t.window.oaiq.q[2][1],'lead_created');
});
for(const [name,opts] of Object.entries({undecided:{consent:''},declined:{consent:'declined'},oldConsent:{version:'2026-10-29'}})){
  test(name+': no SDK or tracking, inquiry works',async()=>{
    const t=boot({...opts,queue:true});await t.send();assert.equal(t.sdk.length,0);assert.equal(t.tags.length,0);
    assert.equal(t.window.oaiq,undefined);assert.equal(t.note['data-state'],'success');
  });
}
for(const [name,opts] of Object.entries({invalid:{invalid:true},http:{httpError:true},network:{network:true},reject:{receipt:{ok:false}},errors:{receipt:{errors:['bad']}},notJson:{badJson:true},unconfirmed:{receipt:{}}})) {
  test(name+': no conversion until acceptance',async()=>{
    const t=boot(opts);await t.send();assert.equal(t.measures().length,0);assert.equal(t.tags.filter(a=>a[1]==='generate_lead').length,0);
    if(!opts.invalid)assert.equal(t.submit.disabled,false);
  });
}
test('failed attempt then retry succeeds once',async()=>{const opts={httpError:true};const t=boot(opts);await t.send();opts.httpError=false;await t.send();assert.equal(t.measures().length,1);assert.equal(t.posted.length,2)});
test('withdrawal prevents pings',async()=>{const t=boot();t.revoke();await t.send();assert.equal(t.measures().length,0);assert.equal(t.pixel.at(-1)[1],false)});
test('late opt-in cannot convert previous submissions',async()=>{const t=boot({consent:''});const p=t.send();t.buttons[0].click();await p;assert.equal(t.measures().length,0);assert.equal(t.tags.filter(a=>a[1]==='generate_lead').length,0)});
test('QA submissions do not generate pixel leads',async()=>{const t=boot({qa:true});await t.send();assert.equal(t.measures().length,0)});
test('broken SDK does not interfere with a real receipt',async()=>{const t=boot({sdkError:true});await t.send();assert.equal(t.note['data-state'],'success')});
for(const [query,ref,source] of [
 ['?utm_source=ai_search','', 'ai_search_unidentified'],['?utm_source=chatgpt.com&utm_medium=ai-assistant','', 'chatgpt'],
 ['','https://chatgpt.com/c/anonymous','chatgpt'],['','https://chatgpt.com.unrelated.example/','website'],
 ['','https://claude.ai/chat/123','claude'],['','https://gemini.google.com/app/123','gemini'],['','https://www.perplexity.ai/search/abc','perplexity'],
 ['?utm_source=unrelated','https://chatgpt.com/','unrelated'],['?oppref=mock-click','https://chatgpt.com/','openai_ads']]) {
 test('source: '+(query||ref)+' -> '+source,async()=>{const t=boot({query,ref});await t.send();assert.equal(t.posted[0].get('lead_source'),source);
   assert.equal(t.tags.find(a=>a[1]==='generate_lead')[2].lead_source,source);assert.doesNotMatch(JSON.stringify(t.tags),/mock-click|anonymous|chat\/123/)});
}
test('source survives navigation and a newer tagged source supersedes it',async()=>{const t=boot({query:'?utm_source=chatgpt&utm_campaign=agent',path:'/projects/behance-04/'});const u=boot({storage:t.sessionStorage});await u.send();assert.equal(u.posted[0].get('lead_source'),'chatgpt');const v=boot({storage:t.sessionStorage,query:'?utm_source=ai_search'});await v.send();assert.equal(v.posted[0].get('lead_source'),'ai_search_unidentified')});

test('budget: an accepted callback shares the chosen total only with the original receipt',async()=>{
  const t=boot({budget:true,callback:true,attach:true,path:'/project-budget',query:'?utm_source=openai_ads&utm_medium=cpc'});
  await Promise.all([t.send(),t.send()]); await t.send();
  assert.equal(t.posted.length,1);assert.equal(t.relayed.length,1);assert.equal(t.measures().length,1);
  const main=t.posted[0], relay=t.relayed[0];
  assert.equal(main.get('service_tag'),'media-facade');assert.equal(main.get('lead_source'),'openai_ads');
  assert.equal(main.get('callback_requested'),'yes');assert.equal(main.get('phone'),'010-0000-0000');
  assert.match(main.get('description'),/27,800,000원/);assert.match(main.get('description'),/PRIVATE BODY/);
  assert.equal(relay.get('lead_id'),main.get('lead_id'));assert.equal(relay.has('phone'),false);assert.equal(relay.has('email'),false);
  assert.match(relay.get('description'),/Formspree/);
  assert.doesNotMatch(JSON.stringify([t.pixel,t.tags,Object.fromEntries(relay)]),/private@|PRIVATE BODY|27,800,000|010-0000/);
});
test('budget: attachment is optional, and a rejection cannot create a CRM entry',async()=>{
  const t=boot({budget:true,receipt:{ok:false}});await t.send();
  assert.doesNotMatch(t.posted[0].get('description'),/27,800,000원/);
  assert.equal(t.relayed.length,0);assert.equal(t.measures().length,0);
});
test('brief: keep the original email route; optional phone stays only in Formspree',async()=>{
  const t=boot({callback:true,consent:'declined'});await t.send();
  assert.equal(t.tags.length,0);assert.equal(t.measures().length,0);
  assert.equal(t.relayed[0].get('email'),'private@example.invalid');assert.equal(t.relayed[0].has('phone'),false);
  assert.match(t.relayed[0].get('description'),/PRIVATE BODY/);
});
test('QA campaign suppresses measurement even with stored consent',async()=>{
  const t=boot({budget:true,path:'/project-budget',query:'?qa=1'});await t.send();
  assert.equal(t.tags.length,0);assert.equal(t.sdk.length,0);assert.equal(t.measures().length,0);
});

for(const origin of ['https://www.sia.haus','https://sia.haus']) test('GA4 keeps exact origin; CRM keeps path: '+origin,async()=>{
  const t=boot({origin,path:'/project-budget',budget:true,query:'?unrelated=PRIVATE#section'});
  await t.send();
  for(const label of ['G-FFGE099JDE','page_view','tracking_health_ping','generate_lead']){
    const items=t.tags.filter(a=>a[1]===label);
    assert.equal(items.length,1,label);
    assert.equal(items[0][2].page_location,origin+'/project-budget');
  }
  assert.equal(t.posted[0].get('page_url'),'/project-budget');
  assert.doesNotMatch(JSON.stringify(t.tags),/PRIVATE|#section/);
});
for(const origin of ['https://preview.invalid','http://www.sia.haus']) test('no tracking on '+origin,()=>{
  const t=boot({origin});assert.equal(t.sdk.length,0);assert.equal(t.tags.length,0);
});

test('QA form and QA traffic never count as customer conversions',async()=>{
  for(const opts of [{qa:true},{query:'?qa=1'},{query:'?utm_source=qa_test'}]){
    const t=boot(opts);await t.send();assert.equal(t.posted[0].get('qa'),'true');
    assert.ok(!t.tags.some(a=>['generate_lead','conversion','brief_submit_success'].includes(a[1])));
    assert.equal(t.measures().length,0);
  }
});

// A visitor can choose consent on the first internal page, not the ad page.
const landing = '/services/media-facade/';
const adQuery = '?utm_source=openai_ads&utm_medium=cpc&utm_campaign=siahaus_media_facade&utm_content=sample_creative';
const origin = 'https://www.sia.haus';
const adRef = origin + landing + adQuery;
const events = (t,name) => t.tags.filter(a => a[0] === 'event' && a[1] === name).map(a => a[2]);
const ga = t => t.tags.find(a => a[0] === 'config' && a[1] === 'G-FFGE099JDE')?.[2];
function assertAd(t, current, context) {
  assert.equal(ga(t).campaign_source,'openai_ads');
  assert.equal(ga(t).campaign_medium,'cpc');
  assert.equal(ga(t).campaign_name,'siahaus_media_facade');
  assert.equal(ga(t).campaign_content,'sample_creative');
  assert.equal(ga(t).send_page_view,false);
  assert.deepEqual(events(t,'page_view').map(x=>x.page_location), [origin+current]);
  const hits = events(t,'campaign_landing');
  assert.equal(hits.length,1);
  assert.equal(hits[0].landing_path,landing);
  assert.equal(hits[0].campaign_context,context);
  assert.equal(hits[0].lead_source,'openai_ads');
  assert.equal(events(t,'generate_lead').length,0);
  assert.doesNotMatch(JSON.stringify(t.tags),/SENSITIVE|USER_ID|oppref=|utm_source=/);
}
test('direct campaign: explicit config and one actual view, not a conversion',()=>{
  const t=boot({path:landing,query:adQuery+'&oppref=USER_ID&note=SENSITIVE#private'});
  assertAd(t,landing,'current');
});
for(const page of ['/project-budget','/','/projects/example/']) test('first opt-in one hop later: '+page,()=>{
  const t=boot({consent:'',path:page,query:'?service_tag=media-facade',ref:adRef+'&oppref=USER_ID&note=SENSITIVE'});
  assert.equal(t.tags.length,0);assert.equal(t.sdk.length,0);
  for(const k of ['siahaus-flow-id-v2','siahaus_attribution_v1','siahaus_campaign_landing_v2']) assert.equal(t.sessionStorage.getItem(k),null);
  t.buttons[0].click();assertAd(t,page,'previous_page');
  const saved=JSON.parse(t.sessionStorage.getItem('siahaus_attribution_v1'));
  assert.equal(saved.landing_page,landing);assert.equal(saved.utm_campaign,'siahaus_media_facade');
  assert.doesNotMatch(JSON.stringify(saved),/USER_ID|SENSITIVE|oppref/);
});
test('no referrer inference for other sites, routes, partial, QA, conflicting or ambiguous tags',()=>{
  for(const ref of ['', 'not a URL',adRef.replace('www.sia.haus','www.sia.haus.example.org'),adRef.replace('https:','http:'),adRef.replace(landing,'/'),adRef.replace('openai_ads','email'),adRef.replace('cpc','referral'),adRef.replace('siahaus_media_facade','other'),adRef.replace('&utm_content=sample_creative',''),adRef.replace('sample_creative','a%40b.com'),adRef+'&qa=1',adRef+'&utm_source=other',origin+landing+'?oppref=USER_ID']) {
    const t=boot({ref,consent:''});t.buttons[0].click();
    assert.equal(ga(t).campaign_source,undefined,ref);assert.equal(events(t,'campaign_landing').length,0,ref);
  }
});
test('current source, partial UTM, or click identifier always blocks previous campaign fallback',()=>{
  for(const query of ['?utm_source=email','?utm_medium=other','?gclid=USER_ID','?oppref=USER_ID']) {
    const t=boot({query,ref:adRef,consent:''});t.buttons[0].click();
    assert.notEqual(ga(t).campaign_source,'openai_ads');assert.equal(ga(t).campaign_name,undefined);
  }
});
test('stored opt-in does not replay an internal referral or reset session acquisition',()=>{
  const t=boot({ref:adRef});assert.equal(ga(t).campaign_name,undefined);assert.equal(events(t,'campaign_landing').length,0);
});
test('decline and QA never start measurement or persist attribution',()=>{
  for(const opts of [{consent:'declined'},{query:'?qa=1'},{query:'?utm_source=test_fixture'},{consent:''}]) {
    const t=boot({...opts,ref:adRef});if(opts.consent==='')t.buttons[1].click();
    assert.equal(t.tags.length,0);assert.equal(t.sdk.length,0);
    assert.equal(t.sessionStorage.getItem('siahaus_attribution_v1'),null);
    assert.equal(t.sessionStorage.getItem('siahaus-flow-id-v2'),null);
  }
});
test('unavailable storage does not swallow a consented landing',()=>{
  const unavailable=()=>{throw Error('restricted')};
  const t=boot({storage:{getItem:unavailable,setItem:unavailable,removeItem:unavailable},query:adQuery,path:landing});
  assertAd(t,landing,'current');
});
test('another campaign in the same tab is not silently deduplicated',()=>{
  const storage=store();boot({storage,path:landing,query:'?utm_source=other'});
  assertAd(boot({storage,path:landing,query:adQuery}),landing,'current');
  assert.equal(events(boot({storage,path:landing,query:adQuery}),'campaign_landing').length,0);
});
test('withdrawal clears campaign, attribution and flow markers',()=>{
  const t=boot({query:adQuery,path:landing});t.revoke();
  for(const k of ['siahaus_attribution_v1','siahaus-flow-id-v2','siahaus_campaign_landing_v2','siahaus_tracking_health_ping_v1']) assert.equal(t.sessionStorage.getItem(k),null);
});
test('malformed cached attribution cannot prevent an actual page_view',()=>{
  const storage=store();storage.setItem('siahaus_attribution_v1','null');
  assertAd(boot({storage,query:adQuery,path:landing}),landing,'current');
});

const kitRef = '0123456789abcdef'.repeat(2);
const kitMarker = 'kit:' + createHash('sha256').update(kitRef).digest('hex').slice(0,32);
function kitBrief(opts={}) {
  const storage = store();
  storage.setItem('kit.ref.v2',opts.refValue ?? kitRef);
  storage.setItem('kit.ref.at.v2',String(opts.at ?? Date.now()));
  const read=storage.getItem;
  if(opts.denied) storage.getItem=k=>{if(k.startsWith('kit.'))throw Error('blocked');return read(k)};
  return boot({budget:true,path:'/project-budget',storage,...opts});
}
test('budget: only the accepted CRM relay contains the ledger lookup ID, including the callback path',async()=>{
  for (const callback of [true,false]) {
    const t=kitBrief({callback});await t.send();
    assert.equal(t.relayed.length,1);
    const relay=t.relayed[0];
    assert.ok(relay.get('description').endsWith('자료 출처: '+kitMarker));
    assert.equal(relay.get('utm_content'),kitMarker);
    assert.equal(relay.get('lead_id'),t.posted[0].get('lead_id'));
    assert.ok(!relay.toString().includes(kitRef));
    const external=JSON.stringify([Object.fromEntries(t.posted[0]),t.tags,t.pixel,t.window.location.href]);
    assert.ok(!external.includes(kitRef) && !external.includes(kitMarker));
    assert.equal(t.note['data-state'],'success');
  }
});
test('budget: ad creative survives the relay while the description carries a separate lookup ID',async()=>{
  const t=kitBrief({query:adQuery});await t.send();
  assert.equal(t.relayed[0].get('utm_content'),'sample_creative');
  assert.ok(t.relayed[0].get('description').endsWith(kitMarker));
  assert.equal(events(t,'brief_submit_success')[0].utm_content,'sample_creative');
});
test('budget: invalid, expired, inaccessible, QA and ordinary briefs send without a kit marker',async()=>{
  for(const opts of [{refValue:kitRef.toUpperCase()},{at:Date.now()-1800000},{at:Date.now()+60000},{at:''},{denied:true},{brokenCrypto:true},{slowCrypto:true},{qa:true},{query:'?qa=1'},{budget:false}]) {
    const t=kitBrief(opts);await t.send();
    assert.equal(t.note['data-state'],'success');
    assert.doesNotMatch(JSON.stringify([Object.fromEntries(t.relayed[0]),Object.fromEntries(t.posted[0]),t.tags,t.pixel]),/kit:|0123456789abcdef/i);
  }
  const failed=kitBrief({receipt:{ok:false}});await failed.send();assert.equal(failed.relayed.length,0);
});

// Attribution repairs must not expand collection before consent.
test('lead success events carry the same complete campaign including the ad creative',async()=>{
  const t=boot({query:adQuery,path:landing});await t.send();
    const receipt=events(t,'brief_submit_success')[0],lead=events(t,'generate_lead')[0];
      for(const name of ['utm_source','utm_medium','utm_campaign','utm_content']) assert.equal(lead[name],receipt[name],name);
        assert.equal(lead.utm_content,'sample_creative');
          assert.equal(t.relayed[0].get('utm_content'),'sample_creative');
          });
          test('withdrawal disables tags, and explicit re-consent restores both disable flags',async()=>{
            const t=boot({query:adQuery,path:landing,settings:true});t.revoke();
              for(const id of ['G-FFGE099JDE','AW-18499844443']) assert.equal(t.window['ga-disable-'+id],true);
                t.settings.click();t.buttons[0].click();
                  for(const id of ['G-FFGE099JDE','AW-18499844443']) assert.equal(t.window['ga-disable-'+id],false);
                    await t.send();assert.equal(events(t,'generate_lead').length,1);assert.equal(t.measures().length,1);
                    });
                    test('first consent after multiple unconsented pages never reconstructs a missing ad history',async()=>{
                      const storage=store();const first=boot({consent:'',path:landing,query:adQuery,storage});
                        const middle=boot({consent:'',path:'/projects/example/',ref:adRef,storage});
                          const last=boot({consent:'',path:'/',ref:origin+'/projects/example/',storage});
                            for(const t of [first,middle,last]) assert.equal(t.tags.length,0);
                              assert.equal(storage.getItem('siahaus_attribution_v1'),null);
                                last.buttons[0].click();assert.equal(ga(last).campaign_source,undefined);
                                  assert.equal(events(last,'campaign_landing').length,0);
                                    await last.send();assert.equal(last.posted[0].get('lead_source'),'website');
                                    });
                                    test('consent after a previous decline never restores the earlier ad referral',()=>{
                                      const t=boot({consent:'declined',ref:adRef,settings:true});t.settings.click();t.buttons[0].click();
                                        assert.equal(ga(t).campaign_source,undefined);assert.equal(events(t,'campaign_landing').length,0);
                                        });
                                        