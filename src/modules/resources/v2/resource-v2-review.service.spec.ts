import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { createHash } from 'crypto';
import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import { ResourceV2ReviewService } from './resource-v2-review.service';
import { ResourceStorageService } from '../resource-storage.service';

const ids = {
  resource: '10000000-0000-4000-8000-000000000001',
  version: '20000000-0000-4000-8000-000000000001',
};

type HarnessOptions = {
  ownerId?: number;
  memberRole?: string | null;
  staffRole?: string;
  versionStatus?: string;
  kind?: string;
  resourceStatus?: string;
  visibility?: string;
  findingSeverity?: string;
  versionChannel?: string;
  versionFilePath?: string | null;
  resFile?: boolean;
  publicResource?: boolean;
};

function createHarness(options: HarnessOptions = {}) {
  const ownerId = options.ownerId ?? 10;
  // `committed` only flips to true once the transaction callback resolves, so tests can tell
  // "inside the transaction" apart from "after commit".
  const state = {
    versionStatus: options.versionStatus ?? 'published', reviewEvents: 0, operationLogs: 0, committed: false,
    committedInsideTransaction: [] as boolean[],
  };
  const payload = Buffer.from('release payload');
  let transactionTail: Promise<void> = Promise.resolve();
  const managerQuery = jest.fn(async (sql: string, parameters: any[] = []) => execute(sql, parameters));
  const outerQuery = jest.fn(async (sql: string, parameters: any[] = []) => execute(sql, parameters));
  const manager = { query: managerQuery };
  const dataSource: any = {
    query: outerQuery,
    transaction: jest.fn(async (callback: (manager: any) => Promise<unknown>) => {
      let unlock!: () => void;
      const previous = transactionTail;
      transactionTail = new Promise<void>((resolve) => { unlock = resolve; });
      await previous;
      const snapshot = { ...state };
      try {
        // Positive timing-oracle sample: while the transaction callback is
        // running, the commit flag must still be false. If the harness ever
        // sets `committed = true` before invoking the callback (which would
        // make an in-transaction notification look post-commit), this records
        // `true` and the timing test below turns red.
        state.committedInsideTransaction.push(state.committed);
        const result = await callback(manager);
        state.committed = true;
        return result;
      } catch (error) { Object.assign(state, snapshot); state.committed = false; throw error; }
      finally { unlock(); }
    }),
  };
  const storage = {
    readQuarantinedFile: jest.fn().mockResolvedValue(payload),
    preparePromotion: jest.fn(async (sourcePath: string) => ({
      sourcePath: path.resolve(sourcePath),
      targetPath: '/uploads/resources/release.jar',
      createdTarget: true,
    })),
    removeQuarantinedFile: jest.fn().mockResolvedValue(true),
  };
  const notifications = { create: jest.fn().mockResolvedValue({ id: 1 }) };
  const res = {
    getObject: jest.fn().mockResolvedValue({ public_id: 'res-object', state: 'verified', size_bytes: payload.length,
      sha256: createHash('sha256').update(payload).digest('hex'), mime_type: 'application/java-archive' }),
    createBinding: jest.fn().mockResolvedValue({ id: 'binding-1' }),
  };
  const subscriptions = { notifyResourceUpdate: jest.fn().mockResolvedValue(undefined) };
  const service = new ResourceV2ReviewService(dataSource, storage as any, notifications as any, res as any, undefined, subscriptions as any);

  function execute(sql: string, parameters: any[] = []): any {
    if (sql.includes('FROM resources') && sql.includes('WHERE public_id=?')) {
      // Mirror the production column set exactly: the mock row may only carry columns that the
      // real SELECT asks for, so a column that exists here but not in the SQL fails loudly.
      // The subscriber notification renders `title`, so a mock-only `title` would hide a
      // production "undefined" regression (see the accept-side assertion below).
      const full = { id: 7, public_id: ids.resource, user_id: ownerId, resource_kind: options.kind || 'mod', title: 'A Mod Release', status: options.resourceStatus || 'approved', is_public: options.publicResource === false ? 0 : 1, visibility: options.visibility || 'public' };
      if (parameters[0] !== ids.resource) return [];
      return [Object.fromEntries(Object.entries(full).filter(([column]) => new RegExp(`(?:SELECT|,)\\s*${column}\\s*(?:,|FROM)`).test(sql)))];
    }
    if (sql.includes('FROM resource_members')) {
      return options.memberRole ? [{ role: options.memberRole }] : [];
    }
    if (sql.includes('FROM users WHERE id=?')) return [{ username: 'reviewer', role: options.staffRole || 'member' }];
    if (sql.includes('FROM resource_versions') && sql.includes('WHERE resource_id=? AND public_id=?')) {
      return parameters[1] === ids.version && state.versionStatus !== 'missing'
        && (!sql.includes("status='published'") || state.versionStatus === 'published')
        ? [{ id: 17, resource_id: 7, public_id: ids.version, status: state.versionStatus, version: '1.0.0', release_channel: options.versionChannel || 'release', file_path: options.versionFilePath === undefined ? '/uploads/.quarantine/resources/release.jar' : options.versionFilePath, file_name: 'release.jar', file_size: payload.length, mime_type: 'application/java-archive', content_hash: createHash('sha256').update(payload).digest('hex') }]
        : [];
    }
    if (sql.includes("FROM resource_files WHERE resource_version_id=? AND storage_backend='res'")) return options.resFile ? [{
      id: 22, public_id: 'file-owner', provider_object_id: 'res-object', provider_binding_id: 'binding-1',
      size_bytes: payload.length, content_hash: createHash('sha256').update(payload).digest('hex'),
      mime_type: 'application/java-archive', integrity_status: 'verified',
    }] : [];
    if (sql.startsWith('UPDATE resource_versions SET status=')) state.versionStatus = String(parameters[0]);
    if (sql.includes('FROM resource_analysis_runs') && sql.includes('findings_json')) {
      return [{ id: 21, parser_version: 'analyzer-3.2', findings_json: [
        { code: 'missing-dependency', severity: options.findingSeverity || 'WARNING', message: 'Dependency cannot be resolved.' },
        { code: 'unsafe-code', severity: 'ERROR' },
      ] }];
    }
    if (sql.includes('SELECT parser_version FROM resource_analysis_runs')) return [{ parser_version: 'analyzer-3.2' }];
    if (sql.includes('SELECT override.reason')) return [{ reason: 'Known false positive', created_at: new Date('2026-10-05T00:00:00Z'), actor: 'owner-user' }];
    if (sql.includes('SELECT created_at FROM resource_review_annotations')) return [{ created_at: new Date('2026-10-05T01:00:00Z') }];
    if (sql.includes('SELECT id FROM resource_review_events')) return [{ id: 45 }];
    if (sql.includes('FROM resource_review_events event')) return [{
      event_type: 'analysis_finding_ignored', result: 'ignored',
      reason: JSON.stringify({ finding_key: 'missing-dependency', reason: 'Known false positive', parser_version: 'analyzer-3.2' }),
      created_at: new Date('2026-10-05T00:00:00Z'), actor_name: 'owner-user',
      version_public_id: ids.version, latest_parser_version: 'analyzer-3.2',
      field_path: null, annotation_severity: null, annotation_body: null,
    }];
    if (sql.startsWith('DELETE FROM resource_analysis_overrides')) return [{ affectedRows: 1 }];
    if (sql.startsWith('INSERT INTO resource_review_events')) {
      if (String(parameters[3] || '').startsWith('version_review_')) state.reviewEvents += 1;
      return { insertId: 45 };
    }
    if (sql.startsWith('INSERT INTO resource_review_annotations')) return { affectedRows: 1 };
    if (sql.startsWith('INSERT INTO resource_analysis_overrides')) return { affectedRows: 1 };
    if (sql.startsWith('INSERT INTO operation_logs')) { state.operationLogs += 1; return { affectedRows: 1 }; }
    return [];
  }

  return { service, dataSource, managerQuery, outerQuery, storage, notifications, subscriptions, state, res };
}

