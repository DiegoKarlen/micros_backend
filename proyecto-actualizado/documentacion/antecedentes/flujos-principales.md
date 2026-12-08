# Flujos principales · App de micros escolares (versión nueva)

30 de noviembre de 2026 · Complementa al [listado de funcionalidades](listado-funcionalidades.md). El listado dice **qué** tiene la app; este documento dice **cómo la usa cada persona**, paso a paso.

Cada flujo cuenta qué hace la persona y qué ve en la pantalla, en el orden en que pasa. Al final de cada uno están los módulos del listado que lo cubren. Todos los flujos siguen los principios de uso del módulo 0: botones grandes, una acción principal por pantalla y nada que obligue a leer un manual.

Hay tres personas:

- **Conductor**: tiene la camioneta, arma sus recorridos, lleva a los chicos y le paga la membresía al sistema. Si tiene choferes empleados, él es "la empresa" y los choferes solo hacen el viaje.
- **Padre**: cualquier familiar del chico que usa la app (mamá, papá, abuela). Sigue el viaje y le paga la mensualidad al conductor, por fuera de la app.
- **Administrador del sistema**: nosotros.

---

## Un día típico, de un vistazo

Una ida con dos escuelas: Tomás va a la Escuela A y Sofía a la Escuela B. Los domicilios ya los cargaron sus familias.

| Momento | El conductor | El padre de Tomás |
|---|---|---|
| 7:00 · Sale | Abre la app, toca **Iniciar viaje** en "Escuelas · Ida". | Recibe "Salió el micro de Tomás". En "Mis hijos" aparece la tarjeta **Viaje en curso**. |
| 7:10 · Se acerca a la casa de Tomás | Ve en grande la próxima parada: "Tomás · Casa de mamá". | Recibe "Está llegando, en unos 5 minutos". Ve el micro en el mapa y la cuenta regresiva. |
| 7:15 · En la puerta | Toca **Subió** (botón grande). El celular vibra y Tomás se pone en verde. La pantalla pasa a la próxima parada. | Recibe "Tomás subió". La línea de tiempo marca "Subió 7:15". |
| 7:20 · Casa de Sofía | Toca **Subió** para Sofía. | Ve que el micro pasó por "1 parada más", sin saber de quién es. |
| 7:35 · Escuela A | Toca **Llegué a Escuela A**. Tomás queda como "bajó en la escuela". | Recibe "Tomás llegó a Escuela A". **Deja de ver el micro.** |
| 7:45 · Escuela B | Toca **Llegué a Escuela B**. | (Ya no ve nada.) El padre de Sofía recibe "Sofía llegó a Escuela B". |
| 7:46 · Fin | Toca **Terminar viaje** y confirma. El GPS se apaga. | |

---

## Conductor

### C1. Primer ingreso: de bajarse la app a tener su primer recorrido

**Objetivo:** que alguien que nunca vio la app termine con un recorrido armado y las familias invitadas, sin ayuda.

1. Baja la app del Play Store o el App Store.
2. **Crear cuenta** (pantalla de bienvenida con dos botones grandes: "Soy conductor" y "Me invitaron"). Toca "Soy conductor" y carga nombre, celular, email y contraseña. *(Registro propio: a confirmar, pregunta 8 del listado.)*
3. Acepta los términos y ve, en una pantalla, cuánto cuesta la membresía según la cantidad de chicos *(y los días de prueba, si se decide)*.
4. La app le muestra una sola acción: **Armá tu primer recorrido**. Sigue el flujo C3, que incluye sumar a los chicos (C2).
5. Al terminar está en la pantalla **Hoy**, con su recorrido listo para el próximo día que corresponda.

**Módulos:** 0, 1, 3, 4.1, 13.

### C2. Sumar a los chicos e invitar a las familias

**Objetivo:** que el conductor cargue lo mínimo. Los domicilios los carga cada familia (decidido el 30/11).

1. En **Chicos**, toca **Sumar un chico** (botón grande). Carga:
   - Nombre.
   - **¿A qué escuela va?** La elige de sus escuelas o busca una nueva.
   - **¿Viaja ida y vuelta, solo ida o solo vuelta?** Por defecto, ida y vuelta.
   - Nombre y celular de la mamá o el papá.
