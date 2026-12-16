// Builds the standalone UAE jobs site (uae.maelumatii.com) from the verified jobs pipeline.
// Reads the pipeline data read-only; writes only to ./docs. No dependencies.
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.dirname(new URL(import.meta.url).pathname);
// Pipeline data directory. Locally this is the gulf-jobs checkout; in CI the workflow
// clones mahmoedrabso8-png/gulf-jobs read-only and points GULF_DATA at its data/ folder.
const DATA = process.env.GULF_DATA || '/home/sandbox/gulf-jobs/data';
const OUT = path.join(ROOT, 'docs');
const SITE = 'https://uaejobs.maelumatii.com';
const ADS = 'ca-pub-1982414703735990';
const CUTOFF = Date.parse('2026-10-31');

const EMIRATES = [
  ['dubai', 'دبي', 'Dubai'],
  ['abu-dhabi', 'أبوظبي', 'Abu Dhabi'],
  ['al-ain', 'العين', 'Al Ain'],
  ['sharjah', 'الشارقة', 'Sharjah'],
  ['ajman', 'عجمان', 'Ajman'],
  ['ras-al-khaimah', 'رأس الخيمة', 'Ras Al Khaimah'],
  ['fujairah', 'الفجيرة', 'Fujairah'],
  ['umm-al-quwain', 'أم القيوين', 'Umm Al Quwain'],
];
const EM = Object.fromEntries(EMIRATES.map(([slug, ar, en]) => [slug, { slug, ar, en }]));
const TYPES = {
  'دوام كامل': ['FULL_TIME', 'دوام كامل', 'Full time'],
  'دوام جزئي': ['PART_TIME', 'دوام جزئي', 'Part time'],
  'عقد': ['CONTRACTOR', 'عقد', 'Contract'],
  'عن بعد': ['FULL_TIME', 'عن بعد', 'Remote'],
  'تدريب': ['INTERN', 'تدريب', 'Internship'],
};
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function emirateOf(city) {
  const c = String(city || '').toLowerCase();
  if (c.includes(';')) return null;
  if (/al ain/.test(c)) return 'al-ain';
  if (/dubai/.test(c)) return 'dubai';
  if (/abu ?dhabi|abudhabi/.test(c)) return 'abu-dhabi';
  if (/sharjah/.test(c)) return 'sharjah';
  if (/ajman/.test(c)) return 'ajman';
  if (/ras al|rak\b/.test(c)) return 'ras-al-khaimah';
  if (/fujairah/.test(c)) return 'fujairah';
  if (/umm al quwain|uaq/.test(c)) return 'umm-al-quwain';
  return null;
}

const arTitles = JSON.parse(fs.readFileSync(path.join(DATA, 'ar-titles.json'), 'utf8'));
const raw = JSON.parse(fs.readFileSync(path.join(DATA, 'jobs.json'), 'utf8'));
const jobs = [];
for (const j of raw) {
  if (j.countryCode !== 'AE' || j.closed) continue;
  const em = emirateOf(j.city);
  if (!em) continue;
  const posted = Date.parse(j.posted || '');
  if (!Number.isNaN(posted) && posted < CUTOFF) continue;
  if (!j.applyUrl || !j.title || !j.company) continue;
  const paras = (j.paragraphs || []).map((p) => String(p).trim()).filter((p) => p.length > 1);
  jobs.push({
    id: j.id, title: j.title, arTitle: arTitles[j.title] || '', company: j.company,
    emirate: em, city: String(j.city || '').replace(/,?\s*United Arab Emirates\s*$/i, '') || EM[em].en,
    posted: (j.posted || '').slice(0, 10), type: j.type || '', remote: !!j.remote,
    applyUrl: j.applyUrl, sourceUrl: j.sourceUrl || '', source: j.source || '',
    desc: paras.length ? paras : [j.summary].filter(Boolean),
  });
}
jobs.sort((a, b) => (b.posted || '').localeCompare(a.posted || '') || a.title.localeCompare(b.title));
const byEm = Object.fromEntries(EMIRATES.map(([s]) => [s, jobs.filter((j) => j.emirate === s)]));
const liveEm = EMIRATES.filter(([s]) => byEm[s].length);
const updated = jobs.reduce((m, j) => (j.posted > m ? j.posted : m), '');

const STAGING = process.env.STAGING === '1';
// Build stamp: written to /build.txt and to a meta tag on every page so a deploy can be
// verified against the public host instead of trusted from the workflow log.
const STAMP = process.env.BUILD_STAMP || 'local';
const curatedRaw = JSON.parse(fs.readFileSync(path.join(ROOT, 'curated.json'), 'utf8'));
const curated = curatedRaw.map((c) => ({
  id: c.id, title: c.title, arTitle: c.arTitle, company: c.company, emirate: c.emirate, city: c.city,
  posted: c.datePosted || '', checked: c.checked || updated, datePosted: c.datePosted || '', type: c.type || '', remote: false, applyUrl: c.applyUrl, sourceUrl: c.sourceUrl || '',
  desc: c.descEn, descAr: c.descAr, descEn: c.descEn, curated: true,
}));
const curatedKeys = new Set(curated.map((c) => (c.title + '|' + c.company).toLowerCase()));
for (const c of curated) { if (!byEm[c.emirate]) byEm[c.emirate] = []; byEm[c.emirate].unshift(c); }
const bulk = jobs.filter((j) => !curatedKeys.has((j.title + '|' + j.company).toLowerCase()));
const allJobs = [...curated, ...bulk];
for (const k of Object.keys(byEm)) byEm[k] = byEm[k].sort((a, b) => (b.curated ? 1 : 0) - (a.curated ? 1 : 0));
const liveEmAll = EMIRATES.filter(([k]) => byEm[k].length);

