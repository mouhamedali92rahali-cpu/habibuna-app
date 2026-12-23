package tn.habibuna.app;

import android.app.AlarmManager;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.res.AssetFileDescriptor;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;

import java.util.Calendar;

/**
 * الصلاة على النبي ﷺ بالصوت (طلب المستخدم 2026-12-23).
 * منبّه واحد يتجدّد بعد كل تنبيه: كل نصف ساعة أو ساعة أو ساعتين (على رأس الوقت)، بين ساعتين يختارهما صاحب الهاتف.
 * لا صوت إن كان الهاتف صامتًا أو على الاهتزاز، ولا أثناء مكالمة أو رنين، ولا في «عدم الإزعاج».
 * الصوت بمستوى صوت الإشعارات، ويخفض الموسيقى لحظة ولا يوقفها.
 */
public class SalawatAudio extends BroadcastReceiver {
    static final String PREFS = "habibuna_salawat";
    static final String ALARM = "tn.habibuna.app.SALAWAT";
    static final int REQ = 7700;
    /** الصيغ: ملف res/raw/salawat_N لكل صيغة (يُستبدل بتسجيل صاحب التطبيق) */
    static final int[] RAW = { R.raw.salawat_1, R.raw.salawat_2, R.raw.salawat_3 };

    @Override
    public void onReceive(Context ctx, Intent intent) {
        String a = intent.getAction();
        if (ALARM.equals(a)) {
            schedule(ctx);
            if (canPlay(ctx)) play(ctx, prefs(ctx).getInt("voice", 1), goAsync());
        } else if (Intent.ACTION_BOOT_COMPLETED.equals(a) || Intent.ACTION_MY_PACKAGE_REPLACED.equals(a)
                || Intent.ACTION_TIME_CHANGED.equals(a) || Intent.ACTION_TIMEZONE_CHANGED.equals(a)) {
            schedule(ctx);
        }
    }

    static SharedPreferences prefs(Context ctx) { return ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE); }

    static void save(Context ctx, boolean on, int every, int voice, int from, int to) {
        prefs(ctx).edit().putBoolean("on", on).putInt("every", every).putInt("voice", voice).putInt("from", from).putInt("to", to).apply();
        schedule(ctx);
    }

    /** الموعد القادم: أول مضاعف لـ every (من منتصف الليل) بعد الآن، داخل [from, to] */
    static long next(long now, int every, int from, int to) {
        if (every < 15) every = 60;
        Calendar c = Calendar.getInstance();
        c.setTimeInMillis(now);
        for (int day = 0; day < 3; day++) {
            Calendar d = (Calendar) c.clone();
            d.add(Calendar.DAY_OF_YEAR, day);
            d.set(Calendar.HOUR_OF_DAY, 0); d.set(Calendar.MINUTE, 0); d.set(Calendar.SECOND, 0); d.set(Calendar.MILLISECOND, 0);
            long base = d.getTimeInMillis();
            int start = ((from + every - 1) / every) * every;
            for (int m = start; m <= to && m < 24 * 60; m += every) {
                long t = base + m * 60_000L;
                if (t > now + 30_000L) return t;
            }
        }
        return -1;
    }

    static void schedule(Context ctx) {
        AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        Intent i = new Intent(ctx, SalawatAudio.class).setAction(ALARM);
        PendingIntent pi = PendingIntent.getBroadcast(ctx, REQ, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        am.cancel(pi);
        SharedPreferences p = prefs(ctx);
        if (!p.getBoolean("on", false)) return;
        long at = next(System.currentTimeMillis(), p.getInt("every", 60), p.getInt("from", 8 * 60), p.getInt("to", 22 * 60));
        if (at < 0) return;
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S || am.canScheduleExactAlarms()) am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi);
        else am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi);
    }

    /** يُسمع الصوت فقط والهاتف على الرنين العادي، بلا مكالمة ولا «عدم إزعاج» */
    static boolean canPlay(Context ctx) {
        AudioManager au = (AudioManager) ctx.getSystemService(Context.AUDIO_SERVICE);
        if (au == null) return false;
        if (au.getRingerMode() != AudioManager.RINGER_MODE_NORMAL) return false;
        if (au.getMode() != AudioManager.MODE_NORMAL) return false;
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null && nm.getCurrentInterruptionFilter() > NotificationManager.INTERRUPTION_FILTER_ALL) return false;
        return au.getStreamVolume(AudioManager.STREAM_NOTIFICATION) > 0;
    }

    /** تشغيل الصيغة؛ pending من goAsync (أو null عند التجربة من الإعدادات) */
    static void play(Context ctx, int voice, BroadcastReceiver.PendingResult pending) {
        Context app = ctx.getApplicationContext();
        AudioManager au = (AudioManager) app.getSystemService(Context.AUDIO_SERVICE);
        AudioAttributes attrs = new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_NOTIFICATION_EVENT)
                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build();
        AudioFocusRequest[] focus = new AudioFocusRequest[1];
        Handler h = new Handler(Looper.getMainLooper());
        final boolean[] done = { false };
        MediaPlayer mp = new MediaPlayer();
        Runnable finish = () -> {
            if (done[0]) return;
            done[0] = true;
            try { mp.release(); } catch (Exception ignored) {}
            if (au != null && Build.VERSION.SDK_INT >= 26 && focus[0] != null) au.abandonAudioFocusRequest(focus[0]);
            if (pending != null) pending.finish();
        };
        try {
            int idx = Math.max(1, Math.min(RAW.length, voice)) - 1;
            AssetFileDescriptor fd = app.getResources().openRawResourceFd(RAW[idx]);
            mp.setAudioAttributes(attrs);
            mp.setDataSource(fd.getFileDescriptor(), fd.getStartOffset(), fd.getLength());
            fd.close();
            if (au != null && Build.VERSION.SDK_INT >= 26) {
                focus[0] = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK).setAudioAttributes(attrs).build();
                au.requestAudioFocus(focus[0]);
            }
            mp.setOnCompletionListener(m -> finish.run());
            mp.setOnErrorListener((m, w, e) -> { finish.run(); return true; });
            mp.prepare();
            mp.start();
            h.postDelayed(finish, 9_000); // حدّ goAsync نحو عشر ثوانٍ؛ الصيغة أقصر من ذلك
        } catch (Exception e) {
            finish.run();
        }
    }
}
