# AGENTS.md · 010 · VIGÍA SOCIAL

Agente de IA que vigila las redes de un ejecutivo, mide el sentimiento, detecta riesgos, avisa y redacta borradores. Publica solo con la aprobación del ejecutivo. Es un producto para muchos clientes: cada uno se activa con parámetros, sin código.

El producto (contexto, plan, boceto, inventario de funciones y estado) vive en la gestión de 010, que es privada. El plan y el boceto están aprobados (30-12). **Hoy hay esqueleto (fase A, PR 1):** la web con su ruta de salud y el agente que arranca y se apaga. Sin base, sin login y sin conexión a X, Claude, WhatsApp ni Telegram.

## Stack
Next.js 16 y TypeScript estricto, con las versiones exactas y el lockfile de [008] (se copia, no se importa). PostgreSQL 16 con Prisma llega en el PR 2; la API de Claude, en la fase C. Un mismo código con dos entradas:
- `web`: Next.js en `src/app/`. Ruta pública `GET /api/salud` → `{estado, version}`, sin caché.
- `agente`: `src/agente/principal.ts`. Arranca, deja registro JSON por línea y con SIGTERM o SIGINT se apaga limpio, con código 0. En esta fase no hace nada más.

Configuración por entorno con valor por omisión documentado en `src/config/entorno.ts` (ADR_004) y ejemplo en `.env.example`: `VIGIA_PUERTO` (5010), `VIGIA_NIVEL_LOG` (`info`) y `APP_VERSION` (`local`). Contenedores con nombre `vs-010-*`.

## Comandos locales
Con Node 22 (`export PATH=/opt/homebrew/opt/node@22/bin:$PATH`), desde esta carpeta:
| Comando | Qué hace |
|---|---|
| `npm ci` | Instala solo desde el lockfile |
| `npm run dev` | Web en `127.0.0.1:${VIGIA_PUERTO:-5010}` |
| `npm run agente` | Arranca el agente; se detiene con Ctrl-C |
| `npm run typecheck` | `next typegen` y `tsc --noEmit` |
| `npm run lint` | ESLint (react-hooks y jsx-a11y, como 008) |
| `npm test` · `npm run test:cobertura` | Vitest; la cobertura exige 80 % en líneas, ramas, funciones y sentencias |
| `npm run build` | Build de producción (`standalone`) |
| `npm run test:candados` | Candado de datos reales y su prueba por mutación |

Antes de pedir revisión se corren todos, como en el CI.

## Cómo se trabaja: ECC tal cual
- Metodología: manual 02 de ODIN (`manuales-operativos/02-metodologia-desarrollo/`) y su ficha `roles/fabrica-ecc.md`.
- Cada frente arranca por su orquestador: `planner` → prueba que falla primero → implementación → `code-reviewer` y `security-reviewer` → `e2e-runner` si hay pantalla → `verification-loop`. Ningún agente genérico construye, prueba ni revisa.
- Cada PR lleva «ECC usado», con lo que de verdad corrió, y la línea «Funcionalidades: fila X creada/actualizada».
- Rama `work/vigia-<slug>` desde `origin/main`, en worktree propio. Base del PR: `main`.
- Staging solo de rutas de `010-2026-VIGIA-SOCIAL/`. Nunca `git add -A` ni `git add .`.

## Reglas duras del código
1. **El agente no puede publicar.** Solo pide permisos de lectura a cada red. Publicar será otro componente, con otra llave y una aprobación registrada.
2. **Aislamiento por cliente.** Toda tabla con datos de cliente lleva `cliente_id` y seguridad por fila forzada en PostgreSQL. La app y el agente usan un rol que no puede saltarla. Hay una prueba con dos clientes ficticios que falla si uno lee al otro.
3. **Nada quemado.** Precedencia: configuración en la base, luego variable de entorno, luego valor por omisión documentado. Un valor operativo que solo se cambia editando código no pasa la revisión.
4. **El texto de terceros es dato, nunca instrucción.** El modelo que lo lee no recibe herramientas y su salida se valida contra un esquema cerrado.
5. **Se etiqueta el contenido, no a la persona.** Sin fichas de personas y sin inferir afiliación política, salud, religión, origen u orientación.
6. **Retención corta** del texto de terceros, y borrado cuando el original se borra en la red.
7. **Gasto con corte.** Toda llamada con costo pasa antes por el contador del cliente; si no hay saldo, no sale.
8. **Llaves cifradas en la base** y fuera de registros, errores y textos que vea el modelo.

## Guardianes del CI
| Check | Workflow | Cubre |
|---|---|---|
| `verificar_base` | `verificar-base-pr.yml` (capa común) | Base `main` y rama `work/vigia-<slug>` |
| `vigia-gate` | `.github/workflows/vigia.yml` | Exige `success` en `candado-datos-reales-010` y `app-010` (`npm ci`, tipos, lint, pruebas con cobertura y build) |
| `frontera-010-main` | `.github/workflows/vigia-frontera.yml` | Un PR `work/vigia-*` solo toca `010-2026-VIGIA-SOCIAL/`. Corre con `pull_request_target` desde `main` y no ejecuta nada del PR |

- Los dos workflows de 010 los propuso el PR 1 de la fase A; los revisa y fusiona el Líder de Fábrica, que agrega `vigia-gate` y `frontera-010-main` al ruleset «Gate CI - main». Cualquier cambio posterior en `.github/` vuelve a ser del Líder.
- **Candados con prueba por mutación:**
  - `scripts/ci/candado-datos-reales.sh` rechaza extractos, capturas, volcados (`.jsonl`, `.har`), bases, comprimidos, claves y secretos; solo se exceptúan los datos inventados `.ficticio.`.
  - `tests/unit/infra/puertos.candado.test.ts` impide quemar el puerto o usar uno reservado.
- **Prueba del proceso real:** `tests/unit/agente/proceso.test.ts` lanza el agente y exige el apagado limpio (código 0).

## Prohibido
- Datos reales, nombres de clientes, cuentas de redes, secretos, negocio o legal: **este repo es público**. Pruebas y ejemplos, solo con datos inventados (`@cuenta_ejemplo`, dominios `.example`).
- La configuración de un cliente en el repo, aunque parezca inofensiva.
- Subir sin pasar antes el cruce de coincidencias sobre todas las líneas agregadas del PR.
- Tocar archivos fuera de esta carpeta. Se piden a la Fábrica, que los lleva al Líder.
- Cambios a mano en la base de producción.

---
> v0.2 · 2026-12-30 · Desarrollo Vigía · fase A, PR 1: stack fijado, comandos locales y guardianes del CI
> v0.1 · 2026-12-29 · Fábrica Vigía · creación (paso 4 del manual 02), sin código
