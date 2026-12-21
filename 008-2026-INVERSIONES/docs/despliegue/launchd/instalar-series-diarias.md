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

## 0. Antes de empezar

- Sesión del usuario que corre la tarea, **con la sesión gráfica abierta**: un LaunchAgent vive en `gui/<uid>`, no corre si ese usuario no ha iniciado sesión.
- `node` 22 de Homebrew (`node@22`) instalado.
- La clave SSH hacia el VPS es **la que ya usa la prueba de restauración**: sin passphrase y sin agente (la tarea corre con `BatchMode`, sin nadie que escriba nada). No se crea otra clave ni se cambia la existente.
- Con el Mac **dormido** a las 10:30, launchd corre la tarea al despertar (una sola vez); con el Mac **apagado** ese día no corre. No hay recuperación aparte: el script pide siempre los últimos 35 días y reimportar lo mismo no escribe, así que la corrida siguiente completa lo que falte.

## 1. Clon dedicado, fijo en un sha verde de `main`

Un clon **solo para esta tarea** (no el de trabajo): así nadie le cambia la rama debajo.

```sh
CLON=<ruta absoluta del clon dedicado, del ESTADO privado>
git clone <origen del repo, del ESTADO privado> "$CLON"
git -C "$CLON" fetch origin main
git -C "$CLON" checkout --detach <sha verde de main>
cd "$CLON/008-2026-INVERSIONES" && PATH=/opt/homebrew/opt/node@22/bin:$PATH npm ci
```

Qué comprobar:

- El sha es el de un commit de `main` con **CI verde** (`inv-gate` y `main` en verde).
- `git -C "$CLON" status --short` sale vacío y `git -C "$CLON" rev-parse HEAD` es ese sha.
- `PATH=/opt/homebrew/opt/node@22/bin:$PATH node --version` imprime `v22.…` y `npm ci` termina sin error.
- Existen `008-2026-INVERSIONES/scripts/series-diarias-mac.sh` y `008-2026-INVERSIONES/scripts/armar-sobre.sh` (este último, ejecutable).

## 2. La configuración privada, con modo 600

```sh
mkdir -p ~/.config/inv-008
cp "$CLON/008-2026-INVERSIONES/docs/despliegue/series-diarias.conf.example" ~/.config/inv-008/series-diarias.conf
chmod 600 ~/.config/inv-008/series-diarias.conf
```

Se edita el archivo y se reemplaza cada marcador por el valor del **ESTADO privado** (las rutas del Mac, absolutas o con `~/`; el destino de `ssh`; la raíz de 008 en el VPS). Las seis claves son las únicas permitidas: `INV_SSH_DESTINO`, `INV_RAIZ_VPS`, `INV_CLON_MAC` (obligatorias), `INV_VPS_SUDO` (`si` o `no`, por omisión `no`), `INV_SERIES_ESTADO_DIR` e `INV_SERIES_LOG` (obligatorias). El archivo **no se versiona**, no va al repo ni al chat, y el script se niega si no es modo 600, si es un enlace o si no es del usuario.

## 3. Prueba en seco: `series-diarias-mac.sh --sin-cargar`

```sh
export PATH=/opt/homebrew/opt/node@22/bin:/usr/bin:/bin:/usr/sbin:/sbin
INV_SERIES_CONF=~/.config/inv-008/series-diarias.conf /bin/bash "$CLON/008-2026-INVERSIONES/scripts/series-diarias-mac.sh" --sin-cargar; echo "salida $?"
```

Hace todo menos el `ssh`: exporta TPM e IBR_3M_EA de BanRep, comprueba el IPC, **arma** cada sobre en el temporal (que se borra) y sale. No anota series ni la última corrida en el estado. Qué debe verse en el log (`INV_SERIES_LOG`, una línea por evento):

- `inicio: hoy=AAAA-MM-DD sin_cargar=1`.
- Por TPM y por IBR_3M_EA: `exportando desde …`, `sobre armado: lineas=… bytes=…` y `--sin-cargar: el sobre no se envía`. Si BanRep está caído verá `FALLO` con su código (ver «Advertencias»).
- El IPC: `IPC al día…`, o `IPC aún no publicado (404)…`, o un sobre armado si ya toca el mes anterior.
- La última línea, `fin: todo bien`, y **salida 0**. Con `fin con novedades: fallos=… avisos=…` la salida es 3: se lee el log antes de seguir.

**No se instala la tarea hasta que la prueba en seco dé salida 0 o un 3 explicado** (BanRep caído es un 3 explicado; una salida 2 es un error de configuración).

## 4. Generar el plist en `~/Library/LaunchAgents`

