// Builds the standalone UAE jobs site (uaejobs.maelumatii.com) from the verified jobs pipeline.
// Reads the pipeline data read-only; writes only to ./docs. Zero external dependencies.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const DATA = process.env.GULF_DATA || '/home/sandbox/gulf-jobs/data';
const OUT = path.join(ROOT, 'docs');
const SITE = 'https://uaejobs.maelumatii.com';
const MAIN_JOBS = 'https://jobs.maelumatii.com';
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

const SECTORS = [
  ['tech', 'تقنية المعلومات والبرمجة', 'Tech & Software', /\b(software|developer|engineer|devops|cloud|data|ai|ml|machine learning|cyber|security|frontend|backend|fullstack|full[- ]stack|qa|test|sre|architect|product manager|ui\/ux|ux|linux|network|it |system|sap|erp|salesforce|python|java|react|node|kubernetes|analytics|database|tech)\b/i],
  ['engineering', 'الهندسة والمشاريع', 'Engineering & Projects', /\b(civil|mechanical|electrical|hvac|mep|structural|construction|project manager|site engineer|quantity surveyor|facilities|maintenance|automation|robotics|hardware|aerospace|aviation|oil|gas|energy|solar|cad|bim|technician|commissioning|instrumentation)\b/i],
  ['healthcare', 'الطب والرعاية الصحية', 'Healthcare & Medical', /\b(doctor|physician|nurse|nursing|medical|clinical|hospital|pharmac|dentist|dental|therapist|radiolog|lab|laboratory|surgeon|pediatric|cardio|dermatolog|ophthalm|health|patient|midwife|paramedic|veterinar)\b/i],
  ['finance', 'المالية والمحاسبة والبنوك', 'Finance & Banking', /\b(finance|financial|accountant|accounting|audit|auditor|tax|treasury|banking|bank|investment|credit|risk|actuar|controller|payroll|cfo|wealth|underwrit|compliance|aml|kyc|fintech|budget|billing|procurement)\b/i],
  ['sales', 'المبيعات والتسويق', 'Sales & Marketing', /\b(sales|marketing|business development|account executive|account manager|growth|seo|sem|social media|brand|content|copywriter|pr |public relations|communications|digital|retail|store manager|merchandising|real estate|property|broker|leasing|client|customer success|bdr|sdr)\b/i],
  ['hospitality', 'الفنادق والضيافة والسياحة', 'Hospitality & Tourism', /\b(hotel|hospitality|front desk|reception|concierge|housekeeping|chef|cook|culinary|kitchen|f&b|food|beverage|waiter|barista|bartender|restaurant|spa|therapist|guest|resort|banquet|catering|travel|tourism|flight|cabin|marriott|hilton|hyatt|accor|rotana)\b/i],
  ['admin', 'الإدارة والموارد البشرية', 'Admin, HR & Operations', /\b(human resources|\bhr\b|recruit|talent|people|office|admin|administrative|executive assistant|personal assistant|secretary|coordinator|receptionist|clerk|document|PRO |government relations|operations|strategy|consultant|chief of staff|director|manager)\b/i],
  ['education', 'التعليم والتدريب', 'Education & Training', /\b(teacher|teaching|professor|lecturer|faculty|academic|school|university|instructor|trainer|training|tutor|curriculum|principal|dean|counselor|education|student|campus)\b/i],
  ['logistics', 'اللوجستيات وسلاسل الإمداد', 'Logistics & Supply Chain', /\b(logistics|supply chain|warehouse|inventory|shipping|freight|cargo|customs|fleet|driver|delivery|dispatch|transport|maritime|port|import|export|distribution|fulfillment)\b/i],
  ['legal', 'القانون والامتثال', 'Legal & Governance', /\b(legal|lawyer|counsel|attorney|paralegal|contract|litigation|arbitration|corporate governance|regulatory|privacy|intellectual property)\b/i],
];
const SEC = Object.fromEntries(SECTORS.map(([slug, ar, en]) => [slug, { slug, ar, en }]));

