#!/usr/bin/env bash
# Prueba por mutación del candado, de punta a punta: cada caso crea un repo git
# temporal con el archivo versionado y corre el candado igual que el CI.
# Cada caso prohibido DEBE hacerlo fallar y cada caso permitido DEBE pasar.
# Si alguien afloja el candado (o vuelve a leer rutas entrecomilladas), se pone rojo.
#
# Uso: bash 010-2026-VIGIA-SOCIAL/scripts/ci/candado-datos-reales.test.sh
#
# Prueba de segundo nivel (¿esta prueba ve un candado aflojado?): la variable CANDADO
# apunta la prueba a otro candado, p. ej. una copia mutada. Ejemplo:
#   sed '/\*\.jsonl/d' candado-datos-reales.sh > /ruta/temporal/mutado.sh
#   CANDADO=/ruta/temporal/mutado.sh bash candado-datos-reales.test.sh   # DEBE salir != 0
# En CI no se define: se prueba el candado de esta misma carpeta.
set -uo pipefail
aqui="$(cd "$(dirname "$0")" && pwd)"
candado="${CANDADO:-$aqui/candado-datos-reales.sh}"
# Ruta absoluta: el candado se ejecuta desde un repo temporal.
[[ -f "$candado" ]] || { echo "❌ No existe el candado «$candado»"; exit 1; }
candado="$(cd "$(dirname "$candado")" && pwd)/$(basename "$candado")"
unset CARPETA_010 CANDADO_RANGO # los casos fijan carpeta y rango
tmp_raiz="$(mktemp -d)"
trap 'rm -rf "$tmp_raiz"' EXIT
fallas=0
n=0

# Crea un repo git temporal y deja su ruta en la variable `repo`.
nuevo_repo() {
  n=$((n + 1))
  repo="$tmp_raiz/r$n"
  mkdir -p "$repo/010-2026-VIGIA-SOCIAL"
  git -C "$repo" init -q
}
pon_archivo() { # repo, ruta dentro de 010
  mkdir -p "$1/$(dirname "010-2026-VIGIA-SOCIAL/$2")"
  printf 'contenido inventado\n' >"$1/010-2026-VIGIA-SOCIAL/$2"
  git -C "$1" add -f -- "010-2026-VIGIA-SOCIAL/$2"
}
confirma() { # repo, mensaje
  git -C "$1" -c user.name=prueba -c user.email=prueba@example.invalid -c commit.gpgsign=false \
    commit -q --allow-empty -m "$2"
}
# Corre el candado en un repo. Deja el código en `estado` y lo impreso en `salida`.
corre_en() { # repo, rango (opcional)
  estado=0
  salida="$(cd "$1" && CANDADO_RANGO="${2:-}" bash "$candado" 2>&1)" || estado=$?
}
corre_candado_con() {
  nuevo_repo
  pon_archivo "$repo" "$1"
  corre_en "$repo"
}

acierto() { echo "✅ $1"; }
falla() { echo "❌ $1"; fallas=$((fallas + 1)); }

# Bloquear es salir con 1. Cualquier otro código (sintaxis rota, git caído) no cuenta
# como bloqueo: un candado que se cae no es un candado que muerde.
espera_bloqueo() { # descripción, texto que debe aparecer (opcional)
  if (( estado == 0 )); then falla "MUTANTE VIVO: el candado dejó pasar $1"
  elif (( estado != 1 )); then falla "El candado se rompió (código $estado) con $1"
  elif [[ -n "${2:-}" && "$salida" != *"$2"* ]]; then falla "Bloqueó $1 sin decir «$2»"
  else acierto "bloquea: $1"; fi
}
espera_paso() {
  if (( estado == 0 )); then acierto "permite: $1"; else falla "FALSO POSITIVO: el candado bloqueó $1"; fi
}
debe_fallar() { corre_candado_con "$1"; espera_bloqueo "«$1»" "${2:-}"; }
# Un secreto debe bloquearse COMO secreto: si solo lo atrapa la regla de datos (que admite
# `.ficticio.`), la regla de secretos se aflojó.
debe_ser_secreto() { debe_fallar "$1" "Secreto o clave"; }
debe_pasar() { corre_candado_con "$1"; espera_paso "«$1»"; }

