# Inversiones · despliegue en producción

Cómo se despliega, se revierte, se respalda, se restaura y se cargan los datos del dueño en el **VPS de producción compartido con PI** (D-015).
- **El VPS:** x86_64, con Docker y el almacén de containerd. Proveedor, sistema y versiones: <ver ESTADO en la gestión>.
- **Marcadores.** El repo es público: las rutas y los nombres del VPS no van aquí. Sus valores están en el `ESTADO.md` privado de la gestión:
  - `<raíz>`: la carpeta base de Inversiones en el VPS, la que contiene al clon `<raíz>/repo`. <ver ESTADO en la gestión>
  - `<respaldos>`: la carpeta de los respaldos cifrados, la del CEO de PI. <ver ESTADO en la gestión>
  - `<respaldos-IDC>`: la carpeta de respaldos de IDC que la contiene. <ver ESTADO en la gestión>
  - `<servicio-del-túnel>`, `<config-del-túnel>`, `<certificado-del-túnel>` e `<id-del-túnel>`: el túnel de PI (§8). <ver ESTADO en la gestión>
- **Ningún script trae esas rutas escritas:**
  - la raíz se **deriva** de la ubicación del clon (`produccion-comun.sh`: `raiz_derivada` y sus anclas);
  - la carpeta de respaldos sale de la **configuración no secreta** `<raíz>/inv-008.conf` (§2).

**Reglas que no se negocian** (Jelk: «no tocar gesmovil ni pi, solo inversiones, ojo no puede dañar nada»):
- **Escritura: solo tres destinos.** Los scripts lo hacen cumplir: toda ruta pasa por `ruta_escribible` y cada vecina tiene su prueba en rojo.
  - `<raíz>/`, completo;
  - `/var/lock/despliegue-vps.lock`, ese archivo, que es el candado común con PI;
  - `<respaldos>/`, esa carpeta, sin subcarpetas: los respaldos cifrados.
- **Lo que nunca se toca:** la carpeta de PI, los contenedores de PI y de BI, y los de otros proyectos del VPS.
- **Docker:** solo con el proyecto `inv-008-prod`, siempre por la variable `COMPOSE`.
  - Única excepción: `docker update` de los límites de memoria (mem = memswap), sobre un contenedor que salió de `$COMPOSE` y lleva la etiqueta del proyecto (§5, «Límites de memoria»).
  - Nunca un comando global (`system prune`, `image prune -a`, `volume prune`, `stop $(docker ps -q)`).
  - Ningún comando de Docker nombra contenedores de PI, de BI ni de otros proyectos del VPS, ni siquiera para leer.
- **Sistema:** ningún script toca `ufw`, `systemctl`, `/etc/` ni el `crontab` de root.
  - El respaldo diario lo programa su propio contenedor.
  - El túnel **no lo configura ningún script**: se aplicó a mano (§8).
- **Red:**
  - desde internet solo se llega a los puertos que deja pasar ufw: <ver ESTADO en la gestión>;
  - el único puerto de Inversiones es `127.0.0.1:5008`, nunca `0.0.0.0`, y lo publica `inv-008-entrada`;
  - **la app no tiene salida a internet:** vive solo en redes `internal` (`inv-008-red-interna`, con la base, e `inv-008-red-entrada`, con la entrada) y no publica puertos;
  - **las dos redes `internal` aíslan la puerta de enlace** (`driver_opts: com.docker.network.bridge.gateway_mode_ipv4: isolated`): el puente no tiene dirección del host, así que ni la app ni la base llegan al **host** por ahí. Sin aislar, una red `internal` sí llegaba a los servicios del host por su puerta de enlace (medición en el VPS: <ver ESTADO en la gestión>; en el Mac, capas-pi.md). Necesita Docker 28 o más. `desplegar-prod.sh` revisa la opción **y su efecto** (la red sin puerta de enlace del host); el alcance real hacia el host lo probó el ensayo, el script no lo prueba;
  - la base no publica ningún puerto y vive solo en `inv-008-red-interna`;
  - con salida a internet, en `inv-008-red`, solo la entrada (para publicar) y el vigía (Telegram); y en `inv-008-red-precios`, solo el servicio de precios (§5, «El servicio de precios»).
- **Alcance de «la app sin salida»** (decisión del CEO, dicho tal cual):
  - si alguien compromete la app, no puede abrir conexiones hacia internet ni resolver nombres de afuera. Pero **sí puede sacar datos por la respuesta del túnel**: responder lo que quiera a quien le pide. «Sin salida» no impide eso;
  - `Cf-Connecting-IP` (los topes por IP) lo pone Cloudflare y la entrada lo pasa tal cual. En `127.0.0.1:5008` solo lo puede falsificar quien ya está en el host; dentro del proyecto, también un contenedor de 008 que llegue a `inv-008-entrada:5008` (hoy, el vigía, que no expone nada). Es aceptable: la barrera principal es el bloqueo por cuenta;
  - **el camino lateral al host por la puerta de enlace del puente** quedó cerrado en este mismo cambio (alcance ampliado por el CEO): las redes `internal` van aisladas. La red con salida (`inv-008-red`) no se aísla: por su puerta de enlace publica la entrada y sale el vigía.
- **Construcción:** se construye en el Mac, nunca en el VPS.

Documentos relacionados:
- [convivencia-pi.md](convivencia-pi.md): pausa (incluida la que hace PI en sus despliegues, con su propio código), memoria, criterio de corte y vigía.
- [capas-pi.md](capas-pi.md): las 12 capas de seguridad de PI, con su evidencia.

## 1 · Piezas

| Pieza | Qué es |
|---|---|
| `inv-008-app:<sha>` | La app (Next standalone). Usuario 10008, solo lectura, escucha en 5008 **sin publicar nada y sin salida a internet**. La misma imagen corre `inv-008-entrada`. |
| `inv-008-migrador:<sha>` | `prisma migrate deploy`, el guardián del esquema, los privilegios de `inv_app` y de los roles de servicio, y la matriz de privilegios (paso 4). Además corre las cargas y el acceso inicial (`tsx`, rol `inv_dueno`). Es de un solo uso. |
| `inv-008-vigia:<sha>` | Imagen mínima: alpine, sin node ni prisma. Lleva `age`, `curl`, certificados y `pg_dump` 16. La usan el vigía y el respaldo. |
| Servicios de `inv-008-prod` | Permanentes, con `restart: always`: `inv-008-db` (Postgres 16, 70:70, sin puertos, red interna), `inv-008-app` (solo redes internal), `inv-008-entrada` (el relé del túnel), `inv-008-vigia` (solo avisa), `inv-008-respaldo` (respaldo diario, `0:<gid respaldo>` sin capacidades: la excepción documentada) e `inv-008-precios` (servicio de precios, solo si la imagen del sha lo trae; §5). De un solo uso, con `restart: "no"` y `run --rm`: `inv-008-migrador`. |
| `inv-008-entrada` | **Relé TCP (capa 4)** en `node -e`, con la imagen de la app: copia bytes entre `127.0.0.1:5008` del host y `inv-008-app:5008`, sin leer el HTTP. Por eso `Cf-Connecting-IP`, el Host y las cabeceras de la app (CSP, HSTS…) pasan tal cual, sin quitar ni duplicar nada. Destino fijo (no es un relé abierto), sin variables ni secretos, sin volúmenes, 32m y 32 pids, sin log de los clientes, inactividad de 120 s y 64 conexiones como máximo. Existe porque una red `internal` no publica puertos. Su código está en el compose y lo ejecuta `tests/unit/produccion/entrada.test.ts`. |
| `<raíz>/repo` | Clon por HTTPS del repo público. De root y sin escritura para el grupo ni para otros: todo script con sudo lo revisa al empezar (§2, «Árbol de root»). |
| `<raíz>/.env.inversiones.production` | **El único archivo de producción**: root, 600, fuera de git. Plantilla sin valores: [`env-inversiones-production.example`](env-inversiones-production.example). |
| `<raíz>/inv-008.conf` | **La configuración no secreta**: una sola línea, `INV_RESPALDOS_DIR=<respaldos>`. root, 644, fuera de git. Plantilla: [`inv-008.conf.example`](inv-008.conf.example). La escribe quien despliega (§2). |
| `<raíz>/estado/` | El sha y la imagen actuales y anteriores, las mediciones, la línea base de OOM y la **marca de pausa `pausado`**. |
| `<raíz>/imagenes/` | Los `.tar` que llegan del Mac. Se conservan los del sha actual y del anterior. |
| `<raíz>/run/despliegue-inv-008.lock` | El candado de Inversiones. |
| `/var/lock/despliegue-vps.lock` | El candado común con PI. |
| `<respaldos>/` | Los `.dump.age` con su `.sha256`, `root:respaldo` en 0640, en la carpeta del CEO de PI (`root:respaldo`, 750). Su ruta sale de `inv-008.conf`. |

**La variable de todo, incluida la reversa** (los scripts la arman igual, en `armar_compose`):
```sh
B='<raíz>'   # <ver ESTADO en la gestión>
R="$(sed -n 's/^INV_RESPALDOS_DIR=//p' "$B/inv-008.conf")"
COMPOSE="env INV_RESPALDOS_DIR=$R INV_RUTA_PAUSA=$B/repo/008-2026-INVERSIONES/scripts/pausar-008.sh docker compose -p inv-008-prod -f $B/repo/008-2026-INVERSIONES/docker-compose.prod.yml --env-file $B/.env.inversiones.production"
```
- **Las dos primeras variables no son secretas y las pone el script, nunca el archivo de producción** (los scripts se niegan si este las define):
  - la carpeta de respaldos, leída de `inv-008.conf` y validada;
  - la ruta de la pausa, que va en el aviso del vigía.

  La variable de entorno manda sobre `--env-file`.
- **A mano no se valida nada:** para lo que levanta el respaldo, use los scripts.
- **Si falta `INV_RESPALDOS_DIR`,** el compose toma una ruta que no existe.
  - Todo comando interpola igual: `down`, `ps`, `exec`, `logs`.
  - Solo un `up` que cree el respaldo falla cerrado, sin crear ninguna carpeta (bind en sintaxis larga con `create_host_path: false`).
- El archivo de producción se usa **solo para interpolar**: ningún servicio usa `env_file`.
- Cada servicio declara en `environment:` únicamente sus variables:

| Servicio | Variables |
|---|---|
| app | su URL con `inv_app`, `AUTH_SECRET`, `CIFRADO_CLAVE_ACTIVA`, `CIFRADO_CLAVE_V1` y `APP_ORIGEN` |
| migrador | su URL con `inv_dueno`, las de cifrado y `APP_ORIGEN` |
| base | `POSTGRES_PASSWORD` |
| respaldo | la URL con `inv_respaldo` (`INV_RESPALDO_DATABASE_URL`, §2), la clave **pública** de `age` y el gid de `respaldo` |
| vigía | Telegram y la ruta de la pausa |
| precios | su URL con `inv_precios` (`INV_PRECIOS_DATABASE_URL`, §2); si la línea no existe, el servicio queda en espera |
| IA (`inv-008-ia`) | su URL con `inv_ia` (`INV_IA_DATABASE_URL`), el token de la app (`INV_IA_SERVICIO_TOKEN`) y la carpeta de la lista de PI; sin la URL queda en espera (§5) |

- **Límite conocido:** el valor de esas variables se ve con `docker inspect <contenedor>` (root y el grupo `docker`). Las **imágenes** no traen ninguno.

## 2 · Preparar el VPS (una sola vez)
Todo como root y todo dentro de los tres destinos permitidos.
```sh
B='<raíz>'   # <ver ESTADO en la gestión>
sudo install -d -m 755 "$B"
sudo install -d -m 700 "$B/estado" "$B/imagenes" "$B/run"
sudo git clone https://github.com/Innovadataco/productos.git "$B/repo"
sudo chmod -R go-w "$B/repo"
```
- **El clon tiene que llamarse `repo`, dentro de la raíz.** Los scripts derivan la raíz de su propia ubicación: la carpeta que contiene a `repo/008-2026-INVERSIONES`.
- **Anclas, fatales para todo script en producción:** la raíz y sus padres hasta `/` son de root, sin escritura del grupo ni de otros y sin enlaces, y el archivo de producción es de root, 600 y regular.
  - Si fallan, el script no corre (salvo `pausar-008.sh`, que sí corre, ver abajo).
  - `pausar-008.sh` no escribe nada: hace un `down` de último recurso por nombre de proyecto y sale con error («SIN marca»).

**La configuración no secreta** (`<raíz>/inv-008.conf`):
- **Cuándo:** antes del primer despliegue que la usa, y **antes de poner el clon en ese sha**.
- **Quién:** quien despliega, con sudo. No lleva secretos.
- **Lo que pasa sin ella:** `desplegar-prod.sh`, `reanudar-008.sh` y `respaldar-base.sh` se niegan («falta la configuración no secreta»). La pausa, la medición, los roles, el acceso inicial y la carga no la necesitan.
```sh
sudo sh -c 'umask 022; f=<raíz>/inv-008.conf; printf "INV_RESPALDOS_DIR=%s\n" "<respaldos>" > "$f"; chown root:root "$f"; chmod 644 "$f"'
```
**Lo que validan los scripts** (si algo no cumple, se niegan antes de tocar nada y dicen qué):
- **El archivo:** regular, de root, sin escritura del grupo ni de otros, y con exactamente una línea útil.
- **La forma de la carpeta:** ruta absoluta de caracteres `[A-Za-z0-9_./-]`, sin `//`, `.` ni `..`, y sin enlaces en ningún componente.
- **Dueño y permisos:** existe, es de root, del grupo `respaldo` (`INV_RESPALDO_GID`, nunca 0) y en **750**: el grupo lee y entra sin escribir, y nadie más. La copia diaria de IDC la baja con el usuario del grupo `respaldo`: si cambian el dueño o los permisos, esa copia se corta en silencio. Sus padres son solo de root.
- **Contenido:** solo respaldos de 008.
- **Lugar:** fuera de `<raíz>`, sin contenerla ni ser un ancestro suyo.

**El montaje del host, `nosuid,noexec`** (lo hace el CEO de PI; por ahora los scripts **solo avisan**):
- **Por qué en el host:**
  - El contenedor de respaldo escribe como root del contenedor. Un archivo setuid o ejecutable que dejara ahí, un usuario del grupo `respaldo` podría correrlo en el host.
  - Docker no aplica `nosuid` ni `noexec` a un bind: el kernel ignora esos bits en el bind inicial. El ensayo lo mostró: `rw,relatime` dentro del contenedor.
  - Aunque los aplicara, solo cubrirían la vista del contenedor.
- **Qué revisan los scripts:** `revisar_montaje_respaldos` lee con `findmnt -no OPTIONS -T <respaldos>` las opciones del montaje que contiene la carpeta, sin tocar nada.
  - Hoy, si faltan, avisa y sigue (`INV_MONTAJE_RESPALDOS_FATAL=0`).
  - Cuando el CEO de PI confirme el montaje, se cambia a 1 en un PR de una línea, y desde ahí aborta.

La carpeta se revalida antes de cada `up` que monta el respaldo. **Revisión previa, de solo lectura** (no debe imprimir nada, y el conteo debe dar 0):
```sh
R="$(sed -n 's/^INV_RESPALDOS_DIR=//p' <raíz>/inv-008.conf)"
p="$R"; while :; do sudo find "$p" -maxdepth 0 \( ! -user root -o -perm -0020 -o -perm -0002 -o -type l \) -print; [ "$p" = / ] && break; p="$(dirname "$p")"; done
sudo find "$R" -maxdepth 0 ! -group "$(getent group respaldo | cut -d: -f3)" -print
sudo find "$R" -mindepth 1 -maxdepth 1 ! -name 'inv-008-*.dump.age' ! -name 'inv-008-*.dump.age.sha256' ! -name '.inv-008-*.parcial' ! -name '.ultimo-diario' -print | wc -l
```

**Árbol de root.** Todo script con sudo, justo después de fijar el proyecto, revisa que lo que corre como root (o decide qué corre) sea solo de root (`revisar_arbol` en `produccion-comun.sh`):
- los padres de `008-2026-INVERSIONES/` hasta `/`, sin recursión: quien escribe en un padre puede cambiar la carpeta entera;
- `scripts/` completo y `docker-compose.prod.yml`: sin otro dueño, sin escritura del grupo ni de otros y sin enlaces simbólicos;
- `.git`, `.git/config` y `.git/hooks`: el despliegue corre `git status` como root, y git puede ejecutar `core.fsmonitor` o el hook `post-index-change`;
- el archivo de producción: de root y en 600;
- la configuración no secreta, si existe: de root, sin escritura del grupo ni de otros y sin enlaces (decide el único bind de escritura del respaldo).

Si algo no cumple, el script se niega y nombra las rutas. **`pausar-008.sh` solo avisa**, para no frenar un corte de emergencia (sus anclas, en cambio, sí son fatales: ver arriba).

**Límite:** un script no responde por sí mismo. Cuando la revisión corre, bash ya leyó ese script y `produccion-comun.sh`; si alguien pudo cambiarlos, también pudo quitar la revisión. Lo que sí cuida es lo que se lee después (los otros scripts, el compose y el SQL de roles), la cadena de padres y la configuración de git, ante un permiso mal puesto. La garantía de fondo es la misma de siempre: el clon lo escribe solo root.

Revisión previa, de solo lectura (no debe imprimir nada):
```sh
B='<raíz>'   # <ver ESTADO en la gestión>
p="$B/repo/008-2026-INVERSIONES"; while :; do sudo find "$p" -maxdepth 0 \( ! -user root -o -perm -0020 -o -perm -0002 -o -type l \) -print; [ "$p" = / ] && break; p="$(dirname "$p")"; done
sudo find "$B/repo/.git" -maxdepth 0 \( ! -user root -o -perm -0020 -o -perm -0002 -o -type l \) -print
sudo find "$B/repo/008-2026-INVERSIONES/scripts" "$B/repo/008-2026-INVERSIONES/docker-compose.prod.yml" "$B/repo/.git/config" "$B/repo/.git/hooks" "$B/inv-008.conf" \( ! -user root -o -perm -0020 -o -perm -0002 -o -type l \) -print
sudo find "$B/.env.inversiones.production" -maxdepth 0 \( ! -user root -o -perm -0040 -o -perm -0004 -o -perm -0020 -o -perm -0002 -o -type l \) -print
```

