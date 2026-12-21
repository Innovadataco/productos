#!/bin/bash
# Inversiones · carga diaria de series oficiales desde el Mac (decisión D-040 de Jelk, 2026-12-20: «Sí, autorizo la carga
# automática diaria»). La corre launchd (la instala el Líder de Fábrica, no este script): baja TPM e IBR_3M_EA de BanRep,
# las manda por la vía B (sobre por SSH a cargar-prod.sh importar-series) y comprueba el IPC del DANE. La TRM entra por el
# servicio de precios, no por aquí.
#
# Uso: series-diarias-mac.sh [--sin-cargar]
#   --sin-cargar: hace todo menos el SSH (arma el sobre en el temporal, que se borra) y sale con el mismo criterio. No anota
#   series ni «ultima_corrida» en el estado: es para probar a mano.
# Salida: 0 todo bien (o nada que hacer) · 3 alguna serie falló, no se pudo cargar o cargó con avisos, pero la corrida
#   terminó · 2 uso o configuración (sin tocar la red) · 75 otra corrida está viva.
#   El rc=3 de la carga (importar-series) es «terminó con avisos: revisar si entró todo», no «los datos entraron»: esa serie
#   NO se anota en el estado (se reintenta mañana; reimportar lo mismo no escribe) y la corrida cuenta un AVISO.
#
# Reglas:
#  - Cada serie es independiente: el fallo de una no frena a las otras. TPM e IBR se cargan solo si su exportador salió 0
#    (el 3 deja un CSV parcial «sin mover»: no se carga). Sin reintentos, sin cookies, sin cambiar de agente de usuario y
#    sin --archivo automático: si BanRep falla se registra el código y la URL pública que imprime el exportador.
#  - El IPC solo se pide si ya toca (mes anterior a hoy, aún no cargado). 404 = aún no publicado: línea informativa, no es fallo.
#  - Configuración privada FUERA del repo, en INV_SERIES_CONF (por omisión ~/.config/inv-008/series-diarias.conf, modo 600),
#    leída línea por línea con una lista blanca de claves y de caracteres: nunca se ejecuta ni se interpreta como código.
#      INV_SSH_DESTINO · INV_RAIZ_VPS · INV_CLON_MAC · INV_VPS_SUDO (si|no, por omisión no) · INV_SERIES_ESTADO_DIR · INV_SERIES_LOG
#  - El aviso es solo el log local (una línea por evento, hora de Colombia, rotado a 1 MiB con un .1). Nunca imprime valores
#    de series. De la salida remota (ssh y el servidor) registra solo el código, su significado y el NÚMERO de líneas; lo que
#    cuenta el exportador local (nuestros mensajes con códigos y la URL pública de BanRep) sí se vuelca, acotado.
#  - Exige un clon dedicado LIMPIO (git status --porcelain vacío) y registra su HEAD corto en la línea de inicio, y que la
#    carpeta que contiene la configuración sea del usuario y no sea escribible por grupo ni otros.
#  - No instala nada ni escribe fuera de la carpeta de estado, el log y su temporal (que se borra al salir).
#  - Una corrida a la vez: candado de carpeta con pid (viejo si el pid no vive o pasa de 6 horas → sale 75 si sigue vivo).
#  - El PATH lo fija el plist (node 22): este script no lo toca. INV_HOY (AAAA-MM-DD) fija «hoy» solo para pruebas.
set -euo pipefail
umask 077
export LC_ALL=C

readonly MAX_ANEXO_BYTES=5242880
readonly MAX_LOG_BYTES=1048576
readonly EDAD_MAX_CANDADO=21600
readonly MAX_LINEAS_ERROR=20
readonly DIAS_ATRAS=35
readonly RE_VALOR='^[A-Za-z0-9_./@:~ -]*$'
readonly RE_LINEA='^(INV_[A-Z_]+)=(.*)$'
readonly RE_VACIA='^[[:space:]]*(#.*)?$'
readonly RE_DESTINO='^([A-Za-z0-9_.][A-Za-z0-9_.-]*@)?[A-Za-z0-9_.:][A-Za-z0-9_.:-]*$'
readonly RE_RUTA_VPS='^/[A-Za-z0-9_./-]+$'
readonly RE_FECHA='^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
readonly RE_MES='^[0-9]{4}-[0-9]{2}$'

