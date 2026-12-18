import { z } from 'zod';

const envSchema = z.object({
  VITE_API_URL: z.url().default('http://localhost:3000'),
  VITE_MAP_TILES_URL: z.string().default('https://tile.openstreetmap.org/{z}/{x}/{y}.png'),
  VITE_MAP_ATTRIBUTION: z
    .string()
    .default('&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'),
});

const env = envSchema.parse(import.meta.env);

export const config = {
  apiUrl: `${env.VITE_API_URL}/api/v1`,
  mapTilesUrl: env.VITE_MAP_TILES_URL,
  mapAttribution: env.VITE_MAP_ATTRIBUTION,
};
