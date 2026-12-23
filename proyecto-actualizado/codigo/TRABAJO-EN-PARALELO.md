# Trabajo en paralelo

Somos dos frentes trabajando a la vez sobre el mismo repositorio:

- **Diego, con Claude:** servidor (`backend/`), esquemas compartidos (`shared/`), base de datos y documentos.
- **Fernando, con su asistente de IA:** las pantallas que tiene asignadas en la web (`frontend/`) y, después, la app del celular (`app/`).

Esta guía dice quién toca qué, qué leer antes de arrancar y cómo trabajar para que no nos pisemos. Las reglas de código no se repiten acá: están en los `AGENTS.md`, que siguen mandando. Si algo de esta guía choca con un `AGENTS.md` o con un documento, frená y preguntale a Diego.

## 1. Quién es dueño de cada parte

| Parte                                                         | Dueño                      | Qué quiere decir                                                                     |
| ------------------------------------------------------------- | -------------------------- | ------------------------------------------------------------------------------------ |
| `backend/` (incluye `prisma/`, migraciones y permisos)        | Diego y Claude             | Fernando no lo cambia: si necesita algo, lo pide (sección 6).                        |
| `shared/` (esquemas Zod de la API)                            | Diego y Claude             | Fernando los usa tal cual; si le falta un campo, lo pide.                            |
| `database/`, `scripts/`, `.github/`, `coverage-baseline.json` | Diego y Claude             | Solo se tocan si un PR lo necesita, y se avisa.                                      |
| `../documentacion/` (docs 1 a 8, en `.md` y Word)             | Diego (Claude los escribe) | Fernando propone cambios; no edita los Word (sección 7).                             |
| `frontend/`: las pantallas asignadas a Fernando (sección 9)   | Fernando                   | Diego y Claude no las tocan mientras estén asignadas.                                |
| `frontend/`: el resto de la web                               | Diego y Claude             | Lo que ya está hecho; si Fernando necesita cambiar un componente común, avisa antes. |
| `app/` (etapa 2)                                              | Fernando                   | Se asigna cuando termine la etapa 1.                                                 |

**Mergear es solo de Diego.** Nadie mergea un PR, ni propio ni ajeno.

## 2. Qué leer antes de arrancar, y en qué orden

Lo mismo para una persona que para su asistente de IA (Claude Code, Copilot, Cursor u otro):

1. **Esta guía.**
2. [`AGENTS.md`](AGENTS.md): qué es MICROS, qué documento manda en cada tema, las reglas obligatorias, el CI y qué es un test válido.
3. [`CONTRIBUTING.md`](CONTRIBUTING.md): levantar el entorno, ramas, commits y cómo armar un PR.
4. El `AGENTS.md` de la carpeta donde vas a trabajar: [`frontend/AGENTS.md`](frontend/AGENTS.md) (y, en la etapa 2, [`app/AGENTS.md`](app/AGENTS.md)). El de [`backend/AGENTS.md`](backend/AGENTS.md) sirve para entender qué devuelve la API y por qué.
5. Los documentos de `../documentacion/` que toca tu tarea:
   - **Doc 4** (flujos y pantallas) antes de hacer una pantalla.
   - **Doc 6** (requerimientos): cada criterio de aceptación es un test.
   - **Doc 5** (reglas y decisiones D-xx) antes de mostrar o esconder algo según una regla.
   - **Doc 8** (diseño de la API): qué endpoint usar y quién lo puede usar (columna «Quién»).
6. **El boceto de la pantalla** en [`../documentacion/bocetos/`](../documentacion/bocetos/README.md) (sección 9 dice cuál) y la guía visual de MediGest (`docs/guia-diseno.md` del repositorio `micros_frontend`, ver «Diseño» en `frontend/AGENTS.md`).

**Para el asistente de IA:** Claude Code lee solo los `AGENTS.md` (por los `CLAUDE.md`) y Copilot lee `.github/copilot-instructions.md`. Igual, al empezar cada tarea pedile que lea esta guía y el `AGENTS.md` de la carpeta, y decile cuál es la tarea de la sección 9. La raíz del repositorio es la versión 1: no se toma como modelo.