const TYPES = {
  'دوام كامل': ['FULL_TIME', 'دوام كامل', 'Full-time'],
  'دوام جزئي': ['PART_TIME', 'دوام جزئي', 'Part-time'],
  'عقد': ['CONTRACTOR', 'عقد', 'Contract'],
  'عن بعد': ['FULL_TIME', 'عن بُعد', 'Remote'],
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

function classifySector(title, company, descArr) {
  const text = `${title || ''} ${company || ''}`;
  for (const [slug, , , rx] of SECTORS) {
    if (rx.test(text)) return slug;
  }
  const body = (descArr || []).slice(0, 2).join(' ');
  for (const [slug, , , rx] of SECTORS) {
    if (rx.test(body)) return slug;
  }
  return 'admin';
}

function companyInitials(name) {
  const clean = String(name || 'AE').replace(/[^A-Za-z0-9\u0600-\u06FF\s]/g, '').trim();
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return clean.slice(0, 2).toUpperCase() || 'AE';
}

const arTitles = JSON.parse(fs.readFileSync(path.join(DATA, 'ar-titles.json'), 'utf8'));
const raw = JSON.parse(fs.readFileSync(path.join(DATA, 'jobs.json'), 'utf8'));
// What gulf-jobs decided about the same ads: ids it does not publish, and corrected employer names. Both
// files are optional so an older pipeline snapshot still builds.
const gulfData = (f) => { try { return JSON.parse(fs.readFileSync(path.join(DATA, f), 'utf8')); } catch { return {}; } };
const COMPANY_NAMES = gulfData('company-names.json');
const WITHHELD = gulfData('withheld.json');
const HIDDEN = new Set([...(gulfData('unpublished.json').items || []), ...(WITHHELD.items || [])].map((x) => x.id || x));
const NOT_REMOTE = new Set(WITHHELD.notRemote || []);
const jobs = [];
for (const j of raw) {
  if (HIDDEN.has(j.id)) continue;
  if (j.countryCode !== 'AE' || j.closed) continue;
  const em = emirateOf(j.city);
  if (!em) continue;
  const posted = Date.parse(j.posted || '');
  if (!Number.isNaN(posted) && posted < CUTOFF) continue;
  if (!j.applyUrl || !j.title || !j.company) continue;
  const paras = (j.paragraphs || []).map((p) => String(p).trim()).filter((p) => p.length > 1);
  const desc = paras.length ? paras : [j.summary].filter(Boolean);
  jobs.push({
    id: j.id,
    title: j.title,
    arTitle: arTitles[j.title] || '',
    company: COMPANY_NAMES[j.company] || j.company,
    emirate: em,
    sector: classifySector(j.title, j.company, desc),
    city: String(j.city || '').replace(/,?\s*United Arab Emirates\s*$/i, '') || EM[em].en,
    posted: (j.posted || '').slice(0, 10),
    type: j.type || 'دوام كامل',
    remote: !NOT_REMOTE.has(j.id) && (!!j.remote || /\bremote\b/i.test(`${j.title} ${j.type || ''}`)),
    applyUrl: j.applyUrl,
    sourceUrl: j.sourceUrl || '',
    source: j.source || '',
    desc,
  });
}
jobs.sort((a, b) => (b.posted || '').localeCompare(a.posted || '') || a.title.localeCompare(b.title));

const STAGING = process.env.STAGING === '1';
const STAMP = process.env.BUILD_STAMP || 'local';
const updated = jobs.reduce((m, j) => (j.posted > m ? j.posted : m), '') || new Date().toISOString().slice(0, 10);

// The stamp above is the newest posting date, which keeps looking current even when the pipeline
// behind it has stopped: on 19 Dec the site read a day-old date while the 3-hourly runs were not
// firing, and nothing told a reader the snapshot was old. The clone's last commit is when this data
// was published, so when that is older than twelve hours the page says so in plain words (19 Dec, Ahmed).
let snapshotAgeH = null;
// تاريخ تحديث البيانات يأتي من آخر التزام في نسخة البيانات، لا من ساعة البناء: البناء يتأخر بين ٣ و٦ ساعات
// بينما البيانات تُحدَّث كل ساعتين تقريبًا، فساعة البناء على الشريحة كانت ستقرأ قديمة معظم اليوم (٢٢ ديسمبر).
// الشريحتان تفصلان ادعاءين: تحديثنا نحن، وأحدث إعلان وصلنا عن جهة العمل.
const uaeDate = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
let dataRefreshed = null;
try {
  const iso = execFileSync('git', ['-C', path.dirname(DATA), 'log', '-1', '--format=%cI'], { encoding: 'utf8', timeout: 20000 }).trim();
  const t = Date.parse(iso);
  if (!Number.isNaN(t)) { snapshotAgeH = (Date.now() - t) / 36e5; dataRefreshed = uaeDate(new Date(t)); }
} catch { snapshotAgeH = null; }
// لا وقت للبيانات (نسخة بلا git): نعرض تاريخ البناء بدلًا من فراغ، والملاحظة تبقى معطلة.
if (!dataRefreshed) dataRefreshed = uaeDate(new Date());
// الحد كان 12 ساعة، والـ guard يعدّها متأخرة عند 4 ساعات: بين الرقمين كانت الصفحة تعرض تاريخًا
// فقط وهي متأخرة في نظر الحارس (19 Dec، أحمد: طابق الرقمين).
const STALE_H = 4;
const staleAge = snapshotAgeH !== null && snapshotAgeH > STALE_H ? Math.floor(snapshotAgeH) : null;
const staleHoursAr = (n) => (n === 1 ? 'ساعة واحدة' : n === 2 ? 'ساعتين' : n <= 10 ? `${n} ساعات` : `${n} ساعة`);
const staleNote = (lang) => staleAge === null ? ''
  : lang === 'ar'
    ? `بيانات هذا البناء عمرها ${staleHoursAr(staleAge)}، فقد تغيّر ما تراه هنا.`
    : `This build's data is ${staleAge} hours old, so what you see here may have changed.`;

const curatedRaw = JSON.parse(fs.readFileSync(path.join(ROOT, 'curated.json'), 'utf8'));
const curated = curatedRaw.map((c) => {
  const descEn = Array.isArray(c.descEn) ? c.descEn : [];
  const descAr = Array.isArray(c.descAr) ? c.descAr : descEn;
  // Only the employer's own posting date counts. `posted` in curated.json is the day we checked the ad, so
  // showing it as the posting date, or sending it to Google as one, would be made up.
  const pDate = c.datePosted || '';
  return {
    id: c.id,
    title: c.title,
    arTitle: c.arTitle || c.title,
    company: c.company,
    emirate: c.emirate,
    sector: classifySector(c.title, c.company, descEn),
    city: c.city,
    posted: pDate,
    checked: c.checked || updated,
    datePosted: pDate,
    type: c.type || 'دوام كامل',
    remote: false,
    applyUrl: c.applyUrl,
    sourceUrl: c.sourceUrl || '',
    desc: descEn,
    descAr,
    descEn,
    curated: true,
  };
});

const curatedKeys = new Set(curated.map((c) => (c.title + '|' + c.company).toLowerCase()));
const bulk = jobs.filter((j) => !curatedKeys.has((j.title + '|' + j.company).toLowerCase()));
const allJobs = [...curated, ...bulk];

const byEm = Object.fromEntries(EMIRATES.map(([s]) => [s, []]));
const bySec = Object.fromEntries(SECTORS.map(([s]) => [s, []]));
const remoteJobs = [];
const companyCounts = new Map();

for (const j of allJobs) {
  if (byEm[j.emirate]) byEm[j.emirate].push(j);
  if (bySec[j.sector]) bySec[j.sector].push(j);
  if (j.remote) remoteJobs.push(j);
  companyCounts.set(j.company, (companyCounts.get(j.company) || 0) + 1);
}
const liveEmAll = EMIRATES.filter(([k]) => byEm[k].length);
const liveSecAll = SECTORS.filter(([k]) => bySec[k].length);
const topEmployers = [...companyCounts.entries()]
  .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
  .slice(0, 12);

const u = {
  home: (l) => (l === 'ar' ? '/' : '/en/'),
  em: (l, s) => (l === 'ar' ? `/emirate/${s}` : `/en/emirate/${s}`),
  sec: (l, s) => (l === 'ar' ? `/sector/${s}` : `/en/sector/${s}`),
  remote: (l) => (l === 'ar' ? '/remote' : '/en/remote'),
  job: (l, id) => (l === 'ar' ? `/job/${id}` : `/en/job/${id}`),
};
const POLICY_SLUGS = ['privacy', 'terms', 'about', 'contact'];
const POLICY_NAV = {
  ar: { privacy: 'الخصوصية', terms: 'الشروط', about: 'عن الموقع', contact: 'تواصل معنا' },
  en: { privacy: 'Privacy', terms: 'Terms', about: 'About', contact: 'Contact' },
};
const uPolicy = (lang, slug) => (lang === 'ar' ? `/${slug}` : `/en/${slug}`);

const T = {
  ar: {
    dir: 'rtl', lang: 'ar', site: 'وظائف الإمارات',
    tagline: 'بوابة الوظائف المباشرة من صفحات الشركات الرسمية في الإمارات',
    h1: 'وظائف الإمارات اليوم — تقديم مباشر على مواقع الشركات',
    lede: 'وظائف حقيقية مجمّعة يومياً من صفحات التوظيف الرسمية لجهات العمل في الإمارات السبع والعين. كل إعلان ينقلك مباشرة إلى بوابة الشركة للتقديم المجاني بدون وسطاء.',
    search: 'ابحث بالمسمى الوظيفي، اسم الشركة، أو المدينة (مثال: مهندس، ماريوت، دبي)...',
    all: 'الكل', jobs: 'الوظائف المتاحة', updated: 'آخر تحديث',
    dataRefreshed: 'حدّثنا البيانات', newestPosting: 'أحدث إعلان وصلنا',
    details: 'التفاصيل والتقديم', posted: 'نُشر', checked: 'تحديث', facts: 'ملخص الوظيفة',
    employer: 'جهة التوظيف', where: 'الإمارة / المدينة', sector: 'التخصص', kind: 'نوع الدوام',
    apply: 'قدّم الآن على موقع الشركة', employerSite: 'التقديم مجاني ومباشر 100% على بوابة التوظيف الرسمية للجهة المعلِنة، ولا نجمع أي بيانات شخصية.',
    safetyTitle: 'تنبيه أمان للباحثين عن عمل',
    safetyText: 'لا تدفع أي رسوم مقابل التقديم أو المقابلة أو تأشيرة العمل في الإمارات؛ وفق قانون العمل الإماراتي يتحمل صاحب العمل تكاليف الاستقدام والتأشيرة.',
    descLabel: 'تفاصيل الوظيفة والمهام', quoteLabel: 'تفاصيل الإعلان من جهة التوظيف',
    quoteNote: 'هذا المقتطف مأخوذ من صفحة التوظيف الرسمية للشركة. راجع المتطلبات الكاملة وقدّم مباشرة عبر الرابط أعلاه.',
    back: 'العودة إلى وظائف', moreIn: 'وظائف مشابهة في', emirates: 'الوظائف حسب الإمارة',
    sectors: 'الوظائف حسب التخصص', topEmployers: 'أبرز جهات التوظيف حالياً',
    empty: 'لا توجد وظائف مطابقة لخيارات البحث الحالية', clear: 'إعادة ضبط البحث',
    loadMore: 'عرض المزيد من الوظائف', showing: 'يُعرض', of: 'من أصل',
    allSectors: 'كل التخصصات', allTypes: 'كل أنواع الدوام', onlyRemote: 'عن بُعد فقط', onlySaved: 'المحفوظة',
    saveJob: 'حفظ الوظيفة', savedJob: 'محفوظة ★', verified: 'مراجعة مباشرة',
    remote: 'عن بُعد', remoteTitle: 'وظائف عن بُعد في الإمارات',
    shareWa: 'واتساب', shareTg: 'تيليجرام', shareLi: 'لينكدإن', copyLink: 'نسخ الرابط', copied: '✓ تم النسخ',
    home: 'الرئيسية', langLabel: 'اللغة',
    footer: 'بوابة مستقلة لوظائف الإمارات المباشرة — جزء من شبكة معلوماتي (maelumatii.com).',
    notFound: 'الصفحة غير موجودة',
    navJobs: 'كل الوظائف', navRemote: 'عن بُعد', navDubai: 'وظائف دبي', navAbudhabi: 'وظائف أبوظبي', navTech: 'تقنية', navEng: 'هندسة', navFin: 'مالية',
  },
  en: {
    dir: 'ltr', lang: 'en', site: 'UAE Jobs',
    tagline: 'Direct UAE careers from official employer career portals',
    h1: 'UAE Jobs Today — Direct Apply on Employer Sites',
    lede: 'Verified openings aggregated daily from official employer career portals across all seven emirates and Al Ain. Every listing takes you straight to the company site with zero middlemen.',
    search: 'Search by job title, company, or city (e.g. Engineer, Marriott, Dubai)...',
    all: 'All UAE', jobs: 'Open Positions', updated: 'Updated',
    dataRefreshed: 'Data refreshed', newestPosting: 'Newest posting we have',
    details: 'View & Apply', posted: 'Posted', checked: 'Verified', facts: 'Job Summary',
    employer: 'Employer', where: 'Emirate / City', sector: 'Sector', kind: 'Employment Type',
    apply: 'Apply on Employer Site', employerSite: 'Applications happen directly on the employer’s official portal — free, with no sign-up or data collection here.',
    safetyTitle: 'Job Seeker Safety Notice',
    safetyText: 'Never pay recruitment or visa fees. Under UAE Labour Law, employers are legally responsible for recruitment and work-visa costs.',
    descLabel: 'Role Overview & Responsibilities', quoteLabel: 'Details from Employer Careers Page',
    quoteNote: 'Excerpted directly from the employer’s official posting. Review full requirements and apply via the link above.',
    back: 'Back to jobs in', moreIn: 'Similar Jobs in', emirates: 'Jobs by Emirate',
    sectors: 'Browse by Sector', topEmployers: 'Top Hiring Employers Now',
    empty: 'No matching jobs found for your filters', clear: 'Reset filters',
    loadMore: 'Load more jobs', showing: 'Showing', of: 'of',
    allSectors: 'All Sectors', allTypes: 'All Work Types', onlyRemote: 'Remote Only', onlySaved: 'Saved',
    saveJob: 'Save Job', savedJob: 'Saved ★', verified: 'Editor Verified',
    remote: 'Remote', remoteTitle: 'Remote Jobs in the UAE',
    shareWa: 'WhatsApp', shareTg: 'Telegram', shareLi: 'LinkedIn', copyLink: 'Copy Link', copied: '✓ Copied',
    home: 'Home', langLabel: 'Language',
    footer: 'Independent UAE direct-apply job board — part of the Maelumatii network (maelumatii.com).',
    notFound: 'Page not found',
    navJobs: 'All Jobs', navRemote: 'Remote', navDubai: 'Dubai Jobs', navAbudhabi: 'Abu Dhabi', navTech: 'Tech', navEng: 'Engineering', navFin: 'Finance',
  },
};

const FAQS = {
  ar: [
    ['كيف يتم التقديم على الوظائف في موقع وظائف الإمارات؟', 'كل إعلان وظيفة في الموقع يرتبط مباشرة بصفحة التوظيف الرسمية للشركة أو الجامعة أو الفندق المُعلن. لا تحتاج لإنشاء حساب ولا نطلب منك رفع سيرتك الذاتية هنا — اضغط «قدّم الآن على موقع الشركة» للانتقال مباشرة إلى نموذج التقديم الرسمي.'],
    ['هل التقديم عبر الموقع مجاني بالكامل؟', 'نعم، التصفح والتقديم مجانيان 100%. ووفقاً لقانون العمل الإماراتي (وزارة الموارد البشرية والتوطين MOHRE)، يُحظر تحميل العامل أو المتقدم أي رسوم للتوظيف أو استخراج تأشيرة العمل.'],
    ['كم مرة يتم تحديث الوظائف وإزالة الإعلانات المغلقة؟', 'تُحدَّث بيانات الوظائف من صفحات التوظيف الرسمية للشركات وتُعاد فحصها وإعادة بناء الموقع تلقائياً كل 4 ساعات، بحيث تختفي الوظائف المغلقة وتظهر الشواغر الجديدة أولاً بأول.'],
    ['هل توجد وظائف في دبي وأبوظبي وبقية الإمارات السبع؟', 'نعم، يغطي الموقع الشواغر في دبي، أبوظبي، العين، الشارقة، عجمان، رأس الخيمة، الفجيرة، وأم القيوين، بالإضافة إلى قسم مستقل للوظائف عن بُعد وتصنيف واضح لـ 10 تخصصات مهنية.'],
    ['هل توجد وظائف مخصصة لمواطني دولة الإمارات (التوطين / نافس)؟', 'نعم، العديد من الشركات والجامعات الكبرى تعلن عن شواغر مخصصة لمواطني الدولة ضمن مبادرات التوطين وبرنامج نافس؛ يمكنك البحث بكلمة «مواطني» أو «UAE National» أو «Emirati» في شريط البحث للوصول إليها فوراً.'],
  ],
  en: [
    ['How do I apply for jobs listed on UAE Jobs?', 'Every listing links straight to the employer’s official careers portal (such as Marriott, Air Arabia, universities, and global tech companies in the UAE). There is no account registration here — click "Apply on Employer Site" to submit directly.'],
    ['Is applying through UAE Jobs completely free?', 'Yes, 100% free. Under UAE Labour Law (MOHRE), employers are legally required to cover recruitment and work-visa costs — never pay any agency or individual to apply for a UAE job.'],
    ['How frequently are listings refreshed and closed roles removed?', 'Our pipeline syncs with official employer career portals and rebuilds the site automatically every 4 hours so expired jobs drop off and new openings surface quickly.'],
    ['Which emirates and sectors are covered?', 'We cover Dubai, Abu Dhabi, Al Ain, Sharjah, Ajman, Ras Al Khaimah, Fujairah, and Umm Al Quwain across 10 core sectors including Tech, Engineering, Healthcare, Finance, Sales, Hospitality, Admin, Education, Logistics, and Legal, plus Remote roles.'],
    ['Can I find Emiratisation / UAE National roles here?', 'Yes. Use the instant search bar with keywords like "UAE National" or "Emirati" to filter Nafis and Emiratisation openings from verified UAE employers.'],
  ],
};

// ── Modern Professional Policy Pages (Crisp MSA Arabic & English) ───────────────────────────────
const POLICY = {
  ar: {
    privacy: {
      t: 'سياسة الخصوصية',
      d: 'كيف يحمي موقع وظائف الإمارات خصوصية المستخدمين ويتعامل مع البيانات والإعلانات.',
      body: `<h2>نظرة عامة</h2>
<p>يعمل موقع <strong>وظائف الإمارات</strong> كدليل مباشر للشواغر المنشورة على صفحات التوظيف الرسمية للشركات والمؤسسات في دولة الإمارات العربية المتحدة. عند النقر على زر التقديم، تنتقل مباشرة إلى الموقع الرسمي لجهة التوظيف لإتمام طلبك.</p>
<h2>البيانات التي لا نجمعها</h2>
<p>لا نطلب منك إنشاء حساب أو تسجيل دخول، ولا نجمع أسماء أو أرقام هواتف أو عناوين بريد إلكتروني أو سيراً ذاتية. ميزة «حفظ الوظائف» تعمل محلياً داخل متصفحك فقط عبر <code>localStorage</code> ولا تُرسل إلى أي خادم.</p>
<h2>البيانات التقنية والاستضافة</h2>
<p>يُستضاف الموقع عبر شبكة <strong>Cloudflare Pages</strong> لتوفير السرعة والحماية، وقد تعالج Cloudflare بيانات تقنية اعتيادية مثل عنوان IP ونوع المتصفح لأغراض التوصيل والأمان وفق سياسة خصوصيتها.</p>
<h2>الإعلانات (Google AdSense)</h2>
<p>يعرض الموقع إعلانات عبر Google AdSense (نفس حساب الإعلانات المعتمد لشبكة <code>maelumatii.com</code>). قد تستخدم جوجل وشركاؤها ملفات تعريف الارتباط لعرض إعلانات ملائمة؛ ويمكنك إدارة تفضيلاتك من إعدادات إعلانات جوجل في أي وقت.</p>
<h2>التحليلات (Google Analytics)</h2>
<p>يستخدم الموقع Google Analytics لمعرفة الصفحات التي يفتحها الزائرون. التحليلات <strong>متوقفة افتراضياً</strong>: لا يُحمَّل أي شيء ولا تُرسل أي بيانات إلى Google قبل أن تختار «موافق» في شريط الموافقة.</p>
<ul>
<li>بعد الموافقة يُرسَل حدث عرض صفحة واحد عند فتح كل صفحة، والعنوان المُرسَل هو النطاق والمسار. وإذا وصلت إلى الصفحة عبر رابط يحمل معاملات حملة (<code>utm_source</code> و<code>utm_medium</code> و<code>utm_campaign</code>)، تُرسَل هذه المعاملات الثلاث كما وردت في الرابط، وتُحذف بقية حقول الاستعلام من العنوان. الفلتر يتحقق من صيغة هذه القيم فقط لا من معناها، فلا يعني ذلك أنها لا تستطيع أبداً أن تدل على شخص.</li>
<li>يُحفظ اختيارك في ملف تعريف ارتباط واحد باسم <code>maelumatii-consent</code> على النطاق <code>.maelumatii.com</code>، فيسري على هذا الموقع وعلى بقية النطاقات الفرعية لشبكة maelumatii.com لمدة سنة، مع التخزين المحلي كبديل إذا كان المتصفح يمنع ملفات تعريف الارتباط.</li>
<li>التحليلات للقياس فقط: تخزين الإعلانات وبيانات المستخدم لأغراض التخصيص يظل معطلاً فيها.</li>
<li>للسحب: افتح رابط <strong>«إعدادات التحليلات»</strong> في تذييل الصفحة واختر «لا أوافق»، فيتوقف الوسم فوراً وتُحذف ملفات تعريف الارتباط الخاصة بالتحليلات.</li>
</ul>
<p>لمعرفة كيف تعالج Google هذه البيانات: <a href="https://policies.google.com/privacy" rel="noopener">سياسة خصوصية Google</a>.</p>
<h2>الروابط الخارجية وإزالة الإعلانات</h2>
<p>بمجرد انتقالك إلى موقع جهة التوظيف، تخضع بياناتك لسياسة الخصوصية الخاصة بتلك الجهة. وإذا كنت تمثل جهة توظيف وترغب في تعديل أو إزالة إعلان، راسلنا على <a href="mailto:info@maelumatii.com">info@maelumatii.com</a>.</p>`,
    },
    terms: {
      t: 'شروط الاستخدام',
      d: 'الشروط والأحكام المنظمة لاستخدام بوابة وظائف الإمارات.',
      body: `<h2>طبيعة الخدمة</h2>
<p>يقدّم موقع <strong>وظائف الإمارات</strong> خدمة فهرسة وعرض للوظائف المعلنة على صفحات التوظيف العامة لجهات العمل في دولة الإمارات مع رابط مباشر للتقديم على الموقع الأصلي.</p>
<ul>
<li>لسنا جهة توظيف ولا مكتب استقدام، ولا نتدخل في إجراءات الفرز أو المقابلات أو قرارات التعيين.</li>
<li>يُعد المحتوى المنشور على صفحة التوظيف الرسمية للشركة هو المرجع الأساسي والمعتمد لأي تفاصيل أو شروط.</li>
<li>تُحدَّث الإعلانات آلياً كل 4 ساعات، ومع ذلك قد تُغلق بعض الشواغر لدى جهة التوظيف قبل موعد التحديث التالي مباشرة.</li>
<li>لا يجوز نسخ قاعدة الإعلانات آلياً بغرض إعادة البيع أو الإضرار بتشغيل الموقع.</li>
</ul>
<p>للتبليغ عن إعلان مغلق أو طلب تصحيح أو إزالة، تواصل معنا عبر <a href="mailto:info@maelumatii.com">info@maelumatii.com</a>.</p>`,
    },
    about: {
      t: 'عن موقع وظائف الإمارات',
      d: 'تعرف على آلية عمل بوابة وظائف الإمارات ومصادر الشواغر المباشرة.',
      body: `<h2>رسالتنا</h2>
<p>هدف <strong>وظائف الإمارات</strong> هو اختصار وقت الباحث عن عمل عبر تجميع الشواغر الحقيقية مباشرة من صفحات التوظيف الرسمية للشركات والفنادق والجامعات والمؤسسات داخل الإمارات السبع والعين، بعيداً عن الإعلانات الوهمية والوسطاء.</p>
<ul>
<li>تقديم مباشر ومجاني 100% على بوابة الشركة المعلِنة بدون تسجيل أو نماذج وسيطة.</li>
<li>تغطية شاملة لـ 8 إمارات ومدن و10 قطاعات مهنية، بالإضافة إلى الوظائف عن بُعد.</li>
<li>فحص وإعادة بناء تلقائي كل 4 ساعات لحذف الشواغر المغلقة وإبراز أحدث الفرص.</li>
<li>بوابة مستقلة ضمن شبكة <code>maelumatii.com</code> إلى جانب <a href="https://jobs.maelumatii.com/">وظائف الخليج</a> و<a href="https://www.maelumatii.com/">ذهب الإمارات</a>.</li>
</ul>
<p>للاستفسارات والتصحيحات: <a href="mailto:info@maelumatii.com">info@maelumatii.com</a></p>`,
    },
    contact: {
      t: 'تواصل معنا',
      d: 'قنوات التواصل مع فريق موقع وظائف الإمارات.',
      body: `<h2>التواصل مع فريق الموقع</h2>
<p>نرحب بأي ملاحظات أو بلاغات عن إعلانات مغلقة أو طلبات إزالة من جهات التوظيف عبر البريد الإلكتروني:</p>
<p><strong><a href="mailto:info@maelumatii.com">info@maelumatii.com</a></strong></p>
<p>يرجى إرفاق رابط الوظيفة في رسالتك لتسريع المراجعة والمعالجة.</p>`,
    },
  },
  en: {
    privacy: {
      t: 'Privacy Policy',
      d: 'How UAE Jobs handles data, cookies, and external employer links.',
      body: `<h2>Overview</h2>
<p><strong>UAE Jobs</strong> is a direct-apply directory indexing openings published on official employer career portals across the United Arab Emirates. Clicking apply sends you straight to the employer’s website.</p>
<h2>What We Do Not Collect</h2>
<p>There are no user accounts, logins, or CV uploads on this site. The optional "Save Job" bookmark feature stores IDs strictly in your browser’s <code>localStorage</code> and never transmits personal data to our servers.</p>
<h2>Infrastructure & Advertising</h2>
<p>This site is delivered via <strong>Cloudflare Pages</strong> and monetized via Google AdSense (<code>maelumatii.com</code> publisher account). Google and its partners may use cookies for ad delivery; you can manage ad personalization via Google Ads Settings.</p>
<h2>Analytics (Google Analytics)</h2>
<p>This site uses Google Analytics to see which pages readers open. Analytics is <strong>off by default</strong>: nothing is loaded and nothing is sent to Google until you choose "Agree" in the consent banner.</p>
<ul>
<li>After you agree, each page you open sends one page_view, and the address sent is the domain and path. If you arrived through a link that carries campaign parameters (<code>utm_source</code>, <code>utm_medium</code> and <code>utm_campaign</code>), those three are sent exactly as they appeared in the link, and every other query field is removed from the address. The filter checks only the format of those values, not their meaning, so this does not mean they can never identify a person.</li>
<li>Your choice is stored in one cookie named <code>maelumatii-consent</code> on the <code>.maelumatii.com</code> domain, so it applies to this site and the other maelumatii.com subdomains for one year, with local storage as a fallback when the browser blocks cookies.</li>
<li>Analytics runs for measurement only: advertising storage and ad personalisation stay denied in it.</li>
<li>To withdraw, open the <strong>"Analytics settings"</strong> link in the footer and choose "No thanks": the tag stops immediately and the analytics cookies are deleted.</li>
</ul>
<p>How Google handles that data: <a href="https://policies.google.com/privacy" rel="noopener">Google Privacy Policy</a>.</p>
<h2>External Employer Links & Removals</h2>
<p>Once you open an employer’s career portal, their privacy policy governs your application. Employers wishing to update or remove a listing can email <a href="mailto:info@maelumatii.com">info@maelumatii.com</a>.</p>`,
    },
    terms: {
      t: 'Terms of Use',
      d: 'Terms governing the use of UAE Jobs.',
      body: `<h2>Service Scope</h2>
<p><strong>UAE Jobs</strong> indexes public job openings from verified employer career sites across the UAE and links directly to the original application page.</p>
<ul>
<li>We are neither an employer nor a recruitment agency and play no role in hiring decisions.</li>
<li>The employer’s official posting always takes precedence over any summary displayed here.</li>
<li>Listings refresh automatically every 4 hours; a brief gap may occur if an employer closes a role between rebuilds.</li>
<li>Automated scraping for resale or service disruption is prohibited.</li>
</ul>
<p>Report closed or inaccurate listings at <a href="mailto:info@maelumatii.com">info@maelumatii.com</a>.</p>`,
    },
    about: {
      t: 'About UAE Jobs',
      d: 'How UAE Jobs aggregates direct employer careers across the Emirates.',
      body: `<h2>How It Works</h2>
<p><strong>UAE Jobs</strong> helps job seekers reach genuine opportunities faster by collecting active roles straight from official employer career portals across all seven emirates and Al Ain.</p>
<ul>
<li>100% direct apply on employer sites — no middlemen, no sign-up walls, no recruitment fees.</li>
<li>Organized by 8 emirates/cities, 10 career sectors, and Remote work.</li>
<li>Rebuilt automatically every 4 hours to remove closed vacancies and highlight fresh postings.</li>
<li>Independent UAE portal within the <code>maelumatii.com</code> network alongside <a href="https://jobs.maelumatii.com/">Gulf Jobs</a> and <a href="https://www.maelumatii.com/en/">UAE Gold</a>.</li>
</ul>
<p>Contact us: <a href="mailto:info@maelumatii.com">info@maelumatii.com</a></p>`,
    },
    contact: {
      t: 'Contact Us',
      d: 'Reach the UAE Jobs team for corrections or removal requests.',
      body: `<h2>Get in Touch</h2>
<p>For listing corrections, employer removal requests, or feedback, please email:</p>
<p><strong><a href="mailto:info@maelumatii.com">info@maelumatii.com</a></strong></p>
<p>Including the specific job URL helps us act quickly.</p>`,
    },
  },
};

// ── Executive CSS (Light + Dark Mode, Responsive, Accessible) ───────────────────────────────────
const CSS = `:root{
  --bg:#f5f7f6;--card:#ffffff;--card2:#edf4f1;--ink:#0e221b;--muted:#486058;--line:#d2dfd9;
  --brand:#065f46;--brand2:#047857;--mint:#d1fae5;--accent:#b45309;--accent-bg:#fef3c7;--accent-bd:#f59e0b;
  --shadow:0 6px 24px rgba(6,95,70,.06);--rad:14px;
}
:root[data-theme="dark"]{
  --bg:#0a120f;--card:#111d19;--card2:#172621;--ink:#ecf3f0;--muted:#9ab2a9;--line:#233831;
  --brand:#10b981;--brand2:#34d399;--mint:#10352a;--accent:#fbbf24;--accent-bg:#2d230f;--accent-bd:#d97706;
  --shadow:0 10px 28px rgba(0,0,0,.35);
}
*{box-sizing:border-box}
html,body{margin:0;padding:0;background:var(--bg);color:var(--ink);font-family:'Cairo','Inter',system-ui,-apple-system,sans-serif;line-height:1.62;-webkit-font-smoothing:antialiased}
a{color:var(--brand);text-decoration:none}
a:hover{text-decoration:underline}
.wrap{max-width:1140px;margin:0 auto;padding:0 16px 48px}
.site-hdr{position:sticky;top:0;z-index:90;background:color-mix(in srgb,var(--card) 92%,transparent);backdrop-filter:blur(10px);border-bottom:1px solid var(--line)}
.hdr-in{max-width:1140px;margin:0 auto;padding:10px 16px;display:flex;align-items:center;justify-content:space-between;gap:12px}
.brand{display:flex;align-items:center;gap:10px;color:var(--ink);font-weight:800;font-size:17px;text-decoration:none!important}
.mark{display:grid;place-items:center;width:36px;height:36px;border-radius:10px;background:linear-gradient(135deg,#065f46,#047857 60%,#b45309);color:#fff;font-size:15px;font-weight:800;flex:none}
.brand small{display:block;font-weight:500;font-size:11px;color:var(--muted);line-height:1.2}
.hdr-actions{display:flex;align-items:center;gap:8px}
.pill-btn{display:inline-flex;align-items:center;justify-content:center;gap:5px;min-height:36px;padding:0 12px;border-radius:9px;border:1px solid var(--line);background:var(--card2);color:var(--ink);font:inherit;font-size:13px;font-weight:700;cursor:pointer;text-decoration:none!important}
.pill-btn:hover{border-color:var(--brand);color:var(--brand)}
.nav-bar{background:var(--card2);border-bottom:1px solid var(--line);overflow-x:auto;scrollbar-width:none}
.nav-bar::-webkit-scrollbar{display:none}
.nav-in{max-width:1140px;margin:0 auto;padding:0 12px;display:flex;gap:4px;white-space:nowrap}
.nav-in a{display:inline-flex;align-items:center;padding:10px 13px;font-size:13.5px;font-weight:700;color:var(--muted);border-bottom:2px solid transparent;text-decoration:none!important}
.nav-in a:hover,.nav-in a[aria-current="page"]{color:var(--brand);border-bottom-color:var(--accent-bd)}
.crumbs{font-size:12.5px;color:var(--muted);margin:14px 0 6px;display:flex;flex-wrap:wrap;gap:6px;align-items:center}
.crumbs a{color:var(--muted)}
.hero-box{background:linear-gradient(135deg,var(--card) 0%,var(--card2) 100%);border:1px solid var(--line);border-top:3px solid var(--brand);border-radius:18px;padding:22px 20px;margin:16px 0 18px;box-shadow:var(--shadow)}
.hero-box h1{font-size:clamp(22px,4.5vw,34px);line-height:1.28;margin:0 0 8px;font-weight:800}
.lede{color:var(--muted);font-size:14.5px;margin:0 0 14px;max-width:78ch}
.stats-row{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:16px}
.stat-pill{display:inline-flex;align-items:center;gap:6px;padding:5px 12px;border-radius:20px;background:var(--card);border:1px solid var(--line);font-size:12.5px;font-weight:700;color:var(--muted)}
.stat-pill b{color:var(--brand)}
.search-shell{display:grid;gap:10px}
.search-bar{display:flex;align-items:center;gap:10px;border:2px solid var(--line);border-radius:12px;min-height:50px;padding:0 14px;background:var(--card);transition:border-color .15s}
.search-bar:focus-within{border-color:var(--brand)}
.search-bar input{flex:1;min-width:0;border:0;outline:0;font:inherit;font-size:15px;min-height:46px;background:transparent;color:var(--ink)}
.search-bar button{border:0;background:transparent;font-size:20px;width:36px;height:40px;cursor:pointer;color:var(--muted)}
.filter-row{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.f-sel{padding:8px 12px;border-radius:10px;border:1px solid var(--line);background:var(--card);color:var(--ink);font:inherit;font-size:13px;font-weight:700;min-height:38px;cursor:pointer}
.f-toggle{display:inline-flex;align-items:center;gap:6px;padding:7px 12px;border-radius:10px;border:1px solid var(--line);background:var(--card);color:var(--ink);font:inherit;font-size:13px;font-weight:700;min-height:38px;cursor:pointer}
.f-toggle.on{background:var(--brand);color:#fff;border-color:var(--brand)}
.chips{display:flex;flex-wrap:wrap;gap:7px;margin:12px 0 0;padding:0;list-style:none}
.chips a{display:inline-flex;align-items:center;gap:6px;padding:6px 12px;border-radius:10px;background:var(--card);border:1px solid var(--line);font-size:13px;font-weight:700;color:var(--ink);text-decoration:none!important;transition:border-color .15s}
.chips a:hover{border-color:var(--brand);color:var(--brand)}
.chips a[aria-current="page"]{background:var(--brand);color:#fff;border-color:var(--brand)}
.chips span{font-size:11.5px;opacity:.8;background:color-mix(in srgb,currentColor 12%,transparent);padding:1px 6px;border-radius:12px}
.sec-strip{margin:0 0 18px}
.sec-title{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:0 0 10px}
.sec-title h2{margin:0;font-size:16px;font-weight:800;color:var(--ink)}
.sec-pills{display:flex;flex-wrap:wrap;gap:7px}
.sec-pill{display:inline-flex;align-items:center;gap:6px;padding:6px 11px;border-radius:10px;background:var(--card);border:1px solid var(--line);font-size:12.5px;font-weight:700;color:var(--muted);text-decoration:none!important}
.sec-pill:hover,.sec-pill[aria-current="page"]{border-color:var(--accent-bd);color:var(--ink);background:var(--accent-bg)}
.sec-pill b{color:var(--brand);font-size:11.5px}
.emp-grid{display:flex;flex-wrap:wrap;gap:7px;margin-bottom:18px}
.emp-btn{display:inline-flex;align-items:center;gap:6px;padding:6px 12px;border-radius:9px;background:var(--card);border:1px solid var(--line);color:var(--ink);font:inherit;font-size:12.5px;font-weight:700;cursor:pointer}
.emp-btn:hover{border-color:var(--brand);color:var(--brand)}
.emp-btn span{font-size:11px;color:var(--muted);background:var(--card2);padding:1px 6px;border-radius:8px}
.bar{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin:14px 0 10px}
.bar h2{font-size:18px;margin:0;display:flex;align-items:center;gap:8px}
.bar h2 .cnt{background:var(--mint);color:var(--brand);border-radius:8px;padding:2px 9px;font-size:13px;font-weight:800}
.bar .stamp{color:var(--muted);font-size:12.5px}
.stat-pill .stale{color:#b45309;font-weight:600}
.list{display:grid;gap:10px;margin:0;padding:0;list-style:none}
.jcard{background:var(--card);border:1px solid var(--line);border-radius:var(--rad);padding:14px 16px;display:grid;grid-template-columns:44px minmax(0,1fr) auto;gap:12px;align-items:center;box-shadow:var(--shadow);transition:transform .15s,border-color .15s}
.jcard:hover{transform:translateY(-1px);border-color:var(--brand)}
.jcard.cur{border-inline-start:4px solid var(--accent-bd)}
.av{width:44px;height:44px;border-radius:11px;background:var(--card2);border:1px solid var(--line);color:var(--brand);display:grid;place-items:center;font-weight:800;font-size:14px;flex:none}
.jinfo{min-width:0}
.jtitle{display:block;font-size:16px;font-weight:800;color:var(--ink);line-height:1.35;margin-bottom:2px;text-decoration:none!important}
.jtitle:hover{color:var(--brand)}
.jco{display:block;font-size:13.5px;font-weight:600;color:var(--muted);margin-bottom:6px}
.jmeta{display:flex;flex-wrap:wrap;gap:6px;align-items:center;font-size:12px}
.tag{display:inline-flex;align-items:center;padding:2px 8px;border-radius:7px;background:var(--card2);color:var(--muted);font-weight:700}
.tag.em{background:var(--mint);color:var(--brand)}
.tag.ver{background:var(--accent-bg);color:var(--accent)}
.tag.rem{background:rgba(14,165,233,.14);color:#0284c7}
.jact{display:flex;align-items:center;gap:8px}
.save-btn{width:38px;height:38px;border-radius:10px;border:1px solid var(--line);background:var(--card2);color:var(--muted);font-size:17px;cursor:pointer;display:grid;place-items:center}
.save-btn.saved{background:var(--accent-bg);border-color:var(--accent-bd);color:var(--accent)}
.go-btn{display:inline-flex;align-items:center;padding:8px 13px;border-radius:10px;background:var(--card2);border:1px solid var(--line);color:var(--brand);font-size:12.5px;font-weight:800;white-space:nowrap;text-decoration:none!important}
.go-btn:hover{background:var(--brand);color:#fff;border-color:var(--brand)}
@media(max-width:640px){
  .jcard{grid-template-columns:40px minmax(0,1fr);padding:13px}
  .jact{grid-column:1 / -1;justify-content:space-between;border-top:1px dashed var(--line);padding-top:9px;margin-top:2px}
  .go-btn{flex:1;justify-content:center}
}
.more-wrap{display:flex;flex-direction:column;align-items:center;gap:8px;margin:18px 0}
.more-btn{padding:11px 24px;border-radius:11px;border:1px solid var(--brand);background:var(--brand);color:#fff;font:inherit;font-size:14px;font-weight:800;cursor:pointer}
.more-btn:hover{opacity:.92}
.empty{background:var(--card);border:1px solid var(--line);border-radius:var(--rad);padding:24px;text-align:center;display:grid;gap:10px;justify-items:center}
.empty button{background:var(--brand);color:#fff;border:0;border-radius:10px;padding:10px 18px;font:inherit;font-weight:800;cursor:pointer}
.card{background:var(--card);border:1px solid var(--line);border-radius:var(--rad);padding:18px;margin:18px 0;box-shadow:var(--shadow)}
.card h2{margin:0 0 12px;font-size:18px;font-weight:800;padding-bottom:8px;border-bottom:1px solid var(--line)}
.faq-list{display:grid;gap:8px}
.faq-list details{background:var(--card2);border:1px solid var(--line);border-radius:11px;padding:11px 14px}
.faq-list summary{font-weight:800;font-size:14px;cursor:pointer;color:var(--ink)}
.faq-list p{margin:8px 0 0;font-size:13.5px;color:var(--muted)}
.job-layout{display:grid;gap:22px;margin-top:14px}
@media(min-width:960px){.job-layout{grid-template-columns:minmax(0,1fr) 350px;align-items:start}}
.jmain{min-width:0}
.jhero{background:var(--card);border:1px solid var(--line);border-top:3px solid var(--brand);border-radius:var(--rad);padding:20px;box-shadow:var(--shadow)}
.jhero h1{font-size:clamp(22px,4vw,30px);margin:0 0 8px;line-height:1.3}
.apply-row{display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin:16px 0 10px}
.apply-btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:48px;padding:0 22px;background:var(--brand);color:#fff!important;border-radius:11px;font-weight:800;font-size:15px;text-decoration:none!important}
.apply-btn:hover{opacity:.93}
.apply-btn.wide{width:100%}
.safety-box{background:var(--accent-bg);border:1px solid color-mix(in srgb,var(--accent-bd) 55%,transparent);color:var(--accent);border-radius:11px;padding:11px 14px;font-size:13px;margin:14px 0 0}
.safety-box strong{display:block;margin-bottom:2px}
.desc-card{background:var(--card);border:1px solid var(--line);border-radius:var(--rad);padding:20px;margin-top:16px;box-shadow:var(--shadow)}
.desc-card h2{font-size:17px;margin:0 0 12px;padding-bottom:8px;border-bottom:1px solid var(--line)}
.desc-card p{margin:0 0 12px;font-size:15px;line-height:1.75;color:var(--ink)}
.desc-card p:last-child{margin-bottom:0}
.share-row{display:flex;flex-wrap:wrap;gap:8px;margin-top:14px}
.sh-btn{display:inline-flex;align-items:center;gap:5px;padding:7px 12px;border-radius:9px;border:1px solid var(--line);background:var(--card2);color:var(--ink);font:inherit;font-size:12.5px;font-weight:700;cursor:pointer;text-decoration:none!important}
.sh-btn:hover{border-color:var(--brand);color:var(--brand)}
.jside{display:grid;gap:16px}
@media(min-width:960px){.jside{position:sticky;top:76px}}
.facts-card{background:var(--card);border:1px solid var(--line);border-radius:var(--rad);padding:18px;box-shadow:var(--shadow)}
.facts-card h2{font-size:16px;margin:0 0 12px;padding-bottom:8px;border-bottom:1px solid var(--line)}
.facts-card dl{display:grid;grid-template-columns:auto 1fr;gap:8px 12px;margin:0 0 16px;font-size:13.5px}
.facts-card dt{color:var(--muted)}
.facts-card dd{margin:0;font-weight:700;color:var(--ink);text-align:end}
.rel-list{display:grid;gap:8px;list-style:none;margin:0;padding:0}
.rel-list a{display:block;padding:10px 12px;border-radius:10px;background:var(--card2);border:1px solid var(--line);color:var(--ink);text-decoration:none!important}
.rel-list a:hover{border-color:var(--brand)}
.rel-list strong{display:block;font-size:13.5px;line-height:1.35}
.rel-list span{font-size:12px;color:var(--muted)}
.policy-box{max-width:78ch;background:var(--card);border:1px solid var(--line);border-radius:var(--rad);padding:24px;margin:18px 0;box-shadow:var(--shadow)}
.policy-box h1{margin:0 0 14px;font-size:26px}
.policy-box h2{font-size:17px;margin:20px 0 8px;color:var(--brand)}
.policy-box p,.policy-box li{font-size:15px;line-height:1.8;color:var(--ink)}
.policy-box ul{padding-inline-start:20px}
.note{color:var(--muted);font-size:12.5px;margin:10px 0 0}
.foot{border-top:1px solid var(--line);margin-top:30px;padding-top:18px;color:var(--muted);font-size:12.5px}
.pnav{display:flex;flex-wrap:wrap;gap:14px;margin-bottom:10px}
.pnav a{color:var(--brand);font-weight:700}
.nf{max-width:560px;margin:48px auto;text-align:center;background:var(--card);border:1px solid var(--line);border-radius:var(--rad);padding:28px}`;

// ── Shared Shell ────────────────────────────────────────────────────────────────────────────────
function head(lang, { title, desc, canonical, alternates, jsonld = [], noindex = false, mainCopy = '' }) {
  const t = T[lang];
  return `<!doctype html>
<html lang="${t.lang}" dir="${t.dir}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="build" content="${STAMP}">
<meta name="google-site-verification" content="OtdPPxckbaYczk95WPlDMmXaSAeyShpoUTQnykp74Qc">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${mainCopy || SITE + canonical}">
${mainCopy ? '' : alternates.map(([l, h]) => `<link rel="alternate" hreflang="${l === 'ar' ? 'ar-AE' : 'en-AE'}" href="${SITE}${h}">`).join('\n')}
${mainCopy ? '' : `<link rel="alternate" hreflang="x-default" href="${SITE}${alternates[0][1]}">`}
${noindex || STAGING ? '<meta name="robots" content="noindex,nofollow">' : ''}
<meta property="og:type" content="website">
<meta property="og:site_name" content="${esc(t.site)}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${SITE}${canonical}">
<meta property="og:locale" content="${lang === 'ar' ? 'ar_AE' : 'en_AE'}">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Cairo:wght@500;700;800&family=Inter:wght@500;700;800&display=swap" rel="stylesheet">
<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${ADS}" crossorigin="anonymous"></script>
<script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}window.maelumatiiCampaign=function(){try{var q=new URLSearchParams(location.search);var f=function(k){var v=q.get(k);if(!v)return '';v=v.toLowerCase();if(v.length<1||v.length>64)return '';if(!/^[a-z0-9._~-]+$/.test(v))return '';return v};var s=f('utm_source'),m=f('utm_medium'),c=f('utm_campaign');if(!s||!m||!c)return {};return {campaign_source:s,campaign_medium:m,campaign_name:c}}catch(e){return {}}};window.maelumatiiPageLocation=function(){var b=location.origin+location.pathname,c=window.maelumatiiCampaign();return c.campaign_source?b+'?utm_source='+c.campaign_source+'&utm_medium='+c.campaign_medium+'&utm_campaign='+c.campaign_name:b};gtag('set',{page_location:window.maelumatiiPageLocation()});gtag('consent','default',{ad_storage:'denied',ad_user_data:'denied',ad_personalization:'denied',analytics_storage:'denied'});window.maelumatiiAnalyticsGrant=function(){gtag('consent','update',{ad_storage:'denied',ad_user_data:'denied',ad_personalization:'denied',analytics_storage:'granted'});gtag('js',new Date());gtag('config','G-Q7K73K3F6R',Object.assign({page_location:window.maelumatiiPageLocation()},window.maelumatiiCampaign()));var g=document.createElement('script');g.async=true;g.src='https://www.googletagmanager.com/gtag/js?id=G-Q7K73K3F6R';document.head.appendChild(g);};
(function(){
var K='maelumatii-consent',V='2',ID='G-Q7K73K3F6R';
var L=((document.documentElement.lang||'ar')+'').slice(0,2).toLowerCase();
var T={
ar:{t:'نستخدم Google Analytics على مواقع maelumatii.com. اختيارك هنا يسري على كل مواقع maelumatii.com لمدة سنة، ورابط «إعدادات التحليلات» في التذييل يغيّره أو يسحبه للجميع. لا يُرسل أي شيء قبل موافقتك.',y:'موافق',n:'لا أوافق',link:'إعدادات التحليلات',cur:'اختيارك الحالي: ',none:'لم تختر بعد',g:'موافق',d:'لا أوافق'},
en:{t:'We use Google Analytics across the maelumatii.com sites. Your choice here applies to all of them for a year, and the "Analytics settings" link in the footer changes or withdraws it for all of them. Nothing is sent before you agree.',y:'Agree',n:'No thanks',link:'Analytics settings',cur:'Current choice: ',none:'No choice yet',g:'granted',d:'declined'},
de:{t:'Wir nutzen Google Analytics auf den maelumatii.com-Websites. Ihre Auswahl hier gilt ein Jahr lang für alle diese Websites; über den Link „Analytics-Einstellungen“ in der Fußzeile ändern oder widerrufen Sie sie für alle. Vor Ihrer Zustimmung wird nichts gesendet.',y:'Zustimmen',n:'Ablehnen',link:'Analytics-Einstellungen',cur:'Aktuelle Auswahl: ',none:'Noch keine Auswahl',g:'zugestimmt',d:'abgelehnt'},
es:{t:'Usamos Google Analytics en los sitios de maelumatii.com. Tu elección aquí vale para todos ellos durante un año; el enlace «Ajustes de analíticas» del pie la cambia o la retira para todos. No se envía nada hasta que aceptes.',y:'Aceptar',n:'Rechazar',link:'Ajustes de analíticas',cur:'Elección actual: ',none:'Aún no hay elección',g:'aceptado',d:'rechazado'}
};
var s=T[L]||T.en;
var G='granted'+V;
function cookieVal(){var p=document.cookie.split('; ');for(var i=0;i<p.length;i++){var q=p[i].split('=');if(q[0]===K)return q[1]}return null}
function cookiesWritable(){try{document.cookie='maelumatii-consent-probe=1;path=/;max-age=60;SameSite=Lax';var ok=document.cookie.indexOf('maelumatii-consent-probe=1')!==-1;document.cookie='maelumatii-consent-probe=;path=/;max-age=0;SameSite=Lax';return ok}catch(e){return false}}
var canCookie=cookiesWritable();
/* The choice is versioned. A grant recorded under the earlier one-site notice stored the bare
   value 'granted'; that value is not consent for the wider set of sites, so it is ignored and the
   banner asks again. A refusal stored 'denied' is kept exactly as it was: no banner, tag off.
   Resolution order: when cookies are writable the cookie is the only source of truth, so a missing
   or expired cookie means "no choice" and the banner asks again rather than resurrecting an older
   localStorage answer. localStorage is read only when cookies are blocked. The cookie holds nothing
   but the answer and exists only to remember it, which is the strictly-necessary case ePrivacy
   allows without consent. It covers the analytics tags only; the AdSense tags are not covered. */
function readChoice(){var v;if(canCookie){v=cookieVal()}else{try{v=localStorage.getItem(K)}catch(e){v=null}}return (v===G||v==='denied')?v:null}
function saveChoice(v){try{localStorage.setItem(K,v)}catch(e){}if(canCookie){try{document.cookie=K+'='+v+';domain=.maelumatii.com;path=/;max-age=31536000;SameSite=Lax;Secure'}catch(e){}}}
function clearAnalyticsCookies(){var names=['_ga','_ga_Q7K73K3F6R'],doms=['','domain=.maelumatii.com;','domain='+location.hostname+';'];for(var i=0;i<names.length;i++){for(var j=0;j<doms.length;j++){try{document.cookie=names[i]+'=;expires=Thu, 01 Jan 1970 00:00:00 GMT;path=/;'+doms[j]}catch(e){}}}}
function apply(v){
if(v===G){
window['ga-disable-'+ID]=false;
if(window.google_tag_manager){gtag('consent','update',{ad_storage:'denied',ad_user_data:'denied',ad_personalization:'denied',analytics_storage:'granted'})}
else if(typeof window.maelumatiiAnalyticsGrant==='function'){window.maelumatiiAnalyticsGrant()}
}else{
window['ga-disable-'+ID]=true;
clearAnalyticsCookies();
}
}
var openPanel=null;
function panel(mode){
var cur=readChoice();
var d=document.createElement('div');
d.setAttribute('role','dialog');d.setAttribute('aria-label',s.t);
d.setAttribute('dir',(L==='ar'||L==='ur')?'rtl':'ltr');
d.style.cssText='position:fixed;left:0;right:0;bottom:0;z-index:2147483000;background:#161616;color:#fff;font:14px/1.5 system-ui,-apple-system,Segoe UI,Tahoma,Arial,sans-serif;padding:12px 16px;display:flex;gap:12px;align-items:center;justify-content:center;flex-wrap:wrap;box-shadow:0 -2px 12px rgba(0,0,0,.28)';
var p=document.createElement('span');p.style.cssText='max-width:640px';
p.textContent=s.t+(mode==='settings'?' '+s.cur+(cur===G?s.g:cur==='denied'?s.d:s.none):'');
var bs='min-width:104px;padding:8px 16px;border-radius:8px;border:1px solid #fff;background:transparent;color:#fff;font:inherit;cursor:pointer';
var b1=document.createElement('button');b1.type='button';b1.style.cssText=bs;b1.textContent=s.y;
var b2=document.createElement('button');b2.type='button';b2.style.cssText=bs;b2.textContent=s.n;
b1.onclick=function(){saveChoice(G);d.remove();apply(G);};
b2.onclick=function(){saveChoice('denied');d.remove();apply('denied');};
d.appendChild(p);d.appendChild(b1);d.appendChild(b2);
document.body.appendChild(d);
return d;
}
function addFooterLink(){
var a=document.createElement('a');
a.href='#';a.textContent=s.link;
a.style.cssText='display:inline-block;margin:8px 0;font-size:12px;opacity:.75;text-decoration:underline;cursor:pointer';
a.onclick=function(e){e.preventDefault();if(!document.querySelector('[role=dialog][data-ga-panel]')){var el=panel('settings');if(el)el.setAttribute('data-ga-panel','1');}};
var f=document.querySelector('footer')||document.body;
if(f!==document.body&&f.lastElementChild){f.insertBefore(a,f.lastElementChild)}else{f.appendChild(a)}
}
function start(){
var cur=readChoice();
if(cur)apply(cur);else{var el=panel('banner');if(el)el.setAttribute('data-ga-panel','1')}
addFooterLink();
}
if(document.body)start();else document.addEventListener('DOMContentLoaded',start);
})();</script>
<link rel="stylesheet" href="/style.css">
${jsonld.map((o) => `<script type="application/ld+json">${JSON.stringify(o)}</script>`).join('\n')}
</head>`;
}

function header(lang, alternates, currentPath) {
  const t = T[lang];
  const altOther = alternates.find(([l]) => l !== lang)?.[1] || u.home(lang === 'ar' ? 'en' : 'ar');
  const nav = [
    [u.home(lang), t.navJobs],
    [u.em(lang, 'dubai'), t.navDubai],
    [u.em(lang, 'abu-dhabi'), t.navAbudhabi],
    ...(bySec.tech?.length ? [[u.sec(lang, 'tech'), t.navTech]] : []),
    ...(bySec.engineering?.length ? [[u.sec(lang, 'engineering'), t.navEng]] : []),
    ...(bySec.finance?.length ? [[u.sec(lang, 'finance'), t.navFin]] : []),
    ...(remoteJobs.length ? [[u.remote(lang), t.navRemote]] : []),
  ];
  return `<header class="site-hdr">
  <div class="hdr-in">
    <a class="brand" href="${u.home(lang)}"><span class="mark" aria-hidden="true">AE</span><span>${esc(t.site)}<small>${esc(t.tagline)}</small></span></a>
    <div class="hdr-actions">
      <button type="button" class="pill-btn" id="theme-btn" aria-label="Toggle theme">🌙</button>
      <a class="pill-btn" href="${altOther}">${lang === 'ar' ? 'English' : 'العربية'}</a>
    </div>
  </div>
  <nav class="nav-bar" aria-label="Main navigation">
    <div class="nav-in">${nav.map(([href, lbl]) => `<a href="${href}"${href === currentPath ? ' aria-current="page"' : ''}>${esc(lbl)}</a>`).join('')}</div>
  </nav>
</header>
<main class="wrap">`;
}

const THEME_JS = `<script>(function(){var r=document.documentElement,s=localStorage.getItem('uaejobs_theme');if(s==='dark'||s==='light')r.setAttribute('data-theme',s);var b=document.getElementById('theme-btn');function sync(){if(b)b.textContent=r.getAttribute('data-theme')==='dark'?'☀️':'🌙';}sync();if(b)b.addEventListener('click',function(){var n=r.getAttribute('data-theme')==='dark'?'light':'dark';r.setAttribute('data-theme',n);localStorage.setItem('uaejobs_theme',n);sync();});})();</script>`;

function footer(lang) {
  const t = T[lang];
  return `<footer class="foot">
  <nav class="pnav">
    ${POLICY_SLUGS.map((sl) => `<a href="${uPolicy(lang, sl)}">${esc(POLICY_NAV[lang][sl])}</a>`).join('')}
    <a href="https://www.maelumatii.com/${lang === 'en' ? 'en/' : ''}">${lang === 'ar' ? 'أسعار الذهب في الإمارات' : 'UAE Gold Prices'}</a>
    <a href="https://jobs.maelumatii.com/${lang === 'en' ? 'en/' : ''}">${lang === 'ar' ? 'وظائف الخليج' : 'Gulf Jobs'}</a>
    <a href="https://tools.maelumatii.com/${lang === 'en' ? 'en/' : ''}calc/end-of-service-uae/">${lang === 'ar' ? 'حاسبة نهاية الخدمة بالإمارات' : 'UAE Gratuity Calculator'}</a>
  </nav>
  <p>${esc(t.footer)}</p>
</footer>
</main>
${THEME_JS}`;
}

function cardHtml(lang, j) {
  const t = T[lang];
  const em = EM[j.emirate];
  const sec = SEC[j.sector] || SEC.admin;
  const title = lang === 'ar' && j.arTitle ? j.arTitle : j.title;
  const tl = TYPES[j.type] ? (lang === 'ar' ? TYPES[j.type][1] : TYPES[j.type][2]) : '';
  const dateTxt = j.posted ? `${t.posted} ${j.posted}` : `${t.checked} ${j.checked || updated}`;
  return `<li class="jcard${j.curated ? ' cur' : ''}" data-id="${esc(j.id)}">
  <div class="av" aria-hidden="true">${esc(companyInitials(j.company))}</div>
  <div class="jinfo">
    <a class="jtitle" href="${u.job(lang, j.id)}">${esc(title)}</a>
    <span class="jco">${esc(j.company)}</span>
    <div class="jmeta">
      ${j.curated ? `<span class="tag ver">★ ${esc(t.verified)}</span>` : ''}
      <span class="tag em">${esc(lang === 'ar' ? em.ar : em.en)}</span>
      <span class="tag">${esc(lang === 'ar' ? sec.ar : sec.en)}</span>
      ${tl ? `<span class="tag">${esc(tl)}</span>` : ''}
      ${j.remote ? `<span class="tag rem">${esc(t.remote)}</span>` : ''}
      <span class="tag">${esc(dateTxt)}</span>
    </div>
  </div>
  <div class="jact">
    <button type="button" class="save-btn" data-save="${esc(j.id)}" aria-label="${esc(t.saveJob)}" title="${esc(t.saveJob)}">☆</button>
    <a class="go-btn" href="${u.job(lang, j.id)}">${esc(t.details)} ›</a>
  </div>
</li>`;
}

function emirateChips(lang, current) {
  const t = T[lang];
  const items = liveEmAll.map(([slug]) => {
    const em = EM[slug];
    return `<li><a href="${u.em(lang, slug)}"${current === slug ? ' aria-current="page"' : ''}>${esc(lang === 'ar' ? em.ar : em.en)}<span>${byEm[slug].length}</span></a></li>`;
  }).join('');
  return `<ul class="chips"><li><a href="${u.home(lang)}"${current === 'all' ? ' aria-current="page"' : ''}>${esc(t.all)}<span>${allJobs.length}</span></a></li>${items}</ul>`;
}

function sectorStrip(lang, currentSec = '') {
  const t = T[lang];
  return `<section class="sec-strip">
  <div class="sec-title"><h2>${esc(t.sectors)}</h2></div>
  <div class="sec-pills">
    ${liveSecAll.map(([slug]) => `<a class="sec-pill" href="${u.sec(lang, slug)}"${currentSec === slug ? ' aria-current="page"' : ''}>${esc(lang === 'ar' ? SEC[slug].ar : SEC[slug].en)} <b>${bySec[slug].length}</b></a>`).join('')}
    ${remoteJobs.length ? `<a class="sec-pill" href="${u.remote(lang)}"${currentSec === 'remote' ? ' aria-current="page"' : ''}>${esc(t.remote)} <b>${remoteJobs.length}</b></a>` : ''}
  </div>
</section>`;
}

// ── Listing Pages (Home, Emirate, Sector, Remote) ───────────────────────────────────────────────
function listPage(lang, { title, desc, canonical, alternates, heading, lede, currentEm = '', currentSec = '', items, crumbs = [], showFaq = false, isHome = false }) {
  const t = T[lang];
  const jsonld = [
    ...(isHome ? [{
      '@context': 'https://schema.org', '@type': 'WebSite',
      name: t.site, alternateName: ['وظائف الإمارات', 'UAE Jobs'],
      url: SITE + u.home(lang), inLanguage: lang === 'ar' ? 'ar-AE' : 'en-AE',
      potentialAction: {
        '@type': 'SearchAction',
        target: `${SITE}${u.home(lang)}?q={search_term_string}`,
        'query-input': 'required name=search_term_string',
      },
    }] : []),
    {
      '@context': 'https://schema.org', '@type': 'ItemList', name: heading, numberOfItems: items.length,
      itemListElement: items.slice(0, 30).map((j, i) => ({
        '@type': 'ListItem', position: i + 1, url: SITE + u.job(lang, j.id),
        name: lang === 'ar' && j.arTitle ? j.arTitle : j.title,
      })),
    },
    ...(crumbs.length > 1 ? [{
      '@context': 'https://schema.org', '@type': 'BreadcrumbList',
      itemListElement: crumbs.map(([n, p], i) => ({ '@type': 'ListItem', position: i + 1, name: n, item: SITE + p })),
    }] : []),
    ...(showFaq ? [{
      '@context': 'https://schema.org', '@type': 'FAQPage',
      mainEntity: FAQS[lang].map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })),
    }] : []),
  ];

  // Compact client index: [id, title, company, emirateLabel, postedOrChecked, typeLabel, sectorSlug, sectorLabel, remote?1:0, curated?1:0, initials]
  const idx = JSON.stringify(items.map((j) => [
    j.id,
    lang === 'ar' && j.arTitle ? j.arTitle : j.title,
    j.company,
    lang === 'ar' ? EM[j.emirate].ar : EM[j.emirate].en,
    j.posted || j.checked || updated,
    TYPES[j.type] ? (lang === 'ar' ? TYPES[j.type][1] : TYPES[j.type][2]) : '',
    j.sector,
    lang === 'ar' ? (SEC[j.sector] || SEC.admin).ar : (SEC[j.sector] || SEC.admin).en,
    j.remote ? 1 : 0,
    j.curated ? 1 : 0,
    companyInitials(j.company),
  ]));

  const pageEmployers = (() => {
    const m = new Map();
    for (const j of items) m.set(j.company, (m.get(j.company) || 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10);
  })();

  const sectorOptions = [...new Set(items.map((j) => j.sector))]
    .map((s) => `<option value="${s}">${esc(lang === 'ar' ? (SEC[s] || SEC.admin).ar : (SEC[s] || SEC.admin).en)}</option>`).join('');
  const typeOptions = [...new Set(items.map((j) => TYPES[j.type] ? (lang === 'ar' ? TYPES[j.type][1] : TYPES[j.type][2]) : '').filter(Boolean))]
    .map((lbl) => `<option value="${esc(lbl)}">${esc(lbl)}</option>`).join('');

  return `${head(lang, { title, desc, canonical, alternates, jsonld })}
<body>
${header(lang, alternates, canonical)}
${crumbs.length > 1 ? `<nav class="crumbs" aria-label="Breadcrumb">${crumbs.map(([n, p], i) => i === crumbs.length - 1 ? `<span>${esc(n)}</span>` : `<a href="${p}">${esc(n)}</a><span>›</span>`).join('')}</nav>` : ''}

<section class="hero-box">
  <h1>${esc(heading)}</h1>
  <p class="lede">${esc(lede || t.lede)}</p>
  <div class="stats-row">
    <span class="stat-pill"><b>${items.length}</b> ${esc(t.jobs)}</span>
    <span class="stat-pill"><b>${liveEmAll.length}</b> ${lang === 'ar' ? 'إمارات ومدن' : 'Emirates & Cities'}</span>
    <span class="stat-pill"><b>100%</b> ${lang === 'ar' ? 'تقديم مباشر على موقع الشركة' : 'Direct Employer Apply'}</span>
    <span class="stat-pill">${esc(t.dataRefreshed)}: <b>${esc(dataRefreshed)}</b>${staleAge !== null ? ` <span class="stale">· ${esc(staleNote(lang))}</span>` : ''}</span>
    <span class="stat-pill">${esc(t.newestPosting)}: <b>${esc(updated)}</b></span>
  </div>
  <div class="search-shell">
    <label class="search-bar">
      <span aria-hidden="true">🔍</span>
      <input type="search" id="q" placeholder="${esc(t.search)}" aria-label="${esc(t.search)}" autocomplete="off">
      <button type="button" id="clear" hidden aria-label="${esc(t.clear)}">×</button>
    </label>
    <div class="filter-row">
      ${!currentSec ? `<select id="f-sec" class="f-sel" aria-label="${esc(t.sector)}"><option value="">${esc(t.allSectors)}</option>${sectorOptions}</select>` : ''}
      <select id="f-type" class="f-sel" aria-label="${esc(t.kind)}"><option value="">${esc(t.allTypes)}</option>${typeOptions}</select>
      <button type="button" id="f-rem" class="f-toggle">${esc(t.onlyRemote)}</button>
      <button type="button" id="f-saved" class="f-toggle">★ ${esc(t.onlySaved)} (<span id="saved-cnt">0</span>)</button>
    </div>
  </div>
  ${emirateChips(lang, currentEm)}
</section>

${sectorStrip(lang, currentSec)}

${pageEmployers.length >= 3 ? `<section class="sec-strip">
  <div class="sec-title"><h2>${esc(t.topEmployers)}</h2></div>
  <div class="emp-grid">${pageEmployers.map(([co, n]) => `<button type="button" class="emp-btn" data-emp="${esc(co)}">${esc(co)}<span>${n}</span></button>`).join('')}</div>
</section>` : ''}

<div class="bar">
  <h2>${esc(t.jobs)} <span class="cnt" id="count">${items.length}</span></h2>
  <span class="stamp" id="showing-meta">${esc(t.showing)} ${Math.min(30, items.length)} ${esc(t.of)} ${items.length}</span>
</div>

<ul class="list" id="list">
${items.slice(0, 30).map((j) => cardHtml(lang, j)).join('\n')}
</ul>

<div class="more-wrap" id="more-wrap"${items.length <= 30 ? ' hidden' : ''}>
  <button type="button" class="more-btn" id="more-btn">${esc(t.loadMore)} (+30)</button>
</div>

<div class="empty" id="empty" hidden>
  <strong>${esc(t.empty)}</strong>
  <button type="button" id="reset">${esc(t.clear)}</button>
</div>

${showFaq ? `<section class="card">
  <h2>${lang === 'ar' ? 'الأسئلة الشائعة حول التوظيف في الإمارات' : 'Frequently Asked Questions — Jobs in the UAE'}</h2>
  <div class="faq-list">${FAQS[lang].map(([q, a], i) => `<details${i === 0 ? ' open' : ''}><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('')}</div>
</section>` : ''}

<script>
(function(){
  var data=${idx};
  var q=document.getElementById('q'),fSec=document.getElementById('f-sec'),fType=document.getElementById('f-type'),fRem=document.getElementById('f-rem'),fSaved=document.getElementById('f-saved');
  var list=document.getElementById('list'),count=document.getElementById('count'),showing=document.getElementById('showing-meta'),empty=document.getElementById('empty'),clear=document.getElementById('clear'),reset=document.getElementById('reset');
  var moreWrap=document.getElementById('more-wrap'),moreBtn=document.getElementById('more-btn'),savedCnt=document.getElementById('saved-cnt');
  var base=${JSON.stringify(lang === 'ar' ? '/job/' : '/en/job/')},details=${JSON.stringify(t.details)},posted=${JSON.stringify(t.posted)},verified=${JSON.stringify(t.verified)},remTxt=${JSON.stringify(t.remote)},showTxt=${JSON.stringify(t.showing)},ofTxt=${JSON.stringify(t.of)},saveLbl=${JSON.stringify(t.saveJob)};
  var limit=30,onlyRem=false,onlySaved=false,filtered=data;

  function getSaved(){try{return new Set(JSON.parse(localStorage.getItem('uaejobs_saved')||'[]'));}catch(e){return new Set();}}
  function setSaved(s){try{localStorage.setItem('uaejobs_saved',JSON.stringify([...s]));}catch(e){}if(savedCnt)savedCnt.textContent=s.size;}
  var saved=getSaved();setSaved(saved);

  function esc(s){return String(s).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c];});}
  function norm(s){return String(s).toLowerCase().replace(/[أإآ]/g,'ا').replace(/ى/g,'ي').replace(/ة/g,'ه');}

  function render(){
    var slice=filtered.slice(0,limit);
    list.innerHTML=slice.map(function(r){
      var isS=saved.has(r[0]);
      return '<li class="jcard'+(r[9]?' cur':'')+'">'
        +'<div class="av" aria-hidden="true">'+esc(r[10])+'</div>'
        +'<div class="jinfo"><a class="jtitle" href="'+base+encodeURIComponent(r[0])+'">'+esc(r[1])+'</a>'
        +'<span class="jco">'+esc(r[2])+'</span>'
        +'<div class="jmeta">'
        +(r[9]?'<span class="tag ver">★ '+esc(verified)+'</span>':'')
        +'<span class="tag em">'+esc(r[3])+'</span>'
        +'<span class="tag">'+esc(r[7])+'</span>'
        +(r[5]?'<span class="tag">'+esc(r[5])+'</span>':'')
        +(r[8]?'<span class="tag rem">'+esc(remTxt)+'</span>':'')
        +'<span class="tag">'+esc(posted)+' '+esc(r[4])+'</span>'
        +'</div></div>'
        +'<div class="jact">'
        +'<button type="button" class="save-btn'+(isS?' saved':'')+'" data-save="'+esc(r[0])+'" aria-label="'+esc(saveLbl)+'">'+(isS?'★':'☆')+'</button>'
        +'<a class="go-btn" href="'+base+encodeURIComponent(r[0])+'">'+esc(details)+' ›</a>'
        +'</div></li>';
    }).join('');
    count.textContent=filtered.length;
    showing.textContent=showTxt+' '+slice.length+' '+ofTxt+' '+filtered.length;
    empty.hidden=filtered.length>0;
    list.hidden=filtered.length===0;
    moreWrap.hidden=slice.length>=filtered.length;
    clear.hidden=!q.value;
  }

  function apply(){
    limit=30;
    var v=norm(q.value.trim()),sec=fSec?fSec.value:'',tp=fType?fType.value:'';
    filtered=data.filter(function(r){
      if(sec&&r[6]!==sec)return false;
      if(tp&&r[5]!==tp)return false;
      if(onlyRem&&!r[8])return false;
      if(onlySaved&&!saved.has(r[0]))return false;
      if(v&&norm(r[1]+' '+r[2]+' '+r[3]+' '+r[7]).indexOf(v)<0)return false;
      return true;
    });
    render();
  }

  list.addEventListener('click',function(e){
    var btn=e.target.closest('[data-save]');
    if(!btn)return;
    var id=btn.getAttribute('data-save');
    if(saved.has(id))saved.delete(id);else saved.add(id);
    setSaved(saved);
    if(onlySaved)apply();else{btn.classList.toggle('saved',saved.has(id));btn.textContent=saved.has(id)?'★':'☆';}
  });
  document.querySelectorAll('[data-emp]').forEach(function(b){
    b.addEventListener('click',function(){q.value=b.getAttribute('data-emp');apply();q.scrollIntoView({behavior:'smooth',block:'center'});});
  });
  q.addEventListener('input',apply);
  if(fSec)fSec.addEventListener('change',apply);
  if(fType)fType.addEventListener('change',apply);
  if(fRem)fRem.addEventListener('click',function(){onlyRem=!onlyRem;fRem.classList.toggle('on',onlyRem);apply();});
  if(fSaved)fSaved.addEventListener('click',function(){onlySaved=!onlySaved;fSaved.classList.toggle('on',onlySaved);apply();});
  if(moreBtn)moreBtn.addEventListener('click',function(){limit+=30;render();});
  function doReset(){q.value='';if(fSec)fSec.value='';if(fType)fType.value='';onlyRem=false;onlySaved=false;if(fRem)fRem.classList.remove('on');if(fSaved)fSaved.classList.remove('on');apply();}
  clear.addEventListener('click',function(){q.value='';apply();q.focus();});
  reset.addEventListener('click',doReset);

  // Support ?q= query string & sync initial save buttons
  var params=new URLSearchParams(location.search);
  if(params.get('q')){q.value=params.get('q');apply();}
  else{
    list.querySelectorAll('[data-save]').forEach(function(btn){
      var id=btn.getAttribute('data-save');
      if(saved.has(id)){btn.classList.add('saved');btn.textContent='★';}
    });
  }
})();
</script>
${footer(lang)}
</body>
</html>`;
}

// ── Job Detail Page (Full JobPosting JSON-LD + Rich Description + Share + Save) ─────────────────
function jobPage(lang, j) {
  const t = T[lang];
  const em = EM[j.emirate];
  const sec = SEC[j.sector] || SEC.admin;
  const title = lang === 'ar' && j.arTitle ? j.arTitle : j.title;
  const canonical = u.job(lang, j.id);
  const alts = [['ar', u.job('ar', j.id)], ['en', u.job('en', j.id)]];
  const typeEn = TYPES[j.type] ? TYPES[j.type][0] : 'FULL_TIME';
  const typeLabel = TYPES[j.type] ? (lang === 'ar' ? TYPES[j.type][1] : TYPES[j.type][2]) : (lang === 'ar' ? 'دوام كامل' : 'Full-time');
  const ownDesc = lang === 'ar' ? (j.descAr || j.desc) : (j.descEn || j.desc);
  const visibleParas = (j.curated ? ownDesc : j.desc.slice(0, 8)).filter(Boolean);
  const descHtml = visibleParas.map((p) => `<p>${esc(p)}</p>`).join('');
  const schemaDesc = descHtml || `<p>${esc(`${title} — ${j.company} (${em.en}, UAE)`)}</p>`;
  // Every pipeline ad has its main copy on jobs.maelumatii.com, with the full text. This page stays for
  // readers and names that copy as canonical; only the roles written here (curated) are ours to mark up,
  // and only when the employer states a posting date. No validThrough: none of them states a closing date.
  const mainCopy = j.curated ? '' : `${MAIN_JOBS}/jobs/${j.id}`;
  const postDate = j.curated ? j.datePosted : '';

  const posting = postDate ? {
    '@context': 'https://schema.org',
    '@type': 'JobPosting',
    title: j.title,
    description: schemaDesc,
    datePosted: postDate,
    hiringOrganization: {
      '@type': 'Organization',
      name: j.company,
    },
    jobLocation: {
      '@type': 'Place',
      address: {
        '@type': 'PostalAddress',
        addressLocality: em.en,
        addressRegion: em.en,
        addressCountry: 'AE',
      },
    },
    employmentType: typeEn,
    identifier: { '@type': 'PropertyValue', name: j.company, value: j.id },
    directApply: false,
    url: SITE + canonical,
  } : null;

  const crumbs = {
    '@context': 'https://schema.org', '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: t.home, item: SITE + u.home(lang) },
      { '@type': 'ListItem', position: 2, name: lang === 'ar' ? em.ar : em.en, item: SITE + u.em(lang, j.emirate) },
      { '@type': 'ListItem', position: 3, name: title, item: SITE + canonical },
    ],
  };

  const related = [
    ...byEm[j.emirate].filter((x) => x.id !== j.id && x.sector === j.sector),
    ...byEm[j.emirate].filter((x) => x.id !== j.id && x.sector !== j.sector),
  ].slice(0, 6);

  const fullUrl = SITE + canonical;
  const shareTxt = encodeURIComponent(`${title} — ${j.company} (${lang === 'ar' ? em.ar : em.en})`);
  const shareUrl = encodeURIComponent(fullUrl);
  const metaDesc = `${title} — ${j.company} (${lang === 'ar' ? em.ar : em.en}). ${String(visibleParas[0] || '').slice(0, 115)}`.slice(0, 158);

  return `${head(lang, { title: `${title} — ${j.company} | ${t.site}`, desc: metaDesc, canonical, alternates: alts, jsonld: [posting, crumbs].filter(Boolean), mainCopy })}
