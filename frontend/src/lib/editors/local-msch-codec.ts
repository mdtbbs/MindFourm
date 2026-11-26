import type { EditorAnalysis, EditorContentCatalog } from './editor-api';
import type { SchematicDocument } from './editor-model';
import { getBuiltinEditorCatalog } from './local-catalog';

const MSCH_MAGIC = [0x6d, 0x73, 0x63, 0x68]; // "msch"
const MSCH_VERSION = 1;

class BinaryReader {
  private view: DataView;
  private offset = 0;

  constructor(private bytes: Uint8Array) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  readByte(): number {
    if (this.offset >= this.bytes.length) throw new Error('蓝图数据意外截断');
    return this.bytes[this.offset++];
  }

  readSignedByte(): number {
    if (this.offset >= this.bytes.length) throw new Error('蓝图数据意外截断');
    const v = this.view.getInt8(this.offset);
    this.offset += 1;
    return v;
  }

  readShort(): number {
    if (this.offset + 2 > this.bytes.length) throw new Error('蓝图数据意外截断');
    const v = this.view.getInt16(this.offset, false);
    this.offset += 2;
    return v;
  }

  readUShort(): number {
    if (this.offset + 2 > this.bytes.length) throw new Error('蓝图数据意外截断');
    const v = this.view.getUint16(this.offset, false);
    this.offset += 2;
    return v;
  }

  readInt(): number {
    if (this.offset + 4 > this.bytes.length) throw new Error('蓝图数据意外截断');
    const v = this.view.getInt32(this.offset, false);
    this.offset += 4;
    return v;
  }

  readFloat(): number {
    if (this.offset + 4 > this.bytes.length) throw new Error('蓝图数据意外截断');
    const v = this.view.getFloat32(this.offset, false);
    this.offset += 4;
    return v;
  }

  readBytes(len: number): Uint8Array {
    if (len < 0 || this.offset + len > this.bytes.length) throw new Error('蓝图字节长度无效');
    const slice = this.bytes.subarray(this.offset, this.offset + len);
    this.offset += len;
    return slice;
  }

  readUTF(): string {
    const len = this.readUShort();
    return new TextDecoder().decode(this.readBytes(len));
  }

