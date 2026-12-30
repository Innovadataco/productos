# AGENTS.md · 010 · VIGÍA SOCIAL

Agente de IA que vigila las redes de un ejecutivo, mide el sentimiento, detecta riesgos, avisa y redacta borradores. Publica solo con la aprobación del ejecutivo. Es un producto para muchos clientes: cada uno se activa con parámetros, sin código.

El producto (contexto, plan, boceto, inventario de funciones y estado) vive en la gestión de 010, que es privada. El plan y el boceto están aprobados (30-12). **Hoy (fase A):** la web con su ruta de salud, el agente que arranca y se apaga (PR 1) y la base mínima con sus roles (PR 2, en construcción): `cliente`, `usuario`, `administrador_idc`, `usuario_cliente`, `auditoria`, `parametro` y `llave_cliente`, la envoltura `conCliente` y los comandos de alta y baja. La web y el agente todavía no usan la base. Sin login y sin conexión a X, Claude, WhatsApp ni Telegram.

## Stack
Next.js 16 y TypeScript estricto, con las versiones exactas y el lockfile de [008] (se copia, no se importa). PostgreSQL 16 con Prisma 5.22.0; la API de Claude llega en la fase C. Un mismo código con dos entradas:
- `web`: Next.js en `src/app/`. Ruta pública `GET /api/salud` → `{estado, version}`, sin caché.
- `agente`: `src/agente/principal.ts`. Arranca, deja registro JSON por línea y con SIGTERM o SIGINT se apaga limpio, con código 0. En esta fase no hace nada más.

Configuración por entorno con valor por omisión documentado en `src/config/entorno.ts` (ADR_004) y ejemplo en `.env.example`: `VIGIA_PUERTO` (5011), `VIGIA_NIVEL_LOG` (`info`) y `APP_VERSION` (`local`). Contenedores con nombre `vs-010-*`.

## Comandos locales
Con Node 22 (`export PATH=/opt/homebrew/opt/node@22/bin:$PATH`), desde esta carpeta:
| Comando | Qué hace |
|---|---|
| `npm ci` | Instala solo desde el lockfile |
| `npm run dev` | Web en `127.0.0.1:${VIGIA_PUERTO:-5011}` |
| `npm run agente` | Arranca el agente; se detiene con Ctrl-C |
| `npm run typecheck` | `next typegen` y `tsc --noEmit` |
| `npm run lint` | ESLint (react-hooks y jsx-a11y, como 008) |
| `npm test` · `npm run test:cobertura` | Vitest; la cobertura exige 80 % en líneas, ramas, funciones y sentencias |
| `npm run build` | Build de producción (`standalone`) |
| `npm run db:up` | Levanta `vs-010-db` (PostgreSQL 16, `127.0.0.1:5440`, tope 384 MiB) y espera a que esté sano |
| `npm run db:down` | Detiene `vs-010-db`; no borra el contenedor ni el volumen |
| `npm run db:preparar` | Prepara la base de desarrollo (`vigia_dev`): roles, dueño, migraciones y privilegios. Va después de `db:up`; no borra nada y se puede repetir |
| `npm run cliente:alta -- --nombre <n> --correo <c> --rol ejecutivo [--administrador-idc]` | Alta de un cliente (ver «Alta y baja») |
| `npm run cliente:baja -- --cliente <id>` | Baja de un cliente: **destruye su llave; no se deshace** |
| `npm run db:generate` | Genera el cliente de Prisma; va antes de `typecheck` y de la integración |
| `npm run test:integracion` | **Borra y recrea** la base de pruebas, la prepara como `db:preparar` y corre `tests/integracion/`. No cambia las claves de los roles. Exige host local y una base `vigia…_test`; lee `DATABASE_URL_TEST` (por omisión, la del compose) |
| `npm run test:candados` | Candado de datos reales, su prueba por mutación y la prueba de `si-hay-prisma.sh` |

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

