# frontend · Reglas propias

Panel web de MICROS 2.0: React 19, Vite y TypeScript. Leé primero `../AGENTS.md`.

## Reglas

- **Toda llamada a la API pasa por `src/api/`.** Las pantallas no usan `fetch` ni axios directo.
- **Las respuestas se validan con los esquemas de `@micros/shared`.** No se escriben tipos de la API a mano.
- **Textos en español y fuera de los componentes:** todos en `src/i18n/es.json` (RNF-02), con `t('vehicles.title')`. Nombres técnicos en inglés.
- **Las pantallas siguen el doc 4** (flujos y pantallas clave). Una pantalla que no está ahí no se hace sin cambiar antes el documento.
- **El frontend no decide permisos:** puede ocultar lo que el rol no usa, pero el backend vuelve a controlar todo.
- **Tests con Vitest y Testing Library**, al lado de cada archivo (`Component.test.tsx`). Se busca por rol y texto visible (`getByRole`), como lo haría una persona.

## Estructura

```
src/
├── App.tsx        rutas: públicas, con sesión, y con empresa elegida siendo administrador
├── config.ts      variables de entorno validadas con Zod (ver .env.example)
├── api/           cliente (client.ts), tokens guardados y un archivo por recurso
├── session/       quién entró y con qué empresa (useSession, useCompany)
├── i18n/          los textos
├── lib/           useForm, nombres y fechas (format.ts), el plan semanal (weekly-plan, plan-draft)
├── components/    layout, campos, tabla, diálogos, buscador de lugares y map/
├── pages/         public/ (sin sesión) y company/ (el panel de la empresa)
├── styles/        app.css
└── test/          la API de mentira y los datos para los tests
```

## Diseño

Decidido por Diego (18/12/2026):

- **Qué muestra y cómo se ordena cada pantalla** (funciones, layout, textos) sale de los bocetos aprobados (versión B, copiados en `../../documentacion/bocetos/`), la guía UX y el doc 4.
- **Cómo se ve** es MediGest: su paleta, su tipografía (Plus Jakarta Sans) y sus componentes. La referencia es `docs/guia-diseno.md` y `src/estilos/app.css` de la web de la versión 1 (`micros_frontend`). Los colores y medidas están como variables al principio de `src/styles/app.css`; no se escriben colores sueltos en los componentes.
- **Donde MediGest choca con las reglas UX, ganan las reglas UX:** la letra base es de 16 px, los textos cumplen el contraste AA (UX-04) y las acciones llevan texto, nunca un ícono solo (UX-03). Las únicas excepciones son cerrar el menú y achicarlo, que llevan nombre para el lector de pantalla.
- En el celular el menú se abre desde arriba, las tablas pasan a ser tarjetas y los diálogos suben desde abajo.
- El menú muestra solo lo que ya está hecho: cada pantalla nueva se suma en `components/Layout.tsx`.

## Sesión y empresa activa

- **Tokens en `localStorage`** (`api/tokens.ts`), para que valgan en todas las pestañas. Si cambian, acá o en otra pestaña, cambia toda la web.
- **`request` renueva sola la sesión** con `401 TOKEN_EXPIRED` (A-06), una vez aunque venzan varios pedidos juntos. Cualquier otro 401 vuelve al ingreso; un corte de conexión, no.
- **La empresa activa es la del token** (A-04), no la de `GET /me`. Si al renovar cambió, el pedido no se repite: sería en otra empresa.
- **Las claves de React Query de una empresa empiezan con su id** (`[company.id, 'vehicles']`): al cambiar de empresa no se ve nada de la otra.

## Pasajeros e invitaciones

