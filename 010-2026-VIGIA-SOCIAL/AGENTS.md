# AGENTS.md · 010 · VIGÍA SOCIAL

Agente de IA que vigila las redes de un ejecutivo, mide el sentimiento, detecta riesgos, avisa y redacta borradores. Publica solo con la aprobación del ejecutivo. Es un producto para muchos clientes: cada uno se activa con parámetros, sin código.

El producto (contexto, plan, boceto, inventario de funciones y estado) vive en la gestión de 010, que es privada. El plan y el boceto están aprobados (30-12). **Hoy (fase A):** la web con su ruta de salud, el agente que arranca y se apaga (PR 1), la base mínima con sus cuatro roles, `cliente`, `usuario`, `administrador_idc`, `usuario_cliente`, `auditoria`, `parametro` y `llave_cliente`, los comandos de alta y baja, la sesión con su camino único a los datos (`conSesion`), las funciones de entrada con llaves de acceso y los comandos de cuenta (ver «Llaves de acceso»). La web y el agente no arrancan sin su base. Las pantallas de entrada ya llaman a esas funciones por las rutas de `src/app/api/acceso/`. El agente ya tiene la conexión con X para leer y renovar, hay comandos para la cuenta conectada y su baja, y la web tiene las rutas para conectarla (`src/app/api/x/`), pero todavía no hay pantalla; sin Claude, WhatsApp ni Telegram.

## Stack
Next.js 16 y TypeScript estricto, con las versiones exactas y el lockfile de [008] (se copia, no se importa). PostgreSQL 16 con Prisma 5.22.0; la API de Claude llega en la fase C. Un mismo código con dos entradas:
- `web`: Next.js en `src/app/`. Ruta pública `GET /api/salud` → `{estado, version}`, sin caché.
- `agente`: `src/agente/principal.ts`. Arranca, deja registro JSON por línea y con SIGTERM o SIGINT se apaga limpio, con código 0. Corre los ciclos de borrar, leer, clasificar, conexiones, avisar, enviar y confirmar (ver «Los ciclos del agente»).

Configuración por entorno con valor por omisión documentado en `src/config/entorno.ts` (ADR_004) y ejemplo en `.env.example`: `VIGIA_PUERTO` (5011), `VIGIA_NIVEL_LOG` (`info`), `APP_VERSION` (`local`), la duración de la sesión (`VIGIA_SESION_VIDA_MIN` y `VIGIA_SESION_INACTIVIDAD_MIN`, ver «Sesión»), `VIGIA_RP_ID` y `VIGIA_ORIGEN`, que no tienen omisión (ver «Llaves de acceso»), las llaves de la app de X (`VIGIA_X_ID_CLIENTE` y `VIGIA_X_SECRETO_CLIENTE`, sin omisión; ver «Conexión con X»), y para conectar, en la web también, la clave maestra y `VIGIA_CICLO_X_DIA`. Contenedores con nombre `vs-010-*`.

## Comandos locales
Con Node 22 (`export PATH=/opt/homebrew/opt/node@22/bin:$PATH`), desde esta carpeta:
| Comando | Qué hace |
|---|---|
| `npm ci` | Instala solo desde el lockfile |
| `npm run dev` | Web en `127.0.0.1:${VIGIA_PUERTO:-5011}`. Necesita su base (`DATABASE_URL` con `vs010_app`); sin base, `VIGIA_VITRINA=1 npm run dev` (ver «Arranque y rol») |
| `npm run agente` | Arranca el agente; se detiene con Ctrl-C. Necesita su base |
| `npm run typecheck` | `next typegen` y `tsc --noEmit` |
| `npm run lint` | ESLint (react-hooks y jsx-a11y, como 008) |
| `npm test` · `npm run test:cobertura` | Vitest; la cobertura exige 80 % en líneas, ramas, funciones y sentencias. Las pruebas de unidad corren en Node: un archivo que necesite DOM declara jsdom con `// @vitest-environment jsdom` |
| `npm run build` | Build de producción (`standalone`). Es el que se despliega: fuerza la vitrina apagada y comprueba que el build no la trae |
| `npm run build:vitrina` | Build de la vitrina en `.next-vitrina`, para mirar pantallas. Nunca se despliega |
| `npm run test:e2e` | Pruebas de navegador (Playwright, 375 px), contra `http://localhost:<puerto>`. Con base; sin base, `VIGIA_VITRINA=1 npm run test:e2e` |
| `npm run test:e2e:conectada` | Recorrido de navegador contra la versión compilada y una base real, en el puerto 5012. Exige `VIGIA_URL_RECORRIDO`: la URL del superusuario de arranque, con host local, usuario y puerto explícitos y la base `vigia_entrada_test` (solo admite `schema=public`); no tiene omisión. Antes van `DATABASE_URL_TEST="$VIGIA_URL_RECORRIDO" node scripts/integracion.mjs --solo-preparar` (**borra y recrea** la base que diga la variable: la preparación admite cualquier `vigia…_test`, así que revise antes el nombre) y `npm run build` |
| `npm run db:up` | Levanta `vs-010-db` (PostgreSQL 16, `127.0.0.1:5440`, tope 384 MiB) y espera a que esté sano |
| `npm run db:down` | Detiene `vs-010-db`; no borra el contenedor ni el volumen |
| `npm run db:preparar` | Prepara la base de desarrollo (`vigia_dev`): roles, dueño, migraciones y privilegios. Va después de `db:up`; no borra datos y se puede repetir |
| `npm run cliente:alta -- --nombre <n> --correo <c> --rol ejecutivo [--administrador-idc]` | Alta de un cliente (ver «Alta y baja») |
| `npm run cliente:baja -- --cliente <id> [--aunque-x-no-responda]` | Baja de un cliente: **destruye su llave; no se deshace**. Con X conectada, corta la conexión y espera su retiro hasta 3 min (ver «Baja» en «Conexión con X») |
| `npm run clave:comprobar [-- --version v<n>]` | Guarda la comprobación de la clave maestra donde ya hay llaves, o dice si la cargada es la buena (ver «Llaves por cliente») |
| `npm run x:duena -- --cliente <id> --usuario <usuario de X>` | Marca la cuenta conectada como la dueña de la app (tarifa propia). El usuario tiene que coincidir |
| `npm run x:cambiar-cuenta -- --cliente <id> [--confirmar <id>]` | Borra lo leído, retira la conexión, quita la cuenta fija y cierra el pico de alerta. Sin `--confirmar`, solo muestra qué borraría |
| `npm run x:borrar-lo-leido -- --cliente <id> [--confirmar <id>]` | Borra lo leído y su análisis, sin tocar la conexión. Se niega con una cuenta conectada o a medias. Sin `--confirmar`, solo muestra qué borraría |
| `npm run aviso:cargar -- --cliente <id> --correo <c> --operador <c>` | Carga el número de una persona; se pide aparte y queda por aceptar (ver «Avisos») |
| `npm run cuenta:alta-admin -- --correo <c> [--operador <c>]` | Crea un administrador de IDC o asciende a un usuario activo (ver «Comandos de cuenta») |
| `npm run cuenta:acceso -- --correo <c> --operador <c>` | Crea el enlace para que esa persona registre su equipo |
| `npm run cuenta:llaves -- --correo <c> --operador <c>` | Lista las llaves de una cuenta (solo lee) |
| `npm run cuenta:revocar-llaves -- --correo <c> --operador <c> (--llave <id> \| --todas)` | Revoca una llave o todas (ver «Comandos de cuenta») |
| `npm run cuenta:baja -- --correo <c> --operador <c>` | Da de baja una cuenta: **no tiene vuelta atrás** |
| `npm run cuenta:purgar -- --operador <c>` | Borra en tandas los datos vencidos de la entrada |
| `npm run db:generate` | Genera el cliente de Prisma; va antes de `typecheck` y de la integración |
| `npm run test:integracion` | **Borra y recrea** la base de pruebas, la prepara como `db:preparar` y corre `tests/integracion/`. No cambia las claves de los roles. Compila la web, así que escribe `.next`. Exige host local y una base `vigia…_test`; lee `DATABASE_URL_TEST` (por omisión, la del compose) |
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
- **Política de contenido:** la pone `src/proxy.ts` en todas las páginas y en `/api`, con un nonce nuevo por pedido; no la llevan `/_next/static` ni las redirecciones que Next hace solo; el texto está en `src/seguridad/politica-de-contenido.ts` y solo en `next dev` admite `unsafe-eval` en guiones y `unsafe-inline` en estilos, que Next exige ahí. Una página que se pinte con guiones tiene que ser dinámica: una estática no recibe el nonce. Sin estilos ni guiones en línea propios.

## Base de datos y aislamiento
La web no le dice a la base quién es ni de qué cliente: le presenta **un pase de lectura** (`app.sesion`, 0059), y usuario y cliente salen de la fila de esa sesión, en `vs010_usuario_actual()` y `vs010_cliente_actual()`. El agente, que no tiene sesión, sigue fijando `app.cliente_id` y `app.usuario_id`, y la base le cree. Qué cierra el pase y qué no, en «Límites conocidos».

**El cliente activo falla cerrado.** La única exención de sesión es la lista explícita por `session_user`: `vs010_agente`, que es un proceso y no una persona; a él se le da el cliente que fija si está activo. Cualquier otro rol, también uno futuro y también `vs010_migrador` (nada suyo lo necesita; los comandos no cambian), necesita sesión:

- **Sin pase:** usuario y cliente nulos, antes de cualquier otra comprobación. 0 filas y ningún alta.
- **Pase que no es de una sesión en uso** (mal escrito, inventado, cerrada, vencida, inactiva o de una persona de baja): error con código propio, `VS001`, que la web traduce a «sin sesión». Callar daría 0 filas y parecería que no hay datos.
- **Sesión en uso con un cliente que ya no le toca** (de baja, o sin ser miembro ni administrador de IDC): usuario sí, cliente nulo.

El pase es `sha256("vs010|pase|" || huella)`: no es el token ni la huella, y no sirve donde se pide la huella (validar, mirar, elegir cliente, listar clientes, cerrar). La web lo calcula en `src/sesion/token.ts` y la base busca la sesión por un índice sobre ese mismo cálculo (`sesion_pase_key`). Lo resuelve una sola función interna, `vs010_sesion_del_pase()`, que nadie ejecuta.

- **READ COMMITTED (el de `conCliente`):** la sesión, la baja y la relación se miran en cada sentencia, así que un cambio ya confirmado corta desde la sentencia siguiente, aun con la transacción abierta.
- **REPEATABLE READ o SERIALIZABLE:** con un pase, la base lo rechaza. El agente, que no lleva pase, mantendría su foto y seguiría viendo y escribiendo hasta terminar; el código no usa esos niveles.
- Lo propio (la fila de `usuario` y las relaciones propias) no depende del cliente activo, y **solo es visible si el usuario está activo**: un usuario de baja no lee ni lo propio.

| Rol | Para qué | Puede |
|---|---|---|
| Superusuario de arranque (`vigia_dev` en local, `vigia_ci` en el CI) | Crear la base y los roles | Todo. Salta la seguridad por fila: la app, el agente, la sesión y los comandos nunca se conectan con él |
| `vs010_migrador` | Dueño de la base y de las tablas: migraciones, privilegios, altas, bajas y funciones de sesión | Lo que sus políticas permiten; con `FORCE` también queda filtrado. En `cliente` y `llave_cliente` solo actualiza las columnas de la baja, y en `usuario`, solo `estado` |
| `vs010_app` | La web | Lee el gasto de X (ver «Gasto de X») y el resultado del análisis (ver «Análisis de menciones»). **Lee solo las columnas que usa, y unas pocas de lo propio que nadie pide**; la lista cerrada, tabla por tabla, está en `tests/integracion/web-lee-lo-justo.test.ts`. Nada en `cliente` (la lista para elegir sale de `vs010_sesion_clientes()`) ni en `auditoria`. De `usuario` (la suya, si está activa), `id` y `estado`, **sin el correo**; de `usuario_cliente` (las del cliente activo y las propias), los dos ids, **sin `INSERT`: la app no inscribe a nadie**. Esas dos no las lee ningún archivo: las miran las políticas. De `parametro`, sin autor, motivo ni fecha, y **no los escribe** (0057). De `publicacion`, **ni el texto cifrado ni los ids de X**. `vs010_sesion_validar()`, `vs010_sesion_mirar()`, `vs010_sesion_fijar_cliente()`, `vs010_sesion_cerrar()` y `vs010_sesion_clientes()`. **No abre sesiones:** no tiene `EXECUTE` de `vs010_sesion_abrir` ni nada sobre `sesion` ni `auditoria_cuenta`. Nada en `administrador_idc`; `UPDATE` solo de algunas columnas de `x_autorizacion` (la conexión con X) y del horario de `aviso_destino`; `DELETE` solo en `x_intento`. Avisos, ver la tabla de permisos en «Avisos» |
| `vs010_agente` | El agente | Lleva el gasto de X y el estado de su lectura (ver «Gasto de X»), y la cola de análisis (ver «Análisis de menciones»). `vs010_clientes_activos()`, que devuelve los ids de los clientes activos. En el cliente activo: `SELECT` en `parametro` y `llave_cliente`. Las funciones de avisos (ver «Avisos»), sin ninguna de sus tablas; `vs010_aviso_purgar()` es la única de avisos sin cliente activo. Nada en `cliente`, `usuario`, `usuario_cliente`, `sesion`, `auditoria` ni `auditoria_cuenta` |
| `vs010_ingreso` | Registrar el equipo y entrar (`VIGIA_URL_INGRESO`) | `USAGE` en `public` y `EXECUTE` de `vs010_enlace_mirar()`, `vs010_registro_completar()`, `vs010_llave_leer()`, `vs010_entrada_completar()`, `vs010_intento_anotar()` y `vs010_cuenta_purgar()`. Ninguna tabla ni otra función |

- **Las conexiones de la web y del ingreso no reutilizan sentencias preparadas:** `LIMITES_DE_CONEXION` (`src/db/prisma.ts`) les pone `pgbouncer=true`, y manda sobre la URL. No usamos PgBouncer: es para que ninguna sentencia preparada pase de una persona a otra en una conexión reutilizada. Sin él, un SQL metido reemplaza las que quedaron: por la web ve el pase y la huella de quien use después la conexión; por el ingreso le abre la sesión con un token ajeno o le deja una llave ajena en la cuenta (`tests/integracion/conexion-reutilizada.test.ts` y `conexion-reutilizada-ingreso.test.ts`). Con él, sigue sin cubrirse quien mete SQL por la conexión de ingreso y trae la credencial de una llave o un enlace de registro vivo, y el proceso web tomado.
- **El pase también depende de que ningún rol de servicio pueda crear tablas temporales:** con una, un SQL metido taparía `cliente` o `aviso_solicitud` en esa conexión y vería el pase de quien la use después. Lo exige «no crea tablas, ni temporales» (`tests/integracion/roles.test.ts`).
- El agente queda sin ese parámetro: no atiende a personas ni maneja sesiones, y un SQL metido en él ya alcanza a todos los clientes activos. Lo que sí podría es hacer durar el cambio hasta que se reinicie, por ejemplo callando avisos.
- **Lo que un SQL metido todavía puede hacerle a quien use después la conexión:** frenarlo (plazos, nivel de aislamiento) y hacer que los errores anoten los parámetros (`log_parameter_max_length_on_error`), con lo que un pase o una huella podrían quedar en el registro del servidor. Desde la base no los lee.
- **Sin probar:** un SQL metido podría dejar una transacción abierta en la conexión, y lo siguiente, un «salir» por ejemplo, quedar sin confirmar. No daría acceso a nada ajeno.
- **Regla de los roles:** los cuatro son `NOSUPERUSER NOBYPASSRLS`, sin `CREATEDB` ni `CREATEROLE` y sin membresías; solo `vs010_migrador` es dueño de objetos. `tests/integracion/roles.test.ts` lo exige con los roles reales. La lista de roles que saltan la seguridad por fila es cerrada: solo el de arranque (el de respaldo de la fase F se agregará allí, con su motivo).
- Toda tabla nueva lleva `ENABLE` y `FORCE ROW LEVEL SECURITY` y su política en la migración, y su `GRANT` mínimo en `prisma/privilegios.sql` (idempotente; lo corre `vs010_migrador` después de cada `migrate deploy`). Las funciones nuevas no las ejecuta nadie sin un `GRANT`.
- **Una sola puerta:** los datos de un cliente se piden con `conCliente(clienteId, usuarioId, pase, fn)` (`src/db/con-cliente.ts`), que abre una transacción y fija `app.cliente_id`, `app.usuario_id` y `app.sesion` solo para ella. Para la web decide el pase; las otras dos se siguen fijando porque `esTransaccionDe` usa una (`app.cliente_id`) y la web nueva necesita las dos contra la base anterior, en el despliegue y en una reversa. En la web **solo se llega por `conSesion`** (ver «Sesión»); el agente usa `conClienteDeAgente(clienteId, fn)`, que no fija usuario ni pase. Si la web usa la del agente, no ve nada: la exención la decide el rol conectado, no la función llamada. Fuera de `src/db/` no se importa `@prisma/client` ni el cliente global (`src/db/prisma.ts`), y nadie usa `set_config(..., false)` ni `SET app.`. Lo exigen ESLint, `tests/unit/db/aislamiento.candado.test.ts` y el candado de camino único.
- **Sin red dentro de `conCliente`:** ninguna llamada de red dentro de la función; la transacción retiene una conexión. El candado solo revisa el propio `con-cliente.ts`; en las funciones que se le pasan lo mira la revisión.
- **Lista cerrada de tablas sin `cliente_id`:** `cliente` (es el inquilino; se filtra por su id), `usuario` (una persona puede estar en varios clientes), `administrador_idc` (condición global de IDC), `sesion` y `auditoria_cuenta` (son de la persona, no de un cliente; `sesion.cliente_activo` puede estar vacío), `llave_acceso`, `enlace_acceso`, `reto_gastado` e `intento_acceso` (de la entrada; ver «Llaves de acceso»), `aviso_tope` (huella de un número para sus topes; ver «Avisos»), `aviso_candado` (una sola fila, sin datos; ver «Avisos») y `_prisma_migrations` (sin ningún permiso para la app ni el agente). `tests/integracion/catalogo.test.ts` la exige, junto con las listas exactas de políticas, de funciones `SECURITY DEFINER`, de permisos, de disparadores (definición completa) y del md5 del cuerpo de las funciones que protegen datos, y exige que no haya más esquema propio que `public`: todo cambio de esos se declara allí. La limpieza de las pruebas falla si hay una tabla que no conoce.
- **`cliente.nombre`** (1 a 120 caracteres): es la identidad del inquilino que el admin necesita antes de que exista cualquier parámetro, y no es un valor operativo de ADR_004. En el repo, solo nombres inventados.

