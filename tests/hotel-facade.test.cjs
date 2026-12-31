'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = process.env.SIA_TEST_STUDIO || path.join(__dirname, '..', 'studio');
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8');
const config = JSON.parse(read('data/site.json'));
const service = config.services.find(x => x.slug === 'media-facade');
const work = config.work.items.find(x => x.slug === service.featured_project);
const brief = '/?service_tag=media-facade#brief';
const workPath = '/projects/behance-04/';
const servicePath = '/services/media-facade/';
const pages = [servicePath, workPath, '/projects/project-06/'];
const [landing, project, photo] = pages.map(u => read(u + 'index.html'));
const schema = html => JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1])['@graph'];
const node = (html, type) => schema(html).find(n => n['@type'] === type);
const home = read('index.html');
const sitemap = read('sitemap.xml');

test('facade: canonical, sitemap, home and case agree without artificial referral tags', () => {
  for (const [i,html] of [landing, project].entries()) {
    const url = config.site.url.slice(0,-1) + pages[i];
    assert.ok(html.includes('<link rel="canonical" href="' + url + '"'));
    assert.ok(html.includes('name="robots" content="index,follow"'));
    assert.ok(sitemap.includes('<loc>' + url + '</loc>'));
    assert.ok(home.includes('href="' + pages[i] + '"'));
    assert.ok(html.includes('href="' + brief + '"'));
    assert.ok(!html.match(/href="\/[^"<>]*utm_source=/i));
  }
  assert.equal(node(landing,'WebPage').mentions[0]['@id'], node(project,'CreativeWork')['@id']);
  assert.equal(node(home,'ItemList').itemListElement.find(x => x.item.name === work.display_title).item['@id'], node(project,'CreativeWork')['@id']);
  assert.ok(home.includes('href="/projects/behance-04/">미디어 파사드 사례 보기'));
  assert.ok(home.includes('href="/services/media-facade/#guide">호텔 미디어 파사드 발주 가이드'));
});

test('facade: visible guide, FAQ schema and journey through production credits', () => {
  assert.ok(landing.includes('id="guide"'));
  assert.ok(project.includes('id="process"'));
  assert.ok(landing.includes('href="' + workPath + '#process"'));
  assert.ok(project.includes('href="' + servicePath + '#guide"'));
  assert.equal(service.brief_guide.items.length, 3);
  for (const [q,a] of service.brief_guide.items) assert.ok(landing.includes('<h3>'+q+'</h3><p>'+a+'</p>'));
  assert.deepEqual(node(landing,'FAQPage').mainEntity.map(x => [x.name,x.acceptedAnswer.text]),service.faq);
  for (const [q,a] of service.faq) assert.ok(landing.includes('<h3>'+q+'</h3><p>'+a+'</p>'));
});

test('facade: verified role, no implied client or production site; correct gallery', () => {
  const record = node(project,'CreativeWork');
  assert.equal(record.name,work.display_title);
  assert.match(record.description,/SIA.HAUS.*Grand Josun Busan.*아나몰픽 비주얼 콘텐츠를 연출/);
  assert.match(record.creditText,/Proposal: VERS \/ Art Director: Hwang Yougeun/);
  assert.ok(!record.producer && !record.locationCreated && !record.additionalProperty);
  assert.ok(!project.includes('<dt>클라이언트</dt>'));
  assert.equal(record.citation,work.source);
  assert.ok(project.includes('href="' + work.source + '"'));
  assert.ok(!/JOSAN/i.test(project.replaceAll(work.source,'')));
  assert.equal(work.gallery_images[0],work.media_blocks[0].src);
  assert.ok(fs.existsSync(path.join(root,work.gallery_images[0])));
  assert.ok(project.includes('width="1400" height="1513"'));
  for (const block of work.media_blocks.filter(b => b.kind === 'image')) assert.ok(block.alt && project.includes('alt="'+block.alt+'"'));
  assert.equal(work.media_blocks.filter(b => b.kind === 'video').length,4);
});

test('facade: photo links to the case without creating another indexed project', () => {
  assert.ok(photo.includes('content="noindex,follow"'));
  assert.ok(photo.includes('href="' + workPath + '">아나몰픽 파도 영상 대표 사례'));
  assert.equal(node(photo,'CreativeWork').about['@id'],node(project,'CreativeWork')['@id']);
  assert.ok(!sitemap.includes('project-06'));
  const guide = read('llms.txt');
  assert.ok(!guide.includes('project-06'));
  for(const phrase of [work.display_title,'입자 시뮬레이션','Proposal: VERS','Art Director: Hwang Yougeun',brief,servicePath,workPath]) assert.ok(guide.includes(phrase),phrase);
});
