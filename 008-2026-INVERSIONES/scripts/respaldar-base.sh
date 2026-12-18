#!/usr/bin/env bash
# Inversiones · respaldo cifrado YA (por ejemplo, antes de migrar). Le pide el respaldo al contenedor
# permanente inv-008-respaldo, que es quien vuelca y cifra (pg_dump | age -r <pública>, sin texto plano en
# disco) y escribe en la carpeta de respaldos de la configuración no secreta (inv-008.conf; el valor real, en el
# ESTADO de la gestión). Este script solo verifica el resultado en el host:
# que el archivo exista bajo la raíz, que sea de age y que cuadre con su .sha256.
# El respaldo DIARIO lo programa el mismo contenedor (sin systemd ni cron del host).
#
# La retención del contenedor (respaldo.sh) borra respaldos viejos DESPUÉS de escribir el nuevo y avisa cada borrado por
# stderr. Aquí se juntan stdout y stderr del pedido (el orden se conserva) y, ANTES de validar nada, se avisa qué borró
# (un resumen fijo); recién después se valida y, si algo falla, se muere sabiendo qué se borró. Del contenedor solo se
# acepta lo que tiene la forma exacta de un respaldo; el resto se reemite tal cual y no entra al resumen. Si el pedido
# se corta (INT, TERM, HUP) no se sabe qué alcanzó a borrar: lo dice, con la carpeta a revisar. (Bash difiere esa
# trampa hasta que termina el hijo en primer plano; un corte que llega a todo el grupo, como una desconexión de ssh, lo
# termina. Por verificar en el VPS: la trampa bajo sudo por ssh.)
#
# Uso (en el VPS): sudo scripts/respaldar-base.sh [--motivo <a-z0-9->]
# Imprime la ruta del respaldo nuevo en el host (solo eso, por stdout).
set -euo pipefail
INV_SCRIPT=respaldar-base
# shellcheck source=produccion-comun.sh
source "$(dirname "${BASH_SOURCE[0]}")/produccion-comun.sh"

# Expresiones cerradas (nada de «.*»): el nombre de un respaldo borrado por la retención, y la ruta que imprime el pedido.
NOMBRE_RESPALDO_RE='^inv-008-[0-9]{8}-[0-9]{6}(-[a-z0-9-]{1,32})?\.dump\.age$'
RUTA_RESPALDO_RE='^/respaldos/inv-008-[0-9]{8}-[0-9]{6}(-[a-z0-9-]+)?\.dump\.age$'
DIR_RESPALDOS=""

# Trampa del pedido: si se corta, no se sabe qué borró la retención.
pedido_cortado() {
  trap - INT TERM HUP
  informar "retención del respaldo: no se sabe qué borró (el pedido se cortó): revise ${DIR_RESPALDOS:-la carpeta de respaldos}"
  exit 1
}

# Avisa lo que la retención del contenedor borró ($1: lo que imprimió el pedido; $2: la carpeta de respaldos ya validada).
# Cuenta «retención: borrado X» y concilia «no se pudo borrar X o su .sha256»: respaldo.sh borra el .age y después el
# .sha256; si falla el segundo, el .age ya no está (X cuenta como borrado y su .sha256 queda suelto). Si el .age sigue
# en la carpeta, el par quedó entero y no cuenta. El nombre se valida con una expresión estricta y no se repite.
avisar_retencion_respaldo() {
  local LC_ALL=C
  local todo="$1" dir="$2" linea nombre resto n=0 borrados="" sueltos="" suelto
  while IFS= read -r linea; do
    nombre=""
    case "$linea" in
      *"[respaldo] retención: borrado "*)
        nombre="${linea##*"[respaldo] retención: borrado "}"
        ;;
      *"[respaldo] retención: no se pudo borrar "*" o su .sha256")
        resto="${linea##*"[respaldo] retención: no se pudo borrar "}"
        nombre="${resto% o su .sha256}"
        if [[ "$nombre" =~ $NOMBRE_RESPALDO_RE ]] && [ ! -e "$dir/$nombre" ] && [ ! -L "$dir/$nombre" ]; then
          case " $sueltos " in *" $nombre "*) ;; *) sueltos="${sueltos:+$sueltos }$nombre" ;; esac
        else
          nombre=""
        fi
        ;;
    esac
    [[ "$nombre" =~ $NOMBRE_RESPALDO_RE ]] || continue
    case ", $borrados, " in *", $nombre, "*) continue ;; esac
    borrados="${borrados:+$borrados, }$nombre"
    n=$((n + 1))
  done <<<"$todo"
  if [ "$n" = 0 ]; then
    informar "retención del respaldo: no borró ningún respaldo"
  else
    informar "retención del respaldo: borró $n: $borrados"
  fi
  for suelto in $sueltos; do
    informar "⚠️  retención del respaldo: borró $suelto; quedó su .sha256 suelto (revíselo a mano en $dir)"
  done
}