const u = {
  home: (l) => (l === 'ar' ? '/' : '/en/'),
  em: (l, s) => (l === 'ar' ? `/emirate/${s}` : `/en/emirate/${s}`),
  job: (l, id) => (l === 'ar' ? `/job/${id}` : `/en/job/${id}`),
};

const T = {
  ar: { dir: 'rtl', lang: 'ar', site: 'وظائف الإمارات', h1: 'ابحث عن وظيفة في الإمارات',
    lede: 'وظائف من صفحات التوظيف الرسمية لجهات التوظيف في الإمارات. كل إعلان يفتح على موقع جهة التوظيف للتقديم.',
    search: 'ابحث بالمسمى أو جهة التوظيف أو المدينة', all: 'الكل', jobs: 'الوظائف', updated: 'آخر تحديث',
    details: 'التفاصيل', posted: 'نُشر', checked: 'آخر تحقق', facts: 'بيانات الوظيفة', employer: 'جهة التوظيف', where: 'المكان', kind: 'نوع الدوام', apply: 'قدّم على موقع جهة التوظيف', employerSite: 'التقديم يتم على موقع جهة التوظيف، وليس على هذا الموقع.',
    descLabel: 'عن الوظيفة', quoteLabel: 'مقتطف من إعلان جهة التوظيف', quoteNote: 'المقتطف من إعلان جهة التوظيف. تفاصيل الوظيفة كاملة على موقعهم.', back: 'كل الوظائف', moreIn: 'وظائف أخرى في', emirates: 'الوظائف حسب الإمارة',
    empty: 'مفيش نتائج مطابقة', clear: 'امسح البحث', howTitle: 'كيف يعمل الموقع',
    how1: 'نجمع الإعلانات من صفحات التوظيف الرسمية لجهات التوظيف، ونعيد فحصها يوميًا.',
    how2: 'الإعلان يختفي من هنا عندما يُغلق عند جهة التوظيف.',
    how3: 'التقديم دائمًا على موقع جهة التوظيف، ولا نطلب منك أي بيانات.',
    home: 'الرئيسية', langLabel: 'اللغة', remote: 'عن بعد', footer: 'موقع مستقل لوظائف الإمارات على نطاق فرعي من maelumatii.com',
    firstN: 'الصفحة تعرض أحدث ٣٠ وظيفة. استخدم البحث أو صفحات الإمارات لتصفح الباقي.', notFound: 'الصفحة غير موجودة' },
  en: { dir: 'ltr', lang: 'en', site: 'UAE Jobs', h1: 'Find a job in the UAE',
    lede: 'Jobs from employers’ own careers pages across the Emirates. Every listing opens the employer’s site to apply.',
    search: 'Search by title, employer or city', all: 'All', jobs: 'Jobs', updated: 'Updated',
    details: 'Details', posted: 'Posted', checked: 'Checked', facts: 'Job facts', employer: 'Employer', where: 'Location', kind: 'Employment type', apply: 'Apply on the employer site', employerSite: 'Applications happen on the employer’s own site, not here.',
    descLabel: 'About this job', quoteLabel: 'Excerpt from the employer posting', quoteNote: 'Excerpted from the employer posting. The full listing is on their site.', back: 'All jobs', moreIn: 'More jobs in', emirates: 'Jobs by emirate',
    empty: 'No matching jobs', clear: 'Clear search', howTitle: 'How this site works',
    how1: 'Listings are collected from employers’ own careers pages and re-checked daily.',
    how2: 'A listing disappears from here once it closes at the employer.',
    how3: 'Applying always happens on the employer’s site. We never ask you for any details.',
    home: 'Home', langLabel: 'Language', remote: 'Remote', footer: 'A separate UAE jobs site on a subdomain of maelumatii.com',
    firstN: 'This page shows the newest 30 jobs. Use search or the emirate pages to browse the rest.', notFound: 'Page not found' },
};

