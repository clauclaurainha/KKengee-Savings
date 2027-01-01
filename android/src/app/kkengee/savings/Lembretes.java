package app.kkengee.savings;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.BitmapFactory;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Notificações. A página calcula a agenda dos próximos 60 dias e manda para cá; o celular guarda
 * e marca um alarme de cada vez. Funciona com o app fechado e depois de reiniciar o aparelho.
 */
public class Lembretes extends BroadcastReceiver {
    static final String TOCAR = "app.kkengee.savings.TOCAR";
    private static final String CANAL = "lembretes";
    private static final long VALIDADE = 24L * 60 * 60 * 1000;   // aviso mais velho que um dia não aparece

    static SharedPreferences prefs(Context c) { return c.getSharedPreferences("app", Context.MODE_PRIVATE); }

    @Override public void onReceive(Context c, Intent i) {
        if (TOCAR.equals(i.getAction())) tocar(c);
        programar(c);
    }

    static void guardar(Context c, String agenda) {
        SharedPreferences p = prefs(c);
        SharedPreferences.Editor e = p.edit().putString("agenda", agenda);
        if (!p.contains("ate")) e.putLong("ate", System.currentTimeMillis());
        e.apply();
        programar(c);
    }

    private static JSONArray agenda(Context c) {
        try { return new JSONArray(prefs(c).getString("agenda", "[]")); }
        catch (Exception e) { return new JSONArray(); }
    }

    static void programar(Context c) {
        long ate = prefs(c).getLong("ate", System.currentTimeMillis()), proximo = Long.MAX_VALUE;
        JSONArray l = agenda(c);
        for (int k = 0; k < l.length(); k++) {
            JSONObject o = l.optJSONObject(k);
            long q = o == null ? 0 : o.optLong("quando");
            if (q > ate && q < proximo) proximo = q;
        }
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        PendingIntent pi = PendingIntent.getBroadcast(c, 1, new Intent(c, Lembretes.class).setAction(TOCAR),
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        if (am == null) return;
        if (proximo == Long.MAX_VALUE) { am.cancel(pi); return; }
        am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, Math.max(proximo, System.currentTimeMillis() + 1000), pi);
    }

    private static void tocar(Context c) {
        long agora = System.currentTimeMillis(), ate = prefs(c).getLong("ate", agora);
        JSONArray l = agenda(c);
        for (int k = 0; k < l.length(); k++) {
            JSONObject o = l.optJSONObject(k);
            if (o == null) continue;
            long q = o.optLong("quando");
            if (q > ate && q <= agora && agora - q < VALIDADE)
                mostrar(c, o.optString("id"), o.optString("titulo"), o.optString("texto"), o.optString("abrir"), o.optString("figura"));
        }
        prefs(c).edit().putLong("ate", agora).commit();
    }

    static NotificationManager gerente(Context c) {
        NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        NotificationChannel canal = new NotificationChannel(CANAL, c.getString(R.string.canal_nome), NotificationManager.IMPORTANCE_DEFAULT);
        canal.setDescription(c.getString(R.string.canal_texto));
        nm.createNotificationChannel(canal);
        return nm;
    }

    static void mostrar(Context c, String id, String titulo, String texto, String abrir, String figura) {
        Intent i = new Intent(c, MainActivity.class).setAction("abrir:" + id).putExtra("abrir", abrir)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent pi = PendingIntent.getActivity(c, id.hashCode(), i,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        int fig = "fechar".equals(figura) ? R.drawable.fig_manha : "fixos".equals(figura) ? R.drawable.fig_animado : R.drawable.fig_ok;
        Notification n = new Notification.Builder(c, CANAL)
                .setSmallIcon(R.drawable.pata).setColor(0xFF2B2724)
                .setLargeIcon(BitmapFactory.decodeResource(c.getResources(), fig))
                .setContentTitle(titulo).setContentText(texto)
                .setStyle(new Notification.BigTextStyle().bigText(texto))
                .setVisibility(Notification.VISIBILITY_PRIVATE)   // respeita "esconder conteúdo" na tela bloqueada
                .setContentIntent(pi).setAutoCancel(true).build();
        gerente(c).notify(id.hashCode(), n);
    }
}