### Usuario y correo
- `usuario` no tiene clave: la columna `clave_hash` se quitó (migración 0011). Entrar es sesión (abajo).
- **La 0011 se niega si ya hay correos fuera de la forma nueva** y dice cuántos, sin mostrarlos. Se corrigen como superusuario (`vs010_migrador` no puede cambiarlos y tocaría 0 filas sin error), se marca con `prisma migrate resolve --rolled-back 0011_usuario_correo_ascii` (con `DATABASE_URL` de `vs010_migrador`) y se repite.
- **El correo es solo ASCII imprimible**, sin espacios en medio, con exactamente una `@` y hasta 254 caracteres. Lo normaliza una sola función, `normalizarCorreo` (`src/validacion/correo.ts`): quita solo los espacios ASCII de los extremos, exige la forma **antes** de pasar a minúsculas (en JavaScript, el signo Kelvin en minúscula se vuelve una «k» normal) y luego baja a minúsculas. El CHECK `usuario_correo_forma` repite la misma expresión con `COLLATE "C"`, y `tests/integracion/restricciones.test.ts` exige que coincidan.

### Auditoría y entrada del administrador de IDC
- `auditoria` es **de solo inserción**, y **la web y el agente no la leen ni la escriben**: una web comprometida no inserta registros a su gusto, pero **sí puede provocarlos**, sin tope, con las funciones y tablas que usa (límites, abajo). Dos disparadores por sentencia rechazan `UPDATE`, `DELETE` y `TRUNCATE` también al dueño y al superusuario. El dueño puede quitar el disparador (y el superusuario apagarlo en su sesión): quitarlo solo por una migración revisada. La prueba de catálogo exige que estén presentes y habilitados.
- La hora (`en`) y el id los pone la base. Las acciones son una lista cerrada. `ENTRADA_ADMIN`, `ALTA_CLIENTE`, `ALTA_USUARIO`, `ALTA_ADMIN` y `BAJA_CLIENTE` las escriben el migrador y `vs010_sesion_fijar_cliente()`. Una nueva va por migración. Las políticas de alta de la app (`CAMBIO_PARAMETRO`, con su usuario) y del agente (`LECTURA_EJECUTADA`, sin actor) siguen en la base sin permiso que las use: son la segunda barrera si alguien se lo devuelve, y así se prueban. Ningún código escribe esas dos acciones.
- `auditoria_cuenta` (de la sesión) también es de solo inserción, con sus dos disparadores. Sus acciones son las de la sesión (`SESION_ABIERTA`, `SESION_CERRADA` y `SESIONES_CERRADAS_POR_BAJA`), las de avisos (`AVISO_CARGADO`, `AVISOS_ENCENDIDOS`, `AVISO_NUMERO_CAMBIADO`, `AVISO_CONFIRMADO` y `AVISOS_APAGADOS`) y las de la cuenta (`ALTA_ADMIN`, `ENLACE_CREADO`, `ENLACE_CERRADO_POR_ADMIN`, `LLAVE_REGISTRADA`, `LLAVES_REVOCADAS`, `USUARIO_BAJA`, `PURGA`, `SESIONES_CERRADAS_POR_REVOCACION` y `SESIONES_CERRADAS_POR_ADMIN`), con `actor_id`, `llave_id` y `enlace_id` cuando aplican; `sesion_id` no tiene llave foránea, para que una purga no toque la auditoría.
- Lo que anotan las funciones y los disparadores por un cambio de la web va firmado con el usuario de su sesión (el del pase), **salvo lo vencido de X** (`sin_respuesta` y `canje_incierto`), que va sin persona aunque lo mueva una petición. Lo del agente va sin persona, salvo `AVISO_CONFIRMADO`, que lleva a quien escribió el código. Lo que corta un comando queda sin persona.
- **Límites ante una web comprometida:** puede repetir `AVISOS_APAGADOS`, los cambios de horario, las conexiones de X y, si la sesión es de un administrador de IDC, `ENTRADA_ADMIN`, hasta llenar la auditoría; cortar, con un motivo de vencimiento, una conexión de X del cliente activo que aún no esté confirmada, y entonces la línea queda sin persona (firmarla pide una migración); y confirmar, sin que la persona pulse nada, la conexión que ella empezó y el agente ya identificó: el `X_CONECTADA` queda a su nombre. Y no todo deja línea: fijar la cuenta de X, borrar un intento de conexión o pedir un código no se anotan en `auditoria`.
- **ENTRADA_ADMIN** lo deja `vs010_sesion_fijar_cliente()` **cada vez que un administrador de IDC elige un cliente**, sea o no miembro, en la misma transacción que la rotación de la huella: si se deshace una, se deshace la otra. Ya no hay un camino aparte (`vs010_entrar_cliente()` y `entrarCliente` se retiran).

## Sesión
- **La base guarda solo la huella** del token (SHA-256, `sesion.huella`, única). El token lo tiene quien entró y no existe en la base: quien lea la tabla no puede presentar una sesión. Un token con mala forma no llega a la base.
- **Topes en la base**, no solo en el código: la vida no pasa de 8 horas (`vence_en - creada_en`) y la inactividad va de 1 a 30 minutos. Por entorno, `VIGIA_SESION_VIDA_MIN` (480) y `VIGIA_SESION_INACTIVIDAD_MIN` (30) **solo se pueden acortar**, y la inactividad no puede ser mayor que la vida: sin fijarla, es la menor entre 30 y la vida (`leerDuracionDeSesion`). La web las valida al arrancar (un valor malo no la deja arrancar) y las aplica al abrir cada sesión.
- **Una sesión no se alarga ni se reabre:** el disparador `sesion_sin_alargar` impide cambiar `id`, `usuario_id`, `creada_en`, `vence_en` e `inactividad_min`, volver a poner `cerrada_en` en nulo y retroceder `ultimo_uso`.
- **Viva** solo la dice `vs010_sesion_viva()`, la única definición y sin candado: sin cerrar, sin vencer, dentro de la inactividad y con usuario activo. Usa la hora del reloj al momento (`clock_timestamp()`). `vs010_sesion_tomar()`, que usan cerrar y elegir cliente, primero bloquea la fila y **después** la consulta, para ver lo que confirmó quien la tenía.
- `vs010_sesion_validar(huella)` (rol de la app) devuelve una fila con `motivo` nulo si la sesión está viva; una fila con `motivo = 'inactividad'` si solo pasó la inactividad (no la renueva); y 0 filas en cualquier otro caso, sin motivo: baja, revocada, vencida, cerrada o inventada dan lo mismo. No bloquea la sesión, y escribe `ultimo_uso` como mucho una vez por minuto (con inactividad corta, la mitad de ella); si al renovarlo otra transacción la cerró, cambió su huella o dio de baja al usuario, responde 0 filas.
- `conSesion` rechaza también la inactiva: cualquier sesión que no esté viva responde igual. Si deja de estar en uso **a mitad**, la sentencia siguiente que llegue a mirarla da `VS001` y `conSesion` lo traduce a `SesionInvalida`, venga de una consulta cruda o de una de modelo (`src/db/sesion-sin-uso.ts`: Prisma no muestra igual el código en las dos).
- **Mirar sin renovar:** `vs010_sesion_mirar(huella)` responde lo mismo que validar y no escribe nada. La usa `conSesionSinRenovar`, con la transacción en solo lectura. La usan solo `GET /api/ahora`, lo que la pantalla pide sola cada minuto, para que una pestaña abierta venza a los 30 minutos sin uso, y `GET /api/x/estado`. `POST /api/ahora/pregunta` la toca una persona: usa `conSesion` y renueva. Las dos de «Ahora» toman los datos de `src/conexion/ahora/lector.ts`. Sin noticias del servidor, la pantalla deja de afirmar «En calma» a los 5 minutos y la alerta a los 60. Dentro no se puede escribir ni usar `FOR UPDATE` o `FOR SHARE`.
- **Elegir o cambiar cliente** (`vs010_sesion_fijar_cliente`) rota la huella en la misma fila: el token anterior deja de valer, el nuevo se devuelve una vez y `vence_en` no se mueve (la vida no se reinicia). Exige sesión viva, huella nueva distinta, cliente activo y que quien elige sea miembro o administrador de IDC. Falla con `false`, sin decir cuál de las condiciones falló. Toma el cliente con `FOR SHARE`: elegirlo y darlo de baja se ordenan, y no queda una entrada después de su baja. Cerrar y elegir dan error si no cambian exactamente una fila.
- `vs010_sesion_cerrar` cierra y audita `SESION_CERRADA` una sola vez; repetir da `false`.
- **La baja cierra sesiones, enlaces y llaves.** Cuando un usuario pasa a `baja`, el disparador `usuario_baja_cierra` cierra toda sesión suya sin cerrar ni vencida (también la inactiva) y audita `SESIONES_CERRADAS_POR_BAJA`. Venga de donde venga el cambio. Al reactivar al usuario, las sesiones cerradas no reviven. La baja cierra también sus enlaces y revoca sus llaves; ascender a un usuario a administrador cierra sus sesiones y sus enlaces abiertos y revoca sus llaves: quien asciende registra su equipo otra vez con un enlace nuevo de `cuenta:acceso`. La migración 0015 cierra las sesiones abiertas antes de ella. **Solo se hace en READ COMMITTED:** en otro nivel la base la rechaza, porque podría no ver una sesión recién abierta.
- `vs010_sesion_abrir` toma al usuario con `FOR SHARE`: abrir una sesión y dar de baja a la vez no deja una sesión viva. Un usuario inexistente y uno de baja dan el mismo error.
- **Abrir sesión** solo ocurre al completar un registro o una entrada: `vs010_sesion_abrir` es interna de la base y ningún rol la ejecuta.
- `src/db/sesion.ts` valida, elige cliente y cierra con el rol de la app. Ningún error lleva el token.

## Camino único a los datos
- La web llega a los datos de un cliente **solo por `conSesion(token, fn)`** (`src/db/con-sesion.ts`): valida la sesión (una sentencia, ya confirmada) y abre `conCliente` con el usuario, el cliente y el pase **de la sesión**. Quien llama no puede decir cuáles; `fn(tx, contexto)` los recibe en `contexto` (`usuarioId` y `clienteId`, congelado) para escribir con ellos. Sin cliente elegido, `SesionSinCliente`; sesión que no está viva, `SesionInvalida`.
- **El candado** (`tests/unit/db/camino-unico.candado.test.ts`, con la lógica en `tests/apoyo/camino-unico.ts`) analiza el árbol de TypeScript, no el texto, para que un comentario que nombre `conCliente` no cuente. Fija que `conCliente` solo lo importa `src/db/con-sesion.ts`; que `conClienteDeAgente` solo lo importa `src/agente/`; que `set_config` con `app.cliente_id`, `app.usuario_id` o `app.sesion` aparece solo en `con-cliente.ts`; y que `db/ingreso` solo lo importan `src/acceso/registro.ts`, `entrada.ts` y `fallos.ts`. Con listas cerradas fija además quién importa `src/db/prisma` (`arranque`, `clientes-de-sesion`, `con-cliente`, `ingreso` y `sesion`), quién nombra las funciones de ingreso (`db/ingreso`), que nadie nombra `vs010_sesion_abrir` y quién nombra `vs010_ingreso` (`db/ingreso`, `db/comprobar-rol` y `db/arranque`, que solo comprueba esa conexión al arrancar la web). Sigue vigente el «sin red» de `conCliente`.
- El candado fija también que `conSesionSinRenovar` solo la importan `src/app/api/ahora/route.ts` y `src/app/api/x/estado/route.ts`, que cada una solo puede exportar su `GET` y la configuración de ruta de Next, y que ninguna importa lo que renueva la sesión (`validarSesion`, `sigueEnLaSesion`, `conSesion`, `src/acceso/sesion` ni `src/conexion-x/servidor`). No sigue lo que renueve a través de otro módulo.
- **Lo que se le escapa:** una cadena armada por pedazos, o un archivo autorizado que entregue la puerta o el cliente de Prisma envueltos en otra función. El candado revisa la forma del código, no lo que la base ejecuta.

## Arranque y rol
- Cada proceso comprueba **su rol** antes de usar la base (`src/db/comprobar-rol.ts`): `session_user` y `current_user` iguales al esperado, sin superusuario ni BYPASSRLS, sin membresías en ningún sentido (ni miembro de otro rol ni otro miembro de él) y con los candados por nombre que le tocan, ni uno más ni uno menos. La conexión se abre aparte, antes de la primera consulta. El error no lleva la URL ni la clave ni el texto de Prisma: solo su código, si tiene la forma `P` y cuatro dígitos (`P1000`, clave mala; `P1001`, sin respuesta).
- **La web y el agente comprueban su rol al arrancar** y no arrancan sin su base: sin URL, con la de otro rol o con la base inaccesible, salen con código 1. La web lo hace desde `register()` (`src/instrumentation.ts` → `src/arranque-web.ts`; cualquier fallo, también al cargarlo, termina en `src/arranque-fallido.ts`); el agente, en `src/agente/principal.ts`. La web usa `DATABASE_URL` con `vs010_app` y, **si la configuración de acceso está completa**, comprueba además `VIGIA_URL_INGRESO` con `vs010_ingreso` (ausente o de otro rol, no arranca); sin esa configuración no la exige. El agente usa `DATABASE_URL` con `vs010_agente`.
- **Excepción:** solo la vitrina exacta, `VIGIA_VITRINA=1` con `NODE_ENV` distinto de `production`, salta la comprobación al arrancar. El primer uso de la base se comprueba siempre. Por eso el e2e sin base necesita `VIGIA_VITRINA=1`.
- **La vitrina** se mira con `VIGIA_VITRINA=1 npm run dev` o `npm run build:vitrina`. Nunca se despliega. **El despliegue usa `npm run build`, no `next build` directo**: `npm run build` fuerza la señal apagada y comprueba que el build no la trae.

## Llaves de acceso
Se entra con la llave de acceso del equipo (WebAuthn: cara, huella o PIN); `usuario` no tiene clave. El código está en `src/acceso/`; el navegador solo puede importar `src/acceso/contrato.ts`. Las rutas de `src/app/api/acceso/` solo llaman a estas funciones: sin SQL, sin armar cookies y sin comparar orígenes por su cuenta. Lo que corre en el navegador está en `src/conexion/entrada/`.

- **Registrar:** con un enlace de `cuenta:acceso`. El código va en el fragmento (`#`), que el navegador no envía al servidor. Vence, sirve una sola vez, uno nuevo reemplaza al anterior y a la base va solo su huella. Completar el registro abre la sesión.
- **El reto** viaja firmado en una cookie, vive 5 minutos y en la base se escribe solo al gastarlo. La llave que lo firma se crea al azar en cada proceso.
- **Identificador en el equipo:** quien ya tiene llaves conserva el suyo. Quien no, recibe uno que sale del código del enlace (`HMAC-SHA256` con etiqueta propia): repetir con el mismo enlace da el mismo, también tras un reinicio, y no sirve para encontrar el enlace.
- **Se exige** verificación del usuario, llave descubrible y algoritmos EdDSA, ES256 o RS256; se pide atestación `none`.
- **Cookies** `__Host-vigia_sesion` (`SameSite=Lax`) y `__Host-vigia_reto` (`SameSite=Strict`), las dos `HttpOnly` y `Secure`. Solo las arma `src/acceso/cookies.ts`.
- **Límite de intentos:** 8 operaciones a la vez para registrar y 8 para entrar; sin lugar, 429 «ocupado». No bloquea llaves, usuarios ni direcciones, y no usa la IP. Un fallo anónimo solo deja una línea en el registro; el de una llave o un enlace que existen se cuenta en `intento_acceso`.
- **Origen:** lo que cambia algo exige `Origin` igual a `VIGIA_ORIGEN`; no se leen `Host` ni `X-Forwarded-*`.
- **La sesión anterior del navegador:** al registrar o entrar, con la nueva ya abierta se cierra la que traía la cookie, sea de quien sea. Las de otros equipos siguen. Corre aparte: si falla, se registra y la respuesta no cambia.
- **Purga:** después de cada entrada correcta la web pide borrar (`vs010_cuenta_purgar`, hasta 500 filas por tabla en cada llamada) los intentos, sesiones y enlaces vencidos hace más de 30 días y los retos gastados hace más de 1 hora; si nadie entra, espera.
- **Plazos:** la persona recibe 503 a los 10 s de la operación entera. Ninguna consulta se abandona: cada espera tiene su límite y el lugar del cupo se libera cuando el trabajo termina. Vencido el plazo no se piden escrituras nuevas; una ya pedida puede completarse después, y por eso un 503 no dice si alcanzó a hacerse.

  | Espera | Límite | Dónde |
  |---|---|---|
  | Candado | 3 s | rol `vs010_ingreso` (`lock_timeout`) |
  | Sentencia | 5 s | rol `vs010_ingreso` (`statement_timeout`) |
  | Abrir una conexión | 3 s | URL (`connect_timeout`, `src/db/prisma.ts`) |
  | Conexión libre del pool | 4 s | URL (`pool_timeout`) |
  | Respuesta de una consulta | 7 s (ingreso) · 20 s (app) | URL (`socket_timeout`) |
  | Operación | 10 s | `src/acceso/cupo.ts` |

### Configuración
| Variable | Qué es |
|---|---|
| `VIGIA_ORIGEN` | La dirección exacta con la que el navegador abre la web: `https`, o `http` solo en `localhost`; con nombre de dominio (no una IP) y sin barra final |
| `VIGIA_RP_ID` | El dominio de las llaves: el host del origen o un dominio que lo contenga (lo recomendado es el mismo host) |
| `VIGIA_URL_INGRESO` | La conexión con `vs010_ingreso` |

- No hay omisión en ningún entorno. **Si faltan**, la web arranca, el registro dice cuál falta y la entrada responde 503. **Si están y no sirven**, no arranca: código 1, nombrando la variable y no su valor.
- En este equipo: `VIGIA_RP_ID=localhost` y `VIGIA_ORIGEN=http://localhost:5011`, y se abre `localhost`, no `127.0.0.1`. El arranque avisa que Safari podría no guardar la sesión (la cookie es `Secure`). Que Chromium la guarda en `http://localhost` lo prueba `tests/e2e/cookie-de-sesion.spec.ts`; en Safari, Firefox y un teléfono no está probado.
- **Para probar en un teléfono** se usa el build (`npm run build` y `npm run start`) detrás de una dirección https, con las dos variables apuntando a ella; no `npm run dev`, que bloquea recursos internos pedidos desde otro host.

