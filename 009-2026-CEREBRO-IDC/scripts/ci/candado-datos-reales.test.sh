#!/usr/bin/env bash
# Prueba por mutación del candado de datos reales de 009, de punta a punta: cada caso crea
# un repo git temporal con UN archivo versionado (texto, binario, enlace, submódulo o tamaño dado)
# y corre el candado igual que el CI. Cada caso prohibido DEBE hacerlo fallar y cada caso permitido
# DEBE pasar. Después, cinco mutaciones del propio candado (se afloja la lista blanca, el tamaño,
# la carpeta de fixtures, la sensibilidad a mayúsculas o el bloqueo de bandeja.md) DEBEN dejar al
# menos un caso en rojo: si no, un «MUTANTE SOBREVIVE» pone esto en rojo.
# Una extensión nueva en la lista blanca del candado entra solo junto con su caso aquí.
set -uo pipefail
aqui="$(cd "$(dirname "$0")" && pwd)"
candado_real="$aqui/candado-datos-reales.sh"
candado="$candado_real"
carpeta="009-2026-CEREBRO-IDC"
tmp_raiz="$(mktemp -d "${TMPDIR:-/tmp}/cerebro-sh-XXXXXX")"
# Al salir se borra el temporal y se EXIGE que ya no exista: un temporal que queda da rojo.
limpiar() {
  local estado=$?
  rm -rf "$tmp_raiz"
  if [[ -e "$tmp_raiz" ]]; then echo "❌ quedó sin borrar el temporal $tmp_raiz"; exit 1; fi
  exit "$estado"
}
trap limpiar EXIT
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1
fallas=0
n=0
silencio=0
parar_al_primer_fallo=0
salida_candado=""
sha_falso="$(printf '%040d' 1)"
tab=$'\t'

decir() { if (( silencio == 0 )); then echo "$@"; fi; }

# Crea un repo temporal con un único archivo versionado en 009 y corre el candado.
# $1 = modo (texto | binario | ejecutable | enlace | submodulo | vacio | bytes:<N>), $2 = ruta dentro de 009.
# Devuelve 0 si el candado pasa; deja su salida en $salida_candado.
corre_candado_con() {
  n=$((n + 1))
  local modo="$1" ruta="$carpeta/$2" repo="$tmp_raiz/r$n"
  mkdir -p "$repo"
  git -C "$repo" init -q
  case "$modo" in
    vacio) ;;
    submodulo) git -C "$repo" update-index --add --cacheinfo "160000,$sha_falso,$ruta" ;;
    *)
      mkdir -p "$repo/$(dirname "$ruta")"
      case "$modo" in
        texto)   printf 'contenido inventado\n' >"$repo/$ruta" ;;
        binario) printf 'cabecera\000binario\n' >"$repo/$ruta" ;;
        ejecutable) printf 'echo inventado\n' >"$repo/$ruta"; chmod 755 "$repo/$ruta" ;;
        enlace)  ln -s destino-inventado "$repo/$ruta" ;;
        bytes:*) head -c "${modo#bytes:}" /dev/zero | tr '\0' 'a' >"$repo/$ruta" ;;
      esac
      git -C "$repo" add -f -- "$ruta"
      ;;
  esac
  local estado=0
  salida_candado="$(cd "$repo" && bash "$candado" 2>&1)" || estado=$?
  return "$estado"
}

debe_fallar() {
  if (( parar_al_primer_fallo == 1 && fallas > 0 )); then return; fi
  if corre_candado_con "${2:-texto}" "$1"; then
    echo "❌ MUTANTE VIVO: el candado dejó pasar «$1» (${2:-texto})"; fallas=$((fallas + 1))
  else
    decir "✅ bloquea: $1 (${2:-texto})"
  fi
}
debe_pasar() {
  if (( parar_al_primer_fallo == 1 && fallas > 0 )); then return; fi
  if corre_candado_con "${2:-texto}" "$1"; then
    decir "✅ permite: $1"
  else
    echo "❌ FALSO POSITIVO: el candado bloqueó «$1»"; fallas=$((fallas + 1))
  fi
}