# Una entrada por cada extensión de datos del candado. Cada una se bloquea, y con
# `.ficticio.` se permite.
EXTENSIONES_DE_DATOS=(
  csv tsv xlsx xls xlsm xlsb ods numbers doc docx docm pptx pptm odt pdf ofx qif
  png jpg jpeg webp avif heic heif gif bmp tif tiff
  zip 7z gz tgz tar rar xz bz2
  sqlite sqlite3 db mdb dump pgdump backup parquet log
  har jsonl ndjson eml mbox vcf m4a mp3 ogg opus mp4 mov
  bak old orig json5 jsonc geojson
  txt xml yaml yml
)
for ext in "${EXTENSIONES_DE_DATOS[@]}"; do
  debe_fallar "datos/muestra.$ext"
  debe_pasar "datos/muestra.ficticio.$ext"
done

# Patrones de datos que no son una extensión simple.
for nombre in muestra.har.zzz muestra.jsonl.zzz muestra.csv.zzz muestra.xlsx.zzz muestra.pdf.zzz \
  muestra.db-wal muestra.sqlite-journal muestra.csv~ notas~; do
  debe_fallar "datos/$nombre"
done

# Dobles extensiones de volcado (`respuesta.json.txt`, `respaldo.sql.zip`): tampoco pasan, ni en
# prisma/. Con `.ficticio.` antes de la última extensión, sí.
for nombre in datos/muestra.json.zzz datos/muestra.sql.zzz prisma/respaldo.sql.zzz datos/MUESTRA.JSON.ZZZ; do
  debe_fallar "$nombre"
done
debe_pasar "datos/muestra.json.ficticio.zzz"
debe_pasar "datos/muestra.sql.ficticio.zzz"

# Una entrada por cada patrón de secreto o clave (sin excepción .ficticio.).
SECRETOS=(
  .env backend/.env.production .env.local prod.env .envrc .netrc .npmrc .env~ .env-prod .env_prod env.local
  .ssh/id_rsa .ssh/id_ed25519 .ssh/id_ecdsa
  certs/servidor.pem certs/servidor.key certs/firma.p8 certs/a.p12 certs/a.pfx certs/a.jks
  certs/a.keystore certs/a.kdbx certs/a.ppk certs/a.gpg certs/servidor.key.txt
  credentials.json credentials-prod.json token.json token_acceso.json cookies.txt cookies-sesion.txt
  certs/servidor.ficticio.pem certs/servidor.ficticio.key credentials.ficticio.json token.ficticio.json
)
for ruta in "${SECRETOS[@]}"; do debe_ser_secreto "$ruta"; done

# Casos con nombre difícil
debe_fallar "Informacion financiera.CSV"
debe_fallar "docs/captura.PNG"
# Nombres con tildes y eñes (git los entrecomilla si no se usa quotepath=off y -z)
debe_fallar "Información financiera.csv"
debe_fallar "Año 2026/extracto compañía.pdf"
debe_fallar "Posición.xlsx"
debe_fallar "red/captura sesión.HAR"
debe_fallar "Menciones año.CSV"
debe_fallar "volcado/Menciones.JSONL"
# Espacios, tabuladores y puntos al final no sirven para escapar
debe_fallar "respaldo.sqlite "
debe_fallar "respaldo.sqlite."
debe_fallar "respaldo.sqlite"$'\t'
debe_fallar "respaldo.sqlite"$'\t. '
debe_ser_secreto "certs/servidor.pem"$'\t'
# La excepción .ficticio. exige el sufijo exacto en minúsculas
debe_fallar "ordenes.FICTICIO.csv"
debe_fallar "a.ficticio.b.csv"
debe_fallar "volcado/menciones.FICTICIO.jsonl"