## Base de datos y aislamiento
La seguridad por fila **protege contra un olvido en el código, no contra una app comprometida**: el cliente activo es la variable `app.cliente_id`, que la propia app fija. Se lee en un solo sitio, `vs010_cliente_actual()`, para poder cambiarlo.

**El cliente activo falla cerrado.** `vs010_cliente_actual()` (`SECURITY DEFINER`) devuelve el cliente fijado solo si está activo y, además, el usuario activo (`app.usuario_id`) existe, está activo y es miembro o administrador de IDC. Si no, es `NULL`: 0 filas y ningún alta. La única exención de usuario es la lista explícita por `session_user`: `vs010_agente`, que es un proceso y no una persona (el cliente tiene que seguir activo). Cualquier otro rol, también uno futuro y también `vs010_migrador` (nada suyo lo necesita), queda sin cliente si no hay usuario.

- **READ COMMITTED (el de `conCliente`):** se evalúa en cada sentencia, así que una baja o una relación retirada ya confirmada corta desde la sentencia siguiente, aun con la transacción abierta.
- **REPEATABLE READ o SERIALIZABLE:** una transacción ya abierta mantiene su foto y **sigue viendo hasta terminar**; la siguiente transacción ya no ve. El código no usa esos niveles; quien los use asume esa ventana, que acotan los plazos de la transacción.
- Lo propio (la fila de `usuario` y las relaciones propias) no depende del cliente activo y sigue visible para un usuario de baja.

| Rol | Para qué | Puede |
|---|---|---|
| Superusuario de arranque (`vigia_dev` en local, `vigia_ci` en el CI) | Crear la base y los roles | Todo. Salta la seguridad por fila: la app, el agente y los comandos nunca se conectan con él |
| `vs010_migrador` | Dueño de la base y de las tablas: migraciones, privilegios, altas y bajas | Lo que sus políticas permiten; con `FORCE` también queda filtrado. En `cliente` y `llave_cliente` solo actualiza las columnas de la baja |
| `vs010_app` | La web | `SELECT` en `cliente` (la fila del cliente activo), `usuario` (la suya) y `usuario_cliente` (las del cliente activo y las propias), **sin `INSERT`: la app no inscribe a nadie**. En el cliente activo: `SELECT` e `INSERT` en `auditoria` y `parametro`, y `SELECT` en `llave_cliente`. `vs010_entrar_cliente()` y `vs010_autor_habilitado()`. Nada en `administrador_idc`; sin `UPDATE` ni `DELETE` en ninguna tabla |
| `vs010_agente` | El agente | `vs010_clientes_activos()`, que devuelve los ids de los clientes activos. En el cliente activo: `INSERT` en `auditoria` (solo sus acciones) y `SELECT` en `parametro` y `llave_cliente`. Nada en `cliente`, `usuario` ni `usuario_cliente` |

