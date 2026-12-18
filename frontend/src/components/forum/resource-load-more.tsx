"use client";

import { useState } from "react";
import { Resource } from "@/types";
import ResourceRow from "./resource-row";
import { resourceApi } from "@/lib/api/client";
import ErrorState from "@/components/ui/error-state";
import InlineLoading from "@/components/ui/inline-loading";
import { translate, type Locale } from "@/i18n";
import { siteProfile } from "@/config/site-profile";
import type { MapFilterValues } from "@/lib/resources/query";

interface ResourceLoadMoreProps {
  initialResources: Resource[];
  initialCursor: string | null;
  hasMore: boolean;
  categoryId?: number;
  search?: string;
  sort?: string;
  tag?: string;
  supportedVersion?: string;
  compatibility?: string;
  resourceKind?: string;
  /** Validated map/blueprint conditions; absent for every other resource kind. */
  mapFilters?: MapFilterValues;
  /**
   * Version-level Mod dependency conditions, already normalised by the page.
   * Forwarded verbatim: a continuation that dropped them would silently widen
   * the result set, and the cursor belongs to the filtered list.
   */
  requiredMods?: string;
  excludedMods?: string;
  /** Request locale, so card counters render in the visitor's language. */
  locale?: Locale;
}

export default function ResourceLoadMore({
  initialResources,
  initialCursor,
  hasMore: initialHasMore,
  categoryId,
  search,
  sort,
  tag,
  supportedVersion,
  compatibility,
  resourceKind,
  mapFilters,
  requiredMods,
  excludedMods,
  locale = siteProfile.localization.defaultLocale,
}: ResourceLoadMoreProps) {
  const t = (key: string) => translate(locale, key);
  const [resources, setResources] = useState<Resource[]>(initialResources);
  const [cursor, setCursor] = useState<string | null>(initialCursor);
  const [hasMore, setHasMore] = useState(initialHasMore);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);

  const loadMore = async () => {
    if (!cursor || loading) return;
    setLoading(true);
    setError(false);
    // The page already validated these conditions, so they are forwarded as-is:
    // a continuation that dropped them would silently widen the result set.
    const structured = mapFilters || {};
    try {
      const result = await resourceApi.list({
        cursor,
        limit: 30,
        category_id: categoryId,
        search,
        sort,
        tag,
        supported_version: supportedVersion,
        compatibility,
        resource_kind: resourceKind,
        planet: structured.planet,
        block: structured.block,
        width: structured.width,
        height: structured.height,
        required_mods: requiredMods,
        excluded_mods: excludedMods,
      });
      setResources((prev) => [...prev, ...result.data]);
      setCursor(result.next_cursor);
      setHasMore(result.has_more);
    } catch (err) {
      console.error("Failed to load more resources:", err);
      setError(true);
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {resources.map((resource) => (
          <ResourceRow key={resource.id} resource={resource} locale={locale} />
        ))}
      </div>

      <div className="mt-4">
        {error && (
          <ErrorState
            title={t('cards.loadMoreFailed')}
            description={t('cards.loadMoreFailedHint')}
            onRetry={loadMore}
            className="min-h-0 py-4"
          />
        )}
      </div>
      {hasMore && (
        <div className="mt-6 flex justify-center">
          {loading ? (
            <InlineLoading label={t('cards.loadingMore')} />
          ) : (
            <button
              onClick={loadMore}
              className="inline-flex items-center gap-2 rounded-[var(--radius)] bg-[var(--bg-elevated)] px-6 py-2 text-sm font-medium text-[var(--text)] transition-colors hover:bg-[var(--bg-card)] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {t('cards.loadMore')}
            </button>
          )}
        </div>
      )}
    </>
  );
}
