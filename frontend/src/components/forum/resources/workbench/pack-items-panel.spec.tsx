import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Simulate } from 'react-dom/test-utils';
import {
  listPackVersionItems,
  listResourcePublicVersionsV2,
  listResourcesV1,
  replacePackVersionItems,
  type ResourceWorkbenchV2Version,
} from '@/lib/api/v1/resources';
import PackItemsPanel from './pack-items-panel';

jest.mock('@/lib/api/v1/resources', () => ({
  ...jest.requireActual('@/lib/api/v1/resources'),
  listPackVersionItems: jest.fn(),
  replacePackVersionItems: jest.fn(),
  listResourcesV1: jest.fn(),
  listResourcePublicVersionsV2: jest.fn(),
}));

jest.mock('@/i18n/provider', () => ({
  useI18n: () => ({
    locale: 'en',
    t: (key: string, values?: Record<string, string | number>) => values
      ? Object.entries(values).reduce((text, [name, item]) => text.replace(`{${name}}`, String(item)), key)
      : key,
  }),
}));

const mockListItems = listPackVersionItems as jest.MockedFunction<typeof listPackVersionItems>;
const mockReplaceItems = replacePackVersionItems as jest.MockedFunction<typeof replacePackVersionItems>;
const mockListResources = listResourcesV1 as jest.MockedFunction<typeof listResourcesV1>;
const mockListResourceVersions = listResourcePublicVersionsV2 as jest.MockedFunction<typeof listResourcePublicVersionsV2>;

type TestDom = { window: Window & typeof globalThis & { close: () => void } };
const { JSDOM } = require('jsdom') as {
  JSDOM: new (html: string, options: { pretendToBeVisual: boolean; url: string }) => TestDom;
};

let dom: TestDom;
let container: HTMLDivElement;
let root: Root | null = null;
const originalGlobals = new Map<string, PropertyDescriptor | undefined>();
const GLOBALS = ['window', 'document', 'navigator', 'HTMLElement', 'Node', 'Event', 'MouseEvent', 'IS_REACT_ACT_ENVIRONMENT'];

function packVersion(publicId: string, status: string, version = '1.0.0'): ResourceWorkbenchV2Version {
  return {
    public_id: publicId,
    version,
    display_version: version,
    version_mode: 'compatibility',
    revision: 1,
    release_channel: 'release',
    recommended: status === 'published',
    game_version_min: null,
    game_version_max: null,
    status,
    published_at: status === 'published' ? '2026-10-01T00:00:00.000Z' : null,
    compatibility: [],
    dependencies: [],
    files: [],
  };
}

const PACK_ID = '11111111-1111-4111-8111-111111111111';
const VERSION_ID = '22222222-2222-4222-8222-222222222222';
const MEMBER_VERSION_A = '33333333-3333-4333-8333-333333333333';
const MEMBER_VERSION_B = '44444444-4444-4444-8444-444444444444';

async function mount(options: { versions: ResourceWorkbenchV2Version[]; selectedVersionPublicId?: string | null; isOwner?: boolean }) {
  root = createRoot(container);
  await act(async () => {
    root?.render(createElement(PackItemsPanel, {
      packPublicId: PACK_ID,
      versions: options.versions,
      selectedVersionPublicId: options.selectedVersionPublicId ?? options.versions[0]?.public_id,
      isOwner: options.isOwner ?? true,
    }));
    await Promise.resolve();
    await Promise.resolve();
  });
}

async function click(element: Element | null): Promise<void> {
  if (!element) throw new Error('Expected interactive element was not rendered');
  await act(async () => {
    (element as HTMLElement).click();
    await Promise.resolve();
  });
}

async function setValue(element: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | null, value: string): Promise<void> {
  if (!element) throw new Error('Expected form field was not rendered');
  await act(async () => {
    Simulate.change(element, { target: { value } as EventTarget & { value: string } });
  });
}

async function submitForm(form: Element | null): Promise<void> {
  if (!form) throw new Error('Expected form was not rendered');
  await act(async () => {
    form.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }));
    await Promise.resolve();
    await Promise.resolve();
  });
}