- **Regla de los roles:** los tres son `NOSUPERUSER NOBYPASSRLS`, sin `CREATEDB` ni `CREATEROLE` y sin membresías; la app y el agente no son dueños de nada. `tests/integracion/roles.test.ts` lo exige con los roles reales. La lista de roles que saltan la seguridad por fila es cerrada: solo el de arranque (el de respaldo de la fase F se agregará allí, con su motivo).
- Toda tabla nueva lleva `ENABLE` y `FORCE ROW LEVEL SECURITY` y su política en la migración, y su `GRANT` mínimo en `prisma/privilegios.sql` (idempotente; lo corre `vs010_migrador` después de cada `migrate deploy`). Las funciones nuevas no las ejecuta nadie sin un `GRANT`.
- **Una sola puerta:** los datos de un cliente se piden con `conCliente(clienteId, usuarioId, fn)` en la web y con `conClienteDeAgente(clienteId, fn)` en el agente (`src/db/con-cliente.ts`), que abren una transacción y fijan `app.cliente_id` (y, la web, `app.usuario_id`) solo para ella. Si la web usa la del agente, no ve nada: la exención la decide el rol conectado, no la función llamada. Fuera de `src/db/` no se importa `@prisma/client` ni el cliente global, y nadie usa `set_config(..., false)` ni `SET app.`. Lo exigen ESLint y `tests/unit/db/aislamiento.candado.test.ts`.
- **Sin red dentro de `conCliente`:** ninguna llamada de red dentro de la función; la transacción retiene una conexión. El candado solo revisa el propio `con-cliente.ts`; en las funciones que se le pasan lo mira la revisión.
- **Usuario activo:** `app.usuario_id`, leído solo en `vs010_usuario_actual()`, tiene el mismo límite que `app.cliente_id`: la app lo fija, así que protege contra un olvido, no contra una app comprometida. Ver las propias relaciones no permite inscribirse en otro cliente.
- **Lista cerrada de tablas sin `cliente_id`:** `cliente` (es el inquilino; se filtra por su id), `usuario` (una persona puede estar en varios clientes), `administrador_idc` (condición global de IDC) y `_prisma_migrations` (sin ningún permiso para la app ni el agente). `tests/integracion/catalogo.test.ts` la exige, junto con las listas exactas de políticas, de funciones `SECURITY DEFINER`, de permisos, de disparadores (definición completa) y del md5 del cuerpo de las funciones que protegen datos, y exige que no haya más esquema propio que `public`: todo cambio de esos se declara allí. La limpieza de las pruebas falla si hay una tabla que no conoce.
- **`cliente.nombre`** (1 a 120 caracteres): es la identidad del inquilino que el admin necesita antes de que exista cualquier parámetro, y no es un valor operativo de ADR_004. En el repo, solo nombres inventados.

### Auditoría y entrada del administrador de IDC
- `auditoria` es **de solo inserción**: la app y el agente no tienen `UPDATE`, `DELETE` ni `TRUNCATE`, y dos disparadores por sentencia los rechazan también al dueño y al superusuario. El dueño puede quitar el disparador (y el superusuario apagarlo en su sesión): quitarlo solo por una migración revisada. La prueba de catálogo exige que estén presentes y habilitados.
- La hora (`en`) y el id los pone la base. Las acciones son una lista cerrada, y cada rol tiene las suyas (políticas de alta): la app, `CAMBIO_PARAMETRO`; el agente, `LECTURA_EJECUTADA`; `ENTRADA_ADMIN`, `ALTA_CLIENTE`, `ALTA_USUARIO`, `ALTA_ADMIN` y `BAJA_CLIENTE` solo las escriben el migrador y `vs010_entrar_cliente()`. Una nueva va por migración, con su rol. Todavía ningún código escribe `CAMBIO_PARAMETRO` ni `LECTURA_EJECUTADA`. Desde el agente se escribe con `createMany` (no tiene `SELECT`, así que `create` falla).
- La app firma solo con el usuario activo (`app.usuario_id`; sin fijarlo no puede escribir) y el agente, sin actor. `conCliente` fija el usuario en cada transacción. El usuario lo dice la app: el mismo límite que `app.cliente_id`.
- **Entrada a un cliente:** `entrarCliente(cliente, usuario)` (`src/db/entrar-cliente.ts`) llama a `vs010_entrar_cliente()`, que exige que el usuario pedido sea el activo (`entrarCliente` fija `app.usuario_id` en esa misma transacción; sin él o con otro, error sin huella), que el cliente y el usuario estén activos y que el usuario sea miembro o administrador de IDC (a un cliente de baja no entra nadie); si es administrador de IDC deja `ENTRADA_ADMIN` **siempre**, sea o no miembro (por eso además la app no puede inscribir a nadie: las relaciones las crean los comandos). **Dos transacciones, a propósito:** la entrada se confirma en la primera y el trabajo va en `conCliente`, en la segunda; así un `ROLLBACK` no borra la huella. No se llama a la función dentro de `conCliente`. La función no fija el cliente ni obliga a llamarla: la base no obliga. Quien llame a la función dentro de una transacción propia puede borrar la huella con `SAVEPOINT` y `ROLLBACK TO` si no usa `entrarCliente`. **Requisito para el PR 3:** el login entra siempre por `entrarCliente`, antes de `conCliente`.

