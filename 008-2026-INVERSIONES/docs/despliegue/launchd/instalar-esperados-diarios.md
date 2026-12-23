# Instalar el puente diario de recalcular-esperados en el Mac

Guía para el **Líder de Fábrica**, que es quien instala la tarea. **Nadie la ejecuta desde el desarrollo**. Este repo es público: aquí van **marcadores**, nunca valores reales. Los valores reales (destino de `ssh`, raíz de 008 en el VPS, ruta del clon, correo) están en el **ESTADO privado de la gestión**.

**Qué autoriza:** la decisión **D-043** de Jelk, dada el 22-12-2026 a las 18:46 COT. Es la segunda excepción a «quién carga», junto a **D-040** (series): solo `recalcular-esperados`.

**Qué hace:** cada día a las **19:45** (hora de Colombia) `scripts/esperados-diarios-mac.sh` hace el seco primero y, solo si el seco limpio trae cambios, aplica y verifica con otro seco.

Archivos de esta instalación (todos en el repo, con marcadores):

| Archivo | Para qué |
|---|---|
| `scripts/esperados-diarios-mac.sh` | El script. No instala nada ni toca launchd. |
| `docs/despliegue/esperados-diarios.conf.example` | Plantilla de la configuración privada (fuera del repo, modo 600). |
| `docs/despliegue/launchd/com.idc.inv008.esperados-diarios.plist.example` | Plantilla del plist. |

Marcadores: `__CLON_MAC__` (carpeta del clon dedicado, la que contiene `008-2026-INVERSIONES`), `__HOME__` (carpeta personal), `__DESTINO_SSH__` (`<destino-ssh>`), `__RAIZ_DEL_VPS__` (`<raíz-del-vps>`) y `__CORREO_DEL_DUENO__` (el correo del dueño).

## Antes de instalar (condiciones)

Estas condiciones se cumplen **antes** de la sección 1. Las pone el **Líder** en el VPS y en el Mac; **esa configuración del VPS NO la hace este PR** (ni el desarrollo): aquí solo queda dicha.

La llave de las series (`importar-series`) NO se toca. Esta es una llave nueva, dedicada solo para ese comando.

1. **Se crea una clave SSH dedicada a esperados**, sin passphrase y sin agente. Se agrega en `authorized_keys` del usuario de destino, con la forma de la línea siguiente (la clave pública dedicada va al final).
   
   La línea NO lleva `from=`: la IP del Mac es dinámica.
   ```text
   restrict,command="<raíz-del-vps>/repo/008-2026-INVERSIONES/scripts/cargar-prod.sh recalcular-esperados" <clave pública dedicada a esperados>
   ```
   Con `INV_VPS_SUDO=si`, la línea lleva `sudo -n` delante del comando:
   ```text
   restrict,command="sudo -n <raíz-del-vps>/repo/008-2026-INVERSIONES/scripts/cargar-prod.sh recalcular-esperados" <clave pública dedicada a esperados>
   ```
2. **Sudoers, si hace falta `sudo`.** Una línea de sudoers `NOPASSWD` exacta solo para ese comando y ese argumento, sin comodines ni otros comandos:
   ```text
   <usuario-destino> ALL=(root) NOPASSWD: <raíz-del-vps>/repo/008-2026-INVERSIONES/scripts/cargar-prod.sh recalcular-esperados
   ```
3. **Alias en `~/.ssh/config`**, distinto del de las series. Fija la clave dedicada:
   ```text
   Host <alias-esperados>
     IdentityFile <ruta de la clave dedicada>
     IdentitiesOnly yes
   ```
4. **Por qué.** Con una llave sin restricción, cualquier proceso del usuario del Mac podría correr otros comandos de carga. Con `restrict,command=` el servidor solo ejecuta `recalcular-esperados`, y con `INV_VPS_SUDO=si` solo con `sudo -n` para ese mismo comando.

## 1. Clon dedicado, fijo en un sha verde de `main`

Un clon **solo para esta tarea** (no el de trabajo): así nadie le cambia la rama debajo.

```sh
CLON=<ruta absoluta del clon dedicado, del ESTADO privado>
git clone <origen del repo, del ESTADO privado> "$CLON"
git -C "$CLON" fetch origin main
git -C "$CLON" checkout --detach <sha verde de main>
```

Qué comprobar:

