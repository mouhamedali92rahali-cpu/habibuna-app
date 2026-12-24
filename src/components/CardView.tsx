import { useLayoutEffect, useRef } from 'react';
import type { CardData } from '../lib/types';
import { openZoom, type Art } from '../lib/art';
import { Corner, Divider, Mihrab } from './Ornaments';

const MARK: Record<string, string> = {
  'ضحكه': '☺', 'ملاطفاته': '❀', 'فرحه': '☀', 'ما يحبه': '♥', 'بكاؤه': '◌', 'وصاياه': '✎', 'الملامح والشكل': '◈', 'التواضع': '❖',
  'تعامله مع الخدم': '✦', 'رحمته بالأطفال': '✿', 'كرمه': '❂', 'رحمته بغير المسلمين': '☪', 'حبه لأمته': '♡', 'رحمته بأعدائه': '❋',
  'محبة الصحابة له': '❤', 'شجاعته': '⚔', 'حلمه ويُسره': '☘', 'رفقه وتعليمه': '✧', 'مع أهله': '⌂', 'مكانته وفضله': '★', 'قالوا عنه': '❝', 'مواقف من السيرة': '⚑', 'سيرته في سطور': '✪',
  'زهده': '◇', 'عبادته': '☾', 'رحمته بالحيوان': '✾', 'وفاؤه': '❁', 'صبره': '✥', 'دعاؤه لأصحابه': '✺',
  'رحمته ورأفته': '❦', 'حياته اليومية': '◎', 'الصلاة عليه': '❉', 'أهل بيته وأصحابه': '✤', 'كن مثله': '❀', 'من دلائل نبوّته': '✸', 'عدله وصدقه وأمانته': '⚖︎',
};
/** الراوي على سطر المصدر حين يُخفى زرّ نص الحديث، إلا إذا ذكرته البطاقة («قال معاذ») */
const narrOnCard = (c: CardData) => !!(c.same && c.hadith?.narrator && !/قالت? /.test(c.text.slice(0, 12)));

export const markOf = (chapter: string) => MARK[chapter] ?? '✦';

/** حجم الخط المختار (--fz)، وإن لم يتّسع له إطار البطاقة يصغر في هذه البطاقة وحدها حتى يتّسع، ولا يقلّ عن الحجم الأصلي */
function useFitText() {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    const inner = el?.querySelector<HTMLElement>('.inner');
    if (!el || !inner) return;
    // يصغّر الخط حتى يتّسع النص للإطار (حتى 78٪ إن لزم)، فلا يبقى في البطاقة تمرير داخلي يأخذ الإصبع بدل الصفحة
    // (ملاحظة المستخدم 2026-11-18: البطاقة الأولى كان نصّها يتحرّك داخلها). ويُعاد بعد تحميل الخطوط والرسم.
    const fit = () => {
      const base = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--fz')) || 1;
      let v = base;
      el.style.setProperty('--fz', String(v));
      const floor = Math.min(base, 0.78);
      while (v > floor && inner.scrollHeight > inner.clientHeight + 1) {
        v = Math.max(floor, Math.round((v - 0.03) * 100) / 100);
        el.style.setProperty('--fz', String(v));
      }
    };
    fit();
    void document.fonts?.ready.then(fit);
    const onLoad = () => fit();
    el.addEventListener('load', onLoad, true);
    const t = setTimeout(fit, 600);
    return () => { el.removeEventListener('load', onLoad, true); clearTimeout(t); };
  });
  return ref;
}

/** thumb: رسم البطاقة أو خريطتها صغيرًا داخل البطاقة بجانب المصدر (طلب المستخدم 2026-11-12: زرّ «صورة» لا ينتبه إليه الناس)؛ لمسه يكبّره */
export function CardFront({ card, thumb }: { card: CardData; thumb?: Art }) {
  const ref = useFitText();
  return (
    <div ref={ref} className={`card face front t-${card.theme}${card.long ? ' long' : ''}`}>
      <Corner className="corner tl" /><Corner className="corner tr" /><Corner className="corner bl" /><Corner className="corner br" />
      <div className="inner">
        <div className="kicker">{card.kick ? card.kick : card.dalail ? 'من دلائل الخيرات' : card.chapter === 'الصلاة عليه' ? 'تذكير' : card.qalu ? 'قالوا عنه ﷺ' : card.chapter === 'سيرته في سطور' ? 'تعرّف عليه ﷺ' : 'من مواقف النبي ﷺ'}</div>
        <div className="num"><span>{card.chapter === 'الصلاة عليه' ? '❉' : '✦'}</span></div>
        <p className="ctext"><span>{card.text.split(/(«[^»]*»)/).map((x, i) => (i % 2 ? <span key={i} className="qq" style={{ display: "inline" }}>{x}</span> : x))}</span></p>
        {thumb && <button className={card.text.length > 150 ? "thumb sm" : "thumb"} onClick={() => openZoom(thumb)} aria-label={'صورة: ' + thumb.caption}>
          <img src={thumb.src} alt="" onError={(e) => { const i = e.currentTarget; if (!i.src.endsWith(thumb.fallback)) i.src = thumb.fallback; }} />
        </button>}
        <Divider />
        <div className="src">
          {card.qalu && <div className="who">{card.title}</div>}
          {card.qalu ? <><div>المصدر:</div><div dir={/[A-Za-z]/.test(card.source) ? 'ltr' : 'rtl'} className={/[A-Za-z]/.test(card.source) ? 'ltr' : undefined}>{card.source}</div></> : <div>المصدر: {card.source}{narrOnCard(card) && <> <span className="nw">— عن {card.hadith!.narrator}</span></>}</div>}
          <div className={card.weak ? "grade weak" : "grade"}>{card.grade}</div>
          {card.shifa && <div className="grade weak">ذكره القاضي عياض في الشفا</div>}
          {card.abridged && !card.same && <div className="grade weak">✂ اختصرنا الحديث، ونصّه كاملًا تحت البطاقة</div>}
        </div>
        <div className="chip"><b aria-hidden="true">{markOf(card.chapter)}</b> {card.chapter}</div>
      </div>
    </div>
  );
}

export function CardBack() {
  return (
    <div className="card face back t-emerald intro">
      <Corner className="corner tl" /><Corner className="corner tr" /><Corner className="corner bl" /><Corner className="corner br" />
      <div className="inner center">
        <div className="logo"><Mihrab /><span className="name">محمد<small>ﷺ</small></span></div>
        <div className="brand">حبيبنا</div>
        <p className="tag">مواقف صغيرة ..<br />تكشف لك عظمة شخصيته</p>
        <Divider />
        <div className="hint">مرّر للأسفل ↓</div>
      </div>
    </div>
  );
}
