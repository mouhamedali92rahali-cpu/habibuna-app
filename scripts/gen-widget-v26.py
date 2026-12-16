# نسخ تخطيطات أدوات الشاشة الرئيسية إلى layout-v26 بخط التطبيق (@font/naskh) بدل خط الهاتف "serif".
# الأصل في res/layout (أندرويد 7 يبقى على خط الهاتف لأنه لا يعرف موارد الخطوط). عدّل الأصل ثم شغّل: python3 scripts/gen-widget-v26.py
import os
R='android/app/src/main/res'
os.makedirs(f'{R}/layout-v26',exist_ok=True)
for f in ['widget_card.xml','widget_day.xml','widget_day_line.xml','widget_day_task.xml']:
    s=open(f'{R}/layout/{f}').read()
    n=s.count('android:fontFamily="serif"')
    s=s.replace('android:fontFamily="serif"','android:fontFamily="@font/naskh"')
    note='<!-- مولَّد من res/layout/'+f+' بـ scripts/gen-widget-v26.py؛ لا تعدّله هنا -->'
    if s.startswith('<?xml'): head,rest=s.split('\n',1); s=head+'\n'+note+'\n'+rest
    else: s=note+'\n'+s
    open(f'{R}/layout-v26/{f}','w').write(s)
    print(f,n)
