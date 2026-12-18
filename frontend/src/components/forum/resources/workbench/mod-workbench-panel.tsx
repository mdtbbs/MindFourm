'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, Cpu, FileCode2, Globe2, Package, Search, ShieldAlert, Layers } from 'lucide-react';
import { useI18n } from '@/i18n/provider';
import {
  getResourceWorkbenchV2ModContents,
  getResourceWorkbenchV2ModIndex,
  type ResourceWorkbenchV2Analysis,
  type ResourceWorkbenchV2Localization,
  type ResourceWorkbenchV2ModContent,
  type ResourceWorkbenchV2Page,
} from '@/lib/api/v1/resources';

type ModWorkbenchTab = 'manifest' | 'content' | 'localization' | 'runtime';

interface ModWorkbenchPanelProps {
  data: Record<string, unknown> | undefined;
  analysis: ResourceWorkbenchV2Analysis | null;
  publicId: string;
  versionPublicId: string | null;
  parserVersion: string | null;
  labels: Record<string, string>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function asText(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return '';
}

const DEPENDENCY_KIND_STYLES: Record<string, { labelKey: string; cls: string }> = {
  required: { labelKey: 'resourceWorkbenchV2.modWorkbench.dependencyKinds.required', cls: 'bg-red-500/10 text-red-700 dark:text-red-300 border-red-500/30' },
  optional: { labelKey: 'resourceWorkbenchV2.modWorkbench.dependencyKinds.optional', cls: 'bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/30' },
  incompatible: { labelKey: 'resourceWorkbenchV2.modWorkbench.dependencyKinds.incompatible', cls: 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30' },
  embedded: { labelKey: 'resourceWorkbenchV2.modWorkbench.dependencyKinds.embedded', cls: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30' },
};

const CONTENT_TYPE_KEYS: Record<string, string> = {
  block: 'resourceWorkbenchV2.modWorkbench.contentTypes.block',
  item: 'resourceWorkbenchV2.modWorkbench.contentTypes.item',
  liquid: 'resourceWorkbenchV2.modWorkbench.contentTypes.liquid',
  unit: 'resourceWorkbenchV2.modWorkbench.contentTypes.unit',
  planet: 'resourceWorkbenchV2.modWorkbench.contentTypes.planet',
  techNode: 'resourceWorkbenchV2.modWorkbench.contentTypes.techNode',
  status: 'resourceWorkbenchV2.modWorkbench.contentTypes.status',
  weather: 'resourceWorkbenchV2.modWorkbench.contentTypes.weather',
  sector: 'resourceWorkbenchV2.modWorkbench.contentTypes.sector',
};

/**
 * Mod workbench panel: manifest inspection, dependency classification, static
 * runtime audit, content browser and localization coverage management.
 */
export default function ModWorkbenchPanel({
  data,
  analysis,
  publicId,
  versionPublicId,
  parserVersion,
  labels,
}: ModWorkbenchPanelProps) {
  const { t } = useI18n();
  const versionRef = useRef(versionPublicId);
  versionRef.current = versionPublicId;

  const [activeTab, setActiveTab] = useState<ModWorkbenchTab>('manifest');
  const [contents, setContents] = useState<ResourceWorkbenchV2ModContent[]>([]);
  const [localizations, setLocalizations] = useState<ResourceWorkbenchV2Localization[]>([]);
  const [contentPagination, setContentPagination] = useState<ResourceWorkbenchV2Page<ResourceWorkbenchV2ModContent>['pagination']>({
    next_cursor: null,
    has_more: false,
  });
  const [indexLoading, setIndexLoading] = useState(Boolean(versionPublicId));
  const [loadingMore, setLoadingMore] = useState(false);
  const [indexError, setIndexError] = useState('');

  // Content browser filter state
  const [selectedContentType, setSelectedContentType] = useState<string>('all');
  const [contentQuery, setContentQuery] = useState('');
  const [copiedLocale, setCopiedLocale] = useState<string | null>(null);

  useEffect(() => {
    if (!versionPublicId) {
      setContents([]);
      setLocalizations([]);
      setContentPagination({ next_cursor: null, has_more: false });
      setIndexLoading(false);
      setLoadingMore(false);
      setIndexError('');
      return;
    }
    const controller = new AbortController();
    setIndexLoading(true);
    setLoadingMore(false);
    setIndexError('');
    void getResourceWorkbenchV2ModIndex(publicId, versionPublicId, { signal: controller.signal })
      .then((result) => {
        setContents(result.contents.items);
        setLocalizations(result.localizations.items);
        setContentPagination(result.contents.pagination);
      })
      .catch((caught) => {
        if (!controller.signal.aborted) {
          setIndexError(caught instanceof Error ? caught.message : labels.indexLoadFailed);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setIndexLoading(false);
      });
    return () => controller.abort();
  }, [labels.indexLoadFailed, publicId, versionPublicId]);

  const loadMoreContent = async () => {
    if (!versionPublicId || !contentPagination.next_cursor || loadingMore) return;
    const requestedVersion = versionPublicId;
    setLoadingMore(true);
    setIndexError('');
    try {
      const page = await getResourceWorkbenchV2ModContents(publicId, requestedVersion, contentPagination.next_cursor);
      if (versionRef.current !== requestedVersion) return;
      setContents((current) => [...current, ...page.items]);
      setContentPagination(page.pagination);
    } catch (caught) {
      if (versionRef.current === requestedVersion) {
        setIndexError(caught instanceof Error ? caught.message : labels.indexLoadFailed);
      }
    } finally {
      if (versionRef.current === requestedVersion) setLoadingMore(false);
    }
  };

  const analysisData = isRecord(analysis?.data) ? analysis.data : null;
  const manifest = isRecord(analysisData?.manifest) ? analysisData.manifest : null;
  const javaInfo = isRecord(analysisData?.java) ? analysisData.java : null;

  const modId = asText(data?.mod_id) || asText(manifest?.name);
  const version = asText(data?.version) || asText(manifest?.version);
  const displayName = asText(manifest?.displayName);
  const subtitle = asText(manifest?.subtitle);
  const author = asText(manifest?.author);
  const minGameVersion = asText(manifest?.minGameVersion);
  const repo = asText(manifest?.repo);
  const mainClass = asText(manifest?.main) || asText(javaInfo?.entrypoint);
  const runtimeType = asText(analysisData?.runtime_type) || (manifest?.java ? 'java' : '');
  const isHiddenClientOnly = manifest?.hidden === true;
  const gameVersions = Array.isArray(data?.game_versions)
    ? data.game_versions.filter((item): item is string => typeof item === 'string')
    : [];

  const dependencies = useMemo(() => {
    const rawDeps = Array.isArray(manifest?.dependencies) && manifest.dependencies.length > 0
      ? manifest.dependencies
      : Array.isArray(data?.dependencies)
        ? data.dependencies
        : [];
    return rawDeps.map((item) => {
      if (typeof item === 'string') {
        return { mod_id: item, kind: 'required', version_constraint: '' };
      }
      if (isRecord(item)) {
        return {
          mod_id: asText(item.mod_id) || asText(item.name) || asText(item.id) || labels.unknown,
          kind: asText(item.kind) || 'required',
          version_constraint: asText(item.version_constraint) || asText(item.version),
        };
      }
      return { mod_id: labels.unknown, kind: 'required', version_constraint: '' };
    });
  }, [data?.dependencies, labels.unknown, manifest?.dependencies]);

  const contentTypes = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of contents) {
      counts.set(item.content_type, (counts.get(item.content_type) || 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  }, [contents]);

  const filteredContents = useMemo(() => {
    const q = contentQuery.trim().toLowerCase();
    return contents.filter((item) => {
      if (selectedContentType !== 'all' && item.content_type !== selectedContentType) return false;
      if (!q) return true;
      return item.internal_name.toLowerCase().includes(q)
        || (item.display_name || '').toLowerCase().includes(q)
        || (item.description || '').toLowerCase().includes(q);
    });
  }, [contentQuery, contents, selectedContentType]);

  const copyMissingKeysTemplate = async (loc: ResourceWorkbenchV2Localization) => {
    const template = loc.missing_keys.map((key) => `${key}=`).join('\n');
    try {
      await navigator.clipboard.writeText(template);
      setCopiedLocale(loc.locale);
      window.setTimeout(() => setCopiedLocale((cur) => (cur === loc.locale ? null : cur)), 2000);
    } catch {
      // Ignore clipboard permission denials.
    }
  };

  const tabs: Array<{ key: ModWorkbenchTab; label: string; icon: typeof Package; badge?: number }> = [
    { key: 'manifest', label: t('resourceWorkbenchV2.modWorkbench.tabManifest'), icon: FileCode2, badge: dependencies.length || undefined },
    { key: 'content', label: t('resourceWorkbenchV2.modWorkbench.tabContent'), icon: Layers, badge: contents.length || undefined },
    { key: 'localization', label: t('resourceWorkbenchV2.modWorkbench.tabLocalization'), icon: Globe2, badge: localizations.length || undefined },
    { key: 'runtime', label: t('resourceWorkbenchV2.modWorkbench.tabRuntime'), icon: Cpu },
  ];

  const packages = Array.isArray(javaInfo?.packages) ? javaInfo.packages.filter((v): v is string => typeof v === 'string') : [];
  const mindustryApis = Array.isArray(javaInfo?.mindustry_api_references)
    ? javaInfo.mindustry_api_references.filter((v): v is string => typeof v === 'string')
    : [];
  const arcApis = Array.isArray(javaInfo?.arc_api_references)
    ? javaInfo.arc_api_references.filter((v): v is string => typeof v === 'string')
    : [];
  const nativeLibraries = Array.isArray(javaInfo?.native_libraries)
    ? javaInfo.native_libraries.filter((v): v is string => typeof v === 'string')
    : [];
  const bundledDepCount = typeof javaInfo?.bundled_dependency_count === 'number' ? javaInfo.bundled_dependency_count : 0;

  return (
    <section className="rounded-xl border border-[var(--border)] bg-[var(--bg-card)]">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <Package className="h-4 w-4 text-[var(--primary-text)]" />
          <h3 className="font-semibold text-[var(--text)]">{t('resourceWorkbenchV2.modWorkbench.title')}</h3>
          {runtimeType && (
            <span className="rounded bg-[var(--bg-elevated)] px-2 py-0.5 font-mono text-xs uppercase text-[var(--text-secondary)]">
              {runtimeType}
            </span>
          )}
          {isHiddenClientOnly && (
            <span className="rounded border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 text-xs text-sky-700 dark:text-sky-300">
              {t('resourceWorkbenchV2.modWorkbench.clientOnlyHidden')}
            </span>
          )}
        </div>
        <span className="text-xs text-[var(--text-muted)]">
          {labels.parser}: {parserVersion || labels.unknown}
        </span>
      </div>

      {/* Sub-tab bar */}
      <div className="flex flex-wrap gap-1 border-b border-[var(--border)] bg-[var(--bg-elevated)]/40 px-3 py-2">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key)}
              className={`inline-flex min-h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-medium transition-colors ${
                active
                  ? 'bg-[var(--primary)] text-white'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text)]'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{tab.label}</span>
              {tab.badge !== undefined && (
                <span className={`rounded px-1.5 py-0.2 text-[10px] tabular-nums ${active ? 'bg-white/20' : 'bg-[var(--bg-card)]'}`}>
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div className="p-4">
        {activeTab === 'manifest' && (
          <div className="space-y-5">
            <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <div className="rounded-lg bg-[var(--bg-elevated)] p-3">
                <dt className="text-xs text-[var(--text-muted)]">{labels.modId}</dt>
                <dd className="mt-1 break-all font-mono text-sm text-[var(--text)]">{modId || labels.unknown}</dd>
              </div>
              <div className="rounded-lg bg-[var(--bg-elevated)] p-3">
                <dt className="text-xs text-[var(--text-muted)]">{labels.version}</dt>
                <dd className="mt-1 font-mono text-sm text-[var(--text)]">{version || labels.unknown}</dd>
              </div>
              <div className="rounded-lg bg-[var(--bg-elevated)] p-3">
                <dt className="text-xs text-[var(--text-muted)]">{t('resourceWorkbenchV2.modWorkbench.minGameVersion')}</dt>
                <dd className="mt-1 font-mono text-sm text-[var(--text)]">{minGameVersion || labels.unknown}</dd>
              </div>
              {displayName && (
                <div className="rounded-lg bg-[var(--bg-elevated)] p-3">
                  <dt className="text-xs text-[var(--text-muted)]">{t('resourceWorkbenchV2.modWorkbench.displayName')}</dt>
                  <dd className="mt-1 break-words text-sm text-[var(--text)]">{displayName}</dd>
                </div>
              )}
              {author && (
                <div className="rounded-lg bg-[var(--bg-elevated)] p-3">
                  <dt className="text-xs text-[var(--text-muted)]">{t('resourceWorkbenchV2.author')}</dt>
                  <dd className="mt-1 break-words text-sm text-[var(--text)]">{author}</dd>
                </div>
              )}
              {repo && (
                <div className="rounded-lg bg-[var(--bg-elevated)] p-3">
                  <dt className="text-xs text-[var(--text-muted)]">{t('resourceWorkbenchV2.modWorkbench.repo')}</dt>
                  <dd className="mt-1 break-all font-mono text-sm text-[var(--text)]">{repo}</dd>
                </div>
              )}
              {subtitle && (
                <div className="rounded-lg bg-[var(--bg-elevated)] p-3 sm:col-span-2 lg:col-span-3">
                  <dt className="text-xs text-[var(--text-muted)]">{t('resourceWorkbenchV2.modWorkbench.subtitle')}</dt>
                  <dd className="mt-1 break-words text-sm text-[var(--text)]">{subtitle}</dd>
                </div>
              )}
            </dl>

            {gameVersions.length > 0 && (
              <div>
                <h4 className="text-xs font-semibold text-[var(--text-muted)]">{labels.gameVersions}</h4>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {gameVersions.map((item) => (
                    <span key={item} className="rounded bg-[var(--bg-elevated)] px-2.5 py-1 font-mono text-xs text-[var(--text)]">
                      {item}
                    </span>
                  ))}
                </div>
              </div>
            )}

            <div>
              <h4 className="text-xs font-semibold text-[var(--text-muted)]">{labels.dependencies}</h4>
              {dependencies.length > 0 ? (
                <ul className="mt-2 space-y-1.5">
                  {dependencies.map((dep, index) => {
                    const style = DEPENDENCY_KIND_STYLES[dep.kind] || DEPENDENCY_KIND_STYLES.required;
                    return (
                      <li key={`${dep.kind}:${dep.mod_id}:${index}`} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[var(--bg-elevated)] px-3 py-2 text-sm">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={`rounded border px-2 py-0.5 text-[11px] font-medium ${style.cls}`}>
                            {t(style.labelKey)}
                          </span>
                          <span className="break-all font-mono text-[var(--text)]">{dep.mod_id}</span>
                        </div>
                        {dep.version_constraint && (
                          <span className="font-mono text-xs text-[var(--text-muted)]">{dep.version_constraint}</span>
                        )}
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <div className="mt-2 rounded-lg border border-dashed border-[var(--border)] p-4 text-sm text-[var(--text-muted)]">
                  {labels.noDependencies}
                </div>
              )}
            </div>

            {manifest && (
              <details className="rounded-lg border border-[var(--border)] bg-[var(--bg-elevated)]/40 p-3">
                <summary className="cursor-pointer text-xs font-semibold text-[var(--text-secondary)]">
                  {t('resourceWorkbenchV2.modWorkbench.viewManifestJson')}
                </summary>
                <pre className="mt-3 max-h-72 overflow-auto rounded bg-[var(--bg-card)] p-3 font-mono text-xs text-[var(--text-secondary)]">
                  {JSON.stringify(manifest, null, 2)}
                </pre>
              </details>
            )}
          </div>
        )}

        {activeTab === 'content' && (
          <div className="space-y-4">
            {indexLoading ? (
              <div role="status" className="text-sm text-[var(--text-muted)]">{labels.indexLoading}</div>
            ) : indexError ? (
              <div role="alert" className="rounded-lg border border-red-500/30 bg-red-500/5 p-3 text-sm text-red-700 dark:text-red-300">
                {labels.indexLoadFailed}: {indexError}
              </div>
            ) : (
              <>
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => setSelectedContentType('all')}
                      className={`rounded-lg px-2.5 py-1 text-xs ${
                        selectedContentType === 'all'
                          ? 'bg-[var(--primary)] text-white'
                          : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text)]'
                      }`}
                    >
                      {t('resourceWorkbenchV2.modWorkbench.allContent', { count: contents.length })}
                    </button>
                    {contentTypes.map(([type, count]) => (
                      <button
                        key={type}
                        type="button"
                        onClick={() => setSelectedContentType(type)}
                        className={`rounded-lg px-2.5 py-1 text-xs ${
                          selectedContentType === type
                            ? 'bg-[var(--primary)] text-white'
                            : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text)]'
                        }`}
                      >
                        {CONTENT_TYPE_KEYS[type] ? t(CONTENT_TYPE_KEYS[type]) : type} ({count})
                      </button>
                    ))}
                  </div>
                  <label className="relative flex items-center">
                    <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-[var(--text-muted)]" />
                    <input
                      type="search"
                      value={contentQuery}
                      onChange={(event) => setContentQuery(event.target.value)}
                      placeholder={t('resourceWorkbenchV2.modWorkbench.filterContentPlaceholder')}
                      className="h-9 w-full rounded-lg border border-[var(--border)] bg-[var(--bg-elevated)] pl-8 pr-3 text-xs text-[var(--text)] sm:w-56"
                    />
                  </label>
                </div>

                {filteredContents.length > 0 ? (
                  <ul className="grid gap-2 sm:grid-cols-2">
                    {filteredContents.map((item) => (
                      <li key={item.public_id} className="rounded-lg border border-[var(--border)] bg-[var(--bg-elevated)]/60 p-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded bg-[var(--bg-card)] px-2 py-0.5 text-[11px] font-medium text-[var(--primary-text)]">
                            {CONTENT_TYPE_KEYS[item.content_type] ? t(CONTENT_TYPE_KEYS[item.content_type]) : item.content_type}
                          </span>
                          <span className="break-all text-sm font-medium text-[var(--text)]">
                            {item.display_name || item.internal_name}
                          </span>
                        </div>
                        {item.display_name && item.display_name !== item.internal_name && (
                          <code className="mt-1 block break-all text-xs text-[var(--text-muted)]">{item.internal_name}</code>
                        )}
                        {item.description && (
                          <p className="mt-2 whitespace-pre-wrap break-words text-xs text-[var(--text-secondary)]">
                            {item.description}
                          </p>
                        )}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="rounded-lg border border-dashed border-[var(--border)] p-5 text-sm text-[var(--text-muted)]">
                    {labels.noIndexedContent}
                  </div>
                )}

                {contentPagination.has_more && (
                  <button
                    type="button"
                    disabled={loadingMore}
                    onClick={() => void loadMoreContent()}
                    className="inline-flex min-h-10 items-center justify-center rounded-lg border border-[var(--border)] px-3 text-sm text-[var(--primary-text)] disabled:opacity-60"
                  >
                    {loadingMore ? labels.loadingMore : labels.loadMoreContent}
                  </button>
                )}
              </>
            )}
          </div>
        )}

        {activeTab === 'localization' && (
          <div className="space-y-3">
            {indexLoading ? (
              <div role="status" className="text-sm text-[var(--text-muted)]">{labels.indexLoading}</div>
            ) : localizations.length > 0 ? (
              <ul className="grid gap-3 sm:grid-cols-2">
                {localizations.map((item) => (
                  <li key={item.locale} className="rounded-lg border border-[var(--border)] bg-[var(--bg-elevated)]/60 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-sm font-semibold text-[var(--text)]">{item.locale}</span>
                      <span className="text-sm font-semibold tabular-nums text-[var(--text)]">{item.percentage}%</span>
                    </div>
                    <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[var(--bg-card)]">
                      <div
                        className="h-full bg-[var(--primary)] transition-all"
                        style={{ width: `${Math.min(100, Math.max(0, item.percentage))}%` }}
                      />
                    </div>
                    <p className="mt-2 text-xs text-[var(--text-muted)]">
                      {item.translated_count} / {item.total_count} {labels.translatedKeys}
                    </p>
                    {item.missing_keys.length > 0 && (
                      <div className="mt-2 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <details className="flex-1">
                            <summary className="cursor-pointer text-xs text-[var(--primary-text)]">
                              {labels.missingKeys} ({item.missing_keys.length})
                            </summary>
                            <ul className="mt-2 max-h-40 space-y-1 overflow-auto">
                              {item.missing_keys.slice(0, 30).map((key) => (
                                <li key={key} className="break-all font-mono text-[11px] text-[var(--text-muted)]">
                                  {key}
                                </li>
                              ))}
                            </ul>
                          </details>
                          <button
                            type="button"
                            onClick={() => void copyMissingKeysTemplate(item)}
                            className="inline-flex shrink-0 items-center gap-1 rounded border border-[var(--border)] px-2 py-1 text-[11px] text-[var(--text-secondary)] hover:text-[var(--text)]"
                          >
                            {copiedLocale === item.locale ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
                            <span>{copiedLocale === item.locale ? t('resourceWorkbenchV2.modWorkbench.copied') : t('resourceWorkbenchV2.modWorkbench.copyMissingTemplate')}</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <div className="rounded-lg border border-dashed border-[var(--border)] p-5 text-sm text-[var(--text-muted)]">
                {labels.noLocalizationCoverage}
              </div>
            )}
          </div>
        )}

        {activeTab === 'runtime' && (
          <div className="space-y-4">
            <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-lg bg-[var(--bg-elevated)] p-3">
                <dt className="text-xs text-[var(--text-muted)]">{t('resourceWorkbenchV2.runtimeType')}</dt>
                <dd className="mt-1 font-mono text-sm uppercase text-[var(--text)]">{runtimeType || labels.unknown}</dd>
              </div>
              <div className="rounded-lg bg-[var(--bg-elevated)] p-3">
                <dt className="text-xs text-[var(--text-muted)]">{t('resourceWorkbenchV2.javaEntrypoint')}</dt>
                <dd className="mt-1 break-all font-mono text-sm text-[var(--text)]">{mainClass || t('resourceWorkbenchV2.modWorkbench.none')}</dd>
              </div>
              <div className="rounded-lg bg-[var(--bg-elevated)] p-3">
                <dt className="text-xs text-[var(--text-muted)]">{t('resourceWorkbenchV2.modWorkbench.scannedPackages')}</dt>
                <dd className="mt-1 font-mono text-sm tabular-nums text-[var(--text)]">{packages.length}</dd>
              </div>
              <div className="rounded-lg bg-[var(--bg-elevated)] p-3">
                <dt className="text-xs text-[var(--text-muted)]">{t('resourceWorkbenchV2.modWorkbench.bundledJars')}</dt>
                <dd className="mt-1 font-mono text-sm tabular-nums text-[var(--text)]">{bundledDepCount}</dd>
              </div>
            </dl>

            {nativeLibraries.length > 0 && (
              <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-800 dark:text-amber-200">
                <div className="flex items-center gap-2 font-semibold">
                  <ShieldAlert className="h-4 w-4" />
                  <span>{t('resourceWorkbenchV2.modWorkbench.nativeLibrariesDetected', { count: nativeLibraries.length })}</span>
                </div>
                <ul className="mt-2 space-y-1 font-mono text-xs">
                  {nativeLibraries.map((lib) => <li key={lib} className="break-all">{lib}</li>)}
                </ul>
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-lg border border-[var(--border)] p-3">
                <h4 className="text-xs font-semibold text-[var(--text-muted)]">{t('resourceWorkbenchV2.modWorkbench.mindustryApiReferences', { count: mindustryApis.length })}</h4>
                {mindustryApis.length > 0 ? (
                  <ul className="mt-2 max-h-48 space-y-1 overflow-auto font-mono text-xs text-[var(--text-secondary)]">
                    {mindustryApis.slice(0, 60).map((api) => <li key={api} className="break-all">{api}</li>)}
                  </ul>
                ) : (
                  <p className="mt-2 text-xs text-[var(--text-muted)]">{t('resourceWorkbenchV2.modWorkbench.noBytecodeReferences')}</p>
                )}
              </div>
              <div className="rounded-lg border border-[var(--border)] p-3">
                <h4 className="text-xs font-semibold text-[var(--text-muted)]">{t('resourceWorkbenchV2.modWorkbench.arcApiReferences', { count: arcApis.length })}</h4>
                {arcApis.length > 0 ? (
                  <ul className="mt-2 max-h-48 space-y-1 overflow-auto font-mono text-xs text-[var(--text-secondary)]">
                    {arcApis.slice(0, 60).map((api) => <li key={api} className="break-all">{api}</li>)}
                  </ul>
                ) : (
                  <p className="mt-2 text-xs text-[var(--text-muted)]">{t('resourceWorkbenchV2.modWorkbench.noBytecodeReferences')}</p>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
