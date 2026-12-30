#!/usr/bin/env bash
# Candado 010 · datos reales fuera del repo (productos es PÚBLICO).
# Lista con git todo lo versionado en 010-2026-VIGIA-SOCIAL/ y falla si algún archivo
# es de los que típicamente traen datos reales: extractos, exportaciones, capturas, audio y
# video, correo y contactos, bases de datos, comprimidos, volcados de API o de redes
# (.har, .jsonl), claves o secretos. También falla con enlaces simbólicos y submódulos.
# Excepción única: archivos de prueba INVENTADOS de datos, marcados `.ficticio.` en el nombre
# (nunca para claves ni secretos).
# `.json`, `.sql` y `.yml` sirven para el proyecto y también para volcar datos (la respuesta de la
# API de una red es un `.json`; un respaldo, un `.sql`), así que se admiten solo así:
#   · `.json`: las rutas exactas de la lista cerrada de abajo (raíz del producto), o
#     `.ficticio.json`. `.json5`, `.jsonc`, `.geojson` y las dobles extensiones `.json.*` y
#     `.sql.*` se tratan como datos.
#   · `.sql`: solo `prisma/migrations/<carpeta>/migration.sql` y `prisma/privilegios.sql`, desde la
#     raíz del producto, o `.ficticio.sql`.
#   · `.yml` y `.yaml`: solo `docker-compose.yml` en la raíz del producto, o inventados. La ruta se
#     compara exacta: `docker-compose.YML` se bloquea.
#   · `.txt` y `.xml`: solo inventados.
# Además, toda ruta se limita a ASCII imprimible y áéíóúüñÁÉÍÓÚÜÑ (sin excepción `.ficticio.`): un
# espacio de ancho cero o una letra de ancho completo esquivarían las reglas por extensión.
#
# Uso (desde la raíz del repo): bash 010-2026-VIGIA-SOCIAL/scripts/ci/candado-datos-reales.sh
# Con CANDADO_RANGO (p. ej. `origin/main...HEAD`) revisa además los nombres de todo archivo
# añadido o modificado en cualquier commit del rango, aunque después se haya borrado.
#
# Las rutas se leen crudas y separadas por NUL (`core.quotepath=off`, `-z`): con la
# salida por defecto, git entrecomilla los nombres con tildes o eñes
# («"Informaci\303\263n.csv"») y la extensión deja de coincidir.
set -euo pipefail
# Todo por bytes, igual en macOS y en Linux: en un locale UTF-8, el `read` de bash 3.2 recodifica
# los bytes sueltos (y podría volverlos una letra permitida) y `tr` falla con ellos.
export LC_ALL=C

carpeta="${CARPETA_010:-010-2026-VIGIA-SOCIAL}"
# Única forma de una migración de Prisma.
migracion="^$carpeta/prisma/migrations/[^/]+/migration\.sql$"
# git resuelve las rutas desde el directorio actual: se trabaja desde la raíz del repo, o al
# correrlo desde la carpeta del producto no listaría nada y pasaría en falso.
raiz="$(git rev-parse --show-toplevel)"
cd "$raiz"

# Imprime una ruta sin caracteres de control ni `##[` (evita romper el log o inyectar comandos de Actions).
mostrar() {
  local limpia="${1//[[:cntrl:]]/?}" marca='##['
  printf '%s' "${limpia//"$marca"/##?}"
}

# Verdadero si la ruta solo usa ASCII imprimible y las letras de la lista (compara bytes). Cada letra
# permitida se cambia por `_`, no se borra: borrarla podría juntar bytes sueltos y armar otra.
ruta_permitida() {
  local resto="$1" letra
  # á é í ó ú ü ñ · Á É Í Ó Ú Ü Ñ, en UTF-8.
  for letra in $'\xc3\xa1' $'\xc3\xa9' $'\xc3\xad' $'\xc3\xb3' $'\xc3\xba' $'\xc3\xbc' $'\xc3\xb1' \
    $'\xc3\x81' $'\xc3\x89' $'\xc3\x8d' $'\xc3\x93' $'\xc3\x9a' $'\xc3\x9c' $'\xc3\x91'; do
    resto="${resto//"$letra"/_}"
  done
  [[ "$resto" != *[!\ -~]* ]]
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

  # Después de los secretos (se reportan como tales) y antes de las extensiones.
  if ! ruta_permitida "$ruta"; then
    echo "❌ Carácter fuera de lista en el nombre (invisible, de ancho completo u otro): $(mostrar "$ruta")"
    prohibidos=$((prohibidos + 1))
    continue
  fi

  es_dato=0
  case "$minus" in
    *.csv|*.tsv|*.xlsx|*.xls|*.xlsm|*.xlsb|*.ods|*.numbers|*.doc|*.docx|*.docm|*.pptx|*.pptm|*.odt|*.pdf|*.ofx|*.qif|\
    *.png|*.jpg|*.jpeg|*.webp|*.avif|*.heic|*.heif|*.gif|*.bmp|*.tif|*.tiff|\
    *.m4a|*.mp3|*.ogg|*.opus|*.mp4|*.mov|\
    *.eml|*.mbox|*.vcf|\
    *.zip|*.7z|*.gz|*.tgz|*.tar|*.rar|*.xz|*.bz2|\
    *.sqlite|*.sqlite3|*.sqlite-*|*.db|*.db-*|*.mdb|*.dump|*.pgdump|*.backup|*.parquet|*.log|\
    *.har|*.jsonl|*.ndjson|*.har.*|*.jsonl.*|*.json5|*.jsonc|*.geojson|*.json.*|*.sql.*|\
    *.txt|*.xml|\
    *.bak|*.old|*.orig|*~|*.csv.*|*.xlsx.*|*.pdf.*)
      es_dato=1
      ;;
  esac
  # Lista cerrada de `.json`: se compara la ruta exacta. Para sumar uno, se agrega aquí.
  if [[ "$minus" == *.json ]]; then
    case "$ruta" in
      "$carpeta"/package.json|"$carpeta"/package-lock.json|"$carpeta"/tsconfig.json) ;;
      *) es_dato=1 ;;
    esac
  fi
  # Lista cerrada de `.yml` y `.yaml`, también por ruta exacta.
  if [[ "$minus" == *.yml || "$minus" == *.yaml ]]; then
    case "$ruta" in
      "$carpeta"/docker-compose.yml) ;;
      *) es_dato=1 ;;
    esac
  fi
  # `.sql`: las migraciones (un solo nivel) y los privilegios, desde la raíz del producto.
  if [[ "$minus" == *.sql ]]; then
    if ! [[ "$ruta" =~ $migracion || "$ruta" == "$carpeta/prisma/privilegios.sql" ]]; then
      es_dato=1
    fi
  fi

  # Excepción: el nombre termina EXACTAMENTE en `.ficticio.<ext>`, en minúsculas.
  sin_ext="${nombre%.*}"
  if (( es_dato )) && [[ "$sin_ext" != *.ficticio ]]; then
    echo "❌ Posible dato real (extracto, exportación, captura, volcado, base o comprimido): $(mostrar "$ruta")"
    echo "   Si es un dato de prueba INVENTADO, renómbralo con «.ficticio.» (ej. menciones.ficticio.jsonl)."
    prohibidos=$((prohibidos + 1))
  fi
done <"$tmp/unicas"

if (( prohibidos > 0 )); then
  echo "❌ candado-datos-reales: $prohibidos archivo(s) prohibido(s). Los datos reales no entran al repo."
  exit 1
fi
echo "✅ candado-datos-reales: sin extractos, capturas, volcados, bases, claves ni secretos versionados."