### Comandos de cuenta
- Como `cliente:alta` y `cliente:baja`, se conectan como `vs010_migrador`, en una sola transacción (`cuenta:purgar`, una por tanda; `cliente:baja`, varias).
- `--operador` es el correo de un administrador de IDC activo y queda como actor en la auditoría. **Es declarado, no demostrado.** Solo se omite en `cuenta:alta-admin` cuando no hay ningún administrador activo; dos primeros a la vez no pasan, porque los comandos toman la tabla de administradores.
- `cuenta:alta-admin` crea el usuario o asciende a uno activo. Al ascender, la base cierra sus sesiones y sus enlaces abiertos y **revoca sus llaves**; el comando imprime cuántas revocó y recuerda que falta el enlace nuevo de `cuenta:acceso`. Quien ya era administrador no cambia: conserva sus llaves y no se dispara nada. A uno de baja no lo asciende. Imprime el id; `llavesRevocadas` y el aviso salen solo al ascender a alguien que ya existía.
- `cuenta:acceso` exige `VIGIA_RP_ID` y `VIGIA_ORIGEN` antes de tocar la base. Imprime `<origen>/primera-vez#<código>` una sola vez, solo después de confirmar la transacción, y cuándo vence. Los mensajes de error no dicen si un correo existe.
- Si el comando falla sin decir por qué, no imprime enlace; repetirlo crea otro y cierra el anterior.
- `cuenta:llaves` solo lee: una fila por llave con `id`, `equipo`, `creada`, `ultimoUso`, `sincronizable` y `revocada`. No muestra la credencial, la clave pública, el identificador de la persona en su equipo ni el correo. Lista vacía solo si la cuenta existe y no tiene llaves; un correo desconocido es un error (código 1).
- `cuenta:revocar-llaves` revoca una llave (`--llave <id>`, el id de `cuenta:llaves`) o todas (`--todas`). Imprime `{llaves, enlaces, sesiones}`: cierra también las sesiones de esas llaves y los enlaces vivos (si hay uno recién creado, lo cierra). Con `--llave` ajena o inexistente falla sin cambiar nada. `--todas` es obligatorio para revocar todo: olvidar `--llave` no deja a nadie sin acceso por accidente. Al repetirlo imprime ceros y no agrega líneas de auditoría, salvo que haya un enlace recién creado: lo cierra y lo audita. Revocar a uno mismo está permitido (equipo perdido): sigue siendo administrador y recupera el acceso con `cuenta:acceso` sobre su propio correo.
- **Celular perdido:** revocar la llave en Vigía (`cuenta:revocar-llaves`). Quitarle el celular a la persona, o borrarlo, no basta: la llave puede estar sincronizada en otros equipos de la misma cuenta. La columna `sincronizable` de `cuenta:llaves` lo indica.
- `cuenta:baja` pasa la cuenta a `baja`: cierra sus sesiones, enlaces y llaves. **No tiene vuelta atrás y su correo no se vuelve a usar** (`cuenta:alta-admin`, `cliente:alta` y `cuenta:acceso` lo rechazan). Nadie se da de baja a sí mismo: lo hace otro administrador activo. Imprime `{usuarioId}` y el aviso. Al repetirla: «No hay una cuenta activa con ese correo», código 1, sin cambios.
- `cuenta:purgar` borra en tandas de 500 filas por tabla hasta que una tanda no borra nada (tope de 200 tandas). Imprime `{borradas, quedan}` (`quedan: true` es que llegó al tope: se repite) y deja una línea `PURGA` por cada tanda que borró. Si falla a mitad, dice cuántas filas borró y se detuvo: se repite. Con nada que borrar imprime `borradas: 0` y no agrega líneas.
- El operador (`--operador`) se declara, no se demuestra, en todos los comandos de cuenta.

## Comando ocupado
Si un comando de cuenta o de alta responde «Hay otra operación en curso sobre las cuentas», otra operación tenía tomado lo que necesitaba:
1. Repita el comando en unos segundos.
2. Si sigue igual, detenga la web, repita el comando y vuelva a arrancarla.

## Parámetros
- Precedencia (ADR_004): **base > variable de entorno > omisión documentada**, salvo las claves que la base solo aprieta (ver «Gasto de X»). En la base rige la última versión **que valga** (ver «Un valor dañado»). Una variable de entorno que manda y no vale es un error, salvo en `retencion_clasificacion_dias`.
- Catálogo cerrado en `src/parametros/catalogo.ts`: `intervalo_lectura_min` (5), `zona_horaria` (`America/Bogota`), `retencion_texto_horas` (72), `alerta_autores` (10), `alerta_ventana_min` (60), `retencion_clasificacion_dias` (90), `temas`, los seis del gasto de X (abajo) y `aviso_cierre_pico_min` (360) y `aviso_calma_min` (60). Cada uno tiene su variable `VIGIA_<CLAVE EN MAYÚSCULAS>`; los dos de avisos solo salen de ella. El agente usa `zona_horaria` y `retencion_clasificacion_dias` al borrar, `intervalo_lectura_min`, `retencion_texto_horas` y los del gasto al leer, y `temas` al clasificar. Al avisar usa los mismos que la web para «Ahora». La web lee, para «Ahora», `alerta_autores`, `alerta_ventana_min`, `zona_horaria`, `intervalo_lectura_min`, `retencion_texto_horas`, `temas` y los del gasto.
- `temas` no tiene omisión: sin cargarlos en la base, vale `null` y no se clasifica. Son de cada cliente: con `VIGIA_TEMAS` puesta, el cliente que no los tenga cargados da error, en vez de recibir los de otro.
- **La web no escribe ningún parámetro** (0057: sin política de alta ni permiso) y **ningún rol de servicio** tampoco. Hoy solo los `temas` entran por un camino de la aplicación (el migrador, al cargarlos); lo demás se fija con su variable, para todos los clientes, hasta el PR que configura un cliente.
- `parametro` es de solo inserción: cada cambio es una versión nueva con autor y motivo; vale la mayor. La base exige que la versión sea la anterior más uno (o 1), para que nadie bloquee una clave con la versión máxima. `leerParametro` se llama dentro de `conCliente` o de `conClienteDeAgente`.
- **La base valida cada valor al guardarlo, a todos los roles, el dueño incluido** (disparador `parametro_valor_valido`): lista cerrada de claves (las de solo entorno y las desconocidas no entran), enteros en el mismo rango del catálogo (`tests/unit/parametros/base.candado.test.ts` exige que coincidan), zona horaria que PostgreSQL conozca y de la forma del catálogo (fuera `localtime`, `posixrules`, `Factory`, `posix/…` y `right/…`) y `temas` como lista de hasta 20 textos de 2 a 40 caracteres. El error dice la clave y el rango, nunca el valor. No toca lo guardado antes. **Una clave nueva del catálogo que se guarde en la base necesita migración.**

### Un valor dañado
Lo guardado que la aplicación no acepta (anterior a la 0057, o temas con una palabra prohibida) **no calla nada**. Cada clave declara su conducta en el catálogo (`anteUnDanado`) y `src/parametros/leer.ts` la aplica:

| Conducta | Claves | Qué rige |
|---|---|---|
| `ultima_valida` | Las demás | La última versión que valga; sin ninguna, la variable u omisión. En los topes (`soloAprieta`), el menor entre eso y la variable u omisión. `temas` no tiene omisión: queda sin temas y no se clasifica |
| `menor` | `retencion_texto_horas` | El menor entre la última versión que valga y la variable u omisión |
| `maximo` | `retencion_clasificacion_dias` | El máximo del catálogo, sin mirar versiones anteriores, también si lo que no vale es su variable: pasar a totales no tiene vuelta atrás |

- Se miran como mucho 500 versiones hacia atrás, por tandas; más allá cuenta como que ninguna vale. Con la última válida cuesta una sola consulta.
- Una falla de la base no es un valor dañado: sigue siendo error.
- **Una sola revisión de todas las claves** (`src/parametros/revisar.ts`) la usan «Ahora» y el registro.
- **«Ahora»** lo dice en un renglón aparte, sin decir cuál ajuste y nunca los dos textos a la vez: si se están analizando las menciones, «Un ajuste de su cuenta no se puede leer. Vigía sigue funcionando con el valor habitual. Avise a IDC.»; si no, «Un ajuste de su cuenta no se puede leer y Vigía no está analizando sus menciones. Avise a IDC.» La retención de la clasificación sola no saca renglón.
- **Registro:** el ciclo «avisar» anota «un ajuste guardado no se puede leer» una vez por hora por cliente y clave, antes de tomar el turno: clave, versión dañada y qué rige (`version_anterior`, `entorno`, `omision`, `maximo` o `nada`). Nunca el valor.

## Datos de «Ahora»
`src/ahora/` convierte conteos en lo que muestra la pantalla: nivel, frase, horas, preguntas y respuestas. **Lo escribe el código, no el modelo.** Cumple el contrato de `src/pantallas/contrato/ahora.ts`. Lo llaman la página `/`, `GET /api/ahora` y `POST /api/ahora/pregunta`, por `src/conexion/ahora/lector.ts`.

- **La entrada es `Resumen` (`resumen.ts`):** solo conteos y horas, nunca un id, una cuenta ni un texto de terceros. Ahí están las reglas de los conteos.
- **Entradas:** `leerAhora(tx, { ahora })` y `responderSugerida(tx, { opcionId, ahora })`, dentro de `conCliente`. Solo leen, no reciben un id de cliente y `ahora` lo pone el servidor. Sin ninguna lectura terminada, `sin_datos`. Una opción fuera del catálogo, `no_reconocida`.
- **`consulta.ts` es una sola sentencia:** en dos, un barrido entre ellas descuadraría las cifras. Lo guardado que aún no entra a la cola cuenta como pendiente. `cargar.ts` lee antes los parámetros, la lectura y el gasto. `tests/integracion/ahora-consulta.test.ts` compara con una versión lenta y obvia.
- **Un solo filtro de lo vencido** para la pantalla y el aviso: los CTE `visible_p` y `visible_a` de `consulta.ts`. La política de la web ya oculta lo vencido sin borrar; la del agente no, porque lo necesita para borrarlo. `publicacion` y `analisis_mencion` se leen una sola vez cada una, dentro de esos CTE (`tests/unit/ahora/consulta.candado.test.ts`). Por el filtro, la web necesita `SELECT (vence_en)` en `analisis_mencion`.
- **Lo que no se puede saber va en `null`, no en cero:** las cuentas distintas, si se borró alguna publicación contada o si el texto se conserva menos que el periodo; y la hora anterior, si la última lectura no la cubrió. Tampoco se saben con un posible hueco: desde que empezó el periodo se recibieron 400 menciones o más, o empezó antes de `dudoso_hasta`. Lo de hoy lleva su propia marca, `hoy.completo`: es falsa también si la última lectura terminada es de ayer. Con cero guardadas y algo que pudo perderse, la frase y las respuestas dicen «no me consta ninguna», no «no ha llegado».
- **La cuenta de X conectada** la da `cuentaConectada(tx)` (`src/conexion-x/cuenta-conectada.ts`): la autorización `vigente` del cliente. Una por confirmar o por retirar no cuenta, y la lectura sale «sin conectar». Los nombres de la persona valen solo si se cargaron para esa cuenta.
- **Alerta:** 10 cuentas distintas en contra en los últimos 60 minutos (`alerta_autores` y `alerta_ventana_min`). Se cuentan cuentas, no mensajes: una sola que insista no la enciende. El mínimo son 2. Si alguna publicación se borró, la alerta sigue mientras las cuentas que se conocen alcancen, y la frase dice «al menos». Sin ese dato completo no se dice calma. El tema se nombra solo si lo critica más de la mitad de las cuentas, y como «la mayoría por …».
- **Calma** solo si la lectura está al día (nunca con más de 30 minutos, ni sin haber leído al menos media ventana de alerta, aunque llegue como «al día»: `vigencia.ts`) y no habría alerta aunque todo lo que falta fuera en contra. En lo demás el nivel es `null`, «no puedo decirlo».
- **Las menciones posteriores a la última lectura terminada (`parcialEn`: las guardó una que no terminó) también sostienen la alerta,** nunca la calma. Vale la hora en que se guardaron, y no las que se escribieron antes de esa lectura. No se fechan con ella: la alerta va primero y sigue con «Desde las … tengo solo una parte»; lo demás dice que de ahí en adelante hay solo una parte.
- **Sin lecturas nuevas** la alerta se apaga con la ventana, y como mucho a los 60 minutos. La frase y las respuestas dicen «Hasta las …», menos la alerta con una lectura a medias y la de lo pendiente cuando queda algo, que habla de este momento.
- **Las cifras cuentan todo lo recibido.** Si algo está sin analizar o espera revisión, se dice cuántas faltan o entre cuántas ya analizadas. Dos excepciones: la alerta nombra solo las cuentas en contra, y sin configurar puede decir solo que no puede analizar las nuevas.
- **Preguntas:** catálogo cerrado (un tema, la hora con más menciones y lo pendiente). Lo que no está en él no se contesta.

## Gasto de X
**Para quien opera:**
- Vigía solo cuenta lo que gasta Vigía. Lo que se gaste en la misma app de X por fuera **no se ve ni se descuenta del tope**, tampoco lo gastado mientras el agente estuvo apagado.
- El gasto previo (lo ya gastado antes de que Vigía contara) se registra **una vez por cliente**, y sin él no se lee. Registrado en 0 no es lo mismo que sin registrar. Después, cada ciclo nuevo nace en 0, también tras ciclos con el agente apagado. **Todavía no hay comando para registrarlo.**
- `ciclo_x_dia` debe ser el día en que X empieza a cobrar. Si no coincide, en un mismo periodo de cobro de X puede entrar gasto de dos ciclos de Vigía. **Solo se fija por la variable `VIGIA_CICLO_X_DIA`**, en el entorno del agente y en el de la web: la base no lo guarda (0057) y no se toma de ella aunque haya una fila anterior.
- **Lo propio** (publicaciones, sus cifras y los datos de la cuenta) tiene además su propio tope dentro del total, para que queden menciones. Al llegar se detiene solo lo propio (`tope_propio`). Si queda configurado igual o mayor que el del ciclo está **mal puesto** (`tope_propio_mal_puesto`): lo propio no se lee hasta corregirlo, las menciones siguen. Bajarlo rige ya; subirlo, desde el ciclo siguiente. El gasto previo cuenta para el total, no para lo propio.
- **La base solo aprieta** el tope del ciclo, el de lo propio y el límite dudoso: rige el menor entre su fila y la variable de entorno (u omisión). En los demás parámetros manda la base.
- **Cuando no se lee nada** la pantalla lo dice en `detenido`, en este orden: `sin_dia_de_ciclo`, `reloj_atrasado` (la hora es anterior al inicio del ciclo guardado), `sin_gasto_previo`, `tope`; `modo` sale entonces en «esperar» con ese motivo (`tope` como `tope_de_gasto`).
- Un 2xx de X que no dice cuánto entregó (en una página, `data` lista o `meta.result_count` en 0 y coherente con lo recibido; y que el lector de páginas la acepte; en la lectura de un usuario, `data` con `username`; lo de `includes`, en listas) se da por gastado con lo reservado, como dudoso.
- **Límites conocidos:** un 5xx libera la reserva (por verificar si X lo cobra); un agente comprometido puede bajar el total; durante una lectura con dos fallas previas la pantalla puede decir «en pausa» unos segundos. El comando que registre el gasto previo tendrá que tomar `bloquearGasto` antes del `UPDATE` y traer su política y su permiso. La pantalla lo da por detenido cuando ya no cabe la página de publicaciones propias más pequeña que se pide: quien la lee pasa ese tamaño (`OpcionesPantalla.lecturaPropia`, obligatorio). Para el total usa la lectura más pequeña de cualquier clase (`lecturaMinimaMicroUsd`, también obligatorio). Además: con el reloj adelantado se adelanta gasto del ciclo siguiente, no se multiplica; `topeAgotado` deja que se informe la pausa si queda un resto menor que una página.

| Parámetro | Omisión | Rango (solo deja apretar) |
|---|---|---|
| `tope_x_ciclo_microusd` | 22.000.000 | 0 a 22.000.000 |
| `tope_x_propio_microusd` | 12.000.000 | 0 a 12.000.000 |
| `dudoso_x_dia_microusd` | 500.000 | 1 a 500.000 |
| `pausa_x_fallas` | 3 | 1 a 3 |
| `pausa_x_inicial_min` | 30 | 30 a 360 |
| `pausa_x_maxima_min` | 360 | 360 a 1.440 |
| `ciclo_x_dia` | no tiene: sin él no se lee. **Solo por variable de entorno** | 1 a 31 |

**En la base** (montos en microdólares; 1.000.000 = 1 USD). Nadie borra; el ingreso no tiene nada.

| Tabla | Qué guarda | Agente | Web |
|---|---|---|---|
| `gasto_ciclo` | El total, el previo y el tope de lo propio de cada ciclo de cobro | Lee, inserta y cambia el total y (solo hacia abajo) el tope propio; **no escribe `previo_micro`** (lo pone un disparador) | Lee, menos `actualizado_en` |
| `gasto_reserva` | Cada intento: peor caso, si es de lo propio, estado y costo. Lo cerrado no cambia | Lee, inserta y cierra | Lee todo menos `id`, `abierta_en` y `cerrada_en` |
| `x_estado` | Pausa y freno de la lectura | Lee, inserta y cambia | Lee |

- Quien reserva dice siempre la clase, `propio` o `menciones` (`ContadorGasto.reservar(peorCaso, clase)`).
- El código está en `src/gasto/`: la transacción entra inyectada y reservar, cerrar y abrir ciclo toman el mismo bloqueo por cliente. Una reserva que no se cerró sigue contando.

### Llaves por cliente
- Cada cliente tiene una llave de datos de 32 bytes, guardada **solo envuelta** con la clave maestra (AES-256-GCM, `src/cifrado/`, adaptado de 008). AAD: `vs010|llave_cliente|<cliente_id>|<versión>` en la llave envuelta y `vs010|dato|<cliente_id>|<versión>|<tabla>|<campo>|<id de fila>` en los datos: un sobre copiado a otro campo, tabla o fila no abre. Hoy solo se cifra el texto de lo que la lectura guarda.
- La maestra va por entorno: `VIGIA_CLAVE_MAESTRA_ACTIVA=v<n>` y `VIGIA_CLAVE_MAESTRA_V<n>` (32 bytes en base64). No tiene omisión y nunca se escribe en el repo. **Perderla deja ilegibles todos los datos.** Rotar la maestra o las llaves de cliente todavía no tiene comando.
- **Comprobación de la clave maestra** (migración 0056, tabla `clave_maestra_comprobacion`): un texto fijo sellado con cada versión, con AAD `vs010|clave_maestra|<versión>`. Solo el migrador la inserta y la lee; el agente la lee; la web y el ingreso, nada. No se cambia, ni se borra, ni se vacía (sin permiso y con disparadores). El agente nunca la crea.
- **Quién la crea.** «Con llaves» es con llaves vivas (no destruidas) de esa versión.

  | En la base | `cliente:alta` | `clave:comprobar` |
  |---|---|---|
  | Sin comprobación y sin llaves | La crea con la primera llave, en la misma transacción | No la crea |
  | Sin comprobación y con llaves | Se niega y manda a `clave:comprobar` | La crea solo si la clave abre todas las llaves vivas de la versión; si no, dice de qué clientes (ids) |
  | Con una que abre | Sigue normal | Dice que ya está |
  | Con una que no abre | Se niega, sin escribir | Se niega, sin escribir |

  `clave:comprobar` mira la versión activa o la de `--version`, e imprime versión, `resultado`, cuántas llaves abren y, si las hay, `clientesQueNoAbren`. Sale con código 0 cuando la crea o ya está (`ya_comprobada`); con `sin_llaves`, `llaves_que_no_abren` y `comprobacion_no_abre`, con error. **Con `ya_comprobada` también prueba las llaves vivas de esa versión, pero sale con código 0 aunque alguna no abra:** hay que mirar `clientesQueNoAbren`. Solo mira una versión por corrida, así que no sirve como revisión completa de las llaves. El alta y el comando toman un candado propio antes de mirar: de dos a la vez con claves distintas pasa una.
