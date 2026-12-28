import dotenv from 'dotenv';

dotenv.config();

function list(value: string | undefined): string[] {
  return (value || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

export const env = {
  port: process.env.PORT || 3000,
  nodeEnv: process.env.NODE_ENV || 'development',
  jwt: {
    accessSecret: process.env.JWT_ACCESS_SECRET || '',
    refreshSecret: process.env.JWT_REFRESH_SECRET || '',
    accessExpiresIn: process.env.JWT_ACCESS_EXPIRES_IN || '15m',
    refreshExpiresIn: process.env.JWT_REFRESH_EXPIRES_IN || '30d',
    // The web portal signs people out sooner than the mobile app.
    portalAccessExpiresIn: process.env.PORTAL_JWT_ACCESS_EXPIRES_IN || '15m',
    portalRefreshExpiresIn: process.env.PORTAL_JWT_REFRESH_EXPIRES_IN || '7d',
  },
  // Outgoing email (sign-in codes, portal password links). Any SMTP provider works:
  // Amazon SES, SendGrid, Mailgun, Brevo, Google Workspace, Microsoft 365...
  email: {
    smtpHost: process.env.SMTP_HOST || '',
    smtpPort: Number(process.env.SMTP_PORT || 587),
    smtpUser: process.env.SMTP_USER || '',
    smtpPassword: process.env.SMTP_PASSWORD || '',
    from: process.env.EMAIL_FROM || 'Zero Plastic <no-reply@example.org>',
  },
  // Azure Communication Services Email, only for the email to old Volunteers. Kept apart from the
  // sign-in emails above, so a problem here can't stop people signing in. Empty = that email is off.
  bulkEmail: {
    connectionString: (process.env.ACS_CONNECTION_STRING || '').trim(),
    // An address on the domain verified there, such as hello@news.example.org.
    from: (process.env.ACS_EMAIL_FROM || '').trim(),
    replyTo: (process.env.ACS_EMAIL_REPLY_TO || '').trim() || 'info@zeroplastic.lk',
  },
  // One ordinary Volunteer account that app store reviewers sign in to with a fixed 6-digit code,
  // because they can't receive our emails. Off unless both are set. Never use a real person's email.
  reviewAccount: {
    email: (process.env.REVIEW_ACCOUNT_EMAIL || '').trim().toLowerCase(),
    code: (process.env.REVIEW_ACCOUNT_CODE || '').trim(),
  },
  // OAuth client IDs the mobile app uses (comma-separated: iOS, Android, web).
  google: {
    clientIds: list(process.env.GOOGLE_CLIENT_IDS),
  },
  // Apple "Sign in with Apple" audiences: the iOS bundle id and/or Services ID.
  apple: {
    clientIds: list(process.env.APPLE_CLIENT_IDS),
  },
  portal: {
    // Base URL of the web portal; used to build "set your password" links.
    url: (process.env.PORTAL_URL || 'http://localhost:3001').replace(/\/+$/, ''),
  },
  // This API's own public address; used for shareable links (public Volunteer profiles).
  publicApiUrl: (process.env.PUBLIC_API_URL || 'https://api.zeroplasticmovement.org').replace(/\/+$/, ''),
  storage: {
    endpoint: process.env.STORAGE_ENDPOINT || '',
    region: process.env.STORAGE_REGION || 'auto',
    bucket: process.env.STORAGE_BUCKET || 'zeroplastic-media',
    accessKeyId: process.env.STORAGE_ACCESS_KEY_ID || '',
    secretAccessKey: process.env.STORAGE_SECRET_ACCESS_KEY || '',
    publicUrl: (process.env.STORAGE_PUBLIC_URL || '').replace(/\/+$/, ''),
    maxUploadBytes: Number(process.env.STORAGE_MAX_UPLOAD_MB || 5) * 1024 * 1024,
  },
  // Make.com scenario that writes the texts and posts to Facebook, LinkedIn, Instagram and the
  // websites. Its webhook address is a secret: whoever has it can post. Empty = publishing is off.
  make: {
    webhookUrl: (process.env.MAKE_WEBHOOK_URL || '').trim(),
  },
  push: {
    // Firebase service account JSON (the whole file, as one value). Empty = pushes are only logged.
    firebaseServiceAccount: process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '',
    // Apple push (iPhones). The APNs auth key (.p8 contents, or base64), its Key ID, the Apple
    // Team ID and the app's bundle ID(s). Empty key = iPhone pushes are only logged.
    apnsKey: process.env.APNS_KEY_P8 || '',
    apnsKeyId: (process.env.APNS_KEY_ID || '').trim(),
    apnsTeamId: (process.env.APNS_TEAM_ID || '').trim(),
    apnsBundleId: (process.env.APNS_BUNDLE_ID || '').trim() || 'lk.zeroplastic',
    apnsSandbox: process.env.APNS_SANDBOX === 'true',
  },
};

// Required in production. Everything provider-specific (database host, storage
// bucket, SMS) comes from these variables, so moving provider = new values here.
const REQUIRED = [
  'DATABASE_URL',
  'JWT_ACCESS_SECRET',
  'JWT_REFRESH_SECRET',
  'STORAGE_ENDPOINT',
  'STORAGE_ACCESS_KEY_ID',
  'STORAGE_SECRET_ACCESS_KEY',
  'STORAGE_PUBLIC_URL',
  'SMTP_HOST',
  'EMAIL_FROM',
  'PORTAL_URL',
];

export function missingRequiredEnv(source: NodeJS.ProcessEnv = process.env): string[] {
  return REQUIRED.filter((name) => !source[name]);
}