### Parámetros
- Precedencia (ADR_004): **base > variable de entorno > omisión documentada**. El que manda se valida; si no vale, hay error, no se pasa al siguiente.
- Catálogo cerrado en `src/parametros/catalogo.ts`: `intervalo_lectura_min` (5), `zona_horaria` (`America/Bogota`) y `retencion_texto_horas` (72), con variable `VIGIA_<CLAVE EN MAYÚSCULAS>`. Todavía ningún proceso los usa.
- `parametro` es de solo inserción: cada cambio es una versión nueva con autor y motivo; vale la mayor. La base exige que la versión sea la anterior más uno (o 1), para que nadie bloquee una clave con la versión máxima, que `autor_id` sea el usuario activo y que ese usuario sea miembro del cliente actual o administrador de IDC (`vs010_autor_habilitado()`, `SECURITY DEFINER` porque la app no lee `administrador_idc`). El autor, además, tiene que estar activo. `escribirParametro(tx, cambio)` fija `app.usuario_id` con `cambio.autorId` solo si la transacción no tiene usuario (dentro de `conCliente` ya lo tiene); si tiene otro, la base rechaza el cambio. `leerParametro` y `escribirParametro` se llaman dentro de `conCliente`. Dos cambios simultáneos de la misma clave chocan y uno falla: se reintenta.

### Llaves por cliente
- Cada cliente tiene una llave de datos de 32 bytes, guardada **solo envuelta** con la clave maestra (AES-256-GCM, `src/cifrado/`, adaptado de 008). AAD: `vs010|llave_cliente|<cliente_id>|<versión>` en la llave envuelta y `vs010|dato|<cliente_id>|<versión>|<tabla>|<campo>|<id de fila>` en los datos: un sobre copiado a otro campo, tabla o fila no abre. Todavía ningún código cifra datos.
- La maestra va por entorno: `VIGIA_CLAVE_MAESTRA_ACTIVA=v<n>` y `VIGIA_CLAVE_MAESTRA_V<n>` (32 bytes en base64). No tiene omisión y nunca se escribe en el repo. **Perderla deja ilegibles todos los datos.** Rotar la maestra o las llaves de cliente todavía no tiene comando.
- La baja deja `sobre` en `NULL` en todas las versiones. **No es efectiva del todo hasta que caduquen el WAL y los respaldos**, que conservan la llave envuelta, **ni hasta que `VACUUM` recoja las tuplas muertas**, que siguen en los archivos de la tabla. Ni la llave destruida revive ni la baja se revierte (disparadores).

### Alta y baja
- Se conectan **como `vs010_migrador`** con `VIGIA_URL_MIGRADOR`; con la app o un superusuario se niegan. Cada uno es una sola transacción y queda auditado. Se exige `current_user` y `session_user` iguales a `vs010_migrador`. Los errores propios (argumentos, uuid, configuración) muestran su motivo; ante cualquier otro el comando dice que **no pudo confirmar el cambio**: hay que verificar el estado antes de repetir.
- El nombre del cliente, el correo (hasta 254 caracteres y con exactamente una `@`) y el rol (hasta 40) no admiten caracteres de control, separadores de línea ni controles de dirección del texto (con U+061C), en el comando y en los `CHECK`. Los puntos de código se definen una sola vez, en `src/validacion/texto.ts`.
- **Rol de cliente: lista cerrada** con un solo valor, `ejecutivo` (`src/validacion/rol.ts` y `CHECK`). El administrador de IDC no es un rol de cliente. Otro rol entra por una migración. `tests/integracion/restricciones.test.ts` exige que el código y los `CHECK` coincidan.
- El alta crea el cliente, su llave v1, su primer usuario (sin clave: el login llega en el PR 3), la relación y, si se pide, el administrador de IDC. Si el correo ya existe, falla sin decirlo: hoy no suma un usuario existente a otro cliente.
- La baja exige exactamente 1 cliente activo y destruir todas las llaves vivas (al menos una): con seguridad por fila, una política que falte da 0 filas sin error.
- Los comandos imprimen solo ids. En el repo, solo nombres inventados y correos `.example`.