- **El link de una invitación solo lo da la API al crearla o reenviarla** (RN-02): `components/Invitation.tsx` lo muestra en ese momento para mandarlo por WhatsApp o copiarlo, y no se guarda. Reenviar hace otro link y el anterior deja de servir, por eso primero se avisa.
- **WhatsApp** se abre directo en la persona si el celular tiene el código del país (`+598…`); si no, pregunta a quién mandarlo. No se adivina el país.
- **Un hermano** se suma desde la ficha: va a la misma familia, sin buscarla por el celular (D-47).
- **«Cargar los datos yo»** (E-13, `LoadDetails.tsx`) usa los mismos pasos que la familia (F-16) y guarda cada uno al seguir. Confirmar vale para toda la familia: por eso pide también los datos de los hermanos que esperan. `lib/plan-draft.ts` es el plan semanal mientras se edita.
- **Un domicilio que cambia la empresa vale en el momento** y cierra el cambio que la familia tenga pendiente (D-47): si solo cambió el nombre corto, no se manda la ubicación.
- Las claves de React Query de los pasajeros empiezan con `[company.id, 'passengers']`: un cambio refresca la lista, los totales y la ficha.
- **La pantalla de invitaciones** (E-08, `Invitations.tsx`) las muestra por estado, en cuatro pestañas: las canceladas van aparte de las vencidas (D-46). Una pendiente se reenvía o se cancela; una vencida, solo se reenvía. Reenviar usa `ResendInvitationDialog`, el mismo de la ficha. Cuántos días vale un link es un parámetro: sale de `validDays` de `GET /invitations`, nunca escrito en la web. Las de un pasajero dicen «Familia de Tomás». Cada pestaña vacía dice para qué sirve y qué hacer (UX-16). Reenviar o cancelar refresca `[company.id, 'invitations']` y la ficha del pasajero.

## Recorridos

- **La ficha del recorrido** (`RouteDetail.tsx`) muestra las paradas como lista numerada y en el mapa, con la línea del camino (R-01, R-03). En la ida van primero las casas y al final los destinos (con letra); en la vuelta, al revés. El orden se cambia con flechas y la API calcula las horas de nuevo.
- **Ver un día** pide `GET /routes/:id/day`: solo lo de ese día, con quién no viaja y cuántos van en cada tramo (R-15). Hoy y mañana son los de la compu.
- **La ocupación** se avisa en rojo si no entran, pero no impide nada (R-10, RN-34).
- El mapa recibe `pins` con `badge` (número o letra) y `line` para unir los puntos en orden.
- **El asistente** (`RouteWizard.tsx`, R-04) crea (`/routes/new`) y edita (`/routes/:id/edit`) con los mismos 5 pasos: destinos, pasajeros, días y horarios, camioneta y conductor, y revisar. Cada paso se guarda al seguir; en un borrador además se guarda `wizardStep`, así «Seguir armándolo» vuelve al mismo paso. El paso va en la dirección (`?step=`).
- El primer paso crea el borrador (con su vuelta si es ida y vuelta) y la API copia a la vuelta lo que se cambia en la ida mientras las dos son borrador; solo la hora de la vuelta se manda aparte, en el paso 3.
- Sin salir del asistente se puede crear un destino, sumar un pasajero, reenviar el link de uno que espera a la familia y agregar una camioneta: son los mismos diálogos de sus pantallas. Los pasos comparten `components/Steps.tsx` con «Cargar los datos yo» y la lista de paradas (`components/RouteStops.tsx`) con la ficha.
- Un recorrido confirmado se edita igual, pero el último paso no confirma: vuelve a la ficha.
- **Cada parada** tiene «Cambiar»: su nombre y su hora estimada (R-06). Se manda solo lo que cambió. Una parada a mano también se puede borrar; si alguien sube ahí, la API no deja.
- **La parada a mano** (R-16) se agrega desde «Más» en la ficha, fuera del asistente: se marca en el mapa (o se busca la esquina) y se tildan los pasajeros del recorrido que suben ahí, que dejan su parada de siempre.
- **Las fechas de cada pasajero** (R-08), desde y hasta, son opcionales: vacías, viaja desde hoy y sin fin. Se ven y se cambian en la sección «Pasajeros» de la ficha del recorrido y en «Recorridos» de la ficha del pasajero (`components/RouteDialogs.tsx`). En el paso 2 del asistente se pueden poner para los que se suman. Las fechas se muestran sin pasar por la hora (`dayLabel`), para que no cambie el día por la zona horaria.

## Equipo

- **`Team.tsx`** (E-02) lista conductores y administradores, en uso o dados de baja. Se suman solo por invitación (`InviteDialog` con el rol ya dado). Se dan de baja (`DELETE /members/:id`) y se reactivan; la API responde `TRIP_IN_PROGRESS`, `LAST_ADMIN` o `ACCOUNT_DELETED` y se muestra su mensaje.
- **Los recorridos de cada conductor** vienen en `GET /members` y se ven en la lista. Antes de darlo de baja se nombran los que quedan sin conductor (RN-09); los borradores y los desactivados también, aclarados.
- **«Yo manejo»** se ve prendido si la empresa activa de `GET /me` tiene el rol `DRIVER`. Prenderlo es `POST /members/drive-myself`; apagarlo da de baja tu fila de conductor, con las mismas reglas que cualquier baja. Después se vuelve a pedir `/me`. El administrador del sistema no lo ve. Es un interruptor (`.switch`, un checkbox con `role="switch"`), con «Sí» o «No» al lado como en el boceto.
- **No van acá** las camionetas, que tienen su pantalla (E-03), ni las invitaciones pendientes, que están en «Invitaciones» (E-08). Tampoco se cambia el rol: para sumar uno están «Yo manejo» y las invitaciones.

