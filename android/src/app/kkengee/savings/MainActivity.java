package app.kkengee.savings;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.InsetDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.inputmethod.EditorInfo;
import android.webkit.JsResult;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.json.JSONObject;

/**
 * Kkengee's Savings para Android.
 *
 * A página (assets/index.html) vem dentro do aplicativo e abre com o endereço do site da pessoa,
 * então conversa com /api/dados direto, sem servidor novo, e funciona sem internet. Quando o site
 * publica uma página mais nova, o aplicativo a guarda e usa na próxima abertura.
 */
public class MainActivity extends Activity {
    private static final int FUNDO = 0xFFF0EDE9, TINTA = 0xFF1E1B1A, TINTA2 = 0xFF6E6763, GRAFITE = 0xFF2B2724, ROSA = 0xFFB35A52;
    private static final int ESCOLHER = 1, SALVAR = 2, AVISOS = 3;
    private static final int LIMITE = 8 * 1024 * 1024;
    private static final Pattern VERSAO = Pattern.compile("name=\"app-versao\" content=\"(\\d+)\"");

    private FrameLayout raiz;
    private WebView web;
    private ValueCallback<Uri[]> escolha;
    private byte[] paraSalvar;
    private String atalho;
    private boolean carregou;

    private SharedPreferences prefs() { return Lembretes.prefs(this); }
    String site() { return prefs().getString("site", ""); }
    String versao() {
        try { return getPackageManager().getPackageInfo(getPackageName(), 0).versionName; }
        catch (Exception e) { return "?"; }
    }

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        raiz = new FrameLayout(this);
        raiz.setBackgroundColor(FUNDO);
        raiz.setSystemUiVisibility(View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        setContentView(raiz);
        atalho = getIntent().getStringExtra("abrir");
        if (site().isEmpty()) mostrarConexao(); else abrirPagina();
    }
    @Override protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        String a = i.getStringExtra("abrir");
        if (a == null) return;
        atalho = a;
        if (carregou) irAoAtalho();
    }
    @Override protected void onPause() { super.onPause(); if (web != null) web.onPause(); }
    @Override protected void onResume() {
        super.onResume();
        if (web == null) return;
        web.onResume();
        if (carregou) js("window.permissaoMudou&&permissaoMudou()");
    }
    @Override protected void onDestroy() { fecharPagina(); super.onDestroy(); }
    @Override public void onBackPressed() {
        if (web == null) { super.onBackPressed(); return; }
        web.evaluateJavascript("(window.voltarApp&&voltarApp())?1:0", r -> { if (!"1".equals(r)) moveTaskToBack(true); });
    }

    private void js(String codigo) { if (web != null) web.evaluateJavascript(codigo, null); }
    private void irAoAtalho() {
        if (atalho == null) return;
        js("window.abrirAtalho&&abrirAtalho(" + JSONObject.quote(atalho) + ")");
        atalho = null;
    }

    /* ==================== a página ==================== */
    private void fecharPagina() {
        if (web == null) return;
        raiz.removeView(web);
        web.destroy();
        web = null;
        carregou = false;
    }

    private void abrirPagina() {
        fecharPagina();
        raiz.removeAllViews();
        final String site = site();
        if ((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0) WebView.setWebContentsDebuggingEnabled(true);
        web = new WebView(this);
        web.setBackgroundColor(FUNDO);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        web.addJavascriptInterface(new Ponte(this), "AppAndroid");
        web.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) { return responder(site, r); }
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                if (site.equalsIgnoreCase(r.getUrl().getAuthority())) return false;
                try { startActivity(new Intent(Intent.ACTION_VIEW, r.getUrl())); } catch (Exception e) { /* nada abre este link */ }
                return true;
            }
            @Override public void onPageFinished(WebView v, String url) {
                carregou = true;
                irAoAtalho();
                pedirNotificacoes(false);
            }
            @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
                fecharPagina();
                recreate();
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onJsAlert(WebView v, String u, String m, JsResult r) { return perguntar(m, r, false); }
            @Override public boolean onJsConfirm(WebView v, String u, String m, JsResult r) { return perguntar(m, r, true); }
            @Override public boolean onJsBeforeUnload(WebView v, String u, String m, JsResult r) { r.confirm(); return true; }
            @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> volta, FileChooserParams p) {
                if (escolha != null) escolha.onReceiveValue(null);
                escolha = volta;
                Intent i = new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
                try { startActivityForResult(i, ESCOLHER); return true; }
                catch (Exception e) { escolha = null; return false; }
            }
        });
        raiz.addView(web, new FrameLayout.LayoutParams(-1, -1));
        conferirNavegador();
        web.loadUrl("https://" + site + "/");
        new Thread(() -> buscarPaginaNova(site)).start();
    }

    /** A página é mostrada pelo "Android System WebView", que se atualiza pela Play Store. Muito antigo, não serve. */
    private void conferirNavegador() {
        try {
            PackageInfo p = WebView.getCurrentWebViewPackage();
            if (p == null || Integer.parseInt(p.versionName.split("\\.")[0]) >= 85) return;
            new AlertDialog.Builder(this).setMessage("O navegador interno do celular está muito antigo e o app pode não abrir direito. Atualize o \"Android System WebView\" na Play Store.")
                    .setPositiveButton("Atualizar", (x, y) -> {
                        try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=" + p.packageName))); } catch (Exception e) { /* sem Play Store */ }
                    }).setNegativeButton("Agora não", null).show();
        } catch (Exception e) { /* versão em outro formato: segue */ }
    }

    private boolean perguntar(String texto, final JsResult r, boolean duvida) {
        if (isFinishing()) { r.cancel(); return true; }
        AlertDialog.Builder d = new AlertDialog.Builder(this).setMessage(texto)
                .setPositiveButton(duvida ? "Sim" : "Ok", (x, y) -> r.confirm())
                .setOnCancelListener(x -> r.cancel());
        if (duvida) d.setNegativeButton("Não", (x, y) -> r.cancel());
        AlertDialog j = d.show();
        if (j.getWindow() != null) j.getWindow().setBackgroundDrawable(new InsetDrawable(fundo(Color.WHITE, 22), dp(20)));
        for (int b : new int[]{AlertDialog.BUTTON_POSITIVE, AlertDialog.BUTTON_NEGATIVE})
            if (j.getButton(b) != null) { j.getButton(b).setAllCaps(false); j.getButton(b).setTextSize(16); j.getButton(b).setTypeface(Typeface.DEFAULT_BOLD); }
        return true;
    }

    /** Só o POST de /api/dados vai para a internet. A página sai do celular; as fontes ficam guardadas. */
    private WebResourceResponse responder(String site, WebResourceRequest r) {
        Uri u = r.getUrl();
        String onde = u.getAuthority();
        if (onde == null || !"GET".equals(r.getMethod())) return null;
        if (onde.equalsIgnoreCase(site)) {
            String c = u.getPath();
            if (c == null || c.isEmpty() || c.equals("/") || c.equals("/index.html")) {
                try { return new WebResourceResponse("text/html", "utf-8", pagina()); }
                catch (IOException e) { return null; }
            }
            return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", Collections.<String, String>emptyMap(), new ByteArrayInputStream(new byte[0]));
        }
        if (onde.equals("fonts.googleapis.com") || onde.equals("fonts.gstatic.com")) return fonte(u.toString(), r.getRequestHeaders().get("User-Agent"));
        return null;
    }

    /* ---------- página embutida ou a mais nova que o site já publicou ---------- */
    private File guardada() { return new File(getFilesDir(), "pagina.html"); }
    private static long versaoDe(byte[] b, int n) {
        Matcher m = VERSAO.matcher(new String(b, 0, n, StandardCharsets.UTF_8));
        return m.find() ? Long.parseLong(m.group(1)) : 0;
    }
    private static long versaoDe(InputStream i) throws IOException {
        try (InputStream x = i) { byte[] b = new byte[4096]; int n = 0, k; while (n < b.length && (k = x.read(b, n, b.length - n)) > 0) n += k; return versaoDe(b, n); }
    }
    private InputStream pagina() throws IOException {
        File f = guardada();
        if (f.exists()) {
            if (versaoDe(new FileInputStream(f)) > versaoDe(getAssets().open("index.html"))) return new FileInputStream(f);
            f.delete();
        }
        return getAssets().open("index.html");
    }
    private void buscarPaginaNova(String site) {
        try {
            HttpURLConnection c = ligar("https://" + site + "/");
            String marca = prefs().getString("marca", null);
            if (marca != null) c.setRequestProperty("If-None-Match", marca);
            if (c.getResponseCode() != 200) return;
            byte[] b = tudo(c.getInputStream());
            String fim = new String(b, Math.max(0, b.length - 64), Math.min(64, b.length), StandardCharsets.UTF_8).trim();
            long atual = guardada().exists() ? versaoDe(new FileInputStream(guardada())) : 0;
            atual = Math.max(atual, versaoDe(getAssets().open("index.html")));
            if (fim.endsWith("</html>") && versaoDe(b, Math.min(4096, b.length)) > atual) gravar(guardada(), b);
            prefs().edit().putString("marca", c.getHeaderField("ETag")).apply();
        } catch (Exception e) { /* sem internet: continua com a página que já tem */ }
    }

    /* ---------- fontes ---------- */
    private WebResourceResponse fonte(String url, String navegador) {
        try {
            File f = new File(getCacheDir(), "fonte-" + Integer.toHexString(url.hashCode()) + "-" + url.length());
            if (!f.exists()) {
                HttpURLConnection c = ligar(url);
                if (navegador != null) c.setRequestProperty("User-Agent", navegador);
                if (c.getResponseCode() != 200) return null;
                gravar(f, tudo(c.getInputStream()));
            }
            Map<String, String> h = new HashMap<>();
            h.put("Access-Control-Allow-Origin", "*");
            boolean css = url.contains("googleapis");
            return new WebResourceResponse(css ? "text/css" : "font/woff2", css ? "utf-8" : null, 200, "OK", h, new FileInputStream(f));
        } catch (Exception e) { return null; }
    }

    private static HttpURLConnection ligar(String url) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(8000);
        c.setReadTimeout(12000);
        return c;
    }
    private static byte[] tudo(InputStream i) throws IOException {
        try (InputStream x = i) {
            ByteArrayOutputStream o = new ByteArrayOutputStream();
            byte[] b = new byte[16384];
            for (int n; (n = x.read(b)) > 0; ) { o.write(b, 0, n); if (o.size() > LIMITE) throw new IOException("grande demais"); }
            return o.toByteArray();
        }
    }
    private static void gravar(File f, byte[] b) throws IOException {
        File t = File.createTempFile("novo", null, f.getParentFile());
        try (OutputStream o = new FileOutputStream(t)) { o.write(b); }
        if (!t.renameTo(f)) t.delete();
    }

    /* ==================== arquivos ==================== */
    void salvarArquivo(String nome, String tipo, byte[] conteudo) {
        paraSalvar = conteudo;
        Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(tipo).putExtra(Intent.EXTRA_TITLE, nome);
        try { startActivityForResult(i, SALVAR); }
        catch (Exception e) { paraSalvar = null; aviso("Este celular não abriu a tela de salvar."); }
    }
    @Override protected void onActivityResult(int pedido, int resultado, Intent d) {
        super.onActivityResult(pedido, resultado, d);
        if (pedido == ESCOLHER && escolha != null) {
            Uri u = resultado == RESULT_OK && d != null ? d.getData() : null;
            escolha.onReceiveValue(u == null ? null : new Uri[]{u});
            escolha = null;
        }
        if (pedido == SALVAR && paraSalvar != null) {
            if (resultado == RESULT_OK && d != null && d.getData() != null) {
                try (OutputStream o = getContentResolver().openOutputStream(d.getData())) { o.write(paraSalvar); aviso("Arquivo salvo ✓"); }
                catch (Exception e) { aviso("Não consegui salvar o arquivo."); }
            }
            paraSalvar = null;
        }
    }
    private void aviso(String t) { Toast.makeText(this, t, Toast.LENGTH_LONG).show(); }

    /* ==================== notificações ==================== */
    void pedirNotificacoes(boolean tocouNoBotao) {
        Lembretes.gerente(this);
        boolean podePerguntar = Build.VERSION.SDK_INT >= 33
                && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
                && (!prefs().getBoolean("perguntou", false) || shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS));
        if (podePerguntar && (tocouNoBotao || !prefs().getBoolean("perguntou", false))) {
            prefs().edit().putBoolean("perguntou", true).apply();
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, AVISOS);
        } else if (tocouNoBotao) {
            startActivity(new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName()));
        }
    }
    @Override public void onRequestPermissionsResult(int pedido, String[] p, int[] r) { js("window.permissaoMudou&&permissaoMudou()"); }

    /* ==================== primeira abertura: qual é o site? ==================== */
    private int dp(float v) { return Math.round(v * getResources().getDisplayMetrics().density); }
    private GradientDrawable fundo(int cor, float raio) {
        GradientDrawable g = new GradientDrawable();
        g.setColor(cor);
        g.setCornerRadius(dp(raio));
        return g;
    }
    private TextView texto(String t, float tam, int cor, boolean forte) {
        TextView v = new TextView(this);
        v.setText(t);
        v.setTextSize(tam);
        v.setTextColor(cor);
        v.setGravity(Gravity.CENTER);
        v.setLineSpacing(0, 1.2f);
        if (forte) v.setTypeface(Typeface.DEFAULT_BOLD);
        return v;
    }
    private void por(LinearLayout l, View v, int largura, int altura, int acima) {
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(largura, altura);
        p.topMargin = dp(acima);
        p.gravity = Gravity.CENTER_HORIZONTAL;
        l.addView(v, p);
    }

    void mostrarConexao() {
        fecharPagina();
        raiz.removeAllViews();
        LinearLayout cartao = new LinearLayout(this);
        cartao.setOrientation(LinearLayout.VERTICAL);
        cartao.setPadding(dp(24), dp(26), dp(24), dp(26));
        cartao.setBackground(fundo(Color.WHITE, 24));
        ImageView gato = new ImageView(this);
        gato.setImageResource(R.drawable.fig_manha);
        por(cartao, gato, dp(130), dp(130), 0);
        por(cartao, texto("Oi! Onde fica o seu site?", 21, TINTA, true), -1, -2, 12);
        por(cartao, texto("É o endereço que você abre no Chrome para usar o Kkengee's Savings. Pode copiar e colar aqui.", 14, TINTA2, false), -1, -2, 8);
        final EditText campo = new EditText(this);
        campo.setSingleLine(true);
        campo.setHint("seu-site.vercel.app");
        campo.setText(site());
        campo.setTextSize(16);
        campo.setTextColor(TINTA);
        campo.setHintTextColor(0xFF958C86);
        campo.setGravity(Gravity.CENTER);
        campo.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        campo.setImeOptions(EditorInfo.IME_ACTION_GO);
        campo.setBackground(fundo(0xFFF6F3EF, 13));
        campo.setPadding(dp(14), dp(14), dp(14), dp(14));
        por(cartao, campo, -1, -2, 18);
        final Button ir = new Button(this);
        ir.setText("Conectar");
        ir.setAllCaps(false);
        ir.setTextSize(16);
        ir.setTypeface(Typeface.DEFAULT_BOLD);
        ir.setTextColor(Color.WHITE);
        ir.setBackground(fundo(GRAFITE, 13));
        ir.setStateListAnimator(null);
        por(cartao, ir, -1, dp(50), 12);
        final TextView recado = texto("", 14, ROSA, true);
        por(cartao, recado, -1, -2, 12);

        LinearLayout centro = new LinearLayout(this);
        centro.setGravity(Gravity.CENTER);
        centro.setPadding(dp(18), dp(24), dp(18), dp(24));
        centro.addView(cartao, new LinearLayout.LayoutParams(-1, -2));
        ScrollView rola = new ScrollView(this);
        rola.setFillViewport(true);
        rola.addView(centro, new ViewGroup.LayoutParams(-1, -1));
        raiz.addView(rola, new FrameLayout.LayoutParams(-1, -1));

        ir.setOnClickListener(x -> {
            final String s = limpar(campo.getText().toString());
            if (s == null) { recado.setText("Confira o endereço. Ele parece com seu-site.vercel.app"); return; }
            ir.setEnabled(false);
            ir.setText("Conectando…");
            recado.setText("");
            new Thread(() -> {
                final String erro = testar(s);
                runOnUiThread(() -> {
                    if (isFinishing()) return;
                    ir.setEnabled(true);
                    ir.setText("Conectar");
                    if (erro != null) { recado.setText(erro); return; }
                    prefs().edit().putString("site", s).remove("marca").apply();
                    guardada().delete();
                    abrirPagina();
                });
            }).start();
        });
        campo.setOnEditorActionListener((v, acao, e) -> { ir.performClick(); return true; });
    }

    /** "https://Meu-Site.vercel.app/qualquer" vira "meu-site.vercel.app"; null se não parecer endereço. */
    static String limpar(String t) {
        String s = t.trim().toLowerCase(Locale.ROOT).replaceFirst("^https?://", "").replaceFirst("[/?#].*$", "");
        return s.matches("[a-z0-9]([a-z0-9-]*[a-z0-9])?(\\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+(:\\d{1,5})?") ? s : null;
    }
    /** Pergunta ao site se ele é o Kkengee's Savings. Devolve null se for, ou o que dizer à pessoa. */
    private static String testar(String site) {
        try {
            HttpURLConnection c = ligar("https://" + site + "/api/dados");
            c.setRequestMethod("POST");
            c.setDoOutput(true);
            c.setRequestProperty("content-type", "application/json");
            try (OutputStream o = c.getOutputStream()) { o.write("{\"acao\":\"estado\"}".getBytes(StandardCharsets.UTF_8)); }
            int n = c.getResponseCode();
            if (n == 200 && new JSONObject(new String(tudo(c.getInputStream()), StandardCharsets.UTF_8)).has("existe")) return null;
            if (n == 404) return "Achei o endereço, mas ele não tem o arquivo api/dados.js.";
            if (n == 401 || n == 403) return "A Vercel protege este endereço. Use o endereço principal do projeto, em Domains.";
            if (n >= 500) return "O site respondeu com erro. Confira se o armazenamento (Blob) está ligado ao projeto.";
            return "Este endereço não é do Kkengee's Savings.";
        } catch (org.json.JSONException e) { return "Este endereço não é do Kkengee's Savings."; }
        catch (java.net.UnknownHostException e) { return "Não achei este endereço. Confira se está certo e se há internet."; }
        catch (Exception e) { return "Não consegui conectar. Confira a internet e tente de novo."; }
    }
}
