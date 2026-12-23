# صفحة مراجعة بطاقات «كن مثله ﷺ»: python3 data/kun/page.py
import json,html
src=open('data/seerah/review1.html').read()
css=src[src.index('<style>'):src.index('</style>')]+"""
.face{border-color:var(--frame);text-align:right;padding:18px 20px 14px}
.kick{font-family:var(--body);font-weight:600;color:#8a6a1f}
.orig{border-top:1px dashed #d8ccb0;margin-top:10px;padding-top:8px;font-size:.9rem;color:#3c382c}
.orig .o{font-family:var(--serif);font-size:1rem;line-height:1.9}
.qz{margin-top:8px;font-size:.9rem;color:#3c382c}.qz b{color:#0f5c4d}
.how ul{margin:.3em 0;padding-inline-start:1.2em}
</style>"""
script=src[src.index('<script>'):].replace('db.collection("seerah1")','db.collection("kun1")')
d=json.load(open('data/kun/batch1.json')); Q={q['card']:q for q in d['quiz']}
E=html.escape
def item(id,face,note=''):
    nt=f'<div class="note"><b>ملاحظتي:</b> {note}</div>' if note else ''
    return f'<article class="q" style="--frame:#0f5c4d"><div class="num">{id}</div><div class="face">{face}</div>{nt}<div class="dec" data-id="{id}"><div class="btns"><button data-v="ok">موافق</button><button data-v="change">أغيّر</button><button data-v="note">ملاحظة</button></div><textarea id="n-{id}" placeholder="اكتب التعديل أو الملاحظة هنا" hidden></textarea><div class="st" aria-live="polite"></div></div></article>'
NOTE={'KM03':'قريبة من بطاقة C01 «كان إذا أوى إلى فراشه نام على شقّه الأيمن»، لكن هذه وصيته ﷺ وفيها الوضوء قبل النوم.','KM11':'«بميامنه» شرحتُها في النص نفسه: «أي: بجانبه الأيمن».','KM23':'القصة كاملة من البخاري، والبطاقة أطول قليلًا من غيرها حتى يُفهم «الأيمن فالأيمن».','KM05':'أطول من المعتاد، واخترتُ إبقاء القصة لأنها سبب الوصية.'}
o=['<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>كن مثله ﷺ: بطاقات</title><meta name="claude:search" content="صفحة مراجعة لبطاقات حديثية جديدة بعنوان كن مثله، لكل بطاقة نص الحديث ومصدره ودرجته وسؤال، وتحتها أزرار موافق أو أغيّر أو ملاحظة.">\n<meta name="claude:viewport-fit-sides" content="cover">\n<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Amiri:wght@400;700&family=Noto+Naskh+Arabic:wght@400;600&display=swap">',css,'<div class="wrap">',
f'<header><h1>كن مثله ﷺ: بطاقات</h1><div>{len(d["cards"])} بطاقة جديدة من أسطر «كن مثله ﷺ»، بعلامة «كن مثله ﷺ» فوق النص، ولكل بطاقة نص الحديث المشكول وسؤال للمراجعة الأسبوعية.</div></header>',
'''<div class="how"><b>ما فعلتُه:</b><ul>
<li>من 51 سنّة صحيحة في «كن مثله» حذفتُ <b>22 سنّة موجودة بطاقاتٍ أصلًا</b> (مثل السواك عند دخول البيت W11، ودعاء الخلاء A02 وA03، والأكل بثلاث أصابع W24، ودعاء الهلال A09، ولبس البياض L01، والعطاس W23، وسجود الشكر D31، والخروج يوم الخميس Y11، وفضل اثنتي عشرة ركعة AHA09…).</li>
<li>وحذفتُ «كنّا إذا صعدنا كبّرنا» لأنها من فعل الصحابة، ولفظ البخاري ليس فيه ذكره ﷺ.</li>
<li>الصياغة على قاعدة البطاقات: «كان رسول الله ﷺ…» لفعله، و«أوصى/علّمنا/قال رسول الله ﷺ» لقوله، وما بين «» لفظ الحديث.</li>
<li>الأسطر في الأداة تبقى كما هي؛ البطاقات لمن لا يضع الأداة.</li></ul></div>''']
o.append(item('DAY','<div class="kick">موعدها</div><p class="txt">اقتراحي: بطاقة «كن مثله ﷺ» مرة في الأسبوع، <b>الثلاثاء الساعة 15:00</b> (الاثنين والخميس للأدعية، والأربعاء «قالوا عنه»، والجمعة حديث الجمعة، والسبت أهل بيته وأصحابه، والأحد فيه مراجعة الأسبوع). فتدور البطاقات الـ27 في نحو ستة أشهر.</p>','إن أردتَ يومين في الأسبوع (الثلاثاء والأحد) اكتب ذلك في الملاحظة.'))
for c in d['cards']:
    q=Q[c['id']]
    sh=f'<div class="orig"><b>شرح:</b> {E(c["sharh"]["text"])} <span class="src">({E(c["sharh"]["source"])})</span></div>' if c.get('sharh') else ''
    face=(f'<div class="kick">كن مثله ﷺ · {E(c["title"])}</div><p class="txt">{E(c["text"])}</p>'
          f'<div class="orig"><div>نص الحديث{" (البطاقة مختصرة منه)" if c.get("abridged") else ""} — عن {E(c["hadith"]["narrator"])}:</div><div class="o">{E(c["hadith"]["matn"])}</div><div class="src">المصدر: {E(c["source"])}</div><div class="grade">{E(c["grade"])}</div></div>{sh}'
          f'<div class="qz"><b>سؤال المراجعة:</b> {E(q["q"])}<br>✓ {E(q["a"])} &nbsp;·&nbsp; ✗ {" · ".join(E(w) for w in q["w"])}</div>')
    o.append(item(c['id'],face,E(NOTE.get(c['id'],''))))
o.append('</div>'+script)
open('data/kun/review1.html','w').write('\n'.join(o)); print('ok', len(o))