const CSS = `:root{--ink:#102820;--muted:#334b44;--line:#cbd5d1;--forest:#064539;--mint:#def3ec;--wash:#f2f9f6}
*{box-sizing:border-box}html,body{margin:0;background:#fff;color:var(--ink)}
body{font:15px/1.45 Arial,system-ui,sans-serif}[dir=rtl] body{font-family:Tahoma,Arial,system-ui,sans-serif;letter-spacing:normal}
a{color:var(--forest)}.wrap{max-width:860px;margin:0 auto;padding:0 12px 40px}
.top{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:46px;border-bottom:1px solid var(--line);padding:6px 0}
.brand{display:flex;align-items:center;gap:8px;font-weight:700;font-size:15px;text-decoration:none;color:var(--ink)}
.mark{display:grid;place-items:center;width:31px;height:31px;border-radius:8px;background:var(--forest);color:#fff;font-size:14px}
.lang{display:flex;gap:4px;align-items:center}
.lang a{display:grid;place-items:center;min-height:40px;min-width:44px;padding:0 8px;border-radius:7px;text-decoration:none;font-weight:700;font-size:13px;color:var(--muted)}
.lang a[aria-current=page]{background:var(--forest);color:#fff}
h1{font-size:clamp(21px,5.7vw,30px);line-height:1.2;margin:14px 0 6px;letter-spacing:-.02em}[dir=rtl] h1{letter-spacing:normal;line-height:1.35}
.lede{color:var(--muted);font-size:13px;margin:0 0 10px}
.search{display:flex;align-items:center;gap:9px;border:1px solid #859e94;border-radius:10px;min-height:46px;padding:0 11px;background:#fff}
.search input{flex:1;min-width:0;border:0;outline:0;font:inherit;min-height:44px;background:transparent}
.search button{border:0;background:transparent;font-size:20px;width:34px;height:44px;cursor:pointer;color:var(--muted)}
.chips{display:flex;flex-wrap:wrap;gap:0 5px;margin:6px 0 2px;padding:0;list-style:none}
.chips a{display:inline-flex;align-items:center;min-height:44px;padding:0 8px;font-size:13px;font-weight:600;color:var(--ink);text-decoration:underline;text-underline-offset:3px;text-decoration-color:#8baba0;border-radius:7px}
.chips a[aria-current=page]{background:var(--forest);color:#fff;text-decoration:none}
.chips span{font-size:11px;opacity:.85;margin-inline-start:4px}
.bar{display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;border-top:1px solid var(--line);margin-top:8px;min-height:44px}
.bar h2{font-size:17px;margin:0}.bar h2 span{background:var(--mint);color:var(--forest);border-radius:4px;padding:2px 6px;font-size:12px;margin-inline-start:6px}
.bar .stamp{color:var(--muted);font-size:12px}
.list{border:1px solid var(--line);border-radius:10px;overflow:hidden;margin:0;padding:0;list-style:none}
.row{border-top:1px solid var(--line)}.row:first-child{border-top:0}
.row a.primary{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:4px 10px;align-items:center;padding:11px 12px;text-decoration:none;color:inherit;min-height:72px}
.row a.primary:hover{background:var(--wash)}
.row strong{font-size:15px;font-weight:700;line-height:1.3;display:block}
.row .co{color:var(--muted);font-size:13px}
.row .meta{display:flex;flex-wrap:wrap;gap:2px 10px;font-size:12px;color:var(--muted);margin-top:3px}
.row .meta b{color:var(--forest);font-weight:700}
.row .go{color:var(--forest);font-size:12px;font-weight:700;white-space:nowrap}
.note{color:var(--muted);font-size:12px;margin:10px 0}
.empty{border:1px solid var(--line);border-radius:10px;padding:14px;display:grid;gap:8px;justify-items:start}
.empty button{background:var(--forest);color:#fff;border:0;border-radius:6px;min-height:44px;padding:0 12px;font:inherit;font-weight:700;cursor:pointer}
.pages{display:flex;gap:10px;flex-wrap:wrap;margin:12px 0 0;padding:0;list-style:none}
.pages a{display:inline-flex;min-height:44px;align-items:center;padding:0 12px;border:1px solid var(--line);border-radius:8px;text-decoration:none;font-weight:600;font-size:13px}
.how{border-top:1px solid var(--line);margin-top:16px;padding-top:10px;color:var(--muted);font-size:13px}
.how ul{margin:6px 0 0;padding-inline-start:18px}
.job{max-width:760px}.job h1{margin-bottom:4px}
.jobmeta{display:flex;flex-wrap:wrap;gap:6px 14px;font-size:13px;color:var(--muted);margin:0 0 12px}
.jobmeta b{color:var(--forest)}
.apply{display:inline-flex;align-items:center;min-height:48px;padding:0 18px;background:var(--forest);color:#fff;border-radius:8px;text-decoration:none;font-weight:700}
.desc{background:var(--wash);border:1px solid var(--line);border-radius:10px;padding:12px;margin:14px 0}
.desc h2{font-size:14px;margin:0 0 8px}.desc p{margin:0 0 8px;font-size:14px;color:#1d332c}.desc p:last-child{margin-bottom:0}
.foot{border-top:1px solid var(--line);margin-top:20px;padding-top:10px;color:var(--muted);font-size:12px}
.nf{max-width:640px;margin:40px auto;text-align:center}
.pnav{display:flex;flex-wrap:wrap;gap:14px;margin-bottom:6px}
.pnav a{color:var(--forest);font-weight:600;text-decoration:none}
.policy{max-width:74ch}
.policy h2{font-size:16px;margin:18px 0 6px}
.policy p,.policy li{font-size:15px;line-height:1.7;color:#1d332c}
.policy ul{padding-inline-start:20px}
.jobpage .wrap{max-width:1280px}
.jside .card{border:1px solid var(--line);border-radius:12px;padding:14px;background:#fff}
.jside .card h2{font-size:14px;margin:0 0 8px}
.jside dl{display:grid;grid-template-columns:auto 1fr;gap:6px 10px;margin:0 0 10px;font-size:13px}
.jside dt{color:var(--muted)}.jside dd{margin:0;font-weight:600;color:var(--forest)}
.jside .wide-apply{width:100%;justify-content:center}
.jside .facts{display:none}
@media(min-width:1000px){
 .job{display:grid;grid-template-columns:minmax(0,1fr) 340px;gap:34px;align-items:start;max-width:none}
 .job .jmain{min-width:0}
 .job h1{font-size:32px;line-height:1.25}
 .desc p{max-width:76ch;font-size:15px}
 .jside{position:sticky;top:14px}
 .jside .facts{display:block;margin-bottom:14px}
}
@media(max-width:400px){.row a.primary{padding:10px}.row strong{font-size:14px}}`;

