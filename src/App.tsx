import { Haptics, ImpactStyle } from '@capacitor/haptics';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { CardData, Settings } from './lib/types';
import { advance, defaultSettings, load, save, syncDeck, today, type Deck } from './lib/store';
import { askExact, askPermission, hasPermission, cardFor, FEATURED, weekSlots, WEEK, dayNumber, PER_DAY, REMINDER, diagnose, exactAllowed, fmt, isNative, listenTaps, notifySupported, schedule, scheduleWeek, showCard, slots, TIMES, RANGES, clearTaskNote, listenTaskTaps } from './lib/notify';
import { loadTasks, markTaskDone, taskDoneMap, dayTask, canPostpone, postponeTask, taskTime, TASK_FIXED, type Task } from './lib/tasks';
import { hijriAll, latestApp, latestNews, loadCards, loadHijri, newer } from './lib/cards';
import { hijriAsk, hijriShift, hijriToday } from './lib/hijri';
import { PhoneSettings, phoneMaker, popupJson, schedulePopups, sendFormulas, sendHomeInfo, sendWidget, stripLines, type Maker } from './lib/phone';
import { shareCard } from './lib/shareImage';
import { countUse } from './lib/count';
import { CardFront, markOf } from './components/CardView';
import { Corner, Divider, Mihrab } from './components/Ornaments';
import { Sys, SysLine, sysAr, sysText } from './lib/sysnames';
import { buildQuiz, loadQuiz, QUIZ_AT, QUIZ_MIN, streak, weekKey, type Question, type QuizItem, type QuizRecord } from './lib/quiz';
import { Quiz } from './components/Quiz';
import { App as NativeApp } from '@capacitor/app';
import { useArt, useMaps, openZoom, startArt, type ZoomReq } from './lib/art';
import { GROUPS, PNAME, PRAYERS, dayTimes, hhmm, loadAdj, loadSel, nextPrayer, saveAdj, saveSel, untilText, type Adj, type Prayer, type PrayerSel } from './lib/prayer';
import { isRamadan, sunanFor, type Sunna } from './lib/sunan';
import { kunFor } from './lib/kunLines';
import { ahlFor } from './lib/ahlLines';
import { loadLines } from './lib/lines';
import { stripPlan, stripNow } from './lib/strip';
import { Zoom } from './components/Zoom';

type Tab = 'feed' | 'favs' | 'settings';
const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: 'feed', label: 'البطاقات', icon: '✦' }, { id: 'favs', label: 'المفضلة', icon: '♡' }, { id: 'settings', label: 'الإعدادات', icon: '⚙' },
];
// إطار بشكل البطاقة (وجه عاجي وإطار زمردي وزخارف ذهبية) لصفحات الإعدادات والمساعدة
/** إطارات الإعدادات المطويّة (طلب المستخدم 2026-11-16): العنوان وتحته الاختيار الحالي، ولمسه يفتح الإطار؛
 *  إطار واحد مفتوح في كل مرة، وكلها تعود مغلقة عند الخروج من الإعدادات أو من التطبيق */
const FoldCtx = createContext<{ open: string | null; set: (id: string | null) => void } | null>(null);
function Frame({ title, className, children, fold, sum }: { title?: string; className?: string; children: React.ReactNode; fold?: string; sum?: React.ReactNode }) {
  const f = useContext(FoldCtx);
  const folded = !!fold && !!f;
  const isOpen = !folded || f!.open === fold;
  return (
    <div className={'panel framed' + (className ? ' ' + className : '') + (folded ? ' fold' + (isOpen ? ' open' : '') : '')}>
      <Corner className="corner tl" /><Corner className="corner tr" /><Corner className="corner bl" /><Corner className="corner br" />
      {folded ? (
        <button className="foldhead" aria-expanded={isOpen} onClick={() => f!.set(isOpen ? null : fold!)}>
          <h2 className="ptitle">{title}</h2>
          {!isOpen && sum && <small className="foldsum">{sum}</small>}
          <i className="foldchev" aria-hidden="true">‹</i>
        </button>
      ) : title && <h2 className="ptitle">{title}</h2>}
      {isOpen && children}
    </div>
  );
}
type Intro = { day: number; ids: string[] };
// بطاقات البداية (قرار المستخدم): ثلاث بطاقات اعتباطية تظهر لمن ثبّت التطبيق حديثًا في يومه الأول،
// ثم تُستثنى من البطاقات القادمة فلا تتكرّر عليه. واحدة من الملامح والحياة اليومية واثنتان من بابين آخرين،
// بلا أدعية ولا تذكير ولا ضعيف ولا طويل.
function pickIntro(cards: CardData[]): string[] {
  const ok = cards.filter((c) => c.chapter !== REMINDER && !c.qalu && !c.dua && !c.weak && !c.long && !c.shifa && !c.when);
  const rnd = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];
  const feat = ok.filter((c) => FEATURED.has(c.chapter));
  const out: CardData[] = feat.length ? [rnd(feat)] : [];
  while (out.length < 3) {
    const left = ok.filter((c) => !FEATURED.has(c.chapter) && !out.some((o) => o.chapter === c.chapter));
    if (!left.length) break;
    out.push(rnd(left));
  }
  return out.map((c) => c.id);
}

// «مرة» بالعدد العربي السليم: مرة واحدة، مرتين، 3–10 مرات، 11+ مرة
/** درجات حجم خط البطاقات ونصّ الحديث والشرح */
const FZ = [0.9, 1, 1.12, 1.25, 1.4];
const stepFz = (v: number | undefined, d: number) => { const i = FZ.indexOf(v ?? 1); return FZ[Math.min(FZ.length - 1, Math.max(0, (i < 0 ? 1 : i) + d))]; };
const times_ = (n: number) => (n === 1 ? 'مرة واحدة' : n === 2 ? 'مرتين' : n <= 10 ? `${n} مرات` : `${n} مرة`);

function CardBlock({ c, fav, onFav, onShare, onPray }: { c: CardData; fav: boolean; onFav: () => void; onShare: () => void; onPray?: () => void }) {
    const [showSrc, setShowSrc] = useState(false);
    const [showSharh, setShowSharh] = useState(false);
    const [showMap, setShowMap] = useState(false);
    const art = useArt()[c.id];
    const map = useMaps()[c.id];
    return (
      <article className="block">
        <CardFront card={c} thumb={art ?? map} />
        {c.athar && <p className="athar"><b>✦ جرّب:</b> {c.athar}</p>}
        {onPray && c.chapter === REMINDER && <button className="praybtn" onClick={onPray}>اللهم صلِّ وسلِّم على نبيّنا محمد</button>}
        <div className={'under' + ((c.hadith && !c.same) || c.sharh || (art && map) ? '' : ' alone')}>
          {c.hadith && !c.same && <button className={'srcbtn' + (showSrc ? ' on' : '')} onClick={() => setShowSrc((v) => !v)} aria-expanded={showSrc}>
            {showSrc ? 'إخفاء نص الحديث' : 'نص الحديث كاملًا'}
          </button>}
          {c.sharh && <button className={'srcbtn sm' + (showSharh ? ' on' : '')} onClick={() => setShowSharh((v) => !v)} aria-expanded={showSharh}>شرح موجز</button>}
          {art && map && <button className={'srcbtn sm' + (showMap ? ' on' : '')} onClick={() => setShowMap((v) => !v)} aria-expanded={showMap}>خريطة</button>}
          <div className="mini">
            <button className={'icon' + (fav ? ' on' : '')} onClick={() => onFav()} aria-label="مفضلة">{fav ? '♥' : '♡'}</button>
            <button className="icon share" onClick={() => onShare()} aria-label="مشاركة"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="18" cy="5" r="3" /><circle cx="6" cy="12" r="3" /><circle cx="18" cy="19" r="3" /><path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4" /></svg></button>
          </div>
        </div>
        {showMap && map && (
          <figure className="hadith artbox mapbox">
            <img src={map.src} alt={map.caption} onClick={() => openZoom(map)} onError={(e) => { const i = e.currentTarget; if (!i.src.endsWith(map.fallback)) i.src = map.fallback; }} />
            <figcaption>{map.caption}</figcaption>
            <div className="muted small">خريطة تقريبية؛ المسافات خطٌّ مستقيم · المسها لتكبيرها</div>
          </figure>
        )}
        {showSharh && c.sharh && (
          <div className="hadith sharh">
            <b>شرح موجز</b>
            <p className="matn">{c.sharh.text}</p>
            <div className="meta"><b>المصدر:</b> {c.sharh.source}</div>
          </div>
        )}
        {showSrc && c.hadith && !c.same && (
          <div className="hadith">
            {c.hadith.narrator && <div className="narr">عن {c.hadith.narrator}</div>}
            <p className="matn">{c.hadith.matn}</p>
            {c.hadith.excerpt && <div className="exc">مقتطف من الحديث الطويل</div>}
          </div>
        )}
      </article>
    );
  }