- **Orden de despliegue:** detener el agente; actualizar primero la copia desde la que se corren los comandos; migrar (y aplicar privilegios); correr `clave:comprobar` donde ya haya llaves; y después subir web y agente y arrancar. **Una vez migrada la base no se corre ningún comando desde la copia anterior:** un alta vieja no comprueba la clave. Sin comprobación el agente no lee, no clasifica, no toca conexiones y no manda avisos.
- La baja deja `sobre` en `NULL` en todas las versiones. **No es efectiva del todo hasta que caduquen el WAL y los respaldos**, que conservan la llave envuelta, **ni hasta que `VACUUM` recoja las tuplas muertas**, que siguen en los archivos de la tabla. Ni la llave destruida revive ni la baja se revierte (disparadores).

### Alta y baja
- Se conectan **como `vs010_migrador`** con `VIGIA_URL_MIGRADOR`; con la app o un superusuario se niegan. El alta es una sola transacción; la baja, varias cortas (corte, espera y baja). Las dos quedan auditadas. Se exige `current_user` y `session_user` iguales a `vs010_migrador`. Los errores propios (argumentos, uuid, configuración) muestran su motivo; ante cualquier otro el comando dice que **no pudo confirmar el cambio**: hay que verificar el estado antes de repetir.
- El nombre del cliente (sin controles ni marcas de dirección), el correo (solo ASCII, ver «Usuario y correo») y el rol (hasta 40, sin controles) se validan en el comando y en los `CHECK`. Los puntos de código de controles y marcas se definen una sola vez, en `src/validacion/texto.ts`.
- **Rol de cliente: lista cerrada** con un solo valor, `ejecutivo` (`src/validacion/rol.ts` y `CHECK`). El administrador de IDC no es un rol de cliente. Otro rol entra por una migración. `tests/integracion/restricciones.test.ts` exige que el código y los `CHECK` coincidan.
- El alta crea el cliente, su llave v1 (y, si es la primera con esa versión de la maestra, su comprobación), su primer usuario (sin clave; entra por sesión), la relación y, si se pide, el administrador de IDC. Si el correo ya existe, falla sin decirlo: hoy no suma un usuario existente a otro cliente.
- La baja exige exactamente 1 cliente activo y destruir todas las llaves vivas (al menos una): con seguridad por fila, una política que falte da 0 filas sin error.
- Estos dos comandos imprimen solo ids. En el repo, solo nombres inventados y correos `.example`.
- **La baja de un cliente no espera sin fin:** si otra transacción tiene su fila, falla a los 2 s con un mensaje claro y se puede repetir. Los datos quedan enteros; la conexión con X, si había, ya quedó cortada. Aparte, espera hasta 3 min el retiro de X.

### Base de desarrollo
```
npm run db:up
npm run db:preparar
```
- **Cada proceso usa su rol:** la web `vs010_app`, el agente `vs010_agente` y la sesión `vs010_ingreso` (las URL están en `.env.example`). El superusuario del contenedor **solo prepara**: ningún proceso se conecta nunca con él, porque salta la seguridad por fila.
- `scripts/preparar-base.mjs` es el único script que crea o actualiza los roles, hace a `vs010_migrador` dueño de la base y de `public`, migra como él y aplica `prisma/privilegios.sql`. Lo usan desarrollo, la integración y, en la fase F, producción. **Cada vez que corre** quita todas las membresías de los cuatro roles, diciendo cuáles, y borra los ajustes persistentes de la base destino y los de los cuatro roles (del servidor y de cada base) antes de poner los plazos: lo que se haya puesto a mano se pierde. Todo lo que hace como superusuario va desde la base `postgres`, salvo cambiar el dueño de `public`: en la base destino el migrador puede plantar funciones que se correrían como superusuario.
- **Candados por nombre:** PostgreSQL deja a cualquiera tomar los suyos, y con uno retenido se frena el borrado o la baja de un cliente. El script quita las 16 funciones a todos y devuelve solo `pg_advisory_xact_lock(bigint)` al migrador y al agente, y `pg_advisory_lock(bigint)` al migrador, que Prisma usa al migrar. La web y el ingreso, ninguna: el de la conexión con X lo toman la web y el agente con `vs010_x_candado()`, sin decir de quién. Si a la web, al ingreso o a todos se les devuelve cualquiera de las 16, `tests/integracion/candados-por-nombre.test.ts` falla y el proceso no arranca.
- **Después de restaurar una copia, o de crear la base de nuevo, corra el script:** esos permisos son de cada base. Una base nueva los da a todos, y una restauración puede no traer los nuestros. Sin él, la web y el agente no arrancan y lo dicen.
- **Claves:** `VIGIA_CLAVE_MIGRADOR`, `VIGIA_CLAVE_APP`, `VIGIA_CLAVE_AGENTE` y `VIGIA_CLAVE_INGRESO`. Si faltan, la omisión de desarrollo del script (no es secreto, como la del compose) se usa **solo** con host local **y** `VIGIA_ENTORNO=desarrollo`, la señal que pone `npm run db:preparar`. En cualquier otro caso son obligatorias y distintas de la omisión: si no, el script se niega antes de conectar. `NODE_ENV` no decide. La integración pone la señal por su cuenta (el CI no la define), después de exigir host local y base `vigia…_test`; como los roles son del servidor, **nunca se corre contra un túnel a otro servidor**. No se imprimen ni se escriben, y al servidor llega solo su verificador SCRAM.
- **Servidor desechable:** antes de poner una clave de omisión (y la integración, antes de borrar nada), se pregunta al servidor y se falla cerrado: `session_user` debe ser `vigia_dev` o `vigia_ci` y no puede haber bases fuera de `postgres`, `template0`, `template1` y las que empiezan por `vigia`.
- **Plazos por rol** (los pone la preparación; constantes en el script):

  | Rol | `statement_timeout` | `lock_timeout` | `idle_in_transaction_session_timeout` |
  |---|---|---|---|
  | `vs010_app` | 15 s | 5 s | 30 s |
  | `vs010_agente` | 30 s | 5 s | 60 s |
  | `vs010_ingreso` | 5 s | 3 s | 30 s |
  | `vs010_migrador` | 5 min | 10 s | 60 s |

  Los plazos por rol **protegen contra descuidos, no contra una app comprometida**: cada rol puede cambiar sus propios parámetros.
- **Los roles son del servidor, no de cada base:** toda base del mismo servidor comparte sus claves. Por eso la integración no las rota; si define una clave propia, úsela igual en `db:preparar` y en la integración.
- **Producción (fase F):** `node scripts/preparar-base.mjs` directamente, **nunca** `npm run db:preparar` (pone la señal de desarrollo), con `VIGIA_URL_PREPARAR`, las cuatro claves del gestor de secretos y sin `VIGIA_ENTORNO`. El usuario de arranque en producción **no** es `vigia_dev` (ni `vigia_ci`): son los nombres que el script toma por servidor desechable. «Local» se decide por el host de la URL (un túnel o el propio servidor también son `localhost`): por eso hace falta además la señal.

## Lectura de X
El ciclo de un cliente está en `src/lectura/` y lo arranca `leerCliente`. Lo llama el ciclo de leer (ver «Los ciclos del agente»).

**Para quien opera:**
- El tope de gasto es **por cliente, no por app de X**: dos clientes sobre la misma app gastan cada uno hasta el suyo.
- El texto de terceros se conserva **72 h** por omisión (`retencion_texto_horas`, de 1 h a 30 días) y sus ids, el mismo plazo. Lo propio no vence. Lo vencido deja de verse en la web al instante y se borra en la siguiente pasada.
- La huella impide volver a guardar lo ya leído: en una mención, hasta un día después de vencer o de salir de la ventana (7 días como mucho), lo que llegue más tarde. Lo borrado por id no vuelve en **8 días**.
- **Hay dos pausas.** La común frena todo. La de lo propio frena solo sus publicaciones, cifras y seguidores cuando fallan con las menciones leídas bien; usa los mismos tiempos y se ve en `estadoDeLoPropio`. El límite de X, la falta de créditos y la de permiso van siempre a la común. Los topes y el freno diario son comunes.
- Una falla de cifras o de seguidores no frena las menciones ni lo propio, salvo un 401, que sí frena todo porque el permiso es uno solo. Si es de la cuenta, no se pide otro extra en ese ciclo, y con hora de X, hasta esa hora (un día como mucho).
- **Aviso de cifras o de seguidores:** se enciende tras dos días seguidos intentando sin acertar. Con el de la relectura a la hora encendido, esta baja a un intento al día de una sola página.
- **Páginas** (los ajustes entran como argumento; cifras previstas): 20 al leer, 50 en la historia y al ponerse al día, 5 en el sondeo y tras una respuesta que no se entiende. Si la de 5 vuelve a salir inválida tras un cursor, se tira el cursor y se avisa `posible_hueco`. Una página de menciones que no se entiende y se salta deja además `dudoso_hasta`: lo perdido es de ese momento o de antes.
- **Apartadas:** una publicación que no puede guardarse por su id o su fecha se cuenta en `lectura_fuente.apartadas` y la lectura sigue. Se anota solo la clase y la fuente. Un fallo de la llave, el cifrado o la base no aparta nada. Una mención con fecha imposible antigua no se cuenta como apartada, porque sale antes por fuera de ventana.
- Borrar lo leído conserva huellas, pausas, freno, gasto y lo ya intentado hoy: los seguidores borrados no se vuelven a pedir hasta el día siguiente.

**Al entrar** se exige, antes de tocar la base, que almacén, cifrador, permiso y contador sean del mismo cliente. Luego se borra lo vencido, y solo después se exigen ajustes dentro de rango y que el turno (5 min) alcance para una llamada a X con todos sus reintentos: un ajuste inválido de la lectura no detiene el borrado; uno del propio borrado (`borradoPorLote` o `borradoLotesPorPasada` en 0) sí. La pieza de permiso tiene plazo propio.

**En la base** (todas con `cliente_id` y seguridad por fila forzada; el ingreso no tiene nada). «Web» es `vs010_app`; el migrador solo entra para borrar.

| Tabla | Qué guarda | Agente | Web |
|---|---|---|---|
| `publicacion` | Menciones y publicaciones propias, con el texto cifrado | Lee, inserta y borra solo menciones vencidas | Lee lo vigente, sin el texto cifrado ni los ids de X |
| `publicacion_tercero` | Ids ajenos de una propia, con plazo (30 días como mucho) | Lee, inserta y borra lo vencido | Nada |
| `publicacion_huella` | Lo ya leído u olvidado | Lee, inserta y borra lo vencido | Nada |
| `publicacion_cifras` | Una fila por cada vez que se tomaron | Lee e inserta | Nada |
| `cuenta_seguidores` | Una cifra por día | Lee e inserta | Nada |
| `lectura_cliente` | Turno, relecturas, pausa de lo propio y espera de los extras | Lee, inserta y cambia | Nada |
| `lectura_fuente` | Por dónde va cada fuente, avisos y conteos | Lee, inserta y cambia | Lee `fuente`, `marca_en`, `por_pagina`, `posible_hueco` y `dudoso_hasta`: ni el cursor ni ids |

- `vs010_olvidar_publicacion` borra una publicación y deja su huella. Hoy ningún código la llama y **ningún rol de servicio puede ejecutarla**: el permiso llega con el PR que la use. `vs010_borrar_lo_leido` (solo el migrador, sin comando todavía) borra lo leído de un cliente y, desde la 0050, su análisis. La baja borra todo, huellas incluidas, o no se confirma. Las tres toman el mismo bloqueo que guardar una página.

## Análisis de menciones
Cada mención leída se clasifica con el modelo local (postura, tema y gravedad). La cola está en `src/analisis/` y los ciclos en `src/agente/`.

### Los ciclos del agente
**Solo se usa una clave maestra comprobada** (`src/agente/vigilante-de-clave.ts`). El agente abre la comprobación de cada versión cargada antes de arrancar los ciclos (10 s como mucho), reintenta cada minuto las que faltan y las revisa todas cada hora. Con una versión sin comprobar no se lee a X ni se toma ninguna mención de sus clientes (aviso por cliente, de hora en hora), no se tocan sus conexiones ni corre su plazo de 24 h, y los avisos no salen ni se pierden. **Borrar sigue igual:** solo depende de fechas. Sin ninguna comprobada tampoco se sondea el modelo.

**Línea para el vigía externo** (que aún no existe): `msg` = `estado de la clave maestra`, al arrancar, cada hora y cada vez que cambia.

| Campo | Qué es |
|---|---|
| `nivel` | `info` si todas están comprobadas; `error` si no |
| `comprobadas` | Lista de versiones |
| `sinComprobar` | Lista de `{version, motivo}`: `falta_comprobacion`, `no_abre`, `falta_clave` (hay comprobación de una versión sin cargar; `version` nula solo si no hay ninguna clave cargada, porque falta o porque el entorno no sirve, y además no se conoce ninguna comprobación, guardada o vista antes) o `falla_la_base` |
| `causa` | Solo si no se pudo leer la base: la clase y el código del error; su mensaje solo si es propio (texto fijo, sin datos ni direcciones), o `sin respuesta en 10 s` |

Quien vigile debe avisar si `sinComprobar` no viene vacía **o si pasan 2 h sin la línea**. No lleva clientes, valores ni sobres. Con `VIGIA_NIVEL_LOG` por encima de `info`, la línea buena no sale.

Los monta `correrAgente` (`src/agente/arrancar.ts`), donde X, el modelo, el reloj y la base se pueden inyectar desde fuera de `src/`; `principal.ts` solo comprueba la base, lo llama y desconecta. Los arma `src/agente/ciclos.ts`. Si a uno le falta configuración no arranca, el registro dice «ciclo apagado» y qué falta, y los demás corren.

| Ciclo | Cada cuánto | Qué hace | Necesita |
|---|---|---|---|
| Clave | 1 minuto (todo, cada hora) | Comprueba la clave maestra y escribe la línea del vigía | La base; sin clave, lo anuncia |
| Borrar | 1 minuto, a cada cliente activo: en pausa, sin permiso o sin conectar también | Antes de repartir clientes purga lo vencido de avisos (aunque no haya ninguno, ni canal, ni clave). Después borra lo vencido y corta su análisis; quita el de una publicación que ya no está sin haber vencido (red: olvidar ya lo borra en el momento); encola lo que una lectura caída dejó; pasa lo viejo a totales | Solo la base |
| Leer | Mira cada 5 s a quién le toca (`intervalo_lectura_min` de cada cliente); cuatro a la vez, sin esperar a las que siguen en curso, con 4 minutos de plazo | Lee X y encola lo recién leído | Conexión con X, `VIGIA_CICLO_X_DIA` y la clave maestra |
| Clasificar | Mira cada 5 s | Clasifica la cola | Conexión con X, `VIGIA_IA_URL` (aunque sea con el valor de omisión) y la clave maestra |
| Conexiones | Mira cada 5 s, cuatro clientes a la vez, sin esperar a los que siguen en curso; cada ronda deja de tomar trabajo a los 60 s | Aparta lo vencido, pregunta qué cuenta entró y retira permisos (`atenderConexiones`) | La clave maestra. Sin las llaves de la app o sin un día de ciclo válido corre igual, pero una conexión recién hecha se descarta y pasa a retiro; sin las llaves, los retiros esperan |
| Avisar | 1 minuto, dos clientes a la vez | Revisa los ajustes guardados; decide el nivel como «Ahora», lo anota y encola; purga lo de más de 30 días (ver «Avisos: decidir y encolar») | Solo la base, y que valgan todas las variables que usa «Ahora» (menos `VIGIA_TEMAS`) y las dos de avisos. Con una mala queda apagado y lo dice cada hora con su nombre |
| Enviar | 5 s, cuatro clientes a la vez y cinco mensajes por cliente y pasada | Envía las alertas y los cortes de la cola (ver «Avisos: enviar») | `VIGIA_AVISO_CANAL`, los cinco topes y la clave maestra |
| Confirmar | 5 s, dos clientes a la vez | Evalúa los códigos escritos, emite y envía los pedidos y manda el último mensaje al número anterior | Lo de «Enviar», sin los topes, y `VIGIA_LLAVE_AVISO_NUMERO` |

- **La conexión con X** (`src/agente/conexion.ts`) arma la pieza del permiso en cada lectura, con la llave que el lector acaba de leer, y no la guarda. Ningún cliente se lee sin una autorización vigente.
- **Un cliente colgado no frena a los demás:** vencido el plazo suelta su cupo y sigue marcado en curso, así que nunca se le lee dos veces a la vez. Al apagarse se espera lo que esté en curso, dentro de los 25 s. Si no se pudo preparar la lectura, o el turno estaba ocupado o se perdió, se reintenta al minuto; sin permiso, en el siguiente intervalo.
- **El plazo manda sobre el conteo:** lo vencido se encola, se borra y se corta en una sola transacción; si contar falla, se borra igual y se anota.
- **Un paso de borrar que falla** se anota y los demás siguen. Con la zona dañada rige la anterior o la habitual, y con los días de retención dañados, el máximo (ver «Un valor dañado»). Si no se pueden leer por una falla, esa vuelta no se pasa nada a totales, porque borra el detalle sin vuelta atrás.
- **Sin nombres cargados, sin temas o con los nombres de otra cuenta** no se clasifica a ese cliente; tampoco si un tema nombra a la persona. Si cambian con una llamada en curso, el resultado se descarta.

**Los ciclos son independientes** (`crearCiclo`): uno que falla o se cuelga no detiene a los demás. Al apagarse espera hasta 25 s lo que esté en curso y suelta lo tomado; si no alcanza, el turno vence y esa mención paga.

**Orden del apagado:** parar los ciclos (25 s), esperar los permisos a medias (`reposo()`, hasta 240 s más), desconectar de la base (5 s) y salir. Lo más largo es retirar un permiso: 128 s de envíos, esperas y comprobación en X, y hasta 20 s de socket en cada una de sus cuatro operaciones con la base (208 s). Vencidos los 240 s se anota y se sale: puede haberse perdido un permiso. **El servicio del agente necesita `stop_grace_period` de 5 minutos** cuando tenga contenedor. Una segunda señal solo avisa de que puede haber un permiso a medio guardar; la tercera termina el proceso sin esperar.

