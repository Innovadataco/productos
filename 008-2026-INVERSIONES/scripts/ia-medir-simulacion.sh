#!/usr/bin/env bash
# Inversiones · medición de la IA de SIMULACION en el Mac (frente D4). La corre la Fábrica, nunca el CI ni un agente.
#
#   scripts/ia-medir-simulacion.sh --modelo <nombre> --salida <carpeta absoluta nueva> \
#     --destino-archivo <archivo 0600 fuera del repo con el destino de la puerta local> \
#     --aviso-pi <archivo propio, fuera del repo, con la fecha y la hora del aviso a PI (AAAA-MM-DD HH:MM, hora local, de 24 h como máximo)> \
#     --dir-compartida <la carpeta compartida donde PI publica modelos-ia-local-permitidos.json: fuera del repo, no un enlace> \
#     [--pausa-s <0 a 60; por omisión 15>]
#
# Se NIEGA a correr (código 2, «NEGADO: <código>», antes de tocar nada) si:
#   - falta el archivo del destino, es un enlace, no es 0600 o está dentro del repo (la variable de entorno NO lo reemplaza: se descarta);
#   - falta la marca del aviso a PI, no es mía, está dentro del repo, no empieza con «AAAA-MM-DD HH:MM» o tiene más de 24 horas;
#   - está dentro del CI;
#   - la carpeta de salida está dentro del repo (el del worktree y el de su checkout principal), en un temporal o ya existe.
#   - falta --dir-compartida, o no existe, es un enlace, no es una carpeta, está dentro del repo o no trae la lista de PI como archivo
#     regular (la puerta local la lee de INV_IA_DIR_COMPARTIDA; el entorno cerrado del ejecutor la descartaría);
# Nunca imprime el destino ni esa ruta: solo se lo pasa, por el entorno, a la corrida. El ejecutor (`node_modules/.bin/tsx scripts/ia-evaluar.ts`,
# sin pasar por el gestor de paquetes: su configuración o un script previo verían el destino) y la lista de temporales son FIJOS: ninguna variable los cambia.
# Con todo limpio corre `ia-evaluar correr` con dos pasadas y SOLO los casos SIM y después `ia-evaluar informe` con la lista del paso 1
# como segunda fuente y 10 pares. Si la corrida no termina (sin modelo o cortada), no hace el informe y devuelve su código.
#
# El tiempo, peor caso: 13 casos con modelo × 2 pasadas = 26 pedidos de 60 s como máximo (el límite de SIMULACION), con una pausa entre
# pedidos (25 pausas): con 15 s, 26 × 60 + 25 × 15 = 1935 s (unos 32 minutos); con el tope de 60 s, 26 × 60 + 25 × 60 = 3060 s (51
# minutos). La sonda y el informe no cuentan. Tres tiempos agotados seguidos cortan la corrida.
#
# A Jelk se le entrega SOLO `pares-a-ciegas.md`. La carpeta `clave/` (qué texto es la IA y cuál la lista) no sale de aquí.
set -euo pipefail
unset INV_IA_LOCAL_DESTINO NODE_OPTIONS NODE_EXTRA_CA_CERTS NODE_TLS_REJECT_UNAUTHORIZED

# Los casos de SIMULACION (los mismos de src/ia/evaluacion/inventados/simulacion.ficticio.ts; una prueba lo cruza).
readonly CASOS_SIM="SIM-01,SIM-02,SIM-03,SIM-04,SIM-05,SIM-06,SIM-07,SIM-08,SIM-09,SIM-10,SIM-11,SIM-12,SIM-13,SIM-14"
readonly PARES=10
readonly PASADAS=2
readonly PAUSA_POR_OMISION=15
readonly PAUSA_MAXIMA=60
readonly HORAS_DEL_AVISO=24
readonly TEMPORALES="/tmp:/var/tmp:/var/folders:/private/tmp:/private/var/tmp:/private/var/folders"

negar() {
  printf 'NEGADO: %s\n' "$1" >&2
  exit 2
}

DIR_SCRIPT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
RAIZ_008="$(dirname "$DIR_SCRIPT")"
REPO="$(cd "$RAIZ_008/.." && pwd -P)"