- El sha es el de un commit de `main` con **CI verde** (`inv-gate` y `main` en verde).
- `git -C "$CLON" status --short` sale vacío y `git -C "$CLON" rev-parse HEAD` es ese sha. El script se niega (salida 2) si el clon no está limpio.
- Existen `008-2026-INVERSIONES/scripts/esperados-diarios-mac.sh`, `008-2026-INVERSIONES/scripts/armar-sobre.sh` (ejecutable) y `008-2026-INVERSIONES/scripts/produccion-comun.sh`.

No hace falta node ni `npm ci`: el script y `armar-sobre.sh` son bash y no usan node. Por eso el `PATH` del plist solo trae `/usr/bin` y `/bin`.

## 2. La configuración privada, con modo 600

```sh
mkdir -p ~/.config/inv-008 ~/.local/state/inv-008-esperados ~/Library/Logs/inv-008
chmod 700 ~/.config/inv-008 ~/.local/state/inv-008-esperados ~/Library/Logs/inv-008
cp "$CLON/008-2026-INVERSIONES/docs/despliegue/esperados-diarios.conf.example" ~/.config/inv-008/esperados-diarios.conf
chmod 600 ~/.config/inv-008/esperados-diarios.conf
```

El script se niega (salida 2, sin tocar la red) si la configuración no es modo 600, si es un enlace o si no es del usuario que corre la tarea, y si la carpeta de la configuración es escribible por grupo u otros.

Se edita el archivo y se reemplaza cada marcador por el valor del **ESTADO privado**: `__DESTINO_SSH__` por `<destino-ssh>`, `/__RAIZ_DEL_VPS__` por `<raíz-del-vps>`, `__CORREO_DEL_DUENO__` por el correo del dueño, `__CLON_MAC__` por la carpeta del clon y `__HOME__` por la carpeta personal. Las rutas del Mac pueden ir con `~/`.

Las claves obligatorias son `INV_SSH_DESTINO`, `INV_RAIZ_VPS`, `INV_CLON_MAC`, `INV_ESPERADOS_EMAIL`, `INV_ESPERADOS_ESTADO_DIR` e `INV_ESPERADOS_LOG`. `INV_VPS_SUDO` (`si` o `no`, por omisión `no`) es opcional, y los topes (`INV_ESPERADOS_TOPE_NUEVOS`, `INV_ESPERADOS_TOPE_VERSIONES`, `INV_ESPERADOS_TOPE_PROVISIONALES`) son opcionales, enteros de 0 a 200. Los topes del ejemplo (3 / 20 / 20) son ficticios; los reales los fija el Líder en privado. El archivo no se versiona ni va al chat.

## 3. Prueba en seco

La prueba en seco es `esperados-diarios-mac.sh --solo-seco`. Nunca aplica. Es la primera ejecución y se hace a mano, antes de instalar la tarea.

```sh
INV_ESPERADOS_CONF=~/.config/inv-008/esperados-diarios.conf /bin/bash "$CLON/008-2026-INVERSIONES/scripts/esperados-diarios-mac.sh" --solo-seco; echo "salida $?"
```

En el log (`INV_ESPERADOS_LOG`, una línea por evento) debe verse:

- `inicio: solo_seco=1 clon=<sha corto>`, con el sha verde que se fijó.
- `seco: nuevos=… versiones=… …` con los conteos del seco.
- `sin cambios: no se aplica` si el seco no trae cambios, o `solo-seco: no se aplica` si los trae.
- Como última línea, `fin: todo bien`, y **salida 0**.

Si aparece `fin con novedades`, la salida es 3: se lee el log antes de seguir. Si la salida es 2, es una configuración o un clon incorrectos (sección 1 o 2). **No se instala la tarea hasta que la prueba en seco dé salida 0.**

## 4. Plist en `~/Library/LaunchAgents`

```sh
mkdir -p ~/Library/LaunchAgents ~/Library/Logs/inv-008
sed -e "s|__CLON_MAC__|$CLON|g" -e "s|__HOME__|$HOME|g" "$CLON/008-2026-INVERSIONES/docs/despliegue/launchd/com.idc.inv008.esperados-diarios.plist.example" > ~/Library/LaunchAgents/com.idc.inv008.esperados-diarios.plist
plutil -lint ~/Library/LaunchAgents/com.idc.inv008.esperados-diarios.plist
```