**Un mensaje no frena la cola:**
- Una sola llamada al modelo a la vez y una mención por cliente en cada ronda. Primero las que nunca fallaron y, entre ellas, la más nueva.
- Si falla la llamada al modelo o muere el proceso con una mención en el aire, esa mención paga: espera 1 minuto, luego 4, y al tercer fallo queda `por_revisar`. Un rechazo del modelo también paga. No paga si lo que falla es la configuración, el saldo o el contador, ni al apagarse el agente, salvo que se agoten los 25 s.
- Una **sonda** (un texto fijo y propio) dice si el modelo está vivo. Si falla, el ciclo para de 30 s a 5 min. Ninguna mención se toma sin que la última sonda haya pasado.
- Lo que trae órdenes escondidas, no cabe o no se descifra va a una persona, sin etiquetas.

**Qué se conserva:**
| Cuándo | Qué queda |
|---|---|
| Hasta que vence la publicación (72 h por omisión) | Las etiquetas, enlazadas a su publicación |
| Después | Postura, tema, gravedad, modelo, versión de las instrucciones y la hora sin minutos. Ningún id, plazo ni hora exacta que lleve a la publicación, a su autor o a la conversación; la fila conserva el suyo, aleatorio. Lo que no se analizó o revisó a tiempo pasa a `vencida` |
| Pasados los días de clasificación (90 previstos) | Totales por día |

**En la base** (con seguridad por fila forzada; el ingreso no tiene nada; el migrador solo entra para borrar y para cargar la persona y los temas):
| Tabla | Qué guarda | Agente | Web |
|---|---|---|---|
| `analisis_mencion` | La cola y su resultado. La base rechaza una etiqueta en lo no clasificado | Lee, inserta, cambia y borra | Lee el resultado de lo no vencido; sin turnos, fallos ni modelo |
| `analisis_total_dia` | Cuántas por día y etiqueta | Lee, inserta y suma | Nada |
| `persona_vigilada` | Nombres y cuentas adicionales, cifrados. Valen solo para la cuenta de X con que se cargaron | Lee | Solo si existe y su cuenta |

- Olvidar una publicación (`vs010_olvidar_publicacion`) borra su análisis en la misma transacción: no queda ni suma.
- Toda escritura de la cola y de los totales toma el candado `vs010:analisis:<cliente>`. Quien ya tiene `vs010:lectura` puede pedirlo; nunca al revés.
- La baja borra las tres tablas o no se confirma. `vs010_analisis_borrar` (solo el migrador) borra filas y totales, y deja la persona.

## Conexión con X
La autorización de cada cliente está en `src/conexion-x/`. El agente la usa para **entregar y renovar** el permiso al leer, y para **identificar cuentas y retirar permisos** (ciclo de conexiones). La web consulta qué cuenta está conectada, para «Ahora», y tiene las rutas para conectarla (ver «Rutas»). Todavía no hay pantalla.

**Correr el agente con una cuenta real de X necesita autorización escrita de la Dirección:** con las llaves de la app puestas llama a X por su cuenta. Preguntar qué cuenta entró cuesta hasta US$ 0,03 por conexión, y comprobar retiros no tiene tope: unas 36 veces por permiso en 7 días, cerca de US$ 0,36 en el peor caso.

**Llaves de la app:** `VIGIA_X_ID_CLIENTE` y `VIGIA_X_SECRETO_CLIENTE`, las dos o ninguna. Sin ellas el agente lo avisa una vez al arrancar, no renueva y lee con el acceso mientras viva.

**Rutas** (`src/app/api/x/`; lo de cada pedido lo arma `src/conexion-x/servidor.ts`):

| Ruta | Qué hace | Quién | Sesión |
|---|---|---|---|
| `POST empezar` | Guarda el intento y entrega la dirección de X | Cualquiera del cliente | Renueva |
| `GET retorno` | Canjea, guarda y responde 303 a `/conectar-x` | Quien empezó, con la misma sesión | Renueva |
| `POST confirmar` | Deja la cuenta conectada | Solo quien empezó | Renueva |
| `POST rechazar` | Retira una conexión a medias (`identificando` o `por_confirmar`) | Solo quien empezó | Renueva |
| `POST retirar` | Desconecta una cuenta vigente | Cualquiera del cliente | Renueva |
| `GET estado` | Lo que muestra la pantalla, en solo lectura | Cualquiera del cliente | No renueva |

- Los POST rechazan en este orden: configuración (503), origen (403), forma (400), cupo (429) y sesión. Del navegador solo entra un `id`, que tiene que ser uuid. Sin sesión o sin cliente elegido: «sin_sesion».
- El candado de cabeceras prohíbe usar la dirección del pedido; la única excepción es leer la consulta del retorno (`new URL(request.url).searchParams`), en `src/conexion-x/consulta-del-pedido.ts`: ese archivo no puede tener nada más y solo lo importa `src/conexion-x/servidor.ts`.
- Un retorno sin exactamente un `state` con la forma que genera «empezar» responde `no_vale` sin tocar la base ni la sesión.
- Un pedido que vence su plazo (10 s; el retorno, 2 min) queda anotado como avería, y también si falla después.
- `next dev` no registra la dirección del retorno (`logging.incomingRequests` en `next.config.ts`).
- El retorno llega desde X, sin `Origin`: lo protegen el `state` de un solo uso y la sesión. Su aviso sale de una lista cerrada (`AvisoRetorno`) y todas sus respuestas llevan `Cache-Control: no-store` y `Referrer-Policy: no-referrer`. Pasados 2 minutos va sin aviso y el canje sigue.
- Cupos propios, de 8 cada uno: el retorno (2 min) y las demás rutas (10 s).
- La sesión se vuelve a validar **dentro de la transacción que guarda el canje**: si se cerró o cambió de cliente, no se guarda y se retira en X.
- La web necesita `VIGIA_X_ID_CLIENTE`, `VIGIA_X_SECRETO_CLIENTE`, la clave maestra y `VIGIA_CICLO_X_DIA`. Sin cualquiera de ellas, o con una mal escrita o que no abra, `empezar` responde «sin_configurar»; la web arranca igual, y mirar el estado y desconectar siguen funcionando.

**Encendido en la web:** poner las llaves de la app en la web permite conectar cuentas reales y necesita **autorización escrita de la Dirección**. La comprobación de la clave maestra ya existe, pero, en marcha, **solo la mira el agente**: la web usa la clave que tenga en el entorno sin mirarla. Antes de atender clientes falta además el vigía externo que lea la línea del agente (ver «Los ciclos del agente»).

**Despliegue de las rutas:**
- X exige que la dirección de retorno (`VIGIA_ORIGEN` + `/api/x/retorno`) coincida exactamente con la registrada en la app. La Dirección la registra antes de conectar.
- El proxy **no registra** esa dirección (lleva el código y el `state`) ni corta el pedido antes de 2 minutos.

**Estados:** `canjeando` → `identificando` → `por_confirmar` → `vigente` → `por_retirar` → `cerrada`. Los pasos y motivos de cada rol están en `TRANSICIONES`; un disparador exige lo mismo en la base. Una conexión abierta por cliente. Solo confirma quien empezó, y la primera cuenta confirmada queda fija: cambiarla es `x:cambiar-cuenta`.

**Renovación:** la fila cuenta los envíos que pudieron llegar a X; nunca hay un tercero. Se corta por un reintento sin resolver, o por 8 rechazos seguidos **y** el acceso vencido hace más de 24 h. Estar parada no corta. Un envío que no se pudo armar no gasta el reintento. Aparte, X la cierra de inmediato si contesta `invalid_grant` al primer envío (en el reintento, se corta), o en cualquiera de los dos si los permisos que declara no son los de lectura o la renovación llega incompleta (también si un token pasa de 4.096 bytes): ahí se borra el sobre y no hay 7 días de reintentos de retiro.

**La pieza de permiso** (`crearPiezaPermiso(d)`) responde `null` pasado su plazo (1 min) o si la señal se corta durante la espera, pero la renovación sigue: quien la usa llama a `reposo()` antes de desconectar o salir. Si la señal ya venía cortada al llamar, no renueva: `obtener` entrega el acceso vivo que haya, y `renovar` solo si ya es otro que el rechazado.

**Bloqueos en la baja:** los disparadores de `cliente` corren por nombre (`cliente_baja_borra_lectura`, `cliente_baja_borra_persona`, `cliente_baja_conexion_x`): lectura, análisis y conexión. Con `vs010:conexion-x` tomado, nadie pide `vs010:lectura` ni `vs010:analisis`.

**Retiro:** X no retira un token sin `token_type_hint`. Un token cuenta como retirado solo si X escribe `revoked: true`; un 2xx ilegible o sin el campo es «no se sabe». Cada confirmación se guarda aparte (0052), con el último estado HTTP y el **nombre** del error, nunca su descripción; lo ya confirmado no se vuelve a enviar. Con las dos confirmadas, el agente pregunta a `users/me` con el acceso retirado, un solo envío por intento:
- **401** con al menos 5 minutos de vida del acceso, contados al recibirlo: cierra.
- **2xx:** el permiso sigue vivo. Se anulan las dos confirmaciones y el intento siguiente envía los dos. Desde ahí, **solo otro 2xx o un 401 cambian lo anotado**: ni un fallo ni el silencio prueban que dejó de servir.
- **Otro código, un corte o sin red:** no se sabe; se reintenta con la espera de siempre.

Si el acceso venció y X confirmó la renovación, ya no se puede comprobar: cierra a «revisar en X». Un permiso nuevo empieza sin confirmaciones. La pregunta se anota en el gasto (modo «retiro»), pero no la frenan ni los topes, ni el freno, ni un fallo del gasto. Lo que se retira al canjear o al renovar no se comprueba: queda siempre a «revisar en X». El disparador `x_autorizacion_retiro` exige estas reglas.

Al desplegar la 0052: parar el agente, migrar, aplicar `privilegios.sql` y subir el código nuevo. El agente anterior no puede cerrar un retiro con ella puesta.

Al desplegar la 0053: parar el agente, migrar, subir el código y arrancar. El agente anterior puede cambiar un 2xx anotado por un fallo, y la base dejaría pasar la baja. El comando nuevo sin la 0053 no avisa de lo que quedó por revisar en X.

Límites del retiro:
- La base exige que lo anotado sea coherente, no prueba que X lo haya contestado: un agente comprometido puede inventarlo, y una web comprometida puede guardar en el canje un permiso que no es el que X dio.
- «Revisar en X» queda en la base, en la auditoría y en `GET /api/x/estado`, pero **todavía no hay pantalla que lo muestre**. La que se haga debe mostrarlo. Ojo: un retiro puede seguir pendiente hasta 7 días antes de marcarse, y una conexión confirmada después oculta la marca de la anterior.
- La regla de «después de un 2xx» la cumple el código del agente; la base no la exige.

**Baja:** solo cuenta como enviado lo que pudo llegar a X (un corte por tiempo sí; sin red, no). Sin un envío no se abandona, salvo que el sobre guardado no abra (no hay qué enviar). A los 7 días se cierra con «revisar en X». `retirarParaBaja` responde `nada`, `retirada`, `revisar_en_x`, `pendiente` u `ocupada`; la base rechaza la baja si queda algo abierto o por retirar sin un envío. La hora del retiro la pone la base, y los datos del permiso (versión de la llave, permisos y horas del acceso) solo cambian junto con el permiso.

**En la base** (con `cliente_id` y seguridad por fila forzada; el ingreso no tiene nada):

| Tabla | Qué guarda | Web | Agente |
|---|---|---|---|
| `x_cuenta` | La cuenta fija y si es la dueña de la app | Lee e inserta, sin la marca de dueña | Lee |
| `x_intento` | Intento de un solo uso, 10 min como mucho | Inserta; lee solo `vence_en`; gasta los de su sesión con `vs010_x_tomar_intento()` y `vs010_x_olvidar_intento()` | Borra; lee cliente y plazo |
| `x_autorizacion` | La autorización y el permiso cifrado | Escribe el canje, confirma y pide retirar; **nunca lee el permiso** ni el turno | Lee y cambia; no crea ni borra |

El migrador marca dueña, cambia de cuenta, corta y borra. La auditoría `X_*` la escribe un disparador; la web y el agente no pueden escribirla.

**`cliente:baja` con X conectada:** corta la conexión, espera hasta 3 min a que el agente la retire y da de baja. La última transacción toma la fila del cliente y después `vs010:lectura`, `vs010:analisis` y `vs010:conexion-x`, en ese orden, y vuelve a mirar. Los comandos `x:*` toman los mismos tres; de ellos, solo `x:cambiar-cuenta` toma antes la fila. No llama a X.

| Cómo quedó el retiro | Sale | Qué dice |
|---|---|---|
| Retirado y comprobado | 0 | Solo el resultado |
| Cerrado sin comprobar | 0 | Revisar en X |
| Cerrado con un 2xx como último dato | 0 | X mostró el permiso vivo: el cliente tiene que quitar la app en X |
| Sin terminar a los 3 min, o el agente lo está retirando en ese momento | 1 | La conexión ya quedó cortada; qué falta; se puede repetir |
| Enviado, sin que conste que terminó | 1 | Lo mismo, y que existe `--aunque-x-no-responda`, que da la baja y deja «revisar en X» |
| Un 2xx como último dato | 1 | Se niega **con y sin la opción**, también en la base. Salidas: quitar la app en X y repetir, esperar el cierre del agente (unos 7 días como mucho) o `x:borrar-lo-leido` |

Repetirla no reenvía lo que X ya confirmó; lo no confirmado se vuelve a intentar. Repetida sobre un cliente ya de baja no cambia nada y vuelve a decir lo que quedó por revisar, leído de la auditoría: `X_CERRADA` y `X_REVISAR_EN_X` guardan el estado HTTP y la hora de la última comprobación (0053). Una baja anterior a la 0053 da «no se sabe».

**Para quien la llame:**
- Las piezas (almacén, cifrador, sesión, contador) son de un mismo cliente, o no se llama a X.
- Los estados que responden las rutas (`CuerpoEmpezarX`, `CuerpoConfirmarX`, `CuerpoRetirarX`) y los avisos del retorno necesitan su texto de pantalla.

**Límites:**
- El comando de baja no sabe si el agente está apagado: dice que se revise. Con el agente apagado, un permiso en 2xx no se cierra nunca y la baja no pasa.
- **Si la llave del cliente no abre, su baja puede tardar hasta 8 días** (7 desde que se pidió el retiro y, si la llave se dañó al final, 24 h más). La salida para los datos es `x:borrar-lo-leido`.
- Quitar la app en X puede no destrabar la baja enseguida: solo se comprueba con el acceso vigente y si X confirma otra vez los dos retiros.
- `cliente:baja` repite lo que diga la auditoría de conexiones anteriores del cliente, aunque ya se haya resuelto en X.
- Los comandos tienen 15 s por transacción: un borrado más largo falla entero y no cambia nada. Sin medir con muchas filas.
- Si el sobre no abre (dañado, o sellado con otra versión de la llave) **y la llave del cliente sí**, la conexión queda hasta 7 días por retirar y la baja espera; luego se cierra a revisar en X.
- Si el cliente no tiene llave vigente, pasa lo mismo: sus retiros se cierran a revisar en X a los 7 días de pedidos. Si la tiene y no abre, no se toca nada durante 24 h, con un aviso cada hora: puede ser la clave maestra la que está mal. Las 24 h se cuentan en memoria y vuelven a empezar si el agente se reinicia.
- **Una clave maestra con otro valor no cuenta:** solo corren las 24 h (y después los 7 días) con una versión comprobada en ese momento, según `kid_maestra`. Si no lo está o deja de estarlo, no se toca nada y se olvida lo contado, que también vive solo lo que el proceso.
- Si la versión de la clave maestra que pide la llave falta o no está comprobada, no se toca ninguna fila y se avisa cada hora. Si falta la clave maestra entera, el ciclo no arranca y se dice una sola vez, al arrancar (además de la línea de cada hora).
- Con un parámetro de gasto inválido los retiros siguen, pero lo que cuesta comprobarlos en X no queda anotado en el gasto; solo se avisa.
- Sin las llaves de la app la cola no corre: el aviso de un corte cuya respuesta se perdió tampoco sale hasta ponerlas.
- Un fallo de certificado o de TLS cuenta como enviado aunque nada llegara a X.
- Un secreto de la app mal puesto suma rechazos: con 8 y el acceso vencido hace más de 24 h, se cortan todas las conexiones que se estén leyendo. Una renovación que ya tenía un envío incierto se corta en el primer rechazo, sin esperar los 8.
- Con la web comprometida se puede fijar una cuenta sin confirmación, porque puede insertar en `x_cuenta`.
- Con la web comprometida se pueden crear miles de filas por retirar, porque el tope por hora vive en la aplicación. El agente lee una a la vez y retira hasta 10 por vuelta: los retiros y la baja de ese cliente pueden tardar mucho.
- Con la web comprometida se puede poner desde el inicio un plazo lejano, que bloquea una conexión nueva.
- Tras 8 rechazos seguidos y más de 24 h sin leer, el barrido corta sin un último intento.
- Si el primer envío de una renovación quedó incierto y el reintento recibe un 429, se corta.
- Los cortes del agente no se auditan hasta el cierre: la fila guarda motivo y hora, y queda el aviso en el registro.
- El historial de `x_autorizacion` no se purga, y `iniciada_por` y `usuario_id` no tienen índice.
- Cualquier usuario del cliente puede desconectar una cuenta vigente; confirmar y rechazar, solo quien empezó. Es regla de la aplicación, no de la base.
- La sesión se comprueba dentro de la transacción que guarda el canje, pero entre esa comprobación y confirmar la transacción quedan milisegundos. El agente identifica el permiso guardado así; si quien empezó no lo confirma, se retira al vencer, hasta unos 20 minutos después.
- Un enlace de otro sitio al retorno, con un `state` inventado de buena forma, puede renovar la sesión por inactividad; no su tope de vida.
- Si la sesión se cierra mientras X contesta, el permiso se retira en X pero la fila no se puede cerrar desde la web: queda «comprobando» hasta que vence (5 min) y pasa a «revisar en X».
- «La más reciente» es la de mayor `orden`, que pone la base.
- **Por verificar en la pantalla:** si en un iPhone, con Vigía en la pantalla de inicio, el regreso desde X llega con la misma sesión.
- Un corte al tomar la renovación (carrera rara) no deja aviso.
- **Por verificar contra X:** si retirar tumba toda la autorización, un retiro pendiente viejo mataría una reconexión de la misma cuenta, o la de otro cliente con esa cuenta.
- **Por verificar contra X:** qué contesta al retirar un token que ya no vale. Si no es `revoked: true`, un retiro repetido no llega a comprobarse: cierra a «revisar en X» al vencer el acceso o a los 7 días.
- **Por verificar contra X:** el tamaño real de sus tokens. Si pasaran de 4.096 bytes, nadie podría conectarse, y al renovar se cerraría una conexión buena.


## Avisos: a quién
Migraciones 0054, 0058 y 0060. Guarda el número de cada persona por cliente y confirma que es suyo. WhatsApp y la pantalla son otros PR.

**Todavía no se guarda ningún número real, tampoco con `aviso:cargar`,** hasta la autorización escrita de la Dirección.

