#!/usr/bin/env bash
# Corre un script de npm solo si el producto ya tiene base de datos (carpeta `prisma/`).
# Permite que el CI declare desde ya los pasos de la base, antes de que exista.
#
# Uso (desde la carpeta del producto): bash scripts/ci/si-hay-prisma.sh <script-npm>
#
# Con `prisma/`, el script es obligatorio: si falta en package.json o falla, esto falla
# (se fuerza `--if-present=false`: heredado del entorno, npm ignoraría un script ausente).
set -euo pipefail

if (( $# != 1 )) || [[ -z "$1" || "$1" == -* ]]; then
  echo "❌ Uso: si-hay-prisma.sh <script-npm>" >&2
  exit 2
fi
# Desde otra carpeta no habría `prisma/` y se omitiría en falso.
if [[ ! -f package.json ]]; then
  echo "❌ si-hay-prisma: no hay package.json aquí; se corre desde la carpeta del producto." >&2
  exit 2
fi
if [[ ! -d prisma ]]; then
  echo "sin base todavía: se omite $1"
  exit 0
fi
npm run --if-present=false "$1"
