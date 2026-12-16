package tn.habibuna.app;

import android.appwidget.AppWidgetManager;
import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Typeface;
import android.os.Build;
import android.os.Bundle;
import android.text.Layout;
import android.text.StaticLayout;
import android.text.TextDirectionHeuristics;
import android.text.TextPaint;
import android.text.TextUtils;
import android.util.DisplayMetrics;
import android.util.TypedValue;

/**
 * نصوص أدوات الشاشة الرئيسية تُرسم صورةً بخط التطبيق (2026-12-16).
 * بعد تحديث HyperOS صار خط الأدوات رفيعًا باهتًا لأنه خط الهاتف، ولم تأخذ واجهة الهاتف خطَّ التطبيق
 * (android:fontFamily="@font/…" في الأداة لم يتغيّر به شيء على هاتف المستخدم)، فيرسم التطبيق النص بنفسه
 * بـ Noto Naskh Arabic (res/font/naskh.xml: 600، و700 للعريض) ويرسله صورة لا تمسّها خطوط الهاتف.
 */
final class TextArt {
    private TextArt() { }

    private static Typeface family;

    static Typeface face(Context c, boolean bold) {
        if (family == null) {
            try { if (Build.VERSION.SDK_INT >= 26) family = c.getResources().getFont(R.font.naskh); } catch (Exception ignored) { }
            if (family == null) family = Typeface.SERIF;
        }
        return bold ? Typeface.create(family, Typeface.BOLD) : family;
    }

    /** عرض أداة بالـ dp (عرضها في الوضع العمودي)، أو def إن لم يعطه الهاتف */
    static float widgetWidthDp(AppWidgetManager m, int[] ids, float def) {
        if (ids == null || ids.length == 0) return def;
        try {
            Bundle o = m.getAppWidgetOptions(ids[0]);
            int w = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 0);
            return w > 80 ? w : def;
        } catch (Exception e) { return def; }
    }

    /**
     * يرسم النص (بألوانه وعريضه إن كان فيه Span) في وسط عرض widthDp، على أسطر maxLines على الأكثر.
     * trim: يُقصّ العرض على أطول سطر (للنص الذي تحيط به رسوم من الجانبين).
     */
    static Bitmap render(Context c, CharSequence text, float sp, int color, boolean bold, float widthDp, int maxLines, float lineMul, boolean trim) {
        DisplayMetrics dm = c.getResources().getDisplayMetrics();
        TextPaint tp = new TextPaint(Paint.ANTI_ALIAS_FLAG | Paint.SUBPIXEL_TEXT_FLAG);
        tp.setColor(color);
        tp.setTextSize(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_SP, sp, dm));
        tp.setTypeface(face(c, bold));
        int w = Math.max(40, Math.round(widthDp * dm.density));
        if (text == null) text = "";
        StaticLayout l = StaticLayout.Builder.obtain(text, 0, text.length(), tp, w)
                .setAlignment(Layout.Alignment.ALIGN_CENTER)
                .setTextDirection(TextDirectionHeuristics.RTL)
                .setLineSpacing(0f, lineMul)
                .setIncludePad(true)
                .setMaxLines(maxLines)
                .setEllipsize(TextUtils.TruncateAt.END)
                .build();
        int h = Math.max(1, l.getHeight());
        int bw = w;
        float shift = 0;
        if (trim) {
            float mx = 0;
            for (int i = 0; i < l.getLineCount(); i++) mx = Math.max(mx, l.getLineWidth(i));
            bw = Math.max(1, Math.min(w, (int) Math.ceil(mx) + 4));
            shift = -(w - bw) / 2f;
        }
        Bitmap b = Bitmap.createBitmap(bw, h, Bitmap.Config.ARGB_8888);
        Canvas cv = new Canvas(b);
        cv.translate(shift, 0);
        l.draw(cv);
        return b;
    }
}
