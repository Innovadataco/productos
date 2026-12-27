# Instalar la carga diaria de las series oficiales en el Mac

Guía para el **Líder de Fábrica**, que es quien instala la tarea. **Nadie la ejecuta desde el desarrollo**: ni un frente de Desarrollo Inv ni una prueba; el desarrollo solo entrega los archivos de esta carpeta y de `docs/despliegue/`. Este repo es público: aquí van **marcadores**, nunca valores reales. Los valores reales (destino de `ssh`, raíz de 008 en el VPS, ruta del clon) están en el **ESTADO privado de la gestión**.

**Qué instala:** una tarea de launchd (`com.idc.inv008.series-oficiales`) que cada día a las **10:30** (hora local del Mac, que es la de Colombia) corre `scripts/series-diarias-mac.sh`: baja TPM e IBR_3M_EA de BanRep, comprueba el IPC del DANE y manda cada CSV por la vía B (sobre por `ssh` a `cargar-prod.sh importar-series`). La TRM no pasa por aquí: entra por el servicio de precios.

**Qué autoriza:** la decisión **D-040** de Jelk (2026-12-20): carga automática diaria de las series públicas, **solo `importar-series`**. Decretos, Trii y todo lo demás de la vía B siguen con la autorización directa de Jelk.

Archivos de esta instalación (todos en el repo, con marcadores):

| Archivo | Para qué |
|---|---|
| `scripts/series-diarias-mac.sh` | El script. No instala nada ni toca launchd. |
| `docs/despliegue/series-diarias.conf.example` | Plantilla de la configuración privada (fuera del repo, modo 600). |
| `docs/despliegue/launchd/com.idc.inv008.series-oficiales.plist.example` | Plantilla del plist. |

Marcadores: `__CLON_MAC__` (carpeta del clon dedicado, la que contiene `008-2026-INVERSIONES`), `__HOME__` (carpeta personal), `__DESTINO_SSH__` (`<destino-ssh>`) y `__RAIZ_DEL_VPS__` (`<raíz-del-vps>`).

## Antes de instalar (condiciones)

Estas condiciones se cumplen **antes** de la sección 1. Las pone el **Líder** en el VPS y en el Mac; **esa configuración del VPS NO la hace este PR** (ni el desarrollo): aquí solo queda dicha. No se verificó contra el VPS real (no se tocó).

1. **Quién hace cumplir el alcance.** El alcance de D-040, solo `importar-series`, hoy lo hacen cumplir el script y los textos (su candado estático y las pruebas), no el servidor: `cargar-prod.sh` acepta cualquiera de sus comandos de la vía B.
2. **Clave SSH dedicada para esta tarea.** Antes de instalar la tarea, el Líder pone en el VPS una clave SSH dedicada (sin passphrase y sin agente, distinta de la de la prueba de restauración) con esta línea en `authorized_keys` de root, detrás de `restrict,command=` y seguida de la clave pública dedicada:
   ```text
   restrict,command="/usr/bin/timeout -k 30 <N> <raíz-del-vps>/repo/008-2026-INVERSIONES/scripts/cargar-prod.sh importar-series" <clave pública dedicada>
   ```
   Con `command=` el servidor ejecuta siempre esa línea y descarta lo que el cliente pida; el `timeout` corta la sesión que no termina y deja libres los candados del VPS. Reemplace `<N>` y `<raíz-del-vps>` con los signos `<>` antes de pegar la línea. `<N>` lo fija el Líder midiendo (la carga de series dura más que la de esperados) y lo anota en el ESTADO privado; la cifra no va a este repo. La línea no restringe por dirección de origen, porque la del Mac cambia.
3. **Sin `sudo`, y lo que comparte con la llave de esperados.** Esta llave va en root y no usa `sudo`, así que `INV_VPS_SUDO=no`. Lo demás es igual que en la guía de esperados ([`instalar-esperados-diarios.md`](instalar-esperados-diarios.md), sección «Antes de instalar»), a la que se remite en vez de copiarla:
   - El `-k 30` solo respalda a bash; lo que cierra el contenedor es la trampa de TERM de `docker/migrador/cargar.sh`, que vigila una prueba.
   - El árbol desde `/` hasta `scripts/` es de root, sin escritura de grupo ni otros y sin enlaces simbólicos.
   - Los archivos de `008-2026-INVERSIONES` que root ejecuta o lee son de root y sin escritura de grupo ni otros.
   - `ClientAlive` y el endurecimiento de sshd son de la capa común del Líder y no bloquean esta SPEC.