<body>
${header(lang, alts, canonical)}
<nav class="crumbs" aria-label="Breadcrumb">
  <a href="${u.home(lang)}">${esc(t.home)}</a><span>›</span>
  <a href="${u.em(lang, j.emirate)}">${esc(lang === 'ar' ? em.ar : em.en)}</a><span>›</span>
  <a href="${u.sec(lang, j.sector)}">${esc(lang === 'ar' ? sec.ar : sec.en)}</a><span>›</span>
  <span>${esc(title)}</span>
</nav>

<article class="job-layout">
  <div class="jmain">
    <section class="jhero">
      <h1>${esc(title)}</h1>
      <div class="jmeta" style="margin:8px 0 4px">
        ${j.curated ? `<span class="tag ver">★ ${esc(t.verified)}</span>` : ''}
        <span class="tag em">${esc(j.company)}</span>
        <span class="tag">${esc(lang === 'ar' ? em.ar : em.en)}</span>
        <span class="tag">${esc(lang === 'ar' ? sec.ar : sec.en)}</span>
        <span class="tag">${esc(typeLabel)}</span>
        ${j.remote ? `<span class="tag rem">${esc(t.remote)}</span>` : ''}
        <span class="tag">${j.posted ? `${esc(t.posted)} ${esc(j.posted)}` : `${esc(t.checked)} ${esc(j.checked || updated)}`}</span>
      </div>
      <div class="apply-row">
        <a class="apply-btn" href="${esc(j.applyUrl)}" target="_blank" rel="nofollow noopener">${esc(t.apply)} ↗</a>
        <button type="button" class="pill-btn" id="job-save" data-id="${esc(j.id)}">☆ ${esc(t.saveJob)}</button>
      </div>
      <p class="note">${esc(t.employerSite)}</p>
      <div class="share-row">
        <a class="sh-btn" href="https://wa.me/?text=${shareTxt}%20${shareUrl}" target="_blank" rel="noopener">💬 ${esc(t.shareWa)}</a>
        <a class="sh-btn" href="https://t.me/share/url?url=${shareUrl}&text=${shareTxt}" target="_blank" rel="noopener">✈️ ${esc(t.shareTg)}</a>
        <a class="sh-btn" href="https://www.linkedin.com/sharing/share-offsite/?url=${shareUrl}" target="_blank" rel="noopener">in ${esc(t.shareLi)}</a>
        <button type="button" class="sh-btn" id="copy-job">📋 ${esc(t.copyLink)}</button>
      </div>
      <div class="safety-box"><strong>${esc(t.safetyTitle)}</strong>${esc(t.safetyText)}</div>
    </section>

    <section class="desc-card">
      <h2>${esc(j.curated ? t.descLabel : t.quoteLabel)}</h2>
      ${descHtml}
      ${j.curated ? '' : `<p class="note">${esc(t.quoteNote)}</p>`}
    </section>
    <p style="margin-top:14px"><a href="${u.em(lang, j.emirate)}">← ${esc(t.back)} ${esc(lang === 'ar' ? em.ar : em.en)}</a></p>
  </div>

  <aside class="jside">
    <div class="facts-card">
      <h2>${esc(t.facts)}</h2>
      <dl>
        <dt>${esc(t.employer)}</dt><dd>${esc(j.company)}</dd>
        <dt>${esc(t.where)}</dt><dd><a href="${u.em(lang, j.emirate)}">${esc(lang === 'ar' ? em.ar : em.en)}</a></dd>
        <dt>${esc(t.sector)}</dt><dd><a href="${u.sec(lang, j.sector)}">${esc(lang === 'ar' ? sec.ar : sec.en)}</a></dd>
        <dt>${esc(t.kind)}</dt><dd>${esc(typeLabel)}</dd>
        <dt>${j.posted ? esc(t.posted) : esc(t.checked)}</dt><dd>${j.posted ? esc(j.posted) : esc(j.checked || updated)}</dd>
      </dl>
      <a class="apply-btn wide" href="${esc(j.applyUrl)}" target="_blank" rel="nofollow noopener">${esc(t.apply)} ↗</a>
    </div>
    ${related.length ? `<div class="facts-card">
      <h2>${esc(t.moreIn)} ${esc(lang === 'ar' ? em.ar : em.en)}</h2>
      <ul class="rel-list">${related.map((x) => `<li><a href="${u.job(lang, x.id)}"><strong>${esc(lang === 'ar' && x.arTitle ? x.arTitle : x.title)}</strong><span>${esc(x.company)}</span></a></li>`).join('')}</ul>
    </div>` : ''}
  </aside>
