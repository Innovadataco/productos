#!/usr/bin/env bash
# Prueba del lint de 009 (candado: lint.sh no puede quedar en verde sin revisar nada
# ni dejar pasar un .sh, .mjs, .js o .json roto). Cada caso arma una carpeta temporal
# y corre lint.sh sobre ella; los rotos DEBEN fallar y el válido DEBE pasar.
set -uo pipefail
aqui="$(cd "$(dirname "$0")" && pwd)"
lint="$aqui/lint.sh"
if [[ ! -f "$lint" ]]; then echo "❌ falta lint.sh"; exit 1; fi
tmp_raiz="$(mktemp -d "${TMPDIR:-/tmp}/cerebro-sh-XXXXXX")"
# Al salir se borra el temporal y se EXIGE que ya no exista: un temporal que queda da rojo.
limpiar() {
  local estado=$?
  rm -rf "$tmp_raiz"
  if [[ -e "$tmp_raiz" ]]; then echo "❌ quedó sin borrar el temporal $tmp_raiz"; exit 1; fi
  exit "$estado"
}
trap limpiar EXIT
fallas=0
n=0

# Crea una carpeta con un archivo (nombre $1 y contenido $2) y corre lint.sh sobre ella.
# Sin nombre: carpeta vacía.
corre_lint_con() {
  n=$((n + 1))
  local dir="$tmp_raiz/c$n"
  mkdir -p "$dir"
  # Con archivo: se agrega un .json válido aparte, para que un caso roto no falle solo por
  # «0 archivos revisados» si el lint dejara de mirar ese tipo.
  if [[ -n "$1" ]]; then printf '{}\n' >"$dir/compañero.json"; printf '%s\n' "$2" >"$dir/$1"; fi
  bash "$lint" "$dir" >/dev/null 2>&1
}
debe_fallar() {
  if corre_lint_con "$2" "$3"; then echo "❌ MUTANTE VIVO: el lint dejó pasar «$1»"; fallas=$((fallas + 1))
  else echo "✅ bloquea: $1"; fi
}
debe_pasar() {
  if corre_lint_con "$2" "$3"; then echo "✅ permite: $1"
  else echo "❌ FALSO POSITIVO: el lint bloqueó «$1»"; fallas=$((fallas + 1)); fi
}

debe_fallar "carpeta vacía (0 archivos revisados)" "" ""
debe_fallar ".sh con sintaxis rota" "roto.sh" 'if then fi ('
debe_fallar ".mjs con sintaxis rota" "roto.mjs" 'const = ;'
debe_fallar ".js con sintaxis rota" "roto.js" 'function ('
debe_fallar ".json inválido" "roto.json" '{"a": }'

# H8: si `find` falla (carpeta que no se puede leer), el lint falla aunque haya revisado otros archivos.
n=$((n + 1)); ilegible="$tmp_raiz/c$n"; mkdir -p "$ilegible/cerrada"
printf '{}\n' >"$ilegible/ok.json"; chmod 000 "$ilegible/cerrada"
if bash "$lint" "$ilegible" >/dev/null 2>&1; then echo "❌ MUTANTE VIVO: el lint pasó con una subcarpeta ilegible (find falló)"; fallas=$((fallas + 1))
else echo "✅ bloquea: find falla en una subcarpeta ilegible"; fi
chmod 755 "$ilegible/cerrada"

# Un caso válido con los cuatro tipos juntos.
n=$((n + 1)); ok="$tmp_raiz/c$n"; mkdir -p "$ok"
printf 'echo hola\n' >"$ok/a.sh"; printf 'export const a = 1;\n' >"$ok/a.mjs"
printf 'const a = 1;\n' >"$ok/a.js"; printf '{"a": 1}\n' >"$ok/a.json"
if bash "$lint" "$ok" >/dev/null 2>&1; then echo "✅ permite: .sh, .mjs, .js y .json válidos"
else echo "❌ FALSO POSITIVO: el lint bloqueó los archivos válidos"; fallas=$((fallas + 1)); fi

if (( fallas > 0 )); then echo "❌ $fallas caso(s) del lint fallaron"; exit 1; fi
echo "✅ lint: $n de $n casos se comportan como se espera"
