# backend · Reglas propias

API de MICROS 2.0: Express 5, TypeScript y Zod. Leé primero `../AGENTS.md`.

## Estructura

```
src/
├── app.ts           arma la app de Express (sin escuchar en un puerto, para poder testearla)
├── index.ts         arranca el servidor
├── config/          variables de entorno validadas con Zod
├── db/              cliente de Prisma (createPrismaClient)
├── generated/       cliente que genera Prisma (no se versiona)
├── routes/          una ruta base por recurso (doc 8)
├── controllers/     validan con Zod y llaman al service
├── services/        reglas de negocio y permisos
└── repositories/    acceso a la base; los únicos que usan Prisma
prisma/
├── schema.prisma    esquema de la base (sale del doc 7)
├── migrations/      migraciones SQL, en orden
└── seed.ts          datos de ejemplo para desarrollo
tests/               tests con Vitest + Supertest
tests/integration/   tests contra MySQL real
```

## Reglas

- **Un recurso, un controller, una ruta base** (doc 8). No hay rutas por rol (`/driver/...`, `/parent/...`): el service decide qué ve cada rol.
- **Archivos por capa:** `<resource>.routes.ts`, `<resource>.controller.ts`, `<resource>.service.ts`, `<resource>.repository.ts`.
- **Prisma solo en `repositories/`.** Un controller o un service nunca importa Prisma.
- **Cada repository recibe la empresa activa** y filtra por ella. Un id de otra empresa responde 404.
- **La configuración se lee solo desde `config/`**, validada con Zod. Nada de `process.env` suelto en el resto del código.
- **Los esquemas de request y response** se importan de `@micros/shared`.
- **Errores:** un solo formato `{ error: { code, message, fields? } }`, con el mensaje para el usuario en español (doc 8).
- **Sin `console.log`:** se usa el logger (llega en la próxima fase).
- **Tests:** cada endpoint tiene tests de su caso feliz, de validación, de permisos por rol y de aislamiento entre empresas.

## Base de datos

Prisma 7 con MySQL 8 y el adapter de MariaDB. La base local es la de `../database` (`docker compose up -d`, puerto 3308).

- **Nombres del glosario D-43** (doc 7, «Nombres técnicos»): modelos en PascalCase y campos en camelCase, guardados en snake_case con `@@map` y `@map`.
- **Fechas:** con hora, `DateTime` en UTC terminado en `At` (`createdAt`); sin hora, `@db.Date` terminado en `On` o `date`, `startDate`, `endDate`.
- **Toda tabla con datos de una empresa llega a `companyId`**, directo o por su tabla madre (RN-08). El test `tests/schema.test.ts` falla si no.
- **Bajas lógicas** (RN-71): no se borran filas de lo que la empresa da de alta; se marca `active`, `status` o `deactivatedAt`. Solo el histórico se borra a los 90 días (RN-70).
- **Un cambio de esquema va siempre con su migración**, en el mismo PR: se edita `schema.prisma` y se corre `pnpm db:migrate:dev --name <cambio>`. El CI falla si el esquema y las migraciones no coinciden.
- **Nunca editar una migración ya mergeada.** Para corregirla se crea otra migración.
- **Nunca correr `db:reset` contra una base con datos reales.** Los tests de integración usan `DATABASE_URL_TEST`, que se borra y se recrea en cada corrida; su nombre tiene que terminar en `_test`.

## Comandos

```bash
pnpm dev                  # servidor con recarga (tsx watch)
pnpm test                 # tests unitarios (Vitest)
pnpm test:integration     # tests contra MySQL (DATABASE_URL_TEST)
pnpm typecheck
pnpm db:generate          # genera el cliente de Prisma (también lo hace pnpm install)
pnpm db:migrate:dev       # crea una migración a partir de los cambios de schema.prisma y la aplica
pnpm db:migrate           # aplica las migraciones pendientes (prisma migrate deploy)
pnpm db:check             # falla si schema.prisma tiene cambios sin migración
pnpm db:seed              # carga los datos de ejemplo (no duplica nada si ya están)
pnpm db:reset             # borra la base, la recrea y la siembra. Solo desarrollo
```

Variables: copiar `.env.example` a `.env`. `DATABASE_URL` es la base de desarrollo, `DATABASE_URL_TEST` la de los tests y `SEED_PASSWORD` la contraseña de los usuarios de ejemplo (`admin@micros.local`, `empresa@ejemplo.local`, `conductor1@ejemplo.local`, `conductor2@ejemplo.local`, `familia1@ejemplo.local` a `familia4@ejemplo.local`).