</article>

<script>
(function(){
  var sb=document.getElementById('job-save');
  if(sb){
    var id=sb.getAttribute('data-id');
    function getS(){try{return new Set(JSON.parse(localStorage.getItem('uaejobs_saved')||'[]'));}catch(e){return new Set();}}
    function sync(){var s=getS();sb.textContent=s.has(id)?${JSON.stringify('★ ' + t.savedJob)}:${JSON.stringify('☆ ' + t.saveJob)};}
    sync();
    sb.addEventListener('click',function(){var s=getS();if(s.has(id))s.delete(id);else s.add(id);try{localStorage.setItem('uaejobs_saved',JSON.stringify([...s]));}catch(e){}sync();});
  }
  var cb=document.getElementById('copy-job');
  if(cb)cb.addEventListener('click',function(){if(navigator.clipboard){navigator.clipboard.writeText(location.href).then(function(){var old=cb.textContent;cb.textContent=${JSON.stringify(t.copied)};setTimeout(function(){cb.textContent=old;},2000);});}});
})();
</script>
${footer(lang)}
</body>
</html>`;
}

function policyPage(lang, slug) {
  const t = T[lang];
  const pg = POLICY[lang][slug];
  const canonical = uPolicy(lang, slug);
  const alts = [['ar', uPolicy('ar', slug)], ['en', uPolicy('en', slug)]];
  const crumbs = {
    '@context': 'https://schema.org', '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: t.home, item: SITE + u.home(lang) },
      { '@type': 'ListItem', position: 2, name: pg.t, item: SITE + canonical },
    ],
  };
  return `${head(lang, { title: `${pg.t} | ${t.site}`, desc: pg.d, canonical, alternates: alts, jsonld: [crumbs] })}