# JSON: un volcado de la API de una red es un .json. Solo pasan las rutas exactas de la lista
# cerrada (en la raíz del producto) y los inventados .ficticio.json.
for ruta in datos/package.json src/tsconfig.json tests/package-lock.json \
  010-2026-VIGIA-SOCIAL/package.json PACKAGE.JSON mi-package.json package.json.json "package.json "; do
  debe_fallar "$ruta"
done
for ruta in datos/menciones.json src/x/volcado.JSON datos/package.json.json datos/mi-package.json \
  datos/menciones.FICTICIO.json "datos/menciones.json " datos/menciones.JSON. datos/PACKAGE.JSON; do
  debe_fallar "$ruta"
done
# SQL: un respaldo es un .sql. Solo pasa dentro de prisma/ en la raíz del producto, o inventado.
for ruta in notas/respaldo.sql respaldo.SQL prisma-falso/x.sql otra/prisma/x.sql Prisma/x.sql \
  prisma.sql "notas/respaldo.sql." ; do
  debe_fallar "$ruta"
done
# Dentro de prisma/ solo pasan las migraciones (un nivel) y privilegios.sql, con ruta exacta.
for ruta in prisma/dump.sql prisma/sub/dump.SQL prisma/migrations/a/b/migration.sql prisma/migrations/a/otro.sql \
  prisma/migrations/migration.sql prisma/migrations/a/migration.SQL prisma/migrations/a/MIGRATION.sql \
  "prisma/migrations/a/migration.sql." prisma/sub/privilegios.sql prisma/Privilegios.sql privilegios.sql \
  otra/prisma/migrations/a/migration.sql prisma/migrations/a/migration.sql/dump.sql; do
  debe_fallar "$ruta"
done
debe_pasar "prisma/privilegios.sql"

# YAML: solo docker-compose.yml en la raíz del producto, con esa ruta exacta (mayúsculas incluidas:
# `.YML` se bloquea). TXT y XML: solo inventados.
for ruta in respuesta.txt respuesta.xml respuesta.yaml datos/docker-compose.yml docker-compose.YML \
  DOCKER-COMPOSE.yml docker-compose.yaml mi-docker-compose.yml "docker-compose.yml." "docker-compose.yml " \
  respuesta.TXT; do
  debe_fallar "$ruta" "Posible dato real"
done
debe_pasar "docker-compose.yml"
debe_pasar "notas.ficticio.txt"