`plutil -lint` debe contestar `OK`. Revisar que no quede ningún marcador sin sustituir: `grep -c '__' ~/Library/LaunchAgents/com.idc.inv008.esperados-diarios.plist` debe dar 0. El plist no lleva secretos: solo el `PATH` (`/usr/bin:/bin`), la ruta de la configuración y `Umask` 63 (077 en octal), para que los logs de launchd (`.out.log` y `.err.log`) queden en modo 600.

## 5. Instalar y disparar una vez

Solo después de la prueba en seco de la sección 3 con salida 0:

```sh
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.idc.inv008.esperados-diarios.plist
launchctl kickstart gui/$(id -u)/com.idc.inv008.esperados-diarios
```

El `kickstart` es una corrida REAL: aplica si el seco es limpio y trae cambios. Espere a que termine y mire los logs (sección 6). Desde ahí la tarea corre sola cada día a las 19:45. Para desinstalar: `launchctl bootout gui/$(id -u)/com.idc.inv008.esperados-diarios` y luego borrar el plist.

## 6. Dónde mirar

| Qué | Dónde |
|---|---|
| El log del script: una línea por evento, hora de Colombia, rotado a 1 MiB con un `.1` | `~/Library/Logs/inv-008/esperados-diarios.log` (o la ruta de `INV_ESPERADOS_LOG`) |
| Lo que launchd recoge de la salida estándar y de error | `~/Library/Logs/inv-008/esperados-diarios.out.log` y `~/Library/Logs/inv-008/esperados-diarios.err.log` |
| Estado de la última corrida: `ultima_corrida` y `ultimo_resultado` (APLICADO, SIN_CAMBIOS, NO_APLICADO o FALLO) | la carpeta `INV_ESPERADOS_ESTADO_DIR` |

El log solo trae conteos y el código de salida: nunca el correo, el destino, la raíz del VPS ni el contenido de lo que contestó el servidor. No hay aviso por otro canal el mismo día: si nadie mira el log, un fallo se ve al revisarlo.

**Una corrida colgada.** La tarea no tiene un plazo global: un `ssh` colgado bloquea las corridas siguientes, porque launchd no lanza otra instancia del mismo label mientras la anterior sigue viva. Cómo detectarlo: `launchctl print gui/$(id -u)/com.idc.inv008.esperados-diarios` (campos `state` y `pid`; si `state` es `running` y el `pid` lleva horas, está colgada) y el log (la última línea es de ayer, o es `inicio` sin un `fin`). Es igual que en las series: no se agrega un plazo global en este PR.

## 7. Por qué 19:45

Todos los días a las 19:45, hora local del Mac (la de Colombia). Queda fuera de la ventana de Líder (lun–vie 17:55–18:45), después de las series de las 10:30 y de la TRM del día (entra por el servicio de precios a las 18:00), y después del resumen de IA de las 19:00, que carga el modelo en el VPS.

## 8. Tabla de salidas

| Salida | Significado |
|---|---|
| 0 | Aplicado y verificado, sin cambios, o `--solo-seco` limpio. |
| 3 | Novedad: seco fuera de lo esperado, ssh o remoto fallan, salida inesperada, aplicar distinto de lo que vio el seco o verificación no idempotente. Se lee el log. |
| 2 | Uso o configuración (sin red): configuración ausente o con permisos abiertos, clave repetida o desconocida, clon sucio o sin `armar-sobre.sh`. |
| 75 | Otra corrida está viva. No hace nada; si persiste, ver si hay un proceso colgado. |

## 9. Actualizar el clon a otro sha

Se hace con un sha verde de `main` y **sin corrida en curso** (la salida 75 y el log lo dicen):

```sh
git -C "$CLON" fetch origin main
git -C "$CLON" checkout --detach <otro sha verde de main>
git -C "$CLON" status --short
```

Después, repetir la prueba en seco de la sección 3. El plist y la configuración no cambian al actualizar el clon, porque apuntan a la carpeta y no a un sha.

---
> v1.0 · 2026-12-22 · 20:48 (-05) · Inversiones · Desarrollo Inv (`work/inv-SPEC-23-puente-esperados`) · guía de instalación del puente diario de recalcular-esperados (D-043): condiciones antes de instalar, clon fijo, configuración 600, prueba en seco, plist, launchctl y salidas
