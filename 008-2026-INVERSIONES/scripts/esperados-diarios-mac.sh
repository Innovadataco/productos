#!/bin/bash
# Inversiones · puente diario de `recalcular-esperados` desde el Mac (INV-SPEC-23; D-041 lo dejó sin ciclo diario). Lo corre launchd (lo instala
# el Líder de Fábrica, no este script): llama por SSH a cargar-prod.sh recalcular-esperados, primero en SECO y, solo si el seco es limpio y trae
# cambios, con aplicar; y comprueba con otro seco que la segunda corrida ya no cambiaría nada (idempotente).
# Autorización: autorización de Jelk, D-043, 22-12-2026 18:46 COT. Este puente es la SEGUNDA excepción a la regla de «quién carga» (la carga en
# producción la hace Jelk o quien él designe, en persona), junto a la de D-040 (la carga diaria de series: scripts/series-diarias-mac.sh).
# Solo dispara `recalcular-esperados`: ningún otro comando pasa por aquí.
#
# Uso: esperados-diarios-mac.sh [--solo-seco]
#   --solo-seco: hace el seco, lo registra y NUNCA aplica. Es el único argumento admitido (una vez); cualquier otro sale 2 sin tocar la red.
# Salida: 0 aplicado y verificado idempotente, sin cambios, o --solo-seco limpio · 3 corrida con novedad (ssh o remoto fallan, salida inesperada,
#   seco fuera de lo esperado, aplicar fallido o distinto de lo que vio el seco, verificación no idempotente) · 2 uso o configuración (sin red) ·
#   75 otra corrida está viva.
#
# Reglas:
#  - SECO PRIMERO, SIEMPRE: nunca se aplica sin un seco limpio en la misma corrida. Seco limpio = ssh salió 0, stdout de EXACTAMENTE dos líneas
#    con la forma de src/esperados/huella.ts y argumentos.ts (regex ancladas, conteos de 1 a 6 dígitos, codigo=OK, origen=cli), anulados=0,
#    revisar=0, nuevos/versiones/provisionales dentro de sus topes y provisionales <= nuevos+versiones. Lo que no cuadra no se aplica.
#  - El modo viaja SOLO en la cabecera del sobre (stdin; la arma scripts/armar-sobre.sh desde un temporal 700 que se borra): seco y verificación
#    llevan --email <correo>; el aplicar lleva además la opción de aplicar. Ningún argumento de ssh la lleva. La cadena remota es fija.
#  - Configuración privada FUERA del repo en INV_ESPERADOS_CONF (por omisión ~/.config/inv-008/esperados-diarios.conf, modo 600), leída línea por
#    línea con lista blanca de claves y de caracteres: nunca se ejecuta ni se interpreta como código.
#      INV_SSH_DESTINO · INV_RAIZ_VPS · INV_CLON_MAC · INV_VPS_SUDO (si|no, por omisión no) · INV_ESPERADOS_EMAIL · INV_ESPERADOS_ESTADO_DIR ·
#      INV_ESPERADOS_LOG · opcionales INV_ESPERADOS_TOPE_NUEVOS (3) · INV_ESPERADOS_TOPE_VERSIONES (20) · INV_ESPERADOS_TOPE_PROVISIONALES (20),
#      enteros de 0 a 200.
#  - El aviso es solo el log local (una línea por evento, hora de Colombia, rotado a 1 MiB con un .1). SOLO conteos ya validados y reimpresos por
#    el script: nunca el correo, el destino, la raíz del VPS, el sobre, la configuración ni líneas crudas de la salida remota. Del stderr remoto
#    solo pasa codigo=<CODIGO> (token completo, mayúsculas, hasta 41 caracteres).
#  - Exige un clon dedicado LIMPIO y registra su HEAD corto; la carpeta de la configuración, del usuario y sin escritura de grupo ni otros.
#  - No instala nada ni escribe fuera de la carpeta de estado, el log, su candado y su temporal (que se borra al salir, también tras un fallo
#    o un SIGTERM). Una corrida a la vez: candado de carpeta con pid (viejo si el pid no vive o pasa de 6 horas).
#  - Sin reintentos. El PATH lo fija el plist: este script no lo toca.
set -euo pipefail
umask 077
export LC_ALL=C