```sh
mkdir -p ~/Library/LaunchAgents ~/Library/Logs/inv-008
sed -e "s|__CLON_MAC__|$CLON|g" -e "s|__HOME__|$HOME|g" "$CLON/008-2026-INVERSIONES/docs/despliegue/launchd/com.idc.inv008.series-oficiales.plist.example" > ~/Library/LaunchAgents/com.idc.inv008.series-oficiales.plist
plutil -lint ~/Library/LaunchAgents/com.idc.inv008.series-oficiales.plist
```

`plutil -lint` debe contestar `OK`. Revisar a ojo que no quede ningún `__…__` sin sustituir (`grep -c '__' ~/Library/LaunchAgents/com.idc.inv008.series-oficiales.plist` da 0). El plist no lleva secretos: solo el `PATH` de node 22 y la ruta de la configuración.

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

El log nunca imprime valores de las series: solo series, conteos, códigos de salida y fechas. **No hay aviso por Telegram ni otro canal** el mismo día: si nadie mira el log, un fallo se ve cuando el vigía lo detecta (los datos oficiales atrasados 7 días).

## 7. Tabla de salidas de `series-diarias-mac.sh`

| Salida | Significado | Qué hace el Líder |
|---|---|---|
| 0 | Todo bien (o nada que hacer: IPC al día o aún no publicado). | Nada. |
| 3 | La corrida terminó, pero alguna serie falló, no se pudo cargar o cargó con avisos (`rc=3` de la carga). Cada serie es independiente: las demás siguen. | Leer el log; si se repite varios días, avisar al CEO de 008. |
| 2 | Uso o configuración (sin tocar la red): conf ausente, con permisos abiertos, clave repetida o desconocida, clon sin `armar-sobre.sh`, node que no es v22. | Corregir la configuración o el plist. |
| 75 | Otra corrida está viva (candado reciente con su pid). No hace nada. | Nada; si persiste, ver si hay un proceso colgado (un candado de más de 6 horas se toma solo). |

## 8. Actualizar el clon a otro sha

Se hace con un sha verde de `main` y **sin corrida en curso** (la salida 75 y el log lo dicen):

```sh
git -C "$CLON" fetch origin main
git -C "$CLON" checkout --detach <otro sha verde de main>
cd "$CLON/008-2026-INVERSIONES" && PATH=/opt/homebrew/opt/node@22/bin:$PATH npm ci
```

Después, repetir la prueba en seco del punto 3. El plist y la configuración no cambian al actualizar el clon (apuntan a la carpeta, no a un sha); solo se regenera el plist si cambia la plantilla.

## 9. Desinstalar

```sh
launchctl bootout gui/$(id -u)/com.idc.inv008.series-oficiales
rm ~/Library/LaunchAgents/com.idc.inv008.series-oficiales.plist
```

Lo demás (clon, `~/.config/inv-008/series-diarias.conf`, la carpeta de estado y los logs) queda y se borra a mano si se quiere. Sin la tarea, las series vuelven a cargarse a mano por la vía B (`produccion.md` §11, paso 16).

## Advertencias

- **BanRep caído hoy (`BANREP_TIPO`):** el sitio contesta con un tipo de contenido que no es el XML del SDMX. El script lo registra con su código y la URL pública, la corrida sale 3 y **no insiste**: sin reintentos, sin cookies, sin cambiar de agente de usuario y sin `--archivo` automático. Las demás series siguen. No se «arregla» con un truco desde esta tarea; si BanRep sigue cerrado, el dueño procede a mano como dice `produccion.md` §11.
- **Cerebro (009):** la etiqueta `com.idc.inv008.series-oficiales` coincide con el filtro de Cerebro, que omite lo que contiene `008|inv|inversion`. **Es lo esperado:** esta tarea no aparece en el monitor de Cerebro y 009 no se toca.
- **La clave SSH** es la de la prueba de restauración: sin passphrase y sin agente. Quien tenga acceso a la sesión del usuario del Mac puede usarla. No se copia, no se comparte y no se usa para otra cosa.
- **Alcance:** la decisión que lo autoriza es **D-040** y cubre solo `importar-series`. El script lo hace cumplir (su candado estático rechaza cualquier otro comando de carga, `launchctl` dentro del script, `source`, `eval` y secretos); los comandos `launchctl` viven solo en esta guía.
- **IPC de diciembre:** el nombre del anexo del DANE para diciembre (`dic`) **no está verificado**; ene a nov de 2026 sí. Si aparece un 404 persistente en enero para el mes de diciembre, se revisa la abreviatura antes de culpar al DANE.

---
> v1.0 · 2026-12-21 · 00:25 (-05) · Inversiones · Desarrollo Inv (`work/inv-series-mac`) · guía de instalación de la tarea diaria de series (D-040): clon fijo, configuración 600, prueba en seco, plist, launchctl, salidas y advertencias
