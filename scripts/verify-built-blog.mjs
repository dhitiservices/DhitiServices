import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { root, esc, loadPosts, pageTitle, TITLE_SUFFIX, TITLE_MIN, TITLE_MAX, AUTHOR } from './blog-data.mjs';
const dist=path.join(root,'dist');
const posts=loadPosts();
const postCount=posts.length;
const pages=['blog/index.html',...posts.map(p=>`blog/${p.slug}/index.html`)];
let checked=0;
let pdfs=0;
let regulationPages=0;
const longFallbacks=[];
for(const filename of pages) {
  const file=path.join(dist,filename);
  const html=fs.readFileSync(file,'utf8');
  assert.equal((html.match(/<h1[ >]/g)||[]).length,1,`${filename}: one H1`);
  assert.match(html,/<link rel="canonical" href="https:\/\/www\.dhitiservices\.com\/blog\//);
  assert.match(html,/<meta name="description" content="[^"]+"/);
  assert.match(html,/<meta property="og:image"/);
  const rawTitle=(html.match(/<title>([^<]*)<\/title>/)||[])[1]||'';
  const title=rawTitle.replace(/&(amp|lt|gt|quot|#39);/g,(_,e)=>({amp:'&',lt:'<',gt:'>',quot:'"','#39':"'"}[e]));
  const post=posts.find(p=>filename===`blog/${p.slug}/index.html`);
  if(post){
    // One address per post: canonical, og:url and the sitemap all use /blog/<slug>/ (never .../index.html).
    const canonical=`https://www.dhitiservices.com/blog/${post.slug}/`;
    assert(html.includes(`<link rel="canonical" href="${canonical}">`),`${filename}: canonical is ${canonical}`);
    assert(html.includes(`<meta property="og:url" content="${canonical}">`),`${filename}: og:url is ${canonical}`);
    assert.equal(title,pageTitle(post),`${filename}: <title> uses seo_title or title`);
    assert(html.includes(`<meta property="og:title" content="${rawTitle}">`),`${filename}: og:title matches <title>`);
    assert(html.includes(`<meta name="twitter:title" content="${rawTitle}">`),`${filename}: twitter:title matches <title>`);
    assert(html.includes('<meta property="og:site_name" content="Dhiti Services">'),`${filename}: og:site_name`);
    assert(html.includes(`<h1>${esc(post.title)}</h1>`),`${filename}: H1 keeps the full title`);
  }
  if(post&&!post.seo_title&&`${post.title}${TITLE_SUFFIX}`.length>TITLE_MAX){
    // Fallback (no seo_title): the suffix is dropped rather than failing the build. check-blog warns about it.
    assert.equal(title,post.title,`${filename}: long title without seo_title drops the suffix`);
    longFallbacks.push(post.slug);
  } else {
    assert(title.length>=TITLE_MIN&&title.length<=TITLE_MAX,`${filename}: <title> is ${title.length} characters ("${title}"); keep it ${TITLE_MIN}-${TITLE_MAX}`);
  }
  const schema=JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
  if(post){
    // Author and trust: the team byline, one author box, the same author in JSON-LD; "Last checked" on regulation posts only.
    assert(html.includes(`<strong>${esc(AUTHOR.name)}</strong><span>`),`${filename}: byline names ${AUTHOR.name}`);
    assert.equal(html.split('<span class="db-label">About the author</span>').length-1,1,`${filename}: one author box`);
    assert(html.includes(`<strong>${esc(AUTHOR.name)}</strong><span>${esc(AUTHOR.line)}</span>`),`${filename}: author box line`);
    const author=schema['@graph'].find(x=>x['@type']==='BlogPosting').author;
    assert.equal(author.name,AUTHOR.name,`${filename}: JSON-LD author`);
    assert.equal(author.parentOrganization.name,'Dhiti Services',`${filename}: JSON-LD author belongs to Dhiti Services`);
    const checked=html.match(/Last checked: <time datetime="([^"]+)">/g)||[];
    if(post.regulationPost){
      assert.equal(checked.length,1,`${filename}: regulation post shows Last checked`);
      assert(html.includes(`Last checked: <time datetime="${post.lastCheck.day}">`),`${filename}: Last checked is the latest of last_checked, updated and date`);
      regulationPages++;
    } else assert.equal(checked.length,0,`${filename}: Last checked on regulation posts only`);
  }
  for(const match of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
    const link=match[1].replaceAll('&amp;','&');
    if(/^(https?:|mailto:|data:)/.test(link))continue;
    if(link.startsWith('#')){
      assert(html.includes(`id="${link.slice(1)}"`),`${filename}: missing anchor ${link}`);
      continue;
    }
    const clean=link.split('#')[0].split('?')[0];
    let target=clean.startsWith('/')?path.join(dist,clean):path.resolve(path.dirname(file),clean);
    assert(fs.existsSync(target),`${filename}: broken link ${link}`);
    if(fs.statSync(target).isDirectory())target=path.join(target,'index.html');
    assert(fs.existsSync(target),`${filename}: missing directory index ${link}`);
    checked++;
  }
  if(post){
    // Lead magnet: two download links (after the method, and in the bottom call to action) to a real PDF; none without one.
    const links=(html.match(/data-lead-magnet="/g)||[]).length;
    if(post.leadMagnet){
      assert.equal(links,2,`${filename}: lead magnet linked in the post and in the CTA section`);
      assert(html.includes(`href="/resources/${post.slug}.pdf"`),`${filename}: lead magnet link`);
      const pdf=fs.readFileSync(path.join(dist,'resources',`${post.slug}.pdf`),'latin1');
      assert(pdf.startsWith('%PDF-')&&pdf.trimEnd().endsWith('%%EOF'),`${post.slug}.pdf is a complete PDF`);
      pdfs++;
    } else assert.equal(links,0,`${filename}: no lead magnet links without a lead_magnet`);
  }
  if(filename!=='blog/index.html'){
    assert.equal((html.match(/class="db-card"/g)||[]).length,3,'three related articles');
    // Every section of the post is on the page and in its contents list. There is no fixed number (owner, 1 Jan 2027).
    const sections=posts.find(x=>filename===`blog/${x.slug}/index.html`).toc.length;
    assert.equal((html.match(/<h2 id=/g)||[]).length,sections,`${filename}: all content sections`);
  }
}
const sitemap=fs.readFileSync(path.join(dist,'sitemap.xml'),'utf8');
assert.equal((sitemap.match(/<url>/g)||[]).length,12+postCount,'sitemap lists every page and article');
assert(!/index\.html/.test(sitemap),'sitemap lists folder addresses only, never index.html');
for(const p of posts){
  const lastmod=(p.updated instanceof Date?p.updated.toISOString():String(p.updated||p.date)).slice(0,10);
  assert(sitemap.includes(`<url><loc>https://www.dhitiservices.com/blog/${p.slug}/</loc><lastmod>${lastmod}</lastmod></url>`),`sitemap: ${p.slug} with lastmod ${lastmod}`);
}
const rss=fs.readFileSync(path.join(dist,'blog/feed.xml'),'utf8');
assert.equal((rss.match(/<item>/g)||[]).length,postCount,'RSS lists every article');
assert(fs.existsSync(path.join(dist,'404.html')));
if(longFallbacks.length)console.warn(`WARNING: no seo_title, page title falls back to the bare title: ${longFallbacks.join(', ')}`);
console.log(`PASS: ${pages.length} blog pages, ${checked} local resources and links, ${pdfs} lead magnet PDFs, ${regulationPages} regulation post(s) with Last checked, ${postCount} RSS entries, ${12+postCount} sitemap URLs.`);