export default function App() {
  const [cards, setCards] = useState<CardData[] | null>(null);
  const [err, setErr] = useState(false);
  const [tab, setTab] = useState<Tab>('feed');
  const [deck, setDeck] = useState<Deck | null>(() => load<Deck | null>('deck', null));
  const [favs, setFavs] = useState<string[]>(() => load('favs', []));
  const [settings, setSettings] = useState<Settings>(() => {
    const saved = load<Partial<Settings> | null>('settings', null);
    // من حفظ إعداداته قبل 2026-11-16 ولم يختر الطريقة كانت نافذته كاملة؛ الفقاعة اختيار جاهز للمثبّت حديثًا وحده
    const s = { ...defaultSettings, ...(saved ? { popupMode: 'full' as const, ...saved } : {}) };
    return { ...s, perDay: PER_DAY };
  });
  const [hidden, setHidden] = useState<string[]>(() => load('hiddenChapters', []));
  const [filterOpen, setFilterOpen] = useState(false);
  const [open, setOpen] = useState<CardData | null>(null);
  const [toast, setToast] = useState('');
  const [planned, setPlanned] = useState<number | null>(null);
  const [exact, setExact] = useState<boolean | null>(null);
  const [diag, setDiag] = useState<string[] | null>(null);
  const [maker, setMaker] = useState<Maker>('normal');
  const [guide, setGuide] = useState(false);
  // صفحة الترحيب (أول فتح): إذن الإشعارات وحده، وفي شاومي وأمثالها خطوة واحدة لإعدادات التطبيق.
  // نافذة البطاقة على الشاشة لا تُطلب هنا؛ تُعرض بعد يومين في بطاقة «popupOffer» (قرار المستخدم)
  // الغلاف الكبير في أول فتح فقط، وبعده يبدأ التطبيق من بطاقات اليوم
  // الترحيب في صفحتين (الفكرة، ثم إذن الإشعارات)، ثم صفحة الإعدادات، ثم البطاقات (قرار المستخدم)
  const [isNew] = useState(() => !load('welcomeSeen', false) && !load('firstOpen', 0));
  const [welcome, setWelcome] = useState<0 | 1 | 2>(() => (!load('welcomeSeen', false) ? 1 : 0));
  const [firstRun, setFirstRun] = useState(false);
  // بعد الترحيب: شاومي وأمثالها إلى الإعدادات (خطوة البطارية)، وبقية الهواتف إلى البطاقات مباشرة
  const closeWelcome = (granted = settings.notifyOn) => {
    setWelcome(0); save('welcomeSeen', true);
    // صفحة الإعدادات الأولى لكل هاتف (قرار المستخدم 2026-11-16): الفقاعة والأوقات والمهام وزرّ الصلاة، ولكلٍّ اختيار جاهز
    if (isNative) { setTab('settings'); setFirstRun(true); }
    void granted;
  };
  // خطوة البطارية لشاومي وأمثالها: في صفحة الإعدادات الأولى حتى يضغط «تم»
  const [phoneStep, setPhoneStep] = useState(() => !load('guideSeen', false));
  const donePhoneStep = () => { setPhoneStep(false); save('guideSeen', true); };
  const [sub, setSub] = useState<'main' | 'help'>('main');
  const [fold, setFold] = useState<string | null>(null);
  useEffect(() => { setFold(null); }, [tab, sub]);
  useEffect(() => { const h = () => { if (document.visibilityState === 'hidden') setFold(null); }; document.addEventListener('visibilitychange', h); return () => document.removeEventListener('visibilitychange', h); }, []);
  // عدّاد الصلاة على النبي ﷺ (اقتراح وافق عليه المستخدم): {رقم اليوم: عدد} في الهاتف وحده، لا يُرسل لأحد.
  // يُحسب من زرّ النافذة على الشاشة (يُؤخذ من الجزء الأصلي بـ takePrays) ومن الزرّ تحت بطاقة التذكير
  const [prays, setPrays] = useState<Record<string, number>>(() => load('prays', {}));
  const addPrays = useCallback((add: Record<string, number>) => setPrays((p) => {
    const n = { ...p };
    for (const [k, v] of Object.entries(add)) n[k] = (n[k] ?? 0) + v;
    // لا نحتفظ إلا بآخر 60 يومًا
    const keys = Object.keys(n).map(Number).sort((a, b) => b - a);
    for (const k of keys.slice(60)) delete n[k];
    save('prays', n); return n;
  }), []);
  // كل صفحة تُفتح من أعلاها
  useEffect(() => { document.querySelector('main')?.scrollTo(0, 0); }, [tab, sub]);
  const [intro, setIntro] = useState<Intro | null>(() => load<Intro | null>('introCards', null));
  // نافذة البطاقة على الشاشة: إذن «الظهور فوق التطبيقات»، ومعاينتها على الويب في إطار
  const [overlay, setOverlay] = useState<boolean | null>(null);
  // إذن شاومي الإضافي (النسخة 3.6): يُقرأ إن أمكن (bgPopupState)، وإلا اختفت خانته بعد زيارة صفحة الإذن (bgPopupVisited)
  const [bgPopup, setBgPopup] = useState<'allowed' | 'denied' | 'unknown' | null>(null);
  const [bgVisited, setBgVisited] = useState(() => load('bgPopupVisited', false));
  // عرض النافذة بعد يومين من أول فتح، مرة واحدة، لمن لم يفعّلها (قرار المستخدم: لا تُطلب أذوناتها في الترحيب)
  // مراجعة الأسبوع (اللعبة): بنك الأسئلة، ونتائج كل أسبوع وأخطاؤه، في الهاتف وحده
  const [bank, setBank] = useState<Question[]>([]);
  const [quizDone, setQuizDone] = useState<Record<string, QuizRecord>>(() => load('quizDone', {}));
  const [quizMiss, setQuizMiss] = useState<string[]>(() => load('quizMiss', []));
  const [quizLater] = useState(() => load<number>('quizLater', 0));
  const [quiz, setQuiz] = useState<QuizItem[] | null>(null);
  const [firstOpen] = useState<number>(() => { const t = load<number>('firstOpen', 0) || Date.now(); save('firstOpen', t); return t; });
  // زرّ التحديث (طلب المستخدم): يظهر حين تكون في cards.json نسخة أحدث من نسخة التطبيق، و«لاحقًا» يخفيه حتى الغد
  const [updLater, setUpdLater] = useState(() => load<number>('updateLater', 0));
  const [offer, setOffer] = useState<'ask' | 'done' | null>(() => (load('popupOffer', false) || isNew ? null : 'ask'));
  const closeOffer = () => { setOffer(null); save('popupOffer', true); };
  const [preview, setPreview] = useState<string | null>(null);
  const previewSrc = useMemo(() => (preview ? `popup.html?t=${Date.now()}#${encodeURIComponent(preview)}` : null), [preview]);
  useEffect(() => { void phoneMaker().then(setMaker); }, []);
  const toastT = useRef<number | undefined>(undefined);

  // المهام الخفيّة (2026-11-16)
  const [tasks, setTasks] = useState<Task[]>([]);
  const [taskDone, setTaskDone] = useState<Record<string, string>>(() => taskDoneMap());
  useEffect(() => {
    void loadTasks(isNative).then(setTasks);
    // أسطر «كن مثله» وأهل البيت والأصحاب من الملف المنشور؛ ثم تُرسل إلى أداة «يومك» (hb-prayer يعيد إرسالها)
    void loadLines(isNative).then((ok) => { if (ok) window.dispatchEvent(new Event('hb-prayer')); });
    loadCards().then(setCards).catch(() => setErr(true));
    loadQuiz().then(setBank).catch(() => {});
  }, []);

  useEffect(() => {
    if (!cards || !isNew || intro) return;
    const it = { day: dayNumber(new Date()), ids: pickIntro(cards) };
    setIntro(it); save('introCards', it);
  }, [cards, isNew, intro]);

  const ids = useMemo(() => (cards ?? []).map((c) => c.id), [cards]);
  const byId = useMemo(() => new Map((cards ?? []).map((c, i) => [c.id, { c, n: i + 1 }])), [cards]);
  const chapters = useMemo(() => [...new Set((cards ?? []).map((c) => c.chapter))].filter((ch) => ch !== REMINDER), [cards]);

  useEffect(() => {
    if (!cards) return;
    let d = syncDeck(deck, ids);
    if (d.day !== today()) d = advance(d, ids);
    setDeck(d); save('deck', d);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cards]);

  useEffect(() => { save('favs', favs); if (isNative) void PhoneSettings.setFavIds({ ids: JSON.stringify(favs) }).catch(() => {}); }, [favs]);
  useEffect(() => { save('settings', settings); }, [settings]);
  useEffect(() => { document.documentElement.style.setProperty('--fz', String(settings.fontScale ?? 1)); }, [settings.fontScale]);
  // طريقة ظهور البطاقة تُحفظ أصليًّا أيضًا، لأن الموعد يقرؤها في أندرويد والتطبيق مغلق
  useEffect(() => { if (isNative) void PhoneSettings.setSalawat({ on: !!settings.salawatOn, every: settings.salawatEvery ?? 60, voice: settings.salawatVoice ?? 1, from: settings.salawatFrom ?? 480, to: settings.salawatTo ?? 1320 }).catch(() => {}); }, [settings.salawatOn, settings.salawatEvery, settings.salawatVoice, settings.salawatFrom, settings.salawatTo]);
  useEffect(() => { if (isNative) void PhoneSettings.setPopupMode({ mode: settings.popupMode ?? 'full' }).catch(() => {}); }, [settings.popupMode]);
  // العدّاد المجهول: عند الفتح وعند العودة للتطبيق (مرة في اليوم على الأكثر)
  useEffect(() => {
    countUse();
    const onVis = () => { if (document.visibilityState === 'visible') countUse(); };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);
  // الإشعارات بلا زرّ إيقاف داخل التطبيق (قرار المستخدم): مفعّلة ما دام الإذن موجودًا، وتُطفأ من إعدادات الهاتف فقط
  useEffect(() => {
    const sync = () => { void hasPermission().then((g) => setSettings((s) => (s.notifyOn === g ? s : { ...s, notifyOn: g }))).catch(() => {}); };
    sync();
    const onVis = () => { if (document.visibilityState === 'visible') sync(); };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);
  useEffect(() => { save('hiddenChapters', hidden); }, [hidden]);

  const say = useCallback((m: string, ms = 0) => { setToast(m); window.clearTimeout(toastT.current); toastT.current = window.setTimeout(() => setToast(''), ms || Math.max(2200, m.length * 70)); }, []);

  // ترتيب البطاقات المحفوظ بلا الأنواع المخفيّة؛ منه تُحسب بطاقات كل يوم (في التطبيق وفي الإشعارات)
  // بطاقات البداية مستثناة منه، فلا تعود في الأيام القادمة
  const pool = useMemo(() => {
    const skip = new Set(intro?.ids ?? []);
    return (deck?.order ?? []).map((id) => byId.get(id)?.c).filter((c): c is CardData => !!c && !skip.has(c.id) && (c.chapter === REMINDER || !hidden.includes(c.chapter)));
  }, [deck?.order, byId, hidden, intro]);

  // الساعة الحالية، تُحدَّث كل دقيقة وعند العودة للتطبيق، لتظهر بطاقة الموعد حين يحين
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const tick = () => setNow(new Date());
    const t = window.setInterval(tick, 60_000);
    const onVis = () => { if (document.visibilityState === 'visible') tick(); };
    document.addEventListener('visibilitychange', onVis);
    return () => { window.clearInterval(t); document.removeEventListener('visibilitychange', onVis); };
  }, []);

  // بطاقات اليوم فقط: بطاقة الموعد الأول تظهر من بداية اليوم، والبقية حين يحين وقتها
  const times = useMemo(() => slots(settings), [settings]);
  const dayNo = dayNumber(now);
  const nowMin = now.getHours() * 60 + now.getMinutes();
  // العدّ يبدأ من التثبيت (قرار المستخدم): في يوم التثبيت لا تظهر إلا مواعيد ما بعد ساعة التثبيت
  const installDay = dayNumber(new Date(firstOpen));
  const installMin = new Date(firstOpen).getHours() * 60 + new Date(firstOpen).getMinutes();
  const slotOk = (day: number, m: number) => day > installDay || (day === installDay && m > installMin);
  // سجلّ ما وصل فعلًا: بطاقة كل موعد تُثبَّت قبل حلوله ولا تتغيّر بعده، فلا تتبدّل بطاقات الأيام الماضية
  // (ولا أسئلة مراجعة الأسبوع) إذا وصلت بطاقات جديدة فأُعيد خلط الترتيب، أو أُخفي باب. في الهاتف وحده.
  const [hist, setHist] = useState<Record<string, string[]>>(() => load('cardHist', {}));
  useEffect(() => {
    if (pool.length === 0) return;
    const n = new Date(), today = dayNumber(n), nm = n.getHours() * 60 + n.getMinutes();
    const h: Record<string, string[]> = {};
    for (const [d, v] of Object.entries(hist)) if (Number(d) >= today - 40) h[d] = [...v];
    for (let d = today - 7; d <= today + WEEK; d++) {
      const row = h[d] ?? [];
      times.forEach((m, k) => { if (d > today || (d === today && m > nm) || !row[k]) row[k] = cardFor(pool, d, k).id; });
      h[d] = row;
    }
    if (JSON.stringify(h) !== JSON.stringify(hist)) { setHist(h); save('cardHist', h); }
  }, [pool, times, dayNo]); // eslint-disable-line react-hooks/exhaustive-deps
  const cardAt = (day: number, k: number): CardData => byId.get(hist[day]?.[k] ?? '')?.c ?? cardFor(pool, day, k);
  const cardAtRef = useRef(cardAt);
  cardAtRef.current = cardAt;
  const feed = useMemo(() => {
    if (pool.length === 0) return [] as { c: CardData; n: number }[];
    return times
      .map((m, k) => ({ m, k, e: byId.get(cardAt(dayNo, k).id) }))
      .filter((x) => x.e && x.m <= nowMin && slotOk(dayNo, x.m))
      .map((x) => x.e!);
  }, [pool, times, dayNo, nowMin, byId, hist]); // eslint-disable-line react-hooks/exhaustive-deps
  const prayWeek = Array.from({ length: 7 }, (_, i) => prays[dayNo - i] ?? 0).reduce((a, b) => a + b, 0);
  const prayToday = prays[dayNo] ?? 0;
  useEffect(() => {
    if (!isNative) return;
    const base: Record<number, number> = {};
    for (let i = 0; i < 7; i++) if (prays[dayNo - i]) base[dayNo - i] = prays[dayNo - i];
    void PhoneSettings.setPrayBase({ days: JSON.stringify(base) }).catch(() => {});
  }, [prays, dayNo]);
  const pray = () => { addPrays({ [dayNo]: 1 }); say('صلّى الله عليه وسلّم ✦'); };
  // مهمة اليوم تظهر من وقت إشعارها (كالبطاقات: لا شيء قبل موعده)
  // تأجيل المهمة يغيّر مهامّ الأيام (taskPost في الهاتف)؛ postRev يعيد الرسم والجدولة بعده
  const [postRev, setPostRev] = useState(0);
  // «يومك على شاشة القفل» أُلغيت (قرار المستخدم 2026-11-19): يُطفأ الإشعار عند من فعّله في التجربة
  useEffect(() => { if (isNative) void PhoneSettings.setLockDay({ on: false }).catch(() => {}); }, []);
  const todayTask = settings.taskOn !== false && tasks.length ? dayTask(tasks, dayNo) : null; // eslint-disable-line react-hooks/exhaustive-deps
  void postRev;
  const taskAtToday = taskTime(settings, dayNo);
  // لمس إشعار المهمة يُظهرها في التطبيق ولو قبل وقتها المحسوب
  const [taskForce, setTaskForce] = useState(false);
  const taskVisible = !!todayTask && (taskForce || nowMin >= taskAtToday);
  const doTask = useCallback((day: number) => {
    if (!tasks.length) return;
    const t = dayTask(tasks, day);
    if (!t) return;
    setTaskDone(markTaskDone(day, t.id));
    void clearTaskNote().catch(() => {});
    say('عَلِمها الله، وكفى ✦', 3500);
  }, [tasks, say]);
  // «لاحقًا»: تعود المهمة بعد ثلاثة أيام، ولا مهمة اليوم (قرار المستخدم 2026-11-19)
  const laterTask = useCallback((day: number) => {
    const n = new Date();
    if (!postponeTask(tasks, day, n.getHours() * 60 + n.getMinutes())) return;
    setPostRev((r) => r + 1);
    void clearTaskNote().catch(() => {});
    say('تعود إليك بعد ثلاثة أيام إن شاء الله ✦', 3500);
  }, [tasks, say]);
  useEffect(() => {
    if (!tasks.length) return;
    return listenTaskTaps((day, done) => { setTab('feed'); setOpen(null); setTaskForce(true); if (done) doTask(day); else void clearTaskNote().catch(() => {}); });
  }, [tasks, doTask]);
  const introCards = useMemo(() => (intro ? intro.ids.map((id) => byId.get(id)?.c).filter((c): c is CardData => !!c) : []), [intro, byId]);
  const introToday = intro && intro.day === dayNo ? introCards : [];
  const nextAt = times.find((m) => m > nowMin);
  // بطاقات الأيام السبعة الماضية (قرار المستخدم): حتى لا تضيع بطاقة فاتت صاحبها
  // تمتلئ يومًا بعد يوم من التثبيت حتى سبعة أيام؛ ويوم التثبيت فيه بطاقات البداية وما وصل بعدها
  const past = useMemo(() => {
    if (pool.length === 0) return [] as { label: string; cards: CardData[] }[];
    return Array.from({ length: 7 }, (_, i) => {
      const day = dayNo - i - 1;
      const d = new Date(now.getTime() - (i + 1) * 86_400_000);
      const label = i === 0 ? 'أمس' : d.toLocaleDateString('ar', { weekday: 'long' });
      const cards = times.flatMap((m, k) => (slotOk(day, m) ? [cardAt(day, k)] : []));
      return { label, cards: intro && intro.day === day ? [...introCards, ...cards] : cards };
    }).filter((g) => g.cards.length > 0);
  }, [pool, times, dayNo, intro, introCards, hist]); // eslint-disable-line react-hooks/exhaustive-deps

  const lastCard: CardData | undefined = past.length > 0 ? past[0].cards[past[0].cards.length - 1] : undefined;

  // مراجعة الأسبوع: كل أحد من 11:00 وتبقى متاحة طوال الأسبوع حتى تُنجز.
  // أسئلتها من بطاقات الأيام السبعة قبل الأحد وبطاقة صباح الأحد، كما وصلت صاحبها (العدّ من التثبيت)
  const qKey = weekKey(dayNo);
  const quizOpenNow = dayNo > qKey || nowMin >= QUIZ_AT;
  const weekCards = useMemo(() => {
    if (pool.length === 0) return [] as CardData[];
    const out: CardData[] = [];
    for (let day = qKey - 7; day <= qKey; day++) {
      if (intro && intro.day === day) out.push(...introCards);
      times.forEach((m, k) => { if ((day < qKey || m < QUIZ_AT) && slotOk(day, m)) out.push(cardAt(day, k)); });
    }
    return out;
  }, [pool, times, qKey, intro, introCards, hist]); // eslint-disable-line react-hooks/exhaustive-deps
  const quizReady = useMemo(() => new Set(bank.map((q) => q.card)), [bank]);
  const weekQs = weekCards.filter((c) => quizReady.has(c.id)).length;
  const quizAvail = quizOpenNow && !quizDone[qKey] && weekQs >= QUIZ_MIN;
  const [quizTap, setQuizTap] = useState(false);
  const startQuiz = useCallback(() => {
    const missed = quizMiss.map((id) => byId.get(id)?.c).filter((c): c is CardData => !!c);
    const items = buildQuiz(weekCards, missed, bank);
    if (items.length >= QUIZ_MIN) setQuiz(items);
  }, [weekCards, quizMiss, bank, byId]);
  useEffect(() => {
    if (!quizTap || bank.length === 0) return;
    setQuizTap(false);
    if (quizAvail) startQuiz(); else say(quizDone[qKey] ? 'أتممت مراجعة هذا الأسبوع ✦' : 'لم تمرّ بك بطاقات كافية هذا الأسبوع؛ تأتيك المراجعة الأحد القادم بإذن الله ✦');
  }, [quizTap, bank, quizAvail, startQuiz, quizDone, qKey, say]);
  const finishQuiz = (score: number, wrong: string[]) => {
    const d = { ...quizDone, [qKey]: { score, total: quiz?.length ?? 0 } };
    setQuizDone(d); save('quizDone', d);
    setQuizMiss(wrong); save('quizMiss', wrong);
  };
  const qStreak = streak(quizDone, qKey - 7);
  // تغيّرت المدينة أو ضبط المواقيت: يُعاد حساب أوقات الشريط على الشاشة الرئيسية
  useEffect(() => {
    const f = () => { void sendFormulas(cards ?? []).catch(() => {}); void sendHomeInfo(settings, tasks).catch(() => {}); };
    window.addEventListener('hb-prayer', f);
    return () => window.removeEventListener('hb-prayer', f);
  }, [cards, settings, tasks]);

  useEffect(() => {
    if (pool.length === 0) return;
    return schedule(settings, (k) => cardFor(pool, dayNumber(new Date()), k));
  }, [pool, settings]);

  // الهاتف: جدولة إشعارات أسبوع قادم بنفس بطاقات كل يوم، وإعادتها عند كل فتح أو عودة للتطبيق
  useEffect(() => {
    if (!isNative || pool.length === 0) return;
    const run = () => {
      scheduleWeek(settings, pool, tasks).then(setPlanned).catch(() => setPlanned(0));
      exactAllowed().then(setExact).catch(() => {});
      PhoneSettings.widgetState().catch(() => null).then((ws) => {
        if (ws) setWidget(ws);
        const active = !!ws?.placed && !ws?.hidden;
        const newsUntil = active ? 0 : widgetNewsAt + 7 * 86_400_000;
        return PhoneSettings.canOverlay().then(({ allowed }) => {
          setOverlay(allowed);
          const on = settings.notifyOn && settings.popupOn !== false && allowed;
          return startArt().then(() => schedulePopups(on ? weekSlots(settings, pool) : [], (id) => byId.get(id)?.n ?? 0, newsUntil));
        });
      }).catch(() => {});
      // زرّ الصلاة على الشاشة الرئيسية: صيغ «دلائل الخيرات» القصيرة، وبطاقات اليوم والمواعيد القادمة (للون الإطار)
      void sendFormulas(cards ?? []).catch(() => {});
      // أدوات الشاشة الرئيسية الثلاث (تجربة): «فعلتُها» من الشاشة يُسجَّل هنا، ثم تُرسل الأيام والمواقيت والمهام
      PhoneSettings.takeTaskDone().then(({ days }) => {
        const ds = (JSON.parse(days || '[]') as string[]).map(Number).filter((d) => !taskDone[d]);
        if (ds.length && tasks.length) { let m = taskDone; for (const d of ds) { const t = dayTask(tasks, d); if (t) m = markTaskDone(d, t.id); } setTaskDone(m); void clearTaskNote().catch(() => {}); }
      }).catch(() => {})
        // «لاحقًا» من الشاشة الرئيسية: «اليوم:الدقيقة»
        .then(() => PhoneSettings.takeTaskPost()).then(({ ops }) => {
          let ch = false;
          for (const o of JSON.parse(ops || '[]') as string[]) { const [d, mm] = o.split(':').map(Number); if (postponeTask(tasks, d, mm)) ch = true; }
          if (ch) setPostRev((r) => r + 1);
        }).catch(() => {}).finally(() => { void sendHomeInfo(settings, tasks).catch(() => {}); });
      // اليوم والساعة يُحسبان الآن لا من وقت رسم الصفحة: من عاد إلى التطبيق في يوم جديد كان لون الشريط يأخذ بطاقة الأمس
      const n = new Date(), dNow = dayNumber(n), mNow = n.getHours() * 60 + n.getMinutes();
      const todaySlots = times.map((m, k) => ({ m, k })).filter((x) => x.m <= mNow && slotOk(dNow, x.m))
        .map((x) => { const at = new Date(); at.setHours(Math.floor(x.m / 60), x.m % 60, 0, 0); return { at: at.getTime(), k: x.k, card: cardAtRef.current(dNow, x.k) }; });
      void sendWidget([...todaySlots, ...weekSlots(settings, pool).map((e) => ({ at: e.at.getTime(), k: e.k, card: e.card }))]).catch(() => {});
      PhoneSettings.bgPopupState().then(({ state }) => setBgPopup(state)).catch(() => setBgPopup('unknown'));
      // ♡ من النافذة على الشاشة: آخر ضغطة لكل بطاقة (اقتراح مستخدمة 2026-11-12)
      PhoneSettings.takeFavs().then(({ ops }) => {
        const o = JSON.parse(ops || '{}') as Record<string, boolean>;
        if (Object.keys(o).length) setFavs((f) => { let r = f.filter((x) => !(x in o)); for (const [id, on] of Object.entries(o)) if (on) r = [...r, id]; return r; });
      }).catch(() => {});
      PhoneSettings.takePrays().then(({ days }) => { const d = JSON.parse(days || '{}') as Record<string, number>; if (Object.keys(d).length) addPrays(d); }).catch(() => {});
      PhoneSettings.takeOpenCard().then(({ id }) => { const e = id ? byId.get(id) : undefined; if (e) setOpen(e.c); }).catch(() => {});
    };
    run();
    const onVis = () => { if (document.visibilityState === 'visible') run(); };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [pool, settings, byId, addPrays, tasks, taskDone, postRev]);

  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      const what = (e.data as { habibunaPopup?: string } | null)?.habibunaPopup;
      if (!what || !preview) return;
      if (what.startsWith('fav/')) { const id = (JSON.parse(preview) as { card: { id: string } }).card.id; const on = what === 'fav/1'; setFavs((f) => f.filter((x) => x !== id).concat(on ? [id] : [])); return; }
      if (what === 'open') { const id = (JSON.parse(preview) as { card: { id: string } }).card.id; const c = byId.get(id)?.c; if (c) setOpen(c); }
      setPreview(null);
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [preview, byId]);

  useEffect(() => {
    if (!cards) return;
    return listenTaps((id) => { if (id === 'quiz') { setQuizTap(true); return; } const e = byId.get(id); if (e) { setOpen(e.c); if (isNative) void PhoneSettings.closeCardViews().catch(() => {}); } });
  }, [cards, byId]);


  const enableNotify = async () => {
    if (!(await askPermission())) { say(isNative ? 'لم تُفعَّل الإشعارات. يمكنك تفعيلها من إعدادات الهاتف.' : notifySupported() ? 'لم تُفعَّل الإشعارات في المتصفح.' : 'هذا المتصفح لا يدعم الإشعارات.'); return false; }
    setSettings((s) => ({ ...s, notifyOn: true }));
    return true;
  };

  const previewPopup = async () => {
    const last = feed[feed.length - 1];
    const c = last?.c ?? cardFor(pool, dayNo, 0);
    const json = popupJson(c, last ? feed.length - 1 : 0, byId.get(c.id)?.n ?? 0);
    if (!isNative) { setPreview(json); return; }
    const r = await PhoneSettings.previewPopup({ json, cardId: c.id }).catch(() => ({ shown: false }));
    if (!r.shown) say(`يلزم أولًا السماح بـ${sysText('overlay')}.`);
  };

  // زرّ الرجوع في الهاتف: يغلق النافذة المفتوحة أولًا (المراجعة، البطاقة، التصفية، الإرشاد، المعاينة)،
  // ثم يعود من «المساعدة» إلى الإعدادات، ومن أي صفحة إلى البطاقات؛ وفي البطاقات يُصغّر التطبيق بدل إغلاقه
  const backRef = useRef<() => void>(() => {});
  // زرّ الصلاة العائم (3.42): يشفّ أثناء التمرير ويعود بعد توقّفه
  const [scrolling, setScrolling] = useState(false);
  const [widget, setWidget] = useState<{ placed: boolean; canPin: boolean; hidden?: boolean } | null>(null);
  // تنبيه «جديد ✦ زرّ الصلاة على شاشتك الرئيسية»: أسبوع من أول ظهور، أو حتى يفعّله أو يغلقه (قرار المستخدم 2026-11-10)
  const [widgetNewsAt] = useState(() => { const v = load<number>('widgetNewsAt', 0); if (v) return v; const t = Date.now(); save('widgetNewsAt', t); return t; });
  const [widgetNewsOff, setWidgetNewsOff] = useState(() => load('widgetNewsOff', false));
  const scrollT = useRef<number | undefined>(undefined);
  const onMainScroll = () => { setScrolling(true); window.clearTimeout(scrollT.current); scrollT.current = window.setTimeout(() => setScrolling(false), 450); };
  const tapPray = (e: React.MouseEvent<HTMLButtonElement>) => { addPrays({ [dayNo]: 1 }); if (isNative) void Haptics.impact({ style: ImpactStyle.Medium }).catch(() => {}); else try { navigator.vibrate?.(15); } catch { /* لا اهتزاز */ } const b = e.currentTarget; const s = document.createElement('span'); s.className = 'plus1'; s.textContent = '+1'; b.append(s); window.setTimeout(() => s.remove(), 700); };
  backRef.current = () => {
    if (zoom) setZoom(null);
    else if (quiz) setQuiz(null);
    else if (open) setOpen(null);
    else if (filterOpen) setFilterOpen(false);
    else if (guide) setGuide(false);
    else if (preview) setPreview(null);
    else if (welcome !== 0) void NativeApp.minimizeApp();
    else if (tab === 'settings' && sub === 'help') setSub('main');
    else if (tab !== 'feed') setTab('feed');
    else void NativeApp.minimizeApp();
  };
  useEffect(() => {
    if (!isNative) return;
    const h = NativeApp.addListener('backButton', () => backRef.current());
    return () => { void h.then((x) => x.remove()); };
  }, []);
  const toggleFav = (id: string) => setFavs((f) => (f.includes(id) ? f.filter((x) => x !== id) : [...f, id]));
  const arts = useArt();
  // تكبير الصورة (openZoom من أي مكان)، وتنبيه «جديد» مرة واحدة لمن حدّث التطبيق (لا للمثبّت حديثًا)
  const [zoom, setZoom] = useState<ZoomReq | null>(null);
  useEffect(() => {
    const h = (e: Event) => setZoom((e as CustomEvent<ZoomReq>).detail);
    window.addEventListener('hb-zoom', h);
    return () => window.removeEventListener('hb-zoom', h);
  }, []);
  const [artNews, setArtNews] = useState(() => !isNew && !load('artNews', false));
  const doShare = async (c: CardData) => {
    const r = await shareCard(c, arts[c.id]);
    say(r === 'downloaded' ? 'تم حفظ صورة البطاقة' : r === 'copied' ? 'تم نسخ النص' : r === 'shared' ? 'تمت المشاركة' : '');
  };
  const toggleChapter = (ch: string) => setHidden((h) => (h.includes(ch) ? h.filter((x) => x !== ch) : [...h, ch]));

  if (err) return <div className="splash">تعذّر تحميل البطاقات. تحقّق من الاتصال ثم أعد المحاولة.</div>;
  if (!cards || !deck) return <div className="splash"><div className="spin" />جارٍ التحميل…</div>;

  return (
    <div className={'app' + (tab === 'settings' ? ' dressed' : '')}>
      <header className="top">
        <span className="brandmark">حبيبنا</span>
        <ThemeToggle />
        {isNative && widget && tab === 'feed' && <WidgetToggle widget={widget} onChange={setWidget} say={say} />}
        {tab === 'feed' && (
          <button className={'filterbtn' + (hidden.length ? ' on' : '')} onClick={() => setFilterOpen(true)} aria-label="تصفية الأنواع">⋯</button>
        )}
      </header>
      <main onScroll={tab === 'feed' ? onMainScroll : undefined} className={tab === 'feed' && pool.length > 0 ? 'withfab' : undefined}>
        {tab === 'feed' && (
          <section className="page feed">
            {/* المهمة وسنن الأيام وتذكير الوقت في مكان واحد يتبادلونه (قرار المستخدم 2026-11-16/17)؛ وبعد «فعلتُها» تختفي المهمة */}
            <div className="dayhead">
            <DateTicker onSettings={() => setTab('settings')} task={taskVisible && todayTask && !taskDone[dayNo] ? (
                <div className="task">
                  <div className="tbody">
                    <span>✉ {todayTask.text}</span>
                  </div>
                  <div className="tbtns">
                    <button className="tcirc ok" onClick={() => doTask(dayNo)} aria-label="فعلتُها"><i>✓</i><small>فعلتُها</small></button>
                    {canPostpone(todayTask) && <button className="tcirc later" onClick={() => laterTask(dayNo)} aria-label="لاحقًا"><i>↻</i><small>لاحقًا</small></button>}
                  </div>
                </div>
            ) : null} />
            </div>
            {isNative && !settings.notifyOn && welcome === 0 && (
              <div className="offer notify-off">
                <b>الإشعارات غير مفعّلة</b>
                <p>بدونها لا تصلك البطاقات في مواعيدها.</p>
                <div className="btns"><button className="primary" onClick={async () => { if (!(await enableNotify())) void PhoneSettings.openAppSettings().catch(() => {}); }}>فعّل الإشعارات</button></div>
              </div>
            )}
            {isNative && latestApp && newer(latestApp, __APP_VERSION__) && updLater !== dayNo && (
              <div className="offer update">
                <b>نسخة جديدة من «حبيبنا»</b>
                {latestNews.length > 0 && (
                  <div className="updnews"><b>الجديد فيها:</b><ul>{latestNews.map((l, i) => <li key={i}>{l}</li>)}</ul></div>
                )}
                <p>تنفتح صفحة التحميل: اضغط فيها «تحميل التطبيق»، ثم افتح الملف واضغط <Sys k="update" />. تبقى مفضلتك وإعداداتك كما هي.</p>
                <div className="btns">
                  <a className="primary" href="https://mouhamedali92rahali-cpu.github.io/habibuna-app/download.html" target="_blank" rel="noopener">تحميل التحديث</a>
                  <button className="linkbtn" onClick={() => { setUpdLater(dayNo); save('updateLater', dayNo); }}>لاحقًا</button>
                </div>
              </div>
            )}
            {artNews && (
              <div className="offer news">
                <b>جديد في «حبيبنا» ✦</b>
                <p>في بعض البطاقات رسمٌ توضيحي لما ورد فيها تحت نصّها، وتحت بعضها زرّ <b>«خريطة»</b> للأماكن في المدينة ومكة. والمس الرسم لتكبيره.</p>
                <div className="btns"><button className="primary" onClick={() => { setArtNews(false); save('artNews', true); }}>حسنًا</button></div>
              </div>
            )}
            {isNative && widget && !widgetNewsOff && !(widget.placed && !widget.hidden) && Date.now() < widgetNewsAt + 7 * 86_400_000 && (
              <div className="offer news">
                <b>جديد ✦ زرّ الصلاة على شاشتك الرئيسية</b>
                <p>دائرة «ﷺ» على شاشتك الرئيسية، تلمسها فتصلّي على النبي ﷺ ويزيد عددك دون فتح التطبيق، وأمامها آية أو حديث يتبدّل ثلاث مرات في اليوم. تشغّله وتطفئه من المفتاح الذهبي في أعلى هذه الصفحة.</p>
                <div className="btns">
                  <button className="primary" onClick={() => { void widgetOn(widget, setWidget, say); }}>ضعه على شاشتي</button>
                  <button className="linkbtn" onClick={() => { setWidgetNewsOff(true); save('widgetNewsOff', true); }}>لاحقًا</button>
                </div>
              </div>
            )}
            {quizAvail && quizLater !== dayNo && (
              <div className="offer quizoffer slim">
                <b>✦ مراجعة الأسبوع جاهزة</b>
                <button className="primary" onClick={startQuiz}>ابدأ ›</button>
              </div>
            )}
            {feed.length > 0 && <h2 className="today">{feed.length > 1 ? 'بطاقات اليوم' : 'بطاقة اليوم'}</h2>}
            {feed.map((e) => <CardBlock key={e.c.id} c={e.c} fav={favs.includes(e.c.id)} onFav={() => toggleFav(e.c.id)} onShare={() => doShare(e.c)} onPray={pray} />)}
            {introToday.length > 0 && (
              <>
                <h2 className="today">ثلاث بطاقات للبداية</h2>
                <p className="muted small intro-note">لتتعرّف على «حبيبنا». وبعدها تصلك البطاقات في مواعيدها: العاشرة صباحًا، والثالثة ظهرًا، والثامنة مساءً.</p>
                {introToday.map((c) => <CardBlock key={c.id} c={c} fav={favs.includes(c.id)} onFav={() => toggleFav(c.id)} onShare={() => doShare(c)} />)}
              </>
            )}
            {feed.length === 0 && introToday.length === 0 && lastCard && (
              <>
                {/* قبل أول بطاقة في اليوم: آخر بطاقة وصلت بدل الرسالة التعريفية (اقتراحي، قبله المستخدم 2026-11-12) */}
                <h2 className="today">{past[0].label === 'أمس' ? 'آخر بطاقة وصلتك أمس' : 'آخر بطاقة وصلتك'}</h2>
                <CardBlock key={lastCard.id} c={lastCard} fav={favs.includes(lastCard.id)} onFav={() => toggleFav(lastCard.id)} onShare={() => doShare(lastCard)} onPray={pray} />
                <p className="muted next">{nextAt !== undefined ? `البطاقة القادمة اليوم عند ${fmt(nextAt)}` : `البطاقة القادمة غدًا عند ${fmt(times[0])} بإذن الله`}</p>
              </>
            )}
            {feed.length === 0 && introToday.length === 0 && !lastCard && pool.length > 0 && (
              <div className="waiting">
                <p>«حبيبنا» مواقف صغيرة موثّقة تكشف لك عظمة شخصيته ﷺ، تصلك ثلاث بطاقات كل يوم: العاشرة صباحًا، والثالثة ظهرًا، والثامنة مساءً.</p>
                <b>{nextAt !== undefined ? `البطاقة القادمة اليوم عند ${fmt(nextAt)}` : `البطاقة القادمة غدًا عند ${fmt(times[0])} بإذن الله`}</b>
                <small>ما تحفظه بـ ♡ تجده في «المفضلة» متى شئت.</small>
              </div>
            )}
            {quizDone[qKey] && <p className="praycount">✦ مراجعة هذا الأسبوع: {quizDone[qKey].score} من {quizDone[qKey].total}</p>}
            {pool.length > 0 && (
              <div className="prayrow">
                <p className="praycount">{prayWeek === 0 ? <>صلِّ على النبي ﷺ</> : prayToday > 0 ? <>صلّيت على النبي ﷺ اليوم {times_(prayToday)}، وهذا الأسبوع {times_(prayWeek)}</> : <>صلّيت على النبي ﷺ هذا الأسبوع {times_(prayWeek)}</>}</p>
              </div>
            )}
            {(feed.length > 0 || introToday.length > 0) && <p className="muted next">{nextAt !== undefined ? `البطاقة القادمة اليوم عند ${fmt(nextAt)}` : `البطاقة القادمة غدًا عند ${fmt(times[0])} بإذن الله`}</p>}
            {pool.length === 0 && <p className="muted">كل الأنواع مخفيّة. افتح ⋯ لإظهارها.</p>}
            {isNative && offer && settings.notifyOn && (offer === 'done' || (settings.popupOn === false && Date.now() - firstOpen > 2 * 86_400_000)) && (
              <div className="offer">
                {offer === 'ask' ? (
                  <>
                    <b>ميزة اختيارية: البطاقة على شاشتك</b>
                    <p>بدل التنبيه الصغير، تنفتح البطاقة نفسها على شاشتك في مواعيدها، ولو كنت في تطبيق آخر، ثم تغلقها بزرّ «اللهم صلِّ وسلِّم على نبيّنا محمد».</p>
                    <div className="safe">
                      <p>تحتاج إذن <Sys k="overlay" />. قد تكون سمعت تحذيرًا منه، لكن «حبيبنا» لا يستعمله إلا لإظهار بطاقته: لا يرى شاشتك، ولا يجمع عنك شيئًا، وتوقفها متى شئت من «الإعدادات ⚙».</p>
                    </div>
                    <div className="btns">
                      <button className="primary" onClick={() => { setSettings({ ...settings, popupOn: true }); setOffer('done'); if (overlay !== true) void PhoneSettings.openOverlaySettings().catch(() => {}); }}>نعم، فعّلها</button>
                      <button className="ghost" onClick={() => void previewPopup()}>جرّبها الآن</button>
                      <button className="linkbtn" onClick={closeOffer}>لا، شكرًا</button>
                    </div>
                  </>
                ) : (
                  <>
                    <b>{overlay ? 'تم تفعيل البطاقة على الشاشة' : 'بقيت خطوة واحدة'}</b>
                    {!overlay && <p>في الصفحة التي ستنفتح، فعّل الزرّ المقابل لـ«حبيبنا»، ثم عُد إلى التطبيق.</p>}
                    {!overlay && <button className="ghost" onClick={() => void PhoneSettings.openOverlaySettings().catch(() => {})}>فتح صفحة الإذن</button>}
                    {maker === 'xiaomi' && <p>وفي هواتف شاومي: فعّل أيضًا <Sys k="bgPopup" /> من صفحة أذونات «حبيبنا».</p>}
                    {maker === 'xiaomi' && <button className="ghost" onClick={() => void PhoneSettings.openPopupPermissions().catch(() => {})}>فتح أذونات «حبيبنا»</button>}
                    <button className="linkbtn" onClick={closeOffer}>تم</button>
                  </>
                )}
              </div>
            )}
            {past.length > 0 && (
              <details className="past">
                <summary>بطاقات الأيام الماضية</summary>
                {past.map((g) => (
                  <div key={g.label} className="pastday">
                    <h3>{g.label}</h3>
                    <ul className="list">
                      {g.cards.map((c) => (
                        <li key={c.id}><button onClick={() => setOpen(c)}><b><i aria-hidden="true">{markOf(c.chapter)}</i> {c.dalail ? 'من دلائل الخيرات' : c.chapter === REMINDER ? 'تذكير' : c.title}</b><span>{c.text}</span></button></li>
                      ))}
                    </ul>
                  </div>
                ))}
              </details>
            )}
          </section>
        )}

        {tab === 'favs' && (
          <section className="page">
            <h1>المفضلة</h1>
            {favs.length === 0 ? <p className="muted">لم تحفظ أي بطاقة بعد. اضغط ♡ على بطاقة تعجبك.</p> : (
              <ul className="list">
                {cards.filter((c) => favs.includes(c.id)).map((c) => (
                  <li key={c.id}><button onClick={() => setOpen(c)}><b><i aria-hidden="true">{markOf(c.chapter)}</i> {c.title}</b><span>{c.text}</span></button></li>
                ))}
              </ul>
            )}
          </section>
        )}

        {tab === 'settings' && sub === 'main' && (
          <FoldCtx.Provider value={{ open: fold, set: setFold }}>
          <section className="page settings">
            <h1><span>✦</span> الإعدادات <span>✦</span></h1>
            {firstRun ? <p className="sline">اختر ما يناسبك، وكل شيء هنا يمكنك تغييره متى شئت</p> : <p className="sline">تصلك البطاقات كل يوم في {times.map(fmt).join(' و ')}</p>}
            {isNative && maker !== 'normal' && phoneStep && settings.notifyOn && (
              <Frame title="خطوة خاصة بهاتفك" className="hl">
                <p>{maker === 'xiaomi' ? 'هواتف شاومي' : maker === 'huawei' ? 'هواتف هواوي' : 'بعض الهواتف'} توقف التطبيقات المغلقة توفيرًا للبطارية، فقد لا تصلك البطاقات. يكفي أن تغيّر مرةً واحدة:</p>
                {maker === 'huawei' ? <HuaweiSteps /> : (
                <ul className="steps">
                  <li><Sys k="battery" /> ← <Sys k="noRestrict" /></li>
                  <li><Sys k="autostart" /> ← فعّله إن وجدته</li>
                </ul>)}
                <div className="safe"><p>لن يعمل التطبيق في الخلفية ولن يستهلك بطاريتك؛ فقط تبقى مواعيد البطاقات محفوظة.</p></div>
                <button className="primary" onClick={() => void (maker === 'huawei' ? PhoneSettings.openAutostart() : PhoneSettings.openAppSettings()).catch(() => {})}>افتح إعدادات الهاتف</button>
                <button className="ghost" onClick={donePhoneStep}>تم</button>
              </Frame>
            )}
            <PrayerSettings />
            <HijriSettings />
            <Frame title="البطاقة على شاشتك" fold="popup" sum={!isNative ? undefined : settings.popupOn === false ? 'الإشعار وحده' : (settings.popupMode === 'bubble' ? 'فقاعة صغيرة' : 'نافذة كاملة') + (overlay === false ? ' — تحتاج إذنك' : '')}>
              {isNative ? (
                <label className="row">
                  <span><b>إظهار البطاقة على الشاشة</b><small>تنفتح البطاقة على شاشتك في موعدها</small></span>
                  <input type="checkbox" checked={settings.popupOn !== false} onChange={(e) => setSettings({ ...settings, popupOn: e.target.checked })} />
                </label>
              ) : <p className="muted small">في نسخة الهاتف تنفتح البطاقة على شاشتك في موعدها.</p>}
              {isNative && settings.popupOn !== false && (
                <div className="pmode" role="radiogroup" aria-label="كيف تظهر البطاقة على شاشتك؟">
                  <p className="muted small">كيف تظهر؟</p>
                  {([
                    ['full', 'نافذة كاملة في موعدها', 'تنفتح البطاقة فوق ما أمامك، وتتأخّر قليلًا إن كنت في مكالمة أو تشاهد فيديو'],
                    ['bubble', 'فقاعة صغيرة', 'دائرة على طرف الشاشة في موعدها، ولو كنت تشاهد فيديو؛ المسها لتقرأ البطاقة؛ وإن سحبتها إلى الأسفل دون قراءتها عادت مرة واحدة بعد ساعتين'],
                  ] as const).map(([m, t, d]) => (
                    <label key={m} className={'pm' + ((settings.popupMode === 'bubble' ? 'bubble' : 'full') === m ? ' on' : '')}>
                      <input type="radio" name="pmode" checked={(settings.popupMode === 'bubble' ? 'bubble' : 'full') === m} onChange={() => setSettings({ ...settings, popupMode: m })} />
                      <span><b>{t}</b><small>{d}</small></span>
                    </label>
                  ))}
                  <p className="muted small">والإشعار يصلك في موعده في كل الحالات.</p>
                </div>
              )}
              {isNative && settings.popupOn !== false && overlay === false && (
                <div className="perm">
                  <p>لتظهر البطاقة على شاشتك، اسمح بـ{sysAr('overlay')}، ثم ارجع إلى التطبيق.</p>
                  <SysLine k="overlay" />
                  <button className="primary" onClick={() => void PhoneSettings.openOverlaySettings().catch(() => {})}>اضغط هنا للسماح</button>
                </div>
              )}
              {isNative && settings.popupOn !== false && maker === 'xiaomi' && (bgPopup === 'denied' || (bgPopup !== 'allowed' && !bgVisited)) && (
                <div className="perm">
                  <p>وفي هواتف شاومي إذن إضافي لتظهر البطاقة وأنت في تطبيق آخر: {sysAr('bgPopup')}، ثم ارجع إلى التطبيق.</p>
                  <SysLine k="bgPopup" />
                  <button className="ghost" onClick={() => { setBgVisited(true); save('bgPopupVisited', true); void PhoneSettings.openPopupPermissions().catch(() => {}); }}>اضغط هنا للسماح</button>
                </div>
              )}
              <button className="ghost" onClick={() => void previewPopup()}>جرّبها الآن</button>
            </Frame>
            <Frame title="أوقات البطاقات" fold="times" sum={<bdi dir="ltr">{times.map(fmt).join(' · ')}</bdi>}>
              {(['الصباح', 'الظهر', 'المساء'] as const).map((name, k) => (
                <TimeRow key={k} label={name} m={times[k]} min={RANGES[k][0]} max={RANGES[k][1]} onChange={(m) => { const t = [...times]; t[k] = m; setSettings({ ...settings, times: t }); }} />
              ))}
              {settings.times && settings.times.some((m, k) => m !== TIMES[k]) && <button className="linkbtn" onClick={() => setSettings({ ...settings, times: undefined })}>الأوقات الأصلية: {TIMES.map(fmt).join(' و ')}</button>}
              <p className="muted small">لكل بطاقة وقتها: الصباح بين 6:00 و11:30، والظهر بين 12:00 و17:30، والمساء بين 18:00 و23:00.</p>
            </Frame>
            <Frame title="المهام الخفيّة" fold="tasks" sum={settings.taskOn === false ? 'مطفأة' : settings.taskAt == null ? 'في وقت مختلف كل يوم' : `كل يوم في ${fmt(settings.taskAt)}`}>
              <label className="row">
                <span><b>مهمة خير صغيرة كل يوم</b><small>بينك وبين الله، تصلك في إشعار هادئ بلا صوت، وبجانبها «فعلتُها»</small></span>
                <input type="checkbox" checked={settings.taskOn !== false} onChange={(e) => setSettings({ ...settings, taskOn: e.target.checked })} />
              </label>
              {settings.taskOn !== false && (
                <div className="pmode" role="radiogroup" aria-label="متى تصلك المهمة؟">
                  <p className="muted small">متى تصلك؟</p>
                  <label className={'pm' + (settings.taskAt == null ? ' on' : '')}>
                    <input type="radio" name="tmode" checked={settings.taskAt == null} onChange={() => setSettings({ ...settings, taskAt: null })} />
                    <span><b>في وقت مختلف كل يوم</b><small>بين 8:00 و18:00، بعيدًا عن أوقات البطاقات، ليتّسع يومك لفعلها</small></span>
                  </label>
                  <label className={'pm' + (settings.taskAt != null ? ' on' : '')}>
                    <input type="radio" name="tmode" checked={settings.taskAt != null} onChange={() => setSettings({ ...settings, taskAt: 8 * 60 })} />
                    <span><b>في وقت ثابت</b><small>تختار ساعته</small></span>
                  </label>
                  {settings.taskAt != null && <TimeRow label="الوقت" m={settings.taskAt} min={TASK_FIXED[0]} max={TASK_FIXED[1]} onChange={(m) => setSettings({ ...settings, taskAt: m })} />}
                </div>
              )}
            </Frame>
            {isNative && (
              <Frame title="الصلاة على النبي ﷺ بالصوت" fold="salawat" sum={settings.salawatOn ? `${EVERY.find((e) => e[0] === (settings.salawatEvery ?? 60))?.[1] ?? 'كل ساعة'}، من ${fmt(settings.salawatFrom ?? 480)} إلى ${fmt(settings.salawatTo ?? 1320)}` : 'مطفأة'}>
                <label className="row">
                  <span><b>تسمع الصلاة على النبي ﷺ من حين لآخر</b><small>صوت قصير لتصلّي عليه معه؛ لا يُسمع والهاتف صامت أو على الاهتزاز، ولا أثناء مكالمة</small></span>
                  <input type="checkbox" checked={!!settings.salawatOn} onChange={(e) => setSettings({ ...settings, salawatOn: e.target.checked })} />
                </label>
                {settings.salawatOn && (
                  <>
                    <p className="muted small">كم مرة؟</p>
                    <div className="chips3">
                      {EVERY.map(([m, t]) => <button key={m} className={(settings.salawatEvery ?? 60) === m ? 'on' : ''} onClick={() => setSettings({ ...settings, salawatEvery: m })}>{t}</button>)}
                    </div>
                    <TimeRow label="من الساعة" m={settings.salawatFrom ?? 480} min={5 * 60} max={(settings.salawatTo ?? 1320) - 60} onChange={(m) => setSettings({ ...settings, salawatFrom: m })} />
                    <TimeRow label="إلى الساعة" m={settings.salawatTo ?? 1320} min={(settings.salawatFrom ?? 480) + 60} max={23 * 60 + 45} onChange={(m) => setSettings({ ...settings, salawatTo: m })} />
                    <p className="muted small">الصيغة</p>
                    <div className="pmode" role="radiogroup" aria-label="الصيغة">
                      {VOICES.map((v, k) => (
                        <label key={k} className={'pm' + ((settings.salawatVoice ?? 1) === k + 1 ? ' on' : '')}>
                          <input type="radio" name="svoice" checked={(settings.salawatVoice ?? 1) === k + 1} onChange={() => setSettings({ ...settings, salawatVoice: k + 1 })} />
                          <span><b>{v}</b></span>
                          <button className="ghost small" onClick={(e) => { e.preventDefault(); void PhoneSettings.playSalawat({ voice: k + 1 }).catch(() => {}); }}>استمع</button>
                        </label>
                      ))}
                    </div>
                    <p className="muted small">الصوت بمستوى صوت الإشعارات في هاتفك.</p>
                  </>
                )}
              </Frame>
            )}
            {isNative && widget && firstRun && (
              <Frame title="زرّ الصلاة على شاشتك الرئيسية" fold="widget" sum={widget.placed && !widget.hidden ? 'موضوع على شاشتك ✓' : 'غير موضوع'}>
                <p className="muted small">اضغطه كلما صلّيت على النبي ﷺ، ومعه آية أو حديث يتبدّل ثلاث مرات في اليوم.</p>
                {widget.placed && !widget.hidden ? <p className="sline">✓ موضوع على شاشتك الرئيسية</p> : <button className="ghost" onClick={() => void widgetOn(widget, setWidget, say)}>ضعه على شاشتي</button>}
              </Frame>
            )}
            {firstRun && <button className="primary startbtn" onClick={() => { setFirstRun(false); if (maker !== 'normal') donePhoneStep(); setTab('feed'); }}>ابدأ الآن ✦ وصلِّ عليه ﷺ</button>}
            <button className="helplink" onClick={() => setSub('help')}>لا تصلك البطاقات؟ المساعدة وتجربة الإشعارات ‹</button>
          </section>
          </FoldCtx.Provider>
        )}

        {tab === 'settings' && sub === 'help' && (
          <section className="page settings">
            <button className="backbtn" onClick={() => setSub('main')}>› الإعدادات</button>
            <h1><span>✦</span> المساعدة <span>✦</span></h1>
            <Frame title="تجربة الإشعارات">
              {!isNative && (<button className="ghost" onClick={async () => {
                if (!(await askPermission())) { say(isNative ? 'فعّل الإشعارات أولًا من إعدادات الهاتف.' : 'فعّل الإشعارات أولًا في المتصفح.'); return; }
                say((await showCard(feed[0]?.c ?? cards[0])) ?? 'أُرسل إشعار تجريبي.');
              }}>إشعار تجريبي الآن</button>)}
              {isNative && (
                <><button className="ghost" onClick={async () => { await askPermission().catch(() => false); setDiag(['…']); const d = await diagnose(feed[0]?.c ?? cards[0]); if (maker === 'xiaomi') d.splice(2, 0, `إذن شاومي للنوافذ: ${(await PhoneSettings.bgPopupState().catch(() => ({ state: 'خطأ' }))).state}`); const ps = await PhoneSettings.popupState().catch(() => null); if (ps) d.push(`حالة الهاتف الآن للنافذة: ${ps.dnd ? '«عدم الإزعاج» (لا تظهر)' : ps.bubble ? (ps.ringing ? 'الهاتف يرنّ (تتأخّر)' : 'لا مانع (الفقاعة تظهر في وقتها)') : ps.inCall ? 'مكالمة (تتأخّر)' : ps.media ? 'فيديو أو صوت يعمل (تتأخّر)' : 'لا مانع'}`); if (settings.popupOn !== false && overlay !== false) { const c = cardFor(pool, dayNo + 1, 1) ?? cards[0]; await PhoneSettings.testPopup({ json: popupJson(c, 1, byId.get(c.id)?.n ?? 0), cardId: c.id }).catch(() => {}); d.push(`تجربة البطاقة على الشاشة: بعد دقيقة (${settings.popupMode === 'bubble' ? 'فقاعة صغيرة' : 'نافذة كاملة'})`); } setDiag(d); }}>فحص الإشعارات<small className="btnnote">يأتيك الإشعار بعد دقيقة</small></button>
                <p className="muted small">يرسل بعد دقيقة إشعارًا ومعه البطاقة على شاشتك إن كانت مفعّلة، ويعرض الآن حالة هاتفك.</p></>
              )}
              {isNative && settings.notifyOn && planned !== null && <p className="muted small">إشعارات مجدولة للأيام الثلاثين القادمة: {planned}</p>}
              {diag && <pre className="diag">{diag.join('\n')}</pre>}
            </Frame>
            {isNative && (maker !== 'normal' || exact === false) && (
              <Frame title="إن لم تصل البطاقات">
                {maker !== 'normal' && <button className="ghost" onClick={() => setGuide(true)}>لتصل البطاقات والتطبيق مغلق</button>}
                {maker === 'xiaomi' && <button className="ghost" onClick={() => void PhoneSettings.openPopupPermissions().catch(() => {})}>لا تظهر البطاقة على الشاشة؟ إذن شاومي للنوافذ</button>}
                {exact === false && (
                  <button className="ghost" onClick={async () => { const ok = await askExact().catch(() => false); setExact(ok); say(ok ? 'ستصل البطاقات في وقتها بالضبط.' : 'ستبقى المواعيد تقريبية، وقد تتأخر البطاقة دقائق قليلة.'); }}>
                    لتصل في وقتها بالضبط: اسمح بـ<Sys k="alarms" />
                  </button>
                )}
              </Frame>
            )}
            <div className="fzline"><span>حجم خط البطاقات</span>
                <button className="ghost" dir="ltr" aria-label="تصغير الخط" disabled={(settings.fontScale ?? 1) <= FZ[0]} onClick={() => setSettings({ ...settings, fontScale: stepFz(settings.fontScale, -1) })}>A−</button>
                <output>{Math.round((settings.fontScale ?? 1) * 100)}٪</output>
                <button className="ghost" dir="ltr" aria-label="تكبير الخط" disabled={(settings.fontScale ?? 1) >= FZ[FZ.length - 1]} onClick={() => setSettings({ ...settings, fontScale: stepFz(settings.fontScale, 1) })}>A+</button>
              </div>
            <Frame title="كيف تعمل الإشعارات؟">
              <p>{isNative
                ? `يُجهّز التطبيق مواعيد بطاقات الأيام الثلاثين القادمة، ويجدّدها كلما فتحته، فتصلك البطاقات ولو كان مغلقًا. وفي هواتف شاومي وهواوي وأوبو: فعّل ${sysText('autostart')} إن وجدته، واجعل ${sysText('battery')} على ${sysText('noRestrict')}، وإلا فقد تتأخر البطاقات أو لا تصل.`
                : 'في المتصفح لا تصل الإشعارات إلا والتطبيق مفتوح. أما وصولها والتطبيق مغلق فيحتاج إلى نسخة الهاتف.'}</p>
              {isNative && <p className="muted small">ولتغيير صوت الإشعارات أو طريقة ظهورها: إعدادات الهاتف ← التطبيقات ← «حبيبنا» ← الإشعارات.</p>}
            </Frame>
          </section>
        )}
      </main>

      {tab === 'feed' && pool.length > 0 && <PrayFab faded={scrolling} count={prayToday} onTap={tapPray} />}

      <nav className="tabs">
        {TABS.map((t) => (
          <button key={t.id} className={tab === t.id ? 'on' : ''} onClick={() => { setTab(t.id); setSub('main'); }}>
            <i>{t.icon}</i>{t.label}
          </button>
        ))}
      </nav>

      {zoom && <Zoom z={zoom} onClose={() => setZoom(null)} />}
      {quiz && (
        <div className="modal qmodal">
          <Quiz items={quiz} streak={qStreak} favs={favs} onFav={toggleFav} onFinish={finishQuiz} onClose={() => setQuiz(null)} />
        </div>
      )}
      {open && (
        <div className="modal" onClick={() => setOpen(null)}>
          <div className="sheet" onClick={(e) => e.stopPropagation()}>
            <CardBlock c={open} fav={favs.includes(open.id)} onFav={() => toggleFav(open.id)} onShare={() => doShare(open)} />
            <button className="ghost" onClick={() => setOpen(null)}>إغلاق</button>
          </div>
        </div>
      )}
      {welcome !== 0 && (
        <div className="modal wmodal">
          <div className="wcard">
            <Corner className="corner tl" /><Corner className="corner tr" /><Corner className="corner bl" /><Corner className="corner br" />
            <div className="winner">
              {welcome === 1 ? (
                <>
                  <div className="logo"><Mihrab /><span className="name">محمد<small>ﷺ</small></span></div>
                  <h2>حبيبنا</h2>
                  <p className="tagline">مواقف صغيرة .. تكشف لك عظمة شخصيته ﷺ</p>
                  <Divider />
                  <p>مواقف قصيرة موثّقة من السنة، تُقرّبك منه ﷺ وتزيدك له حبًّا.</p>
                  <p><b>لا تحتاج إلى البحث عنها؛ تصلك كل يوم ثلاث بطاقات:</b></p>
                  <ul className="wtimes">
                    <li><b>{fmt(times[0])}</b><span>من ملامحه ﷺ وحياته اليومية، أو من مواقفه</span></li>
                    <li><b>{fmt(times[1])}</b><span>موقف من مواقفه وأخلاقه</span></li>
                    <li><b>{fmt(times[2])}</b><span>موقف آخر تختم به يومك</span></li>
                  </ul>
                  <p className="wquiz">ومن حين لآخر تذكير بالصلاة عليه ﷺ، وكل ثلاثة أيام بطاقة برسمٍ توضيحي أو خريطة،<br />وكل أحد مراجعة قصيرة لما مرّ بك من بطاقات الأسبوع ✦</p>
                  <button className="primary" onClick={() => (settings.notifyOn ? closeWelcome(true) : setWelcome(2))}>{settings.notifyOn ? 'ابدأ' : 'التالي'}</button>
                </>
              ) : (
                <>
                  <h2>إذن واحد فقط</h2>
                  <p>لننبّهك حين يحين موعد البطاقة، ثلاث مرات في اليوم لا أكثر.</p>
                  <div className="safe">
                    <p>«حبيبنا» لا يطلب حسابًا ولا رقم هاتف، ولا يصل إلى رسائلك أو صورك أو جهات اتصالك، ولا يجمع عنك أي معلومة. ويمكنك إيقافها متى شئت من إعدادات الهاتف.</p>
                  </div>
                  <p className="muted small">بعد الضغط ستظهر لك رسالة من الهاتف؛ اختر فيها <Sys k="allow" />.</p>
                  <button className="primary" onClick={async () => { if (await enableNotify()) closeWelcome(true); }}>فعّل الإشعارات</button>
                  <button className="linkbtn" onClick={() => closeWelcome(false)}>لاحقًا</button>
                </>
              )}
              <div className="wdots"><i className={welcome === 1 ? 'on' : ''} /><i className={welcome === 2 ? 'on' : ''} /></div>
            </div>
          </div>
        </div>
      )}
      {guide && (
        <div className="modal" onClick={() => setGuide(false)}>
          <div className="sheet guide" onClick={(e) => e.stopPropagation()}>
            <h2>لتصلك البطاقات والتطبيق مغلق</h2>
            <p className="muted small">يكفي أن تغيّر مرةً واحدة في إعدادات «حبيبنا»:</p>
            {maker === 'huawei' ? <HuaweiSteps /> : (
            <ul className="steps">
              <li><Sys k="battery" /> ← <Sys k="noRestrict" /></li>
              <li><Sys k="autostart" /> ← فعّله إن وجدته</li>
            </ul>)}
            {(maker === 'xiaomi' || maker === 'huawei') && <button className="primary" onClick={() => void PhoneSettings.openAutostart().catch(() => {})}>فتح <Sys k="autostart" /></button>}
            <button className={maker === 'xiaomi' || maker === 'huawei' ? 'ghost' : 'primary'} onClick={() => void PhoneSettings.openAppSettings().catch(() => {})}>افتح إعدادات الهاتف</button>
            <p className="muted small">ثم جرّب «تجربة إشعار بعد دقيقة» وأغلق التطبيق.</p>
            <button className="ghost" onClick={() => setGuide(false)}>تم</button>
          </div>
        </div>
      )}
      {filterOpen && (
        <div className="modal" onClick={() => setFilterOpen(false)}>
          <div className="sheet filter" onClick={(e) => e.stopPropagation()}>
            <h2>أنواع البطاقات</h2>
            <p className="muted small">اختر ما تريد أن يظهر لك في التتابع</p>
            <div className="chips">
              {chapters.map((ch) => (
                <button key={ch} className={'fchip' + (hidden.includes(ch) ? '' : ' on')} onClick={() => toggleChapter(ch)}>
                  <b aria-hidden="true">{markOf(ch)}</b> {ch}
                </button>
              ))}
            </div>
            <div className="frow">
              <button className="ghost" onClick={() => setHidden([])}>إظهار الكل</button>
              <button className="primary" onClick={() => setFilterOpen(false)}>تم</button>
            </div>
          </div>
        </div>
      )}
      {previewSrc && <iframe className="popframe" title="تجربة البطاقة" src={previewSrc} />}
      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  );
}

