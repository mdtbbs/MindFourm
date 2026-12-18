'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Loader2, Package, Plus, RefreshCw, Save, Search, Trash2 } from 'lucide-react';
import {
  listPackVersionItems,
  listResourcePublicVersionsV2,
  listResourcesV1,
  replacePackVersionItems,
  type PackVersionItem,
  type ResourceV2PublicVersionSummary,
  type ResourceWorkbenchV2Version,
  type V1ResourceListItem,
} from '@/lib/api/v1/resources';
import { useI18n } from '@/i18n/provider';

const MAX_PACK_ITEMS = 100;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

function memberIds(items: PackVersionItem[]): string {
  return items.map((item) => item.resource_version_public_id || '').join('\n');
}

export default function PackItemsPanel({
  packPublicId,
  versions,
  selectedVersionPublicId,
  isOwner,
}: {
  packPublicId: string;
  versions: ResourceWorkbenchV2Version[];
  selectedVersionPublicId?: string | null;
  isOwner: boolean;
}) {
  const { t } = useI18n();
  const initialVersionId = useMemo(() => {
    const requested = selectedVersionPublicId && versions.some((item) => item.public_id === selectedVersionPublicId)
      ? selectedVersionPublicId
      : versions[0]?.public_id;
    return requested || '';
  }, [selectedVersionPublicId, versions]);
  const [versionId, setVersionId] = useState(initialVersionId);
  const [items, setItems] = useState<PackVersionItem[]>([]);
  const [savedIds, setSavedIds] = useState('');
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [savedNotice, setSavedNotice] = useState(false);
  const [operationError, setOperationError] = useState('');

  const [search, setSearch] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [candidates, setCandidates] = useState<V1ResourceListItem[] | null>(null);
  const [candidateResourceId, setCandidateResourceId] = useState('');
  const [candidateVersions, setCandidateVersions] = useState<ResourceV2PublicVersionSummary[]>([]);
  const [candidateVersionsLoading, setCandidateVersionsLoading] = useState(false);
  const [candidateVersionsError, setCandidateVersionsError] = useState('');
  const [directId, setDirectId] = useState('');

  const selectedVersion = versions.find((item) => item.public_id === versionId) || null;
  const published = selectedVersion?.status === 'published';
  const readOnly = !isOwner || published;
  const dirty = memberIds(items) !== savedIds;

  useEffect(() => {
    if (selectedVersionPublicId && versions.some((item) => item.public_id === selectedVersionPublicId)) {
      setVersionId(selectedVersionPublicId);
    }
  }, [selectedVersionPublicId, versions]);

  useEffect(() => {
    if (versions.length && !versions.some((item) => item.public_id === versionId)) {
      setVersionId(versions[0].public_id);
    }
  }, [versionId, versions]);

  const applyLoaded = useCallback((loaded: PackVersionItem[]) => {
    const normalized = loaded.map((item, index) => ({ ...item, sort_order: index }));
    setItems(normalized);
    setSavedIds(memberIds(normalized));
  }, []);

  const loadItems = useCallback(async (targetVersionId: string) => {
    if (!targetVersionId) {
      applyLoaded([]);
      setLoading(false);
      setLoadError('');
      return;
    }
    setLoading(true);
    setLoadError('');
    setSaveError('');
    setSavedNotice(false);
    setOperationError('');
    try {
      const response = await listPackVersionItems(packPublicId, targetVersionId);
      applyLoaded(response.items);
    } catch (error) {
      setItems([]);
      setSavedIds('');
      setLoadError(errorMessage(error, ''));
    } finally {
      setLoading(false);
    }
  }, [applyLoaded, packPublicId]);

  useEffect(() => {
    let active = true;
    const run = async () => {
      if (!isOwner) {
        // The pack-items endpoint is owner-only (backend checks resource.user_id);
        // viewers get the read-only notice without firing a request that can only 404.
        applyLoaded([]);
        setLoading(false);
        setLoadError('');
        return;
      }
      if (!versionId) {
        applyLoaded([]);
        setLoading(false);
        setLoadError('');
        return;
      }
      setLoading(true);
      setLoadError('');
      setSaveError('');
      setSavedNotice(false);
      setOperationError('');
      try {
        const response = await listPackVersionItems(packPublicId, versionId);
        if (active) applyLoaded(response.items);
      } catch (error) {
        if (active) {
          setItems([]);
          setSavedIds('');
          setLoadError(errorMessage(error, ''));
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    void run();
    return () => { active = false; };
  }, [applyLoaded, isOwner, packPublicId, versionId]);

  const addMember = (resourceVersionPublicId: string, meta?: Partial<PackVersionItem>): boolean => {
    if (readOnly) return false;
    const id = resourceVersionPublicId.trim();
    if (!id) return false;
    setSavedNotice(false);
    setOperationError('');
    if (items.length >= MAX_PACK_ITEMS) {
      setOperationError(t('packItems.limitReached'));
      return false;
    }
    if (items.some((item) => item.resource_version_public_id === id)) {
      setOperationError(t('packItems.duplicate'));
      return false;
    }
    setItems((current) => [...current, {
      resource_version_public_id: id,
      resource_public_id: meta?.resource_public_id ?? null,
      resource_kind: meta?.resource_kind ?? null,
      version: meta?.version ?? null,
      sort_order: current.length,
    }]);
    return true;
  };

  const searchResources = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSearching(true);
    setSearchError('');
    setCandidateResourceId('');
    setCandidateVersions([]);
    setCandidateVersionsError('');
    try {
      const result = await listResourcesV1({ limit: 10, query: search.trim() });
      setCandidates(result.items);
    } catch (error) {
      setCandidates([]);
      setSearchError(errorMessage(error, t('packItems.searchFailedFallback')));
    } finally {
      setSearching(false);
    }
  };

  const openCandidate = async (resourcePublicId: string) => {
    setCandidateResourceId(resourcePublicId);
    setCandidateVersions([]);
    setCandidateVersionsError('');
    setCandidateVersionsLoading(true);
    try {
      const result = await listResourcePublicVersionsV2(resourcePublicId);
      setCandidateVersions(result.items.filter((version) => version.status === 'published'));
    } catch (error) {
      setCandidateVersionsError(errorMessage(error, t('packItems.versionsFailedFallback')));
    } finally {
      setCandidateVersionsLoading(false);
    }
  };

  const addDirect = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const id = directId.trim();
    if (!UUID_RE.test(id)) {
      setOperationError(t('packItems.invalidUuid'));
      return;
    }
    if (addMember(id)) setDirectId('');
  };

  const moveItem = (index: number, delta: number) => {
    if (readOnly) return;
    const target = index + delta;
    if (target < 0 || target >= items.length) return;
    setSavedNotice(false);
    setOperationError('');
    setItems((current) => {
      const next = [...current];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);
      return next.map((item, order) => ({ ...item, sort_order: order }));
    });
  };

  const removeItem = (index: number) => {
    if (readOnly) return;
    setSavedNotice(false);
    setOperationError('');
    setItems((current) => current.filter((_, position) => position !== index).map((item, order) => ({ ...item, sort_order: order })));
  };

  const save = async () => {
    if (readOnly || !versionId || saving) return;
    const ids = items.map((item) => item.resource_version_public_id).filter((id): id is string => Boolean(id));
    setSaving(true);
    setSaveError('');
    setSavedNotice(false);
    setOperationError('');
    try {
      const response = await replacePackVersionItems(packPublicId, versionId, ids);
      applyLoaded(response.items);
      setSavedNotice(true);
    } catch (error) {
      setSaveError(errorMessage(error, t('packItems.saveFailedFallback')));
    } finally {
      setSaving(false);
    }
  };

  const kindLabel = (kind: string | null) => kind
    ? (() => {
      const key = `resourceKinds.${kind}`;
      const translated = t(key);
      return translated === key ? kind : translated;
    })()
    : t('packItems.kindFallback');

  return (
    <section data-testid="pack-items-panel" className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="flex items-center gap-2 text-base font-semibold text-[var(--text)]">
            <Package className="h-4 w-4 text-[var(--primary-text)]" />
            {t('packItems.title')}
          </h3>
          <p className="mt-1 text-sm text-[var(--text-muted)]">{t('packItems.description')}</p>
        </div>
        {dirty && !readOnly ? <span className="rounded-full bg-amber-500/10 px-2.5 py-1 text-xs text-amber-700 dark:text-amber-300">{t('packItems.unsaved')}</span> : null}
      </div>

      {versions.length === 0 ? <p className="rounded-lg border border-dashed border-[var(--border)] p-4 text-sm text-[var(--text-muted)]">{t('packItems.noVersion')}</p> : (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <label htmlFor="pack-items-version" className="text-sm font-medium text-[var(--text-secondary)]">{t('packItems.version')}</label>
          <select
            id="pack-items-version"
            data-testid="pack-items-version"
            value={versionId}
            onChange={(event) => setVersionId(event.target.value)}
            className="min-h-11 w-full rounded-lg border border-[var(--border)] bg-[var(--bg-card)] px-3 text-sm text-[var(--text)] sm:max-w-sm"
          >
            {versions.map((item) => (
              <option key={item.public_id} value={item.public_id}>
                {item.display_version || item.version} · {item.status === 'published' ? t('packItems.statusPublished') : t('packItems.statusUnpublished')}
              </option>
            ))}
          </select>
        </div>
      )}

      {versions.length > 0 && !isOwner ? <p role="note" className="rounded-lg bg-[var(--bg-elevated)] p-3 text-sm text-[var(--text-muted)]">{t('packItems.ownerOnly')}</p> : null}
      {versions.length > 0 && isOwner && published ? <p role="note" className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-[var(--text-secondary)]">{t('packItems.publishedReadOnly')}</p> : null}

      {loading ? <p role="status" className="flex items-center gap-2 text-sm text-[var(--text-muted)]"><Loader2 className="h-4 w-4 animate-spin" />{t('packItems.loading')}</p> : null}
      {loadError ? (
        <div role="alert" className="space-y-2 rounded-lg border border-red-500/30 bg-red-500/5 p-3 text-sm text-red-700 dark:text-red-300">
          <p>{t('packItems.loadFailed', { message: loadError || t('packItems.loadFailedFallback') })}</p>
          <button type="button" onClick={() => void loadItems(versionId)} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-current px-3 text-sm">
            <RefreshCw className="h-4 w-4" />{t('packItems.retry')}
          </button>
        </div>
      ) : null}

      {!loading && !loadError && versions.length > 0 ? (
        <>
          <div>
            <h4 className="mb-2 text-sm font-semibold text-[var(--text)]">{t('packItems.members', { count: items.length, max: MAX_PACK_ITEMS })}</h4>
            {items.length ? (
              <ul data-testid="pack-items-list" className="divide-y divide-[var(--border)] border border-[var(--border)]">
                {items.map((item, index) => (
                  <li key={item.resource_version_public_id || `${index}`} className="flex flex-col gap-3 px-3 py-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <p className="break-all text-sm font-medium text-[var(--text)]">{item.version || item.resource_version_public_id || t('packItems.versionFallback')}</p>
                      <p className="mt-1 break-all text-xs text-[var(--text-muted)]">
                        {kindLabel(item.resource_kind)}
                        {item.resource_public_id ? ` · ${item.resource_public_id}` : ''}
                        {item.version && item.resource_version_public_id ? ` · ${item.resource_version_public_id}` : ''}
                      </p>
                    </div>
                    {!readOnly ? (
                      <div className="flex shrink-0 flex-wrap items-center gap-2">
                        <button type="button" disabled={index === 0} onClick={() => moveItem(index, -1)} aria-label={t('packItems.moveUp')} title={t('packItems.moveUp')} className="inline-flex min-h-9 items-center gap-1 rounded border border-[var(--border)] px-2 text-xs text-[var(--text-secondary)] disabled:opacity-40"><ArrowUp className="h-3.5 w-3.5" />{t('packItems.moveUp')}</button>
                        <button type="button" disabled={index === items.length - 1} onClick={() => moveItem(index, 1)} aria-label={t('packItems.moveDown')} title={t('packItems.moveDown')} className="inline-flex min-h-9 items-center gap-1 rounded border border-[var(--border)] px-2 text-xs text-[var(--text-secondary)] disabled:opacity-40"><ArrowDown className="h-3.5 w-3.5" />{t('packItems.moveDown')}</button>
                        <button type="button" onClick={() => removeItem(index)} aria-label={t('packItems.remove')} title={t('packItems.remove')} className="inline-flex min-h-9 items-center gap-1 rounded border border-red-500/30 px-2 text-xs text-red-600 dark:text-red-300"><Trash2 className="h-3.5 w-3.5" />{t('packItems.remove')}</button>
                      </div>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : <p className="rounded-lg border border-dashed border-[var(--border)] p-4 text-sm text-[var(--text-muted)]">{t('packItems.empty')}</p>}
          </div>

          {!readOnly ? (
            <div className="space-y-4 rounded-xl border border-[var(--border)] p-4">
              <div>
                <h4 className="text-sm font-semibold text-[var(--text)]">{t('packItems.addTitle')}</h4>
                <form onSubmit={searchResources} className="mt-2 flex flex-col gap-2 sm:flex-row">
                  <label htmlFor="pack-items-search" className="sr-only">{t('packItems.searchLabel')}</label>
                  <input
                    id="pack-items-search"
                    data-testid="pack-items-search"
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder={t('packItems.searchPlaceholder')}
                    maxLength={200}
                    className="min-h-11 flex-1 rounded-lg border border-[var(--border)] bg-[var(--bg-card)] px-3 text-sm text-[var(--text)]"
                  />
                  <button type="submit" disabled={searching} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-[var(--border)] px-4 text-sm text-[var(--text-secondary)] disabled:opacity-50">
                    {searching ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}{t('packItems.search')}
                  </button>
                </form>
                {searchError ? <p role="alert" className="mt-2 text-sm text-red-600 dark:text-red-300">{t('packItems.searchFailed', { message: searchError })}</p> : null}
                {candidates ? (
                  candidates.length ? (
                    <ul className="mt-3 space-y-2">
                      {candidates.map((candidate) => (
                        <li key={candidate.public_id} className="rounded-lg border border-[var(--border)] p-3">
                          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                            <div className="min-w-0">
                              <p className="break-words text-sm font-medium text-[var(--text)]">{candidate.title}</p>
                              <p className="mt-1 break-all text-xs text-[var(--text-muted)]">{candidate.resource_kind} · {candidate.public_id}</p>
                            </div>
                            <button type="button" onClick={() => void openCandidate(candidate.public_id)} className="inline-flex min-h-10 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-[var(--border)] px-3 text-sm text-[var(--text-secondary)]">
                              {t('packItems.showVersions')}
                            </button>
                          </div>
                          {candidateResourceId === candidate.public_id ? (
                            <div className="mt-3 border-t border-[var(--border)] pt-3">
                              {candidateVersionsLoading ? <p role="status" className="flex items-center gap-2 text-xs text-[var(--text-muted)]"><Loader2 className="h-3.5 w-3.5 animate-spin" />{t('packItems.versionsLoading')}</p> : null}
                              {candidateVersionsError ? <p role="alert" className="text-xs text-red-600 dark:text-red-300">{t('packItems.versionsFailed', { message: candidateVersionsError })}</p> : null}
                              {!candidateVersionsLoading && !candidateVersionsError && candidateVersions.length === 0 ? <p className="text-xs text-[var(--text-muted)]">{t('packItems.versionsEmpty')}</p> : null}
                              {candidateVersions.length ? (
                                <ul className="space-y-2">
                                  {candidateVersions.map((candidateVersion) => (
                                    <li key={candidateVersion.public_id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                                      <span className="break-all text-[var(--text)]">{candidateVersion.display_version || candidateVersion.version} <code className="text-xs text-[var(--text-muted)]">{candidateVersion.public_id}</code></span>
                                      <button
                                        type="button"
                                        onClick={() => addMember(candidateVersion.public_id, {
                                          resource_public_id: candidate.public_id,
                                          resource_kind: candidate.resource_kind,
                                          version: candidateVersion.display_version || candidateVersion.version,
                                        })}
                                        className="inline-flex min-h-9 items-center gap-1 rounded border border-[var(--border)] px-2.5 text-xs text-[var(--primary-text)]"
                                      >
                                        <Plus className="h-3.5 w-3.5" />{t('packItems.addVersion')}
                                      </button>
                                    </li>
                                  ))}
                                </ul>
                              ) : null}
                            </div>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  ) : <p className="mt-2 text-sm text-[var(--text-muted)]">{t('packItems.searchEmpty')}</p>
                ) : null}
              </div>

              <form onSubmit={addDirect} className="space-y-2 border-t border-[var(--border)] pt-3">
                <label htmlFor="pack-items-direct" className="block text-xs text-[var(--text-muted)]">{t('packItems.directLabel')}</label>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    id="pack-items-direct"
                    data-testid="pack-items-direct"
                    value={directId}
                    onChange={(event) => setDirectId(event.target.value)}
                    placeholder={t('packItems.directPlaceholder')}
                    spellCheck={false}
                    className="min-h-11 flex-1 rounded-lg border border-[var(--border)] bg-[var(--bg-card)] px-3 font-mono text-xs text-[var(--text)]"
                  />
                  <button type="submit" className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-[var(--border)] px-4 text-sm text-[var(--text-secondary)]">
                    <Plus className="h-4 w-4" />{t('packItems.addDirect')}
                  </button>
                </div>
              </form>
            </div>
          ) : null}

          {operationError ? <p role="alert" className="text-sm text-red-600 dark:text-red-300">{operationError}</p> : null}
          {saveError ? <p role="alert" className="rounded-lg border border-red-500/30 bg-red-500/5 p-3 text-sm text-red-700 dark:text-red-300">{t('packItems.saveFailed', { message: saveError || t('packItems.saveFailedFallback') })}</p> : null}
          {savedNotice ? <p role="status" className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-700 dark:text-emerald-300">{t('packItems.saved')}</p> : null}

          {!readOnly ? (
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                data-testid="pack-items-save"
                onClick={() => void save()}
                disabled={saving || !dirty}
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-[var(--primary-button)] px-4 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
              >
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                {saving ? t('packItems.saving') : t('packItems.save')}
              </button>
              {dirty ? <span className="text-xs text-[var(--text-muted)]">{t('packItems.unsaved')}</span> : null}
            </div>
          ) : null}
        </>
      ) : null}
    </section>
  );
}
