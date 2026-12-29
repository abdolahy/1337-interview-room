/** Demo mode uses fictional accounts and separate demo_* tables. */
export const isDemo = env => env.DEMO_MODE === '1';

export const isIntraConfigured = env =>
  !isDemo(env)
  && Boolean(env.INTRA42_CLIENT_ID && env.INTRA42_CLIENT_SECRET && env.INTRA42_REDIRECT_URI);