/** خطوات هواوي التي نجحت مع صديق المستخدم (2026-11-02) */
function HuaweiSteps() {
  return (
    <ul className="steps">
      <li><Sys k="hwBattery" /> ← <Sys k="hwLaunch" /> ← «حبيبنا»</li>
      <li>أوقف <Sys k="hwAuto" /></li>
      <li>فعّل الخيارات الثلاثة: <Sys k="hwOptions" /></li>
    </ul>
  );
}

/** سطر وقت بزرّين −/+ بخطوة ربع ساعة داخل مجاله (أوضح من منتقي الوقت في الهاتف) */
/** الصلاة على النبي ﷺ بالصوت: التكرار والصيغ (ملف res/raw/salawat_N لكل صيغة) */
const EVERY: [number, string][] = [[30, 'كل نصف ساعة'], [60, 'كل ساعة'], [120, 'كل ساعتين']];
const VOICES = ['اللهم صلِّ وسلِّم على نبيّنا محمد', 'اللهم صلِّ على محمد وعلى آل محمد', 'اللهم صلِّ وسلِّم وبارك على سيدنا محمد'];

function TimeRow({ label, m, min, max, onChange }: { label: string; m: number; min: number; max: number; onChange: (m: number) => void }) {
  const step = (d: number) => onChange(Math.min(max, Math.max(min, Math.round((m + d) / 15) * 15)));
  return (
    <div className="adjrow trow">
      <span>{label}</span>
      <button onClick={() => step(-15)} disabled={m <= min} aria-label="ربع ساعة أبكر">−</button>
      <b dir="ltr">{fmt(m)}</b>
      <button onClick={() => step(15)} disabled={m >= max} aria-label="ربع ساعة أبعد">+</button>
    </div>
  );
}