main() {
  local motivo="" argumentos=(--ahora)
  while [ $# -gt 0 ]; do
    case "$1" in
      --motivo)
        motivo="${2:-}"
        [[ "$motivo" =~ ^[a-z0-9-]{1,32}$ ]] || morir "motivo inválido (solo a-z, 0-9 y -)"
        [ "$motivo" != "semanal" ] || morir "«semanal» es reservado"
        argumentos+=(--motivo "$motivo")
        shift 2
        ;;
      *) morir "opción desconocida: $1" ;;
    esac
  done
  preparar_entorno
  revisar_arbol
  armar_compose
  local dir
  dir="$(ruta_escribible "$INV_RESPALDOS_DIR")"

  informar "pidiendo un respaldo al contenedor inv-008-respaldo"
  local todo rc=0 linea ruta="" n_linea=0 n_ruta=0 ultima nombre archivo
  DIR_RESPALDOS="$dir"
  trap pedido_cortado INT TERM HUP
  todo="$("${COMPOSE[@]}" exec -T inv-008-respaldo /usr/local/bin/inv-respaldo "${argumentos[@]}" 2>&1)" || rc=$?
  trap - INT TERM HUP
  # La ruta del respaldo nuevo: la ÚLTIMA línea con forma de ruta (stderr y stdout vienen juntos). El resto de las
  # líneas del contenedor se reemite tal cual a stderr, como antes.
  while IFS= read -r linea; do
    n_linea=$((n_linea + 1))
    if [[ "$linea" =~ $RUTA_RESPALDO_RE ]]; then ruta="$linea"; n_ruta="$n_linea"; fi
  done <<<"$todo"
  n_linea=0
  while IFS= read -r linea; do
    n_linea=$((n_linea + 1))
    [ "$n_linea" != "$n_ruta" ] || continue
    printf '%s\n' "$linea" >&2
  done <<<"$todo"
  # Primero se avisa lo que borró la retención y después se valida: si algo de lo que sigue falla, ya se dijo.
  avisar_retencion_respaldo "$todo" "$dir"
  [ "$rc" = 0 ] || morir "el contenedor de respaldo falló (¿está corriendo? $INV_SCRIPT necesita inv-008-respaldo arriba)"
  ultima="${todo##*$'\n'}"
  [ -n "$ruta" ] || morir "el contenedor devolvió un nombre inesperado: $ultima"
  nombre="${ruta##*/}"
  archivo="$(ruta_escribible "$dir/$nombre")"
  [ -f "$archivo" ] || morir "no aparece $archivo en el host"
  [ "$(head -c 21 "$archivo")" = "age-encryption.org/v1" ] || morir "$archivo no es un archivo de age"
  [ "$(cut -d' ' -f1 <"$archivo.sha256")" = "$(sha256_de "$archivo")" ] || morir "el sha256 de $archivo no cuadra"
  informar "respaldo verificado: $archivo"
  printf '%s\n' "$archivo"
}

if [ "${BASH_SOURCE[0]}" = "$0" ]; then
  main "$@"
fi