2. Toca **Mandar por WhatsApp**: a la familia le llega el link (los hermanos comparten uno). Sigue el flujo P1.
3. El chico aparece en la lista como **Esperando a la familia**, con un botón para reenviar el link.
4. Cuando la familia carga los domicilios, al conductor le llega "La familia de Tomás cargó sus domicilios" y el chico pasa a **Listo para asignar**.
5. **Si la familia no responde:** en la ficha del chico toca **Cargar el domicilio yo** y lo carga él (buscando la dirección, en el mapa o con "Estoy en la puerta de la casa"). Nunca queda trabado esperando.
6. **Si la familia cambia un domicilio** con el chico ya en un recorrido, al conductor le llega "La mamá de Tomás cambió su domicilio" con **Aceptar** o **Hablar con la familia**. La parada no se mueve hasta que acepta.

**Módulos:** 0, 5, 9.

### C3. Armar un recorrido

**Objetivo:** un camino único, paso a paso, con el mapa armándose a medida que avanza. Se ve en qué paso está y puede volver atrás sin perder nada. Si se va a mitad, queda como borrador.

1. **¿A qué escuelas vas?** Escribe el nombre y elige de la lista (o toca el mapa). Puede sumar varias. Para cada una: hora de entrada y de salida.
2. **¿A qué chicos llevás?** Ve sus chicos **Listos para asignar** de esas escuelas y los tilda. Cada uno entra solo en la parada de su domicilio, según el día (el plan semanal lo cargó la familia). Si dos chicos viven en el mismo lugar, comparten parada. Los que están **Esperando a la familia** aparecen aparte: puede reenviarles el link o cargar el domicilio él. También puede tocar **Sumar un chico** sin salir del flujo (C2).
3. **¿Qué días y a qué hora salís?** Por defecto, lunes a viernes. La app propone la hora de salida según la entrada a la primera escuela.
4. **¿En qué camioneta?** Patente y cantidad de lugares. Si hay más chicos que lugares, aviso claro en rojo. **¿Quién maneja?** "Yo" por defecto; o un chofer (se invita con nombre y celular).
5. **Revisá el recorrido.** Mapa con la ida y la vuelta, paradas numeradas, escuelas y hora estimada en cada parada. Puede cambiar el orden con flechas o arrastrando. Botón grande **Confirmar**.

**Para editar después** (sumar un chico, cambiar un horario, agregar una escuela) usa los mismos pasos, entrando por el recorrido. Cuando un chico que estaba esperando pasa a listo, la app le ofrece sumarlo al recorrido.

**Primer recorrido de un conductor nuevo:** puede arrancar por C3 directamente. Sumar chicos (C2) está dentro del paso 2, así que en una sola pasada carga los chicos, manda los links y deja el recorrido armado con los que ya estén listos.

**Módulos:** 0, 3, 4.1, 4.2, 4.3, 5.

### C4. Salir a hacer la ida

**Objetivo:** que pueda hacer todo con el pulgar, con el celular en el soporte, sin leer.

1. Abre la app. En **Hoy** ve los recorridos del día. Toca **Iniciar viaje** (botón grande).
2. **Solo la primera vez:** una pantalla explica por qué se necesita la ubicación todo el tiempo y le pide el permiso. Si lo niega, la app le dice exactamente qué tocar para darlo.
3. El viaje arranca:
   - Aparece el aviso fijo "Viaje en curso" y el GPS empieza a mandar la ubicación cada 5 segundos, aun con la pantalla apagada.
   - A los padres les llega "Salió el micro".
   - Los chicos que avisaron que no viajan ya aparecen tachados como "No viaja".
   - La pantalla no se bloquea sola.
4. **Pantalla del viaje** (de arriba hacia abajo):
   - En grande, la **próxima parada**: nombre de los chicos y dirección del día.
   - Por cada chico, tres botones grandes: **Subió**, **No estaba** y, si corresponde, **Bajó**.
   - Botón **Navegar** que abre Google Maps o Waze con esa dirección.
   - Debajo, plegado, el **mapa** con las paradas que faltan y la lista completa.
5. **En cada parada:** toca **Subió** o **No estaba**. Vibra, el chico cambia de color y durante unos segundos aparece **Deshacer**. Al marcar a todos los de la parada, pasa sola a la siguiente.
6. **Si se equivocó y ya pasó el "Deshacer":** toca al chico y **Corregir**. Si el aviso ya le había llegado al padre, se retira y se le avisa la corrección.
7. **En cada escuela:** toca **Llegué a Escuela A**. Los chicos de esa escuela quedan como "bajó en la escuela" y a sus padres les llega "llegó". El viaje sigue hacia la próxima escuela.
8. **Mensaje rápido:** si se atrasa, toca **Mensajes** y elige "Vamos con 10 minutos de demora" (botón grande, sin teclado). Les llega a los padres del recorrido.
9. **Sin señal:** no tiene que hacer nada. Las marcas y la ubicación se guardan y se mandan cuando vuelve la señal; arriba ve "Sin señal, lo mandamos cuando vuelva".
10. **Al final:** toca **Terminar viaje** y confirma (es la única confirmación del viaje). El GPS se apaga.