/** زرّ النهار/الليل (3.41، طلب المستخدم): بلا كتابة، ويغلب وضع الهاتف بعد أول ضغطة */
/** يضع «زرّ الصلاة» على الشاشة الرئيسية أو يُظهره إن كان مخفيًّا */
async function widgetOn(w: { placed: boolean; canPin: boolean; hidden?: boolean }, set: (w: { placed: boolean; canPin: boolean; hidden?: boolean }) => void, say: (m: string, ms?: number) => void) {
  await PhoneSettings.setWidgetHidden({ hidden: false }).catch(() => {});
  if (w.placed) { set({ ...w, hidden: false }); return; }
  const r = await PhoneSettings.pinWidget({ kind: 'strip' }).catch(() => ({ asked: false }));
  if (!r.asked) say('اضغط ضغطًا طويلًا على مكان فارغ في الشاشة الرئيسية، ثم اختر الأدوات (Widgets)، ثم «حبيبنا»', 6000);
  // يُقرأ الوضع بعد أن يوافق صاحب الهاتف
  for (const ms of [3000, 7000, 12000]) window.setTimeout(() => PhoneSettings.widgetState().then(set).catch(() => {}), ms);
}

/** مفتاح «زرّ الصلاة على شاشتك الرئيسية» بجانب زرّ الليل والنهار (قرار المستخدم 2026-11-10) */
function WidgetToggle({ widget, onChange, say }: { widget: { placed: boolean; canPin: boolean; hidden?: boolean }; onChange: (w: { placed: boolean; canPin: boolean; hidden?: boolean }) => void; say: (m: string, ms?: number) => void }) {
  const on = widget.placed && !widget.hidden;
  const flip = async () => {
    if (!on) { await widgetOn(widget, onChange, say); return; }
    await PhoneSettings.setWidgetHidden({ hidden: true }).catch(() => {});
    onChange({ ...widget, hidden: true });
    say('أخفينا زرّ الصلاة من شاشتك ✦ ولإزالة مكانه نهائيًّا: اضغط عليه ضغطًا طويلًا في الشاشة الرئيسية، ثم اختر الإزالة', 7000);
  };
  return (
    <button className={'wtoggle' + (on ? ' on' : '')} onClick={() => { void flip(); }} aria-label={on ? 'إخفاء زرّ الصلاة من الشاشة الرئيسية' : 'وضع زرّ الصلاة على الشاشة الرئيسية'}>
      <span className="knob">ﷺ</span>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="6" y="2.5" width="12" height="19" rx="2.5" /><path d="M10.5 18.5h3" /></svg>
    </button>
  );
}

