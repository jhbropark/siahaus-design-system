import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read = name => readFileSync(new URL('../studio/'+name,import.meta.url),'utf8');
const origin = 'https://www.sia.haus';
const slugs = ["project-budget","media-facade-cost","projection-spec"];
test('Home to tool to guidance',()=>{
 assert.ok(read('index.html').includes('href="/'+slugs[0]+'"'));
 for (const s of slugs.slice(1)) assert.ok(read(slugs[0]+'.html').includes('href="/'+s+'"'));
});
for(const slug of slugs)test(slug+': canonical, structured data and links',()=>{
 const html=read(slug+'.html'); const url=origin+'/'+slug;
 assert.equal(html.match(/<h1>/g)?.length,1);
 assert.ok(html.includes('rel="canonical" href="'+url+'"'));
 for (const index of ['sitemap.xml','llms.txt','llms-full.txt']) assert.ok(read(index).includes(url));
 const graph=JSON.parse(html.match(/ld\+json">(.*?)<\/script>/s)[1])['@graph'];
 assert.equal(graph[0].url,url);
 if(slug!==slugs[0]){assert.ok(html.includes('href="/'+slugs[0]+'"'));for(const q of graph[1].mainEntity){assert.ok(html.includes('<h3>'+q.name+'</h3>'));assert.ok(html.includes('<p>'+q.acceptedAnswer.text+'</p>'));}}
 assert.ok(html.includes(slug===slugs[0]?'href="/?service_tag=media-facade#brief"':'href="'+origin+'/#brief"'));
});
test('Worksheet stays anonymous; the independent brief is opt-in',()=>{
 const tool=read(slugs[0]+'.html'), js=read('field-resource.js');
 const worksheet=tool.match(/<form id="tool"[\s\S]*?<\/form>/)[0];
 assert.doesNotMatch(worksheet,/type="(email|tel|password)"|name="(phone|description|privacy_consent)"|formspree/);
 const consultation=tool.match(/<form class="brief-form"[\s\S]*?<\/form>/)[0];
 assert.doesNotMatch(consultation,/name="(n[0-5]|vat)"/);
 assert.match(consultation,/id="consult-fields" disabled/);
 assert.match(consultation,/id="share-row" hidden/);
 assert.doesNotMatch(consultation,/\schecked(?:\s|>)/);
 assert.ok(tool.includes('href="#consult"'));
 assert.ok(js.includes("$('share-total').checked=false"));
 assert.ok(js.includes('if(!brief && allowed())'));
 assert.equal((tool.match(/src="\/site-analytics\.js/g)||[]).length,1);
 assert.doesNotMatch(js,/fetch\(|sendBeacon|XMLHttpRequest|generate_lead/);
 assert.ok(js.includes('if(!allowed()||!window.gtag)return'));
 assert.ok(js.includes(".has('qa')"));
});

test('The service and home lead to the calculator without artificial attribution',()=>{
 for(const page of ['index.html','services/media-facade/index.html']){
  const source=read(page);
  assert.match(source,/href="\/project-budget" data-budget-link=/);
  assert.doesNotMatch(source,/href="\/project-budget\?/);
 }
});
test('Callbacks require a separate opt-in; privacy text includes the optional total',()=>{
 for(const page of ['index.html','project-budget.html']){
  const source=read(page);
  assert.match(source,/name="email"[^>]*required/);
  assert.match(source,/id="request-call"/);
  assert.match(source,/id="call-number" hidden/);
  assert.match(source,/name="phone"[^>]*disabled/);
  assert.match(source,/name="privacy_consent"[^>]*required/);
  assert.match(source,/name="privacy_policy_version" value="2027-01-01"/);
 }
 const p=read('privacy/index.html');
 for(const item of ['전화번호','합계','원문','지체 없이 파기','동의하지 않아도']) assert.ok(p.includes(item),item);
});

test('The first visible portfolio section offers both calculation and a direct consultation',()=>{
 const entry=read('index.html').match(/<section id="portfolio-paths"[\s\S]*?<\/section>/)[0];
 assert.match(entry,/href="\/project-budget" data-budget-link="portfolio"/);
 assert.match(entry,/href="\/project-budget#consult" data-budget-link="direct"/);
});