### Base de desarrollo
```
npm run db:up
npm run db:preparar
```
- **La app usa `vs010_app` y el agente `vs010_agente`** (las URL están en `.env.example`). El superusuario del contenedor **solo prepara**: ni la app ni el agente se conectan nunca con él, porque salta la seguridad por fila.
- `scripts/preparar-base.mjs` es el único script que crea o actualiza los roles, hace a `vs010_migrador` dueño de la base y de `public`, migra como él y aplica `prisma/privilegios.sql`. Lo usan desarrollo, la integración y, en la fase F, producción.
- **Claves:** `VIGIA_CLAVE_MIGRADOR`, `VIGIA_CLAVE_APP` y `VIGIA_CLAVE_AGENTE`. Si faltan, la omisión de desarrollo del script (no es secreto, como la del compose) se usa **solo** con host local **y** `VIGIA_ENTORNO=desarrollo`, la señal que pone `npm run db:preparar`. En cualquier otro caso son obligatorias y distintas de la omisión: si no, el script se niega antes de conectar. `NODE_ENV` no decide. La integración pone la señal por su cuenta (el CI no la define), después de exigir host local y base `vigia…_test`; como los roles son del servidor, **nunca se corre contra un túnel a otro servidor**. No se imprimen ni se escriben, y al servidor llega solo su verificador SCRAM.
- **Servidor desechable:** antes de poner una clave de omisión (y la integración, antes de borrar nada), se pregunta al servidor y se falla cerrado: `session_user` debe ser `vigia_dev` o `vigia_ci` y no puede haber bases fuera de `postgres`, `template0`, `template1` y las que empiezan por `vigia`.
- **Plazos por rol** (los pone la preparación; constantes en el script):

  | Rol | `statement_timeout` | `lock_timeout` | `idle_in_transaction_session_timeout` |
  |---|---|---|---|
  | `vs010_app` | 15 s | 5 s | 30 s |
  | `vs010_agente` | 30 s | 5 s | 60 s |
  | `vs010_migrador` | 5 min | 10 s | 60 s |

  Los plazos por rol **protegen contra descuidos, no contra una app comprometida**: cada rol puede cambiar sus propios parámetros.
  Las URL de ejemplo limitan las conexiones: app 8, agente 3.
- **Los roles son del servidor, no de cada base:** toda base del mismo servidor comparte sus claves. Por eso la integración no las rota; si define una clave propia, úsela igual en `db:preparar` y en la integración.
- **Producción (fase F):** `node scripts/preparar-base.mjs` directamente, **nunca** `npm run db:preparar` (pone la señal de desarrollo), con `VIGIA_URL_PREPARAR`, las tres claves del gestor de secretos y sin `VIGIA_ENTORNO`. El usuario de arranque en producción **no** es `vigia_dev` (ni `vigia_ci`): son los nombres que el script toma por servidor desechable. «Local» se decide por el host de la URL (un túnel o el propio servidor también son `localhost`): por eso hace falta además la señal.

### Pendientes conocidos (PR 3 o fase F)
- Actor operador en altas y bajas: la auditoría no dice qué persona corrió el comando.
- Fuerza mínima de las claves de rol fuera de desarrollo: solo se exige que existan, sean ASCII y no sean la omisión.
- La huella de la entrada depende de usar `entrarCliente` (ver «Auditoría»): `conCliente` deja pasar a un administrador de IDC sin dejarla. Requisito del PR 3.
- No hay comando para dar de baja un usuario ni para retirar una relación; `vs010_migrador` tampoco tiene hoy la política ni el permiso para hacerlo.

