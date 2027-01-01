import { REAL_FORMATS } from './blog-variety.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { root, esc, loadPosts, pageTitle, AUTHOR } from './blog-data.mjs';
import { leadMagnetPdf, leadMagnetPath, leadMagnetNoun, leadMagnetFingerprint, LEAD_MAGNET_MANIFEST } from './lead-magnet.mjs';

const posts = loadPosts();
const out = path.join(root,'dist');
const origin = (process.env.SITE_URL || 'https://www.dhitiservices.com').replace(/\/$/, '');
const preview = process.env.BLOG_PUBLISH === '0';
const categories = [...new Set(posts.map(p=>p.category))];
if (posts.length < 10 || posts.some(p=>p.words<1000)) throw new Error('Every one of the ten launch articles must contain at least 1,000 words.');
fs.mkdirSync(path.join(out,'blog/images'), {recursive:true});
for (const p of posts) fs.copyFileSync(path.join(root,'src/assets/photos',p.image),path.join(out,'blog/images',p.image));
fs.copyFileSync(path.join(root,'src/assets/logos/dhiti-logo.webp'),path.join(out,'blog/images/logo.webp'));
fs.copyFileSync(path.join(root,'src/assets/logos/dhiti-mark.webp'),path.join(out,'blog/images/dhiti-mark.webp'));
// Lead magnets (scripts/lead-magnet.mjs): one branded PDF per post that has one, at a stable /resources/<slug>.pdf.
fs.mkdirSync(path.join(out,'resources'),{recursive:true});
// A designed PDF committed to public/resources/ (scripts/lead-magnet-render.mjs; vite already copied it into dist) is
// kept when its fingerprint matches the post's lead magnet; otherwise the plain built-in PDF is written in its place.
const lmManifest = fs.existsSync(path.join(root,LEAD_MAGNET_MANIFEST)) ? JSON.parse(fs.readFileSync(path.join(root,LEAD_MAGNET_MANIFEST),'utf8')) : {};
for (const p of posts) if (p.leadMagnet) {
  const designed = lmManifest[p.slug] === leadMagnetFingerprint({slug:p.slug,postTitle:p.title,leadMagnet:p.leadMagnet}) && fs.existsSync(path.join(root,'public',leadMagnetPath(p.slug).slice(1)));
  if (!designed) fs.writeFileSync(path.join(out,leadMagnetPath(p.slug).slice(1)),leadMagnetPdf({slug:p.slug,postTitle:p.title,leadMagnet:p.leadMagnet,origin}));
}
// Designed PDFs of posts that no longer have a lead magnet are not served.
for (const f of fs.readdirSync(path.join(out,'resources'))) if (f.endsWith('.pdf') && !posts.some(p=>p.leadMagnet && `${p.slug}.pdf`===f)) fs.rmSync(path.join(out,'resources',f));
fs.rmSync(path.join(out,'resources','lead-magnets.json'),{force:true});