SIN_CARGAR=0
FALLOS=0
AVISOS=0
LOG=""
TMP=""
CANDADO=""
TENGO_CANDADO=0
HOY=""
DIR_008=""
ESTADO_ARCHIVO=""
VISTAS=" "
CFG_DESTINO=""
CFG_RAIZ=""
CFG_CLON=""
CFG_SUDO=""
CFG_ESTADO=""
CFG_LOG=""
CLON_HEAD=""

# ---------------------------------------------------------------- registro y salida

ahora() {
  TZ=America/Bogota date '+%Y-%m-%d %H:%M:%S%z'
}

rotar_log() {
  local tam
  [ -f "$LOG" ] || return 0
  tam="$(wc -c <"$LOG" | tr -d ' ')"
  if [ "$tam" -ge "$MAX_LOG_BYTES" ]; then mv -f "$LOG" "$LOG.1"; fi
}

registrar() {
  local nivel="$1"
  shift
  if [ -z "$LOG" ]; then
    printf '%s %s\n' "$nivel" "$*" >&2
    return 0
  fi
  rotar_log
  printf '%s %s %s\n' "$(ahora)" "$nivel" "$*" >>"$LOG"
}

info() {
  registrar INFO "$*"
}

aviso() {
  registrar AVISO "$*"
  AVISOS=$((AVISOS + 1))
}

fallo() {
  local serie="$1"
  shift
  registrar FALLO "$serie $*"
  FALLOS=$((FALLOS + 1))
}

salir_uso() {
  printf '❌ [series-diarias-mac] %s\n' "$*" >&2
  if [ -n "$LOG" ]; then registrar FALLO "uso o configuración: $*"; fi
  exit 2
}

# Las líneas de error de un exportador o de la carga: solo caracteres imprimibles, hasta 20 líneas de 300 bytes.
volcar_salida() {
  local serie="$1" archivo="$2" linea
  [ -s "$archivo" ] || return 0
  {
    tr -d '\000-\010\013-\037\177' <"$archivo" | head -n "$MAX_LINEAS_ERROR" | cut -c1-300 | while IFS= read -r linea || [ -n "$linea" ]; do
      info "$serie | $linea"
    done
  } || true
}

# Solo se borra el candado si el pid escrito es el propio: otra corrida pudo tomarlo por antigüedad.
limpiar() {
  local pid=""
  [ -z "$TMP" ] || rm -rf "$TMP" || true
  if [ "$TENGO_CANDADO" -eq 1 ]; then
    pid="$(head -n 1 "$CANDADO/pid" 2>/dev/null)" || pid=""
    if [ "$pid" = "$$" ]; then rm -rf "$CANDADO" || true; fi
  fi
}

# ---------------------------------------------------------------- fechas (solo aritmética de shell: igual en macOS y Linux)

