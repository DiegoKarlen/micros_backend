# backend · Reglas propias

API de MICROS 2.0: Express 5, TypeScript y Zod. Leé primero `../AGENTS.md`.

## Estructura

```
src/
├── app.ts           arma la app de Express (sin escuchar en un puerto, para poder testearla)
├── index.ts         arranca el servidor
├── config/          variables de entorno validadas con Zod
├── routes/          una ruta base por recurso (doc 8)
├── controllers/     validan con Zod y llaman al service
├── services/        reglas de negocio y permisos
└── repositories/    acceso a la base; los únicos que usan Prisma
tests/               tests con Vitest + Supertest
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

## Comandos

```bash
pnpm dev         # servidor con recarga (tsx watch)
pnpm test        # Vitest
pnpm typecheck
```

Variables: copiar `.env.example` a `.env`.