describe('ResourceV2ReviewService', () => {
  it('does not allow an upload_pending metadata draft to enter moderation', async () => {
    const { service, res, storage } = createHarness({ versionStatus: 'upload_pending', staffRole: 'moderator' });
    await expect(service.reviewVersion(ids.resource, ids.version, 30, { action: 'approve' }))
      .rejects.toBeInstanceOf(BadRequestException);
    expect(res.getObject).not.toHaveBeenCalled();
    expect(storage.preparePromotion).not.toHaveBeenCalled();
  });

  it('publishes only pending versions, prepares and verifies the binary, advances latest, and keeps one stable recommendation', async () => {
    const { service, managerQuery, storage, notifications } = createHarness({ versionStatus: 'pending_review', staffRole: 'moderator' });

    const result = await service.reviewVersion(ids.resource, ids.version, 30, { action: 'approve' });

    expect(result).toMatchObject({ status: 'published', recommended: true, version_public_id: ids.version });
    expect(storage.readQuarantinedFile).toHaveBeenCalledWith('/uploads/.quarantine/resources/release.jar', 120 * 1024 * 1024);
    expect(storage.preparePromotion).toHaveBeenCalledWith('/uploads/.quarantine/resources/release.jar');
    expect(storage.removeQuarantinedFile).toHaveBeenCalledWith('/uploads/.quarantine/resources/release.jar');
    expect(storage.removeQuarantinedFile.mock.invocationCallOrder[0]).toBeGreaterThan(
      managerQuery.mock.invocationCallOrder[managerQuery.mock.invocationCallOrder.length - 1],
    );
    expect(managerQuery).toHaveBeenCalledWith(expect.stringContaining('UPDATE resource_versions SET recommended=0'), [7, 17]);
    expect(managerQuery).toHaveBeenCalledWith(expect.stringContaining("status='pending_review'"), expect.arrayContaining(['published', 1, 30, null, '/uploads/resources/release.jar', 7, 17]));
    expect(managerQuery).toHaveBeenCalledWith(expect.stringContaining('UPDATE resources SET latest_published_version_id=?'), expect.arrayContaining([17, 7]));
    expect(managerQuery).not.toHaveBeenCalledWith(expect.stringContaining("status=CASE WHEN status='pending'"), expect.any(Array));
    expect(managerQuery).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO resource_review_events'), expect.any(Array));
    expect(managerQuery).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO operation_logs'), expect.any(Array));
    expect(notifications.create).toHaveBeenCalledWith(expect.objectContaining({ user_id: 10, type: 'system' }));
  });

  it('publishes beta versions without changing the stable recommendation', async () => {
    const { service, managerQuery } = createHarness({ versionStatus: 'pending_review', staffRole: 'admin', versionChannel: 'beta' });
    const result = await service.reviewVersion(ids.resource, ids.version, 30, { action: 'approve' });
    expect(result).toMatchObject({ status: 'published', recommended: false });
    expect(managerQuery).not.toHaveBeenCalledWith(expect.stringContaining('SET recommended=0'), expect.any(Array));
    expect(managerQuery).toHaveBeenCalledWith(expect.stringContaining('recommended=?'), expect.arrayContaining(['published', 0]));
  });

  it('treats the stable compatibility channel as the single recommended release', async () => {
    const { service, managerQuery } = createHarness({ versionStatus: 'pending_review', staffRole: 'moderator', versionChannel: 'stable' });
    const result = await service.reviewVersion(ids.resource, ids.version, 30, { action: 'approve' });
    expect(result).toMatchObject({ status: 'published', recommended: true });
    expect(managerQuery).toHaveBeenCalledWith(expect.stringContaining('UPDATE resource_versions SET recommended=0'), [7, 17]);
  });

  it('approves a fileless version even when local file storage is unavailable', async () => {
    const harness = createHarness({ versionStatus: 'pending_review', staffRole: 'moderator', versionFilePath: null });
    const service = new ResourceV2ReviewService(harness.dataSource, undefined, harness.notifications as any);

    await expect(service.reviewVersion(ids.resource, ids.version, 30, { action: 'approve' }))
      .resolves.toMatchObject({ status: 'published', recommended: true });
    expect(harness.storage.readQuarantinedFile).not.toHaveBeenCalled();
    expect(harness.state.reviewEvents).toBe(1);
  });

  it.each([
    ['reject', 'rejected'],
    ['request_changes', 'changes_requested'],
  ] as const)('%s leaves the binary private and records the reason', async (action, status) => {
    const { service, managerQuery, storage } = createHarness({ versionStatus: 'pending_review', staffRole: 'moderator' });
    const result = await service.reviewVersion(ids.resource, ids.version, 30, { action, reason: 'Please correct the release notes.' });
    expect(result).toMatchObject({ status, recommended: false, published_at: null });
    expect(storage.readQuarantinedFile).not.toHaveBeenCalled();
    expect(storage.preparePromotion).not.toHaveBeenCalled();
    expect(storage.removeQuarantinedFile).not.toHaveBeenCalled();
    expect(managerQuery).toHaveBeenCalledWith(expect.stringContaining('reviewed_by_user_id'), expect.arrayContaining([status, 0, 30, 'Please correct the release notes.']));
    expect(managerQuery).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO resource_review_events'), expect.any(Array));
  });

  it('restricts version review to staff and refuses a version that is no longer pending', async () => {
    const member = createHarness({ versionStatus: 'pending_review', staffRole: 'member' });
    await expect(member.service.reviewVersion(ids.resource, ids.version, 30, { action: 'approve' })).rejects.toBeInstanceOf(ForbiddenException);
    const alreadyPublished = createHarness({ versionStatus: 'published', staffRole: 'moderator' });
    await expect(alreadyPublished.service.reviewVersion(ids.resource, ids.version, 30, { action: 'approve' })).rejects.toBeInstanceOf(BadRequestException);
  });

  it.each([
    ['wrong size', Buffer.from('wrong size')],
    ['wrong SHA256', Buffer.from('x'.repeat(Buffer.byteLength('release payload')))],
  ])('rejects a quarantined file with %s before copying it', async (_description, bytes) => {
    const { service, storage } = createHarness({ versionStatus: 'pending_review', staffRole: 'moderator' });
    storage.readQuarantinedFile.mockResolvedValue(bytes as Buffer);

    await expect(service.reviewVersion(ids.resource, ids.version, 30, { action: 'approve' }))
      .rejects.toBeInstanceOf(BadRequestException);

    expect(storage.preparePromotion).not.toHaveBeenCalled();
    expect(storage.removeQuarantinedFile).not.toHaveBeenCalled();
  });

  it('keeps quarantine intact across a database rollback and retries publication from the same source', async () => {
    const previousRoot = process.env.RESOURCE_UPLOAD_ROOT;
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'mindfourm-review-rollback-'));
    process.env.RESOURCE_UPLOAD_ROOT = root;
    const sourcePath = path.join(root, '.quarantine', 'resources', 'release.jar');
    const targetPath = path.join(root, 'resources', 'release.jar');
    const payload = Buffer.from('release payload');
    await fs.mkdir(path.dirname(sourcePath), { recursive: true });
    await fs.writeFile(sourcePath, payload);

    const state = {
      versionStatus: 'pending_review',
      versionFilePath: sourcePath,
      resourceFilePath: sourcePath,
      latestVersionId: null as number | null,
      reviewEvents: 0,
      operationLogs: 0,
    };
    let failNextOperationLog = true;
    const execute = async (sql: string, parameters: any[] = []): Promise<any> => {
      if (sql.includes('FROM resources') && sql.includes('WHERE public_id=?')) {
        return [{ id: 7, public_id: ids.resource, user_id: 10, resource_kind: 'mod', status: 'approved' }];
      }
      if (sql.includes('FROM users WHERE id=?')) return [{ username: 'reviewer', role: 'moderator' }];
      if (sql.includes('FROM resource_versions') && sql.includes('WHERE resource_id=? AND public_id=?')) {
        return [{ id: 17, resource_id: 7, public_id: ids.version, status: state.versionStatus,
          version: '1.0.0', release_channel: 'release', file_path: state.versionFilePath,
          file_name: 'release.jar', file_size: payload.length, mime_type: 'application/java-archive',
          content_hash: createHash('sha256').update(payload).digest('hex') }];
      }
      if (sql.startsWith('UPDATE resource_versions SET recommended=0')) return { affectedRows: 1 };
      if (sql.includes("FROM resource_files WHERE resource_version_id=? AND storage_backend='res'")) return [];
      if (sql.startsWith('UPDATE resource_versions SET status=')) {
        state.versionStatus = String(parameters[0]);
        if (sql.includes(',file_path=?')) state.versionFilePath = String(parameters[4]);
        return { affectedRows: 1 };
      }
      if (sql.startsWith('UPDATE resource_files SET storage_key=?')) {
        state.resourceFilePath = String(parameters[0]);
        return { affectedRows: 1 };
      }
      if (sql.startsWith('UPDATE resources SET latest_published_version_id=?')) {
        state.latestVersionId = Number(parameters[0]);
        if (sql.includes('file_path=?')) state.resourceFilePath = String(parameters[1]);
        return { affectedRows: 1 };
      }
      if (sql.startsWith('INSERT INTO resource_review_events')) { state.reviewEvents += 1; return { insertId: 45 }; }
      if (sql.startsWith('INSERT INTO operation_logs')) {
        if (failNextOperationLog) { failNextOperationLog = false; throw new Error('operation log insert failed'); }
        state.operationLogs += 1;
        return { affectedRows: 1 };
      }
      if (sql.includes('FROM resource_members')) return [];
      return [];
    };
    const manager = { query: jest.fn(execute) };
    const dataSource: any = {
      query: jest.fn(execute),
      transaction: jest.fn(async (callback: (manager: any) => Promise<unknown>) => {
        const snapshot = { ...state };
        try { return await callback(manager); }
        catch (error) { Object.assign(state, snapshot); throw error; }
      }),
    };
    const storage = new ResourceStorageService({ get: jest.fn().mockResolvedValue('resources') } as any);
    const prepareSpy = jest.spyOn(storage, 'preparePromotion');
    const service = new ResourceV2ReviewService(dataSource, storage, { create: jest.fn().mockResolvedValue({ id: 1 }) } as any);

    try {
      await expect(service.reviewVersion(ids.resource, ids.version, 30, { action: 'approve' }))
        .rejects.toThrow('operation log insert failed');
      expect(state).toMatchObject({
        versionStatus: 'pending_review', versionFilePath: sourcePath,
        resourceFilePath: sourcePath, latestVersionId: null, reviewEvents: 0, operationLogs: 0,
      });
      await expect(fs.readFile(sourcePath)).resolves.toEqual(payload);
      await expect(fs.readFile(targetPath)).resolves.toEqual(payload);

      await expect(service.reviewVersion(ids.resource, ids.version, 30, { action: 'approve' }))
        .resolves.toMatchObject({ status: 'published', recommended: true });

      expect(prepareSpy).toHaveBeenCalledTimes(2);
      await expect(prepareSpy.mock.results[0].value).resolves.toMatchObject({ createdTarget: true });
      await expect(prepareSpy.mock.results[1].value).resolves.toMatchObject({ createdTarget: false });
      expect(state).toMatchObject({
        versionStatus: 'published', versionFilePath: targetPath,
        resourceFilePath: targetPath, latestVersionId: 17, reviewEvents: 1, operationLogs: 1,
      });
      await expect(fs.readFile(sourcePath)).rejects.toMatchObject({ code: 'ENOENT' });
      await expect(fs.readFile(targetPath)).resolves.toEqual(payload);
    } finally {
      if (previousRoot === undefined) delete process.env.RESOURCE_UPLOAD_ROOT;
      else process.env.RESOURCE_UPLOAD_ROOT = previousRoot;
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('does not fail an approved publish when quarantine cleanup fails', async () => {
    const { service, state, storage } = createHarness({ versionStatus: 'pending_review', staffRole: 'moderator' });
    const warning = jest.spyOn((service as any).logger, 'warn').mockImplementation(() => undefined);
    storage.removeQuarantinedFile.mockRejectedValue(new Error('disk cleanup unavailable'));

    await expect(service.reviewVersion(ids.resource, ids.version, 30, { action: 'approve' }))
      .resolves.toMatchObject({ status: 'published' });

    expect(state.versionStatus).toBe('published');
    expect(state.reviewEvents).toBe(1);
    expect(state.operationLogs).toBe(1);
    expect(warning).toHaveBeenCalledWith(expect.stringContaining('disk cleanup unavailable'));
    expect(storage.removeQuarantinedFile).toHaveBeenCalledTimes(1);
  });

  it('serializes concurrent approvals so only one publishes, audits, records, and notifies', async () => {
    const { service, state, storage, notifications } = createHarness({ versionStatus: 'pending_review', staffRole: 'moderator' });
    let releasePreparations!: () => void;
    const bothPrepared = new Promise<void>((resolve) => { releasePreparations = resolve; });
    storage.preparePromotion.mockImplementation(async (sourcePath: string) => {
      if (storage.preparePromotion.mock.calls.length === 2) releasePreparations();
      await bothPrepared;
      return { sourcePath: path.resolve(sourcePath), targetPath: '/uploads/resources/release.jar', createdTarget: true };
    });

    const [first, second] = await Promise.allSettled([
      service.reviewVersion(ids.resource, ids.version, 30, { action: 'approve' }),
      service.reviewVersion(ids.resource, ids.version, 31, { action: 'approve' }),
    ]);

    expect([first, second].filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    const rejected = [first, second].find((result) => result.status === 'rejected') as PromiseRejectedResult;
    expect(rejected.reason).toBeInstanceOf(BadRequestException);
    expect(state.versionStatus).toBe('published');
    expect(state.reviewEvents).toBe(1);
    expect(state.operationLogs).toBe(1);
    expect(storage.preparePromotion).toHaveBeenCalledTimes(2);
    expect(storage.removeQuarantinedFile).toHaveBeenCalledTimes(1);
    expect(notifications.create).toHaveBeenCalledTimes(1);
  });

  it('sets an ignore only for a matching warning on a published version and preserves actor/parser context', async () => {
    const { service, managerQuery } = createHarness();

    const result = await service.setFindingIgnore(ids.resource, ids.version, 10, {
      finding_key: 'missing-dependency', reason: 'Known false positive',
    });

    expect(result).toMatchObject({
      resource_public_id: ids.resource,
      version_public_id: ids.version,
      finding_key: 'missing-dependency', severity: 'WARNING', ignored: true,
      reason: 'Known false positive', actor: 'owner-user', parser_version: 'analyzer-3.2',
      timestamp: '2026-10-05T00:00:00.000Z',
    });
    expect(managerQuery).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO resource_analysis_overrides'), [21, 'missing-dependency', 10, 'Known false positive']);
    expect(managerQuery).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO resource_review_events'), expect.arrayContaining([
      7, 17, 10, 'analysis_finding_ignored', 'ignored', expect.stringContaining('analyzer-3.2'),
    ]));
    expect(managerQuery).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO operation_logs'), expect.any(Array));
  });

  it('allows an active maintainer and owner to clear an override, recording the event', async () => {
    const { service, managerQuery } = createHarness({ ownerId: 999, memberRole: 'maintainer' });

    const result = await service.clearFindingIgnore(ids.resource, ids.version, 10, {
      finding_key: 'missing-dependency', reason: 'No longer ignored',
    });

    expect(result).toMatchObject({
      resource_public_id: ids.resource, version_public_id: ids.version,
      finding_key: 'missing-dependency', ignored: false, changed: true,
      parser_version: 'analyzer-3.2', reason: 'No longer ignored',
    });
    expect(managerQuery).toHaveBeenCalledWith(expect.stringContaining('DELETE FROM resource_analysis_overrides'), [21, 'missing-dependency']);
    expect(managerQuery).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO resource_review_events'), expect.arrayContaining([
      7, 17, 10, 'analysis_finding_unignored', 'unignored', expect.stringContaining('analyzer-3.2'),
    ]));
  });

  it('rejects non-members, unpublished versions, and INFO findings', async () => {
    const nonMember = createHarness({ ownerId: 999 });
    await expect(nonMember.service.setFindingIgnore(ids.resource, ids.version, 10, {
      finding_key: 'missing-dependency', reason: 'Reason',
    })).rejects.toBeInstanceOf(ForbiddenException);

    const nonPublished = createHarness({ ownerId: 10, versionStatus: 'pending_review' });
    await expect(nonPublished.service.setFindingIgnore(ids.resource, ids.version, 10, {
      finding_key: 'missing-dependency', reason: 'Reason',
    })).rejects.toBeInstanceOf(NotFoundException);

    const informational = createHarness({ findingSeverity: 'INFO' });
    await expect(informational.service.setFindingIgnore(ids.resource, ids.version, 10, {
      finding_key: 'missing-dependency', reason: 'Reason',
    })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('requires an existing finding key and accepts only UUID public identifiers', async () => {
    const { service, managerQuery } = createHarness();
    await expect(service.setFindingIgnore(ids.resource, ids.version, 10, {
      finding_key: 'unknown', reason: 'Reason',
    })).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.setFindingIgnore('17' as any, ids.version, 10, {
      finding_key: 'missing-dependency', reason: 'Reason',
    })).rejects.toBeInstanceOf(BadRequestException);
    expect(managerQuery).not.toHaveBeenCalledWith(expect.stringContaining('INSERT INTO resource_analysis_overrides'), expect.any(Array));
  });

  it('lets moderators create field annotations tied to a version and stores parser context', async () => {
    const { service, managerQuery } = createHarness({ staffRole: 'moderator' });

    const result = await service.addFieldAnnotation(ids.resource, 30, {
      version_public_id: ids.version, field_path: 'manifest.source_url', severity: 'WARNING', body: 'Please verify provenance.',
    });

    expect(result).toEqual({
      resource_public_id: ids.resource, version_public_id: ids.version,
      field_path: 'manifest.source_url', severity: 'WARNING', body: 'Please verify provenance.',
      actor: 'reviewer', timestamp: '2026-10-05T01:00:00.000Z', parser_version: 'analyzer-3.2',
    });
    expect(managerQuery).toHaveBeenCalledWith(expect.stringContaining("'field_annotation'"), expect.arrayContaining([
      7, 17, 30, 'WARNING', expect.stringContaining('analyzer-3.2'),
    ]));
    expect(managerQuery).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO resource_review_annotations'), [45, 7, 'manifest.source_url', 'WARNING', 'Please verify provenance.', 30]);
    expect(managerQuery).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO operation_logs'), expect.any(Array));
    expect(Object.keys(result)).not.toContain('id');
  });

  it('restricts annotations and timeline reads to moderators or resource members and omits numeric IDs', async () => {
    const denied = createHarness({ staffRole: 'member' });
    await expect(denied.service.addFieldAnnotation(ids.resource, 30, {
      field_path: 'title', severity: 'INFO', body: 'Review note',
    })).rejects.toBeInstanceOf(ForbiddenException);

    const outsider = createHarness({ ownerId: 999, memberRole: null, staffRole: 'member' });
    await expect(outsider.service.getReviewTimeline(ids.resource, 30, {})).rejects.toBeInstanceOf(ForbiddenException);

    const member = createHarness({ ownerId: 999, memberRole: 'publisher' });
    const result = await member.service.getReviewTimeline(ids.resource, 10, { limit: 10 });
    expect(result.items[0]).toEqual({
      resource_public_id: ids.resource, version_public_id: ids.version,
      event_type: 'analysis_finding_ignored', result: 'ignored', reason: 'Known false positive',
      finding_key: 'missing-dependency', annotation: null, actor: 'owner-user',
      timestamp: '2026-10-05T00:00:00.000Z', parser_version: 'analyzer-3.2',
    });
    expect(JSON.stringify(result)).not.toMatch(/"(?:id|resource_id|resource_version_id|analysis_run_id)"\s*:/);
  });
});