fecha_valida() {
  local m d
  [[ "$1" =~ $RE_FECHA ]] || return 1
  m=$((10#${1:5:2}))
  d=$((10#${1:8:2}))
  [ "$m" -ge 1 ] && [ "$m" -le 12 ] && [ "$d" -ge 1 ] && [ "$d" -le 31 ]
}

# Días desde 1970-01-01 de una fecha civil (algoritmo de Hinnant).
dias_civil() {
  local y=$((10#$1)) m=$((10#$2)) d=$((10#$3)) era yoe doy doe
  if [ "$m" -le 2 ]; then y=$((y - 1)); fi
  era=$(((y >= 0 ? y : y - 399) / 400))
  yoe=$((y - era * 400))
  doy=$(((153 * (m > 2 ? m - 3 : m + 9) + 2) / 5 + d - 1))
  doe=$((yoe * 365 + yoe / 4 - yoe / 100 + doy))
  printf '%s' $((era * 146097 + doe - 719468))
}

fecha_de_dias() {
  local z=$(($1 + 719468)) era doe yoe y doy mp d m
  era=$(((z >= 0 ? z : z - 146096) / 146097))
  doe=$((z - era * 146097))
  yoe=$(((doe - doe / 1460 + doe / 36524 - doe / 146096) / 365))
  y=$((yoe + era * 400))
  doy=$((doe - (365 * yoe + yoe / 4 - yoe / 100)))
  mp=$(((5 * doy + 2) / 153))
  d=$((doy - (153 * mp + 2) / 5 + 1))
  m=$((mp < 10 ? mp + 3 : mp - 9))
  if [ "$m" -le 2 ]; then y=$((y + 1)); fi
  printf '%04d-%02d-%02d' "$y" "$m" "$d"
}

restar_dias() {
  fecha_de_dias $(($(dias_civil "${1:0:4}" "${1:5:2}" "${1:8:2}") - $2))
}

mes_anterior() {
  local y=$((10#${1:0:4})) m=$((10#${1:5:2}))
  m=$((m - 1))
  if [ "$m" -eq 0 ]; then
    m=12
    y=$((y - 1))
  fi
  printf '%04d-%02d' "$y" "$m"
}

# Tabla fija de tres letras del anexo del DANE. Verificado solo ene a nov de 2026 (sep, con tres letras; «sept» da 404);
# DICIEMBRE (dic) NO está verificado en el DANE: queda en la tabla por el patrón, pero hay que confirmarlo cuando salga.
abreviatura_mes() {
  case "$1" in
    01) printf 'ene' ;;
    02) printf 'feb' ;;
    03) printf 'mar' ;;
    04) printf 'abr' ;;
    05) printf 'may' ;;
    06) printf 'jun' ;;
    07) printf 'jul' ;;
    08) printf 'ago' ;;
    09) printf 'sep' ;;
    10) printf 'oct' ;;
    11) printf 'nov' ;;
    12) printf 'dic' ;;
    *) return 1 ;;
  esac
}

fijar_hoy() {
  HOY="${INV_HOY:-}"
  if [ -z "$HOY" ]; then HOY="$(TZ=America/Bogota date '+%Y-%m-%d')"; fi
  fecha_valida "$HOY" || salir_uso "INV_HOY o la fecha del sistema no es una fecha AAAA-MM-DD válida"
}

# ---------------------------------------------------------------- configuración

modo_de() {
  stat -c '%a' "$1" 2>/dev/null || stat -f '%Lp' "$1"
}

mtime_de() {
  stat -c '%Y' "$1" 2>/dev/null || stat -f '%m' "$1"
}

