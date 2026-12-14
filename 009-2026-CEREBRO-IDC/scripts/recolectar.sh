#!/bin/bash
# Lanza el recolector de Cerebro IDC (recolector/principal.mjs) y, si frena,
# avisa con una plantilla fija y nada mas. Compatible con bash 3.2 (macOS).
#
# Uso: recolectar.sh --estado <dir> --odin <ruta> ... (las opciones pasan tal cual a node)
# Entorno: CEREBRO_NODE (ruta de node; por omision "node") y CEREBRO_AVISO
# (programa que recibe el mensaje como unico argumento; vacio = se imprime, simulado).
#
# Candado: <estado>/recolector.candado (mkdir atomico, con el pid dentro). Si esta
# ocupado por un proceso vivo, sale con 2 sin avisar: la foto envejece y la ve el vigia.
# Un candado se da por vencido si su dueno ya no existe o si es mas viejo que el tope
# total mas un margen (el pid pudo reutilizarse). Se retira con un mv atomico a un
# nombre unico: de dos arranques sobre el mismo candado muerto, solo uno lo consigue.
# Tope total: si node pasa de TOPE_SEGUNDOS se mata por su pid y se avisa
# "paso 0 · CAIDA". TOPE_SEGUNDOS es mayor que el periodo de 60 s de launchd: una corrida
# lenta hace que las siguientes salgan con 2 (candado ocupado) sin avisar.
# Este es el unico lugar donde se arma el mensaje: nunca lleva texto de node ni de la
# foto; solo la hora de Bogota, el paso y un codigo de lista cerrada.

set -u

AQUI="$(cd "$(dirname "$0")" && pwd)"
NODE="${CEREBRO_NODE:-node}"
PRINCIPAL="$AQUI/../recolector/principal.mjs"

# --- tope total de una corrida y vencimiento del candado (segundos)
TOPE_SEGUNDOS=240
MARGEN_CANDADO_SEGUNDOS=60
# CEREBRO_TOPE_SEGUNDOS solo puede acortar el tope (pruebas); un valor ilegible o mayor se ignora.
case "${CEREBRO_TOPE_SEGUNDOS:-}" in
  ''|*[!0-9]*) ;;
  *) if [ "$CEREBRO_TOPE_SEGUNDOS" -ge 1 ] && [ "$CEREBRO_TOPE_SEGUNDOS" -lt "$TOPE_SEGUNDOS" ]; then TOPE_SEGUNDOS="$CEREBRO_TOPE_SEGUNDOS"; fi ;;
esac
VENCIMIENTO_CANDADO=$((TOPE_SEGUNDOS + MARGEN_CANDADO_SEGUNDOS))

# --- carpeta de estado (donde vive el candado), tomada de los argumentos
ESTADO=""
ANTERIOR=""
for ARG in "$@"; do
  if [ "$ANTERIOR" = "--estado" ]; then ESTADO="$ARG"; fi
  ANTERIOR="$ARG"
done

# --- candado
CANDADO=""
SOY_DUENO=""
NODE_PID=""
pid_del_candado() {
  local pid
  pid="$(cat "$1/pid" 2>/dev/null)"
  case "$pid" in
    ''|*[!0-9]*) pid="" ;;
  esac
  printf '%s' "$pid"
}

# Solo se borra el candado si todavia es nuestro (su pid es el de este script).
liberar() {
  if [ -n "$SOY_DUENO" ] && [ "$(pid_del_candado "$CANDADO")" = "$$" ]; then rm -rf "$CANDADO"; fi
}
terminar() {
  if [ -n "$NODE_PID" ]; then kill -KILL "$NODE_PID" 2>/dev/null; fi
  exit 143
}
trap liberar EXIT
trap terminar TERM INT HUP

# Edad del candado en segundos (BSD y GNU); vacio si no se puede medir.
edad_del_candado() {
  local m
  m="$(stat -f %m "$1" 2>/dev/null)"
  case "$m" in ''|*[!0-9]*) m="$(stat -c %Y "$1" 2>/dev/null)" ;; esac
  case "$m" in ''|*[!0-9]*) return 0 ;; esac
  printf '%s' $(( $(date +%s) - m ))
}