## Guardianes del CI
| Check | Workflow | Cubre |
|---|---|---|
| `verificar_base` | `verificar-base-pr.yml` (capa común) | Base `main` y rama `work/vigia-<slug>` |
| `vigia-gate` | `.github/workflows/vigia.yml` | Exige `success` en `candado-datos-reales-010` (candado, su prueba y la de `si-hay-prisma.sh`) y `app-010` (`npm ci`, cliente de Prisma, tipos, lint, pruebas con cobertura, integración y build) |
| `frontera-010-main` | `.github/workflows/vigia-frontera.yml` | Un PR `work/vigia-*` solo toca `010-2026-VIGIA-SOCIAL/`. Corre con `pull_request_target` desde `main` y no ejecuta nada del PR |

- Los dos workflows de 010 los propuso el PR 1 de la fase A; los revisa y fusiona el Líder de Fábrica, que agrega `vigia-gate` y `frontera-010-main` al ruleset «Gate CI - main». Cualquier cambio posterior en `.github/` vuelve a ser del Líder.
- **Base de pruebas en el CI:** `app-010` levanta PostgreSQL 16 (`vigia_test`, puerto 5440) y define `DATABASE_URL` y `DATABASE_URL_TEST`. Ese usuario es superusuario del contenedor y salta la seguridad por fila: solo sirve para preparar la base. Las pruebas de aislamiento se conectan con los roles reales de app y agente y verifican que no son superusuario ni tienen `BYPASSRLS`.
- **Pasos condicionados a la base:** «Cliente de Prisma» (`db:generate`) y «Pruebas de integración (base real)» (`test:integracion`) corren con `scripts/ci/si-hay-prisma.sh`. Sin carpeta `prisma/` se omiten con aviso; con ella, el script de npm debe existir y pasar (se fuerza `--if-present=false`).
- El CI no tiene paso de `migrate` y `.github/` es del Líder, así que `test:integracion` migra y crea los roles por sí mismo. Ya existe la base: la condición de `si-hay-prisma.sh` se puede quitar en un PR del Líder.
- **Candados con prueba por mutación:**
  - `scripts/ci/candado-datos-reales.sh` rechaza extractos, capturas, volcados (`.jsonl`, `.har`), bases, comprimidos, claves y secretos; solo se exceptúan los datos inventados `.ficticio.`. Un `.json` solo pasa en la ruta exacta `010-2026-VIGIA-SOCIAL/package.json`, `010-2026-VIGIA-SOCIAL/package-lock.json` o `010-2026-VIGIA-SOCIAL/tsconfig.json` (lista cerrada en el script; el mismo nombre en una subcarpeta no pasa) o si termina en `.ficticio.json`. `.json5`, `.jsonc`, `.geojson` y las dobles extensiones `.json.*` y `.sql.*` se rechazan, salvo con `.ficticio.`. Un `.sql` solo pasa como `prisma/migrations/<carpeta>/migration.sql` (una sola carpeta) o `prisma/privilegios.sql`, desde la raíz del producto y en minúsculas, o si termina en `.ficticio.sql`. `.txt` y `.xml` solo pasan con `.ficticio.`; `.yml` y `.yaml`, además, en la ruta exacta `010-2026-VIGIA-SOCIAL/docker-compose.yml` (`docker-compose.YML` se bloquea).
  - El mismo candado rechaza, sin excepción `.ficticio.`, toda ruta con caracteres fuera de ASCII imprimible y `áéíóúüñÁÉÍÓÚÜÑ` (espacios de ancho cero o de no separación, letras de ancho completo, emojis). Las tildes van en forma compuesta (NFC).
  - `tests/unit/infra/compose.candado.test.ts` fija nombre, puerto solo en `127.0.0.1:5440`, tope de memoria y volumen propio del compose.
  - `tests/unit/infra/integracion-guardas.candado.test.ts` exige que el script de integración se niegue, antes de conectar, si la base no es local y de pruebas de 010.
  - `tests/unit/infra/preparar-base.candado.test.ts` exige que la preparación se niegue antes de conectar (base `_test`, de otro producto o con parámetros; claves ausentes sin la señal de desarrollo o fuera de local) y que no muestre claves. `tests/integracion/desarrollo.test.ts` exige que preparar la integración no deje sin entrar a la base de desarrollo; usa bases propias (`vigia_dev_comprobacion`, `vigia_comprobacion_test`), así que corre igual en el CI.
  - `tests/unit/infra/puertos.candado.test.ts` impide quemar el puerto o dejar uno reservado como omisión, y fija la lista exacta de reservados. La protección es de la omisión, en la prueba, no en ejecución: un `VIGIA_PUERTO` explícito manda, aunque sea un puerto reservado.