comprobar_permisos() {
  local modo
  modo="$(modo_de "$1")" || salir_uso "no se pudieron leer los permisos de la configuración"
  [[ "$modo" =~ ^[0-7]+$ ]] || salir_uso "los permisos de la configuración no se pudieron interpretar"
  [ $((8#$modo & 8#077)) -eq 0 ] || salir_uso "la configuración tiene permisos más abiertos que 600"
  [ -O "$1" ] || salir_uso "la configuración no es del usuario que corre el script"
}

# La carpeta que contiene la configuración: del usuario y sin escritura para grupo ni otros (si no, la conf se podría
# reemplazar entre la comprobación y la lectura).
comprobar_carpeta_conf() {
  local carpeta modo
  carpeta="$(dirname "$1")"
  modo="$(modo_de "$carpeta")" || salir_uso "no se pudieron leer los permisos de la carpeta de la configuración"
  [[ "$modo" =~ ^[0-7]+$ ]] || salir_uso "los permisos de la carpeta de la configuración no se pudieron interpretar"
  [ $((8#$modo & 8#022)) -eq 0 ] || salir_uso "la carpeta de la configuración es escribible por grupo u otros (debe ser 700)"
  [ -O "$carpeta" ] || salir_uso "la carpeta de la configuración no es del usuario que corre el script"
}

asignar_clave() {
  case "$VISTAS" in *" $1 "*) salir_uso "la clave $1 está repetida en la configuración" ;; esac
  VISTAS="$VISTAS$1 "
  case "$1" in
    INV_SSH_DESTINO) CFG_DESTINO="$2" ;;
    INV_RAIZ_VPS) CFG_RAIZ="$2" ;;
    INV_CLON_MAC) CFG_CLON="$2" ;;
    INV_VPS_SUDO) CFG_SUDO="$2" ;;
    INV_SERIES_ESTADO_DIR) CFG_ESTADO="$2" ;;
    INV_SERIES_LOG) CFG_LOG="$2" ;;
    *) salir_uso "la clave $1 no está en la lista permitida de la configuración" ;;
  esac
}

leer_configuracion() {
  local archivo="${INV_SERIES_CONF:-}" linea n=0 clave valor
  if [ -z "$archivo" ]; then
    [ -n "${HOME:-}" ] || salir_uso "falta HOME y no se indicó INV_SERIES_CONF"
    archivo="$HOME/.config/inv-008/series-diarias.conf"
  fi
  if [ ! -f "$archivo" ] || [ -L "$archivo" ]; then salir_uso "no existe el archivo de configuración (o es un enlace)"; fi
  comprobar_permisos "$archivo"
  comprobar_carpeta_conf "$archivo"
  while IFS= read -r linea || [ -n "$linea" ]; do
    n=$((n + 1))
    if [[ "$linea" =~ $RE_VACIA ]]; then continue; fi
    [[ "$linea" =~ $RE_LINEA ]] || salir_uso "la línea $n de la configuración no es una asignación permitida"
    clave="${BASH_REMATCH[1]}"
    valor="${BASH_REMATCH[2]}"
    [[ "$valor" =~ $RE_VALOR ]] || salir_uso "el valor de $clave tiene caracteres no permitidos"
    asignar_clave "$clave" "$valor"
  done <"$archivo"
}

expandir_ruta() {
  case "$1" in
    "~/"*)
      [ -n "${HOME:-}" ] || salir_uso "la configuración usa ~/ pero falta HOME"
      printf '%s' "$HOME/${1:2}"
      ;;
    *) printf '%s' "$1" ;;
  esac
}

ruta_limpia() {
  [[ "$1" =~ ^/ ]] || return 1
  case "$1/" in *"/../"* | *"/./"* | *"//"*) return 1 ;; esac
}

validar_configuracion() {
  local clave
  for clave in INV_SSH_DESTINO:"$CFG_DESTINO" INV_RAIZ_VPS:"$CFG_RAIZ" INV_CLON_MAC:"$CFG_CLON" INV_SERIES_ESTADO_DIR:"$CFG_ESTADO" INV_SERIES_LOG:"$CFG_LOG"; do
    [ -n "${clave#*:}" ] || salir_uso "falta la clave ${clave%%:*} en la configuración"
  done
  if [ -z "$CFG_SUDO" ]; then CFG_SUDO="no"; fi
  case "$CFG_SUDO" in si | no) ;; *) salir_uso "INV_VPS_SUDO debe ser si o no" ;; esac
  [[ "$CFG_DESTINO" =~ $RE_DESTINO ]] || salir_uso "INV_SSH_DESTINO no es un destino válido"
  [[ "$CFG_RAIZ" =~ $RE_RUTA_VPS ]] && ruta_limpia "$CFG_RAIZ" || salir_uso "INV_RAIZ_VPS debe ser una ruta absoluta simple, sin .. ni espacios"
  CFG_CLON="$(expandir_ruta "$CFG_CLON")"
  CFG_ESTADO="$(expandir_ruta "$CFG_ESTADO")"
  CFG_LOG="$(expandir_ruta "$CFG_LOG")"
  for clave in INV_CLON_MAC:"$CFG_CLON" INV_SERIES_ESTADO_DIR:"$CFG_ESTADO" INV_SERIES_LOG:"$CFG_LOG"; do
    ruta_limpia "${clave#*:}" || salir_uso "${clave%%:*} debe ser una ruta absoluta, sin .. ni //"
  done
}