<body>
${header(lang, alts, canonical)}
<article class="policy-box">
  <h1>${esc(pg.t)}</h1>
  ${pg.body}
  <p style="margin-top:18px"><a href="${u.home(lang)}">← ${esc(t.home)}</a></p>
</article>
${footer(lang)}
</body>
</html>`;
}

// ── Emit Complete Static Site ───────────────────────────────────────────────────────────────────
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, 'style.css'), CSS);
const write = (rel, html) => {
  const f = path.join(OUT, rel);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, html);
};

const urls = [];
for (const lang of ['ar', 'en']) {
  const t = T[lang];
  write(lang === 'ar' ? 'index.html' : 'en/index.html', listPage(lang, {
    title: `${t.h1} | ${t.site}`,
    desc: t.lede,
    canonical: u.home(lang),
    alternates: [['ar', '/'], ['en', '/en/']],
    heading: t.h1,
    currentEm: 'all',
    items: allJobs,
    showFaq: true,
    isHome: true,
  }));
  urls.push([u.home(lang), updated]);

  for (const [slug] of liveEmAll) {
    const em = EM[slug];
    const emName = lang === 'ar' ? em.ar : em.en;
    const can = u.em(lang, slug);
    write(lang === 'ar' ? `emirate/${slug}.html` : `en/emirate/${slug}.html`, listPage(lang, {
      title: lang === 'ar' ? `وظائف ${emName} اليوم (${byEm[slug].length} وظيفة مباشرة) | ${t.site}` : `Jobs in ${emName}, UAE (${byEm[slug].length} Direct Openings) | ${t.site}`,
      desc: lang === 'ar' ? `تصفح ${byEm[slug].length} وظيفة شاغرة في ${emName} من صفحات التوظيف الرسمية للشركات مع تقديم مباشر ومجاني وتحديث كل 4 ساعات.` : `Browse ${byEm[slug].length} verified direct-apply jobs in ${emName}, UAE from official employer career portals, refreshed every 4 hours.`,
      canonical: can,
      alternates: [['ar', u.em('ar', slug)], ['en', u.em('en', slug)]],
      heading: lang === 'ar' ? `وظائف ${emName} اليوم` : `Jobs in ${emName}, UAE`,
      lede: lang === 'ar' ? `أحدث الشواغر المباشرة في ${emName} من بوابات التوظيف الرسمية للشركات، مصنفة حسب التخصص ونوع الدوام.` : `Latest direct-apply vacancies in ${emName} from verified company career sites, filterable by sector and work type.`,
      currentEm: slug,
      items: byEm[slug],
      crumbs: [[t.home, u.home(lang)], [emName, can]],
      showFaq: true,
    }));
    urls.push([can, updated]);
  }

  for (const [slug] of liveSecAll) {
    const sec = SEC[slug];
    const secName = lang === 'ar' ? sec.ar : sec.en;
    const can = u.sec(lang, slug);
    write(lang === 'ar' ? `sector/${slug}.html` : `en/sector/${slug}.html`, listPage(lang, {
      title: lang === 'ar' ? `وظائف ${secName} في الإمارات (${bySec[slug].length} وظيفة) | ${t.site}` : `${secName} Jobs in the UAE (${bySec[slug].length} Openings) | ${t.site}`,
      desc: lang === 'ar' ? `أحدث ${bySec[slug].length} وظيفة في قطاع ${secName} بدبي وأبوظبي والإمارات من مواقع الشركات الرسمية مباشرة.` : `Explore ${bySec[slug].length} direct-apply ${secName} jobs across Dubai, Abu Dhabi and the UAE from official company portals.`,
      canonical: can,
      alternates: [['ar', u.sec('ar', slug)], ['en', u.sec('en', slug)]],
      heading: lang === 'ar' ? `وظائف ${secName} في الإمارات` : `${secName} Jobs in the UAE`,
      lede: lang === 'ar' ? `شواغر متخصصة في ${secName} عبر الإمارات السبع، مع التقديم المباشر على مواقع الشركات.` : `Focused ${secName} career opportunities across the Emirates with direct employer application links.`,
      currentSec: slug,
      items: bySec[slug],
      crumbs: [[t.home, u.home(lang)], [secName, can]],
    }));
    urls.push([can, updated]);
  }

  if (remoteJobs.length) {
    const can = u.remote(lang);
    write(lang === 'ar' ? 'remote.html' : 'en/remote.html', listPage(lang, {
      title: lang === 'ar' ? `وظائف عن بُعد في الإمارات (${remoteJobs.length} وظيفة) | ${t.site}` : `Remote Jobs in the UAE (${remoteJobs.length} Openings) | ${t.site}`,
      desc: lang === 'ar' ? `تصفح ${remoteJobs.length} وظيفة عمل عن بُعد في الإمارات من صفحات التوظيف الرسمية للشركات مع تقديم مباشر.` : `Browse ${remoteJobs.length} remote jobs in the UAE directly from verified employer career pages.`,
      canonical: can,
      alternates: [['ar', u.remote('ar')], ['en', u.remote('en')]],
      heading: t.remoteTitle,
      currentSec: 'remote',
      items: remoteJobs,
      crumbs: [[t.home, u.home(lang)], [t.remoteTitle, can]],
    }));
    urls.push([can, updated]);
  }

  for (const j of allJobs) {
    write(lang === 'ar' ? `job/${j.id}.html` : `en/job/${j.id}.html`, jobPage(lang, j));
    // The sitemap lists canonical pages only; the pipeline ads are listed by jobs.maelumatii.com.
    if (j.curated) urls.push([u.job(lang, j.id), j.posted || j.checked || updated]);
  }
  for (const slug of POLICY_SLUGS) {
    write(lang === 'ar' ? `${slug}.html` : `en/${slug}.html`, policyPage(lang, slug));
    urls.push([uPolicy(lang, slug), updated]);
  }
}

write('404.html', `${head('ar', { title: T.ar.notFound, desc: T.ar.notFound, canonical: '/', alternates: [['ar', '/'], ['en', '/en/']], noindex: true })}<body>${header('ar', [['ar', '/'], ['en', '/en/']], '')}<div class="nf"><h1>${esc(T.ar.notFound)}</h1><p><a class="apply-btn" href="/">${esc(T.ar.home)}</a></p></div>${footer('ar')}</body></html>`);

const sitemap = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(([p, lm]) => `<url><loc>${SITE}${p}</loc><lastmod>${lm || updated}</lastmod></url>`).join('\n')}\n</urlset>`;
fs.writeFileSync(path.join(OUT, 'sitemap.xml'), sitemap);
fs.writeFileSync(path.join(OUT, 'robots.txt'), STAGING
  ? 'User-agent: *\nDisallow: /\n'
  : `User-agent: *\nAllow: /\n\nSitemap: ${SITE}/sitemap.xml\n`);