function ThemeToggle() {
  const sys = () => window.matchMedia?.('(prefers-color-scheme: dark)').matches;
  const [mode, setMode] = useState<'light' | 'dark' | null>(() => { try { const v = localStorage.getItem('theme'); return v === 'light' || v === 'dark' ? v : null; } catch { return null; } });
  const dark = mode ? mode === 'dark' : !!sys();
  useEffect(() => { if (mode) document.documentElement.dataset.theme = mode; else delete document.documentElement.dataset.theme; }, [mode]);
  const flip = () => { const m = dark ? 'light' : 'dark'; setMode(m); try { localStorage.setItem('theme', m); } catch { /* */ } };
  return (
    <button className={'themebtn' + (dark ? ' dark' : '')} onClick={flip} aria-label={dark ? 'المظهر النهاري' : 'المظهر الليلي'}>
      <span className="knob" />
      <svg className={dark ? '' : 'on'} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="12" cy="12" r="4.5" /><path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8" /></svg>
      <svg className={dark ? 'on' : ''} viewBox="0 0 24 24" fill="currentColor"><path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z" /></svg>
    </button>
  );
}

// التاريخ الميلادي والهجري تحت «حبيبنا»: يدخل من اليسار ويخرج من اليمين مرتين (أوّل الجملة العربية أولًا، اقتراح صديق المستخدم 2026-11-17)، ثم يستقرّ في الوسط
// خط الصلاة القادمة و«سنن الأيام» تحت التاريخ (تجربة للمستخدم 2026-11-12؛ القرارات في CLAUDE.md)
const Pulse = () => (
  <svg className="pglyph" width="46" height="16" viewBox="0 0 46 16" aria-hidden="true"><path d="M46 10 H28 l-3 -8 l-4 13 l-3 -5 H0" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" /></svg>
);
const prayerChanged = () => window.dispatchEvent(new Event('hb-prayer'));
function usePrayerSel() {
  const [sel, setSel] = useState<PrayerSel | null>(() => loadSel());
  const [adj, setAdj] = useState<Adj>(() => loadAdj());
  useEffect(() => {
    const f = () => { setSel(loadSel()); setAdj(loadAdj()); };
    window.addEventListener('hb-prayer', f);
    return () => window.removeEventListener('hb-prayer', f);
  }, []);
  return { sel, adj };
}
function PrayerLine({ fix, onSettings, task }: { fix: Record<string, Record<string, string>>; onSettings: () => void; task?: React.ReactNode }) {
  const { sel, adj } = usePrayerSel();
  const [now, setNow] = useState(() => new Date());
  const [pick, setPick] = useState(false);
  const [rot, setRot] = useState(0);
  const [show, setShow] = useState<Sunna | null>(null);
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 20_000); return () => clearInterval(t); }, []);
  const days = useMemo(() => sunanFor(now, fix), [now.toDateString(), JSON.stringify(fix)]); // eslint-disable-line react-hooks/exhaustive-deps
  // تذكير الوقت (أذكار الصباح، الضحى، أذكار المساء، الوتر) هو نفسه في الشريط على الشاشة الرئيسية؛ وأيام السنن قبله (2026-11-16)
  const plan = useMemo(() => { const y = new Date(now); y.setDate(y.getDate() - 1); return stripPlan(stripLines(), sel, adj, fix, y, 2); },
    [now.toDateString(), JSON.stringify(fix), JSON.stringify(sel), JSON.stringify(adj)]); // eslint-disable-line react-hooks/exhaustive-deps
  const cur = stripNow(plan, now.getTime());
  const timed: Sunna | null = cur && ['morning', 'duha', 'evening', 'witr'].includes(cur.kind)
    ? { id: 't-' + cur.at, line: cur.t.replace(/^﴿|﴾$/g, ''), matn: cur.full ?? '', narr: '', source: (cur.t.startsWith('﴿') ? 'سورة ' : '') + cur.s, grade: cur.g ?? '' } : null;
  // «كن مثله ﷺ» سنّة اليوم، ثم اسم من أهل بيته ﷺ واسم من أصحابه، بلا لمس؛ فالسطر يتبادل دائمًا (قرارات المستخدم 2026-11-19)
  const extra = [{ h: 'كن مثله ﷺ', t: kunFor(now)[0] }, ...ahlFor(now)].filter((x) => x.t)
    .map((x, i): Sunna => ({ id: 'x' + i, head: x.h, line: x.t, matn: '', narr: '', source: '', grade: '' }));
  const sunan = [...days, ...(timed ? [timed] : []), ...extra];
  // المهمة (إن لم تُنجز) أولًا، ثم السنن وتذكير الوقت، تتبادل كل سبع ثوانٍ
  const slots = sunan.length + (task ? 1 : 0);
  useEffect(() => { if (slots < 2) return; const t = setInterval(() => setRot((r) => r + 1), 7000); return () => clearInterval(t); }, [slots]);
  const n = sel ? nextPrayer(sel, now, adj) : null;
  // اهتزاز خفيف لحظة دخول الوقت والتطبيق مفتوح (طلب المستخدم 2026-11-19)؛ لا عند فتحه والوقت قد دخل
  const wasNow = useRef<string | null>(null);
  useEffect(() => {
    const k = n?.now ? n.p + n.at.getTime() : '';
    if (wasNow.current !== null && k && k !== wasNow.current) { if (isNative) void Haptics.impact({ style: ImpactStyle.Medium }).catch(() => {}); else try { navigator.vibrate?.(40); } catch { /* */ } }
    wasNow.current = k;
  }, [n?.now, n?.p, n?.at.getTime()]); // eslint-disable-line react-hooks/exhaustive-deps
  const idx = slots ? rot % slots : 0;
  const showTask = !!task && idx === 0;
  const su = !showTask && sunan.length ? sunan[(idx - (task ? 1 : 0) + sunan.length) % sunan.length] : null;
  return (
    <>
      <div className={'pline' + (n?.now ? ' now' : '')} role="button" onClick={() => setPick(true)}>
        <Pulse />
        {n ? (n.now ? <span><b>حان الآن موعد صلاة {PNAME[n.p]}</b></span> : <span><b>{PNAME[n.p]}</b> {untilText(n.at.getTime() - now.getTime())}</span>) : <span>مواقيت الصلاة</span>}
        {!sel?.city && <u>حدّد مدينتك</u>}
        <Pulse />
        <button className="pgear" aria-label="إعدادات المواقيت" onClick={(e) => { e.stopPropagation(); onSettings(); }}>⚙</button>
      </div>
      {n?.p === 'fajr' && isRamadan(now, fix) && <p className="pnote">هذا وقت الصلاة، لا وقت الإمساك</p>}
      {showTask && task}
      {su && (su.head
        ? <p key={su.id} className="sunna kun"><b>{su.head}</b> {su.line}</p>
        : <button key={su.id} className="sunna" onClick={() => setShow(su)}>✦ {su.line}</button>)}
      {show && (
        <div className="modal" onClick={() => setShow(null)}>
          <div className="psheet" onClick={(e) => e.stopPropagation()}>
            <h3>{show.line}</h3>
            {show.narr && <p className="pnarr">عن {show.narr}</p>}
            {show.matn && <p className="pmatn">{show.matn}</p>}
            <p className="psrc">المصدر: {show.source}{show.grade && <><br /><small>{show.grade}</small></>}</p>
            <button className="ghost" onClick={() => setShow(null)}>رجوع</button>
          </div>
        </div>
      )}
      {pick && <CityPicker onClose={() => setPick(false)} />}
    </>
  );
}
function CityPicker({ onClose }: { onClose: () => void }) {
  const cur = loadSel();
  const [gid, setGid] = useState<string | null>(cur?.group ?? null);
  const [q, setQ] = useState('');
  const norm = (x: string) => x.replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي');
  const g = GROUPS.find((x) => x.id === gid);
  const choose = (s: PrayerSel) => { saveSel(s); prayerChanged(); onClose(); };
  const hits = q.trim() ? GROUPS.flatMap((x) => x.cities.filter((c) => norm(c[0]).includes(norm(q.trim()))).map((c) => ({ g: x, c }))) : [];
  return (
    <div className="modal" onClick={onClose}>
      <div className="psheet city" onClick={(e) => e.stopPropagation()}>
        <h3>اختر مدينتك</h3>
        <p className="psub">لحساب مواقيت الصلاة في هاتفك، بلا إذن الموقع</p>
        <input className="psearch" placeholder="ابحث عن مدينتك…" value={q} onChange={(e) => setQ(e.target.value)} />
        {q.trim() ? (
          <div className="cgrid">{hits.length ? hits.map(({ g: x, c }) => <button key={x.id + c[0]} onClick={() => choose({ group: x.id, city: c[0] })}>{c[0]}<small>{x.name}</small></button>) : <p className="psub">لم نجدها؛ اختر أقرب مدينة إليك</p>}</div>
        ) : g ? (
          <>
            <p className="pgname">{g.name}</p>
            <div className="cgrid">
              {g.cities.map((c) => <button key={c[0]} className={cur?.city === c[0] && cur.group === g.id ? 'on' : undefined} onClick={() => choose({ group: g.id, city: c[0] })}>{c[0]}</button>)}
              <button className={cur?.group === g.id && !cur.city ? 'on' : undefined} onClick={() => choose({ group: g.id })}>{g.name} عمومًا</button>
            </div>
            <button className="linkbtn" onClick={() => setGid(null)}>بلد آخر ›</button>
          </>
        ) : (
          <div className="cgrid">{GROUPS.map((x) => <button key={x.id} onClick={() => setGid(x.id)}>{x.name}</button>)}</div>
        )}
        <p className="psub">والعبرة بأذان بلدك</p>
      </div>
    </div>
  );
}
function PrayerSettings() {
  const { sel, adj } = usePrayerSel();
  const [pick, setPick] = useState(false);
  const g = sel ? GROUPS.find((x) => x.id === sel.group) : undefined;
  const t = sel ? dayTimes(sel, new Date(), adj) : null;
  const step = (p: Prayer, d: number) => { const a = { ...adj, [p]: Math.max(-30, Math.min(30, (adj[p] ?? 0) + d)) }; saveAdj(a); prayerChanged(); };
  return (
    <Frame title="مواقيت الصلاة" fold="prayer" sum={g ? (sel?.city ? sel.city : `${g.name} عمومًا`) : 'اختر مدينتك'}>
      <button className="ghost" onClick={() => setPick(true)}>{g ? (sel?.city ? `${sel.city}، ${g.name}` : `${g.name} عمومًا`) : 'اختر مدينتك'} — تغيير</button>
      {t && (
        <>
          <p className="sline">اضبط المواقيت على أذان مسجدك</p>
          <div className="adj">
            {PRAYERS.map((p) => (
              <div key={p} className="adjrow">
                <span>{PNAME[p]}</span><b>{hhmm(t[p])}</b>
                <button onClick={() => step(p, -1)} aria-label="دقيقة إلى الوراء">−</button>
                <small dir="ltr">{adj[p] ? (adj[p]! > 0 ? '+' : '−') + Math.abs(adj[p]!) : '0'}</small>
                <button onClick={() => step(p, 1)} aria-label="دقيقة إلى الأمام">+</button>
              </div>
            ))}
          </div>
          <p className="sline">{g?.tn ? 'حسب طريقة الحساب في تونس.' : 'حسب أكثر طرق الحساب تأخّرًا في الفجر والعشاء.'} والعبرة بأذان بلدك.</p>
        </>
      )}
      {pick && <CityPicker onClose={() => setPick(false)} />}
    </Frame>
  );
}