readonly MAX_LOG_BYTES=1048576
readonly EDAD_MAX_CANDADO=21600
readonly MAX_TOPE=200
readonly MAX_LEIDO=4096
readonly RE_VALOR='^[A-Za-z0-9_./@:~ -]*$'
readonly RE_LINEA='^(INV_[A-Z_]+)=(.*)$'
readonly RE_VACIA='^[[:space:]]*(#.*)?$'
readonly RE_DESTINO='^([A-Za-z0-9_.][A-Za-z0-9_.-]*@)?[A-Za-z0-9_.:][A-Za-z0-9_.:-]*$'
readonly RE_RUTA_VPS='^/[A-Za-z0-9_./-]+$'
readonly RE_TOPE='^[0-9]{1,3}$'
readonly RE_CONTEO='([0-9]{1,6})'
readonly RE_HUELLA="^\\[esperados\\] origen=cli nuevos=$RE_CONTEO versiones=$RE_CONTEO anulados=$RE_CONTEO sin_cambios=$RE_CONTEO provisionales=$RE_CONTEO revisar=$RE_CONTEO codigo=OK\$"
readonly RE_ENSAYO='^Ensayo: no se escribió nada\. Con --aplicar se escribirían ([0-9]{1,7}) versiones de esperados\.$'
readonly RE_ESCRITAS='^Escritas ([0-9]{1,7}) versiones de esperados\.$'
readonly RE_CODIGO='^codigo=[A-Z][A-Z0-9_]{0,40}$'

SOLO_SECO=0
FALLOS=0
AVISOS=0
RESULTADO="FALLO"
LOG=""
TMP=""
CANDADO=""
TENGO_CANDADO=0
DIR_008=""
ESTADO_ARCHIVO=""
VISTAS=" "
CFG_DESTINO=""
CFG_RAIZ=""
CFG_CLON=""
CFG_SUDO=""
CFG_EMAIL=""
CFG_ESTADO=""
CFG_LOG=""
CFG_TOPE_NUEVOS="3"
CFG_TOPE_VERSIONES="20"
CFG_TOPE_PROVISIONALES="20"
TOPE_N=0
TOPE_V=0
TOPE_P=0
CLON_HEAD=""
N_NUEVOS=0
N_VERSIONES=0
N_ANULADOS=0
N_SIN_CAMBIOS=0
N_PROVISIONALES=0
N_REVISAR=0
N_LINEA2=0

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
  registrar FALLO "$*"
  FALLOS=$((FALLOS + 1))
  RESULTADO="FALLO"
}

salir_uso() {
  printf '[esperados-diarios-mac] %s\n' "$*" >&2
  if [ -n "$LOG" ]; then registrar FALLO "uso o configuración: $*"; fi
  exit 2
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

significado_rc() {
  case "$1" in
    1) printf 'el CLI falló o cargar-prod se negó: candado, pausa o PI desplegando' ;;
    2) printf 'uso o sobre ilegible' ;;
    64) printf 'inv-cargar se negó' ;;
    124 | 137) printf 'tope de tiempo del servidor' ;;
    126 | 127) printf 'comando no encontrado o no ejecutable en el destino' ;;
    255) printf 'ssh no pudo conectar o la conexión se cortó' ;;
    *) printf 'error no previsto' ;;
  esac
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
  [ $((8#$modo & 8#022)) -eq 0 ] || salir_uso "la carpeta de la configuración debe estar sin escritura de grupo ni otros"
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
    INV_ESPERADOS_EMAIL) CFG_EMAIL="$2" ;;
    INV_ESPERADOS_ESTADO_DIR) CFG_ESTADO="$2" ;;
    INV_ESPERADOS_LOG) CFG_LOG="$2" ;;
    INV_ESPERADOS_TOPE_NUEVOS) CFG_TOPE_NUEVOS="$2" ;;
    INV_ESPERADOS_TOPE_VERSIONES) CFG_TOPE_VERSIONES="$2" ;;
    INV_ESPERADOS_TOPE_PROVISIONALES) CFG_TOPE_PROVISIONALES="$2" ;;
    *) salir_uso "la clave $1 no está en la lista permitida de la configuración" ;;
  esac
}

leer_configuracion() {
  local archivo="${INV_ESPERADOS_CONF:-}" linea n=0 clave valor
  if [ -z "$archivo" ]; then
    [ -n "${HOME:-}" ] || salir_uso "falta HOME y no se indicó INV_ESPERADOS_CONF"
    archivo="$HOME/.config/inv-008/esperados-diarios.conf"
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

# La misma forma de scripts/cargar-prod.sh y del migrador: sin guion inicial, sin espacios, una sola @, con algo a cada lado y un punto en el dominio.
correo_valido() {
  case "$1" in
    -* | *[[:space:]]* | *@*@* | @* | *@) return 1 ;;
    ?*@?*.?*) return 0 ;;
    *) return 1 ;;
  esac
}

