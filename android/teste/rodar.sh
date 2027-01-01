#!/usr/bin/env bash
# Chamado com o emulador já ligado.
mkdir -p saida; find . -name teste.apk -not -path './saida/*' -exec cp {} saida/ \;; find . -name '*.pem' -not -path './android/*' -exec cp {} android/teste/ \;
node android/teste/servidor.mjs > saida/servidor.txt 2>&1 &
sleep 2
node android/teste/teste.mjs 2>&1 | tee saida/teste.txt
exit "${PIPESTATUS[0]}"