/** التاريخ الهجري في الإعدادات (طلب المستخدم 2026-12-16: ضغط خطأً في سؤال الشهر ولم يجد ما يصحّحه به):
 *  «يوم قبل / يوم بعد» تنقل بداية الشهر الحالي في هاتفه وحده (hijriUser، يغلب الرسمي)، و«كما يحسبه التطبيق» يمحو ضبطه */
function HijriSettings() {
  type H = Record<string, Record<string, string>>;
  const [, setTick] = useState(0);
  useEffect(() => { const f = () => setTick((x) => x + 1); window.addEventListener('hb-prayer', f); return () => window.removeEventListener('hb-prayer', f); }, []);
  const now = new Date();
  const d = hijriToday(now, hijriAll());
  if (!d.hijri) return null;
  const user = load<H>('hijriUser', {});
  const touched = Object.values(user).some((m) => Object.keys(m).length) || Object.values(load<H>('hijriMine', {})).some((m) => Object.keys(m).length);
  const changed = () => window.dispatchEvent(new Event('hb-prayer'));
  const set = (delta: number) => {
    const r = hijriShift(now, hijriAll(), delta);
    if (!r) return;
    save('hijriUser', { ...user, [r.cc]: { ...(user[r.cc] ?? {}), [r.key]: r.start } }); changed();
  };
  const reset = () => { save('hijriUser', {}); save('hijriMine', {}); changed(); };
  return (
    <Frame title="التاريخ الهجري" fold="hijri" sum={d.hijri}>
      <p className="sline">إن خالف ما أُعلن في بلدك فصحّحه هنا</p>
      <div className="hadj">
        <button className="ghost" onClick={() => set(-1)}>يوم قبل</button>
        <b>{d.hijri}</b>
        <button className="ghost" onClick={() => set(1)}>يوم بعد</button>
      </div>
      {touched && <button className="linkbtn" onClick={reset}>كما يحسبه التطبيق</button>}
    </Frame>
  );
}