- **El número** solo existe cifrado con la llave del cliente. La web lo escribe y no lo vuelve a leer: ve los dos últimos dígitos. Hoy solo celulares de Colombia (`src/avisos/numero.ts`). Las pruebas usan el prefijo `+999`, que no es de ningún país.
- **Tablas:** `aviso_aceptacion` (texto, versión y hora que pone la base), `aviso_solicitud` y `aviso_intento` (número sin confirmar y código), `aviso_destino` (solo lo confirmado), `aviso_despedida` (número anterior), `aviso_tope` (huellas para los topes, sin cliente ni persona) y `aviso_candado` (la fila que se toma para contarlos). El agente no tiene ninguna: entra por funciones, sobre su cliente activo.
- **Intentos:** a lo más 5 sin revisar por persona y cliente (el alta se rechaza) y 200 evaluados por pasada. Lo saltado no cuenta para los 200. Dos altas a la vez de la misma persona se ponen en fila: la base toma su fila de `usuario` antes de cada una.
- **Sin clave:** si la maestra no está comprobada o la llave del cliente está dañada, las solicitudes siguen `pedida`, sin gastar intento ni dejar señuelo, y pedir destinos falla (nunca responde vacío). Pedir despedidas marca las que habría entregado, lo registra y responde `sinLlave`, sin ninguna: si lanzara, se perderían las marcas.
- **Quien llame a `emitirCodigos`, `destinosDe` y `despedidasDe`** pide el llavero al vigilante en cada uso, sin guardarlo, y limita el aviso de llave no disponible a una vez por hora. Las dos que usa el ciclo «confirmar» lo cumplen; a `destinosDe` no la llama ningún ciclo.
- **Transacciones:** `emitirCodigos` abre las suyas (atender, las llaves y cada código, cada una en la suya). La purga va en la suya.
- **Candado de los topes:** es la fila de `aviso_candado`, que ningún rol de servicio lee ni toma. `emitir` y `evaluar` la toman de primero y **por ella sí se espera** (3 s como mucho); exigen `READ COMMITTED` y, si la fila falta, son un error: nunca se sigue sin candado.
- **Sin esperas:** después del candado, `emitir` y `evaluar` piden todas las filas que van a tocar (persona, cliente, solicitud y, al evaluar, intento, destino y despedidas de ese número) sin esperar (`SKIP LOCKED`). Si otro tiene una, se salta sin marcar nada y sale en la siguiente; saltado un intento, los demás de esa persona esperan a la pasada siguiente.
- **Purga (`vs010_aviso_purgar()`):** la llama el ciclo «borrar». Sin cliente activo ni llaves y sin esperar a nadie. Borra las despedidas vencidas y los topes de más de 24 h, los intentos escritos hace más de 24 h, y las solicitudes vencidas (24 h; las `por_aceptar`, 30 días) con sus intentos. La que tenga un intento tomado se deja.
- **Código:** 6 números, 10 minutos, un uso, 5 intentos. La web no recibe veredicto: lo evalúa el agente. Por persona, en todos sus clientes, 5 solicitudes o 10 fallos por hora, y 10 códigos en 24 h, señuelos incluidos (queda en «muchos»). Nada de esto toca lo ya confirmado: sigue siendo destino. En 24 h: 20 códigos por cliente, 5 códigos o 15 fallos por número y 100 en total; sobre esos topes queda un señuelo, igual a la vista, que no sale ni abre.
- **Aceptación:** cada solicitud lleva la suya; no se cambia. Apagar la conserva. **Solo la borra la baja** de la persona o del cliente.
- **Apagar** vale en todos sus clientes y responde siempre igual. Exige un cliente activo en el que la persona pueda estar.
- **Auditoría del cliente:** `AVISOS_APAGADOS` en el cliente desde el que se apagó (tenga o no avisos) y `AVISO_CONFIRMADO` en el de la solicitud, sea encender, cambiar o repetir; actor la persona y sin detalle. En los demás clientes, nada. `AVISO_HORARIO_CAMBIADO` en cada cambio de horario, igual de escueta, escrita por un disparador: la web no la puede omitir, ni escribirla sin un cambio. Encender y cambiar se distinguen solo en `auditoria_cuenta`, que ve IDC.
- **Horario:** al menos 4 horas (en la base y en `ponerHorario`) y sin cruzar la medianoche; las franjas más cortas que había pasaron a «a cualquier hora». Aquí solo se guarda y se entrega. La hora final queda fuera. A la hora de inicio se manda lo que siga vigente, alerta o corte, con la hora en que empezó; lo que ya pasó no se manda.
- **Último mensaje al número anterior:** al cambiarlo o apagar, el número viejo confirmado queda en `aviso_despedida`, 24 h como máximo. No sirve para alertas y la web no la ve. Sale uno por número, y al enviarse se borra en todos los clientes. Si falla se reintenta, con las reglas de «Avisos: enviar»; si la falla es definitiva, sale la siguiente de ese número. La baja lo borra sin mensaje. La que no abre (por su sobre o por la llave entera) queda marcada en `no_abre_en` y deja de ir primero: sale la siguiente del mismo número, y las marcadas solo si no queda otra.
- **Cargar un número:** `npm run aviso:cargar -- --cliente <id> --correo <c> --operador <c>`. El número se pregunta aparte, sin eco (o llega por la entrada estándar); necesita `VIGIA_URL_MIGRADOR` y la clave maestra. Queda por aceptar **30 días**; después la purga lo borra, con sus intentos. Pedir otro código no alarga ese plazo: el número conserva su fecha (`numero_desde`) y, pasados 30 días sin confirmarse, hay que escribirlo otra vez; la última solicitud se borra a más tardar dos días después.
- **Variable:** `VIGIA_LLAVE_AVISO_NUMERO`, solo en el agente, sin omisión.

**Permisos** (la lista exacta la exige `catalogo.test.ts`):

| Tabla | Web (`vs010_app`), solo lo suyo en el cliente de la sesión |
|---|---|
| `aviso_aceptacion` | `INSERT` (`id`, `cliente_id`, `usuario_id`, `texto_version`) |
| `aviso_solicitud` | `INSERT` (`id`, `cliente_id`, `usuario_id`, `aceptacion_id`, `numero_sobre`, `llave_version`) y `SELECT` (`id`, `cliente_id`, `usuario_id`, `aceptacion_id`, `estado`, `ultimos`, `restantes`, `pedida_en`, `vence_en`) |
| `aviso_intento` | `INSERT` (`id`, `cliente_id`, `usuario_id`, `solicitud_id`, `codigo_huella`); no los lee |
| `aviso_destino` | `SELECT` (`cliente_id`, `usuario_id`, `ultimos`, `confirmado_en`, `horario_desde`, `horario_hasta`) y `UPDATE` del horario |
| `aviso_despedida`, `aviso_tope`, `aviso_candado`, `aviso_encendido`, `aviso_envio`, `aviso_mensaje` | Nada |

La web ejecuta además `vs010_aviso_apagar()`. El texto que se acepta lo pone un disparador con `vs010_aviso_texto()`, que ningún rol de servicio ejecuta. El agente, ninguna tabla y siete funciones: `vs010_aviso_por_atender()`, `vs010_aviso_emitir()`, `vs010_aviso_evaluar()`, `vs010_aviso_destinos()`, `vs010_aviso_despedidas()`, `vs010_aviso_despedida_no_abre()` y `vs010_aviso_purgar()`, más las de «Avisos: enviar».

**Límites:**
- Una web comprometida puede apagar avisos o desviarlos a un teléfono que controle, **solo los de la persona de una sesión en uso**: con SQL metido, la de esa sesión; con el proceso tomado, cada persona cuya sesión vea.
- Quien conozca un número puede agotar sus topes y dejarlo 24 h sin códigos; con 15 fallos deja de servir también un código ya enviado. No sumar los señuelos no lo cierra.
- Quien vea en un cliente que una persona confirmó, que ya no recibe avisos y que nadie los apagó ahí, puede sospechar que lo hizo desde otra parte. No lo prueba: también se apagan por otras causas.
- Los señuelos cuentan en los 20 códigos por cliente y día: dos personas juntas todavía pueden agotar el cupo de su cliente.
- No hay tope de solicitudes que la web pueda insertar: una inundación atrasa la purga, que borra 5.000 filas por tabla y minuto, de la más vieja a la más nueva.
- Una web comprometida que deje abierta una transacción sobre una solicitud impide que se purgue, con su número, mientras la tenga abierta.
- Una web comprometida puede atrasar las confirmaciones y los códigos de las personas cuyas filas retenga (un cambio de horario abierto, por ejemplo), una o todas. Las que no retenga, de ese cliente o de otro, siguen. Con SQL metido, solo las de la persona de esa sesión; con el proceso tomado, las de cada persona cuya sesión vea.
- También puede cambiar el horario de la persona de una sesión en uso, y en la auditoría queda a nombre de ella; y llenar esa auditoría cambiándolo sin parar.
- Dejar el horario en 4 horas o apagar los avisos calla alertas; queda rastro en la auditoría.
- El horario no cruza la medianoche: quien duerme de día no puede pedir, por ejemplo, de 20:00 a 06:00.
- `vs010_aviso_despedida_cerrar()` existe en la base y **ningún rol de servicio puede ejecutarla**: borra una despedida sin decir si salió, y desde la 0060 la cierra el resultado del envío. Quitarla pide una migración.
- **Candados que aún se pueden retener.** La web ya no toma candados por nombre. Le queda `vs010:conexion-x`, con `vs010_x_candado()`, y solo el del cliente de una sesión en uso al tomarlo: con SQL metido, el de esa sesión; con el proceso tomado, el de cada persona cuya sesión vea. Lo retiene mientras dure su transacción, aunque la sesión se cierre.
- **Quien tome el agente puede frenar a cualquier cliente:** conserva `pg_advisory_xact_lock(bigint)`, porque toma así `vs010:lectura`, `vs010:analisis` y `vs010:gasto`, y con ella se toma cualquier otro: el de la conexión de cualquier cliente, el de los comandos de clave y el de las migraciones. Retener `vs010:gasto` impide reservar gasto, y no se lee. Con `vs010:lectura` no terminan el olvido de una publicación ni la baja.
- **Ni la web ni el ingreso pueden bloquear una tabla entera.** Con `UPDATE`, `DELETE` o `TRUNCATE` sobre toda una tabla, PostgreSQL deja bloquearla (`LOCK TABLE`) sin mirar la seguridad por fila. Ninguno de los dos tiene uno, tampoco el que PostgreSQL da a todos sobre la vista `pg_settings` (lo quita `preparar-base.mjs`; retenerla podría colgar un respaldo); lo cuida `bloquear-tablas.test.ts`, que recorre el catálogo. Un permiso así para ellos reabre el defecto: se hace con una función. Con los `SELECT` e `INSERT` de tabla que conservan pueden retener modos que no frenan lecturas ni escrituras, pero sí cambios de esquema: si se sospecha de la web, antes de migrar se cambia su clave y se cortan sus conexiones.
- **El agente sí puede bloquear enteras las cinco que borra:** `analisis_mencion`, `publicacion`, `publicacion_huella`, `publicacion_tercero` y `x_intento`. Quien lo tome frena con ellas a todos los clientes, también la baja.
- Con `vs010:analisis` retenido, cada vuelta del borrado espera 2 segundos una sola vez por cliente, borra lo vencido y deja para otra vuelta cortar el vínculo de lo ya analizado, pasarlo a totales, encolar lo pendiente y quitar lo olvidado. Lo que venció sin haber entrado a la cola se borra sin contarse en los totales.

## Avisos: decidir y encolar
Migración 0055. Decide cuándo hay que avisar y lo deja en cola.

- **Qué se avisa:** una **alerta**, una sola vez por pico, y un **corte** de la conexión con X. El corte también se encola al desconectar a propósito (la web o `x:cambiar-cuenta`); no se encola el de la baja. No dice por qué se cortó: ni motivo, ni cuenta, ni quién.
- **La cola** (`aviso_cola`) solo tiene tipo, hora y pico. **El pico** (`aviso_pico`), uno abierto por cliente.
- **El ciclo «avisar»** (`src/agente/avisar.ts`) usa el mismo `cargar()` y `nivelDe()` que «Ahora» y llama a `vs010_aviso_pico_anotar`. No pide X, modelo ni clave maestra. Un cliente que falla se anota una vez por hora y se reintenta al minuto.
- **Regla del pico** (en la base, con su hora). Primero: se cierra tras `max(ventana, aviso_cierre_pico_min)` sin alerta, sea cual sea el nivel, o si su última alerta quedó más de 5 minutos en el futuro.
- **Después:** «alerta» sin pico abre uno y encola; con pico, solo actualiza la hora. «Calma» lo cierra tras `max(ventana, aviso_calma_min)` sin alerta. Si no se puede decir, no abre ni cierra por calma.
- **Cambio de cuenta:** `x:cambiar-cuenta` cierra el pico abierto, así que una alerta de la cuenta nueva avisa. `x:borrar-lo-leido` no lo cierra.
- **Variables:** `VIGIA_AVISO_CIERRE_PICO_MIN` y `VIGIA_AVISO_CALMA_MIN`, de 60 a 1440, solo en el agente. Las variables que usa «Ahora» (`VIGIA_ALERTA_AUTORES`, `VIGIA_ALERTA_VENTANA_MIN` y las de zona, lectura, retención del texto, topes, pausa y ciclo) deben valer igual en la web y en el agente: con una mala, la web muestra su pantalla de error y «avisar» queda apagado.
- **Se conserva 30 días;** el pico abierto no se purga. La baja borra las dos tablas o no se confirma.
- **Permisos:** la web y el ingreso, nada (ni leer). El agente, ninguna tabla: solo `vs010_aviso_turno()`, `vs010_aviso_pico_anotar()` y `vs010_aviso_cola_purgar()`, sobre su cliente activo.
- **El corte** lo encola un disparador dentro de la misma transacción: si no se puede guardar, tampoco se corta.
- **Candados:** solo filas del cliente, ninguno global. El ciclo toma su fila de `cliente` (`FOR SHARE`, con `vs010_aviso_turno()`) antes de leer, y luego su pico abierto; la purga, las filas que borra. El corte, solo la llave foránea (`FOR KEY SHARE`).
- **Orden:** fila de `cliente`, `vs010:lectura`, `vs010:analisis`, `vs010:conexion-x` y pico. `x:cambiar-cuenta` y `cliente:baja` toman la fila primero (`FOR NO KEY UPDATE`): no frena el corte ni a la web que desconecta.
- **Mientras corre el cambio de cuenta o el final de la baja**, esperan el ciclo; en la web, elegir ese cliente, aceptar avisos, pedir un código y apagarlos; y `emitir` y `evaluar` no atienden a ese cliente: lo saltan sin esperar.
- **Esperas:** cada una, como mucho 3 s (`lock_timeout`). Una llamada puede esperar más de una vez, hasta los 5 s de la transacción.

**Límites:**
- Si alguien retiene la fila del cliente, `x:cambiar-cuenta` se rinde a los 2 segundos sin cambiar nada y hay que repetirlo.
- **Cruce de tres, casi imposible:** elegir un cliente en la web, guardar su canje con X en la misma sesión y correr `x:cambiar-cuenta` o `cliente:baja`, todo a la vez. PostgreSQL cancela a uno, sin datos a medias, y se repite.
- Una web comprometida no puede inventar, borrar ni leer avisos. Sí puede cortar una conexión vigente (sale un aviso de corte, verdadero).
- Una web comprometida **ya no calla las alertas con parámetros** (0057), pero todavía puede, y solo con una sesión en uso: reteniendo el candado de la conexión de ese cliente, apagando los avisos o estrechando el horario de la persona de una sesión en uso.
- También puede retener, de ese cliente, `vs010:conexion-x` o la fila vigente de `x_autorizacion`: no se renueva el acceso, se deja de leer sin alerta ni corte, y la baja se frena. Lo cubre el PR 7.
- Un salto del reloj de la base (más de 5 minutos hacia atrás, o más que el plazo de cierre hacia adelante) puede repetir el aviso de un pico.
- Los candados retenidos los cubre el PR 7, que avisa por la antigüedad de la última lectura sin depender de que alguien tome un candado.
- **Baja rechazada:** `cortar()` confirma `por_retirar` con motivo `baja` antes de terminar. Si la baja no se completa, el cliente sigue activo, sin lectura y sin aviso de corte. El «dejó de leer» del PR 7 tiene que cubrir este caso.

## Avisos: enviar
Migración 0060. Envía lo que hay en la cola y los códigos. **Hoy solo por un canal simulado, que no envía a nadie**, lo dice al arrancar y solo vale con `VIGIA_ENTORNO=desarrollo`. El código está en `src/agente/aviso-envio/`.

- **Tres tiempos por mensaje:** la base decide y anota «enviando» (una transacción); el canal, fuera de toda transacción y con 10 s puestos por el ciclo; y el resultado (otra). Una respuesta tardía no pisa un intento posterior.
- **Qué sale:** una alerta con su pico abierto y confirmado por «avisar» hace menos de 3 minutos; un corte si es el último y el cliente sigue desconectado. Se decide justo antes de cada envío.
- **La hora en que se confirma una conexión la pone la base** (`x_autorizacion_sella`), no la web: con una futura callaría los cortes para siempre. Las futuras que ya existieran se recortan al migrar.
- **Estreno:** `aviso_encendido` guarda la primera vez que se envió por cada canal. Los cortes anteriores no salen; un pico abierto antes espera a que «avisar» lo confirme.
- **Falla segura:** se repite a 1, 5 y 15 minutos y luego cada 30, mientras siga siendo cierto. Un número inválido, una sola vez; si la persona confirma otro número, empieza de cero.
- **No se sabe** (plazo vencido, error del canal o agente muerto a mitad): se repite una vez, la alerta a los 2 minutos y el corte a los 10. Al segundo, se detiene.
- **Un código** se envía una vez y no se guarda. Si no sale, la persona pide otro.
- **Topes, en mensajes:** por cliente y día de su zona, 60 de alerta y 10 de corte; entre todos, en 24 horas, 300 y 100. Las primeras 5 alertas de cada cliente salen aunque el total se haya gastado. Cuenta todo menos la falla segura. 60 es máximo salvo la repetición de «hoy ya no»; 300, salvo esa repetición y la reserva. Si no alcanza, sale primero a quien menos ha recibido.
- **«Hoy ya no le enviaré más mensajes»** va en el mensaje tras el cual no cabe otra ronda del cliente. Desde ahí no se le envía a esa persona nada más **de ese cliente** hasta el día siguiente, tampoco un corte. Lo de otros clientes sigue, así que la base elige entre tres frases, con el candado de los topes puesto, según en cuáles de sus otros clientes activos ya se le dijo y no ha acabado su día:
  - No recibe de otros, o en todos está callada: «Hoy ya no le enviaré más mensajes. Abra Vigía para ver cómo sigue.»
  - En ninguno está callada: «Hoy ya no le enviaré más mensajes sobre una de sus cuentas; sobre el resto, sí. Abra Vigía para ver cómo sigue.»
  - En unos sí y en otros no: «Hoy ya no le enviaré más mensajes sobre algunas de sus cuentas; sobre el resto, sí. Abra Vigía para ver cómo sigue.»