if (STAGING) fs.writeFileSync(path.join(OUT, '_headers'), '/*\n  X-Robots-Tag: noindex, nofollow\n');
else fs.writeFileSync(path.join(OUT, '_headers'), '/*\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: strict-origin-when-cross-origin\n  X-Frame-Options: SAMEORIGIN\n');
fs.writeFileSync(path.join(OUT, 'ads.txt'), `google.com, pub-1982414703735990, DIRECT, f08c47fec0942fa0\n`);
fs.writeFileSync(path.join(OUT, 'build.txt'), `${STAMP}\n`);
fs.writeFileSync(
  path.join(OUT, 'indexing-jobs.json'),
  JSON.stringify(
    // Every live page, so the notifier can tell a closed job from one that merely has its main copy elsewhere.
    // `own` marks the only pages worth announcing: roles written here that carry JobPosting.
    allJobs.map((j) => ({ id: j.id, url: `${SITE}${u.job('ar', j.id)}`, posted: j.posted || '', own: !!(j.curated && j.datePosted) })),
  ),
);

const jpCount = allJobs.filter((j) => j.curated && j.datePosted).length;
console.log(JSON.stringify({
  totalJobs: allJobs.length,
  jobPostingEligible: jpCount * 2,
  emirates: Object.fromEntries(liveEmAll.map(([s]) => [s, byEm[s].length])),
  sectors: Object.fromEntries(liveSecAll.map(([s]) => [s, bySec[s].length])),
  remote: remoteJobs.length,
  sitemapUrls: urls.length,
  updated,
}, null, 2));
