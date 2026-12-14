# AGENTS.md · 009 · CEREBRO IDC

Centro de operación web de IDC, **interno, de solo lectura y detrás de un inicio de sesión propio**. Muestra el flujo de la operación: qué hace cada agente, entre qué roles van los mensajes y su texto, las llamadas a las integraciones, los commits del día, los despliegues y la salud de los productos. Es una sola página, «Control de operación»: cabecera de estado, grafo vertical del flujo, lista cronológica de los mensajes y versión para celular. No tiene acciones ni búsqueda.

El producto (contexto, especificación, FORMA y plan de despliegue) vive en la gestión de 009, que es privada. Lo que manda sobre qué sale a la página es la **especificación §4 (lista positiva)**, y el texto exacto de la pantalla es la **FORMA**. Lo que no está ahí no se construye.

## Stack
- **Página:** archivos estáticos (HTML, CSS y JavaScript como módulos), sin construcción y **sin dependencias en tiempo de ejecución**. Solo pide su propia foto, al mismo origen.
- **Servidor (`servidor/`):** Node sin dependencias, en `127.0.0.1` del Mac, detrás de un túnel de Cloudflare. Exige sesión (usuario y clave propios, cookie) para toda ruta salvo `/login`, y sirve la página, la foto (hasta `TAMANO_MAX_BYTES` del esquema; los demás archivos, hasta 256 KiB) y `GET /eventos`: el canal en vivo (SSE) que empuja cada foto nueva (`foto` al conectar, `delta` por cada cambio, `ping` cada 15 s), con máximo 10 clientes (el 11.º recibe 503), desconexión de clientes lentos y corte al cerrar sesión o vencer la cookie. El servidor nunca lee las fuentes: vigila el `foto.json` que entrega el recolector y no empuja una foto que el validador único rechaza. **Modo temporal sin login (autorizado por Jelk, 14-12):** la opción de arranque `--login no` (apagada por omisión; solo por argumento, nunca por entorno ni archivo) sirve `/`, `/foto.json` y `/eventos` sin cookie y deja al arrancar la línea fija «aviso: servidor sin login (modo temporal autorizado)». Volver el login es quitar esa opción del plist, sin cambio de código. Con la opción, `/eventos` entrega en vivo el mismo contenido que `foto.json`, y un tercero con la dirección puede ocupar los 10 cupos (la página sigue leyendo `foto.json` cada minuto). Lo programa la capa común.
- **Foto:** un JSON de esquema cerrado (`esquema: "cerebro-2"`): estados, tipos y nodos de listas cerradas, horas y formatos fijos, y textos libres con tope de largo. Máximo 200 eventos y 1 MiB; si no cabe, se recortan primero los detalles más viejos.
- **Validador único:** un solo módulo que usan el recolector, el que publica y la página. Ningún componente tiene su propia validación.
- **Recolector:** proceso del Mac que lee las fuentes locales (BANDEJA y ODIN, commits, `sesiones.log`, las transcripciones de Claude Code de forma incremental y con topes, el plist del servidor y las carpetas de despliegue), arma la foto y la pasa por la compuerta. El comando completo de las llamadas de herramientas solo sale con `--integracion-detalle si`; por omisión (`no`) sale solo la herramienta y su objetivo. La herramienta de Bash, de telegram y los subcomandos salen de listas cerradas; la de MCP es el nombre que fija el servidor MCP, cortado a su tope, sin lista cerrada. El objetivo sale solo con formas estrictas y acotadas. Límite que queda (declarado, severidad BAJA): un valor con la forma de un nombre real sale tal cual, y no se distingue de uno: owner (hasta 39) y repo (hasta 100), un segmento de un endpoint de `gh api` (hasta 40), un host de ssh con forma de dominio o IPv4, un alias de ssh de hasta 24 caracteres (minúsculas, cifras y guion, empezando por letra), un destinatario de MCP con forma de correo (hasta 80) o un nombre corto o id de MCP (hasta 24). Lo programa la capa común.
- **Nombres, direcciones e integraciones del recolector:**
  - **Rol del remitente y del destinatario:** se resuelve por nombre normalizado (sin tildes, sin mayúsculas y sin un sufijo final « [ref]» de 1 a 12 caracteres alfanuméricos) contra la tabla cerrada de roles, que incluye «Líder Fabrica». El remitente de un mensaje recibido se resuelve primero por el rol de su sesión de origen y después por su `from-name`. Un `from-name` de más de 120 caracteres o con caracteres de control da `null`. Lo que no resuelve sale `null`, nunca el texto crudo.
  - **Destinatario dado como dirección de sesión** (`uds:/tmp/cc-socks/<número>.sock`, formato exacto validado): se resuelve con una tabla dirección→rol que se arma en memoria en cada corrida, a partir de los mensajes recibidos que traen juntos `from`, `from-session` y `from-name`. Una dirección vista con dos roles distintos da `null`.
  - La dirección del recibido se guarda en el estado local (`sesiones.json`, versión 2, modo 600) para que la resolución dure entre corridas. La tabla no se guarda.
  - Ni la dirección ni el `from-session` llegan a la foto ni al log.
  - `para_nombre` es el nombre del rol si resuelve; si no, el texto fijo «Sin identificar» (la constante `DESTINO_SIN_NOMBRE` de `derivar.mjs`), que nunca se arma con la dirección. El esquema no cambia: `para_nombre` sigue siendo texto libre con tope.
  - **Límite declarado (BAJO):** los ids `local_…` de `from-session` no son los ids de las transcripciones. El paso «primero la sesión de origen» solo acierta si ese id tiene línea ROL; casi siempre cae al `from-name`.
  - **`--dominio-propio <dominio>`** (opcional; lo fija el Líder en la línea del recolector): un `curl` o `wget` con un argumento `http(s)://` cuyo host es ese dominio o un subdominio suyo sale como integración `cloudflare`, sin objetivo. Sin la opción, ningún `curl` es integración. Regla (3') de Fábrica Cerebro: el dominio no está en el repo (código, pruebas y documentos usan `.example`); el recolector no repite el valor de la opción en su log, en sus mensajes de error ni en el estado; en la foto, el dominio puede salir donde el comando lo trae (host de ssh, destinatario de MCP, detalle con `si`), igual que antes de la opción, que solo cambia la clasificación.
  - **Decisión de producto (A1 de seguridad, cerrado por cambio de requisito y no por código):** en palabras de la Fábrica, «el dominio es la dirección pública de la propia página»; enmascararlo dejaría sin blanco a casi todo `ssh` a un host de la organización. Un camino NUEVO por el que el valor de la opción llegue a la foto sin que el comando lo traiga sí es ALTO.
  - **Límites declarados (BAJOS):** el valor de la opción se ve en la lista de procesos (`ps`) mientras corre el recolector; `recolectar.sh` no lo repite. Un host con punto final (`<dominio>.`) o con `%2e` no se reconoce (clasificación de menos). Con `\@` en la URL, `curl` puede leer un host distinto del que lee `new URL()`; solo afecta la clasificación.
  - **Límite declarado (BAJO):** una URL del dominio puesta como valor de una opción (por ejemplo `-e https://<dominio>/` con otro destino) también cuenta como `cloudflare`. Es una clasificación de más, sin fuga; el mismo límite ya existe con telegram.
  - **Conectores de Google con UUID:** una llamada `mcp__<uuid>__<herramienta>` cuenta como `google_mcp` solo si el servidor tiene forma de UUID en minúsculas y la herramienta está en la lista cerrada de Gmail, Drive y Calendar. Sale solo el nombre de la herramienta; el UUID no llega a la foto, al estado ni al log.
  - **Un solo punto para direcciones, sesiones y UUID** (`recolector/direcciones.mjs`): un `to` que contiene `uds:`, `local_` o un UUID (con o sin guiones, en cualquier posición y sin distinguir mayúsculas) da `para` = `null` y la acción queda «SendMessage» sin destino. El UUID se quita del nombre de toda herramienta MCP antes de armar la acción, y una acción vacía queda «MCP». `paraDireccion` y `deDireccion` se guardan solo con el formato exacto.
  - **Límites declarados (BAJOS):** un `to` legítimo que contenga `local_` o 32 hexadecimales seguidos pierde su etiqueta (falla del lado seguro, sin fuga). Un UUID con otro separador (por ejemplo `_`) no se detecta; no aparece en las fuentes conocidas. Con `--integracion-detalle si`, el detalle de MCP es la entrada cruda (`JSON.stringify`) y puede llevar un UUID o un correo del dominio: el interruptor muestra el crudo por definición.
  - **Máscaras en el texto libre de la foto** (`enmascararTexto`, en `recolector/direcciones.mjs`): al ARMAR la foto, y antes de cortar al tope, el `texto` y el `detalle` de todos los eventos, la `ultima_texto` de los nodos y el `titulo` y el `cuerpo` de la bandeja reemplazan un socket (`uds:` + `/tmp/cc-socks/…sock`, o la ruta suelta) por «[dirección]», un `local_` seguido de 6 o más caracteres de [0-9A-Za-z_-] por «[sesión]» y un UUID con guiones por «[conector]». El estado guarda el texto crudo, y la foto sale limpia desde la primera corrida. No se tocan el dominio, los sha de commit ni los hexadecimales sin guiones. La lectura ya corta a 300 caracteres, así que al FINAL del texto también se enmascaran los fragmentos: un `local_` con 1 a 5 caracteres pasa a «[sesión]», y 8 hexadecimales con un guion pasan a «[conector]». `para_nombre` es el nombre canónico del rol cuando `para` resuelve.
  - **Límites declarados de las máscaras (BAJOS):** el sufijo « [ref]» de ListAgents puede verse citado en `texto` y `detalle`. Un fragmento más corto que esos al final del texto (por ejemplo, 7 hexadecimales de un UUID) no se enmascara; es un residuo sin valor. Tampoco se enmascara un prefijo de UUID pegado a un guion al final del texto (`id-12345678-1234-4`). Un `local_` suelto en prosa, o seguido de menos de 6 caracteres en medio del texto, no se toca. Un socket con la barra escapada (`\/tmp\/cc-socks\/…`) no se enmascara; hoy no llega así, porque ni `JSON.stringify` ni la foto escapan `/` (MEDIO declarado). Tampoco se enmascaran un corte dentro del prefijo del socket (deja la ruta fija, sin número), un UUID partido por un salto de línea o un espacio, ni `local%5F` codificado. En `foto.mjs`, `objetivo`, `herramienta` y `para_nombre` no pasan por `enmascararTexto`: los limpian las capas anteriores (`limitar`, `quitarUuid` y `esDireccionOSesion`). Si llega otra fuente de eventos, hay que agregarles la máscara.
  - **Límite declarado (BAJO):** si el conector agrega herramientas nuevas, la lista queda vieja y esas llamadas no encienden la caja. Es una clasificación de menos, sin fuga.
- Las herramientas de prueba y los comandos de los guardianes los fija el primer frente de código (esquema y validador) y se agregan en «Guardianes del CI».

## Cómo se trabaja: solo ECC
009 se construye **solo con ECC**, como 008. Ningún agente genérico construye, prueba ni revisa código.
1. **Orquestador** según el caso: `/orch-add-feature` (nuevo), `/orch-fix-defect` (defecto o hallazgo), `/orch-change-feature` (cambiar algo que funciona) o `/orch-refine-code` (refactor sin cambiar el comportamiento).
2. **Pasos completos:**
   - `planner` → `tdd-guide` (prueba que falla primero) → implementación;
   - `code-reviewer` + `security-reviewer` (la compuerta y el recolector siempre lo tocan), más el revisor del lenguaje;
   - `e2e-runner` si hay pantalla → `verification-loop`.
3. **Cada PR** lleva una sección **«ECC usado»** con los agentes, skills y comandos que de verdad corrieron.
4. **Ramas y staging:**
   - Rama `work/cerebro-<nombre-corto>` desde `origin/main`, en worktree propio. Base del PR: `main`.
   - Frentes en paralelo, cada uno en su worktree y sin tocar los mismos archivos.
   - Staging solo de rutas de `009-2026-CEREBRO-IDC/`. Nunca `git add -A` ni `git add .`.
5. **Merge:** con CI en verde, sin hallazgos CRÍTICOS ni ALTOS abiertos y con el visto bueno de Fábrica Cerebro. De a uno, esperando que `main` cierre en verde antes del siguiente.
6. **Producción** solo con el «publica» del dueño. Nada se publica desde una sesión de desarrollo.

## Guardianes del CI
Los pone la capa común (Líder de Fábrica): workflow `cerebro.yml` con la compuerta `cerebro-gate`, candado de frontera `cerebro-frontera.yml` y la compuerta en el ruleset «Gate CI - main». Mientras no existan, ningún PR de 009 se mergea. Los comandos para correrlos en local se agregan aquí cuando existan.

## Privacidad (regla dura)
**El repo es público; la página no.** Por decisión del dueño (especificación v0.19 y siguientes), la página muestra el contenido real sin enmascarar, y la barrera es el inicio de sesión. Por eso:
- **En el repo, solo datos inventados** (ver «Datos»). Nada de transcripciones, rutas, sesiones, ids, comandos, hosts ni llaves reales en código, pruebas, fixtures, capturas o ejemplos.
- **En la foto:** esquema cerrado, textos con tope de largo, el dueño siempre como «Dirección» y sin el comando completo de las herramientas salvo con el interruptor en `si`. Los detectores de 008 ya no forman parte de la compuerta de la foto (v0.19); siguen obligatorios sobre el repo antes de cada push.
- **Compuerta antes de entregar:** armar → esquema cerrado → entrega atómica en modo 600, sin seguir enlaces.
- **Pintar con `textContent`:** nunca `innerHTML`, `insertAdjacentHTML` ni `document.write` con datos. El SVG se arma con `createElementNS`. Un valor fuera del esquema muestra «No se pudo leer la foto».
- **Encabezados:** CSP `default-src 'self'` sin scripts ni estilos en línea, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer` y `X-Robots-Tag: noindex` en todas las rutas. Sin analítica ni nada de terceros; las fuentes tipográficas, si las hay, alojadas en el mismo sitio.
- **Errores:** un aviso o un error de validación lleva solo un código de una lista cerrada, nunca el valor que lo provocó.

## Límites de accesibilidad declarados
- **Control por voz o de interruptores por coordenadas (MEDIO):** en una línea con forma de L, el centro de su cuadro cae fuera del trazo y puede tocar la caja vecina. La lista cronológica lleva lo mismo que las líneas y se alcanza sin coordenadas. Si hace falta, el plan es envolver cada zona de foco en un `<g role="button">` con su propia zona de toque.
- **Ruido del aviso de estado (BAJO):** al cargar se anuncia «EN VIVO» una vez, y con error «SIN DATOS» puede sonar dos veces.
- **Filas del panel:** son una lista de definición (`dl > div.panel-fila > dt.panel-k + dd.panel-v`), y la relación clave-valor queda determinada por programa (1.3.1). El MEDIO de v2.4 queda cerrado en v2.6.
- **Clave larga en el panel (BAJO, anterior a v2.6):** `.panel-k` no corta palabras y la columna mide 5.5rem fija. Una clave larga puede desbordar con un zoom de texto alto (1.4.10 y 1.4.12). Las claves de hoy son cortas y fijas.
- «Rol deducido» se dice solo en el panel de la caja, con texto, igual para quien ve y para quien oye. La caja no lleva «~» ni lo dice en su nombre accesible.
- El texto de las cajas del grafo no sigue el zoom de texto del sistema (la cabecera, la lista y el panel sí lo siguen). A 320 px queda por debajo del piso de 8,5 px, que se fija a 375 px.

## Datos
- **Solo datos inventados** en código, pruebas, fixtures, commits y PR. Los archivos de prueba van marcados `.ficticio.`, como en 008.
- En desarrollo, el recolector corre solo contra fuentes inventadas en carpetas temporales. La corrida contra las fuentes reales no se hace desde una rama y su salida no se versiona. Una prueba que necesite algo con forma de llave lo arma en tiempo de ejecución, nunca como literal.
- **Antes de cada push**, los detectores de 008 sobre las líneas agregadas de **todos** los commits del PR (`git diff -U0 origin/main...HEAD -- 009-2026-CEREBRO-IDC/`). Pasa solo con 0 coincidencias y ambos conteos de referencia mayores que 0. Una salida ilegible es falla. Ningún binario. Si no pasa, no hay push.

## Lo que no se toca
- Fuera de `009-2026-CEREBRO-IDC/`: `.github/`, la raíz y los otros productos los lleva la capa común por su propia rama.
- Sin Docker, bases de datos ni servicios. En las pruebas de pantalla solo se permite un servidor estático temporal en `127.0.0.1`, que se apaga al terminar.
- Sin git hooks, sin `core.hooksPath` y sin `git config --global`. ECC vive solo en el clon de trabajo de 009, excluido de git, sin hooks y sin memoria fuera del clon.
- Sin gasto: ningún servicio, modelo en la nube ni dependencia nueva que cueste sin el sí del dueño.

## Cómo se cierra un cambio
1. Orquestador de ECC completo y «ECC usado» en el PR.
2. Detectores limpios sobre todo el PR.
3. CI en verde.
4. Visto bueno de Fábrica Cerebro y merge de a uno.
5. Estado de 009 al día en la gestión (lo lleva Fábrica Cerebro).

## Prohibido
- Secretos, datos personales, negocio o legal en el repo.
- Publicar desde una sesión de desarrollo o con una foto que no pasó la compuerta.
- Exponer la página o la foto sin el inicio de sesión, salvo con la opción temporal `--login no` autorizada por el dueño (ver «Stack»).
- Tocar carpetas o workflows de otros productos.

---
> **📋 Control del documento** · v2.7 · 2026-12-14 · Desarrollo Cerebro · por orden de Fábrica Cerebro (D4, GATE 1 de la ETAPA 2): `GET /eventos` (SSE), tope de `foto.json` y modo temporal `--login no`
> v2.6 · 2026-12-14 · Desarrollo Cerebro · por orden de Fábrica Cerebro: filas del panel como dl/dt/dd (cierra el MEDIO de 1.3.1) y BAJO de la clave larga
> v2.5 · 2026-12-14 · Desarrollo Cerebro · por orden del Líder y de Fábrica Cerebro: máscaras de dirección, sesión y conector en el texto libre de la foto, `para_nombre` canónico y sus límites
> v2.4 · 2026-12-14 · Desarrollo Cerebro · por orden del Líder y de Fábrica Cerebro: resolución de nombres y direcciones de sesión, `--dominio-propio`, conectores de Google con UUID, «rol deducido» solo en el panel y sus límites declarados
> v2.3 · 2026-12-13 · Desarrollo Cerebro · por decisión de Fábrica Cerebro (M-1 del code-reviewer): un alias de ssh de hasta 24 caracteres sale tal cual y queda en el límite declarado; límites de accesibilidad declarados (N2 y N7 del a11y-architect, texto de las cajas)
> v2.2 · 2026-12-13 · Desarrollo Cerebro · por la revisión final de seguridad: el límite declarado nombra también owner, host de ssh y destinatarios de MCP, y la herramienta de MCP no tiene lista cerrada
> v2.1 · 2026-12-13 · Desarrollo Cerebro · delta de seguridad del recolector: el primer token de Bash, la herramienta de telegram y los subcomandos salen solo de listas cerradas; endpoint de `gh api`, repo, host de ssh y blancos de MCP con formas estrictas; la frase de «por omisión» declara el límite que queda
> v2.0 · 2026-12-13 · Desarrollo Cerebro · por orden de Fábrica Cerebro (hallazgo H6 del security-reviewer): página interna con inicio de sesión, contenido real sin enmascarar (especificación v0.19+), esquema `cerebro-2`, servidor propio, interruptor `--integracion-detalle` y detectores solo sobre el repo
> v1.0 · 2026-12-13 · Desarrollo Cerebro · creación (paso 4 del manual 02, Encargo 1 · F1), con el modelo del `AGENTS.md` de 008