# Todos los casos contra el candado indicado en $candado.
casos() {
  # --- Lista blanca: lo que hoy se coló con la lista negra (extensiones y nombres de datos o secretos)
  local nombre
  for nombre in datos.jsonc mapa.geojson trafico.har volcado.sql notas.txt config.yml config.yaml datos.xml \
    correo.eml buzon.mbox contacto.vcf agenda.ics captura.pcap carta.odt acta.rtf config.toml estado.tfstate \
    copia.zst .npmrc .pypirc .git-credentials certificado.crt certificado.cer firma.asc cadena.p7b \
    known_hosts authorized_keys "x.csv~" "x.csv${tab}" "x.csv:stream" "x.md:stream" "x.md~" ; do
    debe_fallar "$nombre"
  done
  # JSON y familia (la foto y las sesiones son datos): solo package.json de 009 y los fixtures
  debe_fallar "datos/foto.json"
  debe_fallar "foto.JSON"
  debe_fallar "sesiones.jsonl"
  debe_fallar "sesiones.ndjson"
  debe_fallar "config.json5"
  debe_fallar "foto.json.bak"
  debe_fallar "foto.json.gz"
  debe_fallar "sub/package.json"
  debe_fallar "package-lock.json"
  debe_fallar "tsconfig.json"
  debe_fallar "foto.json "
  debe_fallar "año/información.json"
  # Fixtures: «.ficticio.» exacto, minúsculas, extensión de la lista y SOLO bajo pruebas/
  debe_fallar "pruebas/foto.ficticia.json"
  debe_fallar "pruebas/foto.FICTICIO.json"
  debe_fallar "pruebas/x.ficticio.png"
  debe_fallar "pruebas/x.ficticio.pem"
  debe_fallar "pruebas/sub/foto.ficticio.exe"
  debe_fallar "pruebas/foto.ficticio.json.bak"
  debe_fallar "sitio/foto.ficticio.json"
  debe_fallar "foto.ficticio.json"
  debe_fallar "sub/pruebas/foto.ficticio.json"
  debe_fallar "pruebas-x/foto.ficticio.json"
  # Otros datos en texto
  debe_fallar "ordenes.csv"
  debe_fallar "ordenes.tsv"
  debe_fallar "extracto.csv.bak"
  debe_fallar "sync.log"
  debe_fallar "sesiones.sha256"
  debe_fallar "bandeja.md"
  debe_fallar "docs/bandeja.md"
  debe_fallar "docs/Bandeja.MD"
  debe_fallar "docs/BANDEJA.md"
  # Secretos y claves
  debe_fallar ".env"
  debe_fallar ".env.example"
  debe_fallar "backend/.env.production"
  debe_fallar "prod.env"
  debe_fallar ".envrc"
  debe_fallar "certs/servidor.pem"
  debe_fallar "llave.key"
  debe_fallar ".ssh/id_rsa"
  debe_fallar ".netrc"
  debe_fallar "firma.p8"
  # Mayúsculas: el nombre se compara tal cual, sin normalizar
  debe_fallar "X.MD"
  debe_fallar "script.SH"
  debe_fallar "pagina.HTML"
  debe_fallar "_HEADERS"
  debe_fallar ".NVMRC"
  # Capturas, ofimática, PDF, bases, comprimidos y respaldos
  debe_fallar "docs/captura.PNG"
  debe_fallar "captura.webp"
  debe_fallar "boceto.ficticio.png"
  debe_fallar "certificacion.pdf"
  debe_fallar "Año 2026/extracto compañía.pdf"
  debe_fallar "portafolio.xlsx"
  debe_fallar "notas.docx"
  debe_fallar "posiciones.zip"
  debe_fallar "respaldo.sqlite"
  debe_fallar "base.dump"
  debe_fallar "datos.parquet"
  debe_fallar "copia.bak"
  debe_fallar "programa.exe"
  debe_fallar "sinextension"
  # Binarios por contenido, modos que no son archivo normal, tamaño y carpeta vacía
  debe_fallar "nota.md" binario
  debe_fallar "fuentes/a.woff2" binario
  debe_fallar "pruebas/a.ficticio.json" binario
  debe_fallar "enlace.md" enlace
  debe_fallar "submodulo" submodulo
  debe_fallar "nada" vacio
  debe_fallar "docs/grande.md" bytes:600000
  debe_fallar "docs/limite.md" bytes:524289
  debe_fallar "pruebas/grande.ficticio.log" bytes:600000
  # Permitidos
  debe_pasar "sitio/index.html"
  debe_pasar "sitio/estilos/base.css"
  debe_pasar "sitio/app/main.mjs"
  debe_pasar "sitio/esquema/validar.mjs"
  debe_pasar "sitio/logo.svg"
  debe_pasar "sitio/_headers"
  debe_pasar ".nvmrc"
  debe_pasar "package.json"
  debe_pasar "AGENTS.md"
  debe_pasar "docs/decisión año.md"
  debe_pasar "scripts/recolectar.sh" ejecutable
  debe_pasar "scripts/ci/lint.sh"
  debe_pasar "recolector/leer.mjs"
  debe_pasar "recolector/util.js"
  debe_pasar "pruebas/fixtures/foto.ficticio.json"
  debe_pasar "pruebas/fixtures/sesiones.ficticio.jsonl"
  debe_pasar "pruebas/fixtures/tabla.ficticio.csv"
  debe_pasar "pruebas/fixtures/notas.ficticio.txt"
  debe_pasar "pruebas/sitio/foto-año.ficticio.json"
  debe_pasar "pruebas/recolector/sesiones.ficticio.log"
  debe_pasar "pruebas/recolector/bandeja.ficticio.md"
  debe_pasar "docs/medio.md" bytes:512000
  debe_pasar "docs/exacto.md" bytes:524288
}

