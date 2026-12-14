#!/usr/bin/env bash
# Lint de 009 sin dependencias · parte del candado de calidad de CI.
# Revisa la sintaxis de: *.sh (bash -n), *.mjs y *.js (node --check) y *.json (JSON.parse).
# Falla si algún archivo está roto, si no revisó NINGÚN archivo (no hay verde vacío) o si
# `find` falla (una carpeta ilegible dejaría archivos sin revisar).
#
# Uso: bash scripts/ci/lint.sh [carpeta]   (por omisión, la raíz de 009)
set -euo pipefail

aqui="$(cd "$(dirname "$0")" && pwd)"
raiz="${1:-$aqui/../..}"
[[ -d "$raiz" ]] || { echo "❌ lint: la carpeta no existe: $raiz"; exit 1; }
command -v node >/dev/null 2>&1 || { echo "❌ lint: falta node en el PATH"; exit 1; }

# Imprime una ruta sin caracteres de control (evita romper el log).
mostrar() { printf '%s' "${1//[[:cntrl:]]/?}"; }

revisados=0
rotos=0

# El listado se hace ANTES y a un archivo: con `done < <(find ...)` el fallo de find se perdía.
lista="$(mktemp)"
trap 'rm -f "$lista"' EXIT
if ! find "$raiz" \( -name node_modules -o -name .git \) -prune -o -type f -print0 >"$lista"; then
  echo "❌ lint: find falló al listar $(mostrar "$raiz") (hay carpetas que no se pueden leer)."
  exit 1
fi

# Corre el comando de revisión; cuenta el archivo y, si falla, lo marca como roto.
revisa() {
  local ruta="$1"; shift
  revisados=$((revisados + 1))
  if ! "$@" >/dev/null 2>&1; then
    echo "❌ Sintaxis inválida: $(mostrar "$ruta")"
    rotos=$((rotos + 1))
  fi
}

json_valido() { node -e 'JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"))' "$1"; }

while IFS= read -r -d '' ruta; do
  case "$ruta" in
    *.sh)  revisa "$ruta" bash -n "$ruta" ;;
    *.mjs|*.js) revisa "$ruta" node --check "$ruta" ;;
    *.json) revisa "$ruta" json_valido "$ruta" ;;
  esac
done <"$lista"

if (( revisados == 0 )); then
  echo "❌ lint: 0 archivos revisados (un lint que no revisa nada no vale)."
  exit 1
fi
if (( rotos > 0 )); then
  echo "❌ lint: $rotos de $revisados archivo(s) con error."
  exit 1
fi
echo "✅ lint: $revisados archivo(s) revisados, sin errores."
