#!/usr/bin/env bash
# Chamado com o emulador já ligado.
mkdir -p saida; find . -name teste.apk -not -path './saida/*' -exec cp {} saida/ \;; find . -name '*.pem' -not -path './android/*' -exec cp {} android/teste/ \;
node android/teste/servidor.mjs > saida/servidor.txt 2>&1 &
sleep 2
node android/teste/teste.mjs 2>&1 | tee saida/teste.txt
R="${PIPESTATUS[0]}"
# o APK assinado de verdade: instala, abre e fica de pé
if [ -f assinado/app.apk ]; then
  P=app.kkengee.savings; adb uninstall $P; adb install assinado/app.apk | tee -a saida/teste.txt; adb logcat -c
  adb shell am start -W -n $P/.MainActivity | tee -a saida/teste.txt; sleep 5; adb exec-out screencap -p > saida/90-assinado.png
  adb shell pidof $P > /dev/null && ! adb logcat -d | grep -q "FATAL EXCEPTION" && echo "OK   APK assinado instala e abre" | tee -a saida/teste.txt || { echo "RUIM APK assinado" | tee -a saida/teste.txt; R=1; }
fi
exit "$R"