verificar_clon() {
  local sucio
  DIR_008="$CFG_CLON/008-2026-INVERSIONES"
  if [ ! -d "$DIR_008/scripts" ] || [ ! -x "$DIR_008/scripts/armar-sobre.sh" ]; then
    salir_uso "el clon dedicado de 008 no existe o no trae scripts/armar-sobre.sh"
  fi
  command -v git >/dev/null 2>&1 || salir_uso "git no está en el PATH: no se puede comprobar que el clon dedicado esté limpio"
  sucio="$(git --no-optional-locks -C "$CFG_CLON" status --porcelain 2>/dev/null)" || salir_uso "git status falló en el clon dedicado (¿no es un repositorio?)"
  [ -z "$sucio" ] || salir_uso "el clon dedicado no está limpio (cambios o archivos sin seguimiento): no se corre"
  CLON_HEAD="$(git -C "$CFG_CLON" rev-parse --short HEAD 2>/dev/null)" || salir_uso "git no pudo leer el HEAD del clon dedicado"
  [[ "$CLON_HEAD" =~ ^[0-9a-f]+$ ]] || salir_uso "el HEAD del clon dedicado no se pudo interpretar"
}

verificar_node() {
  local herramienta version
  for herramienta in node npx; do
    command -v "$herramienta" >/dev/null 2>&1 || salir_uso "$herramienta no está en el PATH (el plist debe fijar el de node 22)"
  done
  version="$(node --version 2>/dev/null)" || version=""
  case "$version" in v22.*) ;; *) salir_uso "node debe ser v22 y el del PATH es ${version:-desconocido}" ;; esac
}

# ---------------------------------------------------------------- estado, candado y temporal

