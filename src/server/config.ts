import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const EnvSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  GEMINI_API_KEY: z.string().min(1, 'GEMINI_API_KEY is required in .env'),
  GEMINI_LIVE_MODEL: z
    .string()
    .default('gemini-2.5-flash-native-audio-preview-12-2025'),
  ESPOCRM_URL: z
    .string()
    .url()
    .default('https://demo.us.espocrm.com/?l=en_US#'),
  VIEWPORT_WIDTH: z.coerce.number().int().default(1280),
  VIEWPORT_HEIGHT: z.coerce.number().int().default(800),
  MAX_CONCURRENT_SESSIONS: z.coerce.number().int().min(1).max(10).default(2),
  SESSION_IDLE_TIMEOUT_MS: z.coerce.number().int().min(30_000).default(300_000),
  KEEPALIVE_URL: z.string().url().optional(),
  KEEPALIVE_INTERVAL_MS: z.coerce.number().int().min(60_000).default(12 * 60 * 1000)
});

export type AppConfig = z.infer<typeof EnvSchema>;

export const config: AppConfig = EnvSchema.parse({
  PORT: process.env.PORT,
  NODE_ENV: process.env.NODE_ENV,
  GEMINI_API_KEY: process.env.GEMINI_API_KEY?.trim(),
  GEMINI_LIVE_MODEL: process.env.GEMINI_LIVE_MODEL?.trim() || undefined,
  ESPOCRM_URL: process.env.ESPOCRM_URL?.trim() || undefined,
  VIEWPORT_WIDTH: process.env.VIEWPORT_WIDTH,
  VIEWPORT_HEIGHT: process.env.VIEWPORT_HEIGHT,
  MAX_CONCURRENT_SESSIONS: process.env.MAX_CONCURRENT_SESSIONS,
  SESSION_IDLE_TIMEOUT_MS: process.env.SESSION_IDLE_TIMEOUT_MS,
  KEEPALIVE_URL:
    process.env.KEEPALIVE_URL?.trim() ||
    process.env.RENDER_EXTERNAL_URL?.trim() ||
    undefined,
  KEEPALIVE_INTERVAL_MS: process.env.KEEPALIVE_INTERVAL_MS
});
