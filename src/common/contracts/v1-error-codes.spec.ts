import { lookupV1ErrorCode, getAllV1ErrorCodes, getV1ErrorPublicMessage, V1_ERROR_CODES, V1_ERROR_PUBLIC_MESSAGES } from './v1-error-codes';
import { apiV1Error, v1ErrorCodeAnchor, v1ErrorDocumentationUrl } from './api-v1.contract';

describe('V1 Error Code Registry', () => {
  it('looks up a known error code', () => {
    const def = lookupV1ErrorCode('RESOURCE_NOT_FOUND');
    expect(def).not.toBeNull();
    expect(def!.httpStatus).toBe(404);
    expect(def!.retryable).toBe(false);
  });

  it('registers the developer documentation not-found code used by documentation_url', () => {
    expect(lookupV1ErrorCode('DOC_NOT_FOUND')).toMatchObject({ httpStatus: 404, retryable: false });
    expect(v1ErrorDocumentationUrl('DOC_NOT_FOUND')).toBe('https://mdtbbs.cn/api/v1/docs/errors#doc-not-found');
  });

  it('registers stable codes emitted by the public V1 endpoints', () => {
    for (const code of [
      'CONTENT_REQUIRED', 'CONTENT_TOO_LARGE', 'INVALID_BLUEPRINT', 'INVALID_MAP',
      'LANLINK_UNAVAILABLE', 'LANLINK_UPSTREAM_INVALID', 'MESSAGING_DISABLED',
      'NOTICE_NOT_FOUND', 'REPLIES_UNAVAILABLE', 'RESOURCE_UPLOAD_DISABLED',
      'SEARCH_UNAVAILABLE', 'TERMS_ACCEPTANCE_REQUIRED', 'THIRD_PARTY_ACCESS_DISABLED', 'USER_BANNED',
    ]) {
      expect(lookupV1ErrorCode(code)).not.toBeNull();
    }
  });

  it('returns null for unknown codes', () => {
    expect(lookupV1ErrorCode('NONEXISTENT_CODE')).toBeNull();
  });

  it('returns all registered error codes', () => {
    const all = getAllV1ErrorCodes();
    expect(all.length).toBe(Object.keys(V1_ERROR_CODES).length);
    expect(all.length).toBeGreaterThan(10);
  });

  it('has unique codes', () => {
    const codes = getAllV1ErrorCodes().map(e => e.code);
    const unique = new Set(codes);
    expect(unique.size).toBe(codes.length);
  });

  it('registers stable Social Presence and Multiplayer error codes', () => {
    for (const code of [
      'FRIEND_REQUIRED', 'USER_BLOCKED', 'PRIVACY_DENIED', 'PRESENCE_CONNECTION_NOT_FOUND',
      'SESSION_NOT_FOUND', 'SESSION_FULL', 'PEER_RESUME_INVALID', 'CANDIDATE_LIMIT_REACHED',
      'INVITE_EXPIRED', 'JOIN_REQUEST_EXPIRED', 'JOIN_INTENT_CONSUMED', 'RELAY_UNAVAILABLE',
      'CLIENT_CAPABILITY_NOT_APPROVED', 'RATE_LIMITED',
    ]) expect(lookupV1ErrorCode(code)).not.toBeNull();
  });

  it('registers the LanLink quick-code lifetime error codes', () => {
    expect(lookupV1ErrorCode('LANLINK_QUICK_CODE_EXPIRED')).toMatchObject({ httpStatus: 410, retryable: false });
    expect(lookupV1ErrorCode('LANLINK_QUICK_CODE_ALREADY_USED')).toMatchObject({ httpStatus: 410, retryable: false });
  });

  it('registers stable Cloud Saves API error codes', () => {
    for (const code of ['CLOUD_SAVES_DISABLED', 'SAVE_NOT_FOUND', 'SAVE_QUOTA_EXCEEDED', 'SAVE_CONFLICT',
      'SAVE_BASE_SNAPSHOT_INVALID', 'SAVE_UPLOAD_CHECKSUM_MISMATCH', 'SAVE_CURRENT_SNAPSHOT_DELETE_FORBIDDEN',
      'SAVE_STORAGE_UNAVAILABLE', 'SAVE_INVALID_HASH', 'SAVE_INVALID_METADATA']) {
      expect(lookupV1ErrorCode(code)).not.toBeNull();
    }
  });

  it('registers stable Squad Saves API error codes', () => {
    for (const code of [
      'SQUADS_DISABLED', 'SQUAD_NOT_FOUND', 'SQUAD_PERMISSION_DENIED', 'SQUAD_OWNER_QUOTA_EXCEEDED',
      'SQUAD_SAVE_LEASE_HELD', 'SQUAD_SAVE_LEASE_STALE', 'SQUAD_SAVE_LEASE_REQUIRED', 'SQUAD_TAKEOVER_FORBIDDEN',
      'SQUAD_TRANSFER_QUOTA_EXCEEDED', 'SQUAD_SAVE_CONFLICT', 'SQUAD_SAVE_BLOB_MISSING',
      'SQUAD_OWNER_CHANGED',
    ]) expect(lookupV1ErrorCode(code)).not.toBeNull();
  });

  it('all codes have required fields', () => {
    for (const def of getAllV1ErrorCodes()) {
      expect(def.code).toBeTruthy();
      expect(def.httpStatus).toBeGreaterThanOrEqual(0);
      expect(typeof def.retryable).toBe('boolean');
      expect(def.defaultMessage).toBeTruthy();
      expect(def.description).toBeTruthy();
    }
  });
});