**La carpeta de respaldos** `<respaldos>/` ya existe y **no se toca**: la montó el CEO de PI, como `root:respaldo` en 750. Su ruta va en `inv-008.conf`.
- Los archivos de Inversiones quedan ahí `root:respaldo` en 0640, como pidió.
- Para eso, el contenedor `inv-008-respaldo` corre como `0:<gid de respaldo>`: root **del contenedor**, sin ninguna capacidad. Es la única excepción a «no root» (capas-pi.md #4).
- Lo único que hace falta es el gid numérico del grupo `respaldo`:
  ```sh
  getent group respaldo | cut -d: -f3      # → INV_RESPALDO_GID del archivo de producción
  ```

**El archivo de producción.**
- Las claves se generan en el VPS y van directo al archivo, sin pasar por la pantalla ni por el historial.
- `openssl rand -hex` deja solo letras y números, que van en la URL sin codificar. `crear-roles-prod.sh` acepta solo letras, números y `. _ ~ -`, de 32 o más caracteres.
```sh
sudo sh -c 'umask 077; f=<raíz>/.env.inversiones.production; {
  echo "INV_POSTGRES_CLAVE=$(openssl rand -hex 32)"
  echo "INV_DUENO_DATABASE_URL=postgresql://inv_dueno:$(openssl rand -hex 32)@inv-008-db:5432/inversiones?schema=public&connection_limit=3"
  echo "INV_APP_DATABASE_URL=postgresql://inv_app:$(openssl rand -hex 32)@inv-008-db:5432/inversiones?schema=public&connection_limit=5"
  echo "INV_RESPALDO_DATABASE_URL=postgresql://inv_respaldo:$(openssl rand -hex 32)@inv-008-db:5432/inversiones"
  echo "INV_AUTH_SECRET=$(openssl rand -base64 48 | tr -d "\n")"
  echo "INV_CIFRADO_CLAVE_V1=$(openssl rand -base64 32)"
  echo "APP_ORIGEN=https://inversiones.innovadataco.com"
  echo "INV_RESPALDO_GID=$(getent group respaldo | cut -d: -f3)"
} > "$f"; chown root:root "$f"; chmod 600 "$f"'
```

**Tamaño del pool de la app.** La URL de la app lleva `connection_limit=5` y la del dueño `=3`.
- Sin él, Prisma 5 abre núcleos × 2 + 1 conexiones: con 2 núcleos son 5; con 5 o más pasarían de las 10 que admite `inv_app`. Se midió en el Mac: 29 conexiones sin el parámetro (14 núcleos) y 5 con él.
- `desplegar-prod.sh` **avisa**, sin frenar el despliegue ni imprimir la URL, si la de la app no trae un `connection_limit` de 1 a 8.

Después se agregan a mano con `sudo nano`, sin pegarlas en la terminal:
- `INV_CIFRADO_CLAVE_ACTIVA`: `v<n>` (p. ej. `v1`), con su `INV_CIFRADO_CLAVE_V<n>` en el archivo (lo lee `src/cifrado/llavero.ts`, líneas 3-4);
- `INV_AGE_PUBLICA`;
- `INV_TELEGRAM_BOT_TOKEN` e `INV_TELEGRAM_CHAT_ID`: son **el mismo bot y el mismo chat de las tareas programadas** (decisión de Jelk).
  - Los pone **Jelk**, o un script que él corre, sin que pasen por el chat ni por un log.
  - La Fábrica no los lee: ni en pruebas ni en scripts se toca `~/.config/odin/`.

**`INV_PRECIOS_DATABASE_URL`, el rol `inv_precios` del servicio de precios.** **El rol existe desde que Jelk corre `crear-roles-prod.sh` una vez** (decisión del CEO): el script lo crea siempre, y la línea solo decide si entra.
- **Sin la línea,** `crear-roles-prod.sh` deja `inv_precios` **NOLOGIN y sin clave**, también si antes tenía LOGIN, y lo avisa. Quitar la línea lo desactiva; las conexiones abiertas siguen hasta que se cierren.
- **Con la línea,** le da LOGIN y su clave en una sola sentencia, por la entrada estándar. Con la línea vacía, mal formada o con la clave de otro rol, aborta antes de tocar Docker y antes de cambiar ninguna clave (todas las claves se validan antes de la primera sentencia).
- **Mientras el rol no exista** (nadie corrió el script desde este cambio), el migrador omite sus permisos con un aviso y el despliegue sigue igual: no depende de `crear-roles-prod.sh`, que maneja secretos y solo corre Jelk.
- **Formato:** `postgresql://inv_precios:<clave>@inv-008-db:5432/inversiones?connection_limit=2`, con una clave de `openssl rand -hex 32` distinta de la de cada uno de los otros cinco roles (inv_dueno, inv_app, inv_ia, inv_alertas e inv_respaldo) y de INV_POSTGRES_CLAVE, que el script no compara.
- **La agrega Jelk en el VPS, sin verla,** cuando este cambio ya esté desplegado. Agrega la línea solo si no existe, con salto de línea previo si al archivo le falta; si `openssl` falla, no escribe nada. Deja el archivo en 600:
  ```sh
  sudo sh -c 'umask 077; f=<raíz>/.env.inversiones.production; if ! grep -q "^INV_PRECIOS_DATABASE_URL=" "$f"; then k="$(openssl rand -hex 32)" && [ ${#k} -eq 64 ] || { echo "openssl falló: no se escribió nada"; exit 1; }; [ -z "$(tail -c1 "$f")" ] || echo >> "$f"; printf "INV_PRECIOS_DATABASE_URL=postgresql://inv_precios:%s@inv-008-db:5432/inversiones?connection_limit=2\n" "$k" >> "$f"; fi; chmod 600 "$f"; stat -c "%a %U" "$f"; grep -cx "INV_PRECIOS_DATABASE_URL=postgresql://inv_precios:[0-9a-f]\{64\}@inv-008-db:5432/inversiones?connection_limit=2" "$f"'
  ```
  - Debe imprimir `600 root` y `1`. La clave no sale en pantalla ni en el historial.
  - Si imprime `0`, la línea ya estaba con otro formato y el comando no la tocó. `crear-roles-prod.sh` abortaría con ella: corríjala con `sudo nano`, sin mostrar la pantalla.
- **Después,** `sudo <raíz>/repo/008-2026-INVERSIONES/scripts/crear-roles-prod.sh`. Imprime por el error estándar, cada mensaje con el prefijo `[crear-roles-prod] ` (el de `informar`): primero «levantando solo la base de …»; después las cuatro de «creando o actualizando…». La primera es para inv_dueno, inv_app e inv_precios juntos, con «claves por stdin» en plural, y dice «(con su clave; claves por stdin)» si la línea de inv_precios existe, o «(sin LOGIN; claves por stdin)» si no. Una es para inv_ia y otra para inv_alertas, con «clave por stdin» en singular, y cada una dice «con su clave» o «sin LOGIN» según su línea. Una es para inv_respaldo, siempre «con su clave», con «clave por stdin». Al final, la base imprime `roles listos:` con los 7 roles en orden alfabético (`inv_alertas, inv_app, inv_dueno, inv_ia, inv_lectura, inv_precios, inv_respaldo`); a cada rol sin LOGIN le sigue «(sin LOGIN)». `inv_lectura` siempre sale con «(sin LOGIN)». Sin la línea de `inv_precios`, sale «inv_precios (sin LOGIN)» en ese final y «(sin LOGIN; claves por stdin)» en su mensaje. Después sale «listo».
- **Los permisos de tablas llegan con el siguiente despliegue que corra el migrador** (no con `--sin-migrar`): los da `privilegios.sql`, y la matriz de privilegios (paso 4 del migrador, §5) comprueba después que quedaron justo los esperados. Hasta entonces `inv_precios` no lee nada.
- **Lo que puede escribir lo acotan disparadores** (migración `20261121231049_precios_integridad`, para todo rol que no sea dueño de las tablas):
  - un cierre VERIFICADO solo si cuadra (±1 %) con la certificación de A&V de ese día, y con su referencia y su desviación exactas;
  - solo la fuente del servicio (`yahoo` o la SFC), sin precios ni valores fuera del rango del código (también NaN) ni días futuros;
  - `traidoEn` y `reemplazadoEn` los pone la base; solo se retira un vigente, nunca se reabre, se vuelve a fechar ni se borra.
  - el guardián del esquema detiene el despliegue si `inv_app` o `inv_precios` llegan a ser miembros del dueño de esas tablas (eso los eximiría).
  - **Riesgo residual:** con su clave, un precio falso dentro del ±1 % de la valoración de A&V entra como VERIFICADO (la base lo recalcula con el precio que recibe); se pueden insertar precios falsos NO_VERIFICADO, también en días con certificación y de cualquier instrumento; retirar vigentes de cualquier fuente, también en masa y sin sucesor (la historia queda, pero la valoración se queda sin cierre), e insertar valores de unidad falsos dentro del rango de la SFC. La base no puede comparar contra Yahoo ni contra la SFC.
- **Restauración (§6):** desde que el rol existe, los respaldos traen sus GRANT, y `pg_restore --exit-on-error` se detendría en el primero si el rol faltara. Como `crear-roles-prod.sh` lo crea siempre (NOLOGIN sin la línea), la restauración ya no depende de la línea, y la restauración trimestral del Mac no necesita una URL ficticia. Se ensayó en `inv-008-prueba`: con el rol NOLOGIN, `pg_restore` sale con 0; sin el rol, se detiene.
- **Para cortarle el acceso:** quitar la línea y correr `crear-roles-prod.sh` (queda NOLOGIN y sin clave), o rotar su clave.

**`INV_RESPALDO_DATABASE_URL`, el rol `inv_respaldo` del respaldo diario.** Es **obligatoria**: `docker-compose.prod.yml` la exige (`:?`) y `crear-roles-prod.sh` aborta sin ella.
- **Quién la usa:** el contenedor `inv-008-respaldo`, que hace el `pg_dump -Fc` con este rol de solo lectura. `docker/respaldo/respaldo.sh` se niega a arrancar con otro usuario. Esto está leído en el código; **no está verificado con una base real**: esa comprobación es la prueba E5, pendiente.
- **Rol:** `crear-roles-prod.sh` lo crea siempre, con LOGIN y la clave de esa línea, y **sin membresías** (ni de `pg_read_all_data` ni de otro rol, en ningún sentido; la versión anterior a M2 sí la tenía y la entrada la quita). Su lectura es por GRANT explícitos: CONNECT en la base, USAGE en el esquema `public`, SELECT en todas las tablas y secuencias de `public` (incluida `_prisma_migrations`) y, por omisión, SELECT en las que cree `inv_dueno` (`ALTER DEFAULT PRIVILEGES`). La entrada falla cerrado si queda una membresía, si el rol puede leer `pg_authid`, si una relación no tiene exactamente SELECT o si hay algo distinto en el esquema, la base o los privilegios por omisión. `inv_respaldo` lee también las columnas con secretos (`claveHash` y `presesionHash`, que son hashes; `totpSecreto`, cifrado con AES-256-GCM, y `tokenHash` y `codigoHash`, sha256), inevitable en un volcado completo. Lo acotan el SELECT sin GRANT OPTION, la red interna y la clave del rol (archivo 600 de root; también va en el entorno del contenedor de respaldo, visible para quien tenga docker o root). El cifrado con age protege el archivo del volcado, no la clave del rol.
- **Ventana de M2:** al pasar de la versión anterior, el `REVOKE` de la membresía y los GRANT no van en una transacción única. `inv_respaldo` queda unos instantes sin lectura; por eso M2 se corre con el despliegue pausado o sin respaldo en curso.
- **Tabla creada por otro rol:** el `SELECT` por omisión de `inv_respaldo` solo alcanza lo que crea `inv_dueno` (el migrador). Si alguien crea una tabla o una secuencia a mano con otro rol (un superusuario, por ejemplo), `inv_respaldo` no la lee y el `pg_dump` diario falla cerrado con «permission denied» y sin guardar un volcado a medias. Se arregla corriendo otra vez `crear-roles-prod.sh` (da `SELECT ON ALL TABLES` y `ON ALL SEQUENCES`). Evítelo: el DDL de producción va por el migrador.
- **Formato:** `postgresql://inv_respaldo:<clave>@inv-008-db:5432/inversiones`, con una clave de `openssl rand -hex 32` distinta de la de cada uno de los otros cinco roles (inv_dueno, inv_app, inv_precios, inv_ia e inv_alertas) y de INV_POSTGRES_CLAVE, que el script no compara.
- **La agrega Jelk en el VPS, sin verla,** igual que la de `inv_precios`. Agrega la línea solo si no existe, y deja el archivo en 600:
  ```sh
  sudo sh -c 'umask 077; f=<raíz>/.env.inversiones.production; if ! grep -q "^INV_RESPALDO_DATABASE_URL=" "$f"; then k="$(openssl rand -hex 32)" && [ ${#k} -eq 64 ] || { echo "openssl falló: no se escribió nada"; exit 1; }; [ -z "$(tail -c1 "$f")" ] || echo >> "$f"; printf "INV_RESPALDO_DATABASE_URL=postgresql://inv_respaldo:%s@inv-008-db:5432/inversiones\n" "$k" >> "$f"; fi; chmod 600 "$f"; stat -c "%a %U" "$f"; grep -cx "INV_RESPALDO_DATABASE_URL=postgresql://inv_respaldo:[0-9a-f]\{64\}@inv-008-db:5432/inversiones" "$f"'
  ```
  - Debe imprimir `600 root` y `1`. La clave no sale en pantalla ni en el historial.
  - Si imprime `0`, la línea ya estaba con otro formato y el comando no la tocó. `crear-roles-prod.sh` abortaría con ella: corríjala con `sudo nano`, sin mostrar la pantalla.
- **Orden de la transición** (decidido por el Líder):
  1. agregar la línea `INV_RESPALDO_DATABASE_URL` (el comando de arriba);
  2. `sudo <raíz>/repo/008-2026-INVERSIONES/scripts/crear-roles-prod.sh`. Debe decir «creando o actualizando inv_respaldo (con su clave; clave por stdin)» y, al final, `roles listos:` con los 7 roles: `inv_alertas`, `inv_app`, `inv_dueno`, `inv_ia`, `inv_lectura`, `inv_precios` e `inv_respaldo`. Los que no tengan su línea salen con «(sin LOGIN)»;
  3. el despliegue (`desplegar-prod.sh`). Sin la línea, Compose se niega a arrancar (la variable es obligatoria con `:?`);
     - **Desde el paso 0 (§5), el paso 2 ya no es un requisito manual:** el despliegue que migra corre las funciones de `crear-roles-prod.sh` por sí mismo antes de verificar y de parar la app. Correrlo a mano antes sigue valiendo y no estorba; olvidarlo ya no deja a `inv_respaldo` sin sus GRANT ni con la membresía vieja.
  4. la rotación de `inv_dueno` (abajo, «Rotación»), **después** del despliegue. Ese despliegue recrea `inv-008-respaldo` con `inv_respaldo`; si la rotación fuera antes, el respaldo de las 02:30 fallaría.

**Clave de `age`.** `INV_AGE_PUBLICA` es la pública de la clave compartida con PI y BI (la misma que `/etc/idc-respaldos/age.pub`); 008 no genera una clave propia. La **privada** nace en el Mac y **nunca** va al VPS. Al VPS solo va la **pública** (`age1…`). Para la prueba de restauración mensual (§6), Jelk guarda la compartida en `~/.config/idc-respaldos/respaldo-idc.age.key`, con modo 600 y fuera de repos. Generar una clave nueva es la rotación de la capa común, y la registra el Líder.

**Rotación:**
- **Cuándo:** todas las claves una vez al año y ante cualquier sospecha (la de `age` es de la capa común: la registra el Líder).
- **Claves de los roles** (también la de `inv_precios`): se cambian en el archivo y se corre `crear-roles-prod.sh`.
- **Rotar la clave de `inv_dueno`** (P-13, decidido por el Líder). Va **después** del despliegue que recrea `inv-008-respaldo` con `inv_respaldo` (orden de la transición, arriba). Si se rota antes, el respaldo de las 02:30 falla: el contenedor sigue con la clave vieja.
  - **Sesión:** todo corre en **una sola sesión de root** (`sudo bash`, no `sudo -s`), para que las variables sigan vivas entre pasos. La sesión tiene que ser bash, porque `$COMPOSE` va sin comillas y lleva `[[ =~ ]]`, y en zsh `$COMPOSE` no se separa en palabras. **Ningún paso usa `exit`:** cerraría la sesión y se perdería `old`. La clave nueva y la línea vieja **nunca** van en los argumentos de un programa externo (se verían en `ps`): solo por variables de entorno, por stdin o con builtins del shell.
  - **Variables** (las mismas de la §1; se definen antes de los resguardos, porque las usan los resguardos y los pasos 2 a 4):
    ```sh
    B='<raíz>'   # <ver ESTADO en la gestión>
    R="$(sed -n 's/^INV_RESPALDOS_DIR=//p' "$B/inv-008.conf")"
    COMPOSE="env INV_RESPALDOS_DIR=$R INV_RUTA_PAUSA=$B/repo/008-2026-INVERSIONES/scripts/pausar-008.sh docker compose -p inv-008-prod -f $B/repo/008-2026-INVERSIONES/docker-compose.prod.yml --env-file $B/.env.inversiones.production"
    f="$B/.env.inversiones.production"
    ```
  - **Resguardos previos** (corren antes del paso 1 y otra vez antes del paso 4; si uno falla, no se rota). Son cuatro (los revisa resguardos_previos), y una condición a mano: no con un despliegue o una pausa en curso.
    - **Control del respaldo:** sobre el entorno del contenedor que corre, solo se imprimen dos números. `inv_respaldo` tiene que dar 1 e `inv_dueno` 0. Si `$COMPOSE ps -q inv-008-respaldo` sale vacío, no se sigue. El comando de lectura del entorno (`sh` dentro del contenedor) es por verificar en el ensayo.
    - **Sha:** `sha-actual` tiene 40 hex y es igual a la versión de `/api/salud` (`curl -fsS --max-time 10 http://127.0.0.1:5008/api/salud`, con jq, `.estado` = ok y `.version` = sha, el criterio de `salud_ok`, `scripts/desplegar-prod.sh` l.118-123). El formato del sha es el de `scripts/cargar-prod.sh` l.63-64.
    - **`migrate status`**, de solo lectura, con la misma imagen del migrador: comando por verificar en el ensayo. Si no da 0, no se rota, y lo pendiente va por `desplegar-prod.sh`.
    - **Franja:** fuera de 02:20-02:50 COT. La franja sale de INV_RESPALDO_HORA (por omisión 0230): si esa hora cambia, se ajusta.
    ```sh
    resguardos_previos() {
      local h sha n_resp n_dueno salud estado version
      [ -n "$($COMPOSE ps -q inv-008-respaldo)" ] || { echo "inv-008-respaldo no corre: no se rota"; return 1; }
      n_resp="$($COMPOSE exec -T inv-008-respaldo sh -c 'env | grep -c "postgresql://inv_respaldo:"; exit 0')"
      n_dueno="$($COMPOSE exec -T inv-008-respaldo sh -c 'env | grep -c "postgresql://inv_dueno:"; exit 0')"
      echo "respaldo · inv_respaldo: $n_resp · inv_dueno: $n_dueno"
      [ "$n_resp" = 1 ] && [ "$n_dueno" = 0 ] || { echo "el respaldo no usa solo inv_respaldo: no se rota"; return 1; }
      sha="$(tr -d '[:space:]' < "$B/estado/sha-actual")"
      [[ "$sha" =~ ^[0-9a-f]{40}$ ]] || { echo "sha-actual no es un sha de 40 hex: no se rota"; return 1; }
      salud="$(curl -fsS --max-time 10 http://127.0.0.1:5008/api/salud)" || { echo "/api/salud no respondió 200 en 127.0.0.1:5008: no se rota"; return 1; }
      estado="$(printf '%s' "$salud" | jq -r '.estado // empty' 2>/dev/null)" || return 1
      version="$(printf '%s' "$salud" | jq -r '.version // empty' 2>/dev/null)" || return 1
      [ "$estado" = "ok" ] && [ "$version" = "$sha" ] || { echo "/api/salud no dice ok con la versión $sha: no se rota"; return 1; }
      h="$(TZ=America/Bogota date +%H%M)"
      { [ "$h" -lt 220 ] || [ "$h" -gt 250 ]; } || { echo "franja 02:20-02:50 COT: no se rota"; return 1; }
      # migrate status: comando por verificar en el ensayo. Hasta tenerlo verificado, no se rota.
      echo "migrate status: por verificar en el ensayo: no se rota"; return 1
    }
    ```
  - Hoy resguardos_previos siempre sale 1: la rotación está bloqueada hasta el ensayo. Cómo se desbloquea: tras el ensayo se cambian solo sus dos últimas líneas por la verificación de migrate status, en un cambio con revisión ECC.
  - **Paso 1 · cambiar la clave en el archivo.** Es una función que usa `return`, no `exit`: `old` queda en la variable de la sesión para el control del paso 3. La clave nueva no se imprime ni se escribe fuera del archivo.
    ```sh
    paso1_cambiar_clave() {
      local k nueva base
      umask 077
      old="$(grep '^INV_DUENO_DATABASE_URL=' "$f")"
      [ "$(grep -c '^INV_DUENO_DATABASE_URL=' "$f")" -eq 1 ] || { unset old; echo "no hay una sola línea INV_DUENO_DATABASE_URL: no se cambió nada"; return 1; }
      [ "$(grep -cx "INV_DUENO_DATABASE_URL=postgresql://inv_dueno:[A-Za-z0-9._~-]\{32,\}@inv-008-db:5432/inversiones?schema=public&connection_limit=3" "$f")" -eq 1 ] || { unset old; echo "la línea INV_DUENO_DATABASE_URL no tiene la forma esperada: no se cambió nada"; return 1; }
      k="$(openssl rand -hex 32)" && [ ${#k} -eq 64 ] || { echo "openssl falló: no se cambió nada"; return 1; }
      base="${old%@inv-008-db*}"; base="${base%:*}"
      nueva="$base:$k@inv-008-db${old#*@inv-008-db}"
      NUEVA="$nueva" awk 'BEGIN { n = ENVIRON["NUEVA"] } /^INV_DUENO_DATABASE_URL=/ { print n; next } { print }' "$f" > "$f.nuevo" && chmod 600 "$f.nuevo" && mv "$f.nuevo" "$f" || { echo "no se pudo escribir el archivo: no se sigue"; rm -f "$f.nuevo"; return 1; }
      unset k nueva base
      stat -c "%a %U" "$f"
      grep -cx "INV_DUENO_DATABASE_URL=postgresql://inv_dueno:[0-9a-f]\{64\}@inv-008-db:5432/inversiones?schema=public&connection_limit=3" "$f"
    }
    ```
    En pantalla solo deben salir `600 root` y `1`. Si `grep -cx` da `0`, la línea nueva quedó mal. No se repite el paso 1 ni se sigue por el paso 2: se para y se consulta al Líder. old conserva la línea vieja.
    Si el paso 1 sale con «no se cambió nada» o con «no se pudo escribir el archivo», el archivo no cambió: se arregla la causa y se empieza de nuevo por los resguardos. Después del mv, el paso 1 no se repite. Si la sesión se cae después del mv, old se pierde: se sigue por el paso 2 con el archivo nuevo, y el control de la clave vieja del paso 3 queda «no hecho»; no se declara hecho, se para ahí y se consulta al Líder.
  - **Paso 2 · fijar la clave en la base.** En la misma sesión: `$B/repo/008-2026-INVERSIONES/scripts/crear-roles-prod.sh` (`ALTER ROLE inv_dueno PASSWORD`, con la clave que toma del archivo). Si falla después del `mv`, el archivo ya trae la clave nueva: se arregla la causa y se **repite el paso 2**; la sesión sigue abierta y `old` sigue viva. Mientras tanto, solo el migrador queda sin poder conectar: ni la app ni el respaldo usan `inv_dueno`.
  - **Paso 3 · controles.** Corren desde otro contenedor, **nunca** desde dentro de la base por `127.0.0.1` (una regla `trust` daría un falso «conecta»).
    1. Antes de confiar en el resultado, leer con el superusuario qué regla aplica a `inv_dueno` (patrón de `scripts/desplegar-prod.sh` l.285, `verificar_roles`):
       ```sh
       $COMPOSE exec -T inv-008-db psql -X -tA -U postgres -d inversiones -c 'SELECT line_number, type, database, user_name, address, auth_method FROM pg_hba_file_rules ORDER BY line_number;'
       ```
       Si la regla que aplica a `inv_dueno` desde esa red no pide clave, el control no prueba nada y no se da por bueno.
    2. Los dos controles, con el mismo comando, desde la imagen vigía (`--entrypoint psql`) en la red `inv-008-prod_inv-008-red-interna` (nombre por verificar en el ensayo; la imagen trae `psql`, por verificar en el ensayo). Por entorno va solo la clave: `PGPASSWORD` se saca de la línea con expansión de parámetros, va con `-e PGPASSWORD` sin valor y se hace `unset` después. La URL nunca va en los argumentos.
       - **Clave nueva:** la línea se lee del archivo a una variable. Debe conectar (`SELECT 1` da `1`, con rc 0).
       - **Clave vieja:** sale de `old`. Debe dar error de **autenticación**. Cualquier otro error (de red, de host o de imagen) no cuenta como control: se para.
    ```sh
    paso3_controles() {
      local linea_nueva imagen out rc
      imagen="inv-008-vigia:$(tr -d '[:space:]' < "$B/estado/sha-actual")"
      control_dueno() {
        docker run --rm -e PGPASSWORD --network inv-008-prod_inv-008-red-interna --entrypoint psql "$imagen" -X -tA -h inv-008-db -U inv_dueno -d inversiones -c 'SELECT 1' 2>&1
      }
      linea_nueva="$(grep '^INV_DUENO_DATABASE_URL=' "$f")"
      PGPASSWORD="${linea_nueva#*postgresql://inv_dueno:}"; PGPASSWORD="${PGPASSWORD%%@inv-008-db*}"; export PGPASSWORD
      out="$(control_dueno)"; rc=$?
      unset PGPASSWORD linea_nueva
      [ "$rc" -eq 0 ] && [ "$out" = "1" ] || { unset out; echo "la clave nueva no conecta: PARE"; return 1; }
      echo "clave nueva: conecta"
      PGPASSWORD="${old#*postgresql://inv_dueno:}"; PGPASSWORD="${PGPASSWORD%%@inv-008-db*}"; export PGPASSWORD
      out="$(control_dueno)"; rc=$?
      unset PGPASSWORD
      [ "$rc" -eq 0 ] && { unset out; echo "la clave vieja conecta: la rotación no cerró el acceso: PARE"; return 1; }
      case "$out" in
        *"password authentication failed"*)
          echo "clave vieja: error de autenticación (control OK)" ;;
        *) unset out; echo "clave vieja: otro error: no cuenta como control: PARE"; return 1 ;;
      esac
      unset out old
    }
    ```
    Si un control falla, se para con la sesión abierta y `old` viva: se corrige la causa, se repite el paso 2 y después el paso 3. El texto exacto del error de Postgres («password authentication failed») es por verificar en el ensayo.
  - **Paso 4 · migrador,** una sola vez, después del paso 2, con los cuatro resguardos de arriba (`resguardos_previos`) antes de correrlo. Es el control de que la clave nueva funciona para el migrador:
    ```sh
    INV_TAG="$(cat "$B/estado/sha-actual")" $COMPOSE run --rm -T inv-008-migrador; echo "salida: $?"
    ```
    Criterio: salida 0 (`echo "salida: $?"`), «[migrador] listo» (último aviso de `docker/migrar.sh`, tras los cuatro pasos) y «No pending migrations» (texto de Prisma, por verificar en el ensayo). Si algo falta, no se sigue: puede haber migraciones pendientes, que el migrador aplicaría.
  - **Secuencia** en una sola sesión, sin `exit`. Es una sola orden: cada paso corre solo si el anterior salió bien (&&):
    ```sh
    resguardos_previos && paso1_cambiar_clave &&
      $B/repo/008-2026-INVERSIONES/scripts/crear-roles-prod.sh &&
      paso3_controles &&
      resguardos_previos && { INV_TAG="$(cat "$B/estado/sha-actual")" $COMPOSE run --rm -T inv-008-migrador; echo "salida: $?"; }
    ```
    Si la cadena para, la salida dice en qué paso; se arregla la causa y se sigue a mano desde ese paso, con el resto de la cadena. Los pasos 1 y 3 ya dicen cuándo no se repite y cuándo se para.
  - Estado: por verificar: su ensayo en pruebas, en el despliegue del paquete E3b (Líder, 10:55:50 y 13:45:21).
- **`INV_AUTH_SECRET`:** rotarlo cierra las sesiones.
- **Claves de cifrado (`INV_CIFRADO_CLAVE_V<n>`) y el TOTP:**
  - `scripts/cifrar-existentes.ts` re-cifra `crudo` y `encargo`, pero no conoce `usuario.totpSecreto`.
  - El secreto TOTP del dueño se re-cifra con la clave activa cada vez que entra con el código de la app (y cuando enrola o regenera los códigos). Entrar con un código de recuperación no lo re-cifra.
  - Por eso **una clave vieja no se retira hasta que el dueño haya entrado con el código de la app después de rotar**.
  - Si se retira antes, el segundo factor deja de verificar. La salida es `crear-acceso-inicial.sh --email <correo> --reiniciar-totp` y enrolar de nuevo antes de 30 minutos.
- **Token de Telegram:** si se rota, se actualiza en el Mac (`~/.config/odin/`, lo hace Jelk) y en el VPS. Después se recrea solo el vigía:
  ```sh
  sudo env INV_TAG=$(sudo cat <raíz>/estado/sha-actual) $COMPOSE up -d --no-deps inv-008-vigia
  ```

## 3 · Construir y enviar (en el Mac)
1. **Elegir el sha.** Se usa el sha de `main` del merge de Inversiones. Debe tener el CI `inv` en verde, con `inv-gate` y `app-008` en *success*.
2. **Construir y guardar el tar:**
   ```sh
   git fetch origin && scripts/construir-imagen.sh <sha> --guardar ~/inv-008-envio
   ```
   - Por stdout sale el ID de `inv-008-app`; por stderr, los tres IDs, la ruta del `.tar` y su sha256.
   - El script parte de `git archive <sha>`, nunca de la carpeta de trabajo.
     - `next build` copia el `.env` de la carpeta al standalone.
     - El Dockerfile, además, falla si una imagen trae un `.env`.
   - Corre `npm audit --omit=dev --audit-level=high`.
   - Construye con `buildx --platform linux/amd64 --provenance=false --sbom=false`.
   - Verifica `org.opencontainers.image.revision == <sha>` en las tres imágenes.
   - Antes de construir mide el espacio libre del directorio de datos de Docker (`docker info`, con respaldo a `/var/lib/docker`) y se detiene con menos de 10 GB. En el Mac se detiene también si `DOCKER_HOST` o `DOCKER_CONTEXT` están definidas.
   - Después de construir, deja de cada imagen de 008 solo las 3 últimas versiones, más la recién construida, la de producción y las que use algún contenedor. Para saber cuál es la de producción, exporte `INV_TAG_PRODUCCION` con el valor de `estado/sha-actual` del VPS (el sha completo, 40 hex):
     ```sh
     INV_TAG_PRODUCCION=<contenido de estado/sha-actual del VPS> scripts/construir-imagen.sh <sha> --guardar ~/inv-008-envio
     ```
     Si la variable falta, no tiene 40 hex o la imagen de producción no existe en el Mac (las tres: app, migrador y vigía), **no limpia nada** y lo avisa; el build y el `.tar` salen igual.
3. **Enviar directo a `<raíz>/imagenes/`**, sin pasar por `/tmp`, con el usuario de SSH del VPS:
   ```sh
   rsync -a --rsync-path="sudo rsync" ~/inv-008-envio/inv-008-<sha>.tar* <usuario>@<vps>:<raíz>/imagenes/
   ```

**Integridad.** Son dos almacenes de containerd, y la imagen se compara así, sin confiar en el `.Id` entre máquinas:
- **(a) El `.tar`:** su sha256 se calcula en el Mac y se verifica en el VPS antes de `docker load`. Lo hace `--cargar`. En el Mac, `docker save` dio el mismo sha256 dos veces.
- **(b) El `manifest.json` del `.tar`:** debe traer solo `inv-008-app`, `inv-008-migrador` e `inv-008-vigia` del mismo sha.
- **(c) El disco:** debe haber 15 GB más dos veces el tamaño del `.tar` libres.
- **(d) Las imágenes:** las tres deben tener `revision == <sha>`.
- **(e) El contenedor:** `docker inspect` de la app debe dar `.Image` igual a la imagen cargada.

## 4 · Primer despliegue (en el VPS, en este orden)
0. **Escribir `<raíz>/inv-008.conf`** (§2), si todavía no existe.
1. **Poner el clon en el sha:**
   ```sh
   sudo git -C <raíz>/repo fetch && sudo git -C <raíz>/repo checkout <sha>
   ```
2. **Crear los roles:** `sudo <raíz>/repo/008-2026-INVERSIONES/scripts/crear-roles-prod.sh`
   - Levanta solo la base y le pasa las claves a `psql` por la entrada estándar.
   - `inv_dueno` queda dueño de todo. Las funciones que cree no son ejecutables por PUBLIC.
   - `inv_app` solo lee, más las escrituras del login, por columna:
     - `usuario`: UPDATE de `claveHash`, `sesionVersion` y `bloqueadoHasta`, y del TOTP (`totpSecreto`, `totpActivadoEn`, `totpUltimoPaso`, `presesionHash`);
     - `token_acceso`: UPDATE de `usadoEn`;
     - `intento_ingreso`: INSERT;
     - `codigo_recuperacion`: INSERT, y UPDATE de `usadoEn` y `anuladoEn` (nunca DELETE).
   - `inv_precios`, si el rol existe (desde la primera corrida de `crear-roles-prod.sh`, §2). Todo por columna, con lo que usan `precios:actualizar` y `actualizar-fondo`:
     - lee las especies y los fondos de `instrumento`, de `lote` solo `instrumentoId` (qué especies tienen lote), los símbolos y clases, el calendario, y de la certificación solo la fecha de corte y el precio de valoración;
     - `precio_cierre` y `valor_unidad_fondo`: INSERT sin `reemplazadoEn` (lo que inserta nace vigente) y UPDATE solo de `reemplazadoEn`;
     - nada de usuario, órdenes, filas crudas, cantidades ni costos; sin DELETE ni TRUNCATE.
     - lo que escribe lo acotan los disparadores de `20261121231049_precios_integridad` (§2): un VERIFICADO solo si cuadra con la certificación del día, nada de reabrir, volver a fechar ni borrar. **Riesgo residual** (detalle en §2): un precio falso dentro del ±1 % entra como VERIFICADO; precios falsos NO_VERIFICADO de cualquier día e instrumento; retiros de vigentes, también en masa; valores de unidad falsos dentro del rango.
   - Esos permisos los aplica el migrador. Los de `inv_precios` se omiten, con un aviso, mientras el rol no exista.
3. **Desplegar:**
   ```sh
   sudo <raíz>/repo/008-2026-INVERSIONES/scripts/desplegar-prod.sh <id-imagen> \
     --cargar <raíz>/imagenes/inv-008-<sha>.tar <sha256-del-Mac>
   ```
   - Solo cuenta como desplegado si la **última línea** es `DEPLOY VERIFICADO <sha>`. Tarda lo que dura la espera de la medición (120 s si el despliegue es solo de código; 600 s si cambian servicios, límites o la imagen base, o si no se sabe; §5) más el resto del despliegue. Con el piso de memoria, la espera corta puede llegar a 600 s.
   - **El despliegue se niega si** existe la marca de pausa, si PI tiene el candado común o si se ve un despliegue de PI. El `deploy-prod.sh` de PI toma el mismo candado (SPEC-980 de PI) y espera hasta 900 s.
   - Si la app sale o se reinicia (`instrumentation.ts` sin `AUTH_SECRET` o sin `APP_ORIGEN`), falla.
   - **Si migra, la app vieja queda abajo** desde antes del respaldo previo hasta que la versión nueva queda healthy. Durante el migrador también se detiene el respaldo diario. Así ningún contenedor de Inversiones retiene tablas mientras migra. Con `--sin-migrar` no se detiene nada.
   - **Ventana conocida:** entre el respaldo previo y la detención del respaldo diario, el diario podría arrancar si justo le toca. La detención lo corta antes del migrador: no queda texto plano y su `.parcial` se borra en un respaldo posterior, pasados 60 minutos. El diario se hace después, porque ese día no quedó marcado.
   - **Después del `up`** exige, antes de dar nada por bueno:
     - la app y la entrada corriendo de una vez y con la imagen enviada;
     - `/api/salud` con la versión del sha, pedido **dentro de la entrada** (el camino del túnel) y, en producción, también en `127.0.0.1:5008` del host;
     - la app y la base sin puertos y solo en redes `internal` con la puerta de enlace aislada (revisa cada red);
     - el servicio de precios, si la imagen del sha lo trae: corriendo con la imagen enviada y healthy, sin puertos, solo en `inv-008-red-interna` y `inv-008-red-precios`, y con el entorno de su lista blanca (`verificar_servicio`; §5). Se verifica al levantar y otra vez después de la espera;
     - **la app sin salida a internet**: la entrada resuelve la sonda (`api.telegram.org`, el único destino de 008 hacia afuera) y llega a su IP por el 443 (control positivo); desde la app, la misma IP falla por **falta de ruta** y el nombre no resuelve. Un tiempo agotado o un rechazo no cuentan como prueba: el despliegue se detiene.
   - Si falla después de tocar contenedores (incluida esa pausa), **vuelve solo a la imagen que corría**: levanta app, entrada, vigía y respaldo con ese sha, y el servicio de precios si la imagen de ese sha lo trae (si no, lo baja), con el compose del clon. Si se re-desplegaba el mismo sha, levanta otra vez ese mismo.
     - Solo vuelve a un sha de 40 hex: si `estado/sha-actual` está dañado, lo dice y no levanta nada.
     - En el primer despliegue no hay imagen a la que volver: lo dice, y lo detenido queda abajo.
4. **Acceso inicial, que es también la recuperación de acceso.** Lo corre **Jelk por SSH**, no la Fábrica, y **antes de cargar los datos reales**:
   ```sh
   sudo <raíz>/repo/008-2026-INVERSIONES/scripts/crear-acceso-inicial.sh --email <correo> [--reiniciar-totp]
   ```
   - Corre `crear-acceso-inicial.ts` en el migrador, con `inv_dueno` y `APP_ORIGEN`.
   - Imprime **una vez** `${APP_ORIGEN}/definir-clave#t=<token>`. No se guarda en ningún archivo; `run --rm` borra el log del contenedor al terminar.
   - **El acceso de un familiar (solo lectura, rol FAMILIA)** va por su propio comando, también **solo Jelk por SSH**, después de que el dueño ya entra:
     ```sh
     sudo <raíz>/repo/008-2026-INVERSIONES/scripts/acceso-familiar.sh --email <correo-del-familiar> [--revocar | --reiniciar-totp]
     ```
     - Sin bandera: alta (o recuperación de la clave). Imprime **una vez** el mismo enlace de un solo uso (30 minutos); se le entrega al familiar en persona o por un canal cifrado. Él define su clave y, en los 30 minutos siguientes, activa su propio TOTP al entrar.
     - `--revocar`: lo deja inactivo y cierra sus sesiones (su enlace pendiente tampoco sirve). No se reactiva: un revocado no recibe enlace.
     - `--reiniciar-totp`: borra su segundo factor (perdió el teléfono y los códigos), como el del dueño.
     - Lista blanca en el `.sh` (antes de tocar Docker; ningún mensaje repite el correo) y en el CLI, que en producción exige `inv_dueno`. Nunca toca la cuenta del dueño.
     - En la web, el familiar ve las cinco pantallas con «Solo lectura»; lo que escribe o administra es del dueño y lo bloquea el servidor (`exigirDueno` / `exigirDuenoApi`).
5. **Verificar el login** en `127.0.0.1:5008` (la entrada, hasta la app): sin sesión, la app redirige a `/ingresar` y las API responden 401.
   ```sh
   curl -sI http://127.0.0.1:5008/ | head -3
   ```
6. **Primer respaldo, antes de cargar los datos reales:**
   ```sh
   sudo <raíz>/repo/008-2026-INVERSIONES/scripts/respaldar-base.sh --motivo primero
   ```
7. **Cargar los datos del dueño: vía B, la importación fresca (§11).**
   - Va después de la prueba de restauración y del acceso inicial con su TOTP. Es el orden obligatorio con Jelk.
   - El volcado de solo datos (vía A) **no se usa** (§12).
8. **Abrir el túnel** (sección 8): lo aplica el coordinador con el CEO de PI. **Al final.**
9. **Anotar** el sha en `ESTADO.md` de la gestión.

## 5 · Despliegues siguientes y reversa
- **Espera de la medición: 120 s o 600 s** (entre el `up` y la medición de memoria; acuerdo con el CEO de PI). La decide `desplegar-prod.sh` sin red ni GitHub:
  - **120 s** si el despliegue es solo de código: mismos servicios, mismos `mem_limit`, `memswap_limit`, `cpus` y demás claves de memoria, CPU e imagen en `docker-compose.prod.yml`, y mismos `FROM` (y `ARG` globales) en el `Dockerfile` que el sha que corre.
  - **600 s** si hay un servicio nuevo o retirado, cambia una de esas claves o un `FROM`, o no se puede saber: sin `estado/sha-actual` (primer despliegue) o con uno que no es un sha de 40 hex, `git` no puede leer el archivo, o el compose usa formas que el resumen no lee (alias, `<<`, etiquetas, mapas en línea, claves entre comillas, `include`, `extends` o un límite interpolado).
  - **Fuera de la comparación:** `environment`, `command`, `entrypoint`, `tmpfs`, `ulimits` y `pids_limit`. Un cambio de esas claves da 120 s, igual que un cambio de código. Sumarlas queda por decidir con PI.
  - **La reversa** (`--sin-migrar`) usa la misma comparación: el compose del clon contra el `FROM` del sha de la imagen anterior, contra lo que corre.
  - **Una línea** dice la espera y por qué, por ejemplo `espera de la medición: 120 s · solo código: …` o `espera de la medición: 600 s · cambian servicios, límites o imágenes del compose respecto de <sha>: …`. La etiqueta de la medición dice los segundos reales (`120 s después de up`, o `600 s después de up (espera extendida)`).
  - **Piso de memoria de la espera corta (acuerdo con PI):** al terminar la espera de 120 s, si `MemAvailable` < 1 GiB o `SwapFree` < 512 MiB (sin swap, o sin poder leer la memoria, cuenta como bajo el piso), la espera se extiende hasta 600 s y se mide otra vez.
    - Si sigue bajo el piso, el despliegue **sale con 3 sin `DEPLOY VERIFICADO`**, con el aviso «MEMORIA BAJO EL PISO…» y el comando de corte. El sha nuevo queda registrado y no se detiene nada: el corte es manual (`pausar-008.sh`; [convivencia-pi.md §4](convivencia-pi.md)).
    - Si la salud cae durante la extensión, sí hay vuelta atrás, como en cualquier falla después del `up`.
    - Con 600 s no hay extensión ni piso.
  - **`INV_ESPERA_MEDICION_S`** (variable de entorno al correr el script, p. ej. `sudo env INV_ESPERA_MEDICION_S=<s> …`): si se define, manda sobre la comparación, y la línea dice qué daba. Va de 0 a 99999 y se lee en base 10 (`0613` son 613 s). **No salta el piso**: si es menor que 600 s, el piso se aplica igual.
- **Siguiente versión:** pasos 3 y 4.0–4.3.
  - **La primera versión que deriva la raíz** (sin rutas escritas en el repo) necesita `<raíz>/inv-008.conf` **antes** de poner el clon en su sha. Sin ella, `desplegar-prod.sh` se niega sin tocar nada.
  - Ese despliegue recrea `inv-008-respaldo` (cambió la forma de su bind) e `inv-008-vigia` (recibe la ruta de la pausa).
  - El script se niega a migrar hacia atrás: el sha nuevo debe descender del que corre.
  - Conserva la imagen y el `.tar` actuales y anteriores, y purga solo las `inv-008-*` viejas.
    - **La retención dice lo que de verdad borró** (solo con `inv-008-prod`; en modo prueba no borra nada y lo dice en una línea):
      - cada imagen se avisa como `retención: imagen borrada inv-008-app:<7 hex>` **después** de que `docker image rm` salió bien; si falla, `⚠️  retención: no se pudo borrar la imagen …` y no cuenta;
      - cada `.tar` y `.sha256` igual (`retención: borrado …` solo si `rm` salió bien). Un `.tar` viejo que sea un enlace simbólico (o cuya ruta no pase el candado de rutas) **no se borra**: `⚠️  retención: no se borra …`;
      - si `docker image ls` falla, avisa que no pudo listar las imágenes de ese repositorio y no borra nada de ellas;
      - al final, una sola línea con todo lo borrado: `retención: borró N: a, b, …` (o `no borró ninguna imagen ni .tar`). Sale aunque una de las dos partes falle;
      - los nombres con sha llevan **solo los 7 primeros hex** (`inv-008-app:abcdef1`, `inv-008-abcdef1.tar`): se identifican sin imprimir los 40;
      - si el proceso muere a mitad de la retención (`vuelta_atras`, la trampa de salida), imprime `retención cortada; alcanzó a borrar: …`. Por verificar en el VPS: que bash corra esa trampa con SIGTERM o SIGHUP bajo `sudo` por `ssh` (en el Mac, con bash 3.2, sí la corre);
      - del texto de error de `docker image rm` (la razón) sale **solo la primera línea**, sin códigos de control y enmascarada (siguiente viñeta): Docker puede traer ahí el id completo de la imagen.
  - **El log del despliegue sale enmascarado (H-1, reducido).** `desplegar-prod.sh` no imprime ids de imagen ni de contenedor, sha256, digests ni URLs con clave. Un id de imagen o un sha256 no es una credencial, pero se enmascaran por pedido del Líder de Fábrica; la URL con clave sí es secreta.
    - **Qué se enmascara:** todo tramo de 12 o más caracteres hex (`0-9a-fA-F`) sale como `«hex»` (`sha256:«hex»`), y la credencial de una URL (`esquema://usuario:clave@host`) sale como `esquema://«credencial»@host`. Es bash puro (sin `awk` ni `sed`: sirve en el bash 3.2 del Mac y en el 5 del CI) y enmascara **por bytes**: `enmascarar` declara `local LC_ALL=C` (el locale de quien llama no cambia), porque con un byte UTF-8 inválido en un locale UTF-8 los dos `[[ =~ ]]` fallaban abiertos y no se enmascaraba nada de la línea (candado: `desplegar-log.test.ts`, E14b, con `\xff` y `\xc2` sueltos en `es_ES.UTF-8` y `en_US.UTF-8`; el defecto es del bash 3.2 del Mac: en Linux, glibc con bash 5.2.15 (contenedor Debian, 2026-12-18), `enmascarar` enmascara bien con o sin esa línea, así que en el CI las pruebas E14b pasan sin probar el arreglo; el VPS no se comprobó). Los tramos más cortos y el resto del texto (tildes, `«»`) no se tocan. **Límite declarado:** de las URLs solo se enmascara el userinfo cuando el `@` y el `/` de la clave van codificados (como exige la RFC): `esquema://usuario:clave@host`. Una clave mal formada (`postgres://u:p@ss@h/db` deja ver `ss@h`; `postgres://u:pa/ss@h/db` no se toca), `usuario:clave@host` sin esquema y los secretos en la query (`?password=`, `token=`) no se enmascaran.
    - **Lista blanca, solo dos valores:** pasa tal cual un tramo hex que sea EXACTAMENTE **S**, el sha de la imagen enviada (`SHA`, desde `verificar_imagenes`), o EXACTAMENTE **PROD**, el sha que corre (`estado/sha-actual`, leído justo después de tomar los candados). Los dos solo cuentan si son 40 hex en minúscula; un tramo que los contenga dentro de algo más largo se enmascara. Antes de `verificar_imagenes` no hay S: **la salida de `docker load` no deja pasar ningún sha**, tampoco el de la etiqueta.
    - **Dónde:** los avisos y las salidas de error que traen un id, un sha256 o un error crudo (`informar_enmascarado` y `morir_enmascarado`, que llaman a `informar` y `morir` de `produccion-comun.sh` sin redefinirlas: el paso 0 las recarga). La última línea de stdout sigue siendo `DEPLOY VERIFICADO <sha>`, sin tocar. Candado estático (`desplegar-log.test.ts`, C1): ninguna llamada a `informar` o `morir` de `desplegar-prod.sh` interpola `$ID`, `$cid`, `$imagen`, `$ref`, `$real`, `$esperado`, `$cabeza`, `$salud`, `$err`, `$porque`, `$imagen_actual`, `$anterior` ni `$1` sin pasar por la versión enmascarada.
    - **`docker load` cambió de forma:** antes su salida iba cruda y en vivo a stdout. Ahora se captura y **sale al terminar, por stderr**, línea a línea con el prefijo `docker load:`, sin `\r` (las barras de progreso pasan a líneas) ni códigos de control, y enmascarada. Si `docker load` falla, el despliegue aborta con `docker load falló (código N): no se carga`.
    - **Fuera de este cambio** (siguen como estaban): el paso 0 y `crear-roles-prod.sh`; `produccion-comun.sh` (por ejemplo `limpio` en los avisos de `reaplicar_limites`, que nombran el contenedor con su id); la salida en vivo de `docker compose up`, `down`, `stop` y `run`; `medir-memoria.sh` y `vigilar-convivencia.sh`; y el stderr de `respaldar-base.sh`.
  - Después del despliegue, a mano (el script no lo hace), en una sesión con las variables de la §1 (B, R y COMPOSE, l.64-66): por verificar en el ensayo; no se corrió. Vale para cada versión siguiente, empezando por el paquete de producción.
    ```sh
    sudo $COMPOSE exec -T inv-008-db psql -X -tA -U postgres -d inversiones -c "SELECT DISTINCT CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END || ' ' || a.privilege_type FROM (SELECT relacl AS acl FROM pg_class WHERE oid = 'public._prisma_migrations'::regclass UNION ALL SELECT attacl FROM pg_attribute WHERE attrelid = 'public._prisma_migrations'::regclass AND attacl IS NOT NULL) x CROSS JOIN LATERAL aclexplode(x.acl) a ORDER BY 1"
    sudo $COMPOSE exec -T inv-008-db psql -X -tA -U postgres -d inversiones -c "SELECT pg_get_userbyid(relowner) FROM pg_class WHERE oid = 'public._prisma_migrations'::regclass"
    ```
    - La primera imprime, una por línea, el nombre de quien tiene permisos sobre `public._prisma_migrations` y el privilegio. Cuenta también PUBLIC (grantee 0) y los permisos de columna (attacl).
    - Criterio: solo `inv_dueno` (cualquier privilegio, es el dueño) e `inv_respaldo`, y de `inv_respaldo` solo `SELECT`; si no sale ninguna línea (relacl NULL y sin permisos de columna), también vale, porque entonces solo tiene permisos el dueño; si aparece otro nombre, si `inv_respaldo` tiene un privilegio distinto de `SELECT`, o si psql falla, PARE y avise.
    - La segunda imprime el dueño de la tabla: tiene que ser inv_dueno; si no, PARE y avise.
    - Por qué: un despliegue anterior pudo dejar a inv_app con SELECT sobre esa tabla; el respaldo de pruebas del 09-12 lo traía.
    - Alcance: la lectura de inv_respaldo por GRANT SELECT (§2, desde M2) sí aparece en esos permisos y es la prevista.
- **Paso 0 · los roles de la base, en cada despliegue que migra** (desde E3b · M2: el requisito de correr `crear-roles-prod.sh` ya no depende de que alguien se acuerde). Después del primer `up --wait` de la base y el respaldo, y antes de verificar los roles, de detener la app y de migrar, `desplegar-prod.sh` carga con `source` las funciones de `crear-roles-prod.sh` **del clon** (que `verificar_clon` ya exigió en el sha nuevo) y las corre con las claves del archivo de producción. **No pide otra vez los candados** (los dos `flock -n` del despliegue siguen siendo los únicos) y los mensajes llevan el rótulo `[desplegar-prod]`. Qué hace y qué no:
  - **Efecto lateral, cada despliegue:** reescribe las claves de los roles con las del archivo de producción (el mismo valor: sin corte, las conexiones abiertas siguen) y deja **sin LOGIN y sin clave** a los roles opcionales (`inv_precios`, `inv_ia`, `inv_alertas`) cuya línea falte en el archivo, igual que `crear-roles-prod.sh` suelto. Los avisos de líneas ausentes hablan en condicional («quedaría sin LOGIN»), porque el despliegue no deja pasar a uno que hoy tiene LOGIN (siguiente punto).
  - **Todo o nada:** la entrada de psql del paso 0 va dentro de `BEGIN; … COMMIT;` (crear y alterar roles, `GRANT`, `REVOKE`, el dueño de la base y de `public` y los privilegios por defecto son transaccionales). Con `ON_ERROR_STOP`, una sentencia que falla —por ejemplo uno de los chequeos de `inv_respaldo` al final— corta la sesión antes del `COMMIT` y **no cambia ningún rol**. El uso suelto de `crear-roles-prod.sh` no cambia: su entrada no lleva transacción.
  - **Nunca deja sin LOGIN a un rol que hoy lo tiene:** antes de cambiar nada, el shell lee `pg_roles.rolcanlogin` de los seis roles con clave y, si alguno con LOGIN hoy no trae su línea en el archivo, **aborta** (mensaje temprano). Además, la **primera sentencia dentro de la transacción** repite la guarda en SQL, para que ni un `ALTER ROLE … LOGIN` a mano entre la lectura y la aplicación se pierda. Dice solo los nombres de los roles («el despliegue dejaría sin LOGIN a: inv_ia, inv_precios»), nunca claves, líneas ni URLs. Si es a propósito (para desactivar un servicio), se le quita el LOGIN a mano corriendo `crear-roles-prod.sh` suelto, que no cambia: sigue dejando NOLOGIN al opcional sin línea.
  - **Si falla** (clave mal formada, línea ausente de un rol obligatorio, error de psql, o lo de arriba), el despliegue sale sin `DEPLOY VERIFICADO`, **no cambia ningún rol**, no para la app y no migra. «No se cambió ningún rol» no es «no se tocó nada»: el `trap` de vuelta atrás ya está armado y, **si había un sha anterior corriendo** (`estado/sha-actual`), hace `up -d --wait` de los permanentes con la imagen que corría y el compose del clon nuevo (puede recrear contenedores cuya configuración cambió, o fallar con «la vuelta atrás también falló» si falta alguna imagen vieja). En el primer despliegue no hay a qué volver y no hace nada. Está probado en `desplegar-roles-previo.test.ts`.
  - **No corre con `bash -x` ni con `SHELLOPTS=xtrace`:** el paso 0 se niega antes de leer las claves, porque la traza las imprimiría (y quedarían en el log si se usa `tee`). `avisar_pool_app`, que al arrancar ya lee `INV_APP_DATABASE_URL` (la clave de `inv_app`), apaga el xtrace solo mientras maneja esa URL y lo restaura al terminar: con xtrace activo, ninguna clave de los roles sale en la traza (probado con claves centinela). Sin xtrace nada cambia. Es la única lectura de una URL con clave anterior al paso 0 en `desplegar-prod.sh`. Al terminar el paso 0 se borran de la memoria las variables con las claves.
  - **`--sin-migrar` (la reversa) no corre el paso 0:** no aplica ni cambia roles y no revisa a `inv_respaldo`. Conserva solo el chequeo de siempre (existen `inv_dueno`, `inv_app` e `inv_respaldo`). Ese conteo y la lectura de LOGIN fijan `SET search_path = pg_catalog, pg_temp` antes de su consulta (corren como superusuario).
  - **Verificación mínima de `inv_respaldo`** (solo al migrar, justo después del paso 0, antes de parar la app): el despliegue aborta, sin parar la app y sin migrar, si `inv_respaldo` no existe, es miembro de `pg_read_all_data` o de cualquier otro rol, o no tiene `SELECT` (efectivo: cuenta lo dado a PUBLIC) sobre alguna tabla, partición, vista, vista materializada, tabla foránea o secuencia de `public`. El mensaje dice qué falta («a inv_respaldo le falta SELECT en la tabla public.<tabla>»; también para vistas) y manda a `crear-roles-prod.sh`. Es solo lectura y no toca `pg_authid`. **Es una verificación MÍNIMA:** no mira `USAGE` de `public`, `CONNECT`, los privilegios por defecto, los privilegios de más ni la membresía en el otro sentido. La comprobación integral es el bloque de `sql_rol_respaldo`, que corre antes, en el mismo paso 0, y corta con `RAISE`; esta es una segunda capa con mensaje propio. El respaldo previo corre con `inv_respaldo` **antes** del migrador: esto evita descubrir ahí que no podía leer.
  - **`inv_lectura` en cada despliegue:** la entrada le quita a `inv_lectura` el LOGIN, la clave y toda membresía (en los dos sentidos) en cada corrida, como siempre hizo `crear-roles-prod.sh`. Antes ocurría solo al correrlo a mano; ahora, en cada despliegue que migra. Quien use `SET ROLE inv_lectura` desde un rol con LOGIN que no sea superusuario y sea miembro de `inv_lectura` pierde esa membresía en el siguiente despliegue (el despliegue no avisa: la guarda de LOGIN no cubre a `inv_lectura`, que es NOLOGIN por diseño). Use el superusuario para el `SET ROLE`.
  - **Por verificar en el VPS real, a mano:** `SHOW log_min_duration_statement; SHOW shared_preload_libraries;` (como `postgres`). Si el primero no es `-1` o el segundo trae `pg_stat_statements`, el `ALTER ROLE … PASSWORD` de la entrada podría quedar en el registro de PostgreSQL o en las estadísticas; la entrada fija `log_min_error_statement = 'panic'`, `log_statement = 'none'` y `VERBOSITY terse` por sesión, pero no cubre `log_min_duration_statement` ni las extensiones.
  - **Sin medir:** el efecto de `GRANT … ON ALL TABLES/SEQUENCES` y de `ALTER DEFAULT PRIVILEGES` con la app viva (ahora corren en cada despliegue, antes de parar la app): se espera breve con unas 50 relaciones, pero no se ha medido ni contra una base real con carga.
  - **Por verificar con el VPS real:** nada de esto se ha corrido contra el VPS ni contra el Compose real del VPS; está probado con falsos y, el SELECT de `inv_respaldo`, la consulta de LOGIN y la atomicidad de la entrada, contra una PostgreSQL 16 de pruebas (con un `SAVEPOINT` en lugar del `COMMIT`; ver el encabezado de `tests/integracion/roles-previo-respaldo-local.test.ts`).
- **Reversa por etiqueta, sin migrar y sin consultar GitHub** (sirve con GitHub caído). Acepta la imagen actual o la anterior. **El clon NO se mueve:** se queda en el sha que corre (`estado/sha-actual`), o en uno posterior si un despliegue falló a medias, y solo la imagen vuelve atrás (`verificar_clon` y `verificar_sentido` lo exigen):
  ```sh
  sudo <raíz>/repo/008-2026-INVERSIONES/scripts/desplegar-prod.sh "inv-008-app:$(sudo cat <raíz>/estado/sha-anterior)" --sin-migrar
  ```
  - **Cambio de contrato (frente app-sin-salida):** antes, la reversa exigía el clon en el sha de la imagen. Ahora `verificar_clon` acepta, solo con `--sin-migrar`, el clon en el sha que corre y una imagen anterior (su sha es ancestro del clon). Es la misma combinación que ya usaba la vuelta atrás automática: la imagen vieja con el compose nuevo. Así la reversa nunca vuelve a una topología vieja.
  - **Por qué:** con el clon en un sha de antes de la entrada, el compose viejo vuelve a publicar el 5008 en la app mientras la entrada (huérfana) lo tiene tomado. Medido en el Mac: el primer `up` falla con el sitio caído, y un segundo `up` deja la app `healthy` y con éxito aparente, pero sin puerto y solo en la red interna (sitio caído). `desplegar-prod.test.ts` prueba que la reversa a un sha anterior al cambio deja el sitio arriba.
  - **Si el clon ya se movió a un sha de antes de la entrada** (el script de ese sha no conoce la entrada): primero, con el clon todavía en el sha nuevo, `sudo $COMPOSE rm -sf inv-008-entrada`; después la reversa; al final, verificar por el túnel (§4.5). La red `inv-008-prod_inv-008-red-entrada` queda huérfana hasta un `down` con el compose nuevo.
  - Una reversa a un sha de antes de la raíz derivada debería servir: esos scripts usan las mismas carpetas físicas, y `inv-008.conf` no les estorba. **Por verificar:** el código anterior no está en este clon.
  - **Reversa a una imagen anterior a la migración `*_instantes_base`** (los instantes del plan y del diario los pone la base): esa imagen todavía manda `creadaEn`, `registradaEn` y `creadoEn`, y con `--sin-migrar` no corre `privilegios.sql`, que ya no se los da a `inv_app`. Crear versiones, registrar o corregir decisiones y enlazar órdenes desde la web da 42501 (falla cerrada: no entra nada y la lectura sigue igual) hasta el siguiente despliegue hacia adelante. La vía B (`importar-plan`, como `inv_dueno`) no se afecta.
- **El primer despliegue con la entrada** (la app sale de `inv-008-red`):
  - **Antes:** quien tiene acceso al VPS confirma que el pool de direcciones de Docker tiene una subred libre: la red nueva `inv-008-red-entrada` toma una. Si no hay, falla el `up` y también la vuelta atrás, que usa el mismo compose. Dato: <ver ESTADO en la gestión>.
  - El `up` recrea la app (sin puerto y con sus redes nuevas) y crea la entrada después de que la app queda `healthy`. En el Mac, el corte del cambio fue de unos 4 s. Si migra, la app ya estaba abajo desde el respaldo previo.
  - **Las redes de antes se recrean con un `down` SIN `-v`.** `inv-008-red-interna` cambia sus `driver_opts` (el aislamiento), y Compose no recrea en su lugar una red con contenedores conectados: en el ensayo, el `up` falló («container … is not connected to the network»), la vuelta atrás también, y el sitio quedó caído. Por eso `desplegar-prod.sh` detecta las redes internal que ya existen sin aislar y, después de validar la carpeta de respaldos y de revisar otra vez a PI, hace primero `$COMPOSE down` (sin `-v`: el volumen de la base y los respaldos quedan); el `up` las crea nuevas. Desde ese `down`, la vuelta atrás levanta todo otra vez si algo falla.
  - **Corte de minutos, una sola vez:** ese despliegue baja todo Inversiones, la base incluida, desde el `down` hasta que la versión nueva queda `healthy`: el respaldo previo, el migrador y los `up --wait` (hasta 180 s cada uno). No son los ~4 s del cambio de la entrada. Hágalo en una ventana avisada. Una reversa con `--sin-migrar` que encuentre redes viejas también hace ese `down`.
  - **Después del `checkout`, lo primero es `desplegar-prod.sh`.** Los otros scripts que levantan contenedores (`crear-roles-prod.sh`, `crear-acceso-inicial.sh`, `cargar-prod.sh`) se corren después de ese despliegue, con las redes ya nuevas.
  - La versión de Compose del VPS: **por verificar** (<ver ESTADO en la gestión>); el ensayo usó la 5.3.1.
  - El túnel no cambia: sigue entrando a `127.0.0.1:5008`. No se reinicia nada del host.
  - **Verificación a mano después** (además de lo que verifica el script):
    ```sh
    docker port $(sudo $COMPOSE ps -q inv-008-entrada) 5008   # 127.0.0.1:5008
    docker port $(sudo $COMPOSE ps -q inv-008-app)            # vacío
    for r in inv-008-red-interna inv-008-red-entrada; do sudo docker network inspect -f '{{.Internal}} {{index .Options "com.docker.network.bridge.gateway_mode_ipv4"}}' inv-008-prod_$r; done   # true isolated, las dos
    sudo docker exec $(sudo $COMPOSE ps -q inv-008-app) nslookup -type=a api.telegram.org   # sin respuesta (SERVFAIL)
    sudo docker exec $(sudo $COMPOSE ps -q inv-008-vigia) curl -sS -o /dev/null -w '%{http_code}\n' --max-time 10 https://api.telegram.org/   # 302: el vigía sí sale
    curl -s -o /dev/null -w '%{http_code} %{redirect_url}\n' https://<dominio de la app>/              # 307 …/ingresar
    curl -s -w ' %{http_code}\n' https://<dominio de la app>/api/no-existe                            # 401
    ```
- **Bajar Inversiones sin perder datos:** `sudo $COMPOSE down`, **nunca con `-v`**. Mejor `pausar-008.sh`, que deja la marca.

### Límites de memoria: el reload diario del host (`reaplicar-limites-008.sh`)
- **Causa** (medida en producción por la Fábrica y el CEO, 2026-11-21):
  - todos los días, entre las 02:17 y las 02:31 UTC, una tarea del agente qemu-ga del proveedor del VPS habilita un temporizador de systemd (`fstrim.timer`), y eso dispara un `daemon-reload`;
  - el reload deja `memory.swap.max` en `max` (antes, 0) en el cgroup de **todo contenedor que esté corriendo**;
  - los contenedores creados después del reload quedan bien (0).
- **Síntoma:**
  - `docker inspect` sigue diciendo `Memory = MemorySwap`: Docker no lo ve, solo el cgroup;
  - el contenedor puede usar el swap del host: el tope de mem = memswap, acordado con PI, deja de ser real;
  - le pasa sobre todo a la base (`inv-008-db`), que casi nunca se recrea. Antes de este arreglo, el chequeo «mem = memswap» de `desplegar-prod.sh` lo encontraba **después** de migrar y hacía vuelta atrás: todo despliegue fallaba;
  - `medir-memoria.sh` lo avisa con una línea `⚠️ <contenedor> puede usar swap (memory.swap.max = max)` y el comando de abajo.
- **Qué hacen los scripts** (`reaplicar_limites`, en `produccion-comun.sh`):
  - `desplegar-prod.sh` reaplica los límites **antes de tocar nada** (antes del respaldo previo y de migrar; si falla, sale sin vuelta atrás) y **otra vez antes** del chequeo «mem = memswap» (si falla ahí, vuelta atrás);
  - `reanudar-008.sh`, después de su `up` (si falla, la marca de pausa queda).
  - Reaplicar es `docker update --memory M --memory-swap M`, con `M` = el `HostConfig.Memory` del **mismo** contenedor: sin reiniciar nada y solo en los contenedores del proyecto (los de `$COMPOSE`, con su etiqueta). Primero revisa todos; si alguno no es del proyecto, no tiene un límite declarado o su cgroup no se puede leer, no toca ninguno.
  - Una línea de log por corrección, con el contenedor y de qué a qué. Después relee el cgroup y `HostConfig`: si el update falló o algo sigue fuera de lo declarado, aborta.
  - **No repone el tope si el contenedor no cabría:** con algo en swap, lo que no se puede soltar sin swap (`anon` y `shmem` de `memory.stat`) más lo que está en swap tiene que caber en el límite. Si no cabe (o no se puede leer), aborta sin tocar ninguno: reponer el tope podría matarlo por OOM. Lo decide una persona; por ejemplo, recrear ese contenedor en una ventana avisada.
- **El comando, a mano** (toma el candado de Inversiones y el común con PI, sin esperar; si PI está desplegando, se niega):
  ```sh
  sudo <raíz>/repo/008-2026-INVERSIONES/scripts/reaplicar-limites-008.sh
  ```
  Sale con 0 y «N corregido(s)», o con 1 y el motivo.
- **Lo que no arregla:** entre el reload de la noche y la siguiente reaplicación, lo que corre puede usar swap. **La solución de fondo, en el host, la decide PI.** Inversiones no toca systemd, el crontab ni el host.
- **Ensayo en el Mac** (Colima, Docker 29.5.2, driver `cgroupfs`, proyecto `inv-008-prueba`, 2026-11-21): con `memory.swap.max` puesto a mano en `max` en la base de prueba, `docker inspect` seguía diciendo `Memory = MemorySwap`; el comando, corrido dentro de la máquina virtual (desde el Mac el cgroup no se ve), lo devolvió a 0, y la segunda corrida dio 0 corregidos.
- **Por verificar en el VPS:** que `docker update` con los mismos valores reescriba `memory.swap.max` con el driver `systemd`. Si no lo hiciera, el script lo detecta en la relectura y aborta antes de migrar.

### El servicio de IA (`inv-008-ia`, E6, D-026)

Es el único que llega al Ollama del Mac, por la tailnet y por el mismo camino que PI. La app sigue sin salida a internet: solo le habla a este servicio por la red interna.

- **Qué hace:**
  - **El resumen diario:** a la hora de `config_ia` (19:00 por omisión), en días hábiles de la BVC. Arma los hechos del día, le pide el texto al modelo con la vista ciega, lo valida y registra `PUBLICADO`, `RECHAZADO` o `FALLIDO` en `resumen_ia`. No duplica un `PUBLICADO`. Si el modelo no está disponible, reintenta hasta 3 veces, cada 5 minutos.
  - **Los pedidos de la app:** «Identificar modelos» y «Probar» de `/edicion/ia`, en `http://inv-008-ia:8008` (la dirección por omisión; sin publicar), con el token compartido y uno a la vez.
  - **El análisis a demanda (botón «Analizar con IA»):** `POST /analizar` y `POST /estado-analisis` en el mismo endpoint. Lo pide solo el dueño, desde la tarjeta del tablero, del plan y de las proyecciones. Condiciones de PI: el interruptor `analisisDemanda` de `config_ia` (apagado por omisión; se enciende en `/edicion/ia` con una versión nueva); un pedido a la vez hacia Ollama; como máximo 1 en curso y 1 en espera (los demás se descartan); 2 minutos entre análisis, en total; 60 s como máximo por pedido (`limiteSegundos`, de 10 a 60); y un registro por llamada en el log (tarea, modelo, inicio, fin y ms, sin cifras). Sin límite de cantidad por día (decisión de Jelk). Apagar el interruptor vale sin reiniciar. Ver qué hizo: `logs inv-008-ia | grep "análisis a demanda"`.
  - Con la configuración en `apagado`, o sin configuración, no hace nada.
- **El destino de Ollama va en `config_ia`, en la base, y nunca en el repo ni en el archivo de producción.** Lo guarda Jelk en `/edicion/ia`. El código solo acepta una IPv4 de la tailnet y las rutas `/api/tags` y `/api/generate`.
- **Convivencia con PI (se mantiene):** `qwen2.5:14b`, `num_ctx` 8192, `keep_alive` corto y un pedido a la vez (un solo turno para el resumen y los pedidos de la app).
- **Variables del archivo de producción, las tres opcionales** (plantilla: `env-inversiones-production.example`):
  - `INV_IA_DATABASE_URL`: la del rol `inv_ia`, con el formato `postgresql://inv_ia:<clave>@inv-008-db:5432/inversiones?connection_limit=2`. Sin ella el servicio queda sano y en espera (`SIN_SECRETO`).
  - `INV_IA_SERVICIO_TOKEN`: el token que comparten la app y el servicio (43 a 128 caracteres de base64url). Sin él, el servicio no abre el endpoint y la pantalla dice que la conexión está pendiente.
  - `INV_IA_SERVICIO_URL` (solo la app, opcional y sin valor por omisión en el compose): la dirección del servicio de IA que usa la app. Sin ella, `http://inv-008-ia:8008`. Se valida: `http`, un solo nombre de servicio (sin puntos: ni dominios ni IP), puerto de 1024 a 65535, sin ruta; el bucle local solo fuera de producción (pruebas). Una que no cuadra se ignora y la app queda sin conexión (falla cerrada). Para que llegue a la app hay que pasarla en el `environment` de `inv-008-app` del compose.
  - `INV_IA_DIR_COMPARTIDA`: la carpeta del VPS donde PI publica `modelos-ia-local-permitidos.json` (<ver ESTADO en la gestión>). Debe existir antes de desplegar. Sin ella, la app y el servicio quedan «sin lista de PI» y la puerta local no genera.
- **Cómo se ponen, sin ver los valores** (después, `crear-roles-prod.sh` le da `LOGIN` y la clave a `inv_ia`, y un despliegue o `reanudar-008.sh` recrea los contenedores):

  ```bash
  sudo sh -c 'umask 077; f=<raíz>/.env.inversiones.production; if ! grep -q "^INV_IA_DATABASE_URL=" "$f"; then k="$(openssl rand -hex 32)" && [ ${#k} -eq 64 ] && printf "INV_IA_DATABASE_URL=postgresql://inv_ia:%s@inv-008-db:5432/inversiones?connection_limit=2\n" "$k" >> "$f"; fi'
  sudo sh -c 'umask 077; f=<raíz>/.env.inversiones.production; if ! grep -q "^INV_IA_SERVICIO_TOKEN=" "$f"; then k="$(openssl rand -hex 32)" && [ ${#k} -eq 64 ] && printf "INV_IA_SERVICIO_TOKEN=%s\n" "$k" >> "$f"; fi'
  sudo <raíz>/repo/008-2026-INVERSIONES/scripts/crear-roles-prod.sh
  ```

- **Red:** la interna (la base y la app) y `inv-008-red-ia`, con salida y solo para él, sobre el puente de nombre fijo `br-inv008-ia`. La red de Docker no filtra por destino: lo limitan el código y la regla de firewall del host que pone PI sobre ese puente.
- **Qué revisa el despliegue:** que esté `healthy`, sin puertos, solo en sus dos redes y con su entorno (por nombres); y si llega a internet por su puente. Por D-026, si llega solo **avisa**; con `INV_IA_EXIGIR_SIN_SALIDA=1` aborta con vuelta atrás (úsese cuando PI confirme su regla). El control de que la app no sale a internet no cambió.
- **Límites:** 128 MiB sin swap, `cpus` 0.25 y 64 pids. **Sin medir en el VPS:** se mide con `medir-memoria.sh` en el primer despliegue (el compose cambia de servicios, así que la espera es la de 600 s).
- **Con una imagen anterior al servicio** (una vuelta atrás) no se cae: su arranque ve que falta el bundle y queda en espera.
- **Ver qué hizo:** `"${COMPOSE[@]}" logs --tail 50 inv-008-ia`. El log solo trae tipos, estados y códigos, nunca cifras ni el destino.
- **Correr el resumen de hoy a mano (`ahora`):** la misma corrida diaria, una vez, con la configuración vigente y la fecha de hoy en Colombia; no espera la ranura ni abre el endpoint, y sale al terminar.

  ```bash
  "${COMPOSE[@]}" exec -T inv-008-ia node --max-old-space-size=48 /app/ia/servicio-ia.mjs ahora; echo "salida: $?"
  ```

  - Es lo mismo que `docker exec <contenedor> node --max-old-space-size=48 /app/ia/servicio-ia.mjs ahora`, con el nombre que da `"${COMPOSE[@]}" ps inv-008-ia` (por omisión, `inv-008-prod-inv-008-ia-1`; por verificar en el VPS). Corre como el usuario 10008 del contenedor, con su `DATABASE_URL`.
  - Las mismas reglas que la programada: con la IA apagada no hace nada; si hoy no es día hábil en la BVC, no corre (no hay `--forzar`); lo ya `PUBLICADO` con la misma clave sale `YA_PUBLICADO`, sin duplicar. El mismo `fetch` acotado, el mismo turno, `num_ctx` 8192 y `keep_alive` corto.
  - **Reintentos:** uno solo, a los 30 s, si el modelo no está disponible (la programada hace 3, cada 5 min).
  - **No se cruza con el bucle:** no corre si el bucle está en plena corrida ni si la ranura de hoy (`config_ia`, 19:00 por omisión) cae dentro de lo que esta puede durar. Un «Identificar» o «Probar» de la app en ese mismo momento sí se cruzaría: no los use mientras corre.
  - **Salida:** una línea por tarea (`DIARIO: PUBLICADO`, `REGLAS: RECHAZADO`…), sin cifras. Código 0 si todas terminaron o no había nada que hacer; 1 con alguna en `ERROR` o `FALLIDO`, si se cruzaría con el bucle o si la base no dio la conexión (el rol `inv_ia` admite 2 y el bucle puede tener las suyas: vuelva a correrlo en unos minutos); 2 uso.
  - **Memoria, sin medir:** corre como un segundo proceso dentro de los 128 MiB del contenedor, junto al bucle; por eso el tope de 48 MiB de heap. Mídalo la primera vez con `docker stats` mientras corre.

### El sobre de la opinión de la IA (clave pública, R-SOBRE, D-035)

La opinión de la IA se guarda cifrada con un sobre de clave pública (`src/cifrado/sobre-publico.ts`): el servicio de IA solo tiene la **pública** y no puede descifrar lo que guardó; la **privada** la tiene solo la app.

- **Cómo genera Jelk la privada, sin que pase por la terminal** (en el VPS; `<raíz>` es la carpeta de despliegue):

  ```bash
  sudo sh -c 'umask 077; mkdir -p <raíz>/secretos && openssl genpkey -algorithm X25519 -out <raíz>/secretos/ia-sobre.key'
  sudo openssl pkey -in <raíz>/secretos/ia-sobre.key -pubout
  ```

  - El archivo queda con permisos **600** (la app se niega a cargarlo con cualquier otro permiso, más abiertos o más estrictos) y es un archivo normal, no un enlace.
  - La segunda orden imprime solo la pública (PEM `-----BEGIN PUBLIC KEY-----`), que sí se puede ver.
  - Guarde una copia de la privada en el gestor de contraseñas de Jelk, sin pegarla en el chat ni en la terminal.
- **Variables:**
  - `INV_IA_SOBRE_PUBLICA_V1`: la pública, en PEM o en base64 de los 32 bytes crudos. Va al servicio de IA.
  - `INV_IA_SOBRE_PRIVADA_ARCHIVO_V1`: la RUTA del archivo de la privada (nunca su contenido). Va solo a la app, con el archivo montado de solo lectura.
  - Para rotar: se añade `…_V2` y se cifra con la versión más alta; las privadas viejas siguen cargadas para descifrar lo antiguo.
- **Aviso: si se pierde la privada, las opiniones guardadas no se recuperan.** No hay copia ni forma de rehacerlas; solo se vuelven a generar.
- **En pruebas** se usa una clave de pruebas propia, generada al azar en cada corrida; nunca la de producción ni una fija en el repo.
- Pendiente (R-GUARDA): cablear el servicio y la app; esta pieza solo trae el cifrado y la carga de claves.

### El servicio de las alertas (`inv-008-alertas`)

Contenedor propio, con la misma imagen de la app y otro entrypoint (`/app/alertas/servicio-alertas.mjs`), igual que `inv-008-ia` y `inv-008-precios`. Evalúa las alertas del plan (nivel cruzado, cerca del nivel, movimiento, caída, dato viejo y fecha ex) con lo que el servicio de precios ya guardó: no pide nada a internet y no toca a `inv-008-precios`, que sigue con una sola credencial.

- **Cuándo evalúa:**
  - a las 18:15 COT, en días hábiles de la BVC (con el calendario), después de la corrida de precios de las 18:00;
  - con el intradía encendido, además cada 5 min durante la rueda (9:30 a 16:05 COT, con margen por el retraso del dato);
  - una evaluación a la vez; si una sigue en curso cuando llega la siguiente ranura, la omite y lo dice;
  - si falla, espera 60 s y reintenta hasta 3 veces; si no se logra, lo deja en la huella y sigue vivo para la próxima ranura;
  - cada evaluación tiene un plazo de 120 s (si lo vence, cuenta como fallo y se reintenta);
  - si la de las 18:15 queda en FALLO, o se omitió porque había otra en curso, se reintenta cada 10 min hasta las 23:59 COT mientras no haya un OK;
  - si arranca después de las 18:15 de un día hábil (un despliegue, un reinicio), evalúa la de hoy **solo si hoy no hubo ya un intento del cierre**: antes de cada evaluación del cierre escribe la marca `intento-cierre` (el día) en `/estado`. Así, si una evaluación mata el proceso (OOM) y `restart: always` lo levanta, no la repite en bucle ni sube el `oom_kill` que vigila la convivencia con PI. Sin poder escribir la marca, no recupera nada. Lo ya guardado no se duplica.
- **Qué corre:** la misma lógica que `npm run alertas:evaluar` (`src/alertas/correr.ts`), **en el mismo proceso** y no en un hijo como en precios: es una lectura y unos INSERT breves con un solo cliente de la base, y un segundo Node con su propio motor de Prisma no cabe en 64 MiB. Al arrancar revisa que la conexión sea la del rol `inv_alertas` (`current_user`), como el script.
- **Su credencial:** `INV_ALERTAS_DATABASE_URL` en el archivo de producción (opcional; plantilla: `env-inversiones-production.example`), con el formato `postgresql://inv_alertas:<clave>@inv-008-db:5432/inversiones?connection_limit=2`. Sin ella el servicio queda sano y **en espera** (`SIN_SECRETO`): con latido, sin tocar la base. Con la de otro rol, también en espera (`SECRETO_INVALIDO`). Después de ponerla, `crear-roles-prod.sh` le da `LOGIN` y la clave a `inv_alertas`, y un despliegue o `reanudar-008.sh` recrea el contenedor.
- **Conexiones:** el rol `inv_alertas` tiene un límite de 2 conexiones. Se reparten una del bucle y una de `ahora`: los dos procesos abren la base con `connection_limit=1` aunque la URL diga 2 (el servicio la fuerza, sin tocar el archivo de producción). Así `ahora` cabe mientras el bucle vive, y las consultas en paralelo de la evaluación (`leer-entrada` lanza 4 a la vez) hacen cola en vez de pedir conexiones de más. Si se corre `ahora` mientras el bucle evalúa (las 18:15), se atienden en su conexión cada una; no chocan. Sin esa regla, `ahora` fallaba con P2037 («demasiadas conexiones»).
- **Cómo se enciende la rueda:** con `INV_INTRADIA_ENCENDIDO=1` en el archivo de producción y un despliegue. Es **la misma variable** que usa `inv-008-precios` (una sola línea del archivo alimenta a los dos servicios, y el despliegue comprueba que coincidan): sin ella o con cualquier otro valor, el intradía queda apagado y las alertas solo se evalúan a las 18:15.
- **Red:** solo `inv-008-red-interna` (la base), que es `internal`: sin salida a internet y sin puertos publicados.
- **Su volumen:** `inv-008-alertas-estado`, montado en `/estado` (huella y marca). Es un volumen nombrado **de disco** (unos pocos bytes) y no un tmpfs como el de precios, porque la marca debe sobrevivir a los reinicios del contenedor; la imagen trae `/estado` del usuario 10008 (0700) y el volumen nuevo copia ese dueño. Como cualquier volumen, no se borra en producción.
- **Límites:** 64 MiB sin swap (`mem_limit` y `memswap_limit`), `cpus` 0.1, `cpu_shares` 64, 48 pids, solo lectura, `cap_drop: [ALL]` y `no-new-privileges`. **Sin medir en el VPS:** se mide con `medir-memoria.sh` en el primer despliegue. Que el motor de Prisma y Node quepan en 64 MiB es la duda; si no caben, se sube el límite con el visto bueno de PI. El compose cambia de servicios, así que ese despliegue lleva la espera de 600 s antes de medir.
- **Con una imagen anterior al servicio** (una vuelta atrás) no se cae: su arranque ve que falta el bundle y queda en espera.
- **Qué revisa el despliegue:** que esté `healthy`, con el bundle, sin puertos, solo en la red interna (internal y con la puerta de enlace aislada), con su entorno por nombres (su credencial solo del rol `inv_alertas` y el interruptor del intradía) con el mismo interruptor que precios, y **en caliente** solo lectura, `cap_drop: [ALL]`, `no-new-privileges`, tope de procesos y usuario 10008. Lee además su huella: `SECRETO_INVALIDO` aborta; `SIN_VERIFICAR` avisa y sigue.
- **Para el vigía:** `/estado/bucle` (el latido, con el estado `ESPERANDO`, `CORRIENDO`, `SIN_VERIFICAR` (el rol de la conexión aún no se comprobó: p. ej. `inv_alertas` sin `LOGIN`), `SIN_SECRETO`, `SECRETO_INVALIDO` o `DETENIDO`) y `/estado/ultima-corrida` (`resultado` `OK`, `AVISO` o `FALLO`, la ranura `CIERRE` o `RUEDA`, los instantes y los conteos). Es el mismo formato clave=valor de la huella de precios.
- **Medir el pico de memoria (primer despliegue):** el servicio trae un modo de una sola evaluación, `ahora`, que corre una vez con el rol revisado y sale (0 bien, 3 alguna alerta no se guardó, 1 cualquier error, también el de la base o el de demasiadas conexiones; sin calendario ni marca). En el **primer despliegue** se corre una vez y se mide:

  ```bash
  "${COMPOSE[@]}" exec -T inv-008-alertas node --max-old-space-size=32 /app/alertas/servicio-alertas.mjs ahora; echo "salida: $?"
  ```

  - Corre como un segundo proceso dentro de los 64 MiB, junto al bucle: es la cifra conservadora.
  - Después se lee `memory.peak` del cgroup del contenedor (la ruta exacta, por verificar en el VPS) y se compara con 64 MiB; el resultado va al ESTADO y al presupuesto de `convivencia-pi.md` para el visto bueno de PI.
- **Ver qué hizo:** `"${COMPOSE[@]}" logs --tail 50 inv-008-alertas`. El log solo trae conteos, estados y códigos: nunca la URL, ni nemotécnicos ni precios.

### El servicio de precios (`inv-008-precios`, D-018)
- **Qué es:** un contenedor permanente con la imagen de la app y otro entrypoint, `node --max-old-space-size=64 /app/precios/servicio-precios.mjs bucle` (`scripts/servicio-precios.ts`, `src/servicio-precios/`):
  - de lunes a viernes, a las 18:00 COT, trae los cierres de Yahoo (`.CL`), el valor de unidad de la SFC y el historial de dividendos de Yahoo con los mismos CLI de `scripts/` (`precios`, `fondo` y luego `dividendos`), y después la TRM de la SFC y la revisión de la frescura de las series (`trm` y `series`, abajo), cada uno como proceso hijo, con plazo de 15 min por tarea y **sin reintentos**;
  - **captura de dividendos (tarea `dividendos`, `scripts/actualizar-dividendos.ts`):** sin proceso nuevo ni puerto nuevo; es una tarea más de la corrida de las 18:00 COT, después de `fondo`, y no lleva opciones (`--desde` no se le pasa). Pide a Yahoo (`.CL`, `GET /v8/finance/chart/<NEMO>.CL?interval=1d&range=5y&events=div`, solo los dos hosts de la lista blanca, sin redirecciones, tope de 1 MiB y plazo de 10 s) los dividendos de las especies con posición o con regla en el plan vigente y los guarda en `dividendo_yahoo`. Es una fuente NO oficial: la pantalla `/dividendos` la muestra «por verificar».
    - **una vez por día:** el archivo `dividendos-dia` del volumen de la huella (día, peticiones y si la corrida se hizo) hace que la segunda corrida del mismo día de Colombia salga con 0 «ya se hizo hoy» sin pedir nada. Queda hecha al terminar con 0 o con 3; tras un bloqueo, un tope o un error de la base no. Sin carpeta de estado (en el Mac) no hay esa guarda ni tope diario.
    - **topes:** 20 especies por corrida (con más, cada día empieza en otra) y 60 peticiones por día de Colombia; la pausa entre pedidos y el host son los del intradía (`INV_INTRADIA_PAUSA_MS`, `INV_INTRADIA_HOST_YAHOO`). Un 429, 403 o 401 corta la corrida en esa petición, sin reintentos. Salida: 0 bien · 3 alguna especie falló · 5 tope diario · 7 bloqueo · 1 error · 2 uso. Para el resultado de la corrida de las 18:00, un 7 o un 5 de `dividendos` es FALLO y un 3, AVISO.
    - **`dividendo_yahoo` es permanente** (migración `20261128120000_dividendo_yahoo`): solo inserción y sin retención; todo UPDATE y todo DELETE se rechaza (salvo el dueño con la marca, abajo). Si Yahoo corrige un evento (mismo instante, otro valor) entra una fila nueva y la vieja no se toca (la pantalla toma la de `traidoEn` más reciente y marca «Yahoo cambió el valor»). Lo que Yahoo ya no publica no se borra: solo se cuenta en el reporte (`ya no publicados`). `inv_precios` recibe SELECT e INSERT por columna (sin `traidoEn`, que pone la base) y ningún DELETE ni UPDATE; la base acota su inserción (fuente `yahoo:div`, ni del futuro ni de más de 6 años). Para quien no es dueño, un mismo evento admite a lo sumo 5 valores distintos y una especie a lo sumo 2.000 filas por especie (200 eventos × 5 valores = 1.000 en el peor caso legítimo, con el doble de margen), con un candado de transacción por especie; el servicio descarta antes lo que la base rechazaría (lo del futuro o de más de 6 años, y los valores nuevos de un evento que ya tiene 5, que omite y cuenta) y, si aun así rechaza un dato, reintenta de a uno para no perder los demás eventos de la especie. Una respuesta de Yahoo sin la clave `events` no es falla: es una especie sin dividendos en 5 años (0 dividendos). El reporte cuenta, sin valores, las especies cuyo valor vigente difiere de lo que Yahoo publica hoy («N vigentes distintos de Yahoo»).
    - **Riesgo residual de `dividendo_yahoo`:** con la clave de `inv_precios` se pueden insertar dividendos falsos de cualquier especie, dentro de los topes del valor y de la antigüedad (la base no puede comparar contra Yahoo), y no caducan ni se corrigen sin el dueño (a diferencia de `precio_negocio`, aquí no hay retención); el volumen queda acotado a 2.000 filas por especie y 5 valores por evento. Cuando un evento llega a 5 valores y Yahoo cambia de nuevo, el servicio OMITE el valor nuevo de un evento lleno (5 valores): no se lo envía a la base y lo cuenta como `TOPE_VALORES_EVENTO` (informativo: el reporte imprime el total y una línea por especie con su id interno y el conteo, sin valores). Eso NO deja la especie en fallidas y NO deja la corrida en AVISO (la salida sigue en 0); un valor que ya estaba guardado no es nuevo y no se cuenta. Si la lectura del servicio no vio el evento lleno el filtro no decide y se envía tal cual. Eso pasa con la lectura truncada y con lo anterior al inicio de la ventana leída: solo se lee desde `ahora − 5 años + 7 días`, y lo anterior, hasta los 6 años que acepta la base, no se filtra (la captura pide `range=5y`, así que los eventos reales de esa franja son sobre todo el margen de 7 días). Allí la base decide, el lote falla y el reintento de a uno lo resuelve, contado como omitido (sin AVISO; cuesta unas sentencias más por corrida). Ojo con lo que el conteo dice: el conteo de omitidos de eventos LLENOS es ESPERADO mientras Yahoo reescale la serie (cada día llega un valor nuevo por evento) y NO es señal de anomalía. La anomalía real es un evento NUEVO (que no estaba lleno) que sale omitido, o un `TOPE_FILAS_ESPECIE` (la corrida queda en AVISO). Un valor omitido sale con código 0 y, si fuera una corrección real de Yahoo, la pantalla sigue mostrando el valor guardado viejo: el control es manual, por el log y por el cruce con lo decretado y lo cobrado (chips D2). Ante una anomalía el dueño revisa los valores de ese instante y borra los equivocados con el procedimiento de abajo (`SET LOCAL inv.reversion = 'on'`). Si una especie llega a su tope de 2.000 filas, la base rechaza y la especie queda en fallidas con `TOPE_FILAS_ESPECIE` (salida 3, la corrida en AVISO): eso sí es una anomalía y se revisa igual. Un rechazo de dato sin clasificar sigue dejando la especie en fallidas con `DATO_RECHAZADO_BASE`. La pantalla los trata como «por verificar» y los cruza contra lo cobrado y lo decretado; el guardián del esquema no lo detecta.
  - **la TRM (tarea `trm`, `scripts/actualizar-trm.ts`, P7 cerrado por Jelk el 20-12):** otra tarea de la corrida de las 18:00 COT, después de `dividendos`, sin opciones. Pide a la SFC (dataset 32sa-8pi3 de `www.datos.gov.co`, que ya está en la lista blanca de `src/servicio-precios/buscador.ts`: no se tocó) las vigencias de `hoy − 35 días` a `hoy + 1` (el adelanto del catálogo) y las guarda por el camino único de las series (`src/datos-oficiales/series/guardar.ts`, sin CSV ni sobre): **una vigencia igual no escribe**, así que repetir los 35 días cada día no cambia nada.
    - **con lunes a viernes basta:** la SFC publica el fin de semana por adelantado como una sola vigencia (el viernes trae sábado a lunes); se espera que un festivo entre en la misma vigencia (por verificar, abajo).
    - **salida:** 0 bien (también sin cambios) · 3 con filas descartadas, con días que una revisión dejó sin vigencia o con un fallo de guardado de la serie · 1 si la SFC falló (`TRM_*`), no llegaron filas o la base dio error · 2 por uso. Imprime solo conteos, códigos y fechas. Para la corrida de las 18:00, un 3 es AVISO y un 1, FALLO; la huella `ultima-corrida` suma `trm=<código>`.
    - **lo que el host sabe y lo que no:** la entrada de `br-inv008-prec` está aislada y la salida es libre; **el firewall del host no filtra por destino**. Lo único que limita a qué hosts sale el servicio es `HOSTS_PERMITIDOS` del código (comprobado por el Líder en el host el 20-12).
    - **`inv_precios` y la TRM (migración `20261221030000_series_trm_precios`):** SELECT (`id, serie, desde, hasta, valor, fuente, "traidoEn", "reemplazadoEn"`), INSERT (esas menos `"reemplazadoEn"`) y UPDATE de `"reemplazadoEn"` sobre `valor_serie_oficial`, por columna, sin DELETE ni TRUNCATE. Un disparador (`valor_serie_oficial_rol`, para todo rol que no sea el dueño) deja insertar solo la serie `TRM` de la fuente `sfc:32sa-8pi3`, con valor entre 100 y 50000, vigencia de a lo sumo 7 días, que empiece a lo sumo un día después de hoy y que no termine hace más de 40 días (la tarea pide 35), y solo retirar filas de la TRM que no terminen hace más de 40 días. El retiro no mira la fuente a propósito (el servicio reemplaza también una TRM de BanRep cargada por la vía B). **Riesgo residual:** con la clave de `inv_precios` se puede retirar y reemplazar por valores falsos, dentro de la banda 100–50000, cualquier TRM de los últimos 40 días (la tarea corrige lo de los últimos 35 en su corrida siguiente; lo anterior ya no lo toca la clave de `inv_precios`). La banda es un filtro de cordura, no una prueba de verdad: la base no puede cotejar con la SFC. Un `hasta` falso de hasta hoy + 7 puede esconder una TRM atrasada hasta unos 10 días, y una fila falsa vigente no se ve como hueco. **Reversa por código** (solo si se despliega con el migrador una imagen anterior; con `--sin-migrar` no corre el guardián): `DROP TRIGGER valor_serie_oficial_rol ON valor_serie_oficial; DROP FUNCTION inv_valor_serie_oficial_rol();`.
  - **la frescura de las 4 series (tarea `series`, `scripts/revisar-series.ts`):** después de `trm` y aunque `trm` falle. Sin red y solo con SELECT, calcula la frescura de TRM, TPM, IBR_3M_EA e IPC_INDICE con el catálogo y escribe el archivo `series` de la huella (formato `clave=valor`: `formato=1`, `calculado` y, por serie, `<s>_hasta` y `<s>_atrasada_desde` como época; **nunca valores**). Si la base falla no reescribe la huella y sale con 1.
    - **cuándo una serie está «atrasada»:** TRM, el `hasta` del último valor más 3 días; TPM e IBR_3M_EA, más 7 (los umbrales del catálogo, los mismos de la pantalla); IPC_INDICE, el **día 12** del segundo mes siguiente al del último índice (el índice de noviembre se espera hasta el 12 de enero; antes del 12 no hay aviso); sin datos, ya.
    - **el vigía de 008 avisa por Telegram** (`docker/vigia/vigia.sh`, que ya monta la huella en solo lectura): un aviso por serie al pasar su día, un RESUELTO cuando vuelve, sin recordatorios; sin archivo no hay alarma (el tmpfs vacío tras un reinicio; por eso el bucle corre `series` **una vez al arrancar**, sin esperar a las 18:00, y el archivo existe tras cada arranque: si esa tarea falla siempre, el archivo no aparece y el vigía queda ciego para las series, así que un arranque con `series` en rojo en el registro del servicio se revisa a mano), una huella con números de más de 12 dígitos, un `calculado` a más de un día en el futuro o un formato distinto se trata como dañada (no avisa y no cambia banderas), y si `calculado` tiene más de 4 días (`VIGIA_SERIES_HUELLA_MAX_S`, 345600 s) avisa «la frescura de las series no se recalcula». No lleva token ni valores. **BanRep caído se nota a los 7 días en el vigía**; el mismo día solo en el registro local del Mac (PR de la carga del Mac). El primer día de despliegue el vigía avisará TPM e IBR (siguen atrasadas) y quizá el IPC: es lo esperado. La huella se recalcula en cada corrida (18:00 L-V y al arrancar), no al cargar: una serie cargada a mano o por el Mac después de la última corrida sigue «atrasada» para el vigía y el RESUELTO llega con la corrida siguiente (el PR de la tarea del Mac debe recalcular la huella tras cargar).
    - **deuda con fecha (20-12):** la pantalla Datos oficiales usa 45 días para el IPC (cae entre el día 14 y el 17), y el aviso del vigía usa el día 12. No se alinean en esta tanda (`frescura.ts` no se toca).
    - **por verificar:** si la SFC publica el festivo (puente) dentro de la misma vigencia y con el adelanto de 1 día (si no, el vigía avisaría la TRM atrasada después de un puente); la hora a la que la SFC publica la TRM del viernes (si fuera después de las 18:00 COT, el aviso saldría el lunes temprano); la hora de BanRep y el rezago de TPM e IBR.
  - no mira festivos: ese día los CLI no guardan nada. Una corrida perdida no se recupera (cada corrida trae 10 días).
  - **precios cada minuto (ciclo intradía), APAGADO por omisión:** además, si se enciende (`INV_INTRADIA_ENCENDIDO=1`, lo decide Jelk), durante la rueda (lunes a viernes, de 09:30 a 16:25 COT por omisión: la apertura y el cierre de las 16:00 más la cola del retraso de Yahoo, que entrega con un retraso medido de 16 a 30 minutos) pide a Yahoo las barras de 1 minuto de hoy de las acciones con posición o con regla en el plan vigente y las guarda en `precio_intradia`, sin duplicar. Es la tarea `intradia`, un proceso hijo por ciclo, cada 60 s por omisión:
    - **peticiones:** una por especie y por ciclo, una tras otra y espaciadas 500 ms (el endpoint de barras es de un símbolo). No se agrupan en una sola petición: el endpoint `v8/finance/spark` responde 200 con varios símbolos, pero para las especies `.CL` devuelve barras incompletas (61 frente a las 390 del `chart` individual del mismo día), así que se mantiene una petición por especie. Con 12 especies, 12 por ciclo y 4 980 al día (415 ciclos). Ante un 429 el ciclo se detiene y el servicio espera el doble, el cuádruple… hasta 15 min; un ciclo bueno reinicia la espera;
    - **bloqueo:** un 429, 401, 403 o 999 de Yahoo corta el ciclo en la primera petición y sale con 7; si fallan TODAS las peticiones, con cualquier código (404, 5xx, red, sin datos o formato raro), también 7. Un 404 de una especie suelta no es un bloqueo (código 3). Tras un 7 el servicio espera el doble, el cuádruple… hasta 15 min; con **4 códigos 7 seguidos el ciclo se detiene hasta el día siguiente** y la huella `intradia` queda en `LIMITADO` con `limitados=4`: **el vigía lo avisa por Telegram** (una vez, y otra cuando vuelve). Cuentan para la racha los códigos 7 (algún 401, 403, 429 o 999, o TODAS las peticiones por red, tiempo o 5xx) y el tiempo vencido del hijo (`TIEMPO`);
    - **fallo de datos (código 8):** si TODAS las peticiones fallan pero no por bloqueo (404, sin datos, formato raro, o una mezcla), el servicio espera de forma exponencial, pero NO cuenta para la racha de 4 ni el vigía dice «Yahoo bloqueó»; la huella queda en `FALLO_DATOS`. Un 404 de una sola especie es un código 3 y no corta;
    - **topes fijos** (`src/precios/intradia/tope.ts`): a lo sumo 20 especies por ciclo y 9 000 peticiones por día de Colombia (12 especies a un ciclo por minuto son 4 980). Al llegar se deja un aviso en el log; con el tope del día alcanzado el ciclo sale con 5 y la huella queda en `TOPE_DIA` hasta mañana. El total del día vive en el archivo `intradia-dia` de la huella (un tmpfs): es APROXIMADO, porque al reiniciar el servicio la cuenta empieza de cero. Si el archivo existe y no se puede interpretar, se trata como tope alcanzado (falla cerrada); si no se puede guardar, el ciclo avisa en el log y no pierde su resultado;
    - **festivos:** el ciclo lee `calendario_bvc`; si hoy no hay rueda, sale con código 4 y el servicio no insiste ese día. Un año que `calendario_bvc` no cubre se trata como hábil entre semana, con aviso. Pasadas las 10:30 COT, si ninguna especie trae una sola barra de hoy (y ninguna falló), el ciclo sale con 6; con DOS ciclos seguidos así, el servicio deja la huella en `SIN_BARRAS` («sin barras de hoy y sin calendario del año: posible día no hábil») y reintenta cada 30 min, sin congelar el día: si llegan barras, todo sigue normal. Antes de las 10:30 no se juzga: Yahoo entrega con un retraso medido de 16 a 30 minutos y la rueda abre a las 9:30. Una especie muy ilíquida, sola, podría dar falsos «sin barras»;
    - **el pedido final (17:10 COT, `INV_INTRADIA_FINAL_COT`):** con el interruptor encendido, el bucle lanza UNA corrida extra por día hábil, `intradia --final`, ya fuera de la ventana de los ciclos y antes de las 17:30 (así no se cruza con la corrida de las 18:00). Corre una sola vez por día, salga como salga; no corre con el día en código 4 o 5, ni con una corrida de las 18:00 pendiente, ni con un ciclo en curso (espera al siguiente tic); cuatro bloqueos seguidos detienen los ciclos, no este pedido, que se intenta igual, una vez. Tiene su propio plazo, `PLAZO_FINAL_MS` de 180 s, y deja su huella (la clave `final`, en segundos Unix). Trae otra vez el día de cada especie (los mismos topes: 20 especies y 9 000 peticiones por día) y lo coteja con lo guardado:
      - **nuevas:** una barra que Yahoo ya publica y no estaba (la de las 15:59, por ejemplo) se guarda como siempre, sin duplicar; el último negocio de la meta de cierre entra como cualquier ciclo;
      - **corregidas:** si para una barra ya guardada Yahoo publica un precio distinto, la barra original no se toca y queda una fila nueva en `correccion_precio_intradia` (secuencia 1, 2…, el precio anterior y el nuevo, con la hora de observación que pone la base). El precio vigente es el de la última corrección: lo leen las alertas y la app. Las alertas ya emitidas no se tocan. Con FICTICIA-A guardada en 1.000 y Yahoo diciendo 990, queda una corrección de 1.000 a 990 y las alertas leen 990; un segundo pedido final no escribe nada. Las correcciones de la meta quedan fuera (el negocio solo entra si es nuevo);
      - **ausentes:** lo guardado que Yahoo ya no publica solo se cuenta: no se borra ni se corrige nada, y queda sin aviso en /alertas (es solo un conteo en el CLI);
      - el CLI imprime «Pedido final: N nuevas, M corregidas, K que Yahoo ya no publica», solo conteos. Un rechazo de la base a las correcciones de una especie va a `fallidas` como `CORRECCION_RECHAZADA` (sin valores) y las demás especies siguen;
      - **la tabla `correccion_precio_intradia`** (migración `20261127190000_correccion_precio_intradia`) es de solo inserción, como las otras dos: UPDATE nunca; DELETE solo de lo de más de 60 días (por el instante de la barra). `inv_precios` recibe SELECT, INSERT sin `observadaEn` y DELETE de tabla: es la tercera y última tabla con un privilegio de tabla completa. `inv_alertas` lee tres columnas (la barra, la secuencia y el precio) y el `id` de la barra; `inv_ia` nada. Para el rol que no es el dueño, la base acota: fuente `yahoo`, barra de hoy o de ayer, instante igual al de la barra, secuencia = la última más 1 y precio anterior = el vigente; dos pedidos a la vez sobre la misma barra se serializan por un candado de transacción. La retención borra en una transacción y en este orden: primero las correcciones y después las barras y los negocios (la llave es RESTRICT). La cadena de una barra llega a 10 correcciones como máximo (CHECK de la secuencia) y la barra tiene que ser de Yahoo. Una corrección de menos de 60 días solo la retira el dueño con `SET LOCAL inv.reversion = 'on'` (procedimiento abajo);
      - **por verificar:** que a las 17:10 COT Yahoo ya publique la subasta de cierre y las correcciones del día (el retraso medido de 16 a 30 minutos lo hace probable; con la rueda de verano de Nueva York cambia la hora).
    - **la depuración** corre una vez al día aunque el interruptor esté apagado (no usa la red);
    - **`--ahora` dentro de la ventana:** `--ahora` corre en otro contenedor (`run`) con su propio corredor, así que dentro de la ventana de la rueda el hijo `intradia` del bucle y los hijos de `--ahora` (`precios`, `fondo`) pueden correr a la vez: el candado de corrida solo ordena la corrida de las 18:00 frente a `--ahora`, no el ciclo intradía. Son dos procesos que suman memoria del VPS y peticiones a Yahoo; mejor lanzar `--ahora` fuera de la ventana;
    - **pedir solo desde la última barra** (`period1` y `period2` en lugar de `range=1d`): NO implementado. **Por verificar en vivo** si Yahoo lo acepta con `interval=1m` para estas especies; mientras tanto cada petición pide `range=1d` (todas las barras del día);
    - **el User-Agent** de las peticiones es el mismo `Mozilla/5.0` de los cierres: no se cambia aquí. Es una decisión de Jelk junto con los términos de Yahoo;
    - **retención:** una vez al día, antes del primer ciclo, `intradia --depurar` borra lo de más de 60 días (`INV_INTRADIA_RETENCION_DIAS`, de 60 a 365). La tabla es de solo inserción: su disparador solo deja borrar lo de más de 60 días y nunca editar, y `inv_precios` recibe el DELETE de tabla (la única excepción a sus permisos por columna) por esa razón. 60 días corridos son siempre al menos 30 días hábiles;
    - **configuración** (opcional; sin ella rigen los valores por omisión de `src/servicio-precios/intradia-configuracion.ts`): `INV_INTRADIA_ENCENDIDO` (por omisión APAGADO: solo `1` o `true` encienden; vacío, `0` o un valor raro lo apagan, y el raro deja aviso), `INV_INTRADIA_CICLO_SEG` (de 30 a 3600, 60 por omisión; fuera de rango cae a 60 con aviso), `INV_INTRADIA_DESDE_COT`, `INV_INTRADIA_HASTA_COT`, `INV_INTRADIA_FINAL_COT` (17:10 por omisión; posterior al hasta y anterior a las 17:30, y si no cae a las 17:10 con aviso), `INV_INTRADIA_PAUSA_MS`, `INV_INTRADIA_RETENCION_DIAS` e `INV_INTRADIA_HOST_YAHOO` (`query1` por omisión o `query2`: dos hosts fijos del buscador, no una URL; cualquier otro valor da `INTRADIA_URL_INVALIDA`, cae a query1 y avisa en el log). Lo inválido cae a la omisión y avisa en el log, sin repetir el valor;
    - **huella:** el archivo `intradia` del volumen de la huella (estado, último ciclo, código, ciclos, fallos seguidos y `limitados`, los bloqueos seguidos). El vigía lee `estado` y `limitados` (volumen montado en `/precios-estado`, solo lectura). El log trae solo códigos y conteos, nunca precios ni nemotécnicos;
    - **por verificar:** el retraso real de Yahoo en rueda, el horario de la rueda con el horario de verano de Nueva York (8:30 a 15:00, según fuentes secundarias: habría que cambiar `INV_INTRADIA_DESDE_COT` y `INV_INTRADIA_HASTA_COT`) y que Yahoo acepte 12 peticiones por minuto sin responder 429;
    - **riesgo y decisión de Jelk:** los términos de Yahoo prohíben el acceso automatizado (`INVESTIGACION-FUENTES-PRECIOS-BVC.md`). Un 429 o un 403 sostenido puede bloquear la IP del VPS, que se comparte con PI, y afectar también los cierres diarios. Se apaga con `INV_INTRADIA_ENCENDIDO=0` (o quitando la variable). La frecuencia y el encendido los decide Jelk.
- **Lo que lo limita:** usuario 10008, sistema de archivos de solo lectura, `cap_drop: ALL`, `no-new-privileges`, 96 MiB con `mem_limit` = `memswap_limit`, 0.25 CPU, 64 procesos, sin puertos y con el `ulimits` de core en 0.
  - Su única credencial es la del rol `inv_precios`. Sus redes: la interna (para la base) y `inv-008-red-precios`, la única con salida. El puente tiene nombre fijo, `br-inv008-prec`, para la regla de firewall del host que pone PI.
  - El buscador solo llega a su lista blanca fija: `query1` y `query2` de Yahoo y `www.datos.gov.co`, sin seguir redirecciones y solo por IPv4 pública. La red no filtra por destino: lo limita el código.
- **Sin el secreto no se cae.** Si `INV_PRECIOS_DATABASE_URL` no está, o trae una credencial ajena, el servicio queda sano en espera (`SIN_SECRETO` o `SECRETO_INVALIDO` en su log y en su huella), con latido.
- **Cómo se pone el secreto:** la línea `INV_PRECIOS_DATABASE_URL` la agrega Jelk en el VPS, sin verla (§2). El servicio exige el formato `postgresql://inv_precios:<clave>@inv-008-db:5432/inversiones?connection_limit=2` (solo los parámetros `schema`, `connection_limit`, `connect_timeout` y `pool_timeout`; sin `host` ni `hostaddr`) y nunca imprime la URL.
- **Cómo se despliega:**
  - la guarda `imagen_con_servicio_precios <sha>` mira en el clon, con git, si el commit trae `src/servicio-precios/bucle.ts`;
  - si lo trae, `desplegar-prod.sh` lo levanta con los permanentes y lo verifica (`verificar_servicio`): corriendo con la imagen enviada y healthy, sin puertos, solo en sus dos redes, y con el entorno de una lista blanca por nombre (el ENV de la imagen más `DATABASE_URL` y `TZ`; cualquier otra variable aborta);
  - si la imagen es anterior al servicio, lo baja con `--scale`; si no se sabe, el despliegue aborta (`--estricto`);
  - la vuelta atrás aplica la misma guarda al sha al que vuelve;
  - el primer despliegue con el servicio cuenta el servicio nuevo en la espera (600 s).
- **`--ahora`: una corrida ya** (la carga histórica), con la huella y el candado de corrida:
  ```sh
  sudo env INV_TAG=$(sudo cat <raíz>/estado/sha-actual) $COMPOSE run --rm -T --no-deps inv-008-precios --ahora --desde AAAA-MM-DD
  ```
  - Salida: 0 bien · 3 aviso (algún CLI salió con 3) · 1 fallo · 2 uso · 64 sin el secreto o con una credencial ajena · 75 otra corrida en curso (el bucle o un `--ahora`).
  - Los CLI salen con 3 tanto por una especie sin dato como por una caída de Yahoo: hoy no se distinguen.
- **Corregir o borrar en `precio_intradia` (procedimiento del dueño):** la tabla es de solo inserción. El disparador de INSERCIÓN (`precio_intradia_insercion`) deja pasar sin sus topes al rol dueño (el de las migraciones y la restauración); los demás roles (`inv_precios`) quedan acotados (fuente yahoo, no futuro, minuto exacto, de hoy o ayer). El de RETIRO (`precio_intradia_retiro`) solo deja borrar lo de más de 60 días y nunca editar, con UNA salida: el rol dueño, dentro de una transacción con la marca local, igual que las demás tablas de solo inserción. La marca sola no basta (`inv_precios` o cualquier otro rol no puede ni con ella) y no sobrevive a la transacción:
  ```sql
  BEGIN;
  SET LOCAL inv.reversion = 'on';
  -- el UPDATE o el DELETE puntual, con su WHERE
  COMMIT;
  ```
  Nunca desde el servicio ni con `inv_precios`; deje constancia de qué se corrigió y por qué. No se desactiva el disparador.
- **Corregir o borrar en `correccion_precio_intradia` y en `precio_negocio` (procedimiento del dueño):** igual que `precio_intradia`: las dos son de solo inserción y sus disparadores de retiro (`correccion_precio_intradia_retiro`, `precio_negocio_retiro`) solo dejan borrar lo de más de 60 días; lo más joven solo lo toca el dueño, dentro de una transacción con `SET LOCAL inv.reversion = 'on'`, nunca el servicio ni `inv_precios`. Para una corrección falsa o equivocada, bórrela con su WHERE puntual (la barra original no se toca). Si borra una corrección que no es la última de su cadena, la cadena queda con un hueco y la base rechazará la siguiente: borre desde la última hacia atrás. Deje constancia de qué se corrigió y por qué; no se desactiva el disparador.
  ```sql
  BEGIN;
  SET LOCAL inv.reversion = 'on';
  -- DELETE FROM correccion_precio_intradia WHERE id = '<id>';  (o el DELETE de precio_negocio, con su WHERE)
  COMMIT;
  ```
- **Corregir o borrar en `dividendo_yahoo` (procedimiento del dueño):** la tabla es permanente y de solo inserción: su disparador de retiro (`dividendo_yahoo_retiro`) rechaza todo UPDATE y todo DELETE, sin excepción por antigüedad. Una sola salida: el rol dueño, dentro de una transacción con `SET LOCAL inv.reversion = 'on'`; la marca sola no basta (`inv_precios` o cualquier otro rol no puede ni con ella) y no sobrevive a la transacción. El disparador de INSERCIÓN deja pasar sin sus topes al dueño; `inv_precios` queda acotado. Para un evento falso o equivocado, bórrelo con su WHERE puntual; deje constancia de qué se corrigió y por qué; no se desactiva el disparador.
  ```sql
  BEGIN;
  SET LOCAL inv.reversion = 'on';
  -- DELETE FROM dividendo_yahoo WHERE id = '<id>';
  COMMIT;
  ```
- **Huella para el vigía:** el servicio escribe `bucle`, `ultima-corrida` y `corrida.candado` (en `clave=valor`) en el volumen `inv-008-precios-estado`, un tmpfs de 64 KiB solo para él. El vigía monta TODO el volumen de la huella en solo lectura (`/precios-estado`: ve también `bucle`, `ultima-corrida`, `corrida.candado` e `intradia-dia`, que no contienen precios ni datos del portafolio) y lee solo `intradia` (precios cada minuto detenidos por Yahoo); del resto de la huella todavía no lee nada.
- **Por verificar en el VPS:** la imagen amd64 y la medición de memoria del servicio (`medir-memoria.sh`) en el primer despliegue; Yahoo y la SFC reales en el primer `--ahora`; la corrida de las 18:00 en vivo; y la regla de firewall del host para `br-inv008-prec`, que pone PI.

**Política de migraciones**, como PI:
- en producción, solo `prisma migrate deploy`;
- solo migraciones **aditivas**: columnas nuevas con nulos o con valor por defecto, y nunca un DROP ni un RENAME en el mismo despliegue que la quita del código;
- antes de cualquier DROP, revisar `pg_depend`;
- el guardián del esquema (`scripts/verificar-esquema.sql`) corre después de `migrate deploy`, con su propio `search_path = public`. Compara contra las definiciones canónicas de PostgreSQL 16:
  - **índices únicos y parciales** (los únicos de Prisma sostienen la idempotencia de las cargas): definición exacta, unicidad, y que estén válidos, listos y vivos. Ningún índice del esquema puede quedar a medias, aunque no esté en la lista;
  - **llaves primarias y foráneas:** definición exacta, con su ON DELETE y ON UPDATE (todas RESTRICT/RESTRICT), y validadas. Toda FK debe tener un índice que empiece por sus columnas;
  - **CHECK y EXCLUDE:** definición exacta y validados. Los de su lista `sin_validar` se aceptan NOT VALID hasta que una migración posterior los valide. Antes de esa migración, el dueño corre `scripts/contar-sin-validar.sql` (solo lectura, solo conteos);
  - **disparadores:** definición exacta (`pg_get_triggerdef`: eventos, `UPDATE OF`, `WHEN` y función) y habilitados. Ninguno sobra y ninguno está deshabilitado, incluidos los internos de las FK;
  - el **md5** del código de cada función escrita a mano;
  - las **extensiones**;
  - **cada tabla de las migraciones** (45): una ausente se nombra «tabla x» (antes abortaba con el nombre de una llave, «llave x_pkey», nunca con el de la tabla);
  - el rol obligatorio **`inv_app`**: sin él abortaría con «rol obligatorio inv_app», porque los bloques de membresía no revisarían nada de él y pasarían en silencio (`inv_dueno` no se exige aquí: lo exige `verificar_roles` de `desplegar-prod.sh`; los otros roles de servicio son opcionales) (`cc68d18ac`).

  Si algo falta o cambió, aborta antes de levantar la app. Si la migración misma falla, ver la §10.
- **El migrador corre cuatro pasos** (`docker/migrar.sh`, con `set -eu`: el primero que falla corta y `desplegar-prod.sh` no levanta la app): 1/4 `migrate deploy`; 2/4 el guardián del esquema; 3/4 `docker/migrador/privilegios.sql`; 4/4 **la matriz de privilegios** (`scripts/verificar-privilegios.sql`, `prisma db execute --file`, el mismo comando del guardián). Es un solo bloque `DO` de solo lectura (su texto lo candadea `tests/unit/produccion/verificar-privilegios.test.ts` y la corrida en PostgreSQL real, `tests/integracion/matriz-privilegios.test.ts`, que la corre además dentro de `READ ONLY` como control); el migrador la corre tal cual, sin envolverla en una transacción de solo lectura: su solo lectura la garantiza el candado de texto, no una transacción. **El Líder la corre aparte, en una transacción `READ ONLY`, justo antes de desplegar** (con el mismo archivo, sin cambiarlo; el migrador la corre tal cual): así un aborto se ve antes de detener la app, no después de migrar. Con ella corre la consulta de las extensiones del encabezado de ese archivo (abajo, «La consulta de las extensiones»).
  - **Requisito previo, antes del primer despliegue con el paso 4:** `crear-roles-prod.sh` de M2 debe haberse corrido ya en el VPS (§2). Si `inv_respaldo` sigue con la membresía de `pg_read_all_data` o sin sus `GRANT SELECT`, el paso 4 **aborta DESPUÉS de migrar** (con «inv_respaldo miembro de pg_read_all_data» y un «faltan inv_respaldo SELECT en …» por cada tabla y secuencia): `desplegar-prod.sh` solo comprueba que existan los tres roles y no lo avisa antes de detener la app. No es una migración fallida: el remedio es correr `crear-roles-prod.sh` y volver a desplegar.
  - **Qué aborta** («Matriz de privilegios: sobran N y faltan M», con cada privilegio nombrado): todo privilegio de más o de menos de tablas, vistas, columnas, secuencias y del esquema `public` frente a la matriz de los `GRANT` (incluido `PUBLIC`, un rol desconocido, `GRANT OPTION`, un otorgante que no sea `inv_dueno` y un dueño que no sea `inv_dueno`); **`inv_respaldo`** debe tener SELECT en todas las tablas (también `_prisma_migrations`) y secuencias y USAGE de `public`, y nada más; **cualquier membresía de un rol conocido** (`inv_*`) como miembro o como rol otorgado, y la de cualquier rol en `pg_read_all_data` o `pg_write_all_data` (así quedan cubiertos `pg_execute_server_program`, `pg_read_server_files`, `pg_write_server_files`, `pg_signal_backend`, `pg_monitor` y los demás roles de sistema); y los atributos de los roles conocidos: ninguno con SUPERUSER, BYPASSRLS, CREATEROLE, CREATEDB ni REPLICATION, `inv_dueno` e `inv_app` con LOGIN e `inv_lectura` sin él (el LOGIN de `inv_precios`, `inv_ia`, `inv_alertas` e `inv_respaldo` lo decide su secreto y no se vigila).
  - **También aborta, funciones de `public`** (M-1 de la revisión): las que son miembro de una extensión (fila de `pg_depend` con `deptype 'e'` sobre `pg_proc`: hoy las de `btree_gist` y `citext`, y las de cualquier extensión futura; no se listan a mano) abortan si se les da EXECUTE a un rol con nombre que no sea su dueño ni `inv_dueno` (su EXECUTE a PUBLIC por omisión es lo normal y no aborta) y si son `SECURITY DEFINER`: esa regla aplica también a las de extensión (ninguna función de `btree_gist` ni de `citext` lo es, medido en PostgreSQL 16). Toda función propia (no de extensión) debe estar en la lista de funciones del guardián del esquema (`verificar-esquema.sql`; la matriz repite los nombres y una prueba unitaria exige que las dos listas sean iguales), ser la única con su nombre (la matriz cuenta por nombre: una sobrecarga aborta y el mensaje nombra todas las firmas, con `pg_get_function_identity_arguments`, p. ej. «sobrecarga de f: f() \| f(integer)»; la corrida aparte del Líder ya no depende del paso 2 para verlas), ser de `inv_dueno`, no ser `SECURITY DEFINER` (hoy no hay ninguna) y no dar EXECUTE a PUBLIC ni a ningún rol distinto de `inv_dueno`, ni con `GRANT OPTION` ni otorgado por otro. **Medido** en la base de pruebas con el preludio de producción: los 45 disparadores de las migraciones quedan con `proacl` nulo (EXECUTE implícito a PUBLIC; `inv_app` lo tiene) porque se crearon antes del `ALTER DEFAULT PRIVILEGES` de `crear-roles-prod.sql`, mientras que una función que cree `inv_dueno` después queda con `{inv_dueno=X/inv_dueno}`. Por eso **el EXECUTE de PUBLIC no se vigila en las funciones que retornan `trigger`** (no se pueden llamar a mano: «trigger functions can only be called as triggers», medido); en cualquier otra función propia, PUBLIC con EXECUTE aborta. El `proacl` nulo se lee como el de omisión (`acldefault`). Un `PUBLIC` con `GRANT OPTION` o otorgado por otro rol sobre un disparador sí aborta (`GRANT … TO PUBLIC WITH GRANT OPTION` no existe en PostgreSQL: solo se llegaría por el catálogo). Los nombres de esquemas, funciones y roles de estos mensajes salen entre comillas si lo piden (`quote_ident`).
  - **Limitación residual (decisión de Fábrica Inv: no hay lista cerrada de extensiones):** «de extensión» es una condición que un dueño puede fabricar. Una función se puede «lavar» como de extensión con `ALTER EXTENSION … ADD FUNCTION` (hay que ser dueño de la función y de la extensión; medido en la base de pruebas: el dueño de la función sin ser dueño de la extensión recibe «must be owner of extension citext», y quien sí lo es puede) y, si no es `SECURITY DEFINER`, queda **exenta de la lista, del dueño y del EXECUTE** (el de PUBLIC, el de su dueño y el de `inv_dueno`): la matriz pasa. Lo mismo vale para las funciones de una extensión nueva. Lo que sí se ve aun lavada es `SECURITY DEFINER` y el EXECUTE a cualquier otro rol. **No está medido en producción** quién es el dueño de `btree_gist` y `citext`.
  - **La consulta de las extensiones (el Líder la corre con la matriz, antes de desplegar):** está lista para pegar en el encabezado de `scripts/verificar-privilegios.sql` («EXTENSIONES INSTALADAS»), es de solo lectura (dos `SELECT` sobre `pg_extension`, `pg_depend` y `pg_proc`; una prueba unitaria exige que esté y que no tenga DDL ni DML) y da el resumen (por extensión: dueño, esquema, cuántas funciones trae y cuántas son `SECURITY DEFINER`) y el detalle (por función: nombre, firma, dueño, `SECURITY DEFINER` y `proacl`). En la base de pruebas dan `plpgsql`, `btree_gist` y `citext`, ninguna con una función `SECURITY DEFINER`. El Líder compara su salida con eso: una extensión que no esperaba, o una función de más, es la señal de un «lavado».
  - **También aborta, la base y los esquemas** (M-2 de la revisión): en la base actual, todo CREATE, TEMP o CONNECT (`datacl`, el nulo leído como el de omisión) que no sea el esperado: CONNECT a `inv_app`, `inv_precios`, `inv_ia`, `inv_alertas` e `inv_respaldo` (los que existan; `inv_lectura` no se conecta y el dueño no lleva fila) y nada más, ni a PUBLIC ni a otro rol, ni con `GRANT OPTION` ni otorgado por otro; el dueño de la base debe ser `inv_dueno`. Y todo esquema distinto de `public`, `pg_catalog`, `information_schema`, `pg_toast`, `pg_temp_*` y `pg_toast_temp_*` (un esquema con el nombre de un rol se cuela por el `search_path`).
  - **Qué queda fuera, y por qué:**
    - `pg_default_acl` (los privilegios por omisión de lo que se cree después: los fijan `crear-roles-prod.sql`/`.sh`, que corre Jelk como superusuario, no el migrador; lo que dejan en los objetos sí se compara).
    - Un **rol que no es conocido** no se vigila salvo por sus privilegios en `public` y en la base y por su membresía en `pg_read_all_data`/`pg_write_all_data`. En particular, un rol desconocido miembro de `pg_execute_server_program` (o de `pg_read_server_files`, `pg_write_server_files`, `pg_signal_backend`, `pg_monitor`…) **no se vigila**: solo se vigilan las membresías de los roles conocidos.
    - **Hoy fuera, sin vigilar:** los tipos y dominios (`typacl`: el enum `Moneda`), los objetos grandes, los FDW y sus servidores (las tablas foráneas de `public` sí entran), `ALTER ROLE … SET`, los atributos `rolinherit`, `rolconnlimit` y `rolvaliduntil` de los roles conocidos, y las ACL de `pg_catalog`, `information_schema` y `pg_toast`.
    - **También fuera (N-3 y N-4):** los operadores, casts y agregados propios (`pg_operator`, `pg_cast`, `pg_aggregate`; la función que usan, si está en `public`, sí entra), las reglas (`pg_rewrite`), las políticas RLS (`pg_policy`), los disparadores de evento (`pg_event_trigger`; exigen superusuario), las publicaciones (`pg_publication`), el lenguaje (`prolang`) y el `proconfig` de las funciones (crear una función en C o `internal` exige superusuario, y la matriz aborta si un rol conocido lo es), y CONNECT/TEMP a PUBLIC en otras bases del clúster (`postgres`, `template1`): la matriz mira solo la base actual. La salvedad de las funciones de extensión es la «limitación residual» de arriba.
  - **Si aborta** no es una migración fallida: no se usa `migrate resolve` (§10). Se lee la lista, se quita el privilegio o la membresía de más (o se vuelve a correr `crear-roles-prod.sh` si falta algo de `inv_respaldo`) y se despliega otra vez. Con `--sin-migrar` no corre.
  - **Tras un aborto del paso 4, la vuelta atrás NO corrige el privilegio de más:** `desplegar-prod.sh` levanta la imagen vieja, pero las migraciones y `privilegios.sql` ya están aplicados y el privilegio, la membresía o el atributo de más siguen en la base. El operador debe corregirlo (con la lista del aborto en la mano) antes de dar por buena la vuelta atrás.

### Movimientos esperados (INV-SPEC-18)

Un **movimiento esperado** es un cobro de dividendo que se espera según un decreto: la fecha de pago, el monto bruto y el neto (con su retención), y en USD, el monto en pesos.

**La regla DIV-USD:** Un decreto en USD se convierte a COP solo para los movimientos esperados, con la TRM oficial de la fecha de pago; el resto sigue sin convertir.

- **No es caja.** Un esperado no entra a lo cobrado, a la proyección ni a ningún total hasta la SPEC 20.
- **Cómo se pinta un importe en pesos de un esperado:** siempre con dos decimales fijos («$ 450,50», «$ 500,00»), redondeados a centavos con la mitad hacia arriba (0,005 → 0,01; 0,004 → 0,00), y con el signo «−» si fuera negativo (lo que redondea a cero va sin signo). Lo mismo vale para el «Estimado» de la hoja (el bruto estimado del decreto en pesos) y para el renglón «Pago pendiente» de la hoja, por orden del Líder del 22-12-2026. Criterio: todo estimado o esperado de un decreto en la hoja y en `/dividendos` usa el mismo formateador; el «Bruto estimado» de datos oficiales y del veredicto de `/operar` queda fuera de esta SPEC: INV-SPEC-22 punto 4. Los demás importes en pesos de la hoja y de `/dividendos` (valor por acción del decreto, costos, precios, «Pagado por año», proyección, diales) siguen con su formato propio, que no es el de dos decimales fijos (en la hoja: valor por acción del decreto, costos y precios, hasta dos decimales sin ceros finales con `textoPesos`; en `/dividendos`, el valor por acción: sin decimales si es entero y con dos si no; «Pagado por año», proyección y diales: pesos sin decimales).
- **Viene solo de decretos.** Nunca de Yahoo ni de otra fuente de precios.
- **Dónde se ve:** en `/dividendos` y en la hoja de `/operar`.
- **Cuándo se calcula:**
  - al guardar un decreto (`src/datos-oficiales/decretos/guardar.ts`, que recalcula las especies tocadas);
  - con el comando manual `recalcular-esperados` (`scripts/recalcular-esperados.ts`; por el VPS, `scripts/cargar-prod.sh recalcular-esperados --email <correo>`, con `--aplicar` solo después del ensayo).
  - **`--email` no autentica:** en `recalcular-esperados` solo se exige y se valida su forma, y se descarta; no comprueba ni autoriza al dueño (`scripts/recalcular-esperados.ts` ni lo recibe: lo exige el sobre de carga). Lo único que protege la orden es la clave SSH y el migrador. Esto es lo que dice el informe de seguridad de la F3; no lo verifiqué en `inv-cargar`, que vive fuera de este repositorio.
  - **Puente diario: entregado, no instalado.** El puente diario (el «1b'») está entregado con D-043 y SPEC-23 (`scripts/esperados-diarios-mac.sh`, guía en [`launchd/instalar-esperados-diarios.md`](launchd/instalar-esperados-diarios.md)). Lo instala el Líder de Fábrica tras el merge; el estado de la instalación **por verificar** en el momento de leer esto. Mientras no esté instalado, **un esperado puede estar viejo**, y no hay promesa de frescura.
  - Cada fila muestra «calculado el …» (`src/esperados/textos.ts`).
- **Control compensatorio (manual, no automático):** el Líder de Fábrica corre `recalcular-esperados` **tras cada despliegue** y **tras cada carga de decretos**. Primero en ensayo (sin `--aplicar`), y después con `--aplicar` si el ensayo lo justifica. Este control sigue siendo lo vigente hasta que el puente diario esté instalado; después, el puente hace el recálculo a diario. El control manual tras cada despliegue y tras cada carga de decretos **no se retira** sin decisión del Líder de Fábrica.
- **Residuos aceptados por el Líder de Fábrica, con fecha 22-12-2026; dueño Fábrica Inv:**
  1. La `cantidad` y la tasa de retención guardadas **no se cruzan** contra la tenencia ni contra un valor esperado. Un esperado coherente pero falso sigue siendo posible solo con la clave de `inv_app`. La SPEC 20 (D-041; aún sin radicar) recalcula la cantidad contra la tenencia a la fecha ex antes de confirmar. No hay tope de plausibilidad.
  2. **R-1:** con `provisional=true` se acepta cualquier TRM oficial real anterior al pago que no lo cubra, aunque exista una más reciente. El monto es bruto × la TRM real pasada, y la fecha va en la etiqueta «provisional: TRM del …».
  3. La TRM puede ser falsificada por el rol `inv_precios` dentro de la banda 100–50000. La SPEC de «cordura de saltos de TRM» (a radicar por Fábrica Inv; aún sin número) lo cierra.
  4. Un esperado puede quedar **oculto** tras una TRM corregida hasta recalcular. El aviso no lo dice: es comportamiento conocido.
  5. `leerTodosLosEsperadosUnidos` lee sin tope y crece con lo que `inv_app` pueda insertar (INFO 5 del security-reviewer). Dueño Fábrica Inv, 22-12-2026.
- **Deudas con nombre (dueño Desarrollo, 22-12-2026; no bloquean el despliegue):**
  - la guarda muerta de la hoja (`aVistaEsperados` solo como compuerta) y su prueba de ERROR;
  - el `eslint-disable` de `Esperados.tsx`, con dos reglas nombradas y una usada;
  - el valor de un esperado con `nowrap` a 480 px o menos desborda desde unas 10 cifras enteras a 375 px (según el cálculo del react-reviewer con la fuente a 0,6 em, **sin medir** en navegador; antes de los dos decimales fijos eran unas 13) y desde unas 12 a 320 px; ≥ mil millones de COP en un solo dividendo, no verificado contra datos reales;
  - el «Total proyectado» que recorta sus chips (colisión de la clase global `.desglose`, `src/app/tablero/tablero.css`), el número del total que se parte en tres líneas con un valor largo y la etiqueta de la gráfica que se corta a 320 px: **preexistentes en `c51cfb6f4`, verificados el 22-12-2026** (capturas de la base y de la rama con el mismo sembrado y las mismas medidas); no son de SPEC-18; van en la INV-SPEC-22. La tabla «Decretos en USD» cortada a 375 px y un nombre de unos 80 caracteres que desborda en esa tabla: **por verificar**, sin concluir;
  - el espacio entre bloques «PRÓXIMO» en la hoja;
  - el chip «neto de retención» sale también con un neto negativo (solo se llega con una tasa de retención guardada mayor que 100 %, porque la unión descarta las retenciones incoherentes): no se decidió si ese chip debe salir;
  - la semántica de «atención» derivada de texto (`startsWith("provisional")`), el `indexOf` sobre «Acciones», textos fuera de `textos.ts`, y `_hoy` sin uso;
  - la duplicación bruto/neto en `union.ts` frente a `aplicarRetencion`;
  - la fila sembrada que deja el e2e en la base compartida;
  - `hasta` nulo, un estado imposible que se conserva como defensa;
  - el log de descartes por visita (volumen).

## 6 · Respaldos
- **El contenedor `inv-008-respaldo`** es permanente y programa el respaldo él mismo, sin systemd ni cron del host:
  - hace `pg_dump -Fc`, con el rol `inv_respaldo` (solo lectura por GRANT SELECT, sin membresías desde M2; antes lo hacía con `inv_dueno`) y la clave en las variables de libpq, nunca en los argumentos. Esto está leído en `docker/respaldo/respaldo.sh`; **no está verificado con una base real**: esa comprobación es la prueba E5, pendiente;
  - lo pasa por `age -r <pública>`, a las 02:30 COT;
  - deja `<respaldos>/inv-008-AAAAMMDD-HHMMSS[-semanal|-<motivo>].dump.age` con su `.sha256`, los dos `root:respaldo` en 0640;
  - el texto plano nunca toca el disco: si algo falla, no queda ningún archivo.
- **Retención:** 14 diarios y 8 semanales (los del domingo). De los extras (con motivo), los de las últimas 48 h y el más reciente de cada motivo nunca se borran, y de los demás quedan los 10 más nuevos. La retención nunca borra el respaldo recién escrito ni uno cuyo `.sha256` falte o no cuadre (queda en el registro para revisarlo a mano). Si el cálculo falla, no se borra nada. Detalle en la cabecera de `docker/respaldo/respaldo.sh`.
- **Respaldo ya:** `respaldar-base.sh [--motivo x]`. Se lo pide al contenedor y verifica el archivo y su sha256. El despliegue lo corre antes de migrar.
  - **Avisa lo que borró la retención ANTES de validar** (A-5): la retención del contenedor borra después de escribir el respaldo nuevo, así que el pedido junta stdout y stderr, imprime una línea fija `retención del respaldo: borró N: a, b` (o `no borró ningún respaldo`) y **solo después** valida (ruta, archivo de age, sha256). Si el contenedor sale con error o la validación falla, ese aviso ya salió.
  - Solo cuentan nombres con la forma exacta `inv-008-AAAAMMDD-HHMMSS[-<motivo de 1 a 32 a-z0-9->].dump.age`; una línea con otro nombre (`../`, 64 hex, otra terminación) no entra al resumen (se reemite tal cual).
  - **El `.sha256` suelto:** `respaldo.sh` borra el `.age` y después el `.sha256`. Si falla el segundo, su línea dice «no se pudo borrar X o su .sha256» aunque el `.age` ya no existe. El host lo concilia: si X ya no está en la carpeta, dice `borró X; quedó su .sha256 suelto` (y cuenta X); si X sigue, el par quedó entero y no cuenta.
  - **Si el pedido se corta** (INT, TERM, HUP): `retención del respaldo: no se sabe qué borró (el pedido se cortó): revise <carpeta de respaldos>`. Bash difiere esa trampa hasta que termina el hijo en primer plano: un corte que llega a todo el grupo (ssh que se cae, Ctrl-C) la dispara de inmediato. Por verificar en el VPS: la trampa bajo `sudo` por `ssh`.
  - El stdout no cambia: solo la ruta del respaldo nuevo. Lo que el contenedor escribía por stderr durante el pedido ahora sale **al terminar el pedido** (no en vivo), antes del resumen. Con una señal que el guion no puede atrapar (`SIGKILL`) no sale ningún aviso: revise entonces la carpeta de respaldos.
- **Un respaldo a la vez.** El manual (`exec … --ahora`) y el diario corren en el mismo contenedor y comparten un candado (`flock` sobre `/run/respaldo/respaldo.candado`, que se suelta solo si el proceso muere):
  - el manual espera hasta 600 s (`RESPALDO_ESPERA_S`) y, si no lo consigue, sale con 75 sin tocar nada;
  - el diario no espera: lo intenta en el minuto siguiente, sin contarlo como fallo;
  - la marca de fallo de `pg_dump` y el `.parcial` llevan el PID, y un respaldo nunca se sobrescribe: si el nombre ya existe, toma el segundo siguiente;
  - si falla un paso después del cifrado (mover, `.sha256`, grupo o permisos), no queda nada a medias y no cuenta como respaldo: el diario lo reintenta en 15 minutos;
  - los `.parcial` de más de 60 minutos (un respaldo cortado a mitad) se borran en el respaldo siguiente.
- **Copia fuera del VPS:** la hace la **infraestructura de IDC**, que copia `<respaldos-IDC>/` completo al Mac cada día. Inversiones no configura nada para eso.
- **Restauración, siempre con la clave privada fuera del VPS.** La privada vive en un archivo de modo 600 del Mac: la compartida, y la vieja solo para respaldos hasta el 22-12-2026. Entra a `age` por la entrada estándar con la redirección `< "$K"` (`age -d -i -`); nunca por el portapapeles ni pegada en la Terminal. Hay dos casos.

**(A) Volumen nuevo, o el VPS perdido.** Con el VPS perdido, primero la §2 completa, incluida `inv-008.conf`. En el VPS:
```sh
$COMPOSE up -d --wait inv-008-db                           # la base nace vacía (POSTGRES_DB)
sudo <raíz>/repo/008-2026-INVERSIONES/scripts/crear-roles-prod.sh   # crea también inv_precios (NOLOGIN sin su línea, y sin él pg_restore se detendría en sus GRANT) e inv_respaldo (con su línea obligatoria; si hace falta para la restauración, por verificar en E6)
```
En el Mac, con el respaldo de la copia de IDC. Para un respaldo hasta el 22-12-2026 (incluido), use en la línea de `K` esta otra ruta: `K=~/.config/idc-respaldos/inversiones-008.age.key`.
```sh
K=~/.config/idc-respaldos/respaldo-idc.age.key
docker run --rm -i --network none -v ~/<copia>/inversiones:/r:ro --entrypoint sh inv-008-vigia:<sha> \
    -c 'age -d -i - /r/inv-008-<fecha>.dump.age' < "$K" \
  | ssh <usuario>@<vps> 'sudo docker exec -i $(sudo docker compose -p inv-008-prod ps -q inv-008-db) pg_restore -U inv_dueno -d inversiones --no-owner --exit-on-error'
```
En el VPS:
```sh
sudo env INV_TAG=<sha> $COMPOSE run --rm -T inv-008-migrador    # migraciones, guardián del esquema, privilegios y matriz de privilegios
```
- Use la imagen del sha que corría al tomar el respaldo, o una posterior. El guardián de una imagen anterior a una migración del respaldo se detiene: ve sus objetos como sobrantes (p. ej., los disparadores de `…_precios_integridad`).
- Si lo que se restaura es un respaldo anterior a M2 (2026-12-17), su volcado no trae los GRANT de `inv_respaldo`: después de restaurar, y antes del primer respaldo, correr otra vez `crear-roles-prod.sh` para que el rol vuelva a tener sus GRANT.
```sh
sudo env INV_TAG=<sha> $COMPOSE up -d --wait                    # app, entrada, vigía y respaldo (necesita $R: ver §1)
```

**(B) Reemplazar una base existente.** Antes, un respaldo previo, con la app todavía arriba: `sudo <raíz>/repo/008-2026-INVERSIONES/scripts/respaldar-base.sh --motivo pre-reemplazo`. El `DROP` no tiene vuelta atrás.
1. `$COMPOSE stop inv-008-app inv-008-vigia inv-008-respaldo`
2. `$COMPOSE exec -T inv-008-db psql -U postgres -c 'DROP DATABASE inversiones WITH (FORCE)' -c 'CREATE DATABASE inversiones OWNER inv_dueno'`
3. Seguir como en (A) desde `crear-roles-prod.sh`.

**Prueba de restauración mensual** (y la primera, antes de retirar el chat de inversiones, D-013). La corre **Jelk en la Terminal de macOS**. Así la corrió el 2026-11-21, y funcionó.
- **Dónde va la clave:** siempre en la Terminal de macOS, **nunca en una sesión de Claude ni en un chat**, ni siquiera un fragmento.
- **Qué clave es:** desde ya, la misma de PI y BI: la compartida, `respaldo-idc.age.key` (verificado por el Líder, 22-12). La pública de 008 es `INV_AGE_PUBLICA`; PI y BI usan `/etc/idc-respaldos/age.pub`.
  - Los respaldos hasta el respaldo diario del 22-12-2026 (incluido, sin hora) se abren con la clave vieja, `inversiones-008.age.key`. Los siguientes, con la compartida: se espera; previsto, por verificar, ver más abajo.
  - Los respaldos extra del 22-12 (pre-reemplazo, pre-despliegue): ante la duda, primero la compartida y luego la vieja.
  - Que el respaldo diario de las 02:30 se abra con la compartida: previsto, por verificar. Lo verifica el Líder el 23-12.
- **Si se expone la compartida:** compromete los respaldos de tres productos (008, PI y BI). Rotarla es capa común y la registra el Líder. Por eso no basta con cambiarla: hay que generar una nueva, cambiar `INV_AGE_PUBLICA` y `/etc/idc-respaldos/age.pub`, volver a cifrar los respaldos existentes y tratar como expuestos los ya copiados con la anterior. Mientras tanto, avise de inmediato al Líder y a Jelk; los respaldos ya copiados fuera del VPS (incluida la copia de IDC en el Mac): se da por conocido su contenido para quien tenga la clave.
- **Si se expone la vieja:** `inversiones-008.age.key` compromete solo los respaldos de 008 cifrados con ella: los anteriores al cambio de clave del 22-12-2026, incluidos los extras de ese día cifrados con la vieja; avise de inmediato al Líder y a Jelk. Los respaldos ya copiados fuera del VPS (incluida la copia de IDC en el Mac): se da por conocido su contenido para quien tenga la clave.
- **Cómo entra:** desde un archivo de modo 600 del Mac, fuera de cualquier repo: la compartida, `~/.config/idc-respaldos/respaldo-idc.age.key`, o la vieja, `~/.config/idc-respaldos/inversiones-008.age.key`, para respaldos hasta el 22-12-2026. Entra a `age` por redirección (`< "$K"`); nunca pegada en la Terminal ni por el portapapeles. La clave sigue fuera del VPS.
- **Copias de la privada:** hay una sola clave para PI, BI y 008, la compartida (`respaldo-idc.age.key`). Tiene una copia fuera del Mac, en poder de Jelk (dato del Líder, no verificado por nosotros).
  - La clave vieja (`inversiones-008.age.key`): no se guarda ninguna copia de esta clave a propósito. Es un riesgo aceptado y temporal (dato del Líder, 22-12): abre únicamente los respaldos de 008 anteriores al 23-12, y deja de importar cuando la retención los saque.
- **Cuidados de cada archivo de la carpeta:** la carpeta va en modo 700 (`drwx------`) y cada archivo en modo 600 (`-rw-------`). Si el modo no es ese, corríjalo con `chmod 700 ~/.config/idc-respaldos` y `chmod 600` sobre cada archivo. Los archivos se crean con `umask 077`. Compruebe que FileVault esté activo con `fdesetup status`. No abra las claves en editores con autoguardado o copia automática. No las meta en repos, en sincronizadores ni en gestores de dotfiles.
  - Se recomienda excluir la carpeta de Time Machine: si se excluye y el Mac se pierde, la clave vieja se pierde sin remedio y la compartida sobrevive solo en su copia fuera del Mac; si se incluye, la clave queda en un disco de respaldo que puede no estar cifrado.
  ```sh
  mkdir -p -m 700 ~/.config/idc-respaldos
  ```
- **La sesión:** use una pestaña nueva de la Terminal y ciérrela al terminar. Así no quedan activos `umask`, `V`, `D` ni `K`.
- **Qué prueba:** que la clave abre el respaldo y que `pg_restore` lo lee entero. Solo imprime conteos.
- **Lo que no prueba:** la restauración real en una base, con la app respondiendo `ok`. Esa es la prueba fuerte.
- **Frecuencias** (decisión del CEO, 2026-11-21; la agenda, en `ESTADO.md` de la gestión):
  - **Mensual:** esta prueba ligera, abrir la clave y leer el respaldo, con conteos.
  - **Trimestral:** la restauración real del caso (A) en un proyecto de prueba del Mac, con los conteos por tabla iguales y la app respondiendo `ok`. La primera, antes de 2027-02-21.
  - **Caso (B):** se prueba cuando cambie el esquema de respaldo.

1. **Carpeta de trabajo, en el home y en 700.**
   - **Por qué en el home:** Docker Desktop no ve `/private/tmp` ni el `TMPDIR` de macOS. Si la carpeta ya existe, de un intento anterior, el bloque la borra.
   - Mire los modos antes de cada prueba: `ls -ld ~/.config/idc-respaldos` (la carpeta, `drwx------`) y `ls -l ~/.config/idc-respaldos` (los archivos, `-rw-------`). Solo muestran modos, no contenido. Un `@` al final del modo es normal: son atributos extendidos de macOS.
   - **El sha256** debe decir `OK`.
   - **Qué imagen:** `<sha>` es el que corre (`estado/sha-actual`) o cualquier otro retenido; la imagen del vigía de cada sha trae `age` y `pg_restore`.
   - **Si la imagen no está en el Mac** (`docker image inspect "$V"` falla), cárguela con `docker load -i` desde el `.tar` que guardó `construir-imagen.sh`, después de verificar su sha256. Si no, `docker run` intentaría bajarla de internet.
   - **La plataforma:** la imagen es amd64 y en el Mac corre emulada; el aviso de plataforma de Docker es normal.
   ```sh
   umask 077
   rm -rf ~/inv-008-restauracion
   mkdir -m 700 ~/inv-008-restauracion && cp ~/<copia>/inversiones/inv-008-<fecha>.dump.age ~/<copia>/inversiones/inv-008-<fecha>.dump.age.sha256 ~/inv-008-restauracion/
   (cd ~/inv-008-restauracion && shasum -a 256 -c inv-008-<fecha>.dump.age.sha256)
   V=inv-008-vigia:<sha>
   D=(docker run --rm -i --network none --platform linux/amd64)
   K=~/.config/idc-respaldos/respaldo-idc.age.key
   ```
   - Para un respaldo hasta el 22-12-2026 (incluido), cambie la línea de `K` por esta otra: `K=~/.config/idc-respaldos/inversiones-008.age.key`.
2. **Identificar la clave sin mostrarla.** Derive la pública del archivo de la clave. Si es la compartida, debe ser igual a `INV_AGE_PUBLICA`. Si es la vieja, compare los primeros y últimos caracteres con lo que anota `ESTADO` en la gestión; la pública completa no está allí.
   ```sh
   "${D[@]}" --entrypoint age-keygen "$V" -y < "$K"
   ```
   - **Si el archivo no existe,** lo dice el shell antes de Docker: revise la ruta de `K`.
   - **Si `age-keygen` dice que la clave no es válida,** el archivo no tiene el formato de `age`. No la pegue en ningún lado: avise al CEO.
3. **Verificar, solo con conteos y sin red.** `age` descifra, `pg_restore -f -` lee el respaldo entero y `awk` cuenta las tablas con datos y las filas de `orden` y `lote`, sin imprimir valores. Todo pasa por una tubería: el volcado en claro nunca toca el disco.
   ```sh
   "${D[@]}" -v ~/inv-008-restauracion:/r:ro --entrypoint sh "$V" -c \
     'set -o pipefail; age -d -i - /r/inv-008-<fecha>.dump.age | pg_restore -f - | awk '\''/^COPY /{t=$2;n=0;next} /^\\\.$/{if(t!=""){if(n>0)c++; if(t=="public.orden")o=n; if(t=="public.lote")l=n}; t="";next} t!=""{n++} END{if(c==0){print "FALLÓ: no se leyó ninguna tabla (vea el error de arriba)"; exit 1} printf "tablas con datos: %d · orden: %d · lote: %d\n",c,o,l}'\'' || echo "FALLÓ: la prueba no pasó"' < "$K"
   ```
   - **Resultado bueno:** una sola línea `tablas con datos: … · orden: … · lote: …`, sin ningún `FALLÓ`, y los tres números iguales a los de producción en la fecha del respaldo. Esos números los da el CEO desde la base, o salen de `ESTADO.md` si ese día no hubo cargas.
   - **Cualquier `FALLÓ`, aunque haya números,** es una prueba fallida.
   - **Si `age` falla,** la clave no corresponde a ese respaldo.
   - **Si `pg_restore` falla,** el archivo está dañado: se prueba con otro respaldo y se avisa al CEO.
4. **Limpiar la carpeta**, aunque algún paso haya fallado. Después, cierre la pestaña.
   ```sh
   rm -rf ~/inv-008-restauracion
   ```
5. **Anotar** en `ESTADO.md` la fecha, el respaldo usado y el resultado. Solo conteos.

**Deuda (propuesta de 008):** sumar 008 a la prueba automática del día 1, `~/.config/idc-vigia/prueba-restauracion.sh`. Esa prueba es del Líder y hoy solo verifica la integridad del respaldo. La propuesta es que cuente también las tablas con datos y las filas de `orden` y `lote` de 008. El conteo esperado lo da el Líder; no figura en este documento, porque este repositorio es público.

## 7 · Las imágenes no traen secretos
```sh
docker history --no-trunc inv-008-app:<sha> | grep -Ei 'password|secret|clave|token|postgresql://' || echo "historial sin secretos"
docker image inspect -f '{{json .Config.Env}}' inv-008-app:<sha>
docker run --rm --entrypoint sh inv-008-app:<sha> -c 'find / -xdev \( -name ".env" -o -name ".env.*" \)'   # vacío
```
Las mismas tres revisiones valen para `inv-008-migrador` e `inv-008-vigia`.

## 8 · Túnel de Cloudflare (aplicado el 2026-11-21)
**Estado:** lo aplicó el coordinador con el CEO de PI el 2026-11-21: el ingress de `inversiones` y el CNAME. Lo reportó el coordinador; ningún script de Inversiones toca el túnel. El respaldo de la configuración anterior: <ver ESTADO en la gestión>.

| Dato | Valor (repo público: todos en el ESTADO de la gestión) |
|---|---|
| Túnel | `<id-del-túnel>` |
| Servicio del host y cómo arranca | `<servicio-del-túnel>` |
| Configuración | `<config-del-túnel>` |
| Certificado | `<certificado-del-túnel>` |

**Cómo se aplicó** (para repetirlo en un VPS nuevo), siempre en una ventana acordada con el CEO de PI y **solo con el login verificado**:
1. **Antes:** guardar el código HTTP de PI, BI y piweb:
   ```sh
   for h in pi bi piweb; do printf '%s ' $h; curl -sI https://$h.innovadataco.com | head -1; done
   ```
2. **Respaldo:** `sudo cp <config-del-túnel> <config-del-túnel>.bak-inv-$(date +%Y%m%d)`
3. **Las dos líneas.** Se agregan justo antes de `- service: http_status:404`, sin tocar ninguna otra:
   ```yaml
     - hostname: inversiones.innovadataco.com
       service: http://127.0.0.1:5008
   ```
   El `diff` contra el respaldo debe mostrar solo esas 2 líneas, y no debe haber una regla comodín antes.
4. **Validar:** `sudo cloudflared tunnel ingress validate --config <config-del-túnel>`
5. **DNS:** con `<certificado-del-túnel>`, y después de verificar que no exista un registro `inversiones`:
   ```sh
   sudo cloudflared tunnel route dns <id-del-túnel> inversiones.innovadataco.com
   ```
6. **Avisar al CEO de PI ANTES** de `sudo systemctl restart <servicio-del-túnel>`, que corta unos segundos a todo lo que pasa por el túnel (PI, BI, piweb y los demás hostnames).
7. **Después:**
   - repetir el paso 1: si cambia cualquier código, se revierte de inmediato;
   - `curl -I https://inversiones.innovadataco.com` debe llevar a `/ingresar`.

**Reversa** (con el CEO de PI avisado, por el mismo corte de unos segundos):
```sh
sudo cp <respaldo-de-la-config-del-túnel> <config-del-túnel> && sudo systemctl restart <servicio-del-túnel>   # <ver ESTADO en la gestión>
```
Después se repite el paso 1. El CNAME `inversiones` queda en el DNS hasta que se borre aparte.

## 9 · Ensayo local (cómo se probó sin el VPS)
- **Proyecto:** `inv-008-prueba`. Solo corre en el Mac o en el CI, nunca como root, y nunca desde un clon cuya raíz derivada tenga el archivo de producción (el VPS).
- **Candado del ensayo:** quien lo usa toma el candado de carpeta acordado entre los frentes (`mkdir`) y lo suelta (`rmdir`) al terminar.
- **Override:** la entrada publica en otro puerto del Mac (nunca el 5008 ni el 5438) y el vigía apunta a un Telegram inexistente. Los respaldos van en una carpeta de prueba, por la misma `inv-008.conf` de la base de prueba.
- **Datos:** secretos ficticios, meminfo y cgroup de prueba para los scripts del host. GitHub se simuló con un `curl` falso.
- **Limpieza:** al final, `docker compose -p inv-008-prueba down -v`, que borra solo ese proyecto.
- **Resultados:** en [capas-pi.md](capas-pi.md#ensayo-local-salidas).

## 10 · Si una migración falla (P3009)
**Qué pasa.** Verificado en el Mac el 2026-11-21 con una migración de ensayo en una base `_test`:
- Prisma corre cada `migration.sql` en **una sola transacción**: si una sentencia falla, la migración se deshace entera y la base queda como estaba antes de ella.
- Pero la fila de esa migración queda en `_prisma_migrations` sin `finished_at`, y **el siguiente `migrate deploy` se niega con P3009** hasta que alguien la resuelva.
- `desplegar-prod.sh` se detiene en el migrador, no levanta la app nueva y su vuelta atrás vuelve a levantar la imagen que había (estaba detenida para migrar).

**Qué se hace:**
1. **No reintentar** el despliegue ni tocar la base. Se lee el error del migrador: código SQLSTATE y mensaje, que no traen valores de las filas.
2. Se avisa al **CEO de 008** con el nombre de la migración y el error.
3. **`prisma migrate resolve --rolled-back <nombre>` es una decisión del CEO, nunca automática.** Ningún script lo corre. Solo se decide después de confirmar dos cosas:
   - que la migración se deshizo entera: sus objetos no existen;
   - que la causa se corrigió. Si la migración ya entró en otra base, la corrección va en una migración **nueva**; nunca se edita la fallida.
4. **Si el CEO lo decide**, se corre con el rol `inv_dueno` en el contenedor del migrador, con el mismo patrón de `crear-acceso-inicial.sh`. Este comando **no se ha probado contra producción**:
   ```sh
   sudo $COMPOSE run --rm -T inv-008-migrador node_modules/.bin/prisma migrate resolve --rolled-back <nombre> --schema prisma/schema.prisma
   ```
   Después se despliega de nuevo, normal.
- Nunca `migrate resolve --applied` para una migración que falló: marcaría como aplicado algo que no está.
- Cuatro de las 14 migraciones toman `SET LOCAL lock_timeout = '5s'`: `fk_restrict_indices`, `usuario_transiciones_checks`, `asignacion_coherente` y `precios_integridad`. La app vieja y el respaldo diario ya están detenidos mientras migra (§4.3). El `lock_timeout` queda para lo que el despliegue no controla, por ejemplo una sesión de `psql` abierta a mano: si algo retiene una tabla, el migrador falla rápido, se deshace y se sigue este mismo procedimiento.


**Migraciones de la simulación con IA (`20261126200000_tipo_resumen_simulacion` y `20261126200100_config_ia_simulacion`).** Van en dos migraciones a propósito: PostgreSQL 16 no deja usar un valor nuevo de un enum en la transacción que lo agrega. Si la segunda falla (por ejemplo por su `lock_timeout` de 5 s), la primera queda aplicada y es inocua (solo agrega una etiqueta al enum, que nadie usa todavía). La segunda queda fallida en `_prisma_migrations` (P3009) y, por la decisión del CEO de este mismo apartado, se resuelve con `prisma migrate resolve --rolled-back 20261126200100_config_ia_simulacion` antes de reintentar el despliegue. Se comprueba antes que sus dos CHECK de `config_ia` siguen siendo las de antes.

**Antes de desplegar la migración `20261122030100_datos_oficiales` (fase C, C1).** Su guardia aborta, y el despliegue queda P3009, si `dividendo_decretado` tiene filas o si `dividendo` trae `montoBruto`, `retencion`, `tasaRetencion` o `decretadoId`. Antes de desplegar, el conteo de solo lectura `scripts/contar-datos-oficiales.sql` (su comando está en el propio script) debe dar 0 en todas las columnas. Si algo no da 0, no se despliega: se avisa al CEO de 008 con los conteos, y nada se corrige a mano. Lo corre el dueño o quien él designe.

**Antes de desplegar la migración `20261221150000_decretos_referencia_emisor` (SPEC-17 / D-042).** Añade `instrumento."dominioEmisor"` y cambia el CHECK de la referencia de `dividendo_decretado`. Su `ADD CONSTRAINT` revisa toda la tabla de decretos, por eso se despliega sin cargas en curso:
- **Candado:** la migración trae `SET LOCAL lock_timeout = '5s'` (`prisma/migrations/20261221150000_decretos_referencia_emisor/migration.sql`, línea 32). Si no consigue el candado en 5 s, falla entera (una sola transacción) y queda P3009: se sigue el procedimiento de arriba, sin reintentar a mano.
- **Detener las cargas: lo que está escrito.** No hay una orden única «detener cargas». Lo que hay:
  - `sudo <raíz>/repo/008-2026-INVERSIONES/scripts/pausar-008.sh [motivo]` (`scripts/pausar-008.sh`, línea 19): pone la marca de pausa y baja app y respaldo. Se niega si otra operación de Inversiones tiene el candado propio (línea 44, `tomar_candado_propio` en `scripts/produccion-comun.sh`, líneas 514–518), y una carga lo toma mientras corre (`scripts/cargar-prod.sh`, línea 61).
  - Con la marca, `scripts/cargar-prod.sh` se niega (`scripts/cargar-prod.sh`, línea 63; `negarse_si_pausado` en `scripts/produccion-comun.sh`, líneas 532–534).
  - Reanudar: `sudo <raíz>/repo/008-2026-INVERSIONES/scripts/reanudar-008.sh` (`scripts/reanudar-008.sh`, línea 9), que levanta con el sha de `estado/sha-actual` y borra la marca solo si todo queda healthy.
- **Lo que la migración NO puede hacer con esa secuencia.** `desplegar-prod.sh`, que es el que migra, se niega si la marca existe (`scripts/desplegar-prod.sh`, línea 1164; §4, paso 3: «El despliegue se niega si existe la marca de pausa»). Por tanto «pausar y luego desplegar» no es una secuencia válida tal cual. Lo que sí está escrito: al migrar, la app vieja y el respaldo diario quedan detenidos desde antes del respaldo previo (§4, paso 3: «Si migra, la app vieja queda abajo»), y el despliegue toma el candado propio (`scripts/desplegar-prod.sh`, línea 1159), así que una carga en curso lo hace fallar.
- **Qué corre mientras migra (corrección):** solo se detienen la app y el respaldo diario (`scripts/desplegar-prod.sh`, líneas 1208 y 1215). Siguen corriendo ia, alertas, precios y vigía, y una transacción larga de alguno sobre `instrumento` (o `dividendo_decretado`) puede retener la tabla más de los 5 s del `lock_timeout`. No lo verifica nadie bajo carga. Si pasa, la migración revierte entera, el despliegue queda P3009 y se reintenta tras el procedimiento de esta sección (sin `migrate resolve --applied`). El comentario de la línea 29 de `desplegar-prod.sh` da por hecho lo contrario (que mientras migra nada retiene tablas): es deuda declarada en el PR, no se toca aquí.
- **No escrito en ningún lado:** cómo se aborta una carga que ya corre. Si hace falta, el Líder lo decide con el CEO de 008; no se inventa aquí.
- **Conclusión para desplegarla:** se despliega con `desplegar-prod.sh` normal, **sin pausar antes** (con la marca de pausa el despliegue se niega). Una carga en curso tiene el candado propio (`scripts/cargar-prod.sh`, línea 61) y `desplegar-prod.sh` lo toma con `flock -n` (`scripts/produccion-comun.sh`, líneas 514–519): si hay una carga corriendo, el despliegue no arranca y dice «otro despliegue, pausa o reanudación de Inversiones está en curso»; se espera a que termine y se reintenta. La cabecera de la migración dice lo mismo (va sin cargas en curso, sin pausar).

## 11 · Carga de los datos del dueño: vía B, la importación fresca
**Decisión del CEO, tomada con un ensayo en el Mac** (ESTADO, 2026-11-21): la importación fresca se hace en la base de producción ya migrada, con los CLI de `main`. Cifra al escribir (0 filas en claro) y deja las cargas a nombre del dueño de producción.

**Antes de empezar (obligatorio):**
1. **El orden con Jelk** (ESTADO):
   1. la prueba de restauración del respaldo, con su clave privada;
   2. su acceso inicial (`crear-acceso-inicial.sh`, §4.4) y el enrolamiento del TOTP;
   3. recién entonces, la carga.

   El dueño ya existe cuando se carga. Por eso `--crear-dueno` **no se acepta en producción**: `inv-cargar` lo rechaza, y un correo mal escrito sale con 2 sin crear nada.
2. **Avisar al CEO de PI en una línea, por trazabilidad.** El candado común resuelve la exclusión: el `deploy-prod.sh` de PI lo toma (SPEC-980 de PI, activa), espera hasta 900 s y, si no lo obtiene, aborta limpio con salida 3. `cargar-prod.sh` lo toma sin esperar y se niega si PI lo tiene.
3. **Respaldo previo:** `sudo <raíz>/repo/008-2026-INVERSIONES/scripts/respaldar-base.sh --motivo pre-carga`.

**Quién y cómo.**
- **Quién:** la corre **Jelk**, o quien él designe, con la Fábrica guiando. La Fábrica nunca lee los archivos del dueño.
- **Cómo:** cada paso sale del Mac con un sobre por SSH, y en el VPS no queda ninguna copia:
  ```sh
  scripts/armar-sobre.sh <cabecera-privada> [<archivo>] | ssh <vps> <raíz>/repo/008-2026-INVERSIONES/scripts/cargar-prod.sh <comando>
  ```
- **Si el usuario de SSH no es root,** va `sudo -n` delante de la ruta. `cargar-prod.sh` no se eleva por sí mismo: no comprueba root.
- **La cabecera** es un archivo privado del Mac, junto a los datos del dueño. Lleva un argumento del CLI por línea, por ejemplo (valores inventados):
  ```text
  --email
  dueno@ejemplo.ficticio
  ```
  - Para un comando sin argumentos va vacía (`/dev/null`). También para `importar-precios`, `importar-valores-fondo` e `importar-series`, que no llevan opciones.
  - Para uno con argumentos sin datos reales, sirve `<(printf '%s\n' --ensayo)`.
  - Los valores reales nunca se escriben en la línea de comandos: quedarían en el historial.
- **En la línea de comandos del VPS solo va el nombre del comando**, de una lista cerrada. Nada real queda en el registro de sudo ni en `ps` del host.
- **`armar-sobre.sh`:**
  - agrega el tamaño y el sha256 del archivo: si el SSH se corta, el contenedor lo detecta y no carga nada;
  - se niega a escribir en una terminal.
- **`cargar-prod.sh` (host):**
  - toma los dos candados, se niega con la marca de pausa o con PI desplegando, y usa el sha de `estado/sha-actual`;
  - pasa el sobre **intacto** al migrador (`run --rm -T --no-deps … inv-cargar <comando>`) y no escribe nada en disco.
- **`inv-cargar` (contenedor):**
  - comprueba que el contenedor no use swap;
  - deja el archivo en un temporal 600, en una carpeta 700 del tmpfs `/tmp`;
  - corre el CLI y borra el temporal **siempre**, también si el CLI falla o llega una señal;
  - sin volcados de memoria (`ulimit -c 0` y `ulimits core: 0`).
- **Salida:** solo conteos y códigos, como los CLI.
  - La carga sale con el código del CLI: 0 bien; 1, 2 o 3 según cada CLI.
  - Con **64** si `inv-cargar` se niega sin correr el CLI (uso, correo, swap, tamaño o sha256 del archivo): es distinto de los códigos de los CLI.
  - Con **1** si `cargar-prod.sh` se niega antes de correr (marca de pausa, candado común tomado o PI desplegando, sin sha registrado, comando fuera de la lista, árbol de root). El mensaje empieza por `[cargar-prod]`.
- **Riesgo residual aceptado por el CEO:**
  - qué: los parámetros (correo, especies, cifras de `registrar-escision` y `lote-escision`, código, clase y nombre del fondo de `registrar-fondo`; correo, código del fondo, fecha, unidades y monto de `registrar-movimiento-fondo`; correo y código del fondo de `registrar-rendimientos-fondo`, cuyas cifras y fechas van en el archivo) van en el argv del CLI **dentro** del contenedor, y root los ve con `ps` mientras corre;
  - no quedan en disco salvo que se active la auditoría de `execve` del host;
  - además, el sobre pasa por la memoria del host (sshd, el cliente de Docker y dockerd), que sí puede bajar al swap del host: el `memory.swap.max = 0` solo cubre el contenedor;
  - seguimiento: que los CLI lean sus parámetros desde stdin o desde un archivo.

**Orden.** Cada paso debe salir bien: si no, se para y se avisa al CEO de 008.

| # | Paso | `cargar-prod.sh` | Cabecera | Archivo |
|---|---|---|---|---|
| 1 | Órdenes de Trii | `importar-trii` | `--email` y el correo | el CSV de órdenes |
| 2 | Caja de Trii | `importar-trii` | igual | el CSV de caja |
| 3 | Una vez por escisión | `registrar-escision` | `--origen`, `--destino` y `--fecha`, más las opcionales | — |
| 4 | Dividendos, **después** de las escisiones | `importar-trii` | igual que 1 | el CSV de dividendos |
| 5 | Lotes | `construir-lotes` | vacía | — |
| 6 | Una vez por lote de escisión | `lote-escision` | `--destino`, `--fecha-evento`, `--cantidad` y `--costo-unitario` | — |
| 7 | Lotes otra vez | `construir-lotes` | vacía | — |
| 8 | La ficha, primero en ensayo | `importar-plan` | `--email` y el correo | la ficha |
| 9 | La ficha, aplicada | `importar-plan` | `--email`, el correo y `--aplicar` | la ficha |
| 10 | El fondo (FIC), una sola vez y antes de la certificación, que lo exige registrado | `registrar-fondo` | `--codigo` y su código de la SFC, `--participacion` y su clase (si la tiene), `--nombre` y el nombre | — |
| 11 | La certificación de A&V, que concilia y marca los cierres que faltan | `importar-certificacion` | `--email`, el correo, `--fecha-corte` y la fecha; `--fondo` y su código solo la primera vez | el PDF |
| 12 | Los valores de unidad del fondo, con el del día del corte | `importar-valores-fondo` | vacía (`/dev/null`) | el CSV de valores que exportó el Mac (abajo) |
| 12 bis | La constitución del fondo (unidades y aporte del extracto del FIC), una sola vez: primero en ensayo y después con `--aplicar` | `registrar-movimiento-fondo` | `--email` y el correo, `--fondo` y su código de la SFC, `--fecha` y el día, `--unidades` y `--monto` (abajo); `--aplicar` solo la segunda vez | — |
| 12 ter | Los rendimientos del fondo pagados en efectivo y su retención (el encargo del FIC), después del 12 bis y cada vez que haya meses nuevos: primero en ensayo y después con `--aplicar` (abajo) | `registrar-rendimientos-fondo` | `--email` y el correo, `--fondo` y su código de la SFC; `--aplicar` solo la segunda vez | el CSV de rendimientos del dueño |
| 12 quater | El neto real de cada dividendo de Trii (la comisión que Trii descuenta), después de importar los dividendos y cada vez que haya pagos nuevos: primero en ensayo y después con `--aplicar` (abajo) | `registrar-comision-dividendos` (y `deshacer-comision-dividendos`, sin archivo, para corregir) | `--email` y el correo; `--aplicar` solo la segunda vez (el deshacer: `--email`, `--carga` y el id de la carga) | el CSV de neto real del dueño |
| 13 | Los precios, que se verifican al escribir contra la certificación ya cargada | `importar-precios` | vacía (`/dev/null`) | el CSV de cierres que exportó el Mac (abajo) |
| 14 | La conciliación otra vez, con los valores del fondo y los precios ya cargados | `conciliar-certificacion` | `--fecha-corte` y la fecha | — |
| 15 | Solo si el corte no es el real (abajo, «El corte real de la certificación»): corregirlo y conciliar el corte real | `corregir-corte-certificacion` y después `conciliar-certificacion` | `--email`, el correo, `--fecha-corte` y la fecha con que se cargó, `--nueva-fecha-corte` y la sugerida; luego `--fecha-corte` y la sugerida | el MISMO PDF del paso 11; luego — |
| 16 | Las series oficiales (TRM, TPM, IBR_3M_EA, IPC_INDICE), cada vez que haya un CSV nuevo; no dependen de los pasos 1 a 15 (abajo) | `importar-series` | vacía (`/dev/null`) | el CSV de series que exportó el Mac |
| 17 | Los decretos de dividendos, después de los pasos 1 a 4 (la especie debe estar registrada), primero en ensayo y después con `--aplicar` (abajo) | `importar-decretos` | `--email` y el correo; `--aplicar` solo la segunda vez | el CSV de decretos del dueño |

**El fondo (pasos 10 y 12).** Producción no tiene salida a internet: el migrador no llega a la SFC (datos.gov.co).
1. **Registrarlo (paso 10), por el sobre y sin red.** La cabecera (privada; valores inventados):
   ```text
   --codigo
   9990001
   --participacion
   907
   --nombre
   Fondo ficticio
   ```
   ```sh
   scripts/armar-sobre.sh <cabecera-del-fondo> | ssh <vps> <raíz>/repo/008-2026-INVERSIONES/scripts/cargar-prod.sh registrar-fondo
   ```
   - `inv-cargar` admite solo esas tres opciones, cada una una vez: `--codigo`, de 1 a 12 dígitos (el `codigo_negocio` de la SFC); `--participacion`, opcional, de 1 a 6 dígitos (el `tipo_participacion`: la SFC usa de 1 a 3, p. ej. `800`); `--nombre`, de 1 a 200 bytes, sin caracteres de control y sin «-» al inicio. El CLI manda: el nombre, hasta 120 caracteres.
   - Arma `--registrar --codigo … [--participacion …] --nombre …` para `scripts/actualizar-fondo.ts` (el mismo `registrarFondo` del Mac). Su modo con red (`--desde`, `--hasta`) no pasa: sale con 64.
   - Es idempotente: otra vez da «ya existía» y no cambia nada (tampoco el nombre). Con otra clase, sale con 1 y `CLASE_DISTINTA`.
2. **Los valores de unidad (paso 12): se exportan en el Mac del dueño y viajan en el sobre.**
   - **La SFC publica con T−2.** Verificado en el ensayo de este frente (un sábado): el último valor publicado de un fondo público era el del miércoles anterior. La conciliación usa **solo** el valor del día exacto del corte (regla del CEO): si todavía no está, el fondo queda en «sin valor de unidad al corte» (`sin_valor_unidad_al_corte`) y nunca se toma el de otro día. Se espera a que salga y se repiten los pasos 12 y 14.
   - **En el Mac, con red.** La lista de fondos (privada: dice qué fondo tiene el dueño) lleva una línea por fondo, `<codigo>,<participacion>` (o solo `<codigo>` si no tiene clase registrada); `#` comenta; hasta 10. La crea el dueño en su carpeta privada; que la Fábrica la saque de producción no está decidido (por decidir por el CEO Inversiones, como con los precios):
     ```sh
     umask 077
     npm run -s fondo:exportar -- --fondos <carpeta-privada>/fondos.txt --desde <fecha> > <carpeta-privada>/valores-fondo.csv.parcial \
       && mv <carpeta-privada>/valores-fondo.csv.parcial <carpeta-privada>/valores-fondo.csv
     ```
     - `-s`, el `.parcial` y el `&& mv`: igual que con los precios (abajo).
     - **`umask 077` es obligatorio:** el exportador se niega a escribir en una terminal y también en un archivo que otros pueden leer (`SALIDA_NO_PRIVADA`, salida 2, sin pedir nada a la SFC).
     - Pide a la SFC (`obtenerValores`, el de `actualizar-fondo`: sin redirecciones, con plazo y tope de bytes) en serie, con una pausa entre fondos; `--hasta` por defecto es hoy y el rango llega a 1830 días.
     - Por stderr, por línea de la lista: cuántos valores y el último día. **Si el último día es anterior al corte, el del corte aún no está publicado** (T−2).
     - Salida: 0 bien · 3 algún fondo quedó fuera (por su línea) o trajo valores de unidad inválidos (`SFC_VALOR_INVALIDO`; el CSV trae el resto) · 2 uso o lista ilegible · 1 lista inválida, sin valores o error.
   - **El CSV viaja por stdin, en el sobre:** `scripts/armar-sobre.sh /dev/null <carpeta-privada>/valores-fondo.csv | ssh <vps> …/scripts/cargar-prod.sh importar-valores-fondo`. `inv-cargar` lo deja en el temporal `valores-fondo.csv` (tope 2 MiB, sin opciones) y `importar-valores-fondo` (`npm run -s fondo:importar`) lo valida **entero** antes de abrir la base: con un error no guarda nada.
     - **Por el mismo camino que `actualizar-fondo`** (`src/fondo/guardar.ts`): fondos FIC activos, la misma fuente (`sfc:qhpu-8ixx`), versionado y lotes con reintento. Reimportar el mismo CSV no escribe nada.
     - Salida 3: un código sin fondo FIC activo (`FONDO_NO_REGISTRADO`, por su línea; no escribe nada de él: falta el paso 10), una clase distinta de la registrada (`CLASE_DISTINTA`), un fallo del guardado o un dato atrasado (`ATRASADO`: el último valor es de hace más de 7 días frente a hoy).
     - **Importe siempre un CSV recién exportado:** uno viejo vuelve a escribir los valores que trae, aunque la SFC los haya corregido después (la versión anterior queda en la historia).
   - **Formato exacto** (`src/fondo/csv-valores.ts`): solo ASCII imprimible y LF, sin BOM, CR, tabuladores ni comillas; el encabezado exacto `codigo_fic,participacion,fecha,valor_unidad,valor_fondo`; una línea por día, cada una terminada en LF, sin líneas vacías y de hasta 80 bytes:
     - `codigo_fic`: de 1 a 12 dígitos; `participacion`: vacía o de 1 a 6 dígitos, la misma en todas las líneas del fondo;
     - `fecha`: `20AA-MM-DD`, una fecha que existe y no es posterior a hoy;
     - `valor_unidad`: el decimal canónico que deja el lector de la SFC (sin ceros sobrantes, hasta 8 decimales, sin exponente), > 0 y ≤ 10 000 000;
     - `valor_fondo`: vacío o el decimal canónico (hasta 4 decimales);
     - ningún par (fondo, fecha) repetido; al menos una línea; hasta 20 000 líneas y 10 fondos.

     Ejemplo inventado:
     ```text
     codigo_fic,participacion,fecha,valor_unidad,valor_fondo
     9990001,907,2024-03-11,10001.25,500000000.1235
     9990001,907,2024-03-12,10002,
     ```
   - **Las unidades del fondo** (cuántas tiene el dueño) no las carga este paso: las registra el paso 12 bis (abajo). Sin ellas, el fondo queda en `fondo_sin_unidades` aunque el valor del corte esté. **El CSV de este paso debe cubrir también el día de la constitución** (`--desde` ese día o antes): el paso 12 bis lo exige.

**La constitución del fondo (paso 12 bis): las unidades y el aporte que dice el extracto del FIC.** Ningún archivo los trae: el CSV de caja de Trii solo tiene depósitos y retiros, y la certificación, el saldo al corte. Sin este paso, la conciliación dice `fondo_sin_unidades` (fondo) y `aporte_fic_sin_registrar` (efectivo).
1. **La cabecera** (privada; valores inventados). Las cifras, tal cual el extracto: punto decimal, sin miles; unidades hasta 8 decimales y monto (lo que salió de la caja, en COP) hasta 4. Una sola fecha: la del cargo en caja y la asignación de las unidades.
   ```text
   --email
   dueno@ejemplo.ficticio
   --fondo
   4613927
   --fecha
   2027-03-17
   --unidades
   1237.48215
   --monto
   5713946.2817
   ```
   ```sh
   scripts/armar-sobre.sh <cabecera-de-la-constitucion> | ssh <vps> <raíz>/repo/008-2026-INVERSIONES/scripts/cargar-prod.sh registrar-movimiento-fondo
   ```
   - **Primero sin `--aplicar` (ensayo):** valida todo contra la base y no escribe. Si sale 0, se agrega `--aplicar` como última línea de la cabecera y se repite.
   - `inv-cargar` admite solo `--email`, `--fondo` (de 1 a 12 dígitos), `--fecha` (`AAAA-MM-DD`), `--unidades` y `--monto` (dígitos con un punto, hasta 40 caracteres) y `--aplicar`, cada una una vez; las cinco primeras son obligatorias. Arma el argv de `scripts/registrar-movimiento-fondo.ts` en orden fijo. La precisión, el rango y la fecha los decide el CLI.
2. **Qué hace** (`src/fondo/movimiento.ts`, el único camino que escribe estas tablas): en una transacción, el ajuste de caja (−monto, `APORTE_FIC`, fuente `EXTRACTO`) y la `CONSTITUCION` del fondo enlazada, de la misma fecha.
   - **Lo que garantiza la base** (migración `movimiento_fondo_reglas`): una sola constitución por fondo; unidades y monto > 0; el ajuste enlazado es `APORTE_FIC`, de la misma fecha y con −monto; y las dos tablas son de solo inserción. Es un freno contra errores, no contra el dueño de la base (la salida `inv.reversion` existe): corregir será un ajuste compensatorio que decide el CEO de 008.
   - **Lo que garantiza la app,** bajo un candado por fondo: que no haya movimientos del fondo anteriores a ese día y el contraste del valor de unidad (abajo). El contraste se hace con el valor vigente al registrar: si después el paso 12 trae una revisión de ese día, la constitución ya registrada no se vuelve a contrastar.
   - **Contraste:** el monto debe ser unidades × el valor de unidad de la SFC **de ese mismo día**, con ±0,5 %. Si no cuadra (`MONTO_NO_CUADRA_CON_VALOR_UNIDAD`) o falta ese valor (`SIN_VALOR_UNIDAD_DEL_DIA`), se niega sin escribir nada. Se revisan en el extracto el día y el valor de unidad; no se fuerza.
   - Repetirla con los mismos datos da «ya estaba registrada» y no escribe. Con otros datos, `CONSTITUCION_DISTINTA`: no se cambia (la corrección, si hace falta, será un ajuste aparte que decide el CEO de 008).
3. **Salida:** 0 ensayo, registrada o ya existía · 1 error de la base o inesperado (no se sabe si quedó registrada: el CEO de 008 decide; repetir el mismo sobre no duplica, porque da «ya estaba registrada» o la registra) · 2 datos inválidos · 3 rechazado (no escribió nada) · 64 si `inv-cargar` se niega. Con cualquier salida distinta de 0, el CLI termina con «Vía B: pare la carga y avise al CEO de 008». Nunca imprime las cifras, el correo ni el código del fondo: solo ids internos y códigos.

**Los rendimientos del fondo (paso 12 ter): lo que el fondo paga en efectivo cada mes y su retención en la fuente.** Ningún archivo los trae: la lista de movimientos del encargo, en el portal del comisionista, muestra cada mes un «PAGO DE RDTOS» (el rendimiento que entra a la caja) y una «RTE/FTE» (la retención sobre ese pago). Las unidades del fondo no cambian. Sin este paso, la conciliación dice `rendimientos_fic_sin_registrar` (efectivo) cuando la caja certificada tiene más dinero que la del sistema.
1. **El CSV es privado:** dice cuánto rinde el fondo del dueño. Va en la carpeta privada del Mac (`umask 077`), nunca al repo. Formato (`src/fondo/rendimientos/csv.ts`), una fila por operación del encargo, tal cual el portal (valores inventados):
   ```text
   fecha,tipo,valor
   2027-03-17,RENDIMIENTO,48213.3719
   2027-03-17,RETENCION,1748.6233
   ```
   - `fecha` AAAA-MM-DD, no posterior a hoy ni anterior a la constitución del fondo; `tipo` `RENDIMIENTO` («PAGO DE RDTOS») o `RETENCION` («RTE/FTE»), exacto y sin tilde; `valor` con punto decimal, sin signo, miles ni exponente, hasta 4 decimales y mayor que 0.
   - Una fila por día y tipo: la misma fecha y tipo dos veces rechaza el archivo (`FILA_REPETIDA`). Tope: 256 KiB y 2 000 filas.
2. **La cabecera** (privada; valores inventados):
   ```text
   --email
   dueno@ejemplo.ficticio
   --fondo
   4613927
   ```
   ```sh
   scripts/armar-sobre.sh <cabecera-de-los-rendimientos> <carpeta-privada>/rendimientos.csv | ssh <vps> <raíz>/repo/008-2026-INVERSIONES/scripts/cargar-prod.sh registrar-rendimientos-fondo
   ```
   - `inv-cargar` admite solo `--email` y `--fondo` (de 1 a 12 dígitos), obligatorias, y `--aplicar`, opcional, cada una una vez; cualquier otra opción, una posicional, `--` o `--fondo=…` sale con 64. Deja el CSV en el temporal `rendimientos-fondo.csv` (tope 256 KiB, el de `MAX_BYTES_RENDIMIENTOS`) y arma, en orden fijo, `scripts/registrar-rendimientos-fondo.ts --archivo <temporal> --email <correo> --fondo <código> [--aplicar]`.
   - **Primero sin `--aplicar` (ensayo):** valida el CSV, el dueño, el fondo y su constitución y cuenta lo que registraría, sin escribir. Si sale 0, se agrega `--aplicar` como última línea de la cabecera y se repite.
   - **Antes del primer `--aplicar` en producción:** confirmar, con el encargo, que el «PAGO DE RDTOS» es lo que llegó a la caja, ya neto de la «RTE/FTE» (decisión de GATE 1 del frente, por verificar con los datos del dueño; sin cifras en ESTADO). Si el pago fuera bruto, no se aplica: se avisa al CEO de 008.
3. **Qué hace con `--aplicar`** (`src/fondo/rendimientos/guardar.ts`, el único camino que escribe estos hechos): en una transacción, con el candado del fondo (el mismo de la constitución), la carga, la fila cruda de cada fila nueva cifrada y su hecho en `rendimiento_fondo`. Cada `RENDIMIENTO` lleva su ajuste de caja (+valor, `RENDIMIENTO_FIC`, fuente `EXTRACTO`); cada `RETENCION` queda como hecho del fondo y **no mueve la caja**: el pago ya llega neto, y restarla otra vez descontaría dos veces.
   - **Lo que garantiza la base** (migración `20261122132300_rendimientos_fondo`): un hecho por fondo, fecha y tipo, y uno por fila cruda; valor > 0 y sin NaN; solo el rendimiento lleva ajuste, y ese ajuste es un `RENDIMIENTO_FIC` de la misma fecha con monto = valor; el fondo es un FIC; un `RENDIMIENTO_FIC` en `ajuste_caja` siempre es positivo; y la tabla es de solo inserción.
   - **Lo que garantiza la app,** bajo el candado del fondo: el dueño activo, el fondo FIC activo con su constitución (`FONDO_SIN_CONSTITUCION`: falta el paso 12 bis) y ninguna fila anterior a ella (`FECHA_ANTES_DE_LA_CONSTITUCION`).
   - **Lo registrado no se corrige:** repetir el mismo CSV (o uno con los meses de antes y alguno nuevo) solo agrega lo nuevo; una fecha y tipo ya registrados con otro valor rechazan el archivo entero (`VALOR_DISTINTO`), sin escribir nada. La corrección, si hace falta, la decide el CEO de 008.
4. **Salida:** 0 ensayo, sin cambios o aplicado · 1 error de la base o del cifrado (no se sabe si quedó escrito: el CEO de 008 decide; repetir el mismo sobre no duplica) · 2 uso o archivo ilegible · 3 rechazado, no escribió nada (los hallazgos por línea y columna, con qué revisar) · 64 si `inv-cargar` se niega. Con cualquier salida distinta de 0, el CLI termina con «Vía B: pare la carga y avise al CEO de 008». Nunca imprime valores, fechas, el código del fondo ni el correo: solo el modo, conteos, códigos, números de línea y los ids del fondo y de la carga.
5. **Después:** `conciliar-certificacion` (paso 14) de cada corte posterior a los rendimientos registrados. El efectivo cuenta cada `RENDIMIENTO` hasta el corte; si todavía no cuadra, dice `partida_sin_fuente`, y la pantalla dice cuántos rendimientos contó la caja y el último día (así se ve si falta un mes).
6. **Al desplegar este cambio** (frente fondo-rendimientos): el cálculo pasa a `conciliacion-v3`, así que toda conciliación guardada sale DESACTUALIZADA en la pantalla hasta repetir el paso 14 de su corte. **La reversa** `--sin-migrar` a una imagen anterior a este cambio es segura solo **antes** de cargar rendimientos: esa imagen no conoce los valores de enum `RENDIMIENTO_FIC` (en `ajuste_caja`) ni `REGISTRO_RENDIMIENTOS_FIC` (en `fila_fuente`), que la migración no baja, y lo que los lea puede fallar (no se corra `cifrar-existentes` con ella). Con rendimientos ya cargados, la reversa es hacia adelante: una imagen nueva con el arreglo.

**El neto real de los dividendos de Trii (paso 12 quater): la comisión que Trii descuenta de cada pago.** El archivo de Trii trae el valor del dividendo unos 1,2 % por encima de lo que Trii paga (con un mínimo por pago): la diferencia no está en ningún archivo y la caja de la conciliación la cuenta de más. El importador de Trii deja un ajuste ESTIMADO por cada dividendo nuevo; este paso lo reemplaza por lo que el dueño ve en la app de Trii. **Límite confesado:** las vistas por dividendo (hoja, tablero, plan y cruce) siguen mostrando el valor del archivo de Trii; solo la caja de la conciliación refleja el neto.
1. **El CSV es privado** (son pagos del dueño): carpeta privada del Mac (`umask 077`), nunca al repo. Formato (`src/dividendos/comision/csv.ts`), una fila por dividendo ya cargado (valores inventados):
   ```text
   fecha,nemotecnico,neto,fuente
   2027-03-17,FICA,9761.7,APP_TRII
   ```
   - `fecha` AAAA-MM-DD, la de **pago**, no posterior a hoy; `nemotecnico` la especie como en el archivo de Trii (su símbolo o su nemotécnico); `neto` lo que Trii pagó: punto decimal, sin signo, miles ni exponente, hasta 4 decimales y mayor que 0; `fuente` solo `APP_TRII`.
   - La misma fecha y especie dos veces rechaza el archivo (`FILA_REPETIDA`). Tope: 256 KiB y 2 000 filas.
2. **La cabecera** (privada; valores inventados):
   ```text
   --email
   dueno@ejemplo.ficticio
   ```
   ```sh
   scripts/armar-sobre.sh <cabecera-del-neto-real> <carpeta-privada>/neto-real.csv | ssh <vps> <raíz>/repo/008-2026-INVERSIONES/scripts/cargar-prod.sh registrar-comision-dividendos
   ```
   - `inv-cargar` admite solo `--email`, obligatoria, y `--aplicar`, opcional, cada una una vez; cualquier otra opción, una posicional, `--` o `--email=…` sale con 64. Deja el CSV en el temporal `comision-dividendos.csv` (tope 256 KiB, el de `MAX_BYTES_COMISION`) y arma, en orden fijo, `scripts/registrar-comision-dividendos.ts --archivo <temporal> --email <correo> [--aplicar]`.
   - **Primero sin `--aplicar` (ensayo):** valida el CSV y el dueño, casa cada fila con su dividendo y cuenta por clase, sin escribir (ni la carga). Si sale 0, se agrega `--aplicar` como última línea de la cabecera y se repite.
3. **Cómo casa y qué escribe** (`src/dividendos/comision/`, el único camino): cada fila se casa por (fecha de pago, especie) con un dividendo ya cargado. **Nunca crea un dividendo:** sin dividendo para esa fecha y especie, la fila se cuenta (`sin dividendo`) y se omite; con dos candidatos, `AMBIGUO` rechaza el archivo; con el neto mayor que el valor del dividendo del archivo de Trii, `NETO_MAYOR_QUE_ARCHIVO` rechaza. Por dividendo se compara el objetivo (neto − valor del archivo) con lo ya ajustado y se inserta **la diferencia**, no el objetivo:
   - **`NUEVO`:** sin ajustes → inserta el objetivo. **`CORRIGE_ESTIMADO`:** solo hay el estimado del importador → inserta lo que falta para llegar al objetivo. **`SIN_CAMBIOS`:** ya está (repetir el mismo CSV no escribe nada); si es porque el real es igual al estimado, el ensayo lo dice (`iguales al estimado`) y no queda marca: ese dividendo sigue contando como estimado en la pantalla.
   - **`REAL_DIVERGENTE`** (rechaza el archivo entero): el dividendo ya tiene un valor real cargado, o un ajuste manual, y el CSV dice otro. Lo registrado no se edita (la tabla es de solo inserción): se corrige con `--deshacer` y después se aplica el CSV corregido.
   - Cada ajuste insertado es un `COMISION_DIVIDENDO_TRII` con la fecha de pago, fuente `EXTRACTO`, la referencia `dividendo:<id>` y el motivo fijo que cita la carga. Se guarda la carga (sha256, quién, cuándo) y, de cada fila aplicada, su fila cruda cifrada. Todo en una transacción, con candado; con un solo hallazgo no se escribe nada.
   - **Los `HUERFANOS`** (ajustes de la categoría cuya referencia no tiene dividendo) solo se cuentan; no rechazan.
4. **Deshacer una carga** (sin borrar nada): `deshacer-comision-dividendos`, sin archivo, con la cabecera `--email`, el correo, `--carga` y el id de la carga (lo imprimió el `--aplicar`), y `--aplicar` para escribir (sin él, ensayo): `scripts/armar-sobre.sh <cabecera-deshacer> | ssh <vps> …/scripts/cargar-prod.sh deshacer-comision-dividendos`. Por cada ajuste real de esa carga que aún no tiene compensación inserta el opuesto (misma fecha y referencia) y deja la carga en `REVERTIDO`; repetirlo no inserta nada. Cada dividendo vuelve a su estimado (o a 0) y el CSV corregido se puede aplicar.
5. **Salida:** 0 ensayo, sin cambios o aplicado · 1 error de la base o del cifrado (no se sabe si quedó escrito: el CEO de 008 decide; repetir el mismo sobre no duplica) · 2 uso o archivo ilegible · 3 rechazado, no escribió nada (los hallazgos por línea y columna) · 64 si `inv-cargar` se niega. Con cualquier salida distinta de 0, el CLI termina con «Vía B: pare la carga y avise al CEO de 008». Nunca imprime valores, fechas, especies ni el correo: solo el modo, conteos, códigos, números de línea y el id de la carga.
6. **Después:** `conciliar-certificacion` (paso 14) de cada corte posterior a los pagos ajustados.

**Los precios (paso 13): se exportan en el Mac del dueño y viajan en el sobre.** Producción no tiene salida a internet: la app y el migrador no llegan a Yahoo.
1. **En el Mac del dueño, que sí tiene red,** se exportan los cierres. La lista de nemotécnicos (uno por línea; `#` comenta) la crea el dueño en su carpeta privada. **La Fábrica lo corre con los símbolos del portafolio solo con orden del CEO Inversiones** (decisión del CEO, 2026-11-21): saca la lista de producción (acción activa con lotes) sin imprimirla, la deja con el CSV en una carpeta 700 (`umask 077`) y la borra al terminar, junto con el CSV. Para la Fábrica, `<carpeta-privada>` es esa carpeta 700 que ella crea: nunca escribe en la carpeta privada del dueño. Con la misma orden corre también el paso 2:
   ```sh
   umask 077
   npm run -s precios:exportar -- --nemos <carpeta-privada>/nemos.txt --desde <fecha> > <carpeta-privada>/precios.csv.parcial \
     && mv <carpeta-privada>/precios.csv.parcial <carpeta-privada>/precios.csv
   ```
   - **`-s` es obligatorio:** sin él, npm escribe su encabezado en stdout y queda dentro del CSV (el importador lo rechaza por el encabezado). Sirve también `npx tsx scripts/exportar-precios.ts …`.
   - **El `&& mv`:** la shell crea el archivo aunque el exportador falle; con `.parcial` y `mv`, solo un CSV completo (salida 0) queda con su nombre. Con salida 3 (alguna especie quedó fuera, por su línea de la lista), el CSV de las demás es válido: se decide a conciencia si se usa (`mv` a mano) o se repite.
   - **El CSV no es público:** el conjunto de especies es la composición del portafolio. Va en `<carpeta-privada>`, con `umask 077`; nunca al repo. El exportador se niega a escribirlo en una terminal y por stderr solo da conteos, códigos y números de línea de la lista.
   - Pide `<NEMO>.CL` en serie, con una pausa entre pedidos; `--hasta` por defecto es hoy y el rango llega a 1830 días. Nunca deja una barra que aún no es definitiva **al exportar** (la de hoy antes de la hora).
2. **El CSV viaja por stdin, en el sobre,** como los demás archivos: `scripts/armar-sobre.sh /dev/null <carpeta-privada>/precios.csv | ssh <vps> …/scripts/cargar-prod.sh importar-precios`. `inv-cargar` lo deja en el temporal `precios.csv` (tope 4 MiB) y `precios:importar` lo valida **entero** antes de abrir la base: con un error no guarda nada.
   - «Todo o nada» es la validación. La escritura es por barra, como en `precios:actualizar`: si la carga se corta a mitad, queda lo guardado hasta ahí y repetir el mismo paso completa sin duplicar.
   - **Duración:** `cargar-prod.sh` tiene tomado el candado común mientras corre, y el deploy de PI espera hasta 900 s. En el ensayo de `inv-008-prueba` en el Mac (2026-11-21, migrador con `cpus: 0.5` y 256 MiB, datos inventados), 51 000 filas de 40 especies, unas 47 800 escrituras, tardaron 60 s, con 85 MiB de memoria como máximo; 3850 filas, 6 s. En el VPS falta medirlo: si la carga es grande, avise al CEO de PI antes.
3. **Formato exacto** (`src/precios/csv-cierres.ts`): solo ASCII imprimible y LF, sin BOM, CR, tabuladores ni comillas; el encabezado exacto `nemotecnico,fecha,cierre,volumen`; una línea por barra, cada una terminada en LF, sin líneas vacías y de hasta 80 bytes:
   - `nemotecnico`: `[A-Z0-9]{2,20}`;
   - `fecha`: `20AA-MM-DD`, una fecha que existe;
   - `cierre`: decimal canónico (sin ceros sobrantes, hasta 6 decimales, sin exponente), > 0 y ≤ 10 000 000;
   - `volumen`: vacío (Yahoo no lo trajo) o un entero ≥ 0 de hasta 15 dígitos;
   - ningún par (nemotécnico, fecha) repetido; al menos una fila; hasta 60 000 filas y 40 especies.

   Ejemplo inventado:
   ```text
   nemotecnico,fecha,cierre,volumen
   FICTA,2024-03-12,1234.5,800
   FICTA,2024-03-13,1240,
   ```
4. **Por el mismo camino que `precios:actualizar`:** mismas especies (acción activa con lotes), la misma fuente `yahoo`, versión con guarda, las omisiones de SPEC-13 (día no hábil y volumen 0 se omiten; el año sin calendario sale con 3) y la verificación contra la certificación del mismo día. Reimportar el mismo CSV no escribe nada.

**El corte real de la certificación (paso 15).** Un PDF de A&V bajado durante la rueda es la foto del cierre del **día hábil anterior**, no la del día en que se bajó; el PDF no trae la fecha en el texto, la da el dueño. El sistema nunca corrige la fecha solo: dice el día que sugiere y el comando.
- **En el paso 11** la importación se rechaza, sin guardar ningún hecho (queda la carga RECHAZADO con el código), con:
  - `FECHA_CORTE_ANTES_DEL_CIERRE`: el PDF se generó ese mismo día antes de las 17:00 COT (la hora definitiva de los precios). Con una fecha posterior a la del PDF, `FECHA_CORTE_POSTERIOR_AL_PDF`. Sin fecha de creación en el PDF, no bloquea;
  - `CORTE_NO_COINCIDE`: solo si ya hay cierres guardados del día y del día hábil anterior y los precios de valoración son los del día anterior (±1 %, al menos 2 especies con cierre en los dos días). En el orden de esta tabla los precios llegan en el paso 13, así que en el 11 casi nunca hay cierres: por eso existe el paso 15.
  - Qué hacer: repetir el paso 11 con `--fecha-corte <día sugerido>` en la cabecera. Si la salida dice que el PDF ya está cargado, ir al paso 15.
- **En el paso 14** la conciliación dice `fecha_corte_dudosa` y la línea «📅 Los precios de valoración cuadran con los cierres del <día>…» con el comando de corrección. Qué hacer: el paso 15.
- **El paso 15**, por el sobre (cabecera privada; valores inventados):
  ```text
  --email
  dueno@ejemplo.ficticio
  --fecha-corte
  2027-07-13
  --nueva-fecha-corte
  2027-07-12
  ```
  ```sh
  scripts/armar-sobre.sh <cabecera-de-la-correccion> <carpeta-privada>/certificacion.pdf | ssh <vps> <raíz>/repo/008-2026-INVERSIONES/scripts/cargar-prod.sh corregir-corte-certificacion
  ```
  - `inv-cargar` admite solo `--email`, `--fecha-corte` y `--nueva-fecha-corte`, cada una una vez (sin `--fondo`: el fondo ya quedó vinculado), y el PDF en el temporal `certificacion.pdf`.
  - En una sola transacción: exige la certificación vigente del corte viejo cargada con ese MISMO archivo (sha256) y el corte nuevo libre y válido como una importación; retira la vieja (no se borra: queda como historia, con sus cargas en `REVERTIDO` con quién y cuándo, sus filas y sus conciliaciones), importa el PDF con el corte real y re-verifica los cierres de los dos días (los del corte viejo quedan sin referencia; los del nuevo, contra la certificación). Imprime cuántos cambiaron.
  - Rechazos, sin cambiar nada (queda la carga RECHAZADO): `SIN_CERTIFICACION`, `CORTE_RETIRADO` (ya se corrigió), `ARCHIVO_DISTINTO` (otro PDF), `CORTE_OCUPADO`, la validación de la fecha nueva o `CORTE_NO_COINCIDE` (el corte nuevo tampoco es el real: sugiere otro), y `CONFLICTO_CONCURRENTE` (otra corrida escribía a la vez: repetir). Salida: 0 · 1 · 64 si `inv-cargar` se niega.
  - Después: `conciliar-certificacion` con `--fecha-corte <corte real>`. Conciliar el corte viejo da `CERTIFICACION_RETIRADA` con la fecha que lo reemplazó; la pantalla ya no lo ofrece. La fecha vieja queda ocupada por su historia: otra certificación con esa fecha se rechaza con `CORTE_RETIRADO`.
  - Si una carga de precios (paso 13) coincide con una corrección que tarde más de 15 s, esa especie puede salir `GUARDADO_ERROR`: basta repetir el paso 13.
- **Al desplegar este cambio** (frente certificacion-corte-real): el cálculo pasa a `conciliacion-v2`, así que toda conciliación guardada sale DESACTUALIZADA en la pantalla hasta repetir el paso 14 de su corte.

**Las series oficiales y los decretos (pasos 16 y 17).** No entran en la certificación ni en la conciliación (pasos 11 a 15): los decretos los leen las proyecciones, y las series, la lectura de la fase C. Van al final, en cualquier momento después del despliegue que los trae, y no dependen de los pasos 11 a 15.
**Quién carga las series públicas: la tarea diaria del Mac (D-040, Jelk, 2026-12-20).** TPM, IBR_3M_EA e IPC los carga solo `scripts/series-diarias-mac.sh`, una tarea de launchd del Mac (`com.idc.inv008.series-oficiales`) que corre **todos los días a las 10:30** (hora local del Mac, la de Colombia). **Hasta que el Líder la instale, las series siguen a mano**, como el resto de la vía B (Jelk o quien él designe, con su autorización directa). Lo instala el Líder de Fábrica, no el desarrollo ni este runbook: la guía es [`launchd/instalar-series-diarias.md`](launchd/instalar-series-diarias.md) y las plantillas son `launchd/com.idc.inv008.series-oficiales.plist.example` y `series-diarias.conf.example`. Los valores reales (destino de `ssh`, raíz de 008 en el VPS, ruta del clon) están en el ESTADO privado de la gestión; aquí solo van marcadores.
- **Antes de instalar (condiciones):** el alcance de D-040 hoy lo hacen cumplir el script y los textos, no el servidor. Antes de instalar la tarea, el Líder pone en el VPS una clave SSH dedicada con `restrict,command="/usr/bin/timeout -k 30 <N> <raíz-del-vps>/repo/008-2026-INVERSIONES/scripts/cargar-prod.sh importar-series"` en `authorized_keys` de root, sin `sudo` (`<N>` lo fija el Líder midiendo y no va al repo); con la clave de la prueba de restauración, que no tiene restricción, cualquier proceso del usuario del Mac podría correr otros comandos de la vía B. Esa configuración del VPS no la hace el desarrollo: está en la sección «Antes de instalar (condiciones)» de [`launchd/instalar-series-diarias.md`](launchd/instalar-series-diarias.md). El clon dedicado del Mac se instala con `npm ci --ignore-scripts` y debe estar limpio y en un sha verde de `main` (el script se niega si no lo está).
- **Alcance de D-040:** solo `importar-series`, es decir, las series públicas de la fase C (cuatro series: TRM, TPM, IBR_3M_EA e IPC). La TRM no pasa por el Mac: entra por el servicio de precios. Los decretos y Trii (los decretos son el paso 17) y todo lo demás de la vía B siguen con la autorización directa de Jelk: la tarea nunca los corre (su candado estático lo vigila).
- **Segunda excepción, D-043 (22-12-2026):** el puente diario de `recalcular-esperados` (`scripts/esperados-diarios-mac.sh`) tiene su propia llave SSH forzada y su propia guía, [`launchd/instalar-esperados-diarios.md`](launchd/instalar-esperados-diarios.md). Cubre solo `recalcular-esperados`. D-040 sigue cubriendo solo `importar-series`. Todo lo demás de la vía B sigue con la autorización directa de Jelk, en persona.
- **Cómo corre:** cada serie es independiente (el fallo de una no frena a las otras). TPM e IBR_3M_EA se piden a BanRep desde hoy menos 35 días y se cargan solo si el exportador salió 0; cada CSV viaja en su propio sobre por `ssh` a `cargar-prod.sh importar-series`. Una corrida a la vez (candado). Salida: 0 todo bien (o nada que hacer) · 3 alguna serie falló, no se pudo cargar o cargó con avisos, pero la corrida terminó · 2 uso o configuración, sin tocar la red · 75 otra corrida está viva. El `rc=3` de la carga significa «terminó con avisos: revisar si entró todo»: esa serie no se anota en el estado y se reintenta mañana (es seguro: una vigencia igual no escribe). La configuración privada va fuera del repo, con modo 600, en una carpeta que otros no pueden escribir.
- **Con BanRep caído** (`BANREP_TIPO`, `BANREP_BLOQUEADO`, `BANREP_MANTENIMIENTO`, un 403 o 429, un corte de red): el script registra el código y, salvo en `BANREP_MANTENIMIENTO`, la URL pública que imprime el exportador; la corrida sale 3 y **no insiste**: sin reintentos, sin cookies, sin cambiar de agente de usuario y sin `--archivo` automático. No se evade ningún bloqueo; lo demás (la otra serie y el IPC) sigue. Mañana vuelve a intentar. BanRep se consulta todos los días aunque la serie esté al día, sin enfriamiento tras un 403 o 429 (decisión declarada). Con BanRep atrasado más del umbral el exportador sale 3 y no se carga: queda como FALLO en el log.
- **`BANREP_MANTENIMIENTO` (INV-SPEC-25):** BanRep responde una página de sitio fuera de servicio, con estado 200 y sin tipo de contenido. El exportador la reconoce por su forma (200, sin tipo de contenido, un documento HTML corto); el texto de la página no se copia a ningún registro. La causa más probable es que la dirección sea la del SDMX viejo (`nsi-jax-ws`), retirado, que responde esa página de sitio fuera de servicio. El exportador no imprime la URL en este caso; registra el código y su causa, la corrida sale 3 y no insiste. La fuente vigente es la de SUAMECA: `https://totoro.banrep.gov.co/sdmx/rest/data/BANREP.CIE,<dataflow>/all/ALL/?startPeriod=<año>`, con los dataflows `DF_TPM` (TPM) y `DF_IBR` (IBR_3M_EA). El WAF de BanRep rechaza otras formas de esa URL: no se arman a mano. Si la dirección es otra y el mensaje persiste, avisar al Líder de Fábrica.
- **El IPC:** se pide solo el mes anterior a hoy, y solo si aún no está cargado. Un 404 del DANE es «aún no publicado»: línea informativa siempre, no es fallo y se vuelve a mirar mañana; si persiste pasado el día 20 del mes, se revisa el nombre del anexo (la escalada es decisión del Líder). Verificado el nombre del anexo de enero a noviembre de 2026; el de diciembre (`dic`) no está verificado: se confirma cuando salga.
- **El aviso:** el aviso del mismo día es solo el log local del Mac (una línea por evento, rotado a 1 MiB). No hay Telegram ni otro canal desde el Mac. De la salida remota (ssh y el servidor) el log solo trae el código y el número de líneas. Si nadie lo mira, el vigía ve el atraso a los 7 días; un `ssh` colgado bloquea las corridas siguientes (launchd no lanza otra instancia del mismo label) y el vigía lo ve igual a los 7 días (cómo detectarlo, en la guía).
- **La huella `series` NO se recalcula al cargar.** Cargar una serie no cambia la huella al instante: el RESUELTO de lo que dependa de ella llega con la corrida de las 18:00 o al arrancar el servicio.

1. **Las series (paso 16): se exportan en el Mac, que tiene red, y viajan en el sobre.** Producción no llega a la SFC, a BanRep ni al DANE (la TRM sale por el servicio de precios, con su lista blanca). Son datos públicos, sin especies del portafolio. Los exportadores de TPM, IBR_3M_EA e IPC los corre la tarea diaria del Mac (ver arriba); la TRM no (entra por el servicio de precios) y los decretos tampoco.
   - **En el Mac, un exportador por serie.** Cada uno escribe por stdout el CSV canónico (encabezado `serie,desde,hasta,valor,fuente`). Con `.parcial` y `&& mv`, como con los precios: solo un CSV completo (salida 0) queda con su nombre.
     ```sh
     npx tsx scripts/exportar-trm.ts --desde <fecha> > <carpeta>/trm.csv.parcial && mv <carpeta>/trm.csv.parcial <carpeta>/trm.csv
     npx tsx scripts/exportar-banrep.ts --serie TPM --desde <fecha> > <carpeta>/tpm.csv.parcial && mv <carpeta>/tpm.csv.parcial <carpeta>/tpm.csv
     npx tsx scripts/exportar-banrep.ts --serie IBR_3M_EA --desde <fecha> > <carpeta>/ibr.csv.parcial && mv <carpeta>/ibr.csv.parcial <carpeta>/ibr.csv
     npx tsx scripts/exportar-ipc.ts --archivo <carpeta>/anex-IPC-Indices.xlsx > <carpeta>/ipc.csv.parcial && mv <carpeta>/ipc.csv.parcial <carpeta>/ipc.csv
     ```
   - **TRM (SFC, datos.gov.co):** `exportar-trm` pide con red y sin base. `--hasta` por defecto es hoy, y como máximo hoy más el adelanto de la TRM, que la SFC publica por adelantado.
   - **TPM e IBR_3M_EA (BanRep):** `exportar-banrep` pide un solo pedido al SDMX, sin reintentos ni cookies. **Si BanRep bloquea** (`BANREP_BLOQUEADO`: una página HTML en vez del XML, o un 403 o 429), no se evade nada. Con `BANREP_MANTENIMIENTO` el CLI no imprime la URL y este paso no se hace a mano: siga lo de «Con BanRep caído» (arriba) y, si la dirección es otra y el mensaje persiste, avise al Líder de Fábrica. Con los demás fallos el CLI imprime la URL pública: el dueño la abre en su navegador (si hay un desafío, lo resuelve él), guarda el XML en su carpeta privada y repite con `--archivo`, sin pedir nada a la red:
     ```sh
     npx tsx scripts/exportar-banrep.ts --serie TPM --desde <fecha> --archivo <carpeta>/descarga.xml > <carpeta>/tpm.csv.parcial && mv <carpeta>/tpm.csv.parcial <carpeta>/tpm.csv
     ```
   - **IPC (DANE):** `exportar-ipc` funciona **solo con `--archivo`**. La ruta del anexo cambia cada mes: la tarea diaria lo baja del DANE por su cuenta (mes anterior, tabla fija de tres letras) y se lo pasa; a mano, el dueño lo baja y lo pasa con `--archivo`. Sin `--archivo` sale con 2. Exporta solo el índice (la variación la calcula 008) y no pide nada a la red. Un anexo con un mes que no ha terminado se rechaza entero (`MES_ABIERTO`).
   - **Una serie por sobre:** cada CSV se carga aparte, con su propio sobre. Un CSV admite una serie o varias (hasta 10).
   - **El sobre:** `scripts/armar-sobre.sh /dev/null <carpeta>/series.csv | ssh <vps> <raíz>/repo/008-2026-INVERSIONES/scripts/cargar-prod.sh importar-series`. La cabecera va vacía: cualquier línea (`--email`, `--archivo`, `--aplicar`, una ruta) sale con 64. `inv-cargar` deja el CSV en el temporal `series.csv` (tope 2 MiB, el de `MAX_BYTES_CSV_SERIES`) y corre `scripts/importar-series.ts --archivo <temporal>`.
   - **Qué hace:** valida el CSV **entero** antes de abrir la base (todo o nada) y guarda por el camino único de las series (`src/datos-oficiales/series/guardar.ts`): una vigencia igual no escribe; una distinta retira la anterior y entra la nueva. Reimportar el mismo CSV no escribe nada. La escritura es por serie: si se corta a mitad, queda lo guardado hasta ahí.
   - **Formato:** el de `src/datos-oficiales/series/csv-series.ts` (encabezado exacto `serie,desde,hasta,valor,fuente`, ASCII y LF, la fuente exacta del catálogo, topes de bytes, filas y series). Ejemplo inventado:
     ```text
     serie,desde,hasta,valor,fuente
     TRM,2027-02-03,2027-02-05,4719.38,sfc:32sa-8pi3
     ```
   - **Salida:** 0 bien · 3 con avisos (una serie con fallo del guardado, o días que una revisión dejó sin vigente) · 2 uso o archivo ilegible · 1 CSV rechazado (con línea y código) o error · 64 si `inv-cargar` se niega. Con cualquier salida distinta de 0, el CLI termina con «Vía B: pare la carga y avise al CEO de 008». Imprime conteos, códigos de serie y fechas; nunca valores.
   - **Duración:** `cargar-prod.sh` tiene tomado el candado común mientras corre. Un CSV de series del tope no se ha medido en el VPS.
2. **Los decretos (paso 17): el CSV del dueño, en ensayo y después con `--aplicar`.**
   - **El CSV es privado:** dice qué especies tiene el dueño. Va en la carpeta privada del Mac (`umask 077`), nunca al repo. Formato: el de `src/datos-oficiales/decretos/csv.ts` (una fila por cuota, con su referencia oficial de la SFC o de la BVC).
   - **La cabecera** (privada; valor inventado):
     ```text
     --email
     dueno@ejemplo.ficticio
     ```
     ```sh
     scripts/armar-sobre.sh <cabecera-de-los-decretos> <carpeta-privada>/decretos.csv | ssh <vps> <raíz>/repo/008-2026-INVERSIONES/scripts/cargar-prod.sh importar-decretos
     ```
     - `inv-cargar` admite solo `--email` (obligatoria) y `--aplicar` (opcional), cada una una vez; cualquier otra opción, una posicional, `--` o `--email=…` sale con 64. Deja el CSV en el temporal `decretos.csv` (tope 1 MiB, el de `MAX_BYTES_DECRETOS`) y arma, en orden fijo, `scripts/importar-decretos.ts --archivo <temporal> --email <correo> [--aplicar]`.
     - **Primero sin `--aplicar` (ensayo):** valida, resuelve las especies y cuenta, sin escribir. Si sale 0, se agrega `--aplicar` como última línea de la cabecera y se repite.
   - **`--aplicar`:** en `main` ya no hay guarda del cruce. C5b retiró `CRUCE_PENDIENTE` y la comprobación del nombre de la base (el candado `sin-guarda` lo vigila). Con `--aplicar`, el CLI escribe en la base que indique `DATABASE_URL`. Antes de aplicar en producción, el sha desplegado tiene que traer C5b, porque si no el CLI del migrador no es el de `main`. Qué sha está desplegado lo dice ESTADO en la gestión (`<ver ESTADO en la gestión>`); este documento no lo verifica. Sin un ensayo previo con salida 0, no se aplica.
   - **Qué hace con `--aplicar`:** escribe por el camino único de los decretos (`src/datos-oficiales/decretos/guardar.ts`), con el crudo de cada fila cifrado. Una fila distinta de lo registrado es la versión siguiente, que retira a la anterior; anular es la misma fila con `anulada=SI` y una nota. Reimportar el mismo CSV no escribe nada. La nota y la referencia quedan en claro en la base: no llevan cantidades, montos ni datos de la cuenta.
   - **Salida:** 0 ensayo o aplicado · 1 error de la base o del cifrado · 2 uso o archivo ilegible · 3 rechazado, no escribió nada (`ESPECIE_NO_REGISTRADA`: falta la especie, este comando no las crea; `USUARIO_NO_AUTORIZADO`: el correo no es el del dueño; o los hallazgos del archivo por línea y columna) · 64 si `inv-cargar` se niega. Con cualquier salida distinta de 0, el CLI termina con «Vía B: pare la carga y avise al CEO de 008». Nunca imprime especies, valores, fechas, referencias, notas ni el correo: solo el modo, conteos, códigos, números de línea y el id de la carga.
   - **La referencia oficial (D-042):** es enlace solo si la respalda `referenciaAceptada` (`src/datos-oficiales/decretos/dominio-emisor.ts`): la SFC (su página o el radicado `sfc:`), la BVC (su host fijo) o el dominio del emisor de **esa** especie (https con un host igual o subdominio de su `dominioEmisor`, con límite de punto). Sin dominio guardado, el https de un emisor no vale. Es la única decisión: ningún otro componente compara hosts. La base (`dividendo_decretado_referencia_chk`, migración `20261221150000`, parte c) solo valida el formato y no compara con la especie: una referencia de otro host con formato válido entra a la base y sale como texto.
   - **Dos códigos de rechazo nuevos,** sin dominio ni referencia en el mensaje: `REFERENCIA_FUERA_DEL_EMISOR` (la referencia no es de la SFC, la BVC ni del emisor de la especie) y `EMISOR_SIN_DOMINIO` (el dominio guardado de la especie falta o no es válido). Salen como hallazgo de la columna `referencia` con salida 3 (`src/datos-oficiales/decretos/guardar.ts`, líneas 213–214; textos en `src/datos-oficiales/decretos/importar.ts`, líneas 128–129). En el formulario de edición, con sus textos de `src/app/edicion/textos.ts` (líneas 107–108).
   - **Exenciones:** una fila `SIN_CAMBIOS` (idéntica a la vigente) y la anulación cuya referencia es idéntica, byte a byte, a la de la versión vigente que reemplaza no se revalidan (`guardar.ts`, función `codigoDeReferencia`). Cualquier otro cambio, incluida otra referencia, pasa la validación completa.
   - **Rótulo de la hoja:** la fuente del decreto se lee `Fuente: SFC`, `BVC`, «el emisor» (la página del emisor de la especie; el token interno sigue siendo `EMISOR`, que no se muestra) o «sin fuente reconocida» (`src/app/operar/hoja/vista-plegables.ts`, `rotuloDeFuente`; el tipo en `src/app/operar/hoja/tipos.ts`). El enlace se pinta como «referencia oficial» con `rel="noopener noreferrer"`, `referrerPolicy="no-referrer"`, `target="_blank"` y un texto solo para el lector de pantalla que dice el decreto (clase y fecha ex) y que se abre en otra pestaña (`src/app/operar/hoja/PlegablesHoja.tsx`, líneas 72–74).
   - **Pantalla de datos oficiales:** «Referencia oficial» es enlace solo con `rel="noopener noreferrer"`, `referrerPolicy="no-referrer"` y `data-fuente` (SFC, BVC o EMISOR) y un texto solo para el lector de pantalla que dice «(sitio del emisor)» si la fuente es EMISOR y «(sitio externo)» si es SFC o BVC (`src/app/datos-oficiales/Decretos.tsx`, líneas 69–72); el radicado se pinta como «Radicado SFC»; lo demás, como texto.

**Qué esperar de cada paso:**
- **Un CSV por llamada:** el tipo (órdenes, caja o dividendos) sale del encabezado, no del nombre. El nombre que guarda la base es fijo (`trii.csv`): el nombre real no llega al VPS.
- **Antes de las escisiones,** `importar-trii` avisa que no hay eventos: es lo esperado en los pasos 1 y 2. En el paso 4 no debe salir.
- **`registrar-escision` con salida 3:** había dividendos importados como ordinarios. En la vía B no debe pasar: si pasa, se para.
- **`construir-lotes` con salida 3:** son avisos, no un error. En el paso 5 puede dar 3 por la escisión; en el 7 debe dar 0, o 3 con los avisos explicados.
- **`importar-plan` con salida 3:** había otra importación en curso: se reintenta.
- **`registrar-escision` y `lote-escision` (pasos 3 y 6):**
  - con **2**, la cabecera o los datos están mal formados (`campo · CÓDIGO`, o `DATOS_INVALIDOS` en el lote): la base no se tocó;
  - con **1**, la línea dice el código y qué significa. `INSTRUMENTO_DESCONOCIDO` dice si es el origen o el destino. `ERROR_BASE` es «no se pudo confirmar el registro»: un fallo al confirmar pudo dejarlo hecho;
  - con **0**, el siguiente paso ya es el de la vía B (`cargar-prod.sh`), no `npm run`;
  - en producción, toda salida distinta de 0 termina con «Vía B: pare la carga y avise al CEO de 008». Un `EVENTO_DUPLICADO` o `LOTE_YA_REGISTRADO` al repetir un paso también pide parar; si eso debe contar como «salió bien» lo decide el CEO de 008 (por decidir).
- **`registrar-fondo` (paso 10):** imprime el id interno del fondo, «creado» o «ya existía» y la clase; nunca el código ni el nombre.
- **`importar-certificacion` (paso 11):** puede rechazar el corte (arriba, «El corte real de la certificación»). Si carga, concilia al cargar; sin los cierres del día de corte, el valor sale `sin_precio_al_corte`, y el fondo, `fondo_sin_unidades` o `sin_valor_unidad_al_corte`. Es lo esperado: lo resuelven los pasos 12 a 14. Su «siguiente paso» en producción ya es este (vía B), no `precios:actualizar`.
- **`importar-valores-fondo` (paso 12):** imprime `CSV de valores del fondo · filas · fondos` y el reporte de `actualizar-fondo` (valores nuevos y revisados, el último dato de cada fondo por su id interno).
- **`registrar-movimiento-fondo` (paso 12 bis):** el ensayo imprime el id interno del fondo y «No se escribió nada»; con `--aplicar`, los ids del fondo, del movimiento y del ajuste de caja. Después, el fondo deja `fondo_sin_unidades` en la conciliación del paso 14, y el efectivo deja `aporte_fic_sin_registrar`: pasa a cuadrar, a `rendimientos_fic_sin_registrar` (falta el paso 12 ter) o a `partida_sin_fuente`, la brecha que ningún archivo explica todavía.
- **`registrar-rendimientos-fondo` (paso 12 ter):** imprime el modo (ENSAYO o APLICAR), el id interno del fondo, las filas por registrar o registradas (rendimientos, retenciones y sin cambios), que las retenciones no mueven la caja y, al aplicar, el id de la carga y el siguiente paso (paso 14).
- **`registrar-comision-dividendos` y `deshacer-comision-dividendos` (paso 12 quater):** imprimen el modo (ENSAYO o APLICAR) y solo conteos: filas por clase (nuevos, corrigen un estimado, sin cambios, iguales al estimado), sin dividendo y huérfanos; el deshacer, los ajustes de la carga, por compensar y ya compensados. Al aplicar, el id de la carga y el siguiente paso (paso 14).
- **`importar-precios` (paso 13):** imprime `CSV de cierres · filas · especies` y el reporte de `precios:actualizar`. Si el CSV cubre el día de corte, «verificados en el rango» cuenta los cierres de ese día que cuadran (±1 %) con la certificación; uno que no cuadra queda NO_VERIFICADO y lo muestra la conciliación del paso 14. Con salida 3: especies sin acción activa con lotes (`ESPECIE_NO_REGISTRADA`, por su línea del CSV), otro símbolo de Yahoo registrado (`SIMBOLO_DISTINTO`), un fallo del guardado o un año sin calendario: se para y se avisa.
- **`conciliar-certificacion` (paso 14):** guarda una conciliación nueva, ahora con los valores del fondo y los precios; la anterior queda en la historia. Con `fecha_corte_dudosa` y un día sugerido, sigue el paso 15.
- **`corregir-corte-certificacion` (paso 15):** imprime qué se retiró y qué quedó (filas, cargas en `REVERTIDO`), los cierres re-verificados de cada día y el siguiente paso; nunca cifras, especies ni el correo.
- **`importar-series` (paso 16):** imprime `CSV de series · filas · series` y, por serie, las filas nuevas, revisadas, retiradas y sin cambios, y hasta qué día llega. Si una serie está atrasada no lo dice la carga: lo dice la lectura de las series (su frescura).
- **`importar-decretos` (paso 17):** imprime el modo (ENSAYO o APLICAR), las filas por registrar o registradas (nuevas, versiones, anulaciones, sin cambios) y, al aplicar, el id de la carga.

**Después de la carga:**
1. **Revisión, de solo lectura:**
   - `contar-bloqueadas.sql`, en el VPS: `sudo $COMPOSE exec -T inv-008-db psql -X -v ON_ERROR_STOP=1 -U inv_dueno -d inversiones < $B/repo/008-2026-INVERSIONES/scripts/contar-bloqueadas.sql` (solo conteos);
   - y `construir-lotes` con `--ensayo`, por `cargar-prod.sh`.
2. **Cuadre del costo total por especie contra el portal de A&V** (la madre y el hijo de la escisión). Lo mira **Jelk**; la Fábrica reporta solo **sí o no**.
3. **Precios y valores del fondo:** ya entraron en los pasos 12 y 13 (vía B). Cuando exista el servicio de precios (otro frente), `precios:actualizar` y `actualizar-fondo` los versionan encima: son las mismas fuentes (`yahoo` y `sfc:qhpu-8ixx`). Para ponerlos al día antes de eso, se repiten los pasos 12 a 14 con un `--desde` reciente.
4. **Anotar** en `ESTADO.md` de la gestión: el resultado de cada paso, sin valores.

### Poner el dominio del emisor de una especie (D-042, W4)
Lo escribe **solo `inv_dueno`**; `inv_app` lo lee y no tiene UPDATE ni INSERT sobre `instrumento` (`docker/migrador/privilegios.sql`, comentario de D-042). No hay historial del dominio ni disparador que lo compare con la referencia: la base acepta cualquier dominio con formato válido. Por eso la verificación es del Líder, no de la base.

- **Quién y con qué permiso:** el Líder de Fábrica, con autorización directa de Jelk en esa sesión (D-042). Una autorización reenviada no vale.
- **Sentencia** (un archivo por especie; `nemotecnico` es `@unique` en `prisma/schema.prisma`, así que el UPDATE afecta a lo sumo una fila). El dominio y el nemotécnico entran por variables de psql (`\set` y `:'dom'` / `:'nem'`), no pegados dentro de la sentencia: una comilla en el valor no rompe ni cambia el alcance del UPDATE. Sin `SET log_*`: con `inv_dueno` no hacen nada (ver el paso 0 del procedimiento).
  ```sql
  \set ON_ERROR_STOP on
  \set dom '<DOMINIO>'
  \set nem '<NEMOTECNICO>'
  BEGIN;
  WITH u AS (UPDATE instrumento SET "dominioEmisor" = :'dom' WHERE nemotecnico = :'nem' AND tipo = 'ACCION' RETURNING 1)
  SELECT count(*) = 1 AS un_cambio FROM u \gset
  \if :un_cambio
    COMMIT;
    \echo UPDATE 1: confirmado
  \else
    ROLLBACK;
    \echo UPDATE distinto de 1: revertido, no se escribió nada
  \endif
  \unset dom
  \unset nem
  ```
  Es **un solo archivo por stdin** (no hace falta interacción): hace `COMMIT` solo si el UPDATE tocó exactamente una fila (el `UPDATE 1` de siempre) y `ROLLBACK` si tocó 0 u otro número; si el UPDATE falla (p. ej. el CHECK de la base), `ON_ERROR_STOP` corta la sesión y la transacción abierta se revierte sola al desconectar. «UPDATE distinto de 1» no se da por bueno: se revisa. La forma `\if … \endif` y las dos ramas (`UPDATE 1: confirmado` y `UPDATE distinto de 1: revertido`) se probaron con psql 16 sobre una tabla temporal con el mismo nombre de columnas, sin tocar `instrumento`; con `inv_dueno` en el VPS real, no (**por verificar**).
- **Alcance del dominio guardado:** un UPDATE posterior del dominio degrada a texto los enlaces ya guardados de esa especie (sin historial del dominio: lo que apuntaba al dominio anterior deja de ser enlace) y los subdominios del dominio guardado se aceptan (un subdominio abandonado o un redireccionador del emisor salen como «referencia oficial»). Es el riesgo residual declarado (`docker/migrador/privilegios.sql`).
- **Procedimiento:**
  0. **Lectura previa, obligatoria (el Líder, como `postgres`, antes de escribir la primera vez):** `SHOW log_statement; SHOW log_min_duration_statement; SHOW log_min_error_statement;`. Si `log_statement` es `all` o `mod`, o `log_min_duration_statement` es `0`, la sentencia con la especie y el dominio quedará en el registro del servidor (el dominio es público, pero junto al nemotécnico delata qué especies tiene el dueño): el Líder decide con Jelk antes de escribir. Si `log_min_error_statement` es `error` o más bajo (`error` es el valor por omisión), un UPDATE que falle (p. ej. por el CHECK de la base) también deja la sentencia en el registro. Con `inv_dueno` no hay forma de silenciarlo: `log_statement`, `log_min_duration_statement` y `log_min_error_statement` son de superusuario (`context = superuser` en `pg_settings`) e `inv_dueno` no lo es, así que PostgreSQL responde «permission denied to set parameter»; por eso el bloque SQL no lleva `SET log_*`.
   - **Opción del Líder, persistente (no se ejecuta sin su orden y su decisión con Jelk):** como `postgres`, `ALTER ROLE inv_dueno SET log_statement = 'none';` y `ALTER ROLE inv_dueno SET log_min_error_statement = 'panic';`. Queda guardada en el servidor y se aplica a toda conexión futura de `inv_dueno`, no solo a esta; no cubre `log_min_duration_statement`. Costo: con `'panic'` se pierde también el texto de las sentencias fallidas de `inv_dueno`, que es su único rastro de error. Este documento no la ejecuta ni la probó.
  1. Verificar cada dominio contra la página oficial del emisor de esa especie, en el navegador. El dominio sale de esa página, no de un buscador ni de otra especie.
  2. Leer lo que hay en producción, con la misma vía de la conexión de abajo y las mismas `\set dom` y `\set nem` del inicio del archivo: `SELECT nemotecnico, "dominioEmisor" IS NOT NULL AS tiene FROM instrumento WHERE nemotecnico = :'nem' AND tipo = 'ACCION';`. Si ya tiene dominio, se compara con el nuevo como en el paso 5 y, si coincide, no se escribe.
  3. Escribir el dominio **registrable**: sin `www.`, sin `https://`, sin ruta, sin puerto, en minúsculas y sin IDN (sin `xn--` en ninguna parte). La base solo valida el formato (`instrumento_dominio_emisor_chk`) y **no frena** sufijos genéricos o de segundo nivel (`com.co`, `gov.co`, `co.uk`, `ne.jp`…), `www.` ni plataformas compartidas (`github.io`, `blogspot.com`, `web.app`, `pages.dev`, `vercel.app`…). La app no escribe el dominio, así que no lo rechaza «al escribir»: lo revalida **al leer**. Un dominio guardado que no pase `validarDominioEmisor` (`src/datos-oficiales/decretos/dominio-emisor.ts`) deja de respaldar enlaces: las referencias de esa especie salen como texto (falla cerrado). Pero esa heurística solo mira la primera etiqueta y no conoce todos los sufijos públicos ni las plataformas, así que **lo compara el Líder a mano**, antes del UPDATE, contra esa lista. Además, desde la raíz de `008-2026-INVERSIONES` de un clon con Node 22 (probado con 22.23; el dominio entra por stdin, sin quedar en el historial ni en `ps`, y solo imprime `ok` o el motivo; el valor se valida sin recortar nada, byte a byte como se teclea: `IFS=` vacío delante de `read` evita que zsh y bash recorten espacios y tabuladores de los bordes (sin `IFS=` delante los quitan), así que un espacio, un tabulador o un `\r` de sobra da `DOMINIO_FORMATO`, no `ok`; el mismo valor es el que se teclea después en `\set dom`): `IFS= read -rs D; printf '%s' "$D" | node --experimental-strip-types --no-warnings -e "import('./src/datos-oficiales/decretos/dominio-emisor.ts').then((m)=>{const r=m.validarDominioEmisor(require('node:fs').readFileSync(0,'utf8'));console.log(r.ok?'ok':r.motivo)})"; unset D`. Es la fuente TypeScript del módulo (no hay módulo compilado que usar): si ese Node no la abre, la comprobación queda **a mano**. `ok` no significa «bueno»: solo que la heurística no lo rechaza (`DOMINIO_GENERICO`, `DOMINIO_CON_WWW`, `DOMINIO_PUNYCODE`, `DOMINIO_FORMATO`…).
  4. Escribir y ejecutar el archivo. El nemotécnico es solo `[A-Z0-9]` (2 a 20 caracteres): antes del `\set`, se lee y se verifica con `IFS= read -r NEM; ( LC_ALL=C; case "$NEM" in ''|*[!A-Z0-9]*) echo 'nemotécnico inválido';; *) if [ "${#NEM}" -ge 2 ] && [ "${#NEM}" -le 20 ]; then echo ok; else echo 'nemotécnico inválido'; fi;; esac )` (se lee, no se escribe como literal en la línea; `LC_ALL=C` fija el rango `[A-Z]` a ASCII, sin depender de la configuración regional del Mac; probado con zsh, bash 3.2 y bash actual en `C`, `en_US.UTF-8` y `es_CO.UTF-8`: rechaza `z`, `Á`, `ＡＢ`, vacío, `A B`, `A';DROP`, un solo carácter y más de 20; dentro de `\set '…'` psql interpreta `\` y `'`, así que cualquier otro carácter no entra). El archivo con dominio y nemotécnico se escribe con `umask 077` (`umask 077` en la misma shell, antes de crearlo: solo el usuario lo lee) en `<raíz>/run/` (§2) y se borra al terminar: `rm <raíz>/run/<archivo>.sql`, también si la ejecución falló. Se ejecuta **por stdin, nunca en la línea de comandos** (ni con `-c`), para que el dominio no quede en el historial de la shell ni en `ps`. La conexión es la de la §11 (revisión, `contar-bloqueadas.sql`): `$COMPOSE exec -T inv-008-db psql -X -U inv_dueno -d inversiones < <raíz>/run/<archivo>.sql` (el archivo ya trae `ON_ERROR_STOP`). `$COMPOSE` es la de la §1 (línea 66). Tiene que imprimir `UPDATE 1: confirmado`.
  5. Comprobar sin imprimir el dominio en logs compartidos: `SELECT "dominioEmisor" = :'dom' AS coincide FROM instrumento WHERE nemotecnico = :'nem' AND tipo = 'ACCION';` (por stdin, como el paso 4, con las mismas `\set` al inicio). Tiene que dar `t`. No se usa `tee` ni se pega la salida en un chat o un log compartido.
- **Rastro:** no hay historial automático. El Líder lo anota (especie, dominio, fecha, hora y la autorización de Jelk) en el registro privado del Líder, fuera del repo y fuera de la gestión; la especie y el dominio no van en ningún repo ni en la gestión. Aquí, en el pie de versión, solo la línea sin valores.
- **Lo que no se hace:** otra columna de `instrumento`, un UPDATE sin `WHERE` por nemotécnico, o escribir con `inv_app`.

## 12 · Vía A, el volcado de solo datos: NO USAR
El ensayo del CEO (ESTADO, 2026-11-21) mostró tres razones:
1. **Copia el usuario local,** que en producción tiene otro id: la FK `carga_archivo.cargadoPorId` apuntaría a un usuario que no es el dueño de producción.
2. **Choca con `calendario_bvc`:** lo siembran las migraciones, así que la copia falla por llave duplicada.
3. **`pg_dump` avisa de FK circulares** en `lote`, `decision` y `enlace_decision_orden`. Su propio aviso dice que ese volcado de solo datos podría no restaurarse sin desactivar disparadores o quitar las restricciones.

---
> v2.53 · 2026-12-27 · 22:45 (-05) · Inversiones · Desarrollo Inv (`work/inv-SPEC-28-ajuste-comision-dividendo`) · INV-SPEC-28, F3: §11, paso 12 quater `registrar-comision-dividendos` y `deshacer-comision-dividendos` (el CSV del neto real de los dividendos de Trii por el sobre: formato, cabecera, ensayo y `--aplicar`, por diferencia con lo ya ajustado, `REAL_DIVERGENTE` y el deshacer sin borrar, salidas, conciliar después)
> v2.52 · 2026-12-27 · 08:52 (-05) · Inversiones · Desarrollo Inv (`work/inv-banrep-sdmx-nuevo`) · INV-SPEC-25, parte D: `BANREP_MANTENIMIENTO` sin afirmar que no haya desafío (causa más probable, URL nueva y «si la dirección es otra y el mensaje persiste, avisar al Líder de Fábrica»)
> v2.51 · 2026-12-27 · 08:41 (-05) · Inversiones · Desarrollo Inv (`work/inv-banrep-sdmx-nuevo`) · INV-SPEC-25: `BANREP_MANTENIMIENTO` (página de sitio fuera de servicio, reconocida por su forma) en «Con BanRep caído» y en §11, con la URL nueva del SDMX de SUAMECA
> v2.50 · 2026-12-23 · 00:08 (-05) · Inversiones · Desarrollo Inv (`work/inv-series-timeout`) · INV-SPEC-24, §11: la llave de las series lleva `/usr/bin/timeout -k 30 <N>` en el `command=`, va en root y sin `sudo`
> v2.49 · 2026-12-22 · 22:17 (-05) · Inversiones · Desarrollo Inv (SPEC-23 F6, doc-updater) · §5: el puente diario de `recalcular-esperados` (D-043) está entregado y no instalado, y el control manual sigue vigente hasta su instalación; §11: segunda excepción D-043 (solo `recalcular-esperados`, llave y guía propias), D-040 sigue solo con `importar-series`
> v2.48 · 2026-12-22 · 19:56 (-05) · Inversiones · Desarrollo Inv (`work/inv-runbook-age-errata`) · §6 (y §2, clave de `age`): errata final: 008 usa la clave compartida con PI y BI (verificado por el Líder, 22-12; por verificar el 23-12); la vieja (`inversiones-008.age.key`) abre solo respaldos hasta el diario del 22-12-2026; la privada vive en un archivo 600 del Mac y entra por `< "$K"`, sin `pbpaste` ni portapapeles; copias de las dos claves (dato del Líder); cuidados de cada archivo (`chmod`, `fdesetup`, `umask`); exposición de las dos claves con aviso inmediato al Líder y a Jelk; §2 sin clave propia (rotación de la capa común); motivo de Time Machine; nota de deuda (propuesta) de sumar 008 a la prueba automática del Líder
> v2.47 · 2026-12-22 · 07:04 (-05) · Inversiones · Desarrollo Inv (frente F6 de INV-SPEC-18) · §5: sección «Movimientos esperados (INV-SPEC-18)»: qué son y no son caja, cuándo se calculan (sin ciclo diario; el puente «1b'» no está instalado), el control manual del Líder de Fábrica, los residuos aceptados (22-12-2026) y las deudas con nombre (dueño Desarrollo)
> v2.46 · 2026-12-21 · 20:19 (-05) · Inversiones · Desarrollo Inv (`work/inv-dividendos-tope-evento`) · §5, captura de dividendos: el valor nuevo de un evento que ya tiene 5 valores se OMITE y se cuenta (`TOPE_VALORES_EVENTO`, informativo: no deja la especie en fallidas ni la corrida en AVISO); el tope de 2.000 filas sale con su propio código `TOPE_FILAS_ESPECIE`; los omitidos de eventos llenos son esperados mientras Yahoo reescale la serie (no son señal de anomalía; lo es un evento nuevo omitido o `TOPE_FILAS_ESPECIE`); el filtro no decide sobre lo que la lectura acotada no vio (lectura truncada, o eventos anteriores a `ahora − 5 años + 7 días`: ahí decide la base y el reintento de a uno los cuenta omitidos)
> v2.45 · 2026-12-21 · 18:55 (-05) · Inversiones · Desarrollo Inv (SPEC-17 F9, `work/inv-SPEC-17-decretos-b`, hallazgos del code-reviewer sobre el F8) · W4, paso 3: el dominio se lee con `IFS= read -rs D` (sin él, zsh y bash recortan espacios y tabuladores, contra lo que decía el texto); paso 4: el nemotécnico se lee con `IFS= read -r NEM` y el `case` corre con `LC_ALL=C` y comprueba el largo de 2 a 20
> v2.44 · 2026-12-21 · 18:40 (-05) · Inversiones · Desarrollo Inv (SPEC-17 F8, `work/inv-SPEC-17-decretos-b`, bajos de los revisores del F7) · W4: sin `SET log_*` en el bloque SQL (`inv_dueno` no es superusuario); paso 0, lectura previa obligatoria de los tres `SHOW` de registro como `postgres` y la decisión con Jelk; el `ALTER ROLE` solo como opción persistente del Líder y su costo; verificación del dominio sin recortar; `umask 077` y `rm` del archivo; nemotécnico `[A-Z0-9]` verificado con `case`; `EMISOR_SIN_DOMINIO` = dominio guardado ausente o inválido (líneas de `guardar.ts` 213–214)
> v2.43 · 2026-12-21 · 18:17 (-05) · Inversiones · Desarrollo Inv (SPEC-17 F7, `work/inv-SPEC-17-decretos-b`, tras la ronda de revisores) · W4: el dominio y el nemotécnico por `\set`, los `SET` de registro al inicio, `COMMIT` solo si `UPDATE 1`, el alcance del dominio guardado y el rastro sin valores; §10: qué corre mientras migra la `20261221150000` y la línea 32 del `lock_timeout`; §11 paso 17: rótulo «el emisor» y texto del lector de pantalla
> v2.42 · 2026-12-21 · 17:57 (-05) · Inversiones · Desarrollo Inv (SPEC-17 F6, `work/inv-SPEC-17-decretos-b`) · dominio del emisor de una especie (D-042, W4: sentencia de `inv_dueno`, verificación y rastro sin valores); §10: la migración `20261221150000` con las cargas detenidas (órdenes citadas y lo que no está escrito); §11 paso 17: la referencia oficial, los dos códigos de rechazo, el rótulo EMISOR y la pantalla
> v2.41 · 2026-12-21 · 00:43 (-05) · Inversiones · Desarrollo Inv (`work/inv-series-mac`) · §11, paso 16, tras la revisión del PR 2: condiciones antes de instalar (clave SSH dedicada con `restrict,command`, sudoers exacto, `npm ci --ignore-scripts`, clon limpio), `rc=3` de la carga = «revisar si entró todo» (la serie no se anota), el log solo trae rc y conteos de la salida remota, BanRep sin enfriamiento y atrasado = FALLO, 404 del IPC pasado el día 20, `ssh` colgado; el bullet «IPC (DANE)» ya no dice que el dueño lo baja para la tarea diaria
> v2.40 · 2026-12-21 · 00:26 (-05) · Inversiones · Desarrollo Inv (`work/inv-series-mac`) · §11, paso 16: quién carga TPM, IBR_3M_EA e IPC es la tarea diaria del Mac (10:30, `series-diarias-mac.sh`, D-040: solo `importar-series`; la instala el Líder, hasta entonces a mano; decretos y Trii siguen con la autorización directa de Jelk), qué hace con BanRep caído, el IPC (mes anterior, 404 = aún no publicado, diciembre sin verificar), el aviso es el log local y el vigía lo ve a los 7 días, y la huella `series` no se recalcula al cargar; guía `launchd/instalar-series-diarias.md` y plantillas con marcadores
> v2.39 · 2026-12-20 · 23:38 (-05) · Inversiones · Desarrollo Inv (`work/inv-series-trm-precios`) · §5: tareas `trm` y `series` del servicio de precios, GRANT y disparador de la TRM, huella `series` y aviso del vigía (qué es «atrasada» por serie; BanRep caído se nota a los 7 días); §11: P7 cerrado por Jelk el 20-12, la TRM ya no se carga por la vía B; deuda: 45 días del IPC en la pantalla frente al día 12 del aviso
> v2.38 · 2026-12-18 · 09:46 (-05) · Inversiones · Desarrollo Inv (CI de #1147) · §5: M-1 es del bash 3.2 del Mac; en glibc con bash 5.2.15 no falla abierto (probado en un contenedor Debian); las pruebas de locale solo corren si el sistema tiene el locale
> v2.37 · 2026-12-18 · 09:19 (-05) · Inversiones · Desarrollo Inv (hallazgos del security-reviewer de la PR #1147) · §5: el enmascarado va por bytes (`LC_ALL=C` local; ya no falla abierto con un byte UTF-8 inválido) y se declara que solo se enmascara el userinfo de una URL con `@` y `/` codificados
> v2.36 · 2026-12-18 · 08:30 (-05) · Inversiones · Desarrollo Inv (H-1 reducido, log enmascarado de `desplegar-prod.sh`) · §5: ids, sha256 y URLs con clave salen como `«hex»` y `«credencial»` (lista blanca: el sha enviado y el que corre), `docker load` sale al terminar y por stderr, y lo que queda fuera
> v2.35 · 2026-12-17 · 23:47 (-05) · Inversiones · Desarrollo Inv (A-5 y A-5b de E3b, retención) · §5: la retención de imágenes y .tar dice lo que de verdad borró (resumen, sha corto de 7, enlace simbólico no se borra, fallo de `docker image ls`, «retención cortada» en la vuelta atrás); §6: `respaldar-base.sh` avisa lo que borró la retención antes de validar, incluido el `.sha256` suelto, y la trampa del pedido cortado
> v2.34 · 2026-12-17 · 22:51 (-05) · Inversiones · Desarrollo Inv (E3b · M2, paso 0) · §5: paso 0 (los roles se aplican en cada despliegue que migra, sin pedir otra vez los candados) con la entrada de psql en una transacción (todo o nada) y la guarda de LOGIN dentro del SQL (aborta, solo con nombres, si un rol con LOGIN hoy quedaría sin LOGIN), sin xtrace (y `avisar_pool_app` sin dejar la clave de `inv_app` en la traza), claves borradas al terminar, `search_path` en las consultas, «no se cambió ningún rol» y la vuelta atrás con un sha anterior, verificación MÍNIMA de `inv_respaldo` (vistas incluidas), `--sin-migrar` sin paso 0, `inv_lectura` en cada despliegue y comprobaciones por hacer en el VPS; §2: el paso 2 de la transición ya no es requisito manual
> v2.33 · 2026-12-17 · 09:57 (-05) · Inversiones · Desarrollo Inv (guardián · matriz de privilegios, vuelta de la revisión del delta de la matriz (c)) · §5: el `SECURITY DEFINER` aplica también a las funciones de extensión (N-1); la matriz cuenta por nombre y nombra las firmas de una sobrecarga (N-2); `PUBLIC` con `GRANT OPTION` u otorgado por otro sobre un disparador aborta (L-1); nombres entre comillas con `quote_ident` (N-5); limitación residual del «lavado» con `ALTER EXTENSION … ADD FUNCTION` (sin lista cerrada de extensiones, decisión de Fábrica Inv) y la consulta de las extensiones que el Líder corre con la matriz; en «fuera»: operadores, casts, agregados, reglas, políticas RLS, disparadores de evento, publicaciones, `prolang`, `proconfig` y CONNECT/TEMP de otras bases (N-3, N-4)
> v2.32 · 2026-12-17 · 09:31 (-05) · Inversiones · Desarrollo Inv (guardián · matriz de privilegios, última vuelta del frente (c)) · §5: la matriz vigila las funciones de `public` (EXECUTE, dueño, `SECURITY DEFINER`, lista del guardián del esquema; las de extensión por `pg_depend`; PUBLIC no se vigila en los disparadores, medido), CREATE/TEMP/CONNECT de la base y los esquemas ajenos (M-1 y M-2 de la revisión), y el Líder la corre en una transacción `READ ONLY` justo antes de desplegar; en «fuera» queda solo lo que sigue fuera
> v2.31 · 2026-12-17 · 09:13 (-05) · Inversiones · Desarrollo Inv (guardián · matriz de privilegios, vuelta de la revisión del frente (c)) · §5: requisito previo de `crear-roles-prod.sh` antes del paso 4, la vuelta atrás tras un aborto no corrige el privilegio de más, qué no vigila la matriz (roles de sistema de un rol desconocido, tipos y dominios, objetos grandes, FDW, `ALTER ROLE … SET`, atributos `rolinherit`/`rolconnlimit`/`rolvaliduntil`, «ninguna función propia» frente a las funciones de `btree_gist` y `citext`; CREATE sobre la base y otros esquemas, pendiente de decisión), la matriz la corre el migrador sin transacción (el `READ ONLY` es un control de la prueba), y el guardián del esquema nombra la tabla ausente y exige `inv_app` (`cc68d18ac`)
> v2.30 · 2026-12-17 · 09:00 (-05) · Inversiones · Desarrollo Inv (guardián · matriz de privilegios, parte 2) · §1, §2, §5, §6: el migrador corre un paso 4 (la matriz de privilegios, `scripts/verificar-privilegios.sql`): qué aborta (privilegios, `inv_respaldo`, membresías de roles conocidos y de sistema, atributos de los roles) y qué queda fuera
> v2.29 · 2026-12-17 · 08:45 (-05) · Inversiones · Desarrollo Inv (E3b · M2, vuelta 2) · §2: redacción de qué acota la lectura de columnas con secretos y cuáles son
> v2.28 · 2026-12-17 · 08:43 (-05) · Inversiones · Desarrollo Inv (E3b · M2, revisión) · §2: `inv_respaldo` ve las columnas con secretos de usuario y qué lo acota; una tabla creada por otro rol deja el respaldo en rojo hasta correr otra vez crear-roles-prod.sh
> v2.27 · 2026-12-17 · 08:25 (-05) · Inversiones · Desarrollo Inv (E3b · M2) · inv_respaldo sin membresías (sale de pg_read_all_data) y con GRANT explícitos (§2, §6); criterio de `_prisma_migrations` con inv_respaldo (solo SELECT); nota de la ventana de M2 y de la restauración de un respaldo anterior a M2
> v2.26 · 2026-12-10 · 14:56 (-05) · Inversiones · Desarrollo Inv (A8-e de E3b-12, doc-updater) · secuencia en una sola orden con && y su frase de parada; l.292-293 sin contradicción (grep -cx en 0: se para y se consulta al Líder; «no se cambió nada» y «no se pudo escribir» reempiezan por los resguardos); dueño de `_prisma_migrations` en el comando de la §5; el comando de la §5 pide las variables de la §1
> v2.25 · 2026-12-10 · 14:39 (-05) · Inversiones · Desarrollo Inv (E3b-12, A8-d, doc-updater) · A8-d, cuatro arreglos de redacción: §2 «Son cuatro» con las cuatro que revisa resguardos_previos y la condición a mano en la frase; etiquetas «Por qué» y «Alcance» (sin «Frase»); la rotación y los párrafos del paso 1 y de la Secuencia sin « » (solo «no hecho» entre comillas); l.203 con lo que imprime crear-roles-prod.sh (prefijo, levantando, las cuatro «creando o actualizando…» y «listo»); paso 1: la línea vieja se valida con grep -cx sobre el archivo, sin BASH_REMATCH (no ensayado contra una base real)
> v2.24 · 2026-12-10 · 14:27 (-05) · Inversiones · Desarrollo Inv (E3b-12, A6-corr, A8, A8-b, A8-c) · A8-c: §2 (l.194 y l.203 según lo que imprime crear-roles-prod.sh; rotación: cuatro resguardos antes del paso 1 y del 4, secuencia de la sesión, franja desde INV_RESPALDO_HORA, paso 1 valida la línea vieja antes de generar la clave y limpia sus variables, paso 3 corta si la clave vieja conecta antes del case); §5: control de permisos de `_prisma_migrations` después del despliegue (por verificar en el ensayo; no se corrió). A8-b: la cláusula de clave distinta por rol, sin el propio rol (R8); la sesión de la rotación es `sudo bash`; `resguardos_previos` compara `/api/salud` con jq (`estado` ok y `version` = sha, criterio de `salud_ok` l.118-123). A8: §1 el respaldo con `inv_respaldo` (R6); §2 la transición con cuatro pasos (la rotación después del despliegue), la rotación con sus resguardos, el control del respaldo y los controles de la clave con `pg_hba_file_rules` y la imagen vigía, y la cláusula de clave distinta por rol (R2, R3, R4, R8, R10); §6 el comentario de crear-roles-prod.sh por verificar en E6 (R7); Estado de la rotación. §2: línea `INV_RESPALDO_DATABASE_URL` (rol inv_respaldo), orden de la transición y rotación de `inv_dueno` sin la clave en pantalla ni en argumentos, con el migrador tras `crear-roles-prod.sh` y su control desde otro contenedor; §6: el `pg_dump` del respaldo con inv_respaldo (pendiente de verificar con una base real, E5) y el comentario de crear-roles-prod.sh
> v2.23 · 2026-11-26 · 10:00 (-05) · Inversiones · Fábrica Inversiones (frente ia-analizar) · §5: el análisis a demanda («Analizar con IA»), su interruptor y sus condiciones; `INV_IA_SERVICIO_URL`
> v2.22 · 2026-11-25 · 23:19 (-05) · Inversiones · Fábrica Inversiones (frente ia-correr-ahora) · §5: `servicio-ia.mjs ahora`, el resumen de hoy a mano (reglas, reintentos, salida, memoria y conexiones)
> v2.21 · 2026-11-23 · 20:11 (-05) · Inversiones · Fábrica Inversiones (frente servicio-ia) · §1 y §5: el servicio `inv-008-ia` (E6, D-026), sus tres variables opcionales, su red y el control de su salida
> v2.20 · 2026-11-22 · 08:52 (-05) · Inversiones · Fábrica Inversiones (frente fondo-rendimientos) · §11: paso 12 ter `registrar-rendimientos-fondo` (el CSV de rendimientos del FIC y su retención por el sobre: formato, cabecera, ensayo y `--aplicar`, confirmar antes que el pago llega neto, la retención no mueve la caja, lo que garantiza la base y la app, no se corrige, salidas, conciliar después), `conciliacion-v3` al desplegar y la reversa solo antes de cargar rendimientos; riesgo residual del argv (v2.20 sobre la v2.19 de main)
> v2.19 · 2026-11-22 · 06:24 (-05) · Inversiones · Fábrica Inversiones (frente datos-oficiales-docs, C8) · §10: conteo previo a la migración de C1; §11: exportadores de las series (TRM, BanRep con `--archivo` si bloquea, IPC solo con `--archivo`), `--aplicar` de decretos sin la guarda de C5b y P7 por decidir (v2.19 sobre la v2.18 de main)
> v2.18 · 2026-11-22 · 04:14 (-05) · Inversiones · Fábrica Inversiones (frente datos-oficiales-carga, C3) · §11: pasos 16 `importar-series` y 17 `importar-decretos` por el sobre (orden, cabecera, temporal y tope, ensayo y `--aplicar`, `CRUCE_PENDIENTE` hasta C5b, salidas y la frase de parar); `importar-series` entre los comandos de cabecera vacía (v2.18 sobre la v2.17 de main)
> v2.17 · 2026-11-22 · 00:25 (-05) · Inversiones · Fábrica Inversiones (frente familia-lectura) · §4.4: el acceso de un familiar en solo lectura (`acceso-familiar.sh`: alta, `--revocar`, `--reiniciar-totp`; solo Jelk; lista blanca e `inv_dueno`) (v2.17 sobre la v2.16 de main)
> v2.16 · 2026-11-21 · 23:26 (-05) · Inversiones · Fábrica Inversiones (frente docs-tanda-21nov) · §1: `inv-008-precios` entre los servicios, la variable `precios` y `inv-008-red-precios` con salida; §4.3: espera de la medición (120 s o 600 s), verificación del servicio de precios, vuelta atrás con precios; §5: regla de la espera, piso de memoria con salida 3, reversa con el clon en el sha que corre o uno posterior, `INV_ESPERA_MEDICION_S`, y el servicio de precios (qué es, secreto, despliegue, `--ahora`, huella); §6: retención nueva; §11: salidas de `registrar-escision` y `lote-escision` (v2.16 sobre la v2.15)
> v2.15 · 2026-11-21 · 23:01 (-05) · Inversiones · Fábrica Inversiones (frente limites-reaplicar) · §5 «Límites de memoria»: el reload diario del host deja `memory.swap.max` en `max`; `desplegar-prod.sh` y `reanudar-008.sh` reaplican mem = memswap con `docker update` (antes de tocar nada y antes del chequeo), el comando `reaplicar-limites-008.sh`, el aviso de `medir-memoria.sh`, el ensayo en Colima y lo que decide PI; reglas: la excepción de `docker update` (v2.15 sobre la v2.14 de main)
> v2.14 · 2026-11-21 · 22:05 (-05) · Inversiones · Fábrica Inversiones (frente fondo-movimientos-via-b; v2.14 sobre la v2.13 de main) · §11: paso 12 bis `registrar-movimiento-fondo` (la constitución del fondo por el sobre: cabecera, ensayo y `--aplicar`, contraste con el valor de unidad del mismo día, lo que garantiza la base y lo que garantiza la app, salidas y la frase de parar); el CSV del paso 12 cubre el día de la constitución; riesgo residual del argv con sus cifras
> v2.13 · 2026-11-21 · 20:38 (-05) · Inversiones · Fábrica Inversiones (frente certificacion-corte-real) · §11: el corte real de la certificación (`FECHA_CORTE_ANTES_DEL_CIERRE`, `CORTE_NO_COINCIDE`, `fecha_corte_dudosa` con día sugerido), el paso 15 `corregir-corte-certificacion` por el sobre (lista blanca, qué deja, rechazos, conciliar el corte real) y reconciliar al desplegar por `conciliacion-v2` (la numeración v2.13 sigue a la v2.12 de main)
> v2.12 · 2026-11-21 · 18:32 (-05) · Inversiones · Fábrica Inversiones (frente precios-integridad) · §2: `inv_precios` existe desde la primera corrida de `crear-roles-prod.sh` (NOLOGIN y sin clave sin su línea; quitarla lo desactiva), la restauración ya no depende de la línea (ensayada), los disparadores de `20261121231049_precios_integridad` y el riesgo residual completo; §4: permisos «si el rol existe»; §6 (A): `crear-roles-prod.sh` crea `inv_precios` y el guardián de una imagen anterior ve sobrantes; §10: las 4 migraciones con `lock_timeout`
> v2.11 · 2026-11-21 · 17:48 (-05) · Inversiones · Fábrica Inversiones (frente fondo-carga) · §11: el fondo por la vía B: paso 10 `registrar-fondo` por el sobre (lista blanca), paso 12 los valores de unidad (`fondo:exportar` en el Mac con `umask 077` → `importar-valores-fondo` por el sobre, camino único), formato exacto del CSV, la regla T−2 (solo el valor del día del corte) y el hueco de las unidades del fondo; los pasos de los precios pasan de 10–12 a 11, 13 y 14 (la numeración v2.11 sigue a la v2.10 de main)
> v2.10 · 2026-11-21 · 17:01 (-05) · Inversiones · Fábrica Inversiones (frente precios-rol) · §2: `INV_PRECIOS_DATABASE_URL` opcional, cómo la agrega Jelk sin verla (y sin escribir nada si `openssl` falla), cuándo llegan los permisos y por qué la línea no se quita (restauración); §4: los permisos por columna de `inv_precios`
> v2.9 · 2026-11-21 · 16:03 (-05) · Inversiones · Fábrica Inversiones (frente reglas-exportar-restauracion) · §6: frecuencias de las pruebas de restauración (mensual ligera, trimestral real del caso (A), (B) al cambiar el esquema); §11: `precios:exportar` con los símbolos del portafolio, la Fábrica solo con orden del CEO Inversiones
> v2.8 · 2026-11-21 · 15:46 (-05) · Inversiones · Fábrica Inversiones (frente runbook-restauracion) · §6: la prueba de restauración mensual con el comando que corrió Jelk (identificar la clave con `age-keygen -y`, el prefijo que falta, verificar solo con conteos en `--network none` y `--platform linux/amd64`, carpeta 700 en el home, limpieza) y sus avisos (Terminal de macOS, clave maestra compartida con PI y BI)
> v2.7 · 2026-11-21 · 11:14 (-05) · Inversiones · Fábrica ECC (frente precios-carga) · §11: pasos 10 a 12 (certificación, precios por `precios:exportar` en el Mac y `importar-precios` por el sobre, y la conciliación otra vez); formato exacto del CSV de cierres; `-s`, `.parcial` y `&& mv`, `umask 077`; «Después de la carga» sin el pendiente de precios
> v2.6 · 2026-11-21 · 07:34 (-05) · Inversiones · Fábrica ECC (frente infra-literales) · la carpeta de respaldos en 750 (la copia de IDC depende de eso); montaje del host `nosuid,noexec` revisado por los scripts (por ahora avisa): un bind de Docker no los aplica
> v2.5 · 2026-11-21 · 07:05 (-05) · Inversiones · Fábrica ECC (frente infra-literales) · revisiones de seguridad y de código: SPEC-980 de PI activa (aviso en una línea, el candado común resuelve la exclusión); salida 64 de `inv-cargar`; el sobre en la memoria del host como riesgo residual; cita de Jelk restituida
> v2.5 · 2026-11-21 · 09:28 (-05) · Inversiones · Fábrica ECC (frente app-sin-salida) · la app sin salida a internet: solo redes internal, con la puerta de enlace aislada, detrás de `inv-008-entrada` (relé TCP en node, el único con 127.0.0.1:5008); verificación de no salida con control positivo; reversa con el clon en el sha que corre (cambio de contrato de `verificar_clon`); alcance de «sin salida»; primer despliegue con la entrada (down sin -v para recrear las redes)
> v2.5 · 2026-11-26 · 06:10 (-05) · Inversiones · Fábrica Inversiones (frente alertas-pantalla, PR-C) · el servicio `inv-008-alertas`: marca del intento del cierre en su volumen, plazo, reintento tardío, `SIN_VERIFICAR`, modo `ahora` y la medición del pico
> v2.4 · 2026-11-21 · 06:57 (-05) · Inversiones · Fábrica ECC (frente infra-literales) · revisión contra el código: sin nombres de otros proyectos ni de firewall; privilegios de `inv_app` completos (TOTP y `codigo_recuperacion`); `crear-acceso-inicial.sh` con sus argumentos; salida 1 de `cargar-prod.sh`; `sudo -n` sin elevación propia; `lock_timeout` en 3 de 12 migraciones; respaldo previo antes del `DROP` de la vía (B)
> v2.3 · 2026-11-21 · 06:50 (-05) · Inversiones · Fábrica ECC (frente infra-literales) · sin rutas ni nombres del VPS en el repo público (marcadores; raíz derivada; `inv-008.conf` para la carpeta de respaldos); §11: carga del dueño por la vía B, por stdin y sin copias en el VPS (`armar-sobre.sh`, `cargar-prod.sh`, `inv-cargar`); §12: vía A «NO USAR»
> v2.2 · 2026-11-21 · 04:40 (-05) · Inversiones · Fábrica ECC (frente prod-endurecer) · app y respaldo diario detenidos antes del migrador, con su vuelta atrás; un respaldo a la vez; árbol de root al inicio de todo script con sudo; aviso de `connection_limit`; §8: túnel aplicado y sin el ID en el repo
> v2.1 · 2026-11-21 · 03:27 (-05) · Inversiones · Fábrica ECC (frente base) · §5: el guardián nuevo; §10: migración fallida y P3009 (`migrate resolve` lo decide el CEO)
> v2.0 · 2026-11-21 · 00:40 (-05) · Inversiones · Fábrica ECC (frente producción) · correcciones de la GATE 2 (VPS compartido con PI)
> v1.0 · 2026-11-20 · 23:59 (-05) · Inversiones · Fábrica ECC (frente producción)