4. **Por qué.** Con la clave de la prueba de restauración (sin restricción), cualquier proceso del usuario del Mac podría correr otros comandos de la vía B (decretos, Trii…). La clave dedicada con `restrict,command=` lo cierra en el servidor.
5. **En el Mac.** El destino de `ssh` (`INV_SSH_DESTINO`) puede ser un alias de `~/.ssh/config` que fije esa clave dedicada y el usuario de la llave (`User root`, `IdentityFile`, `IdentitiesOnly yes`); es una sugerencia, no está probada aquí.

## 0. Antes de empezar

- Sesión del usuario que corre la tarea, **con la sesión gráfica abierta**: un LaunchAgent vive en `gui/<uid>`, no corre si ese usuario no ha iniciado sesión.
- `node` 22 de Homebrew (`node@22`) instalado.
- La clave SSH hacia el VPS es la **dedicada** de «Antes de instalar (condiciones)»: sin passphrase y sin agente (la tarea corre con `BatchMode`, sin nadie que escriba nada). No se cambia la de la prueba de restauración.
- Con el Mac **dormido** a las 10:30, launchd corre la tarea al despertar (una sola vez); con el Mac **apagado** ese día no corre. No hay recuperación aparte: el script pide siempre los últimos 35 días y reimportar lo mismo no escribe, así que la corrida siguiente completa lo que falte.

## 1. Clon dedicado, fijo en un sha verde de `main`

Un clon **solo para esta tarea** (no el de trabajo): así nadie le cambia la rama debajo.

```sh
CLON=<ruta absoluta del clon dedicado, del ESTADO privado>
git clone <origen del repo, del ESTADO privado> "$CLON"
git -C "$CLON" fetch origin main
git -C "$CLON" checkout --detach <sha verde de main>
cd "$CLON/008-2026-INVERSIONES" && PATH=/opt/homebrew/opt/node@22/bin:$PATH npm ci --ignore-scripts
```

`npm ci --ignore-scripts`: el Mac tiene la clave y `tsx` ejecuta las dependencias a diario, así que no se corren los scripts de ciclo de vida de las dependencias. **No está probado que el proyecto no necesite un postinstall**: después de instalar, `npx --no-install tsx --version` y la prueba en seco `--sin-cargar` (sección 3) lo confirman. Si alguno falla por falta de un paso de instalación, se avisa al CEO de 008; no se quita `--ignore-scripts` por cuenta propia.

Qué comprobar:

- El sha es el de un commit de `main` con **CI verde** (`inv-gate` y `main` en verde), y el clon queda limpio y en ese sha verde de `main`: el script se niega (salida 2) si `git status --porcelain` del clon no sale vacío.
- `git -C "$CLON" status --short` sale vacío y `git -C "$CLON" rev-parse HEAD` es ese sha.
- `PATH=/opt/homebrew/opt/node@22/bin:$PATH node --version` imprime `v22.…`, `npm ci --ignore-scripts` termina sin error y `cd "$CLON/008-2026-INVERSIONES" && PATH=/opt/homebrew/opt/node@22/bin:$PATH npx --no-install tsx --version` imprime una versión.
- Existen `008-2026-INVERSIONES/scripts/series-diarias-mac.sh` y `008-2026-INVERSIONES/scripts/armar-sobre.sh` (este último, ejecutable).

## 2. La configuración privada, con modo 600

```sh
mkdir -p ~/.config/inv-008 ~/.local/state/inv-008-series ~/Library/Logs/inv-008
chmod 700 ~/.config/inv-008 ~/.local/state/inv-008-series ~/Library/Logs/inv-008
cp "$CLON/008-2026-INVERSIONES/docs/despliegue/series-diarias.conf.example" ~/.config/inv-008/series-diarias.conf
chmod 600 ~/.config/inv-008/series-diarias.conf
```

`mkdir -p` y luego `chmod 700`: la carpeta de la configuración (`~/.config/inv-008`), la de estado (`INV_SERIES_ESTADO_DIR`, aquí `~/.local/state/inv-008-series`) y la de logs (`~/Library/Logs/inv-008`). El script se niega (salida 2, sin tocar la red) si la carpeta que contiene la configuración es escribible por grupo u otros o es de otro usuario, y si la carpeta de estado que ya existe no es 700.

