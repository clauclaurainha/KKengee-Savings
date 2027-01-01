#!/usr/bin/env bash
# Chamado com o emulador já ligado.
mkdir -p saida; find . -name teste.apk -not -path './saida/*' -exec cp {} saida/ \;; find . -name '*.pem' -not -path './android/*' -exec cp {} android/teste/ \;
node android/teste/servidor.mjs > saida/servidor.txt 2>&1 &
sleep 2
# recém-ligado, o emulador fica sobrecarregado e tudo para de responder: espera ele se acalmar
for i in $(seq 1 40); do C=$(adb shell cat /proc/loadavg | cut -d. -f1); echo "carga do emulador: $C"; [ "$i" -gt 8 ] && [ "${C:-9}" -lt 3 ] && break; sleep 5; done
adb logcat -b all -G 16M; adb logcat -b all -v time > /tmp/tudo.txt 2>/dev/null &
node android/teste/teste.mjs 2>&1 | tee saida/teste.txt
R="${PIPESTATUS[0]}"
grep -E "ANR in|Fatal signal|FATAL EXCEPTION|am_crash|am_anr|Renderer process|Input dispatching timed out|Skipped [0-9]{3,} frames|Davey" /tmp/tudo.txt | tail -200 > saida/quedas.txt
grep -A 28 "E/ActivityManager.*ANR in" /tmp/tudo.txt > saida/anr.txt
adb root >/dev/null; sleep 3; for f in $(adb shell ls /data/anr 2>/dev/null | tr -d '\r'); do adb shell cat /data/anr/$f | awk '/Cmd line:/{c=$0} /^"main"|^"RenderThread"|^"JavaBridge"/{p=1; print c} p{print} /^$/{p=0}' ; done > saida/pilhas.txt 2>/dev/null
echo "processadores: $(nproc), carga: $(cut -d" " -f1-3 /proc/loadavg)" >> saida/anr.txt
# o APK assinado de verdade: instala, abre e fica de pé
if [ -f assinado/app.apk ]; then
  P=app.kkengee.savings; adb uninstall $P; adb install assinado/app.apk | tee -a saida/teste.txt; adb logcat -c
  adb shell am start -W -n $P/.MainActivity | tee -a saida/teste.txt; sleep 5; adb exec-out screencap -p > saida/90-assinado.png
  adb shell pidof $P > /dev/null && ! adb logcat -d | grep -q "FATAL EXCEPTION" && echo "OK   APK assinado instala e abre" | tee -a saida/teste.txt || { echo "RUIM APK assinado" | tee -a saida/teste.txt; R=1; }
fi
exit "$R"
