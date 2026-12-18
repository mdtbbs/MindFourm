/**
 * Label suffixes for the dynamic `resourceChangeSummary.groups.*` and
 * `resourceChangeSummary.fields.*` catalog keys.
 *
 * This module stays free of React imports so the root
 * `tests/frontend-i18n.spec.ts` suite can assert every dynamic key against all
 * four locale catalogs without pulling the client component into the backend
 * test gate.
 */
export const GROUP_LABEL_KEYS: Record<string, string> = {
  metadata: 'metadata',
  'content:block': 'contentBlock',
  'content:item': 'contentItem',
  'content:liquid': 'contentLiquid',
  'content:unit': 'contentUnit',
  'content:planet': 'contentPlanet',
  'content:techNode': 'contentTechNode',
  'content:other': 'contentOther',
  blocks: 'blocks',
  materials: 'materials',
  production: 'production',
  resources: 'resources',
  cores: 'cores',
  spawns: 'spawns',
  waves: 'waves',
};

/** Metadata fields each kind asks `metadataEntries` to render as labelled changes. */
export const SCHEMATIC_METADATA_FIELDS: Record<string, string> = {
  width: 'width',
  height: 'height',
  block_count: 'blockCount',
};

export const MAP_METADATA_FIELDS: Record<string, string> = {
  width: 'width',
  height: 'height',
  game_mode: 'gameMode',
  planet: 'planet',
  player_count: 'playerCount',
  playtime_seconds: 'playtimeSeconds',
};

/** Every `resourceChangeSummary.fields.*` suffix the summary can reference. */
export const SUMMARY_FIELD_LABEL_KEYS = [
  'width', 'height', 'blockCount', 'gameMode', 'planet', 'playerCount', 'playtimeSeconds',
  'count', 'enemyCount', 'bossCount', 'powerDelta', 'logicProcessors',
  'throughputChanged', 'rulesChanged',
] as const;

/** Catalog keys for the change-status labels rendered on each row. */
export const STATUS_LABEL_KEYS: Record<'added' | 'removed' | 'changed' | 'renamed', string> = {
  added: 'resourceChangeSummary.statusAdded',
  removed: 'resourceChangeSummary.statusRemoved',
  changed: 'resourceChangeSummary.statusChanged',
  renamed: 'resourceChangeSummary.statusRenamed',
};