function head(lang, { title, desc, canonical, alternates, jsonld = [], noindex = false }) {
  const t = T[lang];
  return `<!doctype html>
<html lang="${t.lang}" dir="${t.dir}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="build" content="${STAMP}">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${SITE}${canonical}">
${alternates.map(([l, h]) => `<link rel="alternate" hreflang="${l === 'ar' ? 'ar-AE' : 'en-AE'}" href="${SITE}${h}">`).join('\n')}
<link rel="alternate" hreflang="x-default" href="${SITE}${alternates[0][1]}">
${noindex || STAGING ? '<meta name="robots" content="noindex,nofollow">' : ''}
<meta property="og:type" content="website">
<meta property="og:site_name" content="${esc(t.site)}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${SITE}${canonical}">
<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${ADS}" crossorigin="anonymous"></script>
<link rel="stylesheet" href="/style.css">
${jsonld.map((o) => `<script type="application/ld+json">${JSON.stringify(o)}</script>`).join('\n')}
</head>`;
}
function header(lang) {
  const t = T[lang];
  return `<div class="wrap">
<header class="top">
  <a class="brand" href="${u.home(lang)}"><span class="mark" aria-hidden="true">⌂</span>${esc(t.site)}</a>
  <nav class="lang" aria-label="${esc(t.langLabel)}">
    <a href="${u.home('ar')}" ${lang === 'ar' ? 'aria-current="page"' : ''}>العربية</a>
    <a href="${u.home('en')}" ${lang === 'en' ? 'aria-current="page"' : ''}>EN</a>
  </nav>
</header>`;
}