preparar_estado() {
  local modo
  if [ -d "$CFG_ESTADO" ]; then
    modo="$(modo_de "$CFG_ESTADO")" || salir_uso "no se pudieron leer los permisos de la carpeta de estado"
    [ $((8#$modo & 8#077)) -eq 0 ] || salir_uso "la carpeta de estado debe ser 700 (no se cambian permisos de carpetas existentes)"
  else
    mkdir -p "$CFG_ESTADO" || salir_uso "no se pudo crear la carpeta de estado"
  fi
  mkdir -p "$(dirname "$CFG_LOG")" || salir_uso "no se pudo crear la carpeta del log"
  ESTADO_ARCHIVO="$CFG_ESTADO/estado"
  LOG="$CFG_LOG"
}

estado_leer() {
  local valor=""
  [ -f "$ESTADO_ARCHIVO" ] || return 0
  valor="$(sed -n "s/^$1=//p" "$ESTADO_ARCHIVO" | head -n 1 | tr -cd 'A-Za-z0-9:_.-')" || valor=""
  printf '%s' "$valor"
}

estado_poner() {
  local nuevo="$ESTADO_ARCHIVO.nuevo"
  {
    if [ -f "$ESTADO_ARCHIVO" ]; then grep -v "^$1=" "$ESTADO_ARCHIVO" || true; fi
    printf '%s=%s\n' "$1" "$2"
  } >"$nuevo" || return 1
  mv -f "$nuevo" "$ESTADO_ARCHIVO"
}

# Viejo: más de 6 horas o su pid ya no vive. Si no se puede leer su fecha (stat falla), cuenta como NO viejo.
candado_viejo() {
  local pid mtime edad
  mtime="$(mtime_de "$1" 2>/dev/null)" || return 1
  [[ "$mtime" =~ ^[0-9]+$ ]] || return 1
  edad=$(($(date +%s) - mtime))
  if [ "$edad" -gt "$EDAD_MAX_CANDADO" ]; then return 0; fi
  pid="$(head -n 1 "$1/pid" 2>/dev/null | tr -cd '0-9')" || pid=""
  [ -n "$pid" ] || return 1
  if kill -0 "$pid" 2>/dev/null; then return 1; fi
  return 0
}

otra_corrida_viva() {
  info "otra corrida está viva (candado reciente con su pid): no se hace nada"
  exit 75
}

# Toma atómica del candado viejo: se MUEVE (mv) a un nombre único y solo entonces se borra y se hace el mkdir. Si dos
# corridas llegan a la vez, solo una logra el mv. Si lo movido no era viejo (otra corrida ya lo había retomado), se devuelve.
tomar_candado() {
  local viejo
  CANDADO="$CFG_ESTADO/corrida.candado.d"
  if ! mkdir "$CANDADO" 2>/dev/null; then
    candado_viejo "$CANDADO" || otra_corrida_viva
    viejo="$CFG_ESTADO/candado-viejo.$$.$RANDOM"
    mv "$CANDADO" "$viejo" 2>/dev/null || otra_corrida_viva
    if ! candado_viejo "$viejo"; then
      mv "$viejo" "$CANDADO" 2>/dev/null || rm -rf "$viejo"
      otra_corrida_viva
    fi
    info "candado viejo (pid muerto o de más de 6 horas): se toma"
    rm -rf "$viejo"
    mkdir "$CANDADO" 2>/dev/null || otra_corrida_viva
  fi
  TENGO_CANDADO=1
  printf '%s\n' "$$" >"$CANDADO/pid"
}

crear_temporal() {
  TMP="$(mktemp -d "${TMPDIR:-/tmp}/series-diarias.XXXXXX")" || salir_uso "no se pudo crear el temporal"
}

# ---------------------------------------------------------------- exportar, armar el sobre y cargar

exportar_banrep() {
  local serie="$1" desde="$2" destino="$3" rc=0
  ( cd "$DIR_008" && npx --no-install tsx scripts/exportar-banrep.ts --serie "$serie" --desde "$desde" ) >"$destino.parcial" 2>"$TMP/$serie.err" || rc=$?
  volcar_salida "$serie" "$TMP/$serie.err"
  if [ "$rc" -ne 0 ]; then
    fallo "$serie" "el exportador de BanRep salió con rc=$rc: no se carga (sin reintento)"
    return 1
  fi
  if [ ! -s "$destino.parcial" ]; then
    fallo "$serie" "el exportador salió 0 pero el CSV salió vacío: no se carga"
    return 1
  fi
  mv "$destino.parcial" "$destino" || return 1
}

exportar_ipc() {
  local anexo="$1" destino="$2" rc=0
  ( cd "$DIR_008" && npx --no-install tsx scripts/exportar-ipc.ts --archivo "$anexo" ) >"$destino.parcial" 2>"$TMP/IPC.err" || rc=$?
  volcar_salida IPC "$TMP/IPC.err"
  if [ "$rc" -ne 0 ]; then
    fallo IPC "el exportador del anexo salió con rc=$rc: no se carga"
    return 1
  fi
  if [ ! -s "$destino.parcial" ]; then
    fallo IPC "el exportador salió 0 pero el CSV salió vacío: no se carga"
    return 1
  fi
  mv "$destino.parcial" "$destino" || return 1
}

significado_rc() {
  case "$1" in
    1) printf 'CSV rechazado, o cargar-prod se negó: candado, pausa o PI desplegando' ;;
    2) printf 'uso o archivo ilegible' ;;
    64) printf 'inv-cargar se negó' ;;
    126 | 127) printf 'comando no encontrado o no ejecutable en el destino' ;;
    255) printf 'ssh no pudo conectar o la conexión se cortó' ;;
    *) printf 'error de la carga no previsto' ;;
  esac
}

