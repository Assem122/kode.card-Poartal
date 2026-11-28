import 'express-session';

declare module 'express-session' {
  interface SessionData {
    userId?: number;
    /// When this session was created, for the absolute timeout.
    startedAt?: number;
    csrfToken?: string;
  }
}
