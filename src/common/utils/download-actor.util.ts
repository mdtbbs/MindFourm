import { createHmac } from 'crypto';

/**
 * Pseudonymous actor identity for the download ledger, shared by every entry
 * point that records a grant or a completion.
 *
 * Both dedup keys are built from this string — grant rows compare
 * `(file, actorKey)` in `download_grant_dedup`, and completion rows compare
 * `(file, actorKey, minute)` through `uq_download_events_dedup_bucket`. Two
 * routes must therefore derive the *same* string for the same visitor,
 * otherwise one visitor downloading one file through two routes is counted
 * twice.
 *
 * Authenticated users identify by their account. Anonymous visitors identify
 * as `ipua:<client ip>:<user-agent>`, with the agent cut to the 80 characters
 * the event column stores. This value is only an in-process identity: every
 * persistence path first turns it into `saltedDownloadActorKey()` (an
 * HMAC-SHA256 digest keyed by a server-side secret), so neither the raw IP/UA
 * nor a guessable unsalted hash is stored or derived into `dedup_key`.
 */
export function downloadActorKey(
  userId: number | string | null | undefined,
  clientIp: string | null | undefined,
  userAgent: string | null | undefined,
): string {
  const id = Number(userId);
  if (Number.isSafeInteger(id) && id > 0) return `user:${id}`;
  return `ipua:${String(clientIp || '').trim() || 'unknown'}:${String(userAgent || '').slice(0, 80)}`;
}

const DEVELOPMENT_FALLBACK_SALT = 'development-only-download-actor-salt';

/**
 * Server-side secret used to make persisted download actor digests
 * non-reversible without the deployment secret.
 *
 * Source order:
 * 1. `DOWNLOAD_ACTOR_SALT` — dedicated secret, recommended for production.
 *    Rotating it changes every derived dedup key (see docs/production-deployment.md).
 * 2. `MOBILE_AUTH_REFRESH_HMAC_SECRET` — already required in production, so
 *    deployments predating `DOWNLOAD_ACTOR_SALT` remain protected without a
 *    config change.
 * 3. A fixed development-only fallback outside production; startup validation
 *    refuses production without one of the secrets above.
 */
export function downloadActorSalt(): string {
  const configured = process.env.DOWNLOAD_ACTOR_SALT?.trim()
    || process.env.MOBILE_AUTH_REFRESH_HMAC_SECRET?.trim();
  if (configured) return configured;
  if (process.env.NODE_ENV === 'production') {
    throw new Error('DOWNLOAD_ACTOR_SALT or MOBILE_AUTH_REFRESH_HMAC_SECRET must be configured in production');
  }
  return DEVELOPMENT_FALLBACK_SALT;
}

/**
 * Salted, one-way digest of an actor key. `DownloadGrantService` and
 * `DownloadEventsService` use this before folding the actor into a persisted
 * `dedup_key`, so a database row plus a known IP/UA cannot be matched without
 * the server-side salt.
 */
export function saltedDownloadActorKey(actorKey: string, salt: string = downloadActorSalt()): string {
  return createHmac('sha256', salt).update(actorKey).digest('hex');
}