# Sale 0 solo si la carga salió 0. Con rc=3 (terminó con avisos) cuenta un AVISO y sale 1; con otro código, un FALLO y sale 1: en
# los dos casos quien llama NO anota la serie en el estado.
# De la salida de ssh y del servidor NO se copia nada al log: solo el rc, su significado y el número de líneas.
enviar_sobre() {
  local nombre="$1" sobre="$2" rc=0 remoto lineas
  remoto="$CFG_RAIZ/repo/008-2026-INVERSIONES/scripts/cargar-prod.sh importar-series"
  if [ "$CFG_SUDO" = "si" ]; then remoto="sudo -n $remoto"; fi
  ssh -o BatchMode=yes -o ConnectTimeout=20 -o ServerAliveInterval=30 -o ServerAliveCountMax=4 -o ForwardAgent=no -o ClearAllForwardings=yes -o StrictHostKeyChecking=yes -- "$CFG_DESTINO" "$remoto" <"$sobre" >"$TMP/envio.out" 2>&1 || rc=$?
  lineas="$(grep -c '' "$TMP/envio.out" || true)"
  if [ "${lineas:-0}" -gt 0 ]; then info "$nombre salida remota: $lineas líneas (no se copian al log)"; fi
  case "$rc" in
    0) info "$nombre cargada por importar-series (rc=0)" ;;
    3)
      aviso "$nombre la carga terminó con avisos (rc=3): revisar si entró todo; no se anota la serie, se reintenta mañana"
      return 1
      ;;
    *)
      fallo "$nombre" "ssh/cargar-prod: la carga no se confirmó (rc=$rc: $(significado_rc "$rc")); se reintenta mañana"
      return 1
      ;;
  esac
}

cargar_csv() {
  local nombre="$1" csv="$2" sobre="$TMP/sobre.$1" lineas bytes rc=0
  lineas="$(wc -l <"$csv" | tr -d ' ')"
  "$DIR_008/scripts/armar-sobre.sh" /dev/null "$csv" >"$sobre" 2>"$TMP/armar.err" || rc=$?
  if [ "$rc" -ne 0 ]; then
    volcar_salida "$nombre" "$TMP/armar.err"
    fallo "$nombre" "no se pudo armar el sobre (rc=$rc)"
    return 1
  fi
  bytes="$(wc -c <"$sobre" | tr -d ' ')"
  info "$nombre sobre armado: lineas=$lineas bytes=$bytes"
  if [ "$SIN_CARGAR" -eq 1 ]; then
    info "$nombre --sin-cargar: el sobre no se envía"
    return 0
  fi
  enviar_sobre "$nombre" "$sobre"
}

# ---------------------------------------------------------------- las series

serie_banrep() {
  local serie="$1" minuscula desde csv="$TMP/$1.csv"
  minuscula="$(printf '%s' "$serie" | tr 'A-Z' 'a-z')"
  desde="$(restar_dias "$HOY" "$DIAS_ATRAS")"
  info "$serie exportando desde $desde"
  exportar_banrep "$serie" "$desde" "$csv" || return 1
  cargar_csv "$serie" "$csv" || return 1
  if [ "$SIN_CARGAR" -eq 0 ]; then estado_poner "${minuscula}_ultimo_ok" "$HOY" || return 1; fi
}

