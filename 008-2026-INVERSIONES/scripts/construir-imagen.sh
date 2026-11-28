#!/usr/bin/env bash
# Inversiones · construye las imágenes de producción EN EL MAC (el VPS de PI no construye nada).
#
#   scripts/construir-imagen.sh <sha> [--guardar <carpeta>]
#
# - Sale de `git archive <sha>` en una carpeta temporal, nunca de la carpeta de trabajo (lo que no está
#   en el commit no entra a la imagen).
# - `npm audit --omit=dev --audit-level=high` sobre esa copia: con una vulnerabilidad alta no construye.
# - `docker buildx build --platform linux/amd64` (el VPS es x86_64), sin attestations, de los targets
#   runner (inv-008-app:<sha>), migrador (inv-008-migrador:<sha>) y vigia (inv-008-vigia:<sha>), con
#   APP_VERSION=<sha> horneada.
# - Verifica la etiqueta org.opencontainers.image.revision == sha en las tres.
# - Con --guardar: `docker save` de las tres en <carpeta>/inv-008-<sha>.tar y su .sha256, para verificar
#   la integridad en el VPS antes de `docker load` (desplegar-prod.sh --cargar).
# - Antes de construir mide el espacio libre del almacén de Docker (DockerRootDir de `docker info`, con respaldo a
#   /var/lib/docker; `colima ssh -- df -Pk` en el Mac, df -Pk directo en Linux). En el Mac, con DOCKER_HOST o
#   DOCKER_CONTEXT definidas se detiene. Con menos de INV_MINIMO_GB_LIBRES (10) o si no se puede medir, se detiene: no borra nada por su cuenta.
#   INV_ESPACIO_MIN_GB solo puede SUBIR el umbral.
# - Después de un build exitoso deja de cada inv-008-app, inv-008-migrador e inv-008-vigia solo las 3 últimas
#   versiones (por instante de creación, con su offset), más la recién construida, la de producción
#   (INV_TAG_PRODUCCION: el sha COMPLETO de 40 hex de estado/sha-actual del VPS, que el Mac no ve; si falta, no es de 40
#   hex o no existe en los tres repositorios, no limpia) y las que use algún contenedor, aunque esté detenido. Sin -f; un
#   fallo se registra y se sigue. No toca otras imágenes, ni la caché de build ni los volúmenes.
# - Después de limpiar, en el Mac con Colima corre `colima ssh -- sudo timeout 300 fstrim -v <raíz>`: borrar imágenes no devuelve
#   espacio al disco del Mac hasta que la VM lo descarta. Colima = el mismo criterio que ya usa el script: uname Darwin y
#   `colima` en el PATH. Fuera de ahí (VPS con Docker nativo) no lo corre y lo dice. Si fstrim falla solo avisa: la imagen ya
#   está construida y el build no se tumba.
# - umask 022 FIJA al inicio (antes de mktemp, git archive o el .tar de --guardar). Causa: el script heredaba la umask de
#   quien lo llama; con `umask 077` (shell endurecido) tar extrajo el contexto con archivos en 600, la imagen quedó con
#   prisma/schema.prisma ilegible para su usuario (uid 10008, no root) y el migrador falló con «EACCES: permission denied,
#   open '/app/prisma/schema.prisma'». Defensa adicional: tras extraer, `find` con `-perm -o=r` (archivos) y `-perm -o=rx`
#   (carpetas) busca lo que otros no pueden leer; si encuentra algo, se detiene antes de npm audit y del build. Se usa
#   find con -type y -perm porque ambos son iguales en BSD (Mac) y GNU (VPS); `stat` y `ls -l` difieren entre los dos.
# Por stdout imprime SOLO el ID de la imagen de la app; todo lo demás va a stderr.
# INV_PLATAFORMA=linux/arm64 sirve solo para pruebas rápidas en el Mac (el despliegue exige amd64).
set -euo pipefail
INV_SCRIPT=construir-imagen
# Antes de crear cualquier carpeta o archivo: no se hereda la umask de quien llama (ver la cabecera).
umask 022
# shellcheck source=produccion-comun.sh
source "$(dirname "${BASH_SOURCE[0]}")/produccion-comun.sh"

# Mínimo de espacio libre (GB) en el almacén de Docker para construir. Una constante: la variable de entorno
# INV_ESPACIO_MIN_GB solo puede subirlo, nunca bajarlo.
INV_MINIMO_GB_LIBRES=10
INV_VERSIONES_A_CONSERVAR=3
# Tope (s) del fstrim, medido dentro de la VM: si `colima ssh` se cuelga, el build no se queda sin imprimir el ID.
INV_FSTRIM_TOPE_SEGUNDOS=300
INV_REPOS_008=(inv-008-app inv-008-migrador inv-008-vigia)

