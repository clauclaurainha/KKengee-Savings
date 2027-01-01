#!/usr/bin/env bash
# Monta o APK com as ferramentas oficiais do Android, sem Gradle.
# Saídas: saida/sem-assinatura.apk (o que vai ser assinado) e saida/teste.apk (só para o emulador).
set -euo pipefail
cd "$(dirname "$0")"
VERSAO_COD=2; VERSAO_NOME=1.1
SDK="${ANDROID_HOME:-$ANDROID_SDK_ROOT}"
BT=$(ls -d "$SDK"/build-tools/* | grep -vi rc | sort -V | tail -1)
for v in 36 35 34; do [ -f "$SDK/platforms/android-$v/android.jar" ] && JAR="$SDK/platforms/android-$v/android.jar" && break; done
echo "ferramentas: $BT | plataforma: $JAR"
T=$(mktemp -d); mkdir -p res-teste/raw ../saida "$T/gen" "$T/cls" "$T/clsj"

"$BT/aapt2" compile --dir res -o "$T/res.zip"
ligar() { # saída manifesto [extras...]
  local out=$1 man=$2; shift 2
  "$BT/aapt2" link -o "$out" -I "$JAR" --manifest "$man" --java "$T/gen" -A assets \
    --min-sdk-version 26 --target-sdk-version 34 --version-code $VERSAO_COD --version-name $VERSAO_NOME --auto-add-overlay "$T/res.zip" "$@"
}
ligar "$T/base.apk" AndroidManifest.xml
javac -nowarn -Xlint:-options -source 11 -target 11 -encoding UTF-8 -cp "$JAR" -d "$T/cls" $(find src "$T/gen" -name '*.java')
"$BT/d8" --release --min-api 26 --lib "$JAR" --output "$T" $(find "$T/cls" -name '*.class')
( cd "$T" && zip -q base.apk classes.dex )
"$BT/zipalign" -f -p 4 "$T/base.apk" ../saida/sem-assinatura.apk

# ---- versão de teste: igual, mas aceita o certificado do servidor de mentira e deixa inspecionar a página
openssl req -x509 -newkey rsa:2048 -nodes -days 30 -subj "/CN=teste" -addext "subjectAltName=IP:10.0.2.2" -addext "basicConstraints=critical,CA:TRUE" -keyout teste/chave.pem -out teste/cert.pem 2>/dev/null
cp teste/cert.pem res-teste/raw/teste_ca.pem
"$BT/aapt2" compile --dir res-teste -o "$T/rest.zip"
sed 's/android:allowBackup="false"/android:allowBackup="false" android:networkSecurityConfig="@xml\/rede_teste"/' AndroidManifest.xml > "$T/manifesto-teste.xml"
mv "$T/gen" "$T/gen1"; mkdir "$T/gen"
ligar "$T/t.apk" "$T/manifesto-teste.xml" --debug-mode "$T/rest.zip"
rm -rf "$T/cls"; mkdir "$T/cls"
javac -nowarn -Xlint:-options -source 11 -target 11 -encoding UTF-8 -cp "$JAR" -d "$T/cls" $(find src "$T/gen" -name '*.java')
mkdir "$T/d2"; "$BT/d8" --release --min-api 26 --lib "$JAR" --output "$T/d2" $(find "$T/cls" -name '*.class')
( cd "$T/d2" && zip -q ../t.apk classes.dex )
"$BT/zipalign" -f -p 4 "$T/t.apk" "$T/t2.apk"
keytool -genkeypair -keystore teste/t.jks -storepass teste123 -alias t -keyalg RSA -keysize 2048 -validity 30 -dname CN=teste >/dev/null 2>&1
"$BT/apksigner" sign --ks teste/t.jks --ks-pass pass:teste123 --out ../saida/teste.apk "$T/t2.apk"

echo "== conteúdo"; "$BT/aapt2" dump badging ../saida/sem-assinatura.apk | head -40; unzip -l ../saida/sem-assinatura.apk
# se já existir um APK assinado aqui, confere com a ferramenta oficial
if [ -f ../assinado/app.apk ]; then echo "== assinatura"; "$BT/apksigner" verify --verbose --print-certs ../assinado/app.apk; "$BT/zipalign" -c -v -p 4 ../assinado/app.apk | tail -2; fi