# 0 si el candado esta vencido: dueno ausente o muerto, o mas viejo que el vencimiento.
candado_vencido() {
  local dueno edad
  dueno="$(pid_del_candado "$1")"
  if [ -z "$dueno" ]; then
    sleep 1
    dueno="$(pid_del_candado "$1")"
  fi
  edad="$(edad_del_candado "$1")"
  if [ -n "$edad" ] && [ "$edad" -gt "$VENCIMIENTO_CANDADO" ]; then return 0; fi
  if [ -n "$dueno" ] && kill -0 "$dueno" 2>/dev/null; then return 1; fi
  return 0
}

# Retira el candado vencido: rename atomico a un nombre unico y se borra ese. Se
# vuelve a leer el pid justo antes; si cambio, otro arranque ya lo reclamo.
reclamar_vencido() {
  local antes unico edad
  antes="$(pid_del_candado "$CANDADO")"
  if [ -z "$antes" ]; then
    # Sin pid legible: otra corrida puede estar creando el candado. Solo se reclama si
    # ya es mas viejo que el vencimiento (una creacion tarda milisegundos).
    edad="$(edad_del_candado "$CANDADO")"
    if [ -z "$edad" ] || [ "$edad" -le "$VENCIMIENTO_CANDADO" ]; then return 1; fi
  fi
  unico="$CANDADO.vencido.$$.$RANDOM"
  mv "$CANDADO" "$unico" 2>/dev/null || return 1
  if [ "$(pid_del_candado "$unico")" != "$antes" ]; then
    # Se movio un candado nuevo y vivo: se devuelve a su sitio y no se toma.
    mv "$unico" "$CANDADO" 2>/dev/null || rm -rf "$unico"
    return 1
  fi
  rm -rf "$unico"
  mkdir "$CANDADO" 2>/dev/null
}

SALIDA_CONFIG=20
SALIDA=""
if [ -z "$ESTADO" ] || [ ! -d "$ESTADO" ]; then
  # Sin carpeta de estado no hay candado: no se lanza node y se avisa como CONFIG.
  SALIDA="$SALIDA_CONFIG"
else
  CANDADO="$ESTADO/recolector.candado"
  if ! mkdir "$CANDADO" 2>/dev/null; then
    candado_vencido "$CANDADO" || exit 2
    reclamar_vencido || exit 2
  fi
  SOY_DUENO="si"
  printf '%s\n' "$$" > "$CANDADO/pid"
fi

# --- corrida
HORA="$(TZ=America/Bogota date +%H:%M)"
if [ -z "$SALIDA" ]; then
  "$NODE" "$PRINCIPAL" "$@" >/dev/null 2>&1 &
  NODE_PID=$!
  INICIO=$SECONDS
  CAPADO=""
  while kill -0 "$NODE_PID" 2>/dev/null; do
    if [ $((SECONDS - INICIO)) -ge "$TOPE_SEGUNDOS" ]; then
      kill -KILL "$NODE_PID" 2>/dev/null
      CAPADO="si"
      break
    fi
    sleep 0.2
  done
  wait "$NODE_PID" 2>/dev/null
  SALIDA=$?
  NODE_PID=""
  if [ -n "$CAPADO" ]; then SALIDA=137; fi
fi
if [ "$SALIDA" -eq 0 ]; then exit 0; fi

# --- salida de node -> paso y codigo (misma tabla que recolector/config.mjs)
case "$SALIDA" in
  21|22|23|24|25|26|27|28) PASO=1; CODIGO=FUENTE ;;
  31|32) PASO=2; CODIGO=ESQUEMA ;;
  51|52) PASO=4; CODIGO=ENTREGA ;;
  61|62|64) PASO=$((SALIDA - 60)); CODIGO=CAIDA ;;
  *) PASO=0; CODIGO=CAIDA ;;
esac

MENSAJE="Cerebro IDC · foto de las ${HORA} no entregada · paso ${PASO} · ${CODIGO}"
if [ -n "${CEREBRO_AVISO:-}" ]; then
  "$CEREBRO_AVISO" "$MENSAJE" >/dev/null 2>&1
else
  printf '%s\n' "$MENSAJE"
fi
exit "$SALIDA"