describe('PackItemsPanel', () => {
  beforeAll(() => {
    dom = new JSDOM('<!doctype html><html><body></body></html>', { pretendToBeVisual: true, url: 'http://localhost/' });
    for (const name of GLOBALS) originalGlobals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperties(globalThis, {
      window: { configurable: true, value: dom.window },
      document: { configurable: true, value: dom.window.document },
      navigator: { configurable: true, value: dom.window.navigator },
      HTMLElement: { configurable: true, value: dom.window.HTMLElement },
      Node: { configurable: true, value: dom.window.Node },
      Event: { configurable: true, value: dom.window.Event },
      MouseEvent: { configurable: true, value: dom.window.MouseEvent },
      IS_REACT_ACT_ENVIRONMENT: { configurable: true, value: true, writable: true },
    });
  });

  beforeEach(() => {
    mockListItems.mockReset();
    mockReplaceItems.mockReset();
    mockListResources.mockReset();
    mockListResourceVersions.mockReset();
    container = document.createElement('div');
    document.body.appendChild(container);
  });

  afterEach(async () => {
    if (root) {
      await act(async () => root?.unmount());
      root = null;
    }
    container.remove();
  });

  afterAll(() => {
    dom.window.close();
    for (const name of GLOBALS) {
      const descriptor = originalGlobals.get(name);
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  });

  it('shows a published Pack version read-only with its fixed members', async () => {
    mockListItems.mockResolvedValue({
      pack_public_id: PACK_ID,
      pack_version_public_id: VERSION_ID,
      items: [{ resource_version_public_id: MEMBER_VERSION_A, resource_public_id: 'member-a', resource_kind: 'map', version: '2.0.0', sort_order: 0 }],
    });

    await mount({ versions: [packVersion(VERSION_ID, 'published', '1.0.0')] });

    expect(mockListItems).toHaveBeenCalledWith(PACK_ID, VERSION_ID);
    expect(container.textContent).toContain('packItems.publishedReadOnly');
    expect(container.textContent).toContain('member-a');
    expect(container.querySelector('[data-testid="pack-items-save"]')).toBeNull();
    expect(container.querySelector('[data-testid="pack-items-search"]')).toBeNull();
  });

  it('lets the owner add, reorder and remove pinned versions on an unpublished Pack version and save them', async () => {
    mockListItems.mockResolvedValue({
      pack_public_id: PACK_ID,
      pack_version_public_id: VERSION_ID,
      items: [{ resource_version_public_id: MEMBER_VERSION_A, resource_public_id: 'member-a', resource_kind: 'map', version: '2.0.0', sort_order: 0 }],
    });
    mockListResources.mockResolvedValue({
      items: [{
        public_id: 'member-b', title: 'Member B', summary: '', resource_kind: 'mod', visibility: 'public',
        metadata: { schema_version: 1, tags: [], supported_versions: [], compatibility: [], preview: { url: null, status: 'none' } },
        latest_version: null, download_count: 0,
      }],
      pagination: { limit: 10, offset: 0, next_offset: null, has_more: false },
    });
    mockListResourceVersions.mockResolvedValue({
      items: [{ public_id: MEMBER_VERSION_B, version: '1.2.0', display_version: '1.2.0', status: 'published', release_channel: 'release', recommended: true, published_at: '2026-10-01T00:00:00.000Z' }],
    });
    mockReplaceItems.mockImplementation(async (_packId, _versionId, ids) => ({
      pack_public_id: PACK_ID,
      pack_version_public_id: VERSION_ID,
      items: ids.map((id, sort_order) => ({ resource_version_public_id: id, resource_public_id: null, resource_kind: null, version: null, sort_order })),
    }));

    await mount({ versions: [packVersion(VERSION_ID, 'pending_review')] });

    // Search and pick a candidate resource -> fetch its published versions -> add one.
    await setValue(container.querySelector('[data-testid="pack-items-search"]'), 'Member B');
    await submitForm(container.querySelector('[data-testid="pack-items-search"]')?.closest('form') || null);
    expect(mockListResources).toHaveBeenCalledWith({ limit: 10, query: 'Member B' });
    const chooseVersion = Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'packItems.showVersions');
    await click(chooseVersion || null);
    expect(mockListResourceVersions).toHaveBeenCalledWith('member-b');
    const addCandidate = Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'packItems.addVersion');
    await click(addCandidate || null);
    expect(container.querySelectorAll('[data-testid="pack-items-list"] li')).toHaveLength(2);

    // Move the new member above the existing one, then save the ordered IDs.
    const moveUp = Array.from(container.querySelectorAll('button')).filter((button) => button.textContent === 'packItems.moveUp')[1];
    await click(moveUp || null);
    await click(container.querySelector('[data-testid="pack-items-save"]'));

    expect(mockReplaceItems).toHaveBeenCalledWith(PACK_ID, VERSION_ID, [MEMBER_VERSION_B, MEMBER_VERSION_A]);
    expect(container.textContent).toContain('packItems.saved');
  });

  it('adds a member by direct UUID and rejects invalid or duplicate values', async () => {
    mockListItems.mockResolvedValue({
      pack_public_id: PACK_ID,
      pack_version_public_id: VERSION_ID,
      items: [],
    });
    await mount({ versions: [packVersion(VERSION_ID, 'pending_review')] });

    const directInput = container.querySelector('[data-testid="pack-items-direct"]') as HTMLInputElement;
    await setValue(directInput, 'not-a-uuid');
    await submitForm(directInput.closest('form'));
    expect(container.textContent).toContain('packItems.invalidUuid');

    await setValue(directInput, MEMBER_VERSION_B);
    await submitForm(directInput.closest('form'));
    expect(container.querySelectorAll('[data-testid="pack-items-list"] li')).toHaveLength(1);

    await setValue(directInput, MEMBER_VERSION_B);
    await submitForm(directInput.closest('form'));
    expect(container.textContent).toContain('packItems.duplicate');
  });

  it('is read-only for non-owners even on an unpublished version', async () => {
    mockListItems.mockResolvedValue({
      pack_public_id: PACK_ID,
      pack_version_public_id: VERSION_ID,
      items: [],
    });
    await mount({ versions: [packVersion(VERSION_ID, 'pending_review')], isOwner: false });
    expect(container.textContent).toContain('packItems.ownerOnly');
    expect(container.querySelector('[data-testid="pack-items-save"]')).toBeNull();
  });
});
