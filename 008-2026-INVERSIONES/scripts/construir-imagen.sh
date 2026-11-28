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
# - Antes de construir mide el espacio libre del almacén de Docker (el disco de la VM de Colima en el Mac; df directo
#   en Linux). Con menos de INV_MINIMO_GB_LIBRES (10) o si no se puede medir, se detiene: no borra nada por su cuenta.
#   INV_ESPACIO_MIN_GB solo puede SUBIR el umbral.
# - Después de un build exitoso deja de cada inv-008-app, inv-008-migrador e inv-008-vigia solo las 3 últimas
#   versiones (por fecha de creación), más la de producción (INV_TAG_PRODUCCION: el sha de estado/sha-actual del
#   VPS, que el Mac no ve; sin él no limpia) y las que use algún contenedor, aunque esté detenido. Sin -f; un
#   fallo se registra y se sigue. No toca otras imágenes, ni la caché de build ni los volúmenes.
# Por stdout imprime SOLO el ID de la imagen de la app; todo lo demás va a stderr.
# INV_PLATAFORMA=linux/arm64 sirve solo para pruebas rápidas en el Mac (el despliegue exige amd64).
set -euo pipefail
INV_SCRIPT=construir-imagen
# shellcheck source=produccion-comun.sh
source "$(dirname "${BASH_SOURCE[0]}")/produccion-comun.sh"

# Mínimo de espacio libre (GB) en el almacén de Docker para construir. Una constante: la variable de entorno
# INV_ESPACIO_MIN_GB solo puede subirlo, nunca bajarlo.
INV_MINIMO_GB_LIBRES=10
INV_VERSIONES_A_CONSERVAR=3
INV_REPOS_008=(inv-008-app inv-008-migrador inv-008-vigia)

# Imprime los KB libres del almacén de Docker. Mac (Darwin): Docker corre dentro de la VM de Colima, así que se mide
# allí con `colima ssh -- df -P /var/lib/docker` (el disco del Mac no es el que se llena). Linux (VPS): df directo.
# Cualquier otro sistema, sin colima en el Mac o una salida que no es un número: falla (no se construye a ciegas).
kb_libres_docker() {
  local salida kb
  case "$(uname -s)" in
    Darwin)
      command -v colima >/dev/null 2>&1 || return 1
      salida="$(colima ssh -- df -P /var/lib/docker </dev/null)" || return 1 ;;
    Linux) salida="$(df -P /var/lib/docker)" || return 1 ;;
    *) return 1 ;;
  esac
  kb="$(printf '%s\n' "$salida" | awk 'NR==2 {print $4}')"
  [[ "$kb" =~ ^[0-9]+$ ]] || return 1
  printf '%s\n' "$kb"
}

verificar_espacio_docker() {
  local minimo="$INV_MINIMO_GB_LIBRES" kb gb
  if [ -n "${INV_ESPACIO_MIN_GB:-}" ]; then
    [[ "$INV_ESPACIO_MIN_GB" =~ ^[0-9]+$ ]] || morir "INV_ESPACIO_MIN_GB debe ser un entero de GB, no «$INV_ESPACIO_MIN_GB»"
    [ "$INV_ESPACIO_MIN_GB" -le "$minimo" ] || minimo="$INV_ESPACIO_MIN_GB"
  fi
  kb="$(kb_libres_docker)" || morir "no se pudo medir el espacio libre del almacén de Docker: no se construye a ciegas"
  gb=$((kb / 1024 / 1024))
  [ "$gb" -ge "$minimo" ] ||
    morir "solo hay $gb GB libres en el almacén de Docker (mínimo $minimo GB): limpie imágenes viejas, caché de build o volúmenes que ya no use, y repita. Este script no borra nada antes de construir"
  informar "espacio libre en el almacén de Docker: $gb GB (mínimo $minimo GB)"
}

# Verdadero si una línea de `ps -a` ($2) o una imagen ($1 repo:etiqueta, $3 id corto) coinciden: un contenedor la usa.
imagen_en_uso() {
  local ref="$1" id="$2" usadas="$3" linea
  while IFS= read -r linea; do
    case "$linea" in
      "$ref" | "$id"* | "sha256:$id"*) return 0 ;;
    esac
  done <<<"$usadas"
  return 1
}

# Deja de cada repositorio exacto de 008 solo las INV_VERSIONES_A_CONSERVAR últimas (por fecha de creación), más la
# de producción y las que usa un contenedor. Nunca falla: cualquier problema se registra y la limpieza se salta.
limpiar_imagenes_008() {
  local produccion="${INV_TAG_PRODUCCION:-}" listado usadas repo r tag id n
  if ! [[ "$produccion" =~ ^[0-9a-f]{8,40}$ ]]; then
    informar "⚠️  sin INV_TAG_PRODUCCION válido (sha de producción, 8 a 40 hex): NO se limpian imágenes viejas"
    return 0
  fi
  listado="$(docker image ls --format '{{.Repository}}|{{.Tag}}|{{.ID}}|{{.CreatedAt}}')" ||
    { informar "⚠️  no se pudo listar las imágenes: NO se limpian"; return 0; }
  usadas="$(docker ps -a --no-trunc --format '{{.Image}}')" ||
    { informar "⚠️  no se pudo saber qué imágenes usan los contenedores: NO se limpian"; return 0; }
  for repo in "${INV_REPOS_008[@]}"; do
    n=0
    while IFS='|' read -r r tag id _; do
      [ "$r" = "$repo" ] || continue
      { [ -n "$tag" ] && [ "$tag" != "<none>" ]; } || continue
      n=$((n + 1))
      [ "$n" -gt "$INV_VERSIONES_A_CONSERVAR" ] || continue
      case "$tag" in "$produccion"*) continue ;; esac
      if imagen_en_uso "$r:$tag" "$id" "$usadas"; then continue; fi
      if docker image rm "$r:$tag" >&2; then
        informar "imagen vieja borrada: $r:$tag"
      else
        informar "⚠️  no se pudo borrar $r:$tag: se sigue"
      fi
    done < <(printf '%s\n' "$listado" | sort -t'|' -k4,4r)
  done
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
  limpiar_imagenes_008
  printf '%s\n' "$id_app"
}

if [ "${BASH_SOURCE[0]}" = "$0" ]; then
  main "$@"
fi
