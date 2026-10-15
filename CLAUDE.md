# micros_backend

API de la app de ubicación de micros escolares (Node 20+, Express 5, TypeScript, Prisma con MySQL 8, Zod, date-fns, Socket.IO).

## Forma de trabajo

- Una rama por cambio, creada desde `main` (por ejemplo `feature/alta-de-micros`, `fix/validacion-paradas`).
- Nunca commitear directo a `main`: todo entra por PR.
- Un PR se mergea solo con el CI en verde (lint, typecheck, tests y build).
- Todo cambio de comportamiento trae su test.
- Nombres de código en español: variables, funciones, archivos, rutas y modelos (`obtenerSalud`, `rutasSalud`, `manejadorErrores`). Las palabras propias de las librerías (`req`, `res`, `app`) quedan como están.

## Comandos

- `npm run dev`: servidor con recarga
- `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`

## Estructura

- `src/app.ts` arma la app de Express (sin levantar el servidor, para poder testearla).
- `src/index.ts` levanta HTTP + Socket.IO.
- `src/controllers`, `src/routes`, `src/middleware`, `src/services`, `src/utils`.
- `tests/` con Jest + Supertest; `e2e/` para pruebas de punta a punta.
- La configuración se lee y valida con Zod en `src/utils/configuracion.ts`; las variables están documentadas en `.env.example`.