**Módulos:** 0, 7, 9, 10.

### C5. Hacer la vuelta

Igual que la ida, con estas diferencias:

1. Toca **Iniciar viaje** en el recorrido de vuelta. Las paradas son las del día según el plan de cada chico (por ejemplo, el martes Tomás vuelve a la casa de papá).
2. **En cada escuela:** marca **Subió** a cada chico de esa escuela y toca **Salí de Escuela A**. Recién ahí a esos padres les llega "Salió de Escuela A" y empiezan a ver el micro.
3. **En cada casa:** marca **Bajó**. El padre recibe "Tomás bajó en Casa de papá" y deja de ver el micro.
4. Con el último chico entregado, **Terminar viaje**.

**Módulos:** 4.2, 4.3, 7, 8, 9.

### C6. Cobrar la mensualidad a las familias

**Objetivo:** saber de un vistazo quién está al día. La app no cobra: solo registra y recuerda.

1. **Configurar (una vez):** en **Mensualidades**, pone el monto y el día de vencimiento por defecto. Si alguna familia paga distinto, la abre y lo cambia.
2. **Ver el estado:** lista de familias con un color: verde al día, amarillo por vencer, rojo vencida. Arriba: "8 al día · 2 vencidas · faltan USD 120 este mes".
3. **Registrar un pago:** toca la familia → **Registrar pago** → monto (ya completado), fecha (hoy) y medio (efectivo o transferencia). Listo. Se puede deshacer.
4. **Recordatorios:** salen solos a los padres. No tiene que hacer nada.
5. **Chofer empleado:** según lo que haya elegido el dueño, el chofer no ve nada, solo ve el estado o también puede registrar pagos.

**Módulos:** 6.

### C7. Ver y pagar su membresía

1. En **Perfil → Mi membresía** ve: cantidad de chicos, franja, cuánto paga, cuándo vence y si está al día.
2. Si al sumar un chico pasa de franja, la app le avisa en ese momento cuánto va a pagar desde el mes siguiente.
3. Antes del vencimiento recibe un recordatorio. Paga por fuera de la app (transferencia o lo que se defina) y nosotros lo registramos.
4. Si se vence, ve un aviso fijo. *(Qué pasa después: pregunta 9 del listado.)*

**Módulos:** 13.

---

## Padre

### P1. Primer ingreso: del link de WhatsApp a ver a su hijo

**Objetivo:** que en menos de dos minutos vea a su hijo en la app y tenga los avisos prendidos.

1. Recibe por WhatsApp un mensaje del conductor con un link: "Sumate para seguir el micro de Tomás".
2. Toca el link. Si no tiene la app, lo lleva al Play Store o al App Store; al abrirla, sigue donde quedó.
3. **Crear cuenta:** nombre, email y contraseña (el celular ya viene de la invitación). Si ya tiene cuenta (por ejemplo, por otro hijo), pone su contraseña y listo.
4. **Consentimiento:** una pantalla corta dice qué se comparte (la ubicación del micro, no la suya) y para qué. Toca **Acepto**.
5. **¿Dónde lo buscan?** Carga los domicilios de su hijo:
   - Toca **Estoy en la puerta de la casa** (toma el GPS) o busca la dirección. Puede corregir el punto en el mapa.
   - Le pone un nombre corto ("Casa de mamá"). Si tiene otra, toca **Agregar otro domicilio**.
   - **¿Es igual todos los días?** Por defecto, sí. Si no, una grilla de lunes a viernes donde elige a qué casa lo buscan y a cuál vuelve cada día.
   - Si tiene más de un hijo con el conductor, carga los domicilios una vez y elige a qué hijos aplican.
6. **Avisos:** la app explica qué avisos va a recibir y pide el permiso de notificaciones. Toca **Permitir**.
7. **Listo:** ve a Tomás con su escuela, el conductor y la camioneta, y "Esperando que el conductor lo sume a un recorrido" hasta que lo asigne. Después ve su parada y el horario.
8. Opcional: **Sumar a otro familiar** (nombre y celular, se abre WhatsApp con el link).

