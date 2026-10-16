# micros_backend

API de la app de ubicación de micros escolares. Node 20+, Express 5, TypeScript, Prisma 7 (MySQL 8), Zod y Socket.IO.

## Uso

```bash
cp .env.example .env
docker compose up -d      # MySQL 8 en el puerto 3307
npm install
npm run bd:migrar
npm run bd:sembrar
npm run dev
```

Scripts: `npm run lint`, `npm test`, `npm run test:bd` (necesita MySQL), `npm run build`, `npm start`.

Base de datos: `bd:migracion` (nueva migración), `bd:migrar`, `bd:sembrar`, `bd:resetear` (solo desarrollo: borra todo).

Endpoints: `GET /health`, `/api/auth/*`, `GET /api/perfil`, `/api/invitaciones`, `/api/admin/*` (empresas, franjas, suscripciones), `/api/camionetas`, `/api/destinos`, `/api/recorridos` (con paradas), `/api/pasajeros`, `/api/conductores`, `/api/padres`, `/api/suscripcion`, `/api/geocodificacion`, `GET /api/viajes`. El detalle y las reglas de acceso están en `CLAUDE.md`.

## Estructura

- `src/controllers`, `src/routes`, `src/middleware`, `src/services`, `src/utils`
- `prisma/`: esquema (23 tablas), migraciones y datos de ejemplo
- `tests`: tests unitarios y de integración (Jest + Supertest); `tests/bd` usa la base de test
- `e2e`: tests de punta a punta
