#!/usr/bin/env bash
# Prueba de si-hay-prisma.sh: cada caso arma una carpeta temporal con un package.json inventado
# y corre el script desde ella, igual que el CI desde la carpeta del producto.
#
# Uso: bash 010-2026-VIGIA-SOCIAL/scripts/ci/si-hay-prisma.test.sh
#
# Prueba de segundo nivel: SI_HAY_PRISMA apunta la prueba a otro script, p. ej. una copia mutada
# (con `--if-present`, o que salga siempre 0). Con ella DEBE salir != 0.
# En CI no se define: se prueba el script de esta misma carpeta.
set -uo pipefail
aqui="$(cd "$(dirname "$0")" && pwd)"
guion="${SI_HAY_PRISMA:-$aqui/si-hay-prisma.sh}"
[[ -f "$guion" ]] || { echo "❌ No existe el script «$guion»"; exit 1; }
# Ruta absoluta: el script se ejecuta desde una carpeta temporal.
guion="$(cd "$(dirname "$guion")" && pwd)/$(basename "$guion")"
unset npm_config_if_present # heredado, taparía un script que falta
unset npm_config_loglevel   # con «npm run -s» llega «silent» y npm calla «Missing script»
tmp_raiz="$(mktemp -d)"
trap 'rm -rf "$tmp_raiz"' EXIT
fallas=0
n=0

# Crea una carpeta con un package.json falso y deja su ruta en `carpeta`.
nueva_carpeta() { # contenido de "scripts"
  n=$((n + 1))
  carpeta="$tmp_raiz/c$n"
  mkdir -p "$carpeta"
  printf '{ "name": "inventado", "private": true, "scripts": { %s } }\n' "$1" >"$carpeta/package.json"
}
# Corre el script dentro de `carpeta`. Deja el código en `estado` y lo impreso en `salida`.
corre() {
  estado=0
  salida="$(cd "$carpeta" && bash "$guion" "$@" 2>&1)" || estado=$?
}
acierto() { echo "✅ $1"; }
falla() { echo "❌ $1 (código $estado)"; fallas=$((fallas + 1)); }

pasa='"db:generate": "echo corrio > marca"'
revienta='"db:generate": "echo corrio > marca && exit 3"'

nueva_carpeta "$pasa"
corre db:generate
if (( estado == 0 )) && [[ "$salida" == *"sin base todavía: se omite db:generate"* && ! -e "$carpeta/marca" ]]; then
  acierto "sin prisma/: omite con mensaje y sale 0"
else falla "sin prisma/ debía omitir con mensaje y salir 0"; fi

nueva_carpeta '"otro": "exit 0"'
mkdir "$carpeta/prisma"
corre db:generate
if (( estado != 0 )) && [[ "$salida" == *"Missing script"* ]]; then
  acierto "con prisma/ y sin el script: falla"
else falla "con prisma/ y sin el script debía fallar con «Missing script»"; fi

# npm lee `npm_config_if_present` del entorno: heredado, un script ausente saldría 0.
nueva_carpeta '"otro": "exit 0"'
mkdir "$carpeta/prisma"
export npm_config_if_present=true
corre db:generate
unset npm_config_if_present
if (( estado != 0 )) && [[ "$salida" == *"Missing script"* ]]; then
  acierto "con npm_config_if_present=true y sin el script: falla"
else falla "con npm_config_if_present=true y sin el script debía fallar con «Missing script»"; fi

nueva_carpeta "$revienta"
mkdir "$carpeta/prisma"
corre db:generate
if (( estado != 0 )) && [[ -e "$carpeta/marca" ]]; then
  acierto "con prisma/ y script que falla: falla"
else falla "con prisma/ y un script que falla debía correrlo y fallar"; fi

nueva_carpeta "$pasa"
mkdir "$carpeta/prisma"
corre db:generate
if (( estado == 0 )) && [[ -e "$carpeta/marca" ]]; then
  acierto "con prisma/ y script que pasa: lo corre y sale 0"
else falla "con prisma/ y un script que pasa debía correrlo y salir 0"; fi

nueva_carpeta "$pasa"
corre
if (( estado != 0 )); then acierto "sin argumento: falla"; else falla "sin argumento debía fallar"; fi
corre ""
if (( estado != 0 )); then acierto "argumento vacío: falla"; else falla "un argumento vacío debía fallar"; fi

corre db:generate sobra
if (( estado != 0 )); then acierto "dos argumentos: falla"; else falla "dos argumentos debían fallar"; fi

# Un `--if-present` colado como argumento haría que npm no fallara.
mkdir "$carpeta/prisma"
corre --if-present
if (( estado != 0 )); then acierto "una opción como argumento: falla"; else falla "una opción como argumento debía fallar"; fi

# Fuera de la carpeta del producto no hay prisma/: omitir ahí sería un verde en falso.
nueva_carpeta "$pasa"
rm "$carpeta/package.json"
corre db:generate
if (( estado != 0 )); then acierto "sin package.json en la carpeta: falla"; else falla "sin package.json debía fallar"; fi

if (( fallas > 0 )); then echo "❌ $fallas caso(s) de si-hay-prisma fallaron"; exit 1; fi
echo "✅ si-hay-prisma: todos los casos se comportan como se espera"