**Cambiar un domicilio después:** desde la ficha de su hijo. Si ya está en un recorrido, el cambio queda "Pendiente de que lo acepte el conductor" y se le avisa cuando lo acepta.

**Módulos:** 1, 5, 8, 9.

### P2. Cuando arranca la ida y van a buscar a su hijo

**Objetivo:** que el padre no tenga que hacer nada: la app le avisa y le muestra lo justo.

1. **Recibe "Salió el micro de Tomás".** Al tocarlo se abre el viaje.
2. **Pantalla del viaje** (de arriba hacia abajo):
   - Una frase grande con lo que pasa: "El micro va a buscar a Tomás · llega en unos 12 minutos".
   - Nombre del conductor, camioneta y botón **Llamar**.
   - El mapa con el micro moviéndose, su parada marcada y las paradas de otros chicos sin dirección.
   - "Cómo va el viaje": salida, paradas ajenas agrupadas ("Pasó por 2 paradas"), su parada y la escuela.
3. **Recibe "Está llegando"** cuando faltan los minutos que eligió (5 por defecto). Sale a la puerta.
4. **Recibe "Tomás subió"** cuando el conductor lo marca. La frase cambia a "Tomás va camino a Escuela A · llega ~7:35".
5. **Recibe "Tomás llegó a Escuela A".** El viaje termina para él: la tarjeta desaparece y ya no ve el micro, aunque siga hacia otras escuelas.

Si el micro pierde la señal más de un minuto, ve "El micro puede no tener señal" en lugar de una ubicación vieja.

Si el viaje no empezó a la hora de siempre, recibe "El micro de Tomás viene demorado".

**Módulos:** 8, 9.

### P3. La vuelta

1. No ve nada mientras el micro pasa por otras escuelas.
2. **Recibe "Tomás salió de Escuela A"** cuando el conductor sale de su escuela. Desde ahí ve el viaje.
3. Recibe "Está llegando" antes de la parada de ese día (por ejemplo, Casa de papá los martes).
4. **Recibe "Tomás bajó en Casa de papá".** El viaje termina para él.

**Módulos:** 4.2, 4.3, 8, 9.

### P4. Avisar que su hijo no viaja

1. En **Mis hijos**, en la tarjeta de Tomás, toca **No viaja** (botón grande).
2. Elige **Hoy** o **Mañana**, y si es solo la ida, solo la vuelta o todo el día.
3. Toca **Avisar**. Al conductor le llega "Tomás no viaja mañana" y en su lista aparece tachado.
4. Si cambia de idea, lo cancela mientras el viaje no haya empezado.

**Módulos:** 7, 8, 9.

### P5. Mensajes

1. Cuando el conductor manda un mensaje ("Vamos con 10 minutos de demora"), le llega como aviso.
2. Puede responder; la respuesta le llega solo al conductor.
3. Para algo que no es del viaje (cambió de dirección, un problema), en la tarjeta del hijo toca **Avisar al conductor**.

**Módulos:** 8, 10.

### P6. Mensualidad

1. En **Mis hijos** ve una línea discreta: "Mensualidad al día · vence el 10/12".
2. Unos días antes y el día del vencimiento recibe un recordatorio.
3. Si se vence, ve un cartel fijo "Tu mensualidad está vencida" hasta que el conductor registre el pago. Sigue viendo el viaje y recibiendo los avisos.

**Módulos:** 6.

---

## Empresa con varios choferes

Funciona igual que el conductor dueño, con dos diferencias:

1. Al armar el recorrido (C2, paso 4), elige qué chofer lo maneja. El chofer recibe una invitación por WhatsApp, crea su cuenta y en **Hoy** ve solo sus recorridos.
2. Desde la web o el celular ve **En vivo** todos sus micros en el mapa y el estado de cada chico, y el **Historial** de los últimos 30 días, exportable a Excel.

**Módulos:** 3, 11.

## Administrador del sistema

1. Ve la lista de conductores y empresas, con cantidad de chicos, franja, monto y estado de la membresía.
2. Registra los pagos de membresía y, si corresponde, suspende o reactiva una cuenta.
3. Configura las franjas de precio y la versión de los términos.
4. Ve todos los micros en vivo y puede entrar a cualquier cuenta para ayudar.

**Módulos:** 2, 13.