  /**
   * 解析 Mindustry TypeIO.readObject 的常见基础类型，确保顺序读取方块列表不偏移
   */
  readTypeIOObject(): Record<string, unknown> | null {
    const type = this.readByte();
    switch (type) {
      case 0: // null
        return null;
      case 1: // int
        return { type: 'integer', value: this.readInt() };
      case 2: { // long (8 bytes)
        const hi = this.readInt();
        const lo = this.readInt();
        return { type: 'long', value: `${hi}:${lo}` };
      }
      case 3: // float
        return { type: 'float', value: this.readFloat() };
      case 4: { // string
        const exists = this.readByte();
        return exists ? { type: 'text', value: this.readUTF() } : null;
      }
      case 5: { // content (byte contentType + short contentId)
        const contentType = this.readByte();
        const contentId = this.readShort();
        return { type: 'content_ref', content_type_id: contentType, content_id: contentId };
      }
      case 6: { // IntSeq
        const len = this.readShort();
        const values: number[] = [];
        for (let i = 0; i < len; i += 1) values.push(this.readInt());
        return { type: 'int_seq', values };
      }
      case 7: // Point2
        return { type: 'point', x: this.readInt(), y: this.readInt() };
      case 8: { // Point2[]
        const len = this.readByte();
        const points: Array<{ x: number; y: number }> = [];
        for (let i = 0; i < len; i += 1) {
          const packed = this.readInt();
          points.push({ x: (packed >> 16) & 0xffff, y: packed & 0xffff });
        }
        return { type: 'point_array', points };
      }
      case 9: { // TechNode (byte contentType + short id)
        const contentType = this.readByte();
        const contentId = this.readShort();
        return { type: 'tech_node', content_type_id: contentType, content_id: contentId };
      }
      case 10: // boolean
        return { type: 'boolean', value: this.readByte() !== 0 };
      case 11: // double (8 bytes)
        this.readBytes(8);
        return { type: 'double', value: 0 };
      case 12: // Building pos
        return { type: 'building_pos', pos: this.readInt() };
      case 13: // LAccess
        return { type: 'l_access', id: this.readShort() };
      case 14: { // byte[] (例如压缩后的逻辑处理器配置)
        const len = this.readInt();
        this.readBytes(len);
        return { type: 'byte_array', length: len };
      }
      case 15: // unit command (legacy byte)
        return { type: 'unit_command', id: this.readByte() };
      case 16: { // boolean[]
        const len = this.readInt();
        const values: boolean[] = [];
        for (let i = 0; i < len; i += 1) values.push(this.readByte() !== 0);
        return { type: 'boolean_array', values };
      }
      case 17: // unit id
        return { type: 'unit_id', id: this.readInt() };
      case 18: { // Vec2[]
        const len = this.readShort();
        for (let i = 0; i < len; i += 1) { this.readFloat(); this.readFloat(); }
        return { type: 'vec2_array', length: len };
      }
      case 19: // Vec2
        return { type: 'vec2', x: this.readFloat(), y: this.readFloat() };
      case 20: // Team
        return { type: 'team', id: this.readByte() };
      case 21: { // int[]
        const len = this.readShort();
        const values: number[] = [];
        for (let i = 0; i < len; i += 1) values.push(this.readInt());
        return { type: 'int_array', values };
      }
      case 22: { // Object[]
        const len = this.readInt();
        for (let i = 0; i < len; i += 1) this.readTypeIOObject();
        return { type: 'object_array', length: len };
      }
      case 23: // UnitCommand (short)
        return { type: 'unit_command', id: this.readShort() };
      default:
        throw new Error(`暂不支持的蓝图配置类型 ID: ${type}`);
    }
  }
}

class BinaryWriter {
  private chunks: number[] = [];

  writeByte(v: number) {
    this.chunks.push(v & 0xff);
  }

  writeShort(v: number) {
    this.chunks.push((v >> 8) & 0xff, v & 0xff);
  }