function DateTicker({ onSettings, task }: { onSettings: () => void; task?: React.ReactNode }) {
  type H = Record<string, Record<string, string>>;
  // ما اختاره صاحب الهاتف في سؤال الشهر، والرسمي فوقه، وضبطه من الإعدادات فوق الكل (hijriAll)
  const [mine, setMine] = useState<H>(() => load<H>('hijriMine', {}));
  const [now, setNow] = useState(() => new Date());
  const [, setTick] = useState(0);
  const [asked, setAsked] = useState<string[]>(() => load<string[]>('hijriAsked', []));
  useEffect(() => {
    void loadHijri().then(() => setTick((x) => x + 1));
    const t = setInterval(() => setNow(new Date()), 60_000);
    const f = () => setTick((x) => x + 1);
    window.addEventListener('hb-prayer', f);
    return () => { clearInterval(t); window.removeEventListener('hb-prayer', f); };
  }, []);
  const fix = hijriAll();
  const d = hijriToday(now, fix);
  const ask = hijriAsk(now, fix);
  const showAsk = !!ask && !asked.includes(ask.id);
  const done = (id: string) => { const a = [...asked, id].slice(-24); setAsked(a); save('hijriAsked', a); };
  const choose = (start: string) => {
    if (!ask) return;
    const m = { ...mine, [ask.cc]: { ...(mine[ask.cc] ?? {}), [ask.key]: start } };
    setMine(m); save('hijriMine', m); done(ask.id); window.dispatchEvent(new Event('hb-prayer'));
  };
  return (
    <>
      <div className="dateline" aria-label={d.hijri ? d.greg + ' — ' + d.hijri : d.greg}>
        <span className="dtrack">{d.greg}{d.hijri && <><i>✦</i>{d.hijri}</>}</span>
      </div>
      <PrayerLine fix={fix} onSettings={onSettings} task={task} />
      {showAsk && ask && (
        <div className="hijriask">
          <p>هل اليوم في بلدك:</p>
          <div className="hopts">{ask.options.map((o) => <button key={o.start} className={o.start === ask.calc ? 'calc' : undefined} onClick={() => choose(o.start)}>{o.label}</button>)}</div>
          <button className="linkbtn" onClick={() => done(ask.id)}>لا أعرف</button>
        </div>
      )}
    </>
  );
}

