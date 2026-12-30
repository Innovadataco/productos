#!/usr/bin/env bash
# Candado 010 · datos reales fuera del repo (productos es PÚBLICO).
# Lista con git todo lo versionado en 010-2026-VIGIA-SOCIAL/ y falla si algún archivo
# es de los que típicamente traen datos reales: extractos, exportaciones, capturas, audio y
# video, correo y contactos, bases de datos, comprimidos, volcados de API o de redes
# (.har, .jsonl), claves o secretos. También falla con enlaces simbólicos y submódulos.
# Excepción única: archivos de prueba INVENTADOS de datos, marcados `.ficticio.` en el nombre
# (nunca para claves ni secretos).
#
# Uso (desde la raíz del repo): bash 010-2026-VIGIA-SOCIAL/scripts/ci/candado-datos-reales.sh
# Con CANDADO_RANGO (p. ej. `origin/main...HEAD`) revisa además los nombres de todo archivo
# añadido o modificado en cualquier commit del rango, aunque después se haya borrado.
#
# Las rutas se leen crudas y separadas por NUL (`core.quotepath=off`, `-z`): con la
# salida por defecto, git entrecomilla los nombres con tildes o eñes
# («"Informaci\303\263n.csv"») y la extensión deja de coincidir.
set -euo pipefail

carpeta="${CARPETA_010:-010-2026-VIGIA-SOCIAL}"

# Imprime una ruta sin caracteres de control ni `##[` (evita romper el log o inyectar comandos de Actions).
mostrar() {
  local limpia="${1//[[:cntrl:]]/?}" marca='##['
  printf '%s' "${limpia//"$marca"/##?}"
}

# El listado lo hace este script. No se lee stdin a propósito: si quedara abierto sin EOF,
# el candado se colgaría.

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
git -c core.quotepath=off ls-files -s -z -- "$carpeta" >"$tmp/indice"

prohibidos=0

# Entradas de `ls-files -s`: «<modo> <objeto> <etapa>TAB<ruta>».
: >"$tmp/rutas"
while IFS= read -r -d '' entrada; do
  modo="${entrada%% *}"
  ruta="${entrada#*$'\t'}"
  case "$modo" in
    120000)
      echo "❌ Enlace simbólico versionado: $(mostrar "$ruta")"
      prohibidos=$((prohibidos + 1))
      ;;
    160000)
      echo "❌ Submódulo versionado: $(mostrar "$ruta")"
      prohibidos=$((prohibidos + 1))
      ;;
  esac
  printf '%s\0' "$ruta" >>"$tmp/rutas"
done <"$tmp/indice"

# Historia del rango. `a...b` se convierte en `a..b`: en `git log`, los tres puntos incluirían
# también los commits que solo están en la base. `-m` muestra lo que entra en las fusiones.
if [[ -n "${CANDADO_RANGO:-}" ]]; then
  git -c core.quotepath=off log -m --no-renames --diff-filter=AMT --name-only -z --format= \
    "${CANDADO_RANGO/.../..}" -- "$carpeta" >>"$tmp/rutas"
fi
sort -z -u "$tmp/rutas" >"$tmp/unicas"

while IFS= read -r -d '' ruta; do
  [[ -n "$ruta" ]] || continue
  nombre="${ruta##*/}"
  # Sin espacios, tabuladores ni puntos al final (`extracto.csv ` o `extracto.csv.` no deben escapar).
  while [[ "$nombre" == *[[:space:]] || "$nombre" == *"." ]]; do nombre="${nombre%?}"; done
  minus="$(printf '%s' "$nombre" | tr '[:upper:]' '[:lower:]')"

  # Secretos y claves: siempre prohibidos, sin excepción `.ficticio.`. Se permite .env.example.
  # (`*.env` cubre también `.env`.)
  if [[ "$minus" != ".env.example" ]]; then
    case "$minus" in
      .env.*|*.env|.env~|.env-*|.env_*|env.local|.envrc|.netrc|.npmrc|id_rsa*|id_ed25519*|id_ecdsa*|\
      *.pem|*.key|*.key.*|*.p8|*.p12|*.pfx|*.jks|*.keystore|*.kdbx|*.ppk|*.gpg|\
      credentials*.json|token*.json|cookies*.txt)
        echo "❌ Secreto o clave versionado: $(mostrar "$ruta")"
        prohibidos=$((prohibidos + 1))
        continue
        ;;
    esac
  fi

  case "$minus" in
    *.csv|*.tsv|*.xlsx|*.xls|*.xlsm|*.xlsb|*.ods|*.numbers|*.doc|*.docx|*.docm|*.pptx|*.pptm|*.odt|*.pdf|*.ofx|*.qif|\
    *.png|*.jpg|*.jpeg|*.webp|*.avif|*.heic|*.heif|*.gif|*.bmp|*.tif|*.tiff|\
    *.m4a|*.mp3|*.ogg|*.opus|*.mp4|*.mov|\
    *.eml|*.mbox|*.vcf|\
    *.zip|*.7z|*.gz|*.tgz|*.tar|*.rar|*.xz|*.bz2|\
    *.sqlite|*.sqlite3|*.sqlite-*|*.db|*.db-*|*.mdb|*.dump|*.pgdump|*.backup|*.parquet|*.log|\
    *.har|*.jsonl|*.ndjson|*.har.*|*.jsonl.*|\
    *.bak|*.old|*.orig|*~|*.csv.*|*.xlsx.*|*.pdf.*)
      # Excepción: el nombre termina EXACTAMENTE en `.ficticio.<ext>`, en minúsculas.
      sin_ext="${nombre%.*}"
      if [[ "$sin_ext" != *.ficticio ]]; then
        echo "❌ Posible dato real (extracto, exportación, captura, volcado, base o comprimido): $(mostrar "$ruta")"
        echo "   Si es un dato de prueba INVENTADO, renómbralo con «.ficticio.» (ej. menciones.ficticio.jsonl)."
        prohibidos=$((prohibidos + 1))
      fi
      ;;
  esac
done <"$tmp/unicas"

if (( prohibidos > 0 )); then
  echo "❌ candado-datos-reales: $prohibidos archivo(s) prohibido(s). Los datos reales no entran al repo."
  exit 1
fi
echo "✅ candado-datos-reales: sin extractos, capturas, volcados, bases, claves ni secretos versionados."