## 3. Arrancar en local

Necesitás Node 24 (el de [`.nvmrc`](.nvmrc)), pnpm (`corepack enable`) y Docker.

```bash
cd proyecto-actualizado/codigo
pnpm install

# Base de datos: MySQL 8 en el puerto 3308
cd database && cp .env.example .env && docker compose up -d && cd ..

# Servidor
cp backend/.env.example backend/.env        # poné la contraseña de la base y una SEED_PASSWORD tuya
pnpm --filter @micros/backend db:reset      # crea las tablas y carga la empresa de ejemplo
pnpm --filter @micros/backend dev           # http://localhost:3000/api/v1 (documentación en /api/v1/docs)

# Web
cp frontend/.env.example frontend/.env
pnpm --filter @micros/frontend dev
```

- **`db:reset` borra la base y la vuelve a crear.** Usalo solo con tu base local de desarrollo, nunca contra una base con datos reales.
- Los usuarios de ejemplo están al final de `backend/AGENTS.md`. Entran con la `SEED_PASSWORD` de tu `.env`, que no se sube ni se comparte.
- Cada uno tiene su propia base en su máquina: no hay una base compartida.
- Si alguien sumó una migración, después de traer `main` corré `pnpm --filter @micros/backend db:migrate` (o `db:reset` si no te importa perder lo que cargaste a mano).

Para ver que todo anda: `pnpm lint`, `pnpm typecheck` y `pnpm test`.

## 4. Ramas, PRs y CI

- **Cada tarea en su rama, creada desde `main` actualizado:** `feat/<tema>` en inglés y con guiones (`feat/web-company-data`, `feat/web-team`). Una rama nunca sale de otra rama de trabajo, salvo que Diego lo pida.
- **PRs chicos:** una pantalla por PR. Si pasa de ~400 líneas cambiadas, probablemente conviene partirlo.
- **Plantilla:** se completa la de `.github/pull_request_template.md`, en español. Se citan los requerimientos que implementa (por ejemplo `E-01`); el job `traceability` falla si no hay ninguno.
- **Antes de subir**, desde `codigo/`: `pnpm lint`, `pnpm format:check`, `pnpm typecheck` y `pnpm test:coverage`.
- **El check que manda es `ci-v2`.** Un PR se mergea solo con `ci-v2` en verde y revisado. **Mergea Diego, nadie más.**
- **Dónde corre el CI:** en los runners de GitHub; el repo es público, así que no tiene costo. Un push nuevo al mismo PR cancela la corrida anterior, y un PR que solo cambia documentos no corre los tests (el check `ci-v2` igual aparece, en verde). Dependabot manda una vez por mes un PR con las versiones menores y otro con las mayores.
- **La revisión es manual, por acuerdo entre Diego y Fernando:** Diego revisa cada PR, o le pide a la otra persona que lo valide. No hay `CODEOWNERS` ni revisión obligatoria en GitHub.
- **Antes de pedir revisión, traé `main` a tu rama** (`git merge origin/main`) y resolvé los conflictos vos. Así el que revisa ve el cambio contra lo último.
- No se usa `--force` sobre `main`, no se borran ramas ajenas y no se reescribe historia que ya subió otro.

## 5. Archivos compartidos: cómo no pisarnos

Hay archivos que más de una tarea necesita tocar. Ahí aparecen los conflictos:

| Archivo                                | Quién lo toca                   | Cómo evitar el conflicto                                                                                                                                                                                                                                                 |
| -------------------------------------- | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `frontend/src/i18n/es.json`            | Todos los que hacen pantallas   | Cada pantalla suma **su propio bloque** (por ejemplo `"team": { … }`) y no cambia los bloques de otras. Si un texto común falta, se suma en `common` y se avisa.                                                                                                         |
| `frontend/src/App.tsx`                 | Todos los que hacen pantallas   | Una línea de ruta por pantalla, al lado de las demás. Un conflicto acá se resuelve dejando las dos líneas.                                                                                                                                                               |
| `frontend/src/components/Layout.tsx`   | Todos los que hacen pantallas   | Un ítem de menú por pantalla. Igual que `App.tsx`.                                                                                                                                                                                                                       |
| `frontend/src/components/*` (comunes)  | Diego y Claude                  | Si una pantalla necesita cambiar un componente común (`Field`, `List`, `Modal`…), se avisa antes: lo usan otras pantallas y sus tests.                                                                                                                                   |
| `shared/`                              | Diego y Claude                  | Fernando no lo cambia. Si un esquema no alcanza, lo pide (sección 6).                                                                                                                                                                                                    |
| `backend/prisma/` y las migraciones    | Diego y Claude                  | Nunca se edita una migración ya mergeada.                                                                                                                                                                                                                                |
| `backend/src/lib/permissions.ts`       | Diego y Claude                  | La matriz de permisos y su test van juntos; quién puede usar cada endpoint lo dice el doc 8.                                                                                                                                                                             |
| Docs 7 y 8 (`.md` y `.docx`)           | Solo Diego y Claude             | Git no puede juntar dos versiones de un Word: si dos ramas lo cambian, una pisa a la otra. En el doc 8 cada PR cambia solo el `.md`, y el Word se regenera en un PR aparte (`node scripts/word-from-markdown.mjs`). En el doc 7, el `.md` y el Word siguen yendo juntos. |
| `pnpm-lock.yaml` (dependencias nuevas) | Quien suma una dependencia      | Antes de sumar una librería se pregunta. En la app, siempre con `npx expo install`. Si hay conflicto en el lockfile, se toma el de `main` y se corre `pnpm install`.                                                                                                     |
| `coverage-baseline.json`               | El CI y quien sube la cobertura | Si hay conflicto, se toma el de `main` y se vuelve a correr `node scripts/coverage-ratchet.mjs --update`.                                                                                                                                                                |

**Regla general:** si vas a tocar algo que no es tuyo según la sección 1, avisá antes por el canal del proyecto. Si chocás con un cambio de otro, no lo borres: preguntá.

## 6. Cómo pedir un cambio de servidor o de API

Si la pantalla necesita algo que la API no da (un campo, un filtro, un endpoint nuevo, otro mensaje de error):

1. **Fijate primero en el doc 8 y en `/api/v1/docs`:** muchas veces ya existe con otro nombre.
2. **Si no está, avisale a Diego** con: qué pantalla, qué necesitás, qué requerimiento lo pide (código del doc 3 o 6) y un ejemplo de lo que esperás recibir.
3. **No lo resuelvas en la web** inventando el dato, calculándolo con datos de otra empresa o salteando la validación de `@micros/shared`.
4. Lo hacemos en un PR de servidor aparte. Mientras tanto seguí con el resto de la pantalla; en los tests, la API de mentira (`fakeApi`) puede devolver lo que va a devolver el endpoint, con el esquema de `shared/` ya mergeado.

## 7. Si hay una duda de requerimientos

- **No se inventa.** Si algo no está en los docs 3, 4, 5 o 6, no se programa (regla 10 de `AGENTS.md`).
- **Se pregunta a Diego** con la duda concreta, las opciones que ves y cuál recomendás.
- **La respuesta queda escrita.** Diego (o Claude, por él) la anota en el documento que corresponde: una regla o decisión nueva (D-xx) en el doc 5, una aclaración de la API en el doc 8. Ese cambio va en su propio PR o en el PR de la tarea, y se cita en el PR.
- Lo que decidiste en una charla y no quedó escrito, para la otra persona no existe.

## 8. Cómo se marca qué tarea tomó cada uno

- **Diego asigna.** Las tareas y quién las tiene están en la sección 9. Para cambiar una asignación se edita esa tabla en un PR chico (o se lo pide a Diego).
- **Al empezar una tarea, abrí enseguida un PR en borrador** (`gh pr create --draft`) con el código del requerimiento en el título, aunque todavía no tenga casi nada. Ese PR es la marca de que está tomada.
- **Al terminarla,** sacale el borrador y pedile revisión a la otra persona.
- **Si la dejás a medias,** avisá y cerrá el PR en borrador, así otro la puede tomar.

## 9. Tareas

### Etapa 1 · Web del panel de la empresa (Fernando)