// زرّ الصلاة العائم: مكانه الافتراضي تحت الإبهام لكل الناس، ومن أراد نقله ضغط عليه ضغطة طويلة ثم سحبه؛
// يُحفظ مكانه في الهاتف (fabPos: نسبة من عرض الصفحة وارتفاعها). الضغطة الطويلة تمنع اختلاط السحب بالعدّ.
function PrayFab({ faded, count, onTap }: { faded: boolean; count: number; onTap: (e: React.MouseEvent<HTMLButtonElement>) => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(() => load<{ x: number; y: number } | null>('fabPos', null));
  const [drag, setDrag] = useState(false);
  const st = useRef<{ timer?: number; sx: number; sy: number; moved: boolean; dragging: boolean; justDragged: boolean }>({ sx: 0, sy: 0, moved: false, dragging: false, justDragged: false });
  const place = (cx: number, cy: number) => {
    const b = ref.current, par = b?.offsetParent as HTMLElement | null;
    if (!b || !par) return;
    const r = par.getBoundingClientRect(), w = b.offsetWidth, h = b.offsetHeight;
    const x = Math.min(Math.max(cx - r.left, w / 2 + 4), r.width - w / 2 - 4);
    const y = Math.min(Math.max(cy - r.top, h / 2 + 4), r.height - h / 2 - 70); // لا يغطّي شريط التبويب
    setPos({ x: x / r.width, y: y / r.height });
  };
  const down = (e: React.PointerEvent) => {
    const s = st.current; s.sx = e.clientX; s.sy = e.clientY; s.moved = false; s.dragging = false;
    window.clearTimeout(s.timer);
    s.timer = window.setTimeout(() => {
      if (s.moved) return;
      s.dragging = true; setDrag(true);
      try { ref.current?.setPointerCapture(e.pointerId); } catch { /* */ }
      if (isNative) void Haptics.impact({ style: ImpactStyle.Heavy }).catch(() => {}); else try { navigator.vibrate?.(30); } catch { /* */ }
    }, 450);
  };
  const move = (e: React.PointerEvent) => {
    const s = st.current;
    if (s.dragging) { e.preventDefault(); place(e.clientX, e.clientY); return; }
    if (Math.abs(e.clientX - s.sx) + Math.abs(e.clientY - s.sy) > 10) { s.moved = true; window.clearTimeout(s.timer); }
  };
  const up = () => {
    const s = st.current; window.clearTimeout(s.timer);
    if (s.dragging) { s.dragging = false; s.justDragged = true; setDrag(false); setPos((p) => { if (p) save('fabPos', p); return p; }); }
  };
  const click = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (st.current.justDragged) { st.current.justDragged = false; return; }
    onTap(e);
  };
  const style: React.CSSProperties | undefined = pos ? { left: `${pos.x * 100}%`, top: `${pos.y * 100}%`, right: 'auto', bottom: 'auto', marginLeft: -36, marginTop: -36 } : undefined;
  return (
    <button ref={ref} className={'praytap prayfab' + (faded && !drag ? ' faded' : '') + (drag ? ' dragging' : '')} style={style} aria-label="صلِّ على النبي ﷺ"
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onContextMenu={(e) => e.preventDefault()} onClick={click}>
      <span className="sw">ﷺ</span><b className="fabn">{count}</b>
    </button>
  );
}