# Nombres con caracteres invisibles, de ancho completo o fuera de la lista (ASCII imprimible y
# áéíóúüñÁÉÍÓÚÜÑ): son una forma de esquivar las extensiones. Sin excepción `.ficticio.`.
FUERA="Carácter fuera de lista"
debe_fallar "a.json"$'\xe2\x80\x8b' "$FUERA"        # espacio de ancho cero tras la extensión
debe_fallar "a.csv"$'\xe2\x80\x8b' "$FUERA"
debe_fallar "a."$'\xef\xbd\x8a'"son" "$FUERA"       # «j» de ancho completo
debe_fallar "a"$'\xef\xbc\x8e'"json" "$FUERA"       # punto de ancho completo
debe_fallar "x"$'\xc2\xa0'".csv" "$FUERA"           # espacio de no separación
debe_fallar "datos"$'\xe2\x80\x8b'"/notas.md" "$FUERA" # también en las carpetas
debe_fallar "a"$'\x7f'".md" "$FUERA"
debe_fallar "a.ficticio"$'\xe2\x80\x8b'".md" "$FUERA"
debe_fallar "nombre_à.md" "$FUERA"                   # tilde que no está en la lista
debe_fallar "informe 😀.md" "$FUERA"
debe_pasar "docs/decisión.md"
debe_pasar "año/señal.md"
debe_pasar "docs/ÁÉÍÓÚÜÑ áéíóúüñ.md"
debe_pasar "docs/a ~!{}.md" # extremos del ASCII imprimible
# El resultado no depende del locale de quien lo corre: se prueba en C y en UTF-8.
# Los nombres que no son UTF-8 válido se escriben directo al índice (macOS no los admite en disco).
indice_con() { # ruta dentro de 010, en bytes
  nuevo_repo
  git -C "$repo" update-index --add --cacheinfo \
    "100644,1111111111111111111111111111111111111111,010-2026-VIGIA-SOCIAL/$1"
  corre_en "$repo"
}
for idioma in C en_US.UTF-8; do
  export LC_ALL="$idioma"
  debe_pasar "docs/decisión.md"
  debe_pasar "package.json"
  debe_fallar "nombre_à.md" "$FUERA"
  debe_fallar "a.csv"$'\xe2\x80\x8b' "$FUERA"
  # Quitar la letra de dentro (á) no puede «armar» otra (é) con los bytes de alrededor.
  indice_con "a"$'\xc3\xc3\xa1\xa9'".md"
  espera_bloqueo "en $idioma, bytes que rodean una letra permitida" "$FUERA"
  indice_con "a"$'\xff'".csv"
  espera_bloqueo "en $idioma, un byte que no es UTF-8" "$FUERA"
  # Un byte suelto no puede recodificarse como una letra permitida (`read` de bash 3.2 lo hace
  # en un locale UTF-8).
  indice_con "a"$'\xe1'".md"
  espera_bloqueo "en $idioma, un byte suelto que parece á en Latin-1" "$FUERA"
  unset LC_ALL
done

debe_pasar "package-lock.json"
debe_pasar "tests/fixtures/menciones.ficticio.json"
debe_pasar "tests/fixtures/semilla.ficticio.sql"
# Con rango, un volcado añadido y luego borrado también cuenta.
nuevo_repo
confirma "$repo" base
base="$(git -C "$repo" rev-parse HEAD)"
pon_archivo "$repo" "datos/respuesta.json"
confirma "$repo" "añade"
git -C "$repo" rm -q -- 010-2026-VIGIA-SOCIAL/datos/respuesta.json
confirma "$repo" "borra"
corre_en "$repo" "$base...HEAD"
espera_bloqueo "con rango, un JSON añadido y luego borrado" "respuesta.json"

# El candado revisa lo mismo desde cualquier carpeta del repo (`npm run test:candados` lo corre
# desde la carpeta del producto).
nuevo_repo
pon_archivo "$repo" "datos/muestra.csv"
corre_en "$repo/010-2026-VIGIA-SOCIAL"
espera_bloqueo "desde la carpeta del producto, un extracto" "muestra.csv"

# Permitidos
debe_pasar "tests/fixtures/dividendos año.ficticio.csv"
debe_pasar ".env.example"
debe_pasar "AGENTS.md"
debe_pasar "package.json"
debe_pasar "prisma/migrations/0001_inicial/migration.sql"
debe_pasar "src/app/page.tsx"
debe_pasar "src/registro/log.ts"
debe_pasar "docs/decisión.md"
debe_pasar "x.csv.ficticio.md"
debe_pasar "next-env.d.ts"
debe_pasar "src/app/favicon.ico"
debe_pasar "public/logo.svg"
debe_pasar "tsconfig.json"

# Enlaces simbólicos y submódulos: apuntan fuera de lo que el candado puede revisar.
nuevo_repo
ln -s /ruta/inventada/fuera "$repo/010-2026-VIGIA-SOCIAL/enlace.md"
git -C "$repo" add -f -- 010-2026-VIGIA-SOCIAL/enlace.md
corre_en "$repo"
espera_bloqueo "un enlace simbólico" "Enlace simbólico"
nuevo_repo
git -C "$repo" update-index --add --cacheinfo "160000,1111111111111111111111111111111111111111,010-2026-VIGIA-SOCIAL/modulo"
corre_en "$repo"
espera_bloqueo "un submódulo" "Submódulo"