const POLICY = {
  ar: {
    privacy: { t: 'سياسة الخصوصية', d: 'كيف نتعامل مع البيانات في موقع وظائف الإمارات.',
      body: `<h2>الخصوصية</h2>
<p>الموقع ده بيعرض وظائف في الإمارات وبيوديك على موقع جهة التوظيف أو المصدر الأصلي عشان تقدّم. إحنا مش بنجمع طلبات التقديم ولا السير الذاتية ولا أي بيانات شخصية منك، ومفيش حسابات ولا تسجيل في الموقع.</p>
<h2>إيه اللي مش بنجمعه</h2>
<p>مفيش اسم ولا إيميل ولا رقم تليفون ولا سيرة ذاتية ولا بيانات تقديم. مفيش حسابات ولا تسجيل دخول. ومفيش أدوات تحليل أو تتبع خاصة بينا.</p>
<h2>إيه اللي بيتجمع تلقائيًا</h2>
<p>الموقع مستضاف على Cloudflare، واللي بتعالج بيانات تقنية زي عنوان IP ونوع المتصفح عشان توصّل الصفحات وتحمي الموقع من الإساءة. سياسة الخصوصية الخاصة بـ Cloudflare هي اللي بتوضح طريقة تعاملها مع البيانات دي.</p>
<h2>الإعلانات</h2>
<p>الموقع بيعرض إعلانات من خلال Google AdSense، وهو نفس حساب الإعلانات المستخدم في باقي مواقع maelumatii.com. جوجل وشركاؤها ممكن يستخدموا الكوكيز لعرض إعلانات بناءً على زياراتك السابقة للموقع ده ولمواقع تانية. تقدر تتحكم في الإعلانات المخصّصة من إعدادات إعلانات جوجل، أو توقف الإعلانات المخصّصة من مزوّدين كتير عن طريق aboutads.info. ولو القانون المحلي بيطلب موافقة على كوكيز الإعلانات، الإعلانات بتظهر حسب الموافقة اللي بتدّيها.</p>
<h2>روابط لمواقع تانية</h2>
<p>كل وظيفة بتوصل على صفحة التوظيف الرسمية لجهة التوظيف أو المصدر الأصلي. أول ما تسيب الموقع ده، سياسة الخصوصية بتاعة الموقع اللي بتروحه هي اللي بتنطبق، مش دي. إحنا مش متحكمين في اللي جهة التوظيف بتعمله في طلبك.</p>
<h2>إزالة إعلان</h2>
<p>لو أنت جهة توظيف وعايز نشيل إعلان، ابعتلنا على <a href="mailto:info@maelumatii.com">info@maelumatii.com</a> وهنشيله.</p>
<h2>التغييرات</h2>
<p>لو السياسة اتغيرت، النسخة الجديدة بتظهر في الصفحة دي بتاريخها.</p>
<h2>التواصل</h2>
<p><a href="mailto:info@maelumatii.com">info@maelumatii.com</a></p>` },
    terms: { t: 'شروط الاستخدام', d: 'شروط استخدام موقع وظائف الإمارات.',
      body: `<h2>شروط الاستخدام</h2>
<p>الموقع ده خدمة عرض إعلانات. بيعرض إعلانات وظائف متجمعة من صفحات التوظيف العامة لجهات التوظيف ومن المصادر الأصلية، وبيوصل عليهم عشان تقدّم.</p>
<ul>
<li>إحنا مش جهة التوظيف ومش مكتب توظيف، ومش بنشارك في قرارات التعيين.</li>
<li>الإعلان ملخص ولينك، مش عرض عمل. اللي بتقوله جهة التوظيف أو المصدر الأصلي هو اللي بيغلب أي حاجة مكتوبة هنا.</li>
<li>مش بنضمن إن الإعلان لسه مفتوح. الإعلانات بتتحدث من المصادر وبتتشال لما الموقع يتبني من جديد، فممكن يكون فيه فرق بين ما الوظيفة تقفل وبين اختفائها من هنا.</li>
<li>التقديم بيحصل بالكامل على موقع جهة التوظيف، ووفق شروطهم وسياسة الخصوصية بتاعتهم.</li>
<li>ممنوع سحب الإعلانات أو إعادة نشرها أو بيعها، أو محاولة تعطيل الموقع.</li>
</ul>
<p>لو لقيت إعلان غلط أو مقفول أو بتاعك ومش عايزه يتعرض، ابعتلنا على <a href="mailto:info@maelumatii.com">info@maelumatii.com</a> وهنصححه أو نشيله.</p>` },
    about: { t: 'عن الموقع', d: 'إزاي موقع وظائف الإمارات بيشتغل.',
      body: `<h2>الموقع بيعمل إيه</h2>
<p>الوظائف هنا متجمعة من صفحات التوظيف العامة لجهات التوظيف في الإمارات السبع والعين. كل إعلان بيعرض جهة التوظيف والمكان ونوع الدوام لو الجهة ذكرته، ولينك للتقديم على موقعها.</p>
<ul>
<li>إحنا مش بنطلب منك بياناتك. مفيش حاجة تسجّل فيها.</li>
<li>لو الإعلان اتراجع قريب، الصفحة بتقول امتى. ومش بنكتب تاريخ نشر إلا لو المصدر نفسه ذكره.</li>
<li>الإعلان بيتشال لما الموقع يتبني من جديد بعد ما الوظيفة تقفل عند جهة التوظيف.</li>
<li>الموقع منفصل عن موقع وظائف الخليج على jobs.maelumatii.com ومش بيغيّره.</li>
</ul>
<p>لو عندك سؤال أو تصحيح: <a href="mailto:info@maelumatii.com">info@maelumatii.com</a></p>` },
    contact: { t: 'تواصل معنا', d: 'طريقة التواصل مع موقع وظائف الإمارات.',
      body: `<h2>تواصل معنا</h2>
<p>للتصحيح أو طلب إزالة إعلان أو أي استفسار عن الموقع:</p>
<p><a href="mailto:info@maelumatii.com">info@maelumatii.com</a></p>
<p>ابعتلنا لينك الإعلان لو رسالتك عن إعلان معيّن، وده بيسرّع الرد.</p>` },
  },
  en: {
    privacy: { t: 'Privacy', d: 'How this UAE jobs site handles data.',
      body: `<h2>Privacy</h2>
<p>This site lists jobs in the United Arab Emirates and sends you to the employer's site or the original source to apply. We do not collect job applications, CVs or any personal details from you. There are no accounts and no sign-up on this site.</p>
<h2>What we do not collect</h2>
<p>No name, email address, phone number, CV or application data. No accounts and no logins. No analytics or tracking scripts of our own.</p>
<h2>What is collected automatically</h2>
<p>The site is served by Cloudflare, which processes technical data such as your IP address and browser type in order to deliver pages and protect the site from abuse. Cloudflare's own privacy policy covers how it handles that data.</p>
<h2>Advertising</h2>
<p>This site shows ads through Google AdSense, the same advertising account used on other maelumatii.com sites. Google and its partners may use cookies to show ads based on your earlier visits to this and other websites. You can control personalised advertising in your Google Ads settings, or opt out of personalised ads from many providers at aboutads.info. Where local law requires consent for advertising cookies, ads are shown according to the consent you give.</p>
<h2>Links to other sites</h2>
<p>Every job links to the employer's own careers page or the original source. Once you leave this site, the privacy policy of the site you land on applies, not this one. We do not control what an employer does with your application.</p>
<h2>Removing a listing</h2>
<p>If you are an employer and want a listing removed, write to <a href="mailto:info@maelumatii.com">info@maelumatii.com</a> and we will remove it.</p>
<h2>Changes</h2>
<p>If this policy changes, the new version appears on this page with its date.</p>
<h2>Contact</h2>
<p><a href="mailto:info@maelumatii.com">info@maelumatii.com</a></p>` },
    terms: { t: 'Terms of use', d: 'Terms for using this UAE jobs site.',
      body: `<h2>Terms of use</h2>
<p>This site is a listing service. It shows job adverts collected from employers' public careers pages and from original sources, and links you to them to apply.</p>
<ul>
<li>We are not the employer and not a recruitment agency, and we take no part in hiring decisions.</li>
<li>A listing is a summary and a link, not a job offer. What the employer or the original source publishes always takes priority over what appears here.</li>
<li>We do not guarantee a listing is still open. Listings are refreshed from their sources and removed when the site is rebuilt, so a gap is possible between a role closing and it disappearing here.</li>
<li>Applying happens entirely on the employer's site, under their terms and their privacy policy.</li>
<li>Do not scrape, republish or resell the listings, or attempt to disrupt the site.</li>
</ul>
<p>If a listing is wrong, closed, or is yours and should not be listed, write to <a href="mailto:info@maelumatii.com">info@maelumatii.com</a> and we will correct or remove it.</p>` },
    about: { t: 'About', d: 'How this UAE jobs site works.',
      body: `<h2>How this site works</h2>
<p>Jobs here are collected from employers' public careers pages across the seven emirates and Al Ain. Each listing shows the employer, the location, the employment type when the employer states one, and a link to apply on their site.</p>
<ul>
<li>We never ask you for your details. There is nothing to sign up for.</li>
<li>Where a listing has been checked recently, the page says when. It does not claim a posting date unless the source states one.</li>
<li>A listing is removed when the site is rebuilt after the role closes at the employer.</li>
<li>This site is separate from the Gulf jobs site on jobs.maelumatii.com and does not change it.</li>
</ul>
<p>Questions or corrections: <a href="mailto:info@maelumatii.com">info@maelumatii.com</a></p>` },
    contact: { t: 'Contact', d: 'How to reach this UAE jobs site.',
      body: `<h2>Contact</h2>
<p>For corrections, removal requests, or anything about this site:</p>
<p><a href="mailto:info@maelumatii.com">info@maelumatii.com</a></p>
<p>If your message is about a specific listing, include its link and we will get to it faster.</p>` },
  },
};
const POLICY_SLUGS = ['privacy', 'terms', 'about', 'contact'];
const POLICY_NAV = { ar: { privacy: 'الخصوصية', terms: 'الشروط', about: 'عن الموقع', contact: 'تواصل' },
                     en: { privacy: 'Privacy', terms: 'Terms', about: 'About', contact: 'Contact' } };