# Directorio de datos de Docker (DockerRootDir). Respaldo: /var/lib/docker si docker info falla o responde vacío. Se exige
# una ruta absoluta de caracteres simples: nada raro llega a df ni a colima.
raiz_docker() {
  local raiz
  raiz="$(docker info --format '{{.DockerRootDir}}' 2>/dev/null)" || raiz=""
  [ -n "$raiz" ] || raiz=/var/lib/docker
  [[ "$raiz" =~ ^/[A-Za-z0-9._/-]+$ ]] || return 1
  printf '%s\n' "$raiz"
}

# Imprime los KB libres de la ruta $1 (el almacén de Docker). Mac (Darwin): Docker corre dentro de la VM de Colima, así que
# se mide allí con `colima ssh -- df -Pk <ruta>` (el disco del Mac no es el que se llena). Linux (VPS): df directo.
# Cualquier otro sistema, sin colima en el Mac o una salida que no es un número: falla (no se construye a ciegas).
kb_libres_docker() {
  local ruta="$1" salida kb
  case "$(uname -s)" in
    Darwin)
      command -v colima >/dev/null 2>&1 || return 1
      salida="$(colima ssh -- df -Pk "$ruta" </dev/null)" || return 1 ;;
    Linux) salida="$(df -Pk "$ruta")" || return 1 ;;
    *) return 1 ;;
  esac
  kb="$(printf '%s\n' "$salida" | awk 'NR==2 {print $4}')"
  [[ "$kb" =~ ^[0-9]+$ ]] || return 1
  printf '%s\n' "$kb"
}

verificar_espacio_docker() {
  local minimo="$INV_MINIMO_GB_LIBRES" raiz kb gb
  if [ -n "${INV_ESPACIO_MIN_GB:-}" ]; then
    [[ "$INV_ESPACIO_MIN_GB" =~ ^[0-9]+$ ]] || morir "INV_ESPACIO_MIN_GB debe ser un entero de GB, no «$INV_ESPACIO_MIN_GB»"
    [ "$INV_ESPACIO_MIN_GB" -le "$minimo" ] || minimo="$INV_ESPACIO_MIN_GB"
  fi
  # En el Mac se mide el disco de la VM de Colima: si Docker apunta a otro daemon se mediría un disco y se construiría en otro.
  if [ "$(uname -s)" = Darwin ]; then
    [ -z "${DOCKER_HOST:-}" ] || morir "DOCKER_HOST está definida: Docker apunta a otro daemon y se mediría un disco distinto del que construye. Desdefínala (unset DOCKER_HOST) y repita"
    [ -z "${DOCKER_CONTEXT:-}" ] || morir "DOCKER_CONTEXT está definida: Docker apunta a otro daemon y se mediría un disco distinto del que construye. Desdefínala (unset DOCKER_CONTEXT) y repita"
  fi
  raiz="$(raiz_docker)" || morir "el directorio de datos de Docker no es una ruta absoluta de caracteres simples: no se mide ni se construye"
  kb="$(kb_libres_docker "$raiz")" || morir "no se pudo medir el espacio libre del almacén de Docker ($raiz): no se construye a ciegas"
  gb=$((kb / 1024 / 1024))
  [ "$gb" -ge "$minimo" ] ||
    morir "solo hay $gb GB libres en el almacén de Docker (mínimo $minimo GB): limpie imágenes viejas, caché de build o volúmenes que ya no use, y repita. Este script no borra nada antes de construir"
  informar "espacio libre en el almacén de Docker: $gb GB (mínimo $minimo GB)"
}

