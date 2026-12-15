import { createApp } from './app';
import { loadEnv } from './config/env';

const env = loadEnv();

createApp().listen(env.PORT, () => {
  process.stdout.write(`MICROS API listening on port ${env.PORT}\n`);
});
