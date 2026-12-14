# AGENTS.md · 009 · CEREBRO IDC

Centro de operación web de IDC, **público y de solo lectura**. Muestra el flujo de la operación: entre qué roles van los mensajes (nunca su texto), el estado de cada rol, los commits del día y la salud de los productos. La fase 1 es una sola página, «Control de operación»: cabecera de estado, mapa del flujo, consola de eventos de las últimas 24 horas y versión para celular. No tiene acciones, inicio de sesión ni búsqueda.

El producto (contexto, especificación, FORMA y plan de despliegue) vive en la gestión de 009, que es privada. Lo que manda sobre qué sale a la página es la **especificación §4 (lista positiva)**, y el texto exacto de la pantalla es la **FORMA**. Lo que no está ahí no se construye.

## Stack
- **Página:** archivos estáticos (HTML, CSS y JavaScript), sin construcción, sin servidor y **sin dependencias en tiempo de ejecución**. Se publica en Cloudflare Pages por subida directa, sin integración con Git. La página solo pide su propia foto, al mismo origen.
- **Foto:** un JSON de esquema cerrado (`esquema: "cerebro-1"`), con valores de listas cerradas, formatos fijos y rangos. Es lo único que cambia entre publicaciones.
- **Validador único:** un solo módulo que usan el recolector, el que publica y la página. Ningún componente tiene su propia validación.
- **Recolector:** proceso del Mac que lee las fuentes, deriva la foto (nunca copia texto de una fuente) y la pasa por la compuerta. Lo programa la capa común; en este repo no se programa nada.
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
El repo es público y la página también. Por eso todo va por **lista positiva**, nunca por lista de prohibidos.
- **Lista positiva:** la foto solo lleva los campos de la especificación §4, con valores de listas cerradas, números con rango, horas o fechas. Todo en ASCII, sin campos adicionales ni claves duplicadas, y 64 KB como máximo.
- **Nunca sale:** texto de los mensajes, mensajes de commit, autores, hashes, versiones, nombres de personas (el dueño es «Dirección»), montos, datos de 008, rutas, servidores, puertos, sesiones, llaves ni tokens.
- **Compuerta antes de publicar:** derivar (nunca copiar) → esquema cerrado → los detectores de datos reales de 008 → entrega atómica. Quien publica revalida la foto, arma el sitio desde un manifiesto cerrado y solo entonces publica.
- **Pintar solo desde la FORMA:** cada texto se escribe con `textContent` a partir de las tablas de la FORMA. Nunca `innerHTML` con datos. Un valor fuera de las tablas muestra «No se pudo leer la foto».
- **Encabezados:** CSP `default-src 'self'` sin scripts ni estilos en línea, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer` y `X-Robots-Tag: noindex` en todas las rutas. Sin analítica ni nada de terceros; las fuentes tipográficas, si las hay, alojadas en el mismo sitio.
- **Errores:** un aviso o un error de validación lleva solo un código de una lista cerrada, nunca el valor que lo provocó.

## Datos
- **Solo datos inventados** en código, pruebas, fixtures, commits y PR. Los archivos de prueba van marcados `.ficticio.`, como en 008.
- En desarrollo, el recolector corre solo contra fuentes inventadas en carpetas temporales. La corrida contra las fuentes reales no se hace desde una rama y su salida no se versiona.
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
- Tocar carpetas o workflows de otros productos.

---
> **📋 Control del documento** · v1.0 · 2026-12-13 · Desarrollo Cerebro · creación (paso 4 del manual 02, Encargo 1 · F1), con el modelo del `AGENTS.md` de 008