describe('Resource V2 RES review publication', () => {
  it('publishes verified RES binaries without local promotion and marks the file available', async () => {
    const harness = createHarness({ staffRole: 'moderator', versionStatus: 'pending_review', versionFilePath: null, resFile: true });
    await expect(harness.service.reviewVersion(ids.resource, ids.version, 30, { action: 'approve' })).resolves.toMatchObject({ status: 'published' });
    expect(harness.res.getObject).toHaveBeenCalledWith('res-object');
    expect(harness.res.createBinding).toHaveBeenCalledWith('res-object', expect.objectContaining({ owner_id: 'file-owner', visibility: 'public' }));
    expect(harness.managerQuery).toHaveBeenCalledWith('UPDATE resource_files SET provider_binding_id=?,availability_status=? WHERE id=?', ['binding-1', 'available', 22]);
    expect(harness.storage.preparePromotion).not.toHaveBeenCalled();
  });

  it('treats published resources as public when approving a version', async () => {
    const harness = createHarness({
      staffRole: 'moderator', versionStatus: 'pending_review', versionFilePath: null,
      resFile: true, resourceStatus: 'published',
    });

    await harness.service.reviewVersion(ids.resource, ids.version, 30, { action: 'approve' });

    expect(harness.res.createBinding).toHaveBeenCalledWith('res-object', expect.objectContaining({ visibility: 'public' }));
    expect(harness.subscriptions.notifyResourceUpdate).toHaveBeenCalledTimes(1);
    expect(harness.subscriptions.notifyResourceUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ id: 7, user_id: 10, title: 'A Mod Release' }),
      { deduplicationKey: `resource-version-published:${ids.version}` },
    );
  });

  it('keeps approved files private for private resources', async () => {
    const harness = createHarness({ staffRole: 'moderator', versionStatus: 'pending_review', versionFilePath: null, resFile: true, publicResource: false });
    await harness.service.reviewVersion(ids.resource, ids.version, 30, { action: 'approve' });
    expect(harness.res.createBinding).toHaveBeenCalledWith('res-object', expect.objectContaining({ visibility: 'private' }));
  });

  it('notifies subscribers with the published version only after the approval transaction commits', async () => {
    const harness = createHarness({ versionStatus: 'pending_review', staffRole: 'moderator' });
    // Sample the state inside the mock and assert *after* awaiting the call: production wraps
    // `notifyResourceUpdate` in a `.catch()`, so an assertion thrown here would be swallowed
    // and the case would pass even when the notification moved inside the transaction.
    const observed: Array<{ committed: boolean; versionStatus: string; reviewEvents: number }> = [];
    harness.subscriptions.notifyResourceUpdate.mockImplementation(async () => {
      observed.push({
        committed: harness.state.committed,
        versionStatus: harness.state.versionStatus,
        reviewEvents: harness.state.reviewEvents,
      });
    });

    const result = await harness.service.reviewVersion(ids.resource, ids.version, 30, { action: 'approve' });
    expect(result).toMatchObject({ status: 'published' });

    expect(harness.subscriptions.notifyResourceUpdate).toHaveBeenCalledTimes(1);
    // Subscribers must not be reached before the transaction has actually committed:
    // `committed` only flips after the callback resolves, unlike the state counters which
    // are mutated while the callback is still running.
    expect(observed).toEqual([{ committed: true, versionStatus: 'published', reviewEvents: 1 }]);
    // Positive guard on the oracle itself: the transaction really did run with
    // `committed === false`, so the sample above can distinguish pre/post commit.
    expect(harness.state.committedInsideTransaction).toEqual([false]);
    // The response body must not leak the internal notification scaffolding and
    // keeps the stable public field order.
    expect(Object.keys(result)).toEqual([
      'resource_public_id', 'version_public_id', 'action', 'status', 'published_at', 'recommended',
    ]);
    expect(result).not.toHaveProperty('subscriber_notification');
    expect(result).not.toHaveProperty('notify_user_ids');
    const [resource, options] = harness.subscriptions.notifyResourceUpdate.mock.calls[0] as [any, any];
    // `title` must come from the production SELECT, not from a mock-only column;
    // the column-pruning mock above enforces the same constraint for the row.
    expect(harness.managerQuery.mock.calls.some(([sql]) => (
      sql.includes('FROM resources') && /SELECT[\s\S]*\btitle\b/.test(sql)
    ))).toBe(true);
    expect(resource).toMatchObject({ id: 7, user_id: 10, title: 'A Mod Release' });
    expect(options).toEqual({ deduplicationKey: `resource-version-published:${ids.version}` });
  });

  it('still returns published when subscriber notification rejects', async () => {
    const harness = createHarness({ versionStatus: 'pending_review', staffRole: 'moderator' });
    const warning = jest.spyOn((harness.service as any).logger, 'warn').mockImplementation(() => undefined);
    harness.subscriptions.notifyResourceUpdate.mockRejectedValue(new Error('notification store down'));

    await expect(harness.service.reviewVersion(ids.resource, ids.version, 30, { action: 'approve' }))
      .resolves.toMatchObject({ status: 'published', action: 'approve' });

    expect(harness.state.committed).toBe(true);
    expect(warning).toHaveBeenCalledWith(expect.stringContaining('Failed to notify Resource subscribers'));
    expect(warning).toHaveBeenCalledWith(expect.stringContaining('notification store down'));
  });

  it('does not resolve the review response until subscriber notification settles', async () => {
    const harness = createHarness({ versionStatus: 'pending_review', staffRole: 'moderator' });
    let release!: () => void;
    let notifySettled = false;
    harness.subscriptions.notifyResourceUpdate.mockImplementation(() => new Promise<void>((resolve) => {
      release = () => { notifySettled = true; resolve(); };
    }));

    const review = harness.service.reviewVersion(ids.resource, ids.version, 30, { action: 'approve' });
    let reviewSettled = false;
    void review.then(() => { reviewSettled = true; }, () => { reviewSettled = true; });

    for (let i = 0; i < 100 && harness.subscriptions.notifyResourceUpdate.mock.calls.length === 0; i += 1) {
      await Promise.resolve();
    }
    expect(harness.subscriptions.notifyResourceUpdate).toHaveBeenCalledTimes(1);
    // Flush the microtasks/macrotask that a fire-and-forget (`void`) call would
    // use to return the response while the notification promise is still pending.
    for (let i = 0; i < 8; i += 1) await Promise.resolve();
    await new Promise<void>((resolve) => setImmediate(resolve));

    expect(notifySettled).toBe(false);
    expect(reviewSettled).toBe(false);

    release();
    await expect(review).resolves.toMatchObject({ status: 'published' });
    expect(notifySettled).toBe(true);
    expect(reviewSettled).toBe(true);
  });

  it('does not notify subscribers for reject or request_changes', async () => {
    for (const action of ['reject', 'request_changes'] as const) {
      const harness = createHarness({ versionStatus: 'pending_review', staffRole: 'moderator' });
      await harness.service.reviewVersion(ids.resource, ids.version, 30, { action, reason: 'Not ready yet.' });
      expect(harness.subscriptions.notifyResourceUpdate).not.toHaveBeenCalled();
    }
  });

  it('does not notify subscribers when an approved resource is not public', async () => {
    const harness = createHarness({ versionStatus: 'pending_review', staffRole: 'moderator', publicResource: false });
    await harness.service.reviewVersion(ids.resource, ids.version, 30, { action: 'approve' });
    expect(harness.subscriptions.notifyResourceUpdate).not.toHaveBeenCalled();
  });

  it('does not notify subscribers for a private resource that is flagged public', async () => {
    const harness = createHarness({ versionStatus: 'pending_review', staffRole: 'moderator', visibility: 'private' });
    await harness.service.reviewVersion(ids.resource, ids.version, 30, { action: 'approve' });
    expect(harness.subscriptions.notifyResourceUpdate).not.toHaveBeenCalled();
  });

  it('does not notify subscribers when the resource status is not approved', async () => {
    const harness = createHarness({ versionStatus: 'pending_review', staffRole: 'moderator', resourceStatus: 'pending_review' });
    await harness.service.reviewVersion(ids.resource, ids.version, 30, { action: 'approve' });
    expect(harness.subscriptions.notifyResourceUpdate).not.toHaveBeenCalled();
  });

  it('does not notify subscribers when the approval transaction rolls back', async () => {
    const harness = createHarness({ versionStatus: 'pending_review', staffRole: 'moderator' });
    // Target the operation log write, i.e. the last transaction step before the callback
    // returns; failing on the first SQL would only prove "nothing ran".
    const base = harness.managerQuery.getMockImplementation()!;
    harness.managerQuery.mockImplementation(async (sql: string, parameters: any[] = []) => {
      if (sql.startsWith('INSERT INTO operation_logs')) throw new Error('operation log insert failed');
      return base(sql, parameters);
    });

    await expect(harness.service.reviewVersion(ids.resource, ids.version, 30, { action: 'approve' }))
      .rejects.toThrow('operation log insert failed');
    expect(harness.state.committed).toBe(false);
    expect(harness.state.operationLogs).toBe(0);
    expect(harness.subscriptions.notifyResourceUpdate).not.toHaveBeenCalled();
  });

  it('keeps subscriber notifications idempotent across retried approvals', async () => {
    // Two independent approval attempts of the same version, as a retry or a double review would.
    const first = createHarness({ versionStatus: 'pending_review', staffRole: 'moderator', versionFilePath: null });
    const retried = createHarness({ versionStatus: 'pending_review', staffRole: 'moderator', versionFilePath: null });

    await first.service.reviewVersion(ids.resource, ids.version, 30, { action: 'approve' });
    await retried.service.reviewVersion(ids.resource, ids.version, 31, { action: 'approve' });

    const keyFor = (harness: ReturnType<typeof createHarness>) => (
      harness.subscriptions.notifyResourceUpdate.mock.calls[0] as [unknown, { deduplicationKey: string }]
    )[1].deduplicationKey;

    expect(first.subscriptions.notifyResourceUpdate).toHaveBeenCalledTimes(1);
    expect(retried.subscriptions.notifyResourceUpdate).toHaveBeenCalledTimes(1);
    // The stable dedup key is what makes the retried notification collapse into one per subscriber.
    expect(keyFor(retried)).toBe(keyFor(first));
    expect(keyFor(first)).toBe(`resource-version-published:${ids.version}`);
  });

  it('fails without publishing when RES binding visibility fails', async () => {
    const harness = createHarness({ staffRole: 'moderator', versionStatus: 'pending_review', versionFilePath: null, resFile: true });
    harness.res.createBinding.mockRejectedValueOnce(new Error('RES unavailable'));
    await expect(harness.service.reviewVersion(ids.resource, ids.version, 30, { action: 'approve' })).rejects.toThrow('RES unavailable');
    expect(harness.state.versionStatus).toBe('pending_review');
  });

  it('restores private binding after a downstream database failure', async () => {
    const harness = createHarness({ staffRole: 'moderator', versionStatus: 'pending_review', versionFilePath: null, resFile: true });
    const execute = harness.managerQuery.getMockImplementation()!;
    harness.managerQuery.mockImplementation(async (sql, parameters) => {
      if (sql.startsWith('INSERT INTO operation_logs')) throw new Error('audit failed');
      return execute(sql, parameters);
    });
    await expect(harness.service.reviewVersion(ids.resource, ids.version, 30, { action: 'approve' })).rejects.toThrow('audit failed');
    expect(harness.state.versionStatus).toBe('pending_review');
    expect(harness.res.createBinding).toHaveBeenLastCalledWith('res-object', expect.objectContaining({ visibility: 'private' }));
  });

  it('rejects metadata mismatch before creating a public binding', async () => {
    const harness = createHarness({ staffRole: 'moderator', versionStatus: 'pending_review', versionFilePath: null, resFile: true });
    harness.res.getObject.mockResolvedValueOnce({ public_id: 'res-object', state: 'verified', size_bytes: 999,
      sha256: 'forged', mime_type: 'application/java-archive' });
    await expect(harness.service.reviewVersion(ids.resource, ids.version, 30, { action: 'approve' })).rejects.toThrow('资源存储对象校验失败');
    expect(harness.res.createBinding).not.toHaveBeenCalled();
  });
});
