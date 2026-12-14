#!/usr/bin/env bash
# Candado 009 · datos reales fuera del repo (productos es PÚBLICO).
# LISTA BLANCA: lista con git todo lo versionado en 009-2026-CEREBRO-IDC/ y falla si algún
# archivo no está permitido de forma EXPLÍCITA. Una lista negra de extensiones dejaba pasar
# decenas de formatos de datos o secretos (.jsonc, .sql, .txt, .yml, .eml, .npmrc, known_hosts,
# `x.csv~`, `x.csv:stream`...): lo que no se nombra aquí, no entra.
#
# Permitido SOLO si el nombre, EXACTO y sin normalizar (`X.MD` no pasa), cumple una de estas:
#   a. extensión final .mjs, .js, .sh, .md, .html, .css o .svg;
#   b. nombre exacto `_headers` o `.nvmrc`;
#   c. la ruta exacta 009-2026-CEREBRO-IDC/package.json;
#   d. fixture INVENTADO: ruta bajo 009-2026-CEREBRO-IDC/pruebas/ y nombre que termina
#      exactamente en `.ficticio.<ext>` con <ext> en json, jsonl, log, md, csv o txt.
# Aunque cumpla lo anterior, siempre se prohíbe: un archivo llamado bandeja.md (con cualquier
# mayúscula), un binario por CONTENIDO (git ls-files --eol: i/-text), un modo distinto de
# 100644 y 100755 (enlaces, submódulos), un blob de más de 524 288 bytes y una carpeta sin
# archivos versionados (un candado que no revisa nada no vale).
# LÍMITE CONOCIDO: el candado mira nombres, modos, tamaño y si el contenido es binario; NO lee el
# contenido. Datos reales dentro de un nombre permitido (.md, .js, .mjs, .sh, .html, .css, .svg o un
# `.ficticio.*` bajo pruebas/), o un binario sin NUL ni bytes de control, pasan este candado. Lo
# cubren los detectores de 008 antes de cada push y la revisión humana.
# Una extensión nueva entra a la lista blanca solo junto con su caso en
# candado-datos-reales.test.sh (esa prueba además muta este script y exige que lo detecte).
#
# Uso (desde la raíz del repo): bash 009-2026-CEREBRO-IDC/scripts/ci/candado-datos-reales.sh
#
# Las rutas se leen crudas y separadas por NUL (`core.quotepath=off`, `-z`): con la salida
# por defecto, git entrecomilla los nombres con tildes o eñes y la extensión deja de coincidir.
# Todo mensaje empieza con «❌ » y la ruta va después, con lo que no sea ASCII imprimible
# cambiado por «?»: una ruta no puede abrir una línea con `::` ni colar controles o bidi.
set -euo pipefail

carpeta="${CARPETA_009:-009-2026-CEREBRO-IDC}"
LIMITE_BYTES=524288

# Imprime una ruta solo con ASCII imprimible (0x20-0x7E); lo demás, incluidos controles y
# caracteres bidi como U+202E, sale como «?».
mostrar() { local LC_ALL=C; printf '%s' "${1//[^ -~]/?}"; }

# Lo que llegue por stdin se ignora: el listado lo hace este script. No se lee stdin a propósito:
# si quedara abierto sin EOF, el candado se colgaría.

lista_eol="$(mktemp)"
lista_modos="$(mktemp)"
trap 'rm -f "$lista_eol" "$lista_modos"' EXIT
git -c core.quotepath=off ls-files --eol -z -- "$carpeta" >"$lista_eol"
git -c core.quotepath=off ls-files -s -z -- "$carpeta" >"$lista_modos"

prohibidos=0
revisados=0
marca() { echo "❌ $1: $(mostrar "$2")"; prohibidos=$((prohibidos + 1)); }

# Modo y tamaño: solo archivos normales (100644 / 100755) de hasta LIMITE_BYTES.
# Formato: «<modo> <sha> <etapa>\t<ruta>\0».
while IFS= read -r -d '' registro; do
  info="${registro%%$'\t'*}"
  ruta="${registro#*$'\t'}"
  read -r modo sha _ <<<"$info"
  case "$modo" in
    100644|100755)
      if ! tam="$(git cat-file -s "$sha" 2>/dev/null)"; then
        marca "No se pudo leer el tamaño del archivo" "$ruta"
      elif (( tam > LIMITE_BYTES )); then
        marca "Archivo de más de $LIMITE_BYTES bytes ($tam)" "$ruta"
      fi
      ;;
    *) marca "Modo $modo no permitido (enlace simbólico, submódulo u otro; solo archivos normales)" "$ruta" ;;
  esac
done <"$lista_modos"

# Nombre y contenido. Formato: «i/<eol> w/<eol> attr/<attr>\t<ruta>\0».
while IFS= read -r -d '' registro; do
  info="${registro%%$'\t'*}"
  ruta="${registro#*$'\t'}"
  revisados=$((revisados + 1))

  # Binario por contenido (lista de binarios permitidos: vacía a propósito; el frente que
  # necesite uno, p. ej. una fuente .woff2, lo agrega aquí con su razón y su caso de prueba).
  if [[ "$info" == i/-text* ]]; then
    marca "Archivo binario versionado (contenido no es texto)" "$ruta"
    continue
  fi

  nombre="${ruta##*/}"
  # Solo para el bloqueo de bandeja.md: la lista blanca compara el nombre tal cual.
  minus="$(printf '%s' "$nombre" | tr '[:upper:]' '[:lower:]')"
  if [[ "$minus" == "bandeja.md" ]]; then
    marca "bandeja.md versionada (la bandeja es dato real)" "$ruta"
    continue
  fi

  permitido=0
  case "$nombre" in
    *.mjs|*.js|*.sh|*.md|*.html|*.css|*.svg) permitido=1 ;;
    _headers|.nvmrc) permitido=1 ;;
  esac
  if [[ "$ruta" == "$carpeta/package.json" ]]; then permitido=1; fi
  if [[ "$ruta" == "$carpeta/pruebas/"* ]]; then
    case "$nombre" in
      *.ficticio.json|*.ficticio.jsonl|*.ficticio.log|*.ficticio.md|*.ficticio.csv|*.ficticio.txt) permitido=1 ;;
    esac
  fi

  if (( permitido == 0 )); then
    marca "No está en la lista blanca (si es INVENTADO y va en pruebas/, nómbrelo «.ficticio.<ext>»)" "$ruta"
  fi
done <"$lista_eol"

if (( revisados == 0 )); then
  echo "❌ candado-datos-reales: 0 archivos versionados en $(mostrar "$carpeta")/ (un candado que no revisa nada no vale)."
  exit 1
fi
if (( prohibidos > 0 )); then
  echo "❌ candado-datos-reales: $prohibidos problema(s). Los datos reales viven solo en el servidor."
  exit 1
fi
echo "✅ candado-datos-reales: $revisados archivo(s) de la lista blanca, sin datos reales, binarios, tamaños ni modos raros."
