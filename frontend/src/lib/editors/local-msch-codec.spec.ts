import {
  createLocalBlankMapAnalysis,
  createLocalBlankSchematicBlob,
  decodeMschBytes,
  encodeMschBytes,
  mschBytesToBase64,
} from './local-msch-codec';
import type { SchematicDocument } from './editor-model';

describe('local-msch-codec', () => {
  it('encodes and decodes a schematic round-trip with blocks, rotation, and config', async () => {
    const doc: SchematicDocument = {
      quarter_turns: 0,
      mirror_x: false,
      placements: [
        {
          id: 'p1',
          source_x: 2,
          source_y: 3,
          x: 2,
          y: 3,
          block: 'conveyor',
          rotation: 2,
          original_rotation: 2,
          size: 1,
          size_offset: 0,
          config: null,
          config_editable: false,
          config_types: [],
          deleted: false,
        },
        {
          id: 'p2',
          source_x: 5,
          source_y: 5,
          x: 5,
          y: 5,
          block: 'message',
          rotation: 0,
          original_rotation: 0,
          size: 1,
          size_offset: 0,
          config: { type: 'text', value: 'Hello Mindustry' },
          config_editable: true,
          config_types: [{ type: 'text' }],
          deleted: false,
        },
      ],
    };

    const encoded = await encodeMschBytes(doc, { width: 12, height: 10, title: '测试蓝图', description: '纯前端编解码' });
    const base64 = mschBytesToBase64(encoded);
    expect(base64.startsWith('bXNja')).toBe(true);

    const decoded = await decodeMschBytes(encoded, 'test.msch');
    expect(decoded.resource_kind).toBe('schematic');
    expect(decoded.renderer_metadata.width).toBe(12);
    expect(decoded.renderer_metadata.height).toBe(10);
    expect(decoded.renderer_metadata.name).toBe('测试蓝图');
    expect(decoded.renderer_metadata.block_count).toBe(2);

    const positions = decoded.renderer_metadata.block_positions as Array<Record<string, unknown>>;
    expect(positions[0]).toMatchObject({ block: 'conveyor', x: 2, y: 3, rotation: 2 });
    expect(positions[1]).toMatchObject({
      block: 'message',
      x: 5,
      y: 5,
      config: { type: 'text', value: 'Hello Mindustry' },
    });
  });

  it('creates blank local schematic and blank local map analysis without server renderer', async () => {
    const blankBlob = await createLocalBlankSchematicBlob(8, 8, '空白蓝图');
    const blankBytes = new Uint8Array(await blankBlob.arrayBuffer());
    const decoded = await decodeMschBytes(blankBytes, 'blank.msch');
    expect(decoded.renderer_metadata).toMatchObject({ width: 8, height: 8, block_count: 0 });

    const mapAnalysis = createLocalBlankMapAnalysis(64, 64, '测试地图', 'stone', 'survival');
    expect(mapAnalysis.resource_kind).toBe('map');
    expect(mapAnalysis.renderer_metadata).toMatchObject({ width: 64, height: 64, default_floor: 'stone' });
  });
});