const uPolicy = (lang, slug) => (lang === 'ar' ? `/${slug}` : `/en/${slug}`);
function policyPage(lang, slug) {
  const t = T[lang];
  const pg = POLICY[lang][slug];
  const canonical = uPolicy(lang, slug);
  const alts = [['ar', uPolicy('ar', slug)], ['en', uPolicy('en', slug)]];
  const crumbs = { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
    { '@type': 'ListItem', position: 1, name: t.home, item: SITE + u.home(lang) },
    { '@type': 'ListItem', position: 2, name: pg.t, item: SITE + canonical }] };
  return `${head(lang, { title: `${pg.t} | ${t.site}`, desc: pg.d, canonical, alternates: alts, jsonld: [crumbs] })}
<body class="jobpage">
${header(lang)}
<article class="job">
<div class="jmain policy">
<h1>${esc(pg.t)}</h1>
${pg.body}
<p><a href="${u.home(lang)}">← ${esc(t.home)}</a></p>
</div>
</article>
${footer(lang)}
</body>
</html>`;
}

const footer = (lang) => `<footer class="foot"><nav class="pnav">` + POLICY_SLUGS.map((sl) => `<a href="${uPolicy(lang, sl)}">${esc(POLICY_NAV[lang][sl])}</a>`).join('') + `</nav><p>${esc(T[lang].footer)}</p></footer>\n</div>`;
function rowHtml(lang, j) {
  const t = T[lang];
  const em = EM[j.emirate];
  const title = lang === 'ar' && j.arTitle ? j.arTitle : j.title;
  const tl = TYPES[j.type] ? (lang === 'ar' ? TYPES[j.type][1] : TYPES[j.type][2]) : '';
  return `<li class="row"><a class="primary" href="${u.job(lang, j.id)}">
  <span><strong>${esc(title)}</strong><span class="co">${esc(j.company)}</span>
  <span class="meta"><b>${esc(lang === 'ar' ? em.ar : em.en)}</b>${tl ? `<span>${esc(tl)}</span>` : ''}${j.remote ? `<span>${esc(t.remote)}</span>` : ''}<span>${j.posted ? `${esc(t.posted)} ${esc(j.posted)}` : `${esc(t.checked)} ${esc(j.checked || updated)}`}</span></span></span>
  <span class="go">${esc(t.details)} ›</span></a></li>`;
}
function chips(lang, current) {
  const t = T[lang];
  const items = liveEmAll.map(([slug]) => {
    const em = EM[slug];
    return `<li><a href="${u.em(lang, slug)}"${current === slug ? ' aria-current="page"' : ''}>${esc(lang === 'ar' ? em.ar : em.en)}<span>${byEm[slug].length}</span></a></li>`;
  }).join('');
  return `<ul class="chips"><li><a href="${u.home(lang)}"${current === 'all' ? ' aria-current="page"' : ''}>${esc(t.all)}<span>${allJobs.length}</span></a></li>${items}</ul>`;
}
function listPage(lang, { title, desc, canonical, heading, current, items }) {
  const t = T[lang];
  const alts = lang === 'ar' ? [['ar', canonical], ['en', '/en' + (canonical === '/' ? '/' : canonical)]] : [['ar', canonical.replace(/^\/en/, '') || '/'], ['en', canonical]];
  const jsonld = [
    { '@context': 'https://schema.org', '@type': 'ItemList', name: heading, numberOfItems: items.length,
      itemListElement: items.slice(0, 30).map((j, i) => ({ '@type': 'ListItem', position: i + 1, url: SITE + u.job(lang, j.id), name: lang === 'ar' && j.arTitle ? j.arTitle : j.title })) },
    { '@context': 'https://schema.org', '@type': 'WebSite', name: t.site, url: SITE + u.home(lang), inLanguage: lang === 'ar' ? 'ar-AE' : 'en-AE' },
  ];
  const rows = items.slice(0, 30).map((j) => rowHtml(lang, j)).join('\n');
  const emLinks = liveEmAll.map(([s]) => `<li><a href="${u.em(lang, s)}">${esc(lang === 'ar' ? EM[s].ar : EM[s].en)} (${byEm[s].length})</a></li>`).join('');
  const idx = JSON.stringify(items.map((j) => [j.id, lang === 'ar' && j.arTitle ? j.arTitle : j.title, j.company, lang === 'ar' ? EM[j.emirate].ar : EM[j.emirate].en, j.posted, TYPES[j.type] ? (lang === 'ar' ? TYPES[j.type][1] : TYPES[j.type][2]) : '']));
  return `${head(lang, { title, desc, canonical, alternates: alts, jsonld })}
<body>
${header(lang)}
<h1>${esc(heading)}</h1>
<p class="lede">${esc(t.lede)}</p>
<label class="search"><span aria-hidden="true">⌕</span><input type="search" id="q" placeholder="${esc(t.search)}" aria-label="${esc(t.search)}" autocomplete="off"><button type="button" id="clear" hidden aria-label="${esc(t.clear)}">×</button></label>
${chips(lang, current)}
<div class="bar"><h2>${esc(t.jobs)}<span id="count">${items.length}</span></h2><span class="stamp">${esc(t.updated)} ${esc(updated)}</span></div>
<ul class="list" id="list">
${rows}
</ul>
<div class="empty" id="empty" hidden><strong>${esc(t.empty)}</strong><button type="button" id="reset">${esc(t.clear)}</button></div>
<p class="note">${esc(t.firstN)}</p>
<nav aria-label="${esc(t.emirates)}"><ul class="pages">${emLinks}</ul></nav>
<section class="how"><h2 style="font-size:14px;margin:0 0 6px">${esc(t.howTitle)}</h2><ul><li>${esc(t.how1)}</li><li>${esc(t.how2)}</li><li>${esc(t.how3)}</li></ul></section>
<script>
(function(){
 var data=${idx};
 var q=document.getElementById('q'),list=document.getElementById('list'),count=document.getElementById('count'),empty=document.getElementById('empty'),clear=document.getElementById('clear'),reset=document.getElementById('reset');
 var base=${JSON.stringify(lang === 'ar' ? '/job/' : '/en/job/')},details=${JSON.stringify(T[lang].details)},posted=${JSON.stringify(T[lang].posted)};
 function esc(s){return String(s).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})}
 function norm(s){return String(s).toLowerCase().replace(/[أإآ]/g,'ا').replace(/ى/g,'ي').replace(/ة/g,'ه')}
 function render(rows){list.innerHTML=rows.slice(0,60).map(function(r){return '<li class="row"><a class="primary" href="'+base+encodeURIComponent(r[0])+'"><span><strong>'+esc(r[1])+'</strong><span class="co">'+esc(r[2])+'</span><span class="meta"><b>'+esc(r[3])+'</b>'+(r[5]?'<span>'+esc(r[5])+'</span>':'')+'<span>'+posted+' '+esc(r[4])+'</span></span></span><span class="go">'+details+' ›</span></a></li>'}).join('');count.textContent=rows.length;empty.hidden=rows.length>0;list.hidden=rows.length===0;clear.hidden=!q.value}
 q.addEventListener('input',function(){var v=norm(q.value.trim());render(!v?data:data.filter(function(r){return norm(r[1]+' '+r[2]+' '+r[3]).indexOf(v)>=0}))});
 reset.addEventListener('click',function(){q.value='';render(data);q.focus()});
 clear.addEventListener('click',function(){q.value='';render(data);q.focus()});
})();
</script>
${footer(lang)}
</body>
</html>`;
}
function jobPage(lang, j) {
  const t = T[lang];
  const em = EM[j.emirate];
  const title = lang === 'ar' && j.arTitle ? j.arTitle : j.title;
  const canonical = u.job(lang, j.id);
  const alts = [['ar', u.job('ar', j.id)], ['en', u.job('en', j.id)]];
  const typeEn = TYPES[j.type] ? TYPES[j.type][0] : undefined;
  const typeLabel = TYPES[j.type] ? (lang === 'ar' ? TYPES[j.type][1] : TYPES[j.type][2]) : '';
  const ownDesc = lang === 'ar' ? (j.descAr || []) : (j.descEn || []);
  const descHtml = (j.curated ? ownDesc : j.desc.slice(0, 1)).map((p) => `<p>${esc(p)}</p>`).join('');
  const posting = (j.curated && j.datePosted) ? {
    '@context': 'https://schema.org', '@type': 'JobPosting', title: j.title, description: descHtml, datePosted: j.datePosted,
    hiringOrganization: { '@type': 'Organization', name: j.company, ...(j.sourceUrl ? { sameAs: j.sourceUrl } : {}) },
    jobLocation: { '@type': 'Place', address: { '@type': 'PostalAddress', addressLocality: em.en, addressRegion: em.en, addressCountry: 'AE' } },
    ...(typeEn ? { employmentType: typeEn } : {}),
    identifier: { '@type': 'PropertyValue', name: j.company, value: j.id },
    directApply: false, url: SITE + canonical,
    ...(j.remote ? { jobLocationType: 'TELECOMMUTE', applicantLocationRequirements: { '@type': 'Country', name: 'AE' } } : {}),
  } : null;
  const crumbs = { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
    { '@type': 'ListItem', position: 1, name: t.home, item: SITE + u.home(lang) },
    { '@type': 'ListItem', position: 2, name: lang === 'ar' ? em.ar : em.en, item: SITE + u.em(lang, j.emirate) },
    { '@type': 'ListItem', position: 3, name: title, item: SITE + canonical }] };
  const related = byEm[j.emirate].filter((x) => x.id !== j.id).slice(0, 5).map((x) => rowHtml(lang, x)).join('');
  const metaDesc = `${j.company} — ${lang === 'ar' ? em.ar : em.en}. ${String(j.desc[0] || '').slice(0, 120)}`.slice(0, 158);
  return `${head(lang, { title: `${title} — ${j.company} | ${t.site}`, desc: metaDesc, canonical, alternates: alts, jsonld: [posting, crumbs].filter(Boolean) })}
<body class="jobpage">
${header(lang)}
<article class="job">
<div class="jmain">
<h1>${esc(title)}</h1>
<div class="jobmeta"><span><b>${esc(j.company)}</b></span><span>${esc(lang === 'ar' ? em.ar : em.en)}</span>${typeLabel ? `<span>${esc(typeLabel)}</span>` : ''}<span>${j.posted ? `${esc(t.posted)} ${esc(j.posted)}` : `${esc(t.checked)} ${esc(j.checked || updated)}`}</span></div>
<p><a class="apply" href="${esc(j.applyUrl)}" target="_blank" rel="nofollow noopener">${esc(t.apply)} ↗</a></p>
<p class="note">${esc(t.employerSite)}</p>
<section class="desc"><h2>${esc(j.curated ? t.descLabel : t.quoteLabel)}</h2>${descHtml}${j.curated ? '' : `<p class="note">${esc(t.quoteNote)}</p>`}</section>
<p><a href="${u.em(lang, j.emirate)}">← ${esc(t.back)}</a></p>
</div>
<aside class="jside">
<div class="card facts"><h2>${esc(t.facts)}</h2>
<dl><dt>${esc(t.employer)}</dt><dd>${esc(j.company)}</dd><dt>${esc(t.where)}</dt><dd>${esc(lang === 'ar' ? em.ar : em.en)}</dd>${typeLabel ? `<dt>${esc(t.kind)}</dt><dd>${esc(typeLabel)}</dd>` : ''}<dt>${j.posted ? esc(t.posted) : esc(t.checked)}</dt><dd>${j.posted ? esc(j.posted) : esc(j.checked || updated)}</dd></dl>
<a class="apply wide-apply" href="${esc(j.applyUrl)}" target="_blank" rel="nofollow noopener">${esc(t.apply)} ↗</a></div>
${related ? `<div class="bar"><h2>${esc(t.moreIn)} ${esc(lang === 'ar' ? em.ar : em.en)}</h2></div><ul class="list">${related}</ul>` : ''}
</aside>
</article>
${footer(lang)}
</body>
</html>`;
}

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, 'style.css'), CSS);
const write = (rel, html) => { const f = path.join(OUT, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, html); };
for (const lang of ['ar', 'en']) {
  write(lang === 'ar' ? 'index.html' : 'en/index.html', listPage(lang, {
    title: `${T[lang].h1} | ${T[lang].site}`, desc: T[lang].lede, canonical: u.home(lang), heading: T[lang].h1, current: 'all', items: allJobs }));
  for (const [slug] of liveEmAll) {
    const em = EM[slug];
    write(lang === 'ar' ? `emirate/${slug}.html` : `en/emirate/${slug}.html`, listPage(lang, {
      title: `${T[lang].jobs} ${lang === 'ar' ? em.ar : em.en} | ${T[lang].site}`,
      desc: `${byEm[slug].length} ${lang === 'ar' ? 'وظيفة' : 'jobs'} — ${lang === 'ar' ? em.ar : em.en}. ${T[lang].lede}`,
      canonical: u.em(lang, slug), heading: `${T[lang].jobs} ${lang === 'ar' ? em.ar : em.en}`, current: slug, items: byEm[slug] }));
  }
  for (const j of allJobs) write(lang === 'ar' ? `job/${j.id}.html` : `en/job/${j.id}.html`, jobPage(lang, j));
  for (const slug of POLICY_SLUGS) write(lang === 'ar' ? `${slug}.html` : `en/${slug}.html`, policyPage(lang, slug));
}
write('404.html', `${head('ar', { title: T.ar.notFound, desc: T.ar.notFound, canonical: '/', alternates: [['ar', '/'], ['en', '/en/']], noindex: true })}<body>${header('ar')}<div class="nf"><h1>${esc(T.ar.notFound)}</h1><p><a href="/">${esc(T.ar.home)}</a></p></div>${footer('ar')}</body></html>`);
const urls = [];
for (const lang of ['ar', 'en']) {
  urls.push([u.home(lang), updated]);
  for (const [slug] of liveEm) urls.push([u.em(lang, slug), updated]);
  for (const slug of POLICY_SLUGS) urls.push([uPolicy(lang, slug), updated]);
  for (const j of allJobs) urls.push([u.job(lang, j.id), j.posted]);
}
const sitemap = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(([p, lm]) => `<url><loc>${SITE}${p}</loc><lastmod>${lm || updated}</lastmod></url>`).join('\n')}\n</urlset>`;
fs.writeFileSync(path.join(OUT, 'sitemap.xml'), sitemap);
fs.writeFileSync(path.join(OUT, 'robots.txt'), STAGING
  ? `User-agent: *\nDisallow: /\n`
  : `User-agent: *\nAllow: /\n\nSitemap: ${SITE}/sitemap.xml\n`);
if (STAGING) fs.writeFileSync(path.join(OUT, '_headers'), `/*\n  X-Robots-Tag: noindex, nofollow\n`);
fs.writeFileSync(path.join(OUT, 'ads.txt'), `google.com, pub-1982414703735990, DIRECT, f08c47fec0942fa0\n`);
fs.writeFileSync(path.join(OUT, 'build.txt'), `${STAMP}\n`);
console.log(JSON.stringify({ jobs: jobs.length, emirates: Object.fromEntries(liveEmAll.map(([s]) => [s, byEm[s].length])), urls: urls.length, updated }, null, 1));