Se edita el archivo y se reemplaza cada marcador por el valor del **ESTADO privado** (las rutas del Mac, absolutas o con `~/`; el destino de `ssh`; la raíz de 008 en el VPS). Las seis claves son las únicas permitidas: `INV_SSH_DESTINO`, `INV_RAIZ_VPS`, `INV_CLON_MAC` (obligatorias), `INV_VPS_SUDO` (`si` o `no`, por omisión `no`), `INV_SERIES_ESTADO_DIR` e `INV_SERIES_LOG` (obligatorias). El archivo **no se versiona**, no va al repo ni al chat, y el script se niega si no es modo 600, si es un enlace o si no es del usuario. Si usa `~/` en las rutas, se expande con `HOME`.

## 3. Prueba en seco: `series-diarias-mac.sh --sin-cargar`

```sh
export PATH=/opt/homebrew/opt/node@22/bin:/usr/bin:/bin
INV_SERIES_CONF=~/.config/inv-008/series-diarias.conf /bin/bash "$CLON/008-2026-INVERSIONES/scripts/series-diarias-mac.sh" --sin-cargar; echo "salida $?"
```

Hace todo menos el `ssh` (comprueba además que el clon esté limpio): exporta TPM e IBR_3M_EA de BanRep, comprueba el IPC, **arma** cada sobre en el temporal (que se borra) y sale. No anota series ni la última corrida en el estado. Qué debe verse en el log (`INV_SERIES_LOG`, una línea por evento):

- `inicio: hoy=AAAA-MM-DD sin_cargar=1 clon=<sha corto>` (el HEAD del clon; debe ser el sha verde de `main` que se fijó).
- Por TPM y por IBR_3M_EA: `exportando desde …`, `sobre armado: lineas=… bytes=…` y `--sin-cargar: el sobre no se envía`. Si BanRep está caído verá `FALLO` con su código (ver «Advertencias»).
- El IPC: `IPC al día…`, o `IPC aún no publicado (404)…`, o un sobre armado si ya toca el mes anterior.
- La última línea, `fin: todo bien`, y **salida 0**. Con `fin con novedades: fallos=… avisos=…` la salida es 3: se lee el log antes de seguir.

**No se instala la tarea hasta que la prueba en seco dé salida 0 o un 3 explicado** (BanRep caído es un 3 explicado; una salida 2 es un error de configuración: conf, permisos, clon sucio o node). Si falla por un paso de instalación que `--ignore-scripts` omitió, ver la sección 1.

## 4. Generar el plist en `~/Library/LaunchAgents`

```sh
mkdir -p ~/Library/LaunchAgents ~/Library/Logs/inv-008
chmod 700 ~/Library/Logs/inv-008
sed -e "s|__CLON_MAC__|$CLON|g" -e "s|__HOME__|$HOME|g" "$CLON/008-2026-INVERSIONES/docs/despliegue/launchd/com.idc.inv008.series-oficiales.plist.example" > ~/Library/LaunchAgents/com.idc.inv008.series-oficiales.plist
plutil -lint ~/Library/LaunchAgents/com.idc.inv008.series-oficiales.plist
```

`plutil -lint` debe contestar `OK`. Revisar a ojo que no quede ningún `__…__` sin sustituir (`grep -c '__' ~/Library/LaunchAgents/com.idc.inv008.series-oficiales.plist` da 0). El plist no lleva secretos: solo el `PATH` de node 22 (`/opt/homebrew/opt/node@22/bin:/usr/bin:/bin`) y la ruta de la configuración, y `Umask` 63 (077 en octal) para que los logs de launchd (`.out.log`, `.err.log`) queden en modo 600.

## 5. Instalar y disparar una vez

```sh
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.idc.inv008.series-oficiales.plist
launchctl kickstart gui/$(id -u)/com.idc.inv008.series-oficiales
```

**El `kickstart` es una corrida REAL** (no `--sin-cargar`): manda por `ssh` lo que toque. Está cubierta por D-040 y es segura de repetir (una vigencia igual no escribe). Esperar a que termine y mirar los logs (sección siguiente). El estado de la tarea: `launchctl print gui/$(id -u)/com.idc.inv008.series-oficiales` (campos `state` y `last exit code`). Desde ahí corre sola a las 10:30.

## 6. Dónde mirar

| Qué | Dónde |
|---|---|
| El log del script (el único aviso del mismo día): una línea por evento, hora de Colombia, rotado a 1 MiB con un `.1` | `~/Library/Logs/inv-008/series-diarias.log` (o la ruta de `INV_SERIES_LOG`) |
| Lo que launchd recoge de la salida estándar y de error del script | `~/Library/Logs/inv-008/series-oficiales.out.log` y `~/Library/Logs/inv-008/series-oficiales.err.log` |
| Estado de la última corrida (`ultima_corrida`, última carga por serie) | la carpeta `INV_SERIES_ESTADO_DIR`, archivo `estado` |