casos

# --- Salida: prefijo «❌», sin caracteres de control ni no ASCII de la ruta, sin líneas que arranquen con «::»
ruta_sucia=$'a\n::error title=x::pwn\n.txt'
corre_candado_con texto "$ruta_sucia" && { echo "❌ MUTANTE VIVO: pasó una ruta con salto de línea y .txt"; fallas=$((fallas + 1)); }
if grep -q '^::' <<<"$salida_candado"; then
  echo "❌ una línea de la salida empieza con «::» (inyección de comandos del runner)"; fallas=$((fallas + 1))
else echo "✅ la salida no tiene líneas que empiecen con «::»"; fi
corre_candado_con texto $'bidi\xe2\x80\xaetxt.txt' && { echo "❌ MUTANTE VIVO: pasó una ruta con U+202E"; fallas=$((fallas + 1)); }
if [[ -n "$(printf '%s' "$salida_candado" | grep -v '^❌ candado' | LC_ALL=C grep -a '[^ -~]' | grep -v '^❌ ')" ]] \
   || ! grep -q '^❌ .*bidi???txt' <<<"$salida_candado"; then
  echo "❌ mostrar() no reemplazó U+202E por «?»: $(printf '%s' "$salida_candado" | head -c 300)"; fallas=$((fallas + 1))
else echo "✅ mostrar() reemplaza todo lo que no es ASCII imprimible por «?»"; fi
if grep -v '^❌ ' <<<"$salida_candado" | grep -q 'bidi'; then
  echo "❌ una línea con la ruta no empieza con «❌ »"; fallas=$((fallas + 1))
else echo "✅ toda línea con la ruta empieza con «❌ »"; fi

# --- Mutaciones del candado: cada una debe dejar al menos un caso en rojo
# $1 = nombre, $2 = expresión sed (sustitución) que debe CAMBIAR el script.
mutante() {
  local nombre="$1" expresion="$2" copia="$tmp_raiz/mutante-$3.sh"
  sed "$expresion" "$candado_real" >"$copia"
  if cmp -s "$candado_real" "$copia"; then
    echo "❌ la mutación «$nombre» no cambió el candado (la prueba quedó desfasada)"; fallas=$((fallas + 1)); return
  fi
  local antes="$fallas"
  fallas=0; candado="$copia"; silencio=1; parar_al_primer_fallo=1
  casos >/dev/null
  local detectado="$fallas"
  fallas="$antes"; candado="$candado_real"; silencio=0; parar_al_primer_fallo=0
  if (( detectado == 0 )); then
    echo "❌ MUTANTE SOBREVIVE: «$nombre» no puso ningún caso en rojo"; fallas=$((fallas + 1))
  else echo "✅ mutación detectada: $nombre"; fi
}
mutante "quitar el chequeo de tamaño" 's/^LIMITE_BYTES=.*/LIMITE_BYTES=999999999999/' 1
mutante "aceptar .ficticio. fuera de pruebas/" 's|^  if \[\[ "\$ruta" == "\$carpeta/pruebas/"\* \]\]; then|  if true; then|' 2
mutante "normalizar el nombre a minúsculas" 's|^  nombre="\${ruta##\*/}"$|  nombre="$(printf "%s" "${ruta##*/}" \| tr "[:upper:]" "[:lower:]")"|' 3
mutante "agregar .txt a la lista blanca general" 's|\*\.svg) permitido=1 ;;|*.svg\|*.txt) permitido=1 ;;|' 4
mutante "quitar el bloqueo de bandeja.md" 's|^  if \[\[ "\$minus" == "bandeja.md" \]\]; then|  if false; then|' 5

if (( fallas > 0 )); then echo "❌ $fallas caso(s) del candado fallaron"; exit 1; fi
echo "✅ candado-datos-reales: $n casos de mutación se comportan como se espera"