- **La repetición de esa frase:** si no se sabe si ese mensaje llegó, **se repite una vez aunque pase el tope**, ese mismo día del cliente, y cuenta: como mucho uno de más por persona y día de cada cliente. La frase se elige de nuevo, porque la primera pudo dejar de ser cierta. En otro día se arma de nuevo, con el cupo y la frase de ese día.
- **Lo que no sale deja su razón** en `aviso_envio`, de una lista cerrada, y en el registro, una vez por hora por cliente y motivo. Nunca el número, el texto, el código ni lo que responda el canal; del error de un canal, solo su clase.
- **Se borra** antes que su aviso, a los 30 días, y con la baja del cliente o de la persona, o la baja no se confirma. Lo que una baja simultánea deje lo borra la purga al minuto.
- **Candados:** cliente y pico se toman sin esperar; el número se lee sin bloquear, para que nadie pueda retenerlo. Solo se espera el de los topes, que se pide de último y solo si el mensaje cabe.
- **Variables**, solo en el agente: `VIGIA_AVISO_CANAL`, sin omisión, y `VIGIA_AVISO_TOPE_ALERTA` (60), `VIGIA_AVISO_TOPE_CORTE` (10), `VIGIA_AVISO_TOTAL_ALERTA` (300), `VIGIA_AVISO_TOTAL_CORTE` (100) y `VIGIA_AVISO_RESERVA_ALERTA` (5), de 1 a 10.000. Con una mala, «enviar» queda apagado y lo dice.
- **Permisos:** la web y el ingreso, nada. El agente, ninguna tabla y ocho funciones: `vs010_aviso_encender()`, `vs010_aviso_envio_revisar()`, `_tomar()`, `_cerrar()`, `_no_abre()` y `_sin_llave()`, `vs010_aviso_despedida_tomar()` y `_resultado()`.

**Límites:**
- Un «no se sabe» repetido puede llegar dos veces.
- Si el pico se cierra antes de repetir el «hoy ya no» que no se sabe si llegó, no se repite: esa persona puede quedar callada ese día sin saberlo.
- A quien apaga o cambia de número después de un «hoy ya no» le llega igual el mensaje de despedida al número anterior.
- A quien se le dijo «hoy ya no», sin hablar de sus otras cuentas, y ese mismo día confirma los avisos de otro cliente, le llegan los del otro.
- «Sobre el resto, sí» puede no cumplirse: otra cuenta puede haber gastado su tope, o entre todas el total, sin que a esa persona se le haya dicho.
- «Hoy ya no le enviaré más mensajes» puede no cumplirse con varias cuentas: si otra repite el suyo porque no se supo si llegó; si el que calló a otra estaba en camino y falla sin salir, esa se reintenta; y con zonas distintas, el día de otra cuenta puede acabar antes.
- El máximo real de alertas en 24 horas es el total, más la reserva de cada cliente por cada día suyo que toque esas 24 horas (cerca de su medianoche son dos), más esas repeticiones.
- Una tormenta en varios clientes puede gastar el total de todos: los demás conservan sus 5.
- Sin `VIGIA_AVISO_CANAL`, tampoco se evalúan los códigos escritos.
- Entre anotar «enviando» y la entrega pasan segundos: si ahí se apaga, hay una baja o se cierra el pico, ese mensaje ya salió.
- Quien ya estaba desconectado al encender no recibe aviso de ese corte (PR 7).
- Una alerta que termina antes de que se abra el horario de una persona no le llega; queda la razón.
- Cerca de la medianoche un cliente puede recibir lo de dos días seguidos.
- Quien cambia de número no recibe en el nuevo lo que ya salió al anterior.
- Dar de baja a un cliente o a una persona borra lo que había gastado de los topes, el del cliente incluido: ese cupo se vuelve a abrir.
- Las llaves de un cliente quedan en memoria mientras dura su pasada, también mientras responde el canal; no se guardan entre pasadas.
- **Si el reloj de la base salta unos milisegundos**, también en la medianoche, un aviso puede salir una pasada después. El tope no se abre: cada mensaje cuenta en el día que marcaba el reloj. Hacia atrás y hasta 5 minutos, la alerta espera lo que duró el salto.
- **Si salta horas, sí falla, y está pendiente de la pieza 37, antes del canal real.** Hacia adelante, al cruzar la medianoche se abre otra vez el tope del cliente, y con más de 24 horas, el de todos. Al volver, ese cliente queda sin alertas el día que ya se gastó, y a quien se le dijo «hoy ya no», hasta la medianoche equivocada. En los dos sentidos, un corte guardado con hora futura deja sin salir los siguientes hasta esa hora.
- El canal simulado gasta los mismos topes y deja filas en «enviado». El PR del canal real tiene que separarlos por canal, atrapar lo que ese canal lance al cortarlo por plazo y cubrir a quien confirma otro número mientras el anterior falla en vuelo: hoy a ese número no le saldría esa alerta.

## Despliegue
Con la 0055 y el filtro de lo vencido en «Ahora», este orden exacto: **1)** agente detenido, **2)** migrar, **3)** aplicar `prisma/privilegios.sql` y **4)** después, el código nuevo. Sin el permiso de `vence_en` en `analisis_mencion` para la web, «Ahora» falla entera.

Con la 0056 el orden es el de «Llaves por cliente»: primero la copia de los comandos, luego `clave:comprobar` donde ya haya llaves, y después web y agente. Sin comprobación, el agente arranca y borra lo vencido, pero no lee, no clasifica ni toca conexiones.

**Con la 0057**, este orden:
1. **Antes de nada, contar las filas de `parametro` por clave**, como dueño de la base y en solo lectura: `SELECT clave, jsonb_typeof(valor) AS tipo, count(*), max(octet_length(valor::text)) AS bytes FROM parametro GROUP BY 1, 2 ORDER BY 1, 2;`. Muestra también valores de un tipo raro o enormes, que harían lenta o imposible la lectura. Lo que escribió la web sigue rigiendo si vale. Si hay filas de alguna clave distinta de `temas`, **decidir antes** qué se hace con ellas.
2. Migrar.
3. Aplicar `prisma/privilegios.sql`.
4. El código nuevo.

Con la 0058: **web y agente detenidos** (rehace la lista de acciones de `auditoria` y cambia tablas que usa la web), migrar, aplicar `prisma/privilegios.sql` y después el código. El código nuevo sin la 0058 no purga ni marca despedidas; con la 0058 y el agente viejo, nadie purga.

**Con la 0059**, este orden, sin detener la web. Vale para la 0059 sola: si se despliega junto con la 0058 o la 0060, manda el de ellas, con web y agente detenidos.
1. **Primero la web nueva**, que ya manda el pase y la base anterior lo ignora. Al revés, la web anterior no vería nada.
2. Migrar. Crear el índice frena las escrituras en `sesion` (entrar, renovar, elegir cliente) mientras dura la migración; lleva tope de espera de 3 s. Si vence, la migración queda marcada como fallida: igual que con la 0011, se marca con `prisma migrate resolve --rolled-back 0059_cliente_activo_por_sesion` (con `DATABASE_URL` de `vs010_migrador`) y se vuelve a migrar.
3. Aplicar `prisma/privilegios.sql`. Hasta entonces la web conserva la lectura entera de `publicacion`.

**Reversa de la 0059**, este orden; al revés, la web anterior no ve nada:
1. Una migración nueva que restaure `vs010_cliente_actual()` (el cuerpo de la 0010) y `vs010_usuario_actual()` (el de la 0002, sin `SECURITY DEFINER` ni `search_path` propio) y quite el índice `sesion_pase_key` y la función `vs010_sesion_del_pase()`. Quitar el índice frena también las lecturas de `sesion`: lleva el mismo tope de espera de 3 s de la 0059.
2. El `prisma/privilegios.sql` del commit justo anterior a la 0059, que ya trae la 0058. **No el de la última versión desplegada:** si es de antes de la 0058, deja al agente sin permiso para purgar avisos ni marcar despedidas. Con la 0060 puesta tampoco sirve ese: le quita las funciones de «enviar». Se aplica el vigente, sin devolver nada más: la web de ese commit hace las mismas consultas a las tablas que la de hoy, así que le alcanza con las mismas columnas.
3. La web de ese mismo commit.

**El servidor de base de datos no debe anotar parámetros** (`log_parameter_max_length = 0` y `log_parameter_max_length_on_error = 0`, y sin `log_statement` que los incluya): el pase viaja como parámetro y en un registro se leería tal cual; y la huella, además de dar el pase, sirve con la clave de `vs010_app` para listar los clientes de esa sesión, cambiar de cliente y cerrarla.

Con la 0060: **web y agente detenidos** (cambia los disparadores de la conexión con X y de los códigos, donde escribe la web), migrar, aplicar `prisma/privilegios.sql` y después el código. Sin `VIGIA_AVISO_CANAL`, «enviar» y «confirmar» quedan apagados, lo dicen en el registro y los demás ciclos corren.

**Permisos justos** (sin migración, con la 0060 ya puesta), este orden:
1. La web y el agente nuevos, que ya no usan esos permisos.
2. `prisma/privilegios.sql`. Va en una sola transacción y no hay que detener nada. Antes del código, una web anterior podría pedir algo que ya no se le concede.

**Reversa**, al revés: primero el `privilegios.sql` del commit anterior, que los devuelve todos, y después, si hace falta, el código anterior. No se pierden datos. **Solo mientras no haya una migración posterior:** ese archivo empieza por quitar todo y dejaría sin permiso lo que ella agregó. Con una, se aplica el vigente y se devuelve a mano solo lo que falte.

Si va junto con la 0060, rige el orden de la 0060: con la web y el agente detenidos.

**Con la 0061**, con **web y agente detenidos**. Vale también si van juntas todas desde la 0052:
1. Si la 0057 no estaba puesta, contar antes las filas de `parametro`, como ella pide.
2. Detener la web y el agente, y actualizar la copia desde la que se corren los comandos.
3. `node scripts/preparar-base.mjs` con el código nuevo (ver «Base de desarrollo»). Hace todo lo de la base, en este orden: quita los candados por nombre, migra como `vs010_migrador` y aplica `prisma/privilegios.sql`. **Con solo `migrate deploy` y `privilegios.sql` no basta:** los candados los quita únicamente este script, y sin eso la web y el agente nuevos no arrancan.
4. Si la 0056 no estaba puesta y ya hay llaves, `clave:comprobar`.
5. El código nuevo, y arrancar.

**Reversa de la 0061.** La web anterior toma el candado de la conexión por su nombre y borra directo de `x_intento`. Sin esos permisos no puede conectar, confirmar ni desconectar X; lo demás y el agente anterior siguen. Hace falta **siempre que `preparar-base.mjs` haya corrido, aunque después fallara una migración:** los candados los quita primero. Con los dos detenidos, tras volver al código anterior y antes de arrancarlo, como superusuario y dentro de la base del producto:
```sql
GRANT EXECUTE ON FUNCTION pg_catalog.pg_advisory_xact_lock(bigint) TO vs010_app;
GRANT SELECT, DELETE ON TABLE public.x_intento TO vs010_app;
```
- El segundo solo se puede dar si la 0046 ya está; la política que lo limita a su cliente no se quitó.
- **Mientras esos permisos estén puestos vuelve el defecto entero:** una web comprometida frena a cualquier cliente. Es solo para salir del paso.
- Las tres funciones de la 0061 se quedan. No corra el `preparar-base.mjs` ni el `privilegios.sql` anteriores: quitan todo y dejarían sin permiso lo nuevo. Tampoco el `privilegios.sql` nuevo por su cuenta: quita el segundo permiso y la web anterior deja de conectar X.
- La web nueva no arranca con el primero: al volver a ella se corre otra vez el `preparar-base.mjs` nuevo, que quita los dos.

## Límites conocidos
**Qué deja de poder hacer la web con el pase (0059) y qué no:**

| Quién ataca | Antes | Con el pase |
|---|---|---|
| Un error nuestro que pase otro cliente | Lo frena `conSesion` | Lo frena también la base |
| SQL metido por la conexión de la web | Lee y escribe en **todos** los clientes | Lee y escribe **solo en el cliente de esa sesión**, salvo apagar los avisos de esa persona, que vale en todos sus clientes. Depende de `pgbouncer=true` en su conexión: sin él, alcanza también a quien la use después |
| SQL metido por la conexión de ingreso | Con la credencial de una llave abre sesiones | Como antes, con la credencial de una llave abre sesiones y puede dejar a la persona fuera subiéndole el contador; con un enlace de registro vivo registra una llave suya. No toma la sesión de quien use después la conexión ni le deja una llave: depende de `pgbouncer=true` |
| La clave de `vs010_app`, sin el proceso | Lee a **todos** | Sin una sesión en uso no lee ni escribe datos de clientes; sí puede frenar el servicio |
| Las claves de `vs010_app` **y** de `vs010_ingreso`, más la credencial de una llave | Lee a **todos** | **Lee a los clientes de esa persona;** si es administrador de IDC, a todos |
| **El proceso web entero** | Lee a **todos** | Ver abajo |

**Quien tome el proceso web entero, sin suavizar:**
- Ve la sesión de cada persona que pase mientras lo tenga. Con ella lee y cambia lo de **todos los clientes de esa persona**, hasta 8 horas.
- **Si pasa un administrador de IDC, alcanza a todos los clientes.** Queda `ENTRADA_ADMIN` por cada uno.
- Tiene la conexión de ingreso, y la base no comprueba la firma de la llave. Con la credencial de una llave que haya visto entrar **abre sesiones de esa persona sin ella y cuantas veces quiera**, hasta que se revoque. También puede dejarla fuera, subiéndole el contador. Y con un enlace de registro vivo que vea pasar, registra una llave propia.
- Tiene la clave maestra: lo cifrado que alcance a leer, lo abre.
- Lo que ya no puede: leer a un cliente si no ha visto pasar a nadie suyo ni a un administrador.

**El requisito queda cumplido contra SQL metido por la conexión de la web y contra su clave sola. No contra un proceso tomado.** Contra el SQL metido depende de `pgbouncer=true` en la conexión de `vs010_app`: sin ese parámetro no queda cumplido.

- **La web ya no lee el texto guardado de las publicaciones**, pero mientras el post siga en X puede hallarlo por el autor y la hora exacta. Sí tiene la llave del cliente, porque conectar X la necesita. Quien conecte X con el proceso tomado ve ese permiso y lee en X con él.
- **Un vacío sin error:** la base mira la sesión cuando una fila llega a la política. Una sentencia que no encuentra ninguna candidata responde vacío aunque la sesión se haya cerrado a mitad: lo mismo que respondería abierta.
- **Velocidad:** cada evaluación busca la sesión y su persona por índice, y una carga de «Ahora» hace unas treinta. Con 20.000 menciones por cliente, la mediana de «Ahora» era de 38,8 ms antes de la 0059 y de 40,2 ms con el pase. Medianas con y sin `pgbouncer=true`: «Ahora», de 50,2 a 51,8 ms contra de 39,4 a 40,4; validar la sesión, 1,63 ms contra 0,54; elegir cliente, 1,75 ms contra 0,60; en la base, entrar, 3,4 ms contra 1,1, y registrarse, 6,9 ms contra 2,2. El tope acordado para «Ahora» es 60 ms. Ese costo es fijo por carga: con pocos datos pesa más en proporción.
- **De los parámetros, hasta el PR que configura un cliente:**
  - No hay forma de cambiar el parámetro de un solo cliente ni de reparar uno dañado: zona, frecuencia y topes salen de la variable, para todos.
  - Retención del texto: si ninguna versión vale, el texto de terceros puede quedarse hasta 72 h aunque se hubiera pedido menos.
  - Retención de la clasificación dañada: el detalle se guarda hasta 365 días, hasta que se repare.
  - Un tema que nombre a la persona vigilada, o nombres que no se descifran, detienen la clasificación sin que «Ahora» diga por qué.
  - Un número enorme (`1e400`) o un JSON de más de unos 128 niveles, guardado antes de la 0057, no se puede ni leer: cuenta como falla de la base, no como valor dañado, y «Ahora» y la alerta de ese cliente fallan. Ya no se puede guardar otro; el conteo previo al despliegue lo muestra por su tamaño.
  - Con `VIGIA_TEMAS` puesta (da error a propósito) y los temas de un cliente sin ninguna versión que valga, «Ahora» no carga y su alerta no se decide. No se pone esa variable.
  - Si faltan los nombres de la persona y además hay otro ajuste dañado, «Ahora» dice que no se puede leer un ajuste y que no se analiza: las dos cosas son ciertas, pero una no causa la otra.
  - Un cero mal guardado en un tope, sin versión anterior que valga, deja gastar hasta el tope autorizado.
