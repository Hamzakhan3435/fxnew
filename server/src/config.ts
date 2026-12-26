import { z } from "zod";

const optional = z.string().optional().transform((v) => (v && v.trim() ? v.trim() : undefined));

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  HOST: z.string().default("0.0.0.0"),
  DATABASE_URL: z.string().min(1),
  SUPABASE_URL: z.string().url().optional(),
  SUPABASE_ANON_KEY: optional,
  SUPABASE_SERVICE_ROLE_KEY: optional,
  CORS_ORIGIN: z.string().default("http://localhost:5173"),
  SITE_URL: z.string().url().default("http://localhost:5173"),
  CLOUDINARY_CLOUD_NAME: optional,
  CLOUDINARY_API_KEY: optional,
  CLOUDINARY_API_SECRET: optional,
  CLOUDINARY_UPLOAD_FOLDER: z.string().default("meridian-fx"),
  MAX_IMAGE_BYTES: z.coerce.number().int().min(1024).default(5_242_880),
  BLS_API_KEY: optional,
  BEA_API_KEY: optional,
  INGESTION_USER_AGENT: z.string().default("MeridianFX/1.0"),
  INGESTION_INTERVAL_MINUTES: z.coerce.number().int().min(5).default(60),
  STALE_AFTER_HOURS: z.coerce.number().min(1).default(26),
  CACHE_TTL_SECONDS: z.coerce.number().int().min(0).default(60),
  PRICE_FEED_PROVIDER: optional,
  CLIENT_DIST_PATH: z.string().default("../client/dist"),
  CRON_SECRET: optional,
  // Public AdSense values (not secrets). Read at runtime so container
  // deployments can enable ads from Vercel env vars + redeploy, without
  // depending on VITE_* build args being passed to the Docker build.
  VITE_ADS_ENABLED: optional,
  VITE_ADSENSE_CLIENT_ID: optional,
  VITE_ADSENSE_SLOT_HEADER: optional,
  VITE_ADSENSE_SLOT_SIDEBAR: optional,
  VITE_ADSENSE_SLOT_INFEED: optional,
  VITE_ADSENSE_SLOT_MOBILE: optional
});

export type Config = z.infer<typeof schema>;
export const config: Config = schema.parse(process.env);
export const cloudinaryConfigured = Boolean(
  config.CLOUDINARY_CLOUD_NAME && config.CLOUDINARY_API_KEY && config.CLOUDINARY_API_SECRET
);
export const priceFeedConfigured = Boolean(config.PRICE_FEED_PROVIDER);