const arrow = '<span aria-hidden="true">↗</span>';
// Link bases (scripts/build-site.mjs explains the two modes). Production: root-relative clean addresses, so a post works
// at /blog/<slug>/, /blog/<slug>/index.html and /blog/<slug> alike. Preview: relative paths, as a review copy needs.
const landingHome = preview ? '../' : '/', landingBlog = preview ? './' : '/blog/';
const postHome = preview ? '../../' : '/', postBlog = preview ? '../' : '/blog/';
// Production: a relative link typed in a post ("../other-post/") becomes its root-relative clean address
// ("/blog/other-post/"), resolved against the post's own address; a trailing index.html is dropped.
const rootRelative = (html, page) => preview ? html : html.replace(/\b(href|src)="(?![a-z][a-z0-9+.-]*:|\/|#)([^"]*)"/gi, (_, attr, href) => {
  const u = new URL(href, `https://site.invalid${page}`);
  return `${attr}="${u.pathname.replace(/\/index\.html$/, '/')}${u.search}${u.hash}"`;
});
// Download links use existing components only (db-article-end, db-label, db-read). data-lead-magnet lets blog.js tell
// GTM about the click; GA4 counts the download itself (file_download), with no personal data.
const leadLink = (p,placement) => `<a class="db-read" href="${leadMagnetPath(p.slug)}" download data-lead-magnet="${esc(p.slug)}" data-placement="${placement}">Download the ${leadMagnetNoun(p.leadMagnet.type)} (PDF) ${arrow}</a>`;
// In the post: right after the method (before the 5th "##" section); at the end when a post has fewer sections.
function withLeadMagnet(p) {
  if (!p.leadMagnet) return p.html;
  const box = `<div class="db-article-end"><span class="db-label">Free ${leadMagnetNoun(p.leadMagnet.type)}</span><p>${esc(p.leadMagnet.title)}. The steps from this guide on one page, ready to print and use.</p>${leadLink(p,'article')}</div>`;
  let at = -1;
  for (let i = 0; i < 5; i++) { at = p.html.indexOf('<h2 ', at + 1); if (at < 0) break; }
  return at < 0 ? p.html + box : p.html.slice(0, at) + box + p.html.slice(at);
}
// Author and trust (owner step 6): a team byline and an author box on every post, using existing components only
// (db-article-end, db-label, db-byline, db-author-mark). No invented people, credentials or client results.
const authorBox = `<div class="db-article-end"><span class="db-label">About the author</span><div class="db-byline"><img class="db-author-mark" src="${postBlog}images/dhiti-mark.webp" alt="" width="44" height="44" loading="lazy"><div><strong>${esc(AUTHOR.name)}</strong><span>${esc(AUTHOR.line)}</span></div></div></div>`;
// Regulation posts only (scripts/regulation.mjs, the engine's rule): the day the rules were last checked against their
// official sources, i.e. the latest of last_checked, updated and date, written like the published date.
const lastChecked = p => p.regulationPost && p.lastCheck.day ? ` · Last checked: <time datetime="${p.lastCheck.day}">${readableDate(p.lastCheck.day)}</time>` : '';
const readableDate = date => new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'});
function header(home,blog) {
  return `<a class="db-skip" href="#main">Skip to content</a>
  <header class="db-nav"><div class="db-wrap db-nav-inner">
    <a href="${home}" aria-label="Dhiti Services home"><img class="db-logo" src="${blog}images/logo.webp" alt="Dhiti Services" width="103" height="38"></a>
    <nav aria-label="Main navigation"><a href="${home}#services">What we do</a><a href="${home}#training">How we train</a><a href="${home}#impact">Impact</a><a class="active" href="${blog}" aria-current="page">Blog</a></nav>
    <div class="db-nav-actions"><button class="db-theme" aria-label="Switch to dark theme" title="Change reading theme">◐</button><a class="db-button db-nav-cta" href="${home}#business">Let’s talk ${arrow}</a></div>
  </div></header>`;
}
function footer(home,blog,p) {
  return `<section class="db-bottom-cta"><div class="db-wrap"><div><span class="db-label">From reading to doing</span><h2>Good work starts with<br>a clear conversation.</h2><p>Tell us which part of your operations needs a steadier pair of hands.</p>${p?.leadMagnet?leadLink(p,'cta'):''}</div><a class="db-button" href="${home}#business">Talk to Dhiti ${arrow}</a></div></section>
  <footer class="db-footer"><div class="db-wrap"><a href="${home}"><img class="db-logo" src="${blog}images/logo.webp" alt="Dhiti Services" width="103" height="38"></a><p>Your business operations partner for the travel industry.</p><nav aria-label="Footer navigation"><a href="${blog}">All articles</a><a href="${home}#careers">Careers</a><a href="mailto:info@dhitiservices.com">Contact</a><a href="/privacy/">Privacy</a><a href="/privacy/#analytics-choices">Analytics settings</a><a href="${blog}feed.xml">RSS feed</a></nav><small>© ${new Date().getFullYear()} Dhiti Services</small></div></footer>`;
}
function meta(p,home,blog) {
  const url = `${origin}/blog/${p ? `${p.slug}/` : ''}`;
  // pageTitle(): seo_title (optional frontmatter) or title, with the " | Dhiti" suffix dropped when it would push past 65 chars.
  // Only <title>, og:title and twitter:title change; the H1, headline, cards and RSS keep `title`.
  const title = p ? pageTitle(p) : 'Dhiti Blog | People, Process & Better Work';
  const description = p?.description || 'Practical guides to better operations, customer support, quality and careers. Clear thinking for the people doing the work.';
  const image = `${origin}/blog/images/${p?.image || posts[0].image}`;
  let schema = p ? {
    '@context':'https://schema.org','@type':'BlogPosting',headline:p.title,description,
    datePublished:p.date,dateModified:p.updated||p.date,author:{'@type':'Organization',name:AUTHOR.name,description:AUTHOR.line,url:origin,parentOrganization:{'@type':'Organization',name:'Dhiti Services',url:origin}},
    publisher:{'@type':'Organization',name:'Dhiti Services',logo:{'@type':'ImageObject',url:`${origin}/blog/images/logo.webp`}},
    image:[image],mainEntityOfPage:url,wordCount:p.words,articleSection:p.category,inLanguage:'en'
  } : {'@context':'https://schema.org','@type':'Blog',name:'Dhiti Blog',url,description,
    blogPost:posts.map(x=>({'@type':'BlogPosting',headline:x.title,url:`${origin}/blog/${x.slug}/`}))};
  if (p) {
    const crumbs={'@type':'BreadcrumbList',itemListElement:[
      {'@type':'ListItem',position:1,name:'Home',item:`${origin}/`},
      {'@type':'ListItem',position:2,name:'Blog',item:`${origin}/blog/`},
      {'@type':'ListItem',position:3,name:p.title,item:url}]};
    const faq=faqFrom(p.html);
    const article={...schema}; delete article['@context'];
    schema={'@context':'https://schema.org','@graph':[article,crumbs,...(faq.length?[{'@type':'FAQPage',mainEntity:faq}]:[])]};
  }
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)};(function(){var c=null;try{c=localStorage.getItem('dhiti_analytics_consent')}catch(e){}gtag('consent','default',{ad_storage:'denied',ad_user_data:'denied',ad_personalization:'denied',analytics_storage:c==='denied'?'denied':'granted',functionality_storage:'granted',security_storage:'granted',wait_for_update:500})})();</script>
    <script>(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src='https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f)})(window,document,'script','dataLayer','GTM-MN4H87CM');</script>
    <title>${esc(title)}</title><meta name="description" content="${esc(description)}">
    <meta name="robots" content="${preview?'noindex, nofollow':'index, follow'}"><link rel="canonical" href="${esc(url)}">
    <meta property="og:type" content="${p?'article':'website'}"><meta property="og:site_name" content="Dhiti Services"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(description)}"><meta property="og:url" content="${esc(url)}"><meta property="og:image" content="${image}">
    <meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${esc(title)}"><meta name="twitter:description" content="${esc(description)}"><meta name="twitter:image" content="${image}">
    <link rel="icon" href="${home}favicon.ico"><link rel="alternate" type="application/rss+xml" title="Dhiti Blog" href="${blog}feed.xml">
    <link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    <link href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,400;9..144,500;9..144,600&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap" rel="stylesheet">
    <link rel="stylesheet" href="${home}blog.css"><script type="application/ld+json">${JSON.stringify(schema).replace(/</g,'\\u003c')}</script>
    <script src="${home}blog.js" defer></script><script src="/consent.js" defer></script></head><body class="db"><noscript><iframe src="https://www.googletagmanager.com/ns.html?id=GTM-MN4H87CM" height="0" width="0" style="display:none;visibility:hidden"></iframe></noscript>${header(home,blog)}`;
}
/** FAQ rich data: a "## Frequently asked questions" (or "## FAQ") section whose questions are ### headings. */
function faqFrom(html) {
  const m = html.match(/<h2[^>]*>(?:Frequently asked questions|FAQs?|Questions buyers ask)[^<]*<\/h2>([\s\S]*?)(?=<h2|$)/i);
  if (!m) return [];
  const strip = (x) => x.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
  const out = [];
  const re = /<h3[^>]*>([\s\S]*?)<\/h3>([\s\S]*?)(?=<h3|$)/g;
  let q;
  while ((q = re.exec(m[1]))) {
    const name = strip(q[1]); const text = strip(q[2]);
    if (name && text) out.push({ '@type': 'Question', name, acceptedAnswer: { '@type': 'Answer', text } });
  }
  return out;
}

function card(p,blog,index) {
  return `<article class="db-card" data-category="${esc(p.category)}" data-search="${esc(`${p.title} ${p.description} ${p.category}`.toLowerCase())}">
    <a class="db-card-image" href="${blog}${p.slug}/" tabindex="-1" aria-hidden="true"><img src="${blog}images/${p.image}" alt="" loading="lazy" width="640" height="420"><span class="db-card-number">${String(index+1).padStart(2,'0')}</span></a>
    <div class="db-meta"><span>${esc(p.category)}</span><span>${p.minutes} min read</span></div>
    <h3><a href="${blog}${p.slug}/">${esc(p.title)}</a></h3><p>${esc(p.description)}</p>
    <a class="db-read" href="${blog}${p.slug}/" aria-label="Read ${esc(p.title)}">Read the guide ${arrow}</a></article>`;
}
const f=posts[0];
const landing = `${meta(null,landingHome,landingBlog)}<main id="main">
  <section class="db-intro db-wrap"><div><p class="db-label">The Dhiti blog</p><h1>People. Process.<br><span>Better work.</span></h1></div><p class="db-intro-note">Practical ideas for the everyday work<br class="db-desktop"> that keeps a business moving.<br><span>For teams. For leaders. For people starting out.</span></p></section>
  <section class="db-feature db-wrap" aria-label="Featured article"><a class="db-feature-photo" href="${landingBlog}${f.slug}/" tabindex="-1" aria-hidden="true"><img src="${landingBlog}images/${f.image}" alt="${esc(f.imageAlt)}" width="1000" height="750" fetchpriority="high"><span class="db-photo-label">The operating playbook</span></a>
    <div class="db-feature-copy"><p class="db-label">${f.date===posts[posts.length-1].date?'Editor’s pick':'Latest'} / ${esc(f.category)}</p><h2><a href="${landingBlog}${f.slug}/">${esc(f.title)}</a></h2><p>${esc(f.description)}</p><div class="db-feature-end"><span>${f.minutes} min read · A practical guide</span><a class="db-round" href="${landingBlog}${f.slug}/" aria-label="Read the featured guide">${arrow}</a></div></div></section>
  <section class="db-library db-wrap" id="articles"><div class="db-section-title"><div><p class="db-label">A little clarity goes a long way</p><h2>Notes for the work ahead.</h2></div><p>${posts.length} in-depth guides</p></div>
    <div class="db-tools"><div class="db-filters" role="group" aria-label="Filter articles by category"><button class="selected" data-filter="All" aria-pressed="true">All articles</button>${categories.map(c=>`<button data-filter="${esc(c)}" aria-pressed="false">${esc(c)}</button>`).join('')}</div><label class="db-search"><span class="sr-only">Search articles</span><input type="search" placeholder="Find a useful read" aria-label="Search articles"><span aria-hidden="true">⌕</span></label></div>
    <p class="db-result-count sr-only" aria-live="polite">${posts.length} articles</p><div class="db-grid">${posts.map((p,i)=>card(p,landingBlog,i)).join('')}</div>
    <div class="db-empty" hidden><h3>No articles match that search.</h3><p>Try another phrase or explore all our guides.</p><button class="db-button db-reset">Clear filters</button></div>
  </section><aside class="db-editor-note db-wrap"><span class="db-label">Our editorial approach</span><p>Useful over impressive. Specific over sweeping. These guides offer practical starting points, not promises of results. Made-up examples are marked as examples, and external references are linked where used.</p>${preview?'<span class="db-preview-note">Editorial preview. Prepared for review before publication.</span>':''}</aside>
  </main>${footer(landingHome,landingBlog)}</body></html>`;
fs.writeFileSync(path.join(out,'blog/index.html'),landing);
for (const p of posts) {
  const related = posts.filter(x=>x.slug!==p.slug).sort((a,b)=>(b.category===p.category)-(a.category===p.category)).slice(0,3);
  const html = `${meta(p,postHome,postBlog)}<div class="db-reading-progress" aria-hidden="true"></div><main id="main">
    <header class="db-article-head db-wrap"><a class="db-back" href="${postBlog}">← All articles</a><div class="db-meta"><span>${esc(p.category)}</span><span>${p.minutes} min read</span></div><h1>${esc(p.title)}</h1><p class="db-deck">${esc(p.description)}</p><div class="db-byline"><img class="db-author-mark" src="${postBlog}images/dhiti-mark.webp" alt="" width="44" height="44"><div><strong>${esc(AUTHOR.name)}</strong><span>${preview?'Prepared':'Published'} <time datetime="${p.date}">${readableDate(p.date)}</time>${lastChecked(p)} · ${p.words.toLocaleString('en-IN')} words</span></div><button class="db-share">Copy article link</button><span class="db-share-status sr-only" role="status"></span></div></header>
    <figure class="db-article-cover db-wrap"><img src="${postBlog}images/${p.image}" alt="${esc(p.imageAlt)}" width="1180" height="650" fetchpriority="high"></figure>
    <div class="db-reading-layout db-wrap"><aside class="db-toc"><p class="db-label">In this guide</p><nav aria-label="Article contents">${p.toc.map(t=>`<a href="#${t.id}">${t.text}</a>`).join('')}</nav><a class="db-back" href="${postBlog}">Browse all guides ${arrow}</a></aside><article class="db-prose">${rootRelative(withLeadMagnet(p),`/blog/${p.slug}/`)}<div class="db-article-end"><span class="db-label">A note on this guide</span><p>${REAL_FORMATS.includes(p.format)?'The people and results in this article are real. They show what happened here, not a promise of the same result elsewhere.':'Examples and suggested targets are made up to show the method, not Dhiti client results or contractual commitments. Adapt the approach to your process, risk and team.'}</p></div>${authorBox}</article></div>
    <section class="db-related db-wrap"><div class="db-section-title"><h2>Keep the good work going.</h2><a class="db-read" href="${postBlog}">All articles ${arrow}</a></div><div class="db-grid">${related.map((x,i)=>card(x,postBlog,posts.indexOf(x))).join('')}</div></section>
    </main>${footer(postHome,postBlog,p)}</body></html>`;
  fs.mkdirSync(path.join(out,'blog',p.slug),{recursive:true});
  fs.writeFileSync(path.join(out,'blog',p.slug,'index.html'),html);
}
fs.writeFileSync(path.join(out,'blog/feed.xml'),`<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>Dhiti Blog</title><link>${origin}/blog/</link><description>People, process and better work.</description><language>en</language>${posts.map(p=>`<item><title>${esc(p.title)}</title><link>${origin}/blog/${p.slug}/</link><guid isPermaLink="true">${origin}/blog/${p.slug}/</guid><description>${esc(p.description)}</description><category>${esc(p.category)}</category><pubDate>${new Date(`${p.date}T06:30:00Z`).toUTCString()}</pubDate></item>`).join('')}</channel></rss>`);
fs.writeFileSync(path.join(out,'sitemap.xml'),`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${['/','/blog/',...posts.map(p=>`/blog/${p.slug}/`)].map(u=>`<url><loc>${origin}${u}</loc></url>`).join('')}</urlset>`);
fs.writeFileSync(path.join(out,'robots.txt'),preview?'User-agent: *\nDisallow: /\n':`User-agent: *\nAllow: /\nSitemap: ${origin}/sitemap.xml\n`);
fs.writeFileSync(path.join(out,'404.html'),`${meta(null,'./','./blog/')}<main id="main" class="db-wrap db-not-found"><p class="db-label">Page not found</p><h1>Let’s get you back<br>to something useful.</h1><p>This page may have moved, or the address may be incomplete.</p><a class="db-button" href="/blog/">Explore the blog ${arrow}</a></main></body></html>`.replace(/href="\.\/(?!blog)/g,'href="/').replace(/src="\.\/(?!blog)/g,'src="/').replaceAll('./blog/','/blog/'));
console.log(`Built blog index, ${posts.length} article pages, ${posts.filter(p=>p.leadMagnet).length} lead magnet PDFs, sitemap, RSS and 404. Mode: ${preview?'PREVIEW (noindex)':'PUBLICATION'}`);