# 0 = anexo descargado · 2 = aún no publicado (404) · 1 = fallo registrado.
descargar_anexo() {
  local etiqueta="$1" destino="$2" http rc=0
  http="$(curl -q --proto '=https' --max-redirs 0 --connect-timeout 15 --max-time 60 --max-filesize 5242880 -fsS -o "$destino" -w '%{http_code}' "https://www.dane.gov.co/files/operaciones/IPC/$etiqueta/anex-IPC-Indices-$etiqueta.xlsx" 2>"$TMP/descarga.err")" || rc=$?
  if [ "$rc" -eq 0 ] && [ "$http" = "200" ]; then return 0; fi
  # Lo que el cliente HTTP cuenta por stderr de un 404 no se vuelca: solo la línea informativa de serie_ipc.
  if [ "$http" = "404" ]; then return 2; fi
  volcar_salida IPC "$TMP/descarga.err"
  fallo IPC "la descarga del anexo falló: rc=$rc http=${http:-000}; no se reintenta, mañana otra vez"
  return 1
}

validar_anexo() {
  local tam firma
  tam="$(wc -c <"$1" | tr -d ' ')"
  if [ "$tam" -gt "$MAX_ANEXO_BYTES" ]; then
    fallo IPC "el anexo pesa $tam bytes y pasa del tope de $MAX_ANEXO_BYTES (tamaño excedido): no se usa"
    return 1
  fi
  firma="$(head -c 4 "$1" | od -An -tx1 | tr -d ' \n')"
  if [ "$firma" != "504b0304" ]; then
    fallo IPC "el anexo no trae la firma zip (PK): no se usa"
    return 1
  fi
}

serie_ipc() {
  local mes ultimo etiqueta rc=0 anexo="$TMP/anex.xlsx" csv="$TMP/IPC.csv"
  mes="$(mes_anterior "$HOY")"
  ultimo="$(estado_leer ipc_ultimo_mes_cargado)"
  if [[ "$ultimo" =~ $RE_MES ]] && { [ "$ultimo" = "$mes" ] || [[ "$ultimo" > "$mes" ]]; }; then
    info "IPC al día: el mes $mes ya está cargado (último $ultimo)"
    return 0
  fi
  etiqueta="$(abreviatura_mes "${mes:5:2}")${mes:0:4}"
  descargar_anexo "$etiqueta" "$anexo" || rc=$?
  if [ "$rc" -eq 2 ]; then
    info "IPC aún no publicado (404): mes $mes, sin alerta, se vuelve a mirar mañana"
    return 0
  fi
  [ "$rc" -eq 0 ] || return 1
  validar_anexo "$anexo" || return 1
  exportar_ipc "$anexo" "$csv" || return 1
  cargar_csv IPC "$csv" || return 1
  if [ "$SIN_CARGAR" -eq 0 ]; then estado_poner ipc_ultimo_mes_cargado "$mes" || return 1; fi
}

correr_series() {
  local serie
  for serie in TPM IBR_3M_EA; do
    serie_banrep "$serie" || true
  done
  serie_ipc || true
}

terminar() {
  if [ "$SIN_CARGAR" -eq 0 ]; then estado_poner ultima_corrida "$(TZ=America/Bogota date '+%Y-%m-%dT%H:%M:%S%z')" || true; fi
  if [ "$FALLOS" -gt 0 ] || [ "$AVISOS" -gt 0 ]; then
    info "fin con novedades: fallos=$FALLOS avisos=$AVISOS"
    exit 3
  fi
  info "fin: todo bien"
  exit 0
}

main() {
  while [ $# -gt 0 ]; do
    case "$1" in
      --sin-cargar) SIN_CARGAR=1 ;;
      *) salir_uso "uso: series-diarias-mac.sh [--sin-cargar]" ;;
    esac
    shift
  done
  leer_configuracion
  validar_configuracion
  fijar_hoy
  verificar_clon
  preparar_estado
  tomar_candado
  crear_temporal
  verificar_node
  info "inicio: hoy=$HOY sin_cargar=$SIN_CARGAR clon=$CLON_HEAD"
  correr_series
  terminar
}

trap limpiar EXIT
trap 'exit 143' TERM
trap 'exit 130' INT HUP
main "$@"