- **Prueba del proceso real:** `tests/unit/agente/proceso.test.ts` lanza el agente y exige el apagado limpio (código 0).

## Prohibido
- Datos reales, nombres de clientes, cuentas de redes, secretos, negocio o legal: **este repo es público**. Pruebas y ejemplos, solo con datos inventados (`@cuenta_ejemplo`, dominios `.example`).
- La configuración de un cliente en el repo, aunque parezca inofensiva.
- Subir sin pasar antes el cruce de coincidencias sobre todas las líneas agregadas del PR.
- Tocar archivos fuera de esta carpeta. Se piden a la Fábrica, que los lleva al Líder.
- Cambios a mano en la base de producción.

---
> v0.11 · 2026-12-30 · Desarrollo Vigía · PR 3a, tareas 1 y 2: rol en lista cerrada; forma de nombre, correo y rol en la base; el cliente activo exige cliente y usuario activos con relación
> v0.10 · 2026-12-30 · Desarrollo Vigía · PR 2: la entrada es solo del usuario activo; nombre, rol y correo sin controles de dirección; el autor es del cliente o administrador; límites anotados
> v0.9 · 2026-12-30 · Desarrollo Vigía · PR 2, cierres de la revisión: la app no inscribe y el administrador deja huella siempre; autor y versión de parámetros; catálogo completo; servidor desechable; plazos por rol; AAD por tabla, campo y fila
> v0.8 · 2026-12-30 · Desarrollo Vigía · PR 2, S1c: la omisión de claves exige `VIGIA_ENTORNO=desarrollo`; cada rol audita solo lo suyo y a un cliente de baja no se entra
> v0.7 · 2026-12-30 · Desarrollo Vigía · PR 2, S4, S5 y S6: auditoría y entrada del administrador, parámetros, llaves por cliente y comandos de alta y baja
> v0.6 · 2026-12-30 · Desarrollo Vigía · PR 2, S1b: un solo script prepara las bases, claves por entorno sin rotación y base de desarrollo con roles
> v0.5 · 2026-12-30 · Desarrollo Vigía · PR 2, S2 y S3: usuarios y relación con clientes, envoltura `conCliente`, aislamiento y catálogo probados
> v0.4 · 2026-12-30 · Desarrollo Vigía · PR 2, S0 y S1: base local, roles, integración y comandos nuevos
> v0.3 · 2026-12-30 · Desarrollo Vigía · puerto 5011 (protegido en la omisión), candado de .json/.sql/.yml/.txt/.xml y de caracteres en nombres, base de pruebas en el CI y pendientes del PR 2
> v0.2 · 2026-12-30 · Desarrollo Vigía · fase A, PR 1: stack fijado, comandos locales y guardianes del CI
> v0.1 · 2026-12-29 · Fábrica Vigía · creación (paso 4 del manual 02), sin código