- **Una llave dañada en una base anterior a la comprobación no tiene salida por comando:** `clave:comprobar` no la crea mientras alguna llave viva de la versión no abra. Dar de baja a ese cliente destruye su llave, pero si tiene un retiro de X sin enviar la baja se niega, y el agente sin comprobación no lo envía: ese caso queda sin salida por comando. Solo puede darse en una base anterior a la 0056; las nuevas nacen con su comprobación.
- **Sin clave comprobada no se limpia lo vencido de las conexiones:** el agente no borra los intentos de conexión vencidos (`x_intento`) ni mueve las filas de `x_autorizacion` que vencieron. No son textos de terceros. Nada vencido vuelve a servir: la web mira la fecha al tomar un intento, guardar el canje y confirmar, y aparta la conexión abierta vencida antes de empezar otro intento. Un intento vencido de otra persona se queda en la tabla, pero ni cuenta ni sirve. Al comprobarse la clave, la ronda siguiente del agente lo limpia.
- **Si se daña la comprobación y no las llaves** (o se restaura un respaldo hecho con otra clave), se nota al arrancar. Con la clave buena y una comprobación dañada solo se arregla con una migración revisada.
- **La comprobación se revisa entera cada hora, no en cada uso:** tras restaurar una base hay que reiniciar el agente.
- **Una primera alta con la clave equivocada en una base vacía la deja fija:** la comprobación nace con esa clave y no se cambia. Por eso, tras la primera alta se mira en la línea del agente que la versión salga en `comprobadas` antes de cargar más clientes.
- **No se precarga una versión sin activarla, ni se retira del entorno una que tenga comprobación:** en los dos casos la línea queda en error. Retirar versiones es asunto de la rotación, que aún no existe y tendrá que resolverlo.
- **La base no impide que el sobre de una llave nombre otra versión que `kid_maestra`:** si nombra una sin comprobar, ese cliente queda sin leer y sin retirar, no se cierra nada y el motivo que se registra culpa a la clave maestra. Falla por el lado seguro.
- **La línea de la clave maestra todavía no la lee nadie:** el vigía externo no está construido.
- **Un texto puede gastar tiempo del modelo:** si lo tumba, la cola espera hasta tres veces por mensaje. Con lo medido (una llamada) caben unas 8 menciones por minuto entre todos los clientes.
- **Con más llegadas que capacidad se atiende lo más nuevo:** lo viejo y lo que ya falló puede vencer sin analizar. Queda contado como `vencida`.
- **El contador del modelo es en memoria y solo admite costo cero.** Un cliente sin saldo o con el contador caído no frena a los demás (se le suelta la mención y descansa un minuto), pero antes de conectar un modelo que cobre hace falta un contador que guarde en la base.
- **La hora de lo ya vencido es aproximada:** se guarda sin minutos, así que un conteo de «últimas 24 horas» puede incluir hasta una hora de más.
- **`marca`, `desde_id` y `candidata` de menciones guardan ids ajenos sin vencimiento. BLOQUEA leer datos reales de X:** antes tienen que caducar con la retención y desaparecer si se borra esa publicación por solicitud.
- **`posible_hueco` no se apaga** y guarda solo la primera fecha. Por eso, desde el primero, «Ahora» no da por completo un periodo si desde que empezó se recibieron 400 menciones o más: ahí no dice calma ni «subieron».
- **Una mención suelta que X entrega mal o que no se puede guardar** suma en `descartadas` o `apartadas` y no marca hueco: «Ahora» no la cuenta ni avisa que falta.
- **`temas` no tiene comando todavía** y la web no puede escribirlo: hasta que lo haya, ningún cliente queda configurado.
- **Si la base falla al anotar un 429 de lo propio,** se pierde la hora de espera que dio X.
- **La marca y lo propio no están atados a la cuenta de X.** Condición para quien conecte cuentas: cambiar de cuenta exige borrar antes lo leído.
- **Dos agentes vivos a la vez pueden pagar dos veces una lectura:** la agenda es de cada proceso y la marca se mira antes de tomar el turno. Se resuelve antes del segundo cliente.
- **Una lectura que no atienda la señal deja a ese cliente sin leer** hasta que acabe o se reinicie el agente; los demás siguen.
- **Una zona horaria que Node acepte y PostgreSQL no** ya no entra a la base (0057), pero puede llegar por `VIGIA_ZONA_HORARIA` y haría fallar lo que la base calcula con ella: cortar lo vencido y pasar a totales (lo vencido se borra igual, sin contarse).
- **Los controles y separadores Unicode se quitan del texto:** si separaban dos palabras, quedan pegadas, y un nombre de una sola palabra en minúsculas puede no reconocerse. U+2800 y U+FFFC quedan como un espacio: partir un nombre con ellos es como escribirlo con un espacio en medio, y no se reconoce.
- **Un tema que coincide con un alias que es palabra corriente** («Luz») detiene la clasificación de ese cliente hasta corregir la lista.
- **Las 72 h dependen de que el agente esté corriendo:** con él apagado no se borra nada, aunque la web deja de ver lo vencido al instante.
- **Una retención de 720 h no deja holgura de reloj:** si el del agente va adelantado respecto de la base, las menciones no entran. Con 72 h sobra.
- **El cliente de cada pieza es el que ella declara:** se comparan entre sí, no con el que fija su transacción.
- **Las apartadas se cuentan cada vez que se ven:** releer un tramo las suma otra vez.
- **Con las menciones leídas bien, un fallo nuestro posterior en el mismo ciclo no abre la pausa común.**
- **Una propia borrada por solicitud que siga en X puede volver** pasados los 8 días si se borra lo leído, porque la historia se trae de nuevo.
- **Una página mala persistente se vuelve a pagar en cada intento**, al ritmo de la pausa y bajo los topes, y lo que quede detrás no se lee mientras dure.
- **Quien tenga el proceso web tiene las dos conexiones** (`vs010_app` y `vs010_ingreso`). Quien use la de ingreso por su cuenta **y** conozca el identificador de una llave o la huella de un enlace vivo puede abrir sesión: que la firma sea válida lo verifica Node, no la base.
- **Cambio de cliente con pedidos simultáneos:** los pedidos con el token viejo fallan. El PR 3 tiene que saberlo.
- **Pooler:** un pooler entre la app y la base puede hacer fallar la comprobación de `session_user`, y entonces el proceso no arranca. No está probado.
- **Un comando de cuenta puede encontrar la cuenta ocupada:** falla sin cambiar nada; se sigue «Comando ocupado».
- **SIGTERM durante el arranque del agente:** si llega mientras comprueba la base, el proceso muere por la señal, no con código 0.
- **Quitar una llave es `cuenta:revocar-llaves`.** Hacerlo a mano en la base no es un camino soportado. Si la llave se sincroniza entre equipos, revocarla en Vigía es lo que corta el acceso (ver «Comandos de cuenta»).
- **El enlace de `cuenta:acceso` queda en la pantalla y en el registro de la terminal** de quien lo corre. En producción lo corre una persona, en su terminal. Quien lo reciba o lo vea puede usarlo.
- **Una inundación desde la red puede dar «ocupado»** mientras dura; frenarla le toca al proxy o a la red.
- **Dos «Vigía Social» en un equipo:** si un enlace vence o se reemplaza sin completar el registro y se emite otro, el identificador cambia y el equipo puede mostrar dos. Que el equipo reemplace la llave vieja cuando el identificador se repite es lo que dice la especificación; no se ha comprobado en un teléfono real.
- **Cambiar de dominio obliga a registrar otra vez:** una llave solo sirve para su RP ID.
- **Un solo proceso web:** con más de uno haría falta una llave de reto compartida, porque cada proceso firma con la suya. Reiniciar invalida los retos en curso y se intenta de nuevo.
- **La pantalla de registro aún no dice de quién es el enlace;** se resuelve antes del segundo cliente o de darle un enlace a alguien de fuera de IDC.
- **El tiempo de respuesta de la entrada no es constante.**
- **Los correos que se pasan a los comandos quedan en la terminal y en la lista de procesos** del equipo que los corre.
- **Una conexión cortada sin aviso puede quedarse en el pool:** sus consultas fallan al límite, con 503, hasta que el sistema la dé por muerta o se reinicie el proceso.
- **Despliegue:** los comandos de cuenta van con la migración 0021: sin ella, la purga falla y el ascenso no revoca las llaves. No se despliega el código sin la 0021. La 0021 revisa toda `auditoria_cuenta` y la bloquea mientras tanto: se aplica con la web detenida.
- **Despliegue de la 0054:** rehace las listas de acciones de `auditoria` y de `auditoria_cuenta`: revisa las dos tablas enteras y las bloquea mientras tanto. Se aplica con la web y el agente detenidos.
- **Un envío lento espera en Next, no en la ruta:** al haber proxy, Next recibe el cuerpo entero antes de pasarlo, aunque guarde solo 64 KB. Frenarlo le toca al proxy de la red.
- **La página de error general de Next se ve sin estilos y su botón no responde:** es estática y no recibe nonce.

## Guardianes del CI
| Check | Workflow | Cubre |
|---|---|---|
| `verificar_base` | `verificar-base-pr.yml` (capa común) | Base `main` y rama `work/vigia-<slug>` |
| `vigia-gate` | `.github/workflows/vigia.yml` | Exige `success` en `candado-datos-reales-010` (candado, su prueba y la de `si-hay-prisma.sh`) y `app-010` (`npm ci`, cliente de Prisma, tipos, lint, pruebas con cobertura, integración y build) |
| `frontera-010-main` | `.github/workflows/vigia-frontera.yml` | Un PR `work/vigia-*` solo toca `010-2026-VIGIA-SOCIAL/`. Corre con `pull_request_target` desde `main` y no ejecuta nada del PR |

- Los dos workflows de 010 los propuso el PR 1 de la fase A; los revisa y fusiona el Líder de Fábrica, que agrega `vigia-gate` y `frontera-010-main` al ruleset «Gate CI - main». Cualquier cambio posterior en `.github/` vuelve a ser del Líder.
- **Pruebas de navegador:** corren en `.github/workflows/vigia-navegador.yml`, trabajos `navegador-vitrina-010` y `navegador-conectada-010`, solo cuando cambia la 010 o ese archivo. Quedan fuera de `vigia-gate`, pero se ven en rojo si fallan. No suben artefactos y su registro pasa por `scripts/ci/tapar-registro.mjs`, porque es público.
- **Base de pruebas en el CI:** `app-010` levanta PostgreSQL 16 (`vigia_test`, puerto 5440) y define `DATABASE_URL` y `DATABASE_URL_TEST`. Ese usuario es superusuario del contenedor y salta la seguridad por fila: solo sirve para preparar la base. Las pruebas de aislamiento se conectan con los roles reales de cada proceso y verifican que no son superusuario ni tienen `BYPASSRLS`.
- **Pasos condicionados a la base:** «Cliente de Prisma» (`db:generate`) y «Pruebas de integración (base real)» (`test:integracion`) corren con `scripts/ci/si-hay-prisma.sh`. Sin carpeta `prisma/` se omiten con aviso; con ella, el script de npm debe existir y pasar (se fuerza `--if-present=false`).
- El CI no tiene paso de `migrate` y `.github/` es del Líder, así que `test:integracion` migra y crea los roles por sí mismo. Ya existe la base: la condición de `si-hay-prisma.sh` se puede quitar en un PR del Líder.
- **Candados con prueba por mutación:**
  - `scripts/ci/candado-datos-reales.sh` rechaza extractos, capturas, volcados (`.jsonl`, `.har`), bases, comprimidos, claves y secretos; solo se exceptúan los datos inventados `.ficticio.`. Un `.json` solo pasa en la ruta exacta `010-2026-VIGIA-SOCIAL/package.json`, `010-2026-VIGIA-SOCIAL/package-lock.json` o `010-2026-VIGIA-SOCIAL/tsconfig.json` (lista cerrada en el script; el mismo nombre en una subcarpeta no pasa) o si termina en `.ficticio.json`. `.json5`, `.jsonc`, `.geojson` y las dobles extensiones `.json.*` y `.sql.*` se rechazan, salvo con `.ficticio.`. Un `.sql` solo pasa como `prisma/migrations/<carpeta>/migration.sql` (una sola carpeta) o `prisma/privilegios.sql`, desde la raíz del producto y en minúsculas, o si termina en `.ficticio.sql`. `.txt` y `.xml` solo pasan con `.ficticio.`; `.yml` y `.yaml`, además, en la ruta exacta `010-2026-VIGIA-SOCIAL/docker-compose.yml` (`docker-compose.YML` se bloquea).
  - El mismo candado rechaza, sin excepción `.ficticio.`, toda ruta con caracteres fuera de ASCII imprimible y `áéíóúüñÁÉÍÓÚÜÑ` (espacios de ancho cero o de no separación, letras de ancho completo, emojis). Las tildes van en forma compuesta (NFC).
  - `tests/unit/infra/compose.candado.test.ts` fija nombre, puerto solo en `127.0.0.1:5440`, tope de memoria y volumen propio del compose.
  - `tests/unit/infra/integracion-guardas.candado.test.ts` exige que el script de integración se niegue, antes de conectar, si la base no es local y de pruebas de 010.
  - `tests/unit/infra/preparar-base.candado.test.ts` exige que la preparación se niegue antes de conectar (base `_test`, de otro producto o con parámetros; claves ausentes sin la señal de desarrollo o fuera de local) y que no muestre claves. `tests/integracion/desarrollo.test.ts` exige que preparar la integración no deje sin entrar a la base de desarrollo; usa bases propias (`vigia_dev_comprobacion`, `vigia_comprobacion_test`), así que corre igual en el CI.
  - `tests/unit/infra/puertos.candado.test.ts` impide quemar el puerto o dejar uno reservado como omisión, y fija la lista exacta de reservados. La protección es de la omisión, en la prueba, no en ejecución: un `VIGIA_PUERTO` explícito manda, aunque sea un puerto reservado.
  - `tests/unit/db/camino-unico.candado.test.ts`: el camino único de la sección anterior.
- **Compuerta del apagado:** `tests/integracion/agente-conexion.test.ts`, «COMPUERTA · apagar con una renovación en vuelo guarda el permiso nuevo antes de terminar».
- **Prueba del proceso real:** `tests/integracion/arranque.test.ts` lanza el agente con su base y exige el apagado limpio con SIGTERM (código 0); `tests/unit/agente/proceso.test.ts` exige que sin poder arrancar salga con código 1.
- **Las pruebas de integración que encienden el agente solo corren en el CI** o con `VIGIA_PRUEBAS_CON_AGENTE=si`: fuera fallan al cargar (`tests/unit/infra/agente-solo-en-ci.candado.test.ts`).

## Pendientes conocidos (PR 1c y PR 3)
- **Selector de clientes:** requisito antes del segundo cliente. Hoy, con cero o varios, no se puede elegir desde la web.
- **Reactivar una cuenta de baja:** no existe, y tiene que existir antes del primer cliente externo. Quien la haga debe resolver que la persona conserva su fila en `administrador_idc`: si era administradora, vuelve a serlo.
- **`cliente:alta` y `cliente:baja` siguen sin `--operador`:** su auditoría no dice qué persona corrió el comando. Los comandos `cuenta:*` sí lo piden.
- Fuerza mínima de las claves de rol fuera de desarrollo: solo se exige que existan, sean ASCII y no sean la omisión.
- Tampoco se puede retirar una relación: no hay comando ni política que deje a `vs010_migrador` borrarla.

## Prohibido
- Datos reales, nombres de clientes, cuentas de redes, secretos, negocio o legal: **este repo es público**. Pruebas y ejemplos, solo con datos inventados (`@cuenta_ejemplo`, dominios `.example`).
- La configuración de un cliente en el repo, aunque parezca inofensiva.
- Subir sin pasar antes el cruce de coincidencias sobre todas las líneas agregadas del PR.
- Tocar archivos fuera de esta carpeta. Se piden a la Fábrica, que los lleva al Líder.
- Cambios a mano en la base de producción.
- Una segunda puerta a los datos de un cliente, o una función que escriba `ENTRADA_ADMIN` fuera de `vs010_sesion_fijar_cliente()`.

---
> v0.32 · 2027-01-01 · Desarrollo Vigía · candados (0061): la web y el ingreso ya no toman candados por nombre, el de la conexión con X va por función, nadie ejecuta `vs010_olvidar_publicacion`, y la web gasta sus intentos de X con dos funciones, sin poder bloquear la tabla
> v0.31 · 2027-01-01 · Desarrollo Vigía · pruebas de navegador en el CI (`vigia-navegador.yml`), `test:e2e:conectada`, `VIGIA_URL_RECORRIDO` y filtro del registro
> v0.30 · 2027-01-01 · Desarrollo Vigía · permisos justos: la web deja de leer lo que no usa, ni ella ni el agente tocan `auditoria`, y el agente pierde `vs010_aviso_despedida_cerrar()`
> v0.29 · 2027-01-01 · Desarrollo Vigía · PR 3b de avisos (0060): ciclos «enviar» y «confirmar» con un canal simulado, topes por cliente y de todos, y la razón de lo que no sale
> v0.28 · 2027-01-01 · Desarrollo Vigía · el cliente activo lo valida la base (0059): la web presenta un pase de su sesión y no lee el texto guardado de las publicaciones
> v0.27 · 2027-01-01 · Desarrollo Vigía · PR 3a de avisos (0058): nadie espera y todo se borra; candado de topes en una fila, purga propia desde «borrar», despedida que no abre, horario de 4 h como mínimo y número sin aceptar por 30 días
> v0.26 · 2027-01-01 · Desarrollo Vigía · la configuración no puede callar las alertas (0057): la web no escribe parámetros, la base valida cada valor, uno dañado no detiene nada y se dice en «Ahora» y en el registro
> v0.25 · 2027-01-01 · Desarrollo Vigía · clave maestra comprobada (0056): comando `clave:comprobar`, vigilante del agente, línea para el vigía externo y avisos que esperan sin perder nada
> v0.24 · 2027-01-01 · Desarrollo Vigía · PR 1 de avisos: filtro único de lo vencido, pico, cola, corte y ciclo «avisar» que solo encola (0055)
> v0.23 · 2027-01-01 · Desarrollo Vigía · PR 2 de avisos (#1215), a quién: números y confirmación por código (0054)
> v0.22 · 2027-01-01 · Desarrollo Vigía · PR 4b-2, parte C: rutas para conectar, confirmar, rechazar, desconectar y mirar el estado; la sesión se valida al guardar el canje y la web lee una fila a la vez
> v0.21 · 2027-01-01 · Desarrollo Vigía · PR 4b-2, parte B: la baja espera el retiro de X y se niega con un permiso vivo (0053), y comandos `x:duena`, `x:cambiar-cuenta` y `x:borrar-lo-leido`
> v0.20 · 2027-01-01 · Desarrollo Vigía · PR 4b-2, parte A: ciclo de conexiones del agente (identifica cuentas y retira permisos), cola de una fila a la vez, llave del cliente y clave maestra por separado, y plazo del apagado
> v0.19 · 2027-01-01 · Desarrollo Vigía · PR 4c (E1-PR4c): el retiro de X dice la clase de token, guarda cada confirmación por separado (0052) y se comprueba con `users/me` antes de cerrar
> v0.18 · 2026-12-31 · Desarrollo Vigía · el agente con la conexión con X (lee y renueva), orden y plazos del apagado, hallazgos de revisión en la lectura, el borrado y el texto, y sus límites
> v0.17 · 2026-12-31 · Desarrollo Vigía · PR 4b, primera parte (E1-PR4b): tablas y almacenes de la conexión con X (0046 a 0049), renovación, retiro y baja, y sus límites
> v0.16 · 2026-12-31 · Desarrollo Vigía · PR 5b (E1-PR5b): lectura de X (tablas y permisos, plazos, dos pausas, páginas, apartadas, avisos, borrado y baja) y sus límites
> v0.15 · 2026-12-31 · Desarrollo Vigía · PR 5a (E1-PR5a): gasto de X en la base (tablas, contador, gasto previo, topes del ciclo y de lo propio, parámetros que solo aprietan), estado de la lectura y de la pantalla, y lo que no se entiende de X dado por gastado
> v0.14 · 2026-12-31 · Desarrollo Vigía · PR 1c (E1-PR1c), T7: comandos de cuenta de llaves, baja y purga; ascenso revoca llaves; «Comando ocupado»; pendientes al día
> v0.12 · 2026-12-31 · Desarrollo Vigía · PR 1a (E1-PR1a): `usuario` sin clave y correo ASCII; `vs010_ingreso` y sus plazos; sesión por huella con topes en la base; camino único con `conSesion`; rol y base al arrancar; retirada de `vs010_entrar_cliente`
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
> v0.13 · 2026-12-31 · Desarrollo Vigía · PR 1b (E1-PR1b): llaves de acceso, `VIGIA_RP_ID` y `VIGIA_ORIGEN`, rol de ingreso al arrancar, `cuenta:alta-admin` y `cuenta:acceso`, plazos de las esperas, cierre de la sesión anterior del navegador y límites puestos al día
