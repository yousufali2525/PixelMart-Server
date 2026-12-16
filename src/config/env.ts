const REQUIRED_ENV = [
  "NODE_ENV",
  "PORT",
  "CLIENT_URL",
  "MONGODB_URI",
  "DB_NAME",
  "BETTER_AUTH_SECRET",
  "BETTER_AUTH_URL",
  "GOOGLE_CLIENT_ID",
  "GOOGLE_CLIENT_SECRET",
  "JWT_SECRET",
  "JWT_EXPIRES_IN",
  "STRIPE_SECRET_KEY",
  "STRIPE_WEBHOOK_SECRET",
  "AI_API_KEY",
  "AI_MODEL",
  "UPLOAD_DIR",
  "MAX_FILE_SIZE",
  "ADMIN_EMAIL",
  "ADMIN_PASSWORD",
] as const;

export const validateEnv = (): void => {
  const missing = REQUIRED_ENV.filter((key) => {
    const value = process.env[key];
    return typeof value !== "string" || value.trim() === "";
  });

  if (missing.length > 0) {
    throw new Error(
      `Missing required environment variables: ${missing.join(", ")}`
    );
  }
};