  writeInt(v: number) {
    this.chunks.push((v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff);
  }

  writeUTF(text: string) {
    const encoded = new TextEncoder().encode(text);
    this.writeShort(encoded.length);
    for (let i = 0; i < encoded.length; i += 1) this.chunks.push(encoded[i]);
  }

  writeTypeIOObject(config: Record<string, unknown> | null | undefined) {
    if (!config || typeof config.type !== 'string' || config.type === 'none') {
      this.writeByte(0); // null
      return;
    }
    switch (config.type) {
      case 'integer':
        this.writeByte(1);
        this.writeInt(Number(config.value) || 0);
        return;
      case 'text':
        this.writeByte(4);
        this.writeByte(1);
        this.writeUTF(String(config.value ?? ''));
        return;
      case 'boolean':
        this.writeByte(10);
        this.writeByte(config.value === true ? 1 : 0);
        return;
      case 'team':
        this.writeByte(20);
        this.writeByte(Number(config.id) || 0);
        return;
      default:
        // 未覆盖的高级类型写 null 保证文件结构合法可被 Mindustry 读取
        this.writeByte(0);
    }
  }

  toUint8Array(): Uint8Array {
    return new Uint8Array(this.chunks);
  }
}

async function zlibInflate(data: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream !== 'undefined') {
    const stream = new Blob([data as unknown as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }
  const zlib = await import('zlib');
  return new Uint8Array(zlib.inflateSync(Buffer.from(data)));
}

async function zlibDeflate(data: Uint8Array): Promise<Uint8Array> {
  if (typeof CompressionStream !== 'undefined') {
    const stream = new Blob([data as unknown as BlobPart]).stream().pipeThrough(new CompressionStream('deflate'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }
  const zlib = await import('zlib');
  return new Uint8Array(zlib.deflateSync(Buffer.from(data)));
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const digest = await crypto.subtle.digest('SHA-256', bytes as unknown as BufferSource);
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  }
  return `local-${bytes.length}`;
}

/**
 * 纯前端解析标准 Mindustry `.msch` 蓝图二进制数据
 */
export async function decodeMschBytes(
  bytes: Uint8Array,
  fileName = 'schematic.msch',
  catalog: EditorContentCatalog = getBuiltinEditorCatalog(),
): Promise<EditorAnalysis> {
  if (bytes.length < 6
    || bytes[0] !== MSCH_MAGIC[0] || bytes[1] !== MSCH_MAGIC[1]
    || bytes[2] !== MSCH_MAGIC[2] || bytes[3] !== MSCH_MAGIC[3]) {
    throw new Error('无效的 .msch 蓝图文件（缺少 msch 文件头）。');
  }
  const version = bytes[4];
  const inflated = await zlibInflate(bytes.subarray(5));
  const reader = new BinaryReader(inflated);

  const width = reader.readShort();
  const height = reader.readShort();
  if (width <= 0 || height <= 0 || width > 128 || height > 128) {
    throw new Error(`蓝图尺寸超出安全范围（${width}×${height}）。`);
  }

  const tagCount = reader.readByte();
  const tags: Record<string, string> = {};
  for (let i = 0; i < tagCount; i += 1) {
    const key = reader.readUTF();
    const val = reader.readUTF();
    tags[key] = val;
  }

  const blockCount = reader.readByte();
  const blockPalette: string[] = [];
  for (let i = 0; i < blockCount; i += 1) {
    blockPalette.push(reader.readUTF());
  }

  const tileCount = reader.readInt();
  if (tileCount < 0 || tileCount > 16_384) {
    throw new Error(`蓝图方块数量异常（${tileCount}）。`);
  }

  const catalogByName = new Map(catalog.blocks.map((b) => [b.internal_name, b]));
  const blockPositions: Array<Record<string, unknown>> = [];

  for (let i = 0; i < tileCount; i += 1) {
    const blockIdx = reader.readByte();
    const blockName = blockPalette[blockIdx] || 'copper-wall';
    const packedPos = reader.readInt();
    const x = (packedPos >>> 16) & 0xffff;
    const y = packedPos & 0xffff;
    let config: Record<string, unknown> | null = null;
    if (version === 0) {
      reader.readInt(); // legacy int config
    } else {
      config = reader.readTypeIOObject();
    }
    const rotation = reader.readByte() & 3;
    const entry = catalogByName.get(blockName);
    const size = entry?.size || 1;
    const sizeOffset = entry?.size_offset ?? -Math.floor((size - 1) / 2);

    blockPositions.push({
      block: blockName,
      x,
      y,
      rotation,
      size,
      size_offset: sizeOffset,
      config,
      config_editable: Boolean(entry?.has_config),
      config_types: entry?.config_types || [],
    });
  }

  return {
    resource_kind: 'schematic',
    file_name: tags.name ? `${tags.name}.msch` : fileName,
    sha256: await sha256Hex(bytes),
    parser_version: 'local-browser-msch-v1',
    renderer_metadata: {
      width,
      height,
      name: tags.name || fileName.replace(/\.msch$/i, ''),
      description: tags.description || '',
      tags,
      block_count: blockPositions.length,
      block_positions: blockPositions,
      block_positions_truncated: false,
    },
  };
}

/**
 * 纯前端将 SchematicDocument 编码为 Mindustry 标准 `.msch` 二进制数据
 */
export async function encodeMschBytes(
  doc: SchematicDocument,
  options: { width: number; height: number; title: string; description?: string },
): Promise<Uint8Array> {
  const active = doc.placements.filter((item) => !item.deleted);
  const width = Math.max(1, Math.min(128, options.width || 16));
  const height = Math.max(1, Math.min(128, options.height || 16));

  const writer = new BinaryWriter();
  writer.writeShort(width);
  writer.writeShort(height);

  const tags: Array<[string, string]> = [['name', options.title || '未命名蓝图']];
  if (options.description?.trim()) tags.push(['description', options.description.trim()]);
  writer.writeByte(tags.length);
  for (const [k, v] of tags) {
    writer.writeUTF(k);
    writer.writeUTF(v);
  }

  const palette: string[] = [];
  const paletteIndex = new Map<string, number>();
  for (const item of active) {
    if (!paletteIndex.has(item.block)) {
      paletteIndex.set(item.block, palette.length);
      palette.push(item.block);
    }
  }
  writer.writeByte(palette.length);
  for (const name of palette) {
    writer.writeUTF(name);
  }

  writer.writeInt(active.length);
  for (const item of active) {
    const px = doc.mirror_x ? width - 1 - item.x : item.x;
    const py = item.y;
    const rot = (doc.mirror_x ? (4 - item.rotation) : item.rotation) & 3;
    writer.writeByte(paletteIndex.get(item.block) ?? 0);
    writer.writeInt(((px & 0xffff) << 16) | (py & 0xffff));
    writer.writeTypeIOObject(item.config || null);
    writer.writeByte(rot);
  }

  const deflated = await zlibDeflate(writer.toUint8Array());
  const output = new Uint8Array(5 + deflated.length);
  output[0] = MSCH_MAGIC[0];
  output[1] = MSCH_MAGIC[1];
  output[2] = MSCH_MAGIC[2];
  output[3] = MSCH_MAGIC[3];
  output[4] = MSCH_VERSION;
  output.set(deflated, 5);
  return output;
}

export function mschBytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return typeof btoa !== 'undefined' ? btoa(binary) : Buffer.from(bytes).toString('base64');
}

/**
 * 纯前端创建空白蓝图 `.msch` Blob
 */
export async function createLocalBlankSchematicBlob(width: number, height: number, name: string): Promise<Blob> {
  const bytes = await encodeMschBytes(
    { placements: [], quarter_turns: 0, mirror_x: false },
    { width, height, title: name },
  );
  return new Blob([bytes as unknown as BlobPart], { type: 'application/octet-stream' });
}

/**
 * 纯前端创建空白地图/波次分析上下文（用于无 Java Renderer 时的本地编辑与波次 JSON 导出）
 */
export function createLocalBlankMapAnalysis(
  width: number,
  height: number,
  name: string,
  floor = 'stone',
  template: 'survival' | 'sandbox' | 'attack' | 'pvp' | 'custom' = 'survival',
): EditorAnalysis {
  const rules: Record<string, unknown> = {
    waveSpacing: 7200,
    infiniteResources: template === 'sandbox',
    attackMode: template === 'attack',
    pvp: template === 'pvp',
  };
  const centerX = Math.floor(width / 2);
  const centerY = Math.floor(height / 2);

  return {
    resource_kind: 'map',
    file_name: `${name || '新建地图'}.msav`,
    sha256: `local-map-${Date.now()}`,
    parser_version: 'local-browser-map-v1',
    renderer_metadata: {
      width,
      height,
      name: name || '新建地图',
      default_floor: floor,
      rules,
      waves: [
        { type: 'dagger', begin: 0, end: 20, spacing: 1, amount: 2, scaling: 1, shields: 0 },
      ],
      objects: [
        { kind: 'core', block: 'core-shard', x: centerX, y: centerY, team: 'sharded', rotation: 0, size: 3, size_offset: -1 },
        { kind: 'spawn', block: 'spawn', x: Math.max(2, width - 4), y: Math.max(2, height - 4), team: 'crux', rotation: 0, size: 1, size_offset: 0 },
      ],
      objects_truncated: false,
    },
  };
}