# Un nombre de archivo no puede inyectar comandos en el log de Actions.
corre_candado_con 'a##[error]b.csv'
espera_bloqueo "un nombre con ##[" "##?error]"
if [[ "$salida" == *'##['* ]]; then falla "La salida conserva «##[»"; else acierto "neutraliza «##[»"; fi

# Ni con saltos de línea: `::comando::` al principio de una línea lo ejecutaría Actions.
corre_candado_con $'a\n::error::inventado.csv'
espera_bloqueo "un nombre con salto de línea"
if [[ "$salida" == *$'\n::error'* ]]; then falla "La salida conserva el salto de línea"; else acierto "neutraliza los controles"; fi

# Un secreto se cuenta una sola vez, aunque su nombre también parezca un dato.
corre_candado_con ".env.csv"
espera_bloqueo "«.env.csv»" "1 archivo(s) prohibido(s)"

# Con CANDADO_RANGO se revisan todos los commits, no solo la punta.
nuevo_repo
confirma "$repo" base
base="$(git -C "$repo" rev-parse HEAD)"
pon_archivo "$repo" "datos/extracto.csv"
confirma "$repo" "añade"
git -C "$repo" rm -q -- 010-2026-VIGIA-SOCIAL/datos/extracto.csv
confirma "$repo" "borra"
corre_en "$repo"
espera_paso "sin rango, un archivo ya borrado"
corre_en "$repo" "$base...HEAD"
espera_bloqueo "con rango, un archivo añadido y luego borrado" "extracto.csv"
corre_en "$repo" "no-existe...HEAD"
if (( estado != 0 )); then acierto "un rango inválido no pasa"; else falla "Un rango inválido pasó en silencio"; fi

# Lo que solo está en la base no es del PR: `a...HEAD` no debe revisarlo.
nuevo_repo
confirma "$repo" base
principal="$(git -C "$repo" symbolic-ref --short HEAD)"
git -C "$repo" branch rama
pon_archivo "$repo" "datos/solo-base.csv"
confirma "$repo" "en la base"
git -C "$repo" rm -q -- 010-2026-VIGIA-SOCIAL/datos/solo-base.csv
confirma "$repo" "la base lo borra"
git -C "$repo" checkout -q rama
pon_archivo "$repo" "limpio.md"
confirma "$repo" limpio
corre_en "$repo" "$principal...HEAD"
espera_paso "con rango, un archivo que solo pasó por la base"

# También lo que solo entra en un commit de fusión.
nuevo_repo
confirma "$repo" base
base="$(git -C "$repo" rev-parse HEAD)"
principal="$(git -C "$repo" symbolic-ref --short HEAD)"
git -C "$repo" checkout -q -b rama
pon_archivo "$repo" "uno.md"
confirma "$repo" uno
git -C "$repo" checkout -q "$principal"
pon_archivo "$repo" "dos.md"
confirma "$repo" dos
git -C "$repo" -c user.name=prueba -c user.email=prueba@example.invalid merge -q --no-ff --no-commit rama >/dev/null 2>&1
pon_archivo "$repo" "datos/fusion.csv"
confirma "$repo" fusion
git -C "$repo" rm -q -- 010-2026-VIGIA-SOCIAL/datos/fusion.csv
confirma "$repo" limpia
corre_en "$repo" "$base...HEAD"
espera_bloqueo "con rango, un archivo que entró en una fusión" "fusion.csv"

if (( fallas > 0 )); then echo "❌ $fallas caso(s) del candado fallaron"; exit 1; fi
echo "✅ candado-datos-reales: todos los casos de mutación se comportan como se espera"