Son cuatro pantallas cuya parte del servidor ya está hecha y probada. Cada una va en su propio PR, desde `main`. Se pueden hacer en cualquier orden; recomendamos el de la tabla, de la más simple a la más compleja.

| #   | Pantalla                              | Requerimientos | Rama sugerida           | Estado   |
| --- | ------------------------------------- | -------------- | ----------------------- | -------- |
| 1   | Datos de la empresa                   | E-01           | `feat/web-company-data` | Asignada |
| 2   | Registro de cambios                   | E-09           | `feat/web-change-log`   | Asignada |
| 3   | Invitaciones                          | E-08           | `feat/web-invitations`  | Asignada |
| 4   | Equipo: administradores y conductores | E-02           | `feat/web-team`         | Asignada |

**Lo que vale para las cuatro:**

- **Cómo se arma:** los pasos de «Cómo sumar una pantalla» en `frontend/AGENTS.md`. Las llamadas a la API van en `src/api/`, con los esquemas de `@micros/shared`; los textos en `es.json`; la ruta en `App.tsx` y el ítem en `Layout.tsx`.
- **Pantallas modelo para copiar:**
  - `pages/company/Vehicles.tsx` (y su test): una lista con paginado, un formulario en un diálogo, baja con confirmación y errores en cada campo.
  - `pages/company/PassengerDetail.tsx` (y su test): una ficha con secciones y acciones.
  - `components/Invitation.tsx`: cómo se muestra un link de invitación para mandarlo por WhatsApp o copiarlo.
- **Tests esperados** (Vitest y Testing Library, al lado de cada archivo, con el código en el nombre, como en `Vehicles.test.tsx`):
  - lo que muestra, con los textos exactos;
  - cada acción, con lo que se manda a la API y cómo queda la pantalla después;
  - los errores de validación en cada campo, y el error de la API explicado donde está la persona (UX-09);
  - una lista que no carga se puede pedir de nuevo;
  - que se use con el teclado y en el celular (las tablas pasan a tarjetas).
- **Terminado cuando:** cumple los criterios de aceptación del doc 6 para sus códigos; se parece al boceto y a la guía visual de MediGest, con las reglas UX por encima (letra de 16 px, contraste AA, acciones con texto); pasan `pnpm lint`, `pnpm format:check`, `pnpm typecheck` y `pnpm test:coverage`; el PR usa la plantilla; `frontend/AGENTS.md` suma una línea si la pantalla tiene algo que el próximo tiene que saber; y `ci-v2` está en verde.

#### 1 · Datos de la empresa (E-01)

- **Boceto:** [`emp-datos`](../documentacion/bocetos/imagenes/emp-datos.png).
- **Endpoints:** `GET /companies/current` y `PATCH /companies/current` (nombre, contacto, país y zona horaria). Esquemas: `companySchema` y `updateCompanyRequestSchema` en `shared/src/companies.ts`.
- **Quién:** la edita el administrador de la empresa. La web hoy es solo para el administrador.
- **Ojo:** el país se elige de `countries` (de `@micros/shared`, con su nombre en español) y la zona horaria de `timeZonesOf(país)`; `timeZoneLabel` da el nombre para mostrar. Si el país tiene una sola zona, se completa sola. Si cambia el país, se manda también la zona: la API revisa que sea de ese país. Si cambia la empresa activa, se vuelve a pedir (las claves de React Query empiezan con el id de la empresa).

#### 2 · Registro de cambios (E-09)

- **Boceto:** [`emp-registro-cambios`](../documentacion/bocetos/imagenes/emp-registro-cambios.png).
- **Endpoint:** `GET /change-log` con los filtros `entity`, `entityId`, `passengerId`, `from` y `to` (días de la empresa, los dos incluidos). Esquemas: `listChangeLogQuerySchema` y `changeLogListSchema` en `shared/src/change-log.ts`.
- **Ojo:** lo que hizo el sistema solo viene con `author: 'Sistema'` y `user: null`; lo que hizo el administrador del sistema viene marcado con `user.isSystemAdmin` (D-45). Se muestra el antes y el después de cada cambio. La ficha del pasajero puede enlazar a este registro filtrado por `passengerId` (se puede dejar para otro PR). Detalle en «Registro de cambios (E-09)» de `backend/AGENTS.md`.