## Registro de cambios

- **`ChangeLog.tsx`** (E-09) lista `GET /change-log` del más nuevo al más viejo, con quién lo hizo (lo del administrador del sistema va marcado, D-45) y cuándo.
- **El título y los campos** salen de `lib/change-log.ts`: cada tipo de dato y acción tiene su título en `changeLog.titles` de `es.json`. Si no tiene uno, se arma con el tipo y la acción. Del antes y el después se muestran solo los campos que cambiaron y tienen nombre en `changeLog.fields`, así no aparecen ids ni coordenadas. Un dato nuevo del registro se suma ahí.
- **Por pasajero** se entra desde su ficha («Ver cambios», `/change-log?passengerId=…`): no se arma una lista de todos los pasajeros para elegir.
- **Las fechas:** arranca en «Últimos 30 días», contando hoy; también se pueden ver todas o elegir desde y hasta. Qué día es hoy, la hora de cada cambio y los días que salen de una hora van en la zona de la empresa (`timeZone` de `GET /me`, RNF-19), no en la de la compu.

## Datos de la empresa

- **`CompanyData.tsx`** (E-01) manda solo los campos que cambiaron, así el registro de cambios no se llena de datos iguales, y después vuelve a pedir `GET /me`: el nombre está también en el menú.
- **Países y zonas horarias** salen de `@micros/shared` (`countries`, `timeZonesOf`), nunca de una lista de la web. `lib/countries.ts` suma la zona que la empresa ya tiene, con el nombre con el que se guardó.
- **Al cambiar el país** (D-49): si tiene una sola zona, se completa sola; si tiene varias, la persona elige; si vuelve al país guardado, vuelve su zona. Si cambió el país, se manda también la zona, porque la API la revisa contra el país.

## Historial de viajes

- **`TripHistory.tsx`** (H-07) lista `GET /trips` y arranca en los últimos 7 días, contando hoy. Se filtra por fechas, recorrido y destino; los desactivados también se pueden elegir, porque tuvieron viajes.
- **«7 de 8»** son los que subieron de los que viajaban: quien tenía una ausencia no cuenta en el total y se dice aparte.
- **Un viaje que se cerró solo** (RN-45) muestra solo la hora de salida: la de cierre es la de la tarea que lo cerró.
- **Cuánto se guardan los viajes** no se dice con un número: es configurable (RN-70) y la API no se lo da a la empresa.
- **El Excel** baja con `download` de `api/client.ts`, que usa la misma sesión que `request`. El nombre lo arma la web (`exportName`), igual que la API: por CORS no se puede leer el que manda.

## Cómo sumar una pantalla

1. Su archivo en `api/`, con los esquemas de `@micros/shared`.
2. La página en `pages/company/`, con `DataTable`, `RowActions`, `Modal` y `useForm` (valida con el mismo esquema que la API y muestra los errores en cada campo).
3. Los textos en `es.json`, la ruta en `App.tsx` y el ítem en `Layout.tsx`.
4. Los tests abren la web entera con `openApp('/ruta', tokensFor('1'))` y preparan la API con `fakeApi({ 'GET /vehicles': … })`. Se reemplaza solo la red; un pedido que el test no preparó falla.

**Dos diálogos a la vez** (por ejemplo, agregar un destino mientras se suma un pasajero): van uno al lado del otro, nunca uno adentro del formulario del otro, porque Enter y Escape pasarían al de afuera.

**Mapas (RNF-20):** `point` es el lugar elegido, `pins` son varios puntos con su nombre, y sin `onPick` es solo para mirar. Las pantallas usan `components/map/Map.tsx`, que no depende del proveedor. Hoy es OpenStreetMap con Leaflet; otro proveedor es otro componente con las mismas propiedades.

## Comandos

```bash
pnpm dev         # servidor de Vite
pnpm test        # Vitest
pnpm typecheck
pnpm build
```

Variables (`.env`, ver `.env.example`): `VITE_API_URL`, la dirección de la API, y las del mapa. Son públicas: quedan en el código que baja el navegador, así que nunca va un secreto.