El log nunca imprime valores de las series. De la salida remota (ssh y el servidor) registra solo el código (rc), su significado y el número de líneas: son conteos, no copias de lo que contestó el servidor. Lo que cuenta el exportador local (nuestros mensajes con códigos y la URL pública de BanRep) sí se vuelca, acotado. **No hay aviso por Telegram ni otro canal** el mismo día: si nadie mira el log, un fallo se ve cuando el vigía lo detecta (los datos oficiales atrasados 7 días).

**Una corrida colgada (un `ssh` colgado).** La tarea no tiene un plazo global: un `ssh` colgado bloquea las corridas siguientes, porque launchd no lanza otra instancia del mismo label mientras la anterior sigue viva, y solo avisa el vigía a los 7 días. Cómo detectarlo: `launchctl print gui/$(id -u)/com.idc.inv008.series-oficiales` (si `state = running` y el `pid` lleva horas, está colgada; `last exit code` dice cómo terminó la anterior) y el log (la última línea es de ayer, o es `inicio` sin un `fin`). Es una decisión declarada (B-4): no se agrega un plazo global en este PR.

## 7. Tabla de salidas de `series-diarias-mac.sh`

| Salida | Significado | Qué hace el Líder |
|---|---|---|
| 0 | Todo bien (o nada que hacer: IPC al día o aún no publicado). | Nada. |
| 3 | La corrida terminó, pero alguna serie falló, no se pudo cargar o la carga terminó con avisos (`rc=3` de la carga: «revisar si entró todo»; esa serie **no se anota** y se reintenta mañana, que es seguro porque una vigencia igual no escribe). Cada serie es independiente: las demás siguen. | Leer el log; si se repite varios días, avisar al CEO de 008. |
| 2 | Uso o configuración (sin tocar la red): conf ausente, con permisos abiertos o en una carpeta escribible por otros, clave repetida o desconocida, clon sin `armar-sobre.sh` o sucio, node que no es v22. | Corregir la configuración, el clon o el plist. |
| 75 | Otra corrida está viva (candado reciente con su pid). No hace nada. | Nada; si persiste, ver si hay un proceso colgado (un candado de más de 6 horas se toma solo). |

## 8. Actualizar el clon a otro sha

Se hace con un sha verde de `main` y **sin corrida en curso** (la salida 75 y el log lo dicen):

```sh
git -C "$CLON" fetch origin main
git -C "$CLON" checkout --detach <otro sha verde de main>
cd "$CLON/008-2026-INVERSIONES" && PATH=/opt/homebrew/opt/node@22/bin:$PATH npm ci --ignore-scripts
```

Después, repetir `npx --no-install tsx --version` y la prueba en seco del punto 3 (el clon debe quedar limpio y en el sha elegido). El plist y la configuración no cambian al actualizar el clon (apuntan a la carpeta, no a un sha); solo se regenera el plist si cambia la plantilla.

## 9. Desinstalar

```sh
launchctl bootout gui/$(id -u)/com.idc.inv008.series-oficiales
rm ~/Library/LaunchAgents/com.idc.inv008.series-oficiales.plist
```

Lo demás (clon, `~/.config/inv-008/series-diarias.conf`, la carpeta de estado y los logs) queda y se borra a mano si se quiere. Sin la tarea, las series vuelven a cargarse a mano por la vía B (`produccion.md` §11, paso 16).

## Advertencias