validar_tope() {
  local clave="$1" valor="$2"
  [[ "$valor" =~ $RE_TOPE ]] || salir_uso "$clave debe ser un entero de 0 a $MAX_TOPE"
  [ $((10#$valor)) -le "$MAX_TOPE" ] || salir_uso "$clave debe ser un entero de 0 a $MAX_TOPE"
}

validar_topes() {
  validar_tope INV_ESPERADOS_TOPE_NUEVOS "$CFG_TOPE_NUEVOS"
  validar_tope INV_ESPERADOS_TOPE_VERSIONES "$CFG_TOPE_VERSIONES"
  validar_tope INV_ESPERADOS_TOPE_PROVISIONALES "$CFG_TOPE_PROVISIONALES"
  TOPE_N=$((10#$CFG_TOPE_NUEVOS))
  TOPE_V=$((10#$CFG_TOPE_VERSIONES))
  TOPE_P=$((10#$CFG_TOPE_PROVISIONALES))
}

validar_configuracion() {
  local clave
  for clave in INV_SSH_DESTINO:"$CFG_DESTINO" INV_RAIZ_VPS:"$CFG_RAIZ" INV_CLON_MAC:"$CFG_CLON" INV_ESPERADOS_EMAIL:"$CFG_EMAIL" \
    INV_ESPERADOS_ESTADO_DIR:"$CFG_ESTADO" INV_ESPERADOS_LOG:"$CFG_LOG"; do
    [ -n "${clave#*:}" ] || salir_uso "falta la clave ${clave%%:*} en la configuración"
  done
  if [ -z "$CFG_SUDO" ]; then CFG_SUDO="no"; fi
  case "$CFG_SUDO" in si | no) ;; *) salir_uso "INV_VPS_SUDO debe ser si o no" ;; esac
  [[ "$CFG_DESTINO" =~ $RE_DESTINO ]] || salir_uso "INV_SSH_DESTINO no es un destino válido"
  [[ "$CFG_RAIZ" =~ $RE_RUTA_VPS ]] && ruta_limpia "$CFG_RAIZ" || salir_uso "INV_RAIZ_VPS debe ser una ruta absoluta simple, sin .. ni espacios"
  correo_valido "$CFG_EMAIL" || salir_uso "INV_ESPERADOS_EMAIL no es un correo válido"
  CFG_CLON="$(expandir_ruta "$CFG_CLON")"
  CFG_ESTADO="$(expandir_ruta "$CFG_ESTADO")"
  CFG_LOG="$(expandir_ruta "$CFG_LOG")"
  for clave in INV_CLON_MAC:"$CFG_CLON" INV_ESPERADOS_ESTADO_DIR:"$CFG_ESTADO" INV_ESPERADOS_LOG:"$CFG_LOG"; do
    ruta_limpia "${clave#*:}" || salir_uso "${clave%%:*} debe ser una ruta absoluta, sin .. ni //"
  done
  validar_topes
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
      # Si otra corrida ya creó SU candado, no se devuelve nada: un mv sobre una carpeta existente metería el viejo dentro del ajeno.
      if [ ! -e "$CANDADO" ]; then mv "$viejo" "$CANDADO" 2>/dev/null || rm -rf "$viejo"; else rm -rf "$viejo"; fi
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
  TMP="$(mktemp -d "${TMPDIR:-/tmp}/esperados-diarios.XXXXXX")" || salir_uso "no se pudo crear el temporal"
}

# ---------------------------------------------------------------- una llamada: sobre, ssh y lectura estricta de la salida

# ÚNICO lugar donde se escribe la cabecera del sobre y donde aparece la opción de aplicar: solo la fase «aplicar» la lleva. La cabecera va a un
# temporal 700; scripts/armar-sobre.sh la valida y arma el sobre (4096 bytes, sin archivo) en $TMP/sobre.
armar_sobre() {
  local fase="$1" rc=0
  {
    printf '%s\n%s\n' --email "$CFG_EMAIL"
    if [ "$fase" = "aplicar" ]; then printf '%s\n' --aplicar; fi
  } >"$TMP/cabecera"
  "$DIR_008/scripts/armar-sobre.sh" "$TMP/cabecera" >"$TMP/sobre" 2>"$TMP/armar.err" || rc=$?
  rm -f "$TMP/cabecera"
  return "$rc"
}

# ÚNICA llamada a ssh: opciones fijas, «--» antes del destino y una cadena remota fija (nada de argumentos ni del sobre en la línea de comandos).
# La salida y el error del remoto van a archivos del temporal; no se copian al log.
llamar_ssh() {
  local remoto rc=0
  remoto="$CFG_RAIZ/repo/008-2026-INVERSIONES/scripts/cargar-prod.sh recalcular-esperados"
  if [ "$CFG_SUDO" = "si" ]; then remoto="sudo -n $remoto"; fi
  ssh -o BatchMode=yes -o ConnectTimeout=20 -o ServerAliveInterval=30 -o ServerAliveCountMax=4 -o ForwardAgent=no -o ClearAllForwardings=yes -o StrictHostKeyChecking=yes -o IdentitiesOnly=yes -o IdentityAgent=none -o ControlPath=none -- "$CFG_DESTINO" "$remoto" <"$TMP/sobre" >"$TMP/ssh.out" 2>"$TMP/ssh.err" || rc=$?
  return "$rc"
}

# De lo que cuenta el remoto por stderr solo pasa un token codigo=<CODIGO> completo (mayúsculas, hasta 41 caracteres): nunca una línea.
codigo_remoto() {
  local palabra=""
  [ -s "$1" ] || return 0
  palabra="$(head -c "$MAX_LEIDO" "$1" | tr -c 'A-Za-z0-9_=' '\n' | grep -E -m 1 "$RE_CODIGO")" || palabra=""
  printf '%s' "$palabra"
}

# Lee $TMP/ssh.out: EXACTAMENTE dos líneas terminadas en salto de línea. Deja los conteos en N_* y el N de la segunda línea en N_LINEA2.
# $1 = seco (línea 2 «Ensayo…», con N = nuevos+versiones+anulados) o aplicar (línea 2 «Escritas N…»). Sin mensajes: quien llama dice «inesperada».
leer_salida() {
  local forma="$1" cont l1 resto l2 cola re2
  cont="$(head -c "$MAX_LEIDO" "$TMP/ssh.out"; printf x)"
  cont="${cont%x}"
  l1="${cont%%$'\n'*}"
  resto="${cont#*$'\n'}"
  [ "$resto" != "$cont" ] || return 1
  l2="${resto%%$'\n'*}"
  cola="${resto#*$'\n'}"
  { [ "$cola" != "$resto" ] && [ -z "$cola" ]; } || return 1
  [[ "$l1" =~ $RE_HUELLA ]] || return 1
  N_NUEVOS=$((10#${BASH_REMATCH[1]}))
  N_VERSIONES=$((10#${BASH_REMATCH[2]}))
  N_ANULADOS=$((10#${BASH_REMATCH[3]}))
  N_SIN_CAMBIOS=$((10#${BASH_REMATCH[4]}))
  N_PROVISIONALES=$((10#${BASH_REMATCH[5]}))
  N_REVISAR=$((10#${BASH_REMATCH[6]}))
  if [ "$forma" = "aplicar" ]; then re2="$RE_ESCRITAS"; else re2="$RE_ENSAYO"; fi
  [[ "$l2" =~ $re2 ]] || return 1
  N_LINEA2=$((10#${BASH_REMATCH[1]}))
  if [ "$forma" = "seco" ] && [ "$N_LINEA2" -ne $((N_NUEVOS + N_VERSIONES + N_ANULADOS)) ]; then return 1; fi
  return 0
}

# Arma el sobre, llama y exige ssh rc 0. Con otro código: un FALLO con el rc, su significado y (si vino) el código del CLI; sale 1.
llamar_fase() {
  local fase="$1" modo="$2" rc=0 codigo
  armar_sobre "$modo" || {
    fallo "$fase: no se pudo armar el sobre"
    return 1
  }
  llamar_ssh || rc=$?
  rm -f "$TMP/sobre" # el sobre lleva el correo: no se deja en el temporal ni siquiera si el proceso muere después
  if [ "$rc" -ne 0 ]; then
    codigo="$(codigo_remoto "$TMP/ssh.err")"
    fallo "$fase: ssh/cargar-prod rc=$rc: $(significado_rc "$rc")${codigo:+ $codigo}"
    return 1
  fi
}

# Un seco (el primero o la verificación): llama y lee la salida. Sale 1 si algo falla (ya registrado).
ejecutar_seco() {
  local fase="$1"
  llamar_fase "$fase" seco || return 1
  if ! leer_salida seco; then
    fallo "$fase: salida inesperada (no se copia al log)"
    return 1
  fi
}

# ---------------------------------------------------------------- las tres fases

# 0 = seco limpio; 1 = no limpio (un AVISO por causa).
evaluar_seco() {
  local limpio=0
  if [ "$N_NUEVOS" -gt "$TOPE_N" ]; then
    aviso "seco no limpio: nuevos=$N_NUEVOS supera el tope $TOPE_N: no se aplica"
    limpio=1
  fi
  if [ "$N_VERSIONES" -gt "$TOPE_V" ]; then
    aviso "seco no limpio: versiones=$N_VERSIONES supera el tope $TOPE_V: no se aplica"
    limpio=1
  fi
  if [ "$N_PROVISIONALES" -gt "$TOPE_P" ]; then
    aviso "seco no limpio: provisionales=$N_PROVISIONALES supera el tope $TOPE_P: no se aplica"
    limpio=1
  fi
  if [ "$N_ANULADOS" -gt 0 ]; then
    aviso "seco no limpio: anulados=$N_ANULADOS (se esperan 0): no se aplica"
    limpio=1
  fi
  if [ "$N_REVISAR" -gt 0 ]; then
    aviso "seco no limpio: revisar=$N_REVISAR (se esperan 0): no se aplica"
    limpio=1
  fi
  if [ "$N_PROVISIONALES" -gt $((N_NUEVOS + N_VERSIONES)) ]; then
    aviso "seco no limpio: provisionales=$N_PROVISIONALES supera nuevos+versiones=$((N_NUEVOS + N_VERSIONES)): no se aplica"
    limpio=1
  fi
  return "$limpio"
}

# Aplica lo que vio el seco (guardado en los argumentos) y exige que lo escrito sea justo eso. Sin verificación si algo sale mal.
fase_aplicar() {
  local nuevos="$1" versiones="$2" anulados="$3"
  llamar_fase aplicar aplicar || return 1
  if ! leer_salida aplicar; then
    fallo "aplicar: salida inesperada (no se copia al log)"
    return 1
  fi
  if [ "$N_NUEVOS" -ne "$nuevos" ] || [ "$N_VERSIONES" -ne "$versiones" ] || [ "$N_ANULADOS" -ne "$anulados" ] ||
    [ "$N_LINEA2" -ne $((nuevos + versiones + anulados)) ]; then
    fallo "aplicar: lo escrito no coincide con lo que vio el seco"
    return 1
  fi
  info "aplicado: escritas=$N_LINEA2"
}

# El tercer seco: la segunda corrida ya no debe cambiar nada.
fase_verificar() {
  ejecutar_seco "verificación" || return 1
  if [ "$N_NUEVOS" -ne 0 ] || [ "$N_VERSIONES" -ne 0 ] || [ "$N_ANULADOS" -ne 0 ]; then
    fallo "verificación: no es idempotente (nuevos=$N_NUEVOS versiones=$N_VERSIONES anulados=$N_ANULADOS)"
    return 1
  fi
  info "idempotente: sin_cambios=$N_SIN_CAMBIOS"
}

correr_flujo() {
  local nuevos versiones anulados
  ejecutar_seco seco || return 0
  info "seco: nuevos=$N_NUEVOS versiones=$N_VERSIONES anulados=$N_ANULADOS sin_cambios=$N_SIN_CAMBIOS provisionales=$N_PROVISIONALES revisar=$N_REVISAR"
  if ! evaluar_seco; then
    RESULTADO="NO_APLICADO"
    return 0
  fi
  if [ $((N_NUEVOS + N_VERSIONES + N_ANULADOS)) -eq 0 ]; then
    info "sin cambios: no se aplica"
    RESULTADO="SIN_CAMBIOS"
    return 0
  fi
  if [ "$SOLO_SECO" -eq 1 ]; then
    info "solo-seco: no se aplica"
    RESULTADO="NO_APLICADO"
    return 0
  fi
  nuevos="$N_NUEVOS"
  versiones="$N_VERSIONES"
  anulados="$N_ANULADOS"
  fase_aplicar "$nuevos" "$versiones" "$anulados" || return 0
  fase_verificar || return 0
  RESULTADO="APLICADO"
}

terminar() {
  estado_poner ultima_corrida "$(TZ=America/Bogota date '+%Y-%m-%dT%H:%M:%S%z')" || true
  estado_poner ultimo_resultado "$RESULTADO" || true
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
      --solo-seco)
        [ "$SOLO_SECO" -eq 0 ] || salir_uso "uso: esperados-diarios-mac.sh [--solo-seco]"
        SOLO_SECO=1
        ;;
      *) salir_uso "uso: esperados-diarios-mac.sh [--solo-seco]" ;;
    esac
    shift
  done
  leer_configuracion
  validar_configuracion
  verificar_clon
  preparar_estado
  tomar_candado
  crear_temporal
  info "inicio: solo_seco=$SOLO_SECO clon=$CLON_HEAD"
  correr_flujo
  terminar
}

trap limpiar EXIT
trap 'exit 143' TERM
trap 'exit 130' INT HUP
main "$@"
