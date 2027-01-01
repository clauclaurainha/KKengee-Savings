package app.kkengee.savings;

import android.app.NotificationManager;
import android.util.Base64;
import android.webkit.JavascriptInterface;

/** O que a página pode pedir ao aplicativo (na página, window.AppAndroid). */
public class Ponte {
    private final MainActivity app;
    Ponte(MainActivity app) { this.app = app; }

    @JavascriptInterface public String versao() { return app.versao(); }
    @JavascriptInterface public String site() { return app.site(); }
    @JavascriptInterface public void trocarSite() { app.runOnUiThread(() -> app.mostrarConexao()); }
    @JavascriptInterface public void salvar(String nome, String tipo, String base64) {
        byte[] b = Base64.decode(base64, Base64.DEFAULT);
        app.runOnUiThread(() -> app.salvarArquivo(nome, tipo, b));
    }
    @JavascriptInterface public void agendar(String agenda) { Lembretes.guardar(app.getApplicationContext(), agenda); }
    @JavascriptInterface public boolean notificacoes() {
        NotificationManager nm = app.getSystemService(NotificationManager.class);
        return nm != null && nm.areNotificationsEnabled();
    }
    @JavascriptInterface public void pedirNotificacoes() { app.runOnUiThread(() -> app.pedirNotificacoes(true)); }
    @JavascriptInterface public void testarNotificacao() {
        Lembretes.mostrar(app, "teste", "Meow! Tá funcionando 🐾", "É assim que eu vou te avisar das faturas e do fim do mês.", "painel", "fechar");
    }
}