# El directorio físico (sin enlaces) de una ruta existente.
fisico() { (cd -P "$1" 2>/dev/null && pwd -P); }
# ¿La ruta física $1 cae dentro de la carpeta $2?
dentro_de() { case "$1/" in "$2"/*) return 0 ;; *) return 1 ;; esac; }
permisos() {
  if [ "$(uname)" = Darwin ]; then stat -f %Lp "$1"; else stat -c %a "$1"; fi
}

# El git-common-dir físico del repo que contiene al directorio $1 (el del primer ancestro con `.git`, archivo o carpeta), o nada.
# Un worktree y su checkout principal comparten el mismo.
comun_de() {
  local d="$1" c
  while :; do
    if [ -e "$d/.git" ]; then
      c="$(cd "$d" && git rev-parse --git-common-dir 2>/dev/null)" || c=".git"
      (cd "$d" && cd "$c" 2>/dev/null && pwd -P) || printf '%s/.git\n' "$d"
      return 0
    fi
    [ "$d" != "/" ] || return 0
    d="$(dirname "$d")"
  done
}
COMUN_PROPIO="$(comun_de "$DIR_SCRIPT")"

# ¿El directorio físico $1 es del repo? Por la carpeta del worktree o por compartir el git-common-dir (el checkout principal).
en_el_repo() {
  local comun
  dentro_de "$1" "$REPO" && return 0
  [ -n "$COMUN_PROPIO" ] || return 1
  comun="$(comun_de "$1")"
  [ "$comun" = "$COMUN_PROPIO" ]
}

# Segundos desde la época de «AAAA-MM-DD HH:MM» en hora local.
epoca_de() {
  if [ "$(uname)" = Darwin ]; then date -j -f "%Y-%m-%d %H:%M" "$1" +%s 2>/dev/null; else date -d "$1" +%s 2>/dev/null; fi
}

# 1. El CI.
for variable in CI GITHUB_ACTIONS GITLAB_CI BUILDKITE JENKINS_URL TF_BUILD; do
  [ -z "${!variable:-}" ] || negar CI_DETECTADO
done

# 2. Los argumentos: cada opción una vez, siempre con valor.
modelo="" salida="" destino_archivo="" aviso_pi="" dir_compartida="" pausa=""
while [ $# -gt 0 ]; do
  case "$1" in
    --modelo) [ -z "$modelo" ] || negar OPCION_REPETIDA; modelo="${2:-}" ;;
    --salida) [ -z "$salida" ] || negar OPCION_REPETIDA; salida="${2:-}" ;;
    --destino-archivo) [ -z "$destino_archivo" ] || negar OPCION_REPETIDA; destino_archivo="${2:-}" ;;
    --aviso-pi) [ -z "$aviso_pi" ] || negar OPCION_REPETIDA; aviso_pi="${2:-}" ;;
    --dir-compartida) [ -z "$dir_compartida" ] || negar OPCION_REPETIDA; dir_compartida="${2:-}" ;;
    --pausa-s) [ -z "$pausa" ] || negar OPCION_REPETIDA; pausa="${2:-}"; [ -n "$pausa" ] || negar PAUSA_INVALIDA ;;
    *) negar OPCION_DESCONOCIDA ;;
  esac
  shift || negar FALTA_VALOR
  shift || negar FALTA_VALOR
done
[ -n "$modelo" ] || negar FALTA_MODELO
[ -n "$salida" ] || negar FALTA_SALIDA
[ -n "$destino_archivo" ] || negar FALTA_DESTINO_ARCHIVO
[ -n "$aviso_pi" ] || negar FALTA_AVISO_PI
[ -n "$dir_compartida" ] || negar DIR_COMPARTIDA_FALTA
[[ "$modelo" =~ ^[A-Za-z0-9][A-Za-z0-9._:/-]*$ ]] || negar MODELO_INVALIDO
case "$salida" in /*) ;; *) negar SALIDA_RELATIVA ;; esac
pausa="${pausa:-$PAUSA_POR_OMISION}"
{ [[ "$pausa" =~ ^[0-9]{1,2}$ ]] && [ "$pausa" -le "$PAUSA_MAXIMA" ]; } || negar PAUSA_INVALIDA

# 3. El destino: un archivo regular, mío, no un enlace, 0600 (o 0400), fuera del repo y con algo adentro.
[ -e "$destino_archivo" ] || negar DESTINO_ARCHIVO_AUSENTE
[ ! -L "$destino_archivo" ] || negar DESTINO_ENLACE
{ [ -f "$destino_archivo" ] && [ -O "$destino_archivo" ]; } || negar DESTINO_ARCHIVO_AUSENTE
case "$(permisos "$destino_archivo")" in 600 | 400) ;; *) negar DESTINO_ARCHIVO_ABIERTO ;; esac
carpeta_destino="$(fisico "$(dirname "$destino_archivo")")" || negar DESTINO_ARCHIVO_AUSENTE
en_el_repo "$carpeta_destino" && negar DESTINO_EN_EL_REPO
destino=""
IFS= read -r destino <"$destino_archivo" || true
destino="${destino//[$'\r\t ']/}"
[ -n "$destino" ] || negar DESTINO_VACIO

# 4. La marca del aviso a PI: un archivo mío, fuera del repo, con la fecha y la hora, de 24 h como máximo (creado a mano).
{ [ -e "$aviso_pi" ] && [ -f "$aviso_pi" ] && [ ! -L "$aviso_pi" ] && [ -O "$aviso_pi" ]; } || negar AVISO_PI_AUSENTE
carpeta_aviso="$(fisico "$(dirname "$aviso_pi")")" || negar AVISO_PI_AUSENTE
en_el_repo "$carpeta_aviso" && negar AVISO_PI_EN_EL_REPO
primera=""
IFS= read -r primera <"$aviso_pi" || true
[[ "$primera" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}[\ T][0-9]{2}:[0-9]{2} ]] || negar AVISO_PI_INVALIDO
fecha_aviso="${primera:0:16}"
fecha_aviso="${fecha_aviso/T/ }"
epoca_aviso="$(epoca_de "$fecha_aviso")" || negar AVISO_PI_INVALIDO
ahora="$(date +%s)"
[ "$epoca_aviso" -le $((ahora + 300)) ] || negar AVISO_PI_INVALIDO
[ $((ahora - epoca_aviso)) -le $((HORAS_DEL_AVISO * 3600)) ] || negar AVISO_PI_VENCIDO

# 4b. La carpeta compartida con la lista de modelos de PI: una carpeta real (no un enlace), fuera del repo, con la lista como archivo regular.
[ -e "$dir_compartida" ] || negar DIR_COMPARTIDA_AUSENTE
[ ! -L "$dir_compartida" ] || negar DIR_COMPARTIDA_ENLACE
[ -d "$dir_compartida" ] || negar DIR_COMPARTIDA_NO_ES_CARPETA
dir_fisico="$(fisico "$dir_compartida")" || negar DIR_COMPARTIDA_AUSENTE
en_el_repo "$dir_fisico" && negar DIR_COMPARTIDA_EN_EL_REPO
[ ! -L "$dir_fisico/modelos-ia-local-permitidos.json" ] || negar DIR_COMPARTIDA_LISTA_ENLACE
[ -f "$dir_fisico/modelos-ia-local-permitidos.json" ] || negar DIR_COMPARTIDA_SIN_LISTA

# 5. La carpeta de salida: nueva, con su carpeta madre existente, fuera del repo y de los temporales.
carpeta_madre="$(fisico "$(dirname "$salida")")" || negar SALIDA_PADRE_AUSENTE
salida_fisica="$carpeta_madre/$(basename "$salida")"
en_el_repo "$carpeta_madre" && negar SALIDA_EN_EL_REPO
IFS=':' read -r -a temporales <<<"$TEMPORALES:${TMPDIR:-}"
for temporal in "${temporales[@]}"; do
  [ -n "$temporal" ] || continue
  dentro_de "$salida_fisica" "${temporal%/}" && negar SALIDA_EN_TEMPORAL
  fisica="$(fisico "$temporal" || true)"
  { [ -z "$fisica" ] || ! dentro_de "$salida_fisica" "$fisica"; } || negar SALIDA_EN_TEMPORAL
done
{ [ ! -e "$salida" ] && [ ! -L "$salida" ]; } || negar SALIDA_EXISTE

# 6. La corrida y el informe. El destino solo lo ve la corrida, por el entorno.
cd "$RAIZ_008"
[ -x node_modules/.bin/tsx ] || negar EJECUTOR_AUSENTE
# El ejecutor corre con el entorno CERRADO: solo PATH (el directorio de node, /usr/bin y /bin), HOME y, en la corrida, el destino y la carpeta compartida.
# Nada más del entorno de quien lo lanza (claves, proxies, NODE_*) llega al proceso que habla con la red.
nodo="$(command -v node)" || negar NODE_AUSENTE
dir_nodo="$(dirname "$nodo")"
ejecutor=(env -i "PATH=$dir_nodo:/usr/bin:/bin" "HOME=$HOME")

codigo=0
"${ejecutor[@]}" "INV_IA_LOCAL_DESTINO=$destino" "INV_IA_DIR_COMPARTIDA=$dir_fisico" node_modules/.bin/tsx scripts/ia-evaluar.ts correr --modelo "$modelo" --salida "$salida" --pasadas "$PASADAS" --casos "$CASOS_SIM" --pausa-s "$pausa" || codigo=$?
if [ "$codigo" -ne 0 ]; then
  printf 'La corrida terminó con código %s: no se hace el informe.\n' "$codigo" >&2
  exit "$codigo"
fi
"${ejecutor[@]}" node_modules/.bin/tsx scripts/ia-evaluar.ts informe --salida "$salida" --fuentes "$modelo,lista" --pares "$PARES"
printf 'Medición lista. A Jelk se le entrega solo pares-a-ciegas.md; la carpeta clave/ no sale de aquí.\n' >&2