#### 3 · Invitaciones (E-08)

- **Boceto:** [`emp-invitaciones`](../documentacion/bocetos/imagenes/emp-invitaciones.png).
- **Endpoints:** `GET /invitations?status=` (pendientes, aceptadas, vencidas o canceladas, D-46), `POST /invitations/:id/resend` y `DELETE /invitations/:id`. Esquemas en `shared/src/invitations.ts`.
- **Ojo:**
  - el link solo llega al crear o reenviar: se muestra en ese momento con `components/Invitation.tsx` y no se guarda (RN-02);
  - reenviar hace un link nuevo y el anterior deja de servir: se avisa antes de reenviar;
  - cancelar se confirma antes.
- Detalle en «Invitaciones» de `backend/AGENTS.md` y «Pasajeros e invitaciones» de `frontend/AGENTS.md`.

#### 4 · Equipo: administradores y conductores (E-02)

- **Boceto:** [`emp-equipo`](../documentacion/bocetos/imagenes/emp-equipo.png).
- **Endpoints:**
  - `GET /members?role=` (administradores o conductores, paginado) y `GET /members/:id` (con sus recorridos);
  - `PATCH /members/:id` (cambiar el rol o pasarlo a activo o inactivo, `updateMemberRequestSchema`) y `DELETE /members/:id` (baja lógica);
  - `POST /members/drive-myself` («Yo manejo»: el administrador se suma como conductor);
  - el alta es por invitación: `POST /invitations` con el rol `ADMIN` o `DRIVER`.
  - Esquemas en `shared/src/members.ts` e `invitations.ts`.
- **Ojo:**
  - la baja de un conductor con un viaje en curso responde 409, y sus recorridos quedan sin conductor (RN-09): se explica antes de confirmar;
  - la empresa nunca queda sin un administrador activo: el cambio que lo haría responde `409 LAST_ADMIN` (RN-07, D-44), y se muestra el mensaje de la API.

### Etapa 2 · App del celular (Fernando, después de la etapa 1)

La app (`app/`, Expo SDK 58) hoy es solo el esqueleto. Antes de arrancar, acordamos con Diego la base: navegación, sesión y cliente de la API (con la cola sin señal de `app/AGENTS.md`). Esa base es el primer PR de la etapa.

**Conductor** (bocetos `cond-*` en `../documentacion/bocetos/`; flujos C1 a C3 y pantallas 1 y 5 del doc 4):

| Parte                                                        | Endpoints                                                                                                                           | Servidor                       |
| ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ |
| Hoy: los recorridos del día e iniciar el viaje               | `GET /trips/today`, `POST /trips`                                                                                                   | Listo                          |
| El viaje: marcas, «Llegué a», «Salí de», terminar y cancelar | `GET /trips/:id`, `POST /trips/:id/marks`, `/stops/:id/arrive`, `/stops/:id/depart`, `GET /trips/:id/pending`, `/finish`, `/cancel` | En revisión (PR #44)           |
| GPS del viaje y la cola sin señal (V-07, V-13)               | `POST /trips/:id/locations`                                                                                                         | Falta (próximo PR de servidor) |
| Avisos al celular                                            | `POST /me/devices`, preferencias de avisos                                                                                          | Falta (módulo de avisos)       |

**Familia** (bocetos `fam-*`; flujos F1 a F6 y pantallas 2 y 4 del doc 4):

| Parte                                                                            | Servidor                        |
| -------------------------------------------------------------------------------- | ------------------------------- |
| Primer ingreso: aceptar la invitación, documento, domicilios y plan (F-01, F-16) | Listo (invitaciones y familias) |
| Ficha del hijo                                                                   | Listo                           |
| Seguir el viaje en el mapa (módulo 13)                                           | Falta                           |
| «No viaja» y cambios de domicilio por fecha (módulo 9)                           | Falta                           |
| Avisos (módulo 14) y cuota (módulo 16)                                           | Falta                           |

Se arranca por lo que ya tiene servidor. Lo que falta lo vamos sumando del lado del servidor en ese orden; la sección 6 vale igual si la app necesita algo distinto.