describe('Public V1 error documentation links', () => {
  it('derives stable anchors and additive documentation URLs from error codes', () => {
    expect(v1ErrorCodeAnchor('RATE_LIMITED')).toBe('rate-limited');
    expect(v1ErrorDocumentationUrl('RESOURCE_NOT_FOUND'))
      .toBe('https://mdtbbs.cn/api/v1/docs/errors#resource-not-found');
    expect(apiV1Error('RATE_LIMITED', 'too many requests', true, [], 'req-1').error.documentation_url)
      .toBe('https://mdtbbs.cn/api/v1/docs/errors#rate-limited');
  });
});

describe('V1 public error message language', () => {
  it('never answers a public client with the registry default message', () => {
    // The registry's `defaultMessage` is operator-facing and written in the
    // repository's primary language. Public V1 responses must not use it, or an
    // English site renders Chinese in the UI for every untranslated failure.
    for (const definition of getAllV1ErrorCodes()) {
      expect(getV1ErrorPublicMessage(definition.code)).not.toBe(definition.defaultMessage);
    }
  });

  it('gives every registered code non-empty public copy', () => {
    for (const definition of getAllV1ErrorCodes()) {
      const message = getV1ErrorPublicMessage(definition.code);
      expect(typeof message).toBe('string');
      expect(message.length).toBeGreaterThan(0);
    }
  });

  it('replaces a machine code sent as the message', () => {
    // Multiplayer and cloud-save services raise `{ code, message: code }`.
    // The transport resolves the public copy instead of echoing the code back.
    const body = apiV1Error('SESSION_FULL', 'SESSION_FULL', false, [], 'req-1');
    expect(body.error.code).toBe('SESSION_FULL');
    expect(body.error.message).toBe(getV1ErrorPublicMessage('SESSION_FULL'));
    expect(body.error.message).not.toBe(body.error.code);
  });

  it('keeps caller-specific prose when the caller supplies it', () => {
    const body = apiV1Error('RESOURCE_NOT_FOUND', 'Resource 42 was archived last week.', false, [], 'req-2');
    expect(body.error.message).toBe('Resource 42 was archived last week.');
  });

  it('falls back to the code for an unregistered code', () => {
    expect(getV1ErrorPublicMessage('NOT_A_REAL_CODE')).toBe('NOT_A_REAL_CODE');
  });

  it('keeps Chinese out of the public message table', () => {
    for (const [code, message] of Object.entries(V1_ERROR_PUBLIC_MESSAGES)) {
      expect({ code, hasChinese: /[\u4e00-\u9fff]/.test(message) }).toEqual({ code, hasChinese: false });
    }
  });

  it('translates every registered code', () => {
    const missing = getAllV1ErrorCodes()
      .map((definition) => definition.code)
      .filter((code) => V1_ERROR_PUBLIC_MESSAGES[code] === undefined);
    expect(missing).toEqual([]);
  });
});
