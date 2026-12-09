import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {isContactHref} from './utm.mjs';
const root=path.resolve('dist');
function files(dir){return fs.readdirSync(dir,{withFileTypes:true}).flatMap(f=>f.isDirectory()?files(path.join(dir,f.name)):[path.join(dir,f.name)]);}
const pages=files(root).filter(f=>f.endsWith('.html'));
const posts=pages.filter(f=>/blog[\\/][a-z0-9-]+[\\/]index\.html$/.test(f)).length;
let links=0,images=0,cleanLinks=0;
for(const file of pages){
 const h=fs.readFileSync(file,'utf8'), name=path.relative(root,file);
 // Production pages link only to root-relative clean addresses (/, /blog/<slug>/, /media/...): a relative link ("../x/")
 // breaks when a page is opened without its trailing slash (/blog/x), and ".../index.html" makes a duplicate address.
 // Preview pages (data-preview="true") keep relative index.html links on purpose (scripts/build-site.mjs).
 const production=!h.includes('data-preview="true"');
 assert.equal((h.match(/<h1[ >]/g)||[]).length,1,`${name}: H1`);
 assert(h.includes('class="ds-header"'),`${name}: shared header`);
 assert(h.includes('class="ds-footer"'),`${name}: shared footer`);
 assert.match(h,/<title>[^<]+<\/title>/,`${name}: title`);
 if(!name.startsWith('blog'+path.sep)){const t=h.match(/<title>([^<]+)<\/title>/)[1].replace(/&(amp|lt|gt|quot|#39);/g,(_,e)=>({amp:'&',lt:'<',gt:'>',quot:'"','#39':"'"}[e]));assert(t.length>=30&&t.length<=65,`${name}: <title> is ${t.length} characters ("${t}"); keep it 30-65`);} // blog titles: verify-built-blog.mjs
 assert.match(h,/<meta name="description" content="[^"]+"/,`${name}: description`);
 assert.match(h,/<link rel="canonical" href="https:\/\/www.dhitiservices.com\//,`${name}: canonical`);
 for(const script of h.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g))JSON.parse(script[1]);
 for(const im of h.matchAll(/<img [^>]+>/g)){assert.match(im[0],/ alt="/,`${name}: image alt`);images++;}
 for(const m of h.matchAll(/(?:src|href)="([^"]+)"/g)){
   const link=m[1].replaceAll('&amp;','&');
   if(production&&/^https?:\/\/(?:www\.)?dhitiservices\.com(?:[/?#]|$)/i.test(link))assert(!/\/index\.html(?:[?#]|$)/i.test(link),`${name}: ${link} must use the clean folder address, not index.html`);
   if(/^(https?:|mailto:|tel:|data:|\/\/)/.test(link))continue;
   const [p,fragment]=link.split('#'), clean=p.split('?')[0];
   if(production&&clean){
     assert(clean.startsWith('/'),`${name}: internal link ${link} must be root-relative (/path/), not relative`);
     assert(!/(?:^|\/)index\.html$/i.test(clean),`${name}: internal link ${link} must use the clean folder address, not index.html`);
     cleanLinks++;
   }
   let target=clean?(clean.startsWith('/')?path.join(root,clean):path.resolve(path.dirname(file),clean)):file;
   assert(fs.existsSync(target),`${name}: missing ${link}`);
   if(production&&clean&&fs.statSync(target).isDirectory())assert(clean.endsWith('/'),`${name}: internal link ${link} must end with / (the clean folder address)`);
   if(fs.statSync(target).isDirectory())target=path.join(target,'index.html');
   if(fragment&&target.endsWith('.html'))assert(fs.readFileSync(target,'utf8').includes(`id="${fragment}"`),`${name}: missing fragment ${link}`);
   links++;
 }
 if(h.includes('data-preview="true"')){
   assert(!/googletagmanager|api\.web3forms\.com/.test(h),`${name}: preview tracking`);
   assert.match(h,/<meta name="robots" content="noindex/,`${name}: preview noindex`);
 }
}
// Leads per blog (scripts/utm.mjs): on a post every contact link carries the post's UTM tags; nowhere else does a link
// carry utm_* (navigation and article links stay clean), and canonical addresses never do.
let tagged=0;
for(const file of pages){
 const h=fs.readFileSync(file,'utf8'), name=path.relative(root,file).split(path.sep).join('/');
 const slug=(name.match(/^blog\/([a-z0-9-]+)\/index\.html$/)||[])[1];
 assert(!/<link rel="canonical" href="[^"]*utm_/.test(h),`${name}: canonical without utm_`);
 for(const m of h.matchAll(/href="([^"]+)"/g)){
   const link=m[1].replaceAll('&amp;','&');
   if(slug&&isContactHref(link)){assert(link.endsWith(`?utm_source=blog&utm_medium=cta&utm_campaign=${slug}`),`${name}: contact link ${link} needs the post's UTM tags`);tagged++;}
   else assert(!/[?&]utm_/.test(link)||/^https?:/.test(link),`${name}: internal link ${link} must not carry utm_*`);
 }
}
assert(tagged>=posts,`contact links on posts carry UTM tags (${tagged})`);
// IndexNow (marketing/engine/src/publish/indexing.js): the key file must be served at the site root.
const indexNowKeys=fs.readdirSync(root).filter(f=>/^[0-9a-f]{32}\.txt$/.test(f));
assert.equal(indexNowKeys.length,1,'one IndexNow key file at the site root');
assert.equal(fs.readFileSync(path.join(root,indexNowKeys[0]),'utf8').trim(),indexNowKeys[0].slice(0,-4),'IndexNow key file holds its own key');
console.log(`PASS: ${pages.length} HTML pages, ${links} local links/resources (${cleanLinks} checked as root-relative clean addresses), ${images} image alt attributes; shared navigation, metadata, structured data and fragments verified.`);