# Filas «época|repositorio|etiqueta|id» de los repositorios de 008, de la más nueva a la más vieja. CreatedAt
# («2026-11-10 23:00:00 -0500 -05») se pasa a segundos desde 1970 en UTC, con su offset: ni el orden del texto ni el del
# listado de Docker importan. Una fila de 008 con fecha ilegible imprime ERROR y la limpieza se salta.
filas_008_por_fecha() {
  printf '%s\n' "$1" | awk -F'|' -v repos="${INV_REPOS_008[*]}" '
    function epoca(f,   p, d, h, y, m, dd, era, yoe, doy, doe, dias, sg, off) {
      if (split(f, p, " ") < 3) return "";
      if (p[1] !~ /^[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]$/ || p[2] !~ /^[0-9][0-9]:[0-9][0-9]:[0-9][0-9]/ || p[3] !~ /^[+-][0-9][0-9][0-9][0-9]$/) return "";
      split(p[1], d, "-"); split(substr(p[2], 1, 8), h, ":");
      y = d[1] + 0; m = d[2] + 0; dd = d[3] + 0;
      if (m < 1 || m > 12 || dd < 1 || dd > 31) return "";
      if (m <= 2) y -= 1;
      era = int(y / 400); yoe = y - era * 400;
      doy = int((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + dd - 1;
      doe = yoe * 365 + int(yoe / 4) - int(yoe / 100) + doy;
      dias = era * 146097 + doe - 719468;
      sg = (substr(p[3], 1, 1) == "-") ? -1 : 1;
      off = sg * (substr(p[3], 2, 2) * 3600 + substr(p[3], 4, 2) * 60);
      return dias * 86400 + h[1] * 3600 + h[2] * 60 + h[3] - off;
    }
    BEGIN { n = split(repos, r, " "); for (i = 1; i <= n; i++) es[r[i]] = 1 }
    ($1 in es) { e = epoca($4); if (e == "") { print "ERROR"; next } printf "%d|%s|%s|%s\n", e, $1, $2, $3 }
  ' | sort -t'|' -k1,1nr
}

# Deja de cada repositorio exacto de 008 solo las INV_VERSIONES_A_CONSERVAR últimas (por instante de creación), más la
# recién construida ($1), la de producción y las que usa un contenedor (docker ps -a --filter ancestor, también detenidos).
# Nunca falla: cualquier problema se registra y la limpieza se salta.
limpiar_imagenes_008() {
  local nueva="$1" produccion="${INV_TAG_PRODUCCION:-}" listado ordenadas repo r tag n epoca id usadas
  if ! [[ "$produccion" =~ ^[0-9a-f]{40}$ ]]; then
    informar "⚠️  sin INV_TAG_PRODUCCION válido (sha de producción, 40 hex exactos): NO se limpian imágenes viejas"
    return 0
  fi
  for repo in "${INV_REPOS_008[@]}"; do
    if ! docker image inspect -f '{{.Id}}' "$repo:$produccion" >/dev/null 2>&1; then
      informar "⚠️  la imagen de producción $repo:$produccion no existe en este Docker: NO se limpian imágenes viejas"
      return 0
    fi
  done
  listado="$(docker image ls --format '{{.Repository}}|{{.Tag}}|{{.ID}}|{{.CreatedAt}}')" ||
    { informar "⚠️  no se pudo listar las imágenes: NO se limpian"; return 0; }
  ordenadas="$(filas_008_por_fecha "$listado")" || { informar "⚠️  no se pudo ordenar las imágenes por fecha: NO se limpian"; return 0; }
  case "$ordenadas" in
    *ERROR*) informar "⚠️  una imagen de 008 trae una fecha de creación ilegible: NO se limpian"; return 0 ;;
  esac
  for repo in "${INV_REPOS_008[@]}"; do
    n=0
    while IFS='|' read -r epoca r tag id; do
      [ "$r" = "$repo" ] || continue
      { [ -n "$tag" ] && [ "$tag" != "<none>" ]; } || continue
      n=$((n + 1))
      [ "$n" -gt "$INV_VERSIONES_A_CONSERVAR" ] || continue
      [ "$tag" != "$produccion" ] || continue
      [ "$tag" != "$nueva" ] || continue
      if ! usadas="$(docker ps -a -q --filter "ancestor=$r:$tag")"; then
        informar "⚠️  no se pudo saber si un contenedor usa $r:$tag: no se borra"
        continue
      fi
      [ -z "$usadas" ] || continue
      if docker image rm "$r:$tag" >&2; then
        informar "imagen vieja borrada: $r:$tag"
      else
        informar "⚠️  no se pudo borrar $r:$tag: se sigue"
      fi
    done <<<"$ordenadas"
  done
}

# Devuelve al Mac el espacio que Docker liberó dentro de la VM de Colima. Solo en Colima (Darwin con colima, igual que
# kb_libres_docker). Nunca falla: el build ya terminó y un fstrim fallido solo se avisa.
descartar_espacio_vm() {
  local salida raiz
  if [ "$(uname -s)" != Darwin ] || ! command -v colima >/dev/null 2>&1; then
    informar "fstrim omitido: no es Colima (Docker nativo, el espacio vuelve solo)"
    return 0
  fi
  # La misma raíz que midió kb_libres_docker (raiz_docker ya exige una ruta absoluta de caracteres simples).
  raiz="$(raiz_docker)" || raiz=/var/lib/docker
  if salida="$(colima ssh -- sudo timeout "$INV_FSTRIM_TOPE_SEGUNDOS" fstrim -v "$raiz" </dev/null 2>&1)"; then
    informar "fstrim de la VM de Colima: ${salida:-sin salida}"
  else
    informar "⚠️  no se pudo correr fstrim en la VM de Colima (tope ${INV_FSTRIM_TOPE_SEGUNDOS} s; ${salida:-sin salida}): el espacio liberado no vuelve al Mac hasta correrlo a mano (colima ssh -- sudo fstrim -v $raiz). La imagen ya está construida; se sigue"
  fi
  return 0
}

# Ningún archivo del contexto sin lectura para «otros», ni carpeta sin lectura y paso: la imagen corre con un usuario que no es
# root (uid 10008). Se detiene con la primera ruta ilegible (relativa al contexto).
verificar_permisos_contexto() {
  local contexto="$1" ilegibles
  ilegibles="$(find "$contexto" \( \( -type f ! -perm -o=r \) -o \( -type d ! -perm -o=rx \) \) -print)" ||
    morir "no se pudieron revisar los permisos del contexto"
  [ -z "$ilegibles" ] || morir "el contexto tiene rutas sin lectura para otros (la imagen corre sin root y no las leería), p. ej. ${ilegibles%%$'\n'*}: no se construye"
}

main() {
  local sha="${1:-}" guardar=""
  [[ "$sha" =~ ^[0-9a-f]{40}$ ]] || morir "uso: construir-imagen.sh <sha completo de 40 hex> [--guardar <carpeta>]"
  shift
  while [ $# -gt 0 ]; do
    case "$1" in
      --guardar) guardar="${2:-}"; [ -n "$guardar" ] || morir "--guardar necesita una carpeta"; shift 2 ;;
      *) morir "opción desconocida: $1" ;;
    esac
  done
  local plataforma="${INV_PLATAFORMA:-linux/amd64}"
  case "$plataforma" in
    linux/amd64 | linux/arm64) ;;
    *) morir "plataforma no permitida: $plataforma" ;;
  esac

  local repo
  repo="$(git -C "$INV_DIR_008" rev-parse --show-toplevel)"
  git -C "$repo" cat-file -e "${sha}^{commit}" 2>/dev/null || morir "el sha $sha no existe en este clon (haga git fetch)"

  verificar_espacio_docker

  # Global (no local): la trampa EXIT corre después de que main termina.
  INV_TMP_IMAGEN="$(mktemp -d "${TMPDIR:-/tmp}/inv-008-imagen.XXXXXX")"
  trap 'rm -rf "$INV_TMP_IMAGEN"' EXIT
  git -C "$repo" archive --format=tar "$sha" 008-2026-INVERSIONES | tar -x -C "$INV_TMP_IMAGEN"
  local contexto="$INV_TMP_IMAGEN/008-2026-INVERSIONES"
  [ -f "$contexto/Dockerfile" ] || morir "el commit $sha no tiene 008-2026-INVERSIONES/Dockerfile"

  verificar_permisos_contexto "$contexto"

  informar "npm audit (producción) sobre el código del commit"
  (cd "$contexto" && npm audit --omit=dev --audit-level=high) >&2 || morir "npm audit encontró vulnerabilidades altas: no se construye"

  local target etiqueta
  for target in runner migrador vigia; do
    case "$target" in
      runner) etiqueta="inv-008-app:$sha" ;;
      *) etiqueta="inv-008-$target:$sha" ;;
    esac
    informar "construyendo $etiqueta ($plataforma)"
    docker buildx build --platform "$plataforma" --target "$target" --build-arg "APP_VERSION=$sha" \
      --provenance=false --sbom=false --load -t "$etiqueta" "$contexto" >&2
    local revision
    revision="$(docker image inspect -f '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$etiqueta")"
    [ "$revision" = "$sha" ] || morir "$etiqueta tiene la etiqueta revision «$revision», no $sha"
  done

  local id_app imagen
  id_app="$(docker image inspect -f '{{.Id}}' "inv-008-app:$sha")"
  for imagen in inv-008-app inv-008-migrador inv-008-vigia; do
    informar "$imagen:$sha → $(docker image inspect -f '{{.Id}}' "$imagen:$sha")"
  done

  if [ -n "$guardar" ]; then
    mkdir -p "$guardar"
    local tar="$guardar/inv-008-$sha.tar"
    docker save -o "$tar" "inv-008-app:$sha" "inv-008-migrador:$sha" "inv-008-vigia:$sha"
    (cd "$guardar" && printf '%s  %s\n' "$(sha256_de "inv-008-$sha.tar")" "inv-008-$sha.tar" >"inv-008-$sha.tar.sha256")
    informar "tar: $tar · sha256 $(cut -d' ' -f1 <"$tar.sha256") (verifíquelo en el VPS antes de docker load)"
  fi
  limpiar_imagenes_008 "$sha"
  descartar_espacio_vm
  printf '%s\n' "$id_app"
}

if [ "${BASH_SOURCE[0]}" = "$0" ]; then
  main "$@"
fi