- **BanRep atrasado más del umbral:** si la serie de BanRep viene atrasada más del umbral del exportador (o con huecos mayores), el exportador sale 3 y no se carga aunque el CSV sea útil; queda como FALLO en el log (`rc=3` del exportador) y la corrida sale 3.
- **BanRep se consulta todos los días** aunque la serie esté al día, y sin enfriamiento tras un 403 o 429: un solo pedido por serie y por día, sin reintentos. Es una decisión declarada (B-9), no una omisión.
- **BanRep caído hoy (`BANREP_TIPO`):** el sitio contesta con un tipo de contenido que no es el XML del SDMX. El script lo registra con su código y la URL pública, la corrida sale 3 y **no insiste**: sin reintentos, sin cookies, sin cambiar de agente de usuario y sin `--archivo` automático. Las demás series siguen. No se «arregla» con un truco desde esta tarea; si BanRep sigue cerrado, el dueño procede a mano como dice `produccion.md` §11.
- **BanRep fuera de servicio (`BANREP_MANTENIMIENTO`, INV-SPEC-25):** BanRep responde una página de sitio fuera de servicio, con estado 200 y sin tipo de contenido. La causa más probable es que la dirección sea la del SDMX viejo (`nsi-jax-ws`), retirado, que responde esa página. El exportador no imprime la URL; la corrida registra el código y la causa, sale 3 y no insiste. La fuente vigente es la de SUAMECA (`https://totoro.banrep.gov.co/sdmx/rest/data/BANREP.CIE,<dataflow>/all/ALL/?startPeriod=<año>`, con `DF_TPM` y `DF_IBR`). Si la dirección es otra y el mensaje persiste, avisar al Líder de Fábrica.
- **Cerebro (009):** la etiqueta `com.idc.inv008.series-oficiales` coincide con el filtro de Cerebro, que omite lo que contiene `008|inv|inversion`. **Es lo esperado:** esta tarea no aparece en el monitor de Cerebro y 009 no se toca.
- **La clave SSH** es la dedicada de «Antes de instalar (condiciones)»: sin passphrase y sin agente, con `restrict,command=` en el VPS. Quien tenga acceso a la sesión del usuario del Mac puede usarla, pero el servidor solo le deja correr `importar-series`. No se copia, no se comparte y no se usa para otra cosa; la clave de la prueba de restauración no se usa aquí.
- **Alcance:** la decisión que lo autoriza es **D-040** y cubre solo `importar-series`. Hoy lo hacen cumplir el script y los textos (su candado estático rechaza cualquier otro comando de carga, `launchctl` dentro del script, `source`, `eval` y secretos), no el servidor, hasta que el Líder ponga la clave dedicada; los comandos `launchctl` viven solo en esta guía.
- **IPC, 404:** un 404 del DANE es informativo siempre («aún no publicado», sin alerta, se vuelve a mirar mañana). Si persiste pasado el día 20 del mes, se revisa el nombre del anexo (la abreviatura del mes) antes de culpar al DANE; la decisión de escalada es del Líder.
- **IPC de diciembre:** el nombre del anexo del DANE para diciembre (`dic`) **no está verificado**; ene a nov de 2026 sí. Si aparece un 404 persistente en enero para el mes de diciembre, se revisa la abreviatura antes de culpar al DANE.

---
> v1.5 · 2026-12-27 · 08:52 (-05) · Inversiones · Desarrollo Inv (`work/inv-banrep-sdmx-nuevo`) · INV-SPEC-25, parte D: `BANREP_MANTENIMIENTO` sin afirmar que no haya desafío (causa más probable, URL nueva y «si la dirección es otra y el mensaje persiste, avisar al Líder de Fábrica»)
> v1.4 · 2026-12-27 · 08:41 (-05) · Inversiones · Desarrollo Inv (`work/inv-banrep-sdmx-nuevo`) · INV-SPEC-25: `BANREP_MANTENIMIENTO` (página de sitio fuera de servicio) en las advertencias, con la URL nueva del SDMX de SUAMECA
> v1.3 · 2026-12-23 · 00:31 (-05) · Inversiones · Desarrollo Inv (`work/inv-series-timeout`) · INV-SPEC-24 (alcance ampliado por Fábrica Inv): el destino de ssh de la llave de root lleva `User root` en el alias; la plantilla de configuración ya no dice que la clave es la de la prueba de restauración
> v1.2 · 2026-12-23 · 00:08 (-05) · Inversiones · Desarrollo Inv (`work/inv-series-timeout`) · INV-SPEC-24: la línea de `authorized_keys` de la llave de las series lleva `/usr/bin/timeout -k 30 <N>` (marcador, sin cifra), va en root, sin `sudo` ni sudoers; lo común remite a la guía de esperados
> v1.1 · 2026-12-21 · 00:43 (-05) · Inversiones · Desarrollo Inv (`work/inv-series-mac`) · revisión del PR 2 (code-reviewer y security-reviewer): condiciones antes de instalar (clave SSH dedicada con `restrict,command`, sudoers exacto), `npm ci --ignore-scripts`, carpetas 700, PATH reducido a node 22, `/usr/bin` y `/bin` y `Umask` 63, rc=3 = «revisar si entró todo» (no se anota), el log solo trae rc y conteos de la salida remota, corrida colgada, BanRep sin enfriamiento, 404 del IPC pasado el día 20
> v1.0 · 2026-12-21 · 00:25 (-05) · Inversiones · Desarrollo Inv (`work/inv-series-mac`) · guía de instalación de la tarea diaria de series (D-040): clon fijo, configuración 600, prueba en seco, plist, launchctl, salidas y advertencias
