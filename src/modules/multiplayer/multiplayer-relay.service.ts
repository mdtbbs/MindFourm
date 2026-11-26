import { HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { createHmac, randomBytes, timingSafeEqual } from 'crypto';
import { In, IsNull, MoreThan, Repository } from 'typeorm';
import { ApiV1Exception } from '../../common/exceptions/api-v1.exception';
import { lookupV1ErrorCode } from '../../common/contracts/v1-error-codes';
import { RedisService } from '../../database/redis.service';
import { MultiplayerPeer } from '../../entities/multiplayer-peer.entity';
import { MultiplayerRelayAllocation } from '../../entities/multiplayer-relay-allocation.entity';
import { RealtimeEventsService } from '../realtime/realtime-events.service';
import { RelayAgentRegisterDto, RelayAllocationAckDto } from './dto/multiplayer.dto';

export const RELAY_CREDENTIAL_TTL_SECONDS = 120;

export interface RelayAgentRecord {
  agent_id: string;
  endpoint: string;
  region: string | null;
  capacity: number;
  active_allocations: number;
  capabilities: Record<string, unknown>;
  last_heartbeat_at: number;
}

interface RelayCredentialClaims {
  relay_session_id: string;
  session_id: string;
  peer_id: string;
  agent_id: string;
  expiry: number;
}

function opaqueId(prefix: string): string {
  return `${prefix}_${randomBytes(16).toString('base64url')}`;
}

/** Relay 分配时间保存在 MySQL DATETIME（FSP 0），按整秒对齐。 */
function nextRelayCredentialExpiry(currentExpiry?: Date): Date {
  const ttlExpiry = Math.ceil((Date.now() + RELAY_CREDENTIAL_TTL_SECONDS * 1000) / 1000) * 1000;
  const afterCurrentExpiry = currentExpiry
    ? (Math.floor(currentExpiry.getTime() / 1000) + 1) * 1000
    : 0;
  return new Date(Math.max(ttlExpiry, afterCurrentExpiry));
}

function signRelayCredential(
  secret: string,
  allocation: { id: string; session_id: string; peer_id: string; agent_id: string },
  expiresAt: Date,
): string {
  const payload = {
    relay_session_id: allocation.id,
    session_id: allocation.session_id,
    peer_id: allocation.peer_id,
    agent_id: allocation.agent_id,
    expiry: Math.floor(expiresAt.getTime() / 1000),
  };
  const serialized = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signature = createHmac('sha256', secret).update(serialized).digest('base64url');
  return `${serialized}.${signature}`;
}

function verifyRelayCredential(credential: string, secret: string): RelayCredentialClaims | null {
  const parts = credential.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]
    || !/^[A-Za-z0-9_-]+$/.test(parts[0]) || !/^[A-Za-z0-9_-]+$/.test(parts[1])) return null;
  const suppliedSignature = Buffer.from(parts[1], 'base64url');
  if (suppliedSignature.toString('base64url') !== parts[1]) return null;
  const expectedSignature = createHmac('sha256', secret).update(parts[0]).digest();
  if (suppliedSignature.length !== expectedSignature.length
    || !timingSafeEqual(suppliedSignature, expectedSignature)) return null;

  try {
    const payloadBytes = Buffer.from(parts[0], 'base64url');
    if (payloadBytes.toString('base64url') !== parts[0]) return null;
    const payload = JSON.parse(payloadBytes.toString('utf8')) as Record<string, unknown>;
    const expectedKeys = ['agent_id', 'expiry', 'peer_id', 'relay_session_id', 'session_id'];
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)
      || Object.keys(payload).length !== expectedKeys.length
      || expectedKeys.some((key) => !Object.prototype.hasOwnProperty.call(payload, key))
      || typeof payload.relay_session_id !== 'string'
      || typeof payload.session_id !== 'string'
      || typeof payload.peer_id !== 'string'
      || typeof payload.agent_id !== 'string'
      || !Number.isSafeInteger(payload.expiry)) return null;
    return payload as unknown as RelayCredentialClaims;
  } catch {
    return null;
  }
}

function explicitRelayPort(endpoint: string): number | null {
  const match = endpoint.match(/^[a-z][a-z\d+.-]*:\/\/(?:\[[^\]]+\]|[^/:?#@]+):(\d+)(?:[/?#]|$)/i);
  if (!match) return null;
  const port = Number(match[1]);
  return Number.isInteger(port) && port >= 1 && port <= 65535 ? port : null;
}

function isMultiplayerV1Endpoint(value: string): boolean {
  try {
    const endpoint = new URL(value);
    return endpoint.protocol === 'wss:' && !!endpoint.hostname && explicitRelayPort(value) !== null
      && endpoint.pathname === '/relay/v1' && !endpoint.username && !endpoint.password
      && !endpoint.search && !endpoint.hash;
  } catch {
    return false;
  }
}

function fail(status: number, code: string, details: unknown[] = []): never {
  const definition = lookupV1ErrorCode(code);
  throw new ApiV1Exception(
    code,
    (definition?.httpStatus ?? status) as HttpStatus,
    definition?.defaultMessage ?? code,
    definition?.retryable ?? false,
    details,
    status,
  );
}

/**
 * 多人联机中继（Relay）分配、凭证签发/核销与 Agent 生命周期服务（从 MultiplayerService 拆分）
 */
@Injectable()
export class MultiplayerRelayService {
  constructor(
    @InjectRepository(MultiplayerPeer)
    private readonly peers: Repository<MultiplayerPeer>,
    @InjectRepository(MultiplayerRelayAllocation)
    private readonly relayAllocations: Repository<MultiplayerRelayAllocation>,
    private readonly redis: RedisService,
    private readonly realtime: RealtimeEventsService,
    private readonly config: ConfigService,
  ) {}

  async allocateRelayForPeer(sessionId: string, peerId: string) {
    const secret = this.config.get<string>('multiplayer.relayCredentialSecret') || '';
    if (secret.length < 32) fail(503, 'RELAY_UNAVAILABLE');
    const reservation = await this.withRelayLock(`multiplayer:relay:session-lock:${sessionId}`, async () => {
      return this.withRelayLock(`multiplayer:relay:peer-lock:${peerId}`, async () => {
        const now = new Date();
        const existing = await this.relayAllocations.findOne({ where: {
          peer_id: peerId, status: In(['active', 'connected']), expires_at: MoreThan(now),
        } });
        if (existing) {
          if (existing.status !== 'connected' || !existing.connection_id) fail(429, 'RELAY_LIMIT_REACHED');
          const connectionId = existing.connection_id;
          return this.withRelayAgentLock(existing.agent_id, async () => {
            const key = `multiplayer:relay:agent:${existing.agent_id}`;
            const raw = await this.redis.get(key);
            if (!raw) return null;
            let agent: RelayAgentRecord;
            try { agent = JSON.parse(raw) as RelayAgentRecord; } catch { return null; }
            if (agent.agent_id !== existing.agent_id || !isMultiplayerV1Endpoint(agent.endpoint)) return null;
            const identity = {
              id: existing.id, peer_id: peerId, agent_id: existing.agent_id,
              status: 'connected' as const, connection_id: connectionId,
            };

            for (let attempt = 0; attempt < 3; attempt++) {
              const now = new Date();
              const current = await this.relayAllocations.findOneBy({
                ...identity, expires_at: MoreThan(now),
              });
              if (!current) return null;

              const existingPending = current.pending_expires_at;
              if (existingPending
                && existingPending.getTime() > now.getTime()
                && existingPending.getTime() > current.expires_at.getTime()) {
                return { agent, allocationId: current.id, expiresAt: existingPending };
              }

              const pendingExpiresAt = nextRelayCredentialExpiry(current.expires_at);
              const staged = await this.relayAllocations.update({
                ...identity,
                expires_at: MoreThan(now),
                pending_expires_at: existingPending ?? IsNull(),
              }, { pending_expires_at: pendingExpiresAt });
              if (!staged.affected) continue;

              const renewed = await this.relayAllocations.findOneBy(identity);
              const readAt = new Date();
              if (!renewed || renewed.expires_at.getTime() <= readAt.getTime()) return null;
              if (renewed.pending_expires_at
                && renewed.pending_expires_at.getTime() > readAt.getTime()
                && renewed.pending_expires_at.getTime() > renewed.expires_at.getTime()) {
                return { agent, allocationId: renewed.id, expiresAt: renewed.pending_expires_at };
              }
            }
            return null;
          });
        }

        const sessionAllocations = await this.relayAllocations.find({ where: {
          session_id: sessionId, status: In(['active', 'connected']), expires_at: MoreThan(now),
        } });
        const liveAgentIds = [...new Set(sessionAllocations.map((allocation) => allocation.agent_id))];
        if (liveAgentIds.length > 1) fail(503, 'RELAY_UNAVAILABLE');
        const pinnedAgentId = liveAgentIds[0] || null;
        const registeredIds = pinnedAgentId
          ? [`multiplayer:relay:agent:${pinnedAgentId}`]
          : await this.redis.scanKeys('multiplayer:relay:agent:*');
        const agents: RelayAgentRecord[] = [];
        for (const key of registeredIds) {
          const raw = await this.redis.get(key);
          if (!raw) continue;
          try {
            const record = JSON.parse(raw) as RelayAgentRecord;
            if (record.agent_id && record.capacity > 0 && isMultiplayerV1Endpoint(record.endpoint)
              && (!pinnedAgentId || record.agent_id === pinnedAgentId)) {
              agents.push(record);
            }
          } catch { /* 忽略格式异常的存活记录 */ }
        }
        if (!pinnedAgentId) agents.sort((a, b) => a.active_allocations / a.capacity - b.active_allocations / b.capacity);

        for (const candidate of agents) {
          const result = await this.withRelayAgentLock(candidate.agent_id, async () => {
            const key = `multiplayer:relay:agent:${candidate.agent_id}`;
            const raw = await this.redis.get(key);
            if (!raw) return null;
            let agent: RelayAgentRecord;
            try { agent = JSON.parse(raw) as RelayAgentRecord; } catch { return null; }
            if (agent.agent_id !== candidate.agent_id || !isMultiplayerV1Endpoint(agent.endpoint)
              || !Number.isSafeInteger(agent.capacity) || agent.capacity < 1) return null;
            const activeCount = await this.relayAllocations.count({
              where: { agent_id: agent.agent_id, status: In(['active', 'connected']), expires_at: MoreThan(new Date()) },
            });
            if (activeCount >= agent.capacity) return null;

            const allocationId = opaqueId('rly');
            const expiresAt = nextRelayCredentialExpiry();
            await this.relayAllocations.save(this.relayAllocations.create({
              id: allocationId, session_id: sessionId, peer_id: peerId, agent_id: agent.agent_id,
              status: 'active', connection_id: null, connected_at: null, pending_expires_at: null, expires_at: expiresAt,
            }));
            agent.active_allocations = activeCount + 1;
            await this.redis.set(key, JSON.stringify(agent), 45).catch(() => null);
            return { agent, allocationId, expiresAt };
          });
          if (result) return result;
        }
        return null;
      });
    });
    if (!reservation) fail(503, 'RELAY_UNAVAILABLE');
    const { agent, allocationId, expiresAt } = reservation;
    const credential = signRelayCredential(secret, {
      id: allocationId, session_id: sessionId, peer_id: peerId, agent_id: agent.agent_id,
    }, expiresAt);
    await this.realtime.emitSession(sessionId, 'relay.allocated', {
      session_id: sessionId, peer_id: peerId, allocation_id: allocationId, agent_id: agent.agent_id,
    });
    return {
      allocation_id: allocationId,
      agent_id: agent.agent_id,
      endpoint: agent.endpoint,
      credential,
      expires_in: RELAY_CREDENTIAL_TTL_SECONDS,
    };
  }

  async registerRelayAgent(agent: RelayAgentRegisterDto) {
    this.assertRelayAgentAllowed(agent.agent_id);
    let endpoint: URL;
    try { endpoint = new URL(agent.endpoint); } catch { fail(400, 'CANDIDATE_INVALID'); }
    const port = explicitRelayPort(agent.endpoint);
    if (!['wss:', 'udp:', 'quic:', 'tcp:'].includes(endpoint.protocol)
      || !endpoint.hostname || port === null
      || endpoint.username || endpoint.password || endpoint.search || endpoint.hash) fail(400, 'CANDIDATE_INVALID');
    if (endpoint.protocol === 'wss:' && endpoint.pathname !== '/relay/v1') fail(400, 'CANDIDATE_INVALID');
    const record = await this.withRelayAgentLock(agent.agent_id, async () => {
      const active_allocations = await this.relayAllocations.count({ where: {
        agent_id: agent.agent_id, status: In(['active', 'connected']), expires_at: MoreThan(new Date()),
      } });
      const value: RelayAgentRecord = {
        agent_id: agent.agent_id, endpoint: agent.endpoint, region: agent.region || null, capacity: agent.capacity,
        active_allocations, capabilities: agent.capabilities || {}, last_heartbeat_at: Date.now(),
      };
      await this.redis.set(`multiplayer:relay:agent:${agent.agent_id}`, JSON.stringify(value), 45);
      return value;
    });
    if (!record) fail(503, 'RELAY_UNAVAILABLE');
    return { agent_id: agent.agent_id, registered: true, expires_in: 45 };
  }

  async heartbeatRelayAgent(agentId: string) {
    this.assertRelayAgentAllowed(agentId);
    const key = `multiplayer:relay:agent:${agentId}`;
    const record = await this.withRelayAgentLock(agentId, async () => {
      const raw = await this.redis.get(key);
      if (!raw) return null;
      let value: RelayAgentRecord;
      try { value = JSON.parse(raw) as RelayAgentRecord; } catch { return null; }
      value.active_allocations = await this.relayAllocations.count({ where: {
        agent_id: agentId, status: In(['active', 'connected']), expires_at: MoreThan(new Date()),
      } });
      value.last_heartbeat_at = Date.now();
      await this.redis.set(key, JSON.stringify(value), 45);
      return value;
    });
    if (!record) fail(404, 'RELAY_UNAVAILABLE');
    return { agent_id: agentId, accepted: true, expires_in: 45 };
  }

  async consumeRelayCredential(agentId: string, input: RelayAllocationAckDto) {
    this.assertRelayAgentAllowed(agentId);
    const secret = this.config.get<string>('multiplayer.relayCredentialSecret') || '';
    if (secret.length < 32) fail(503, 'RELAY_UNAVAILABLE');
    const claims = verifyRelayCredential(input.credential, secret);
    if (!claims || claims.relay_session_id !== input.allocation_id || claims.agent_id !== agentId) {
      fail(403, 'SESSION_PERMISSION_DENIED');
    }

    const allocation = await this.relayAllocations.findOneBy({ id: input.allocation_id, agent_id: agentId });
    if (!allocation || allocation.status === 'revoked' || allocation.status === 'expired'
      || allocation.expires_at.getTime() <= Date.now()) fail(503, 'RELAY_UNAVAILABLE');
    if (claims.session_id !== allocation.session_id || claims.peer_id !== allocation.peer_id) {
      fail(403, 'SESSION_PERMISSION_DENIED');
    }

    const peer = await this.peers.findOneBy({ id: allocation.peer_id, session_id: allocation.session_id });
    if (!peer || peer.status !== 'active') fail(404, 'PEER_EXPIRED');

    if (allocation.status === 'connected') {
      if (allocation.connection_id !== input.connection_id) fail(429, 'RELAY_LIMIT_REACHED');
      const now = new Date();
      const pendingExpiry = allocation.pending_expires_at;
      if (pendingExpiry && claims.expiry === Math.floor(pendingExpiry.getTime() / 1000)
        && pendingExpiry.getTime() > now.getTime()) {
        const changed = await this.relayAllocations.update({
          id: allocation.id, agent_id: agentId, status: 'connected', connection_id: input.connection_id,
          pending_expires_at: pendingExpiry, expires_at: MoreThan(now),
        }, { expires_at: pendingExpiry, pending_expires_at: null });
        if (!changed.affected) {
          const current = await this.relayAllocations.findOneBy({ id: allocation.id, agent_id: agentId });
          if (current?.status === 'connected' && current.connection_id === input.connection_id
            && !current.pending_expires_at && Math.floor(current.expires_at.getTime() / 1000) === claims.expiry
            && current.expires_at.getTime() > Date.now()) {
            return this.relayConnectionAck(current, peer.role, input.connection_id);
          }
          fail(403, 'SESSION_PERMISSION_DENIED');
        }
        const renewed = await this.relayAllocations.findOneBy({ id: allocation.id, agent_id: agentId });
        if (!renewed || renewed.status !== 'connected' || renewed.connection_id !== input.connection_id
          || renewed.expires_at.getTime() <= Date.now()) fail(503, 'RELAY_UNAVAILABLE');
        return this.relayConnectionAck(renewed, peer.role, input.connection_id);
      }
      if (claims.expiry !== Math.floor(allocation.expires_at.getTime() / 1000)) {
        fail(403, 'SESSION_PERMISSION_DENIED');
      }
      return this.relayConnectionAck(allocation, peer.role, input.connection_id);
    }
    if (claims.expiry !== Math.floor(allocation.expires_at.getTime() / 1000)) fail(403, 'SESSION_PERMISSION_DENIED');
    if (allocation.connection_id) fail(503, 'RELAY_UNAVAILABLE');

    const connectedAt = new Date();
    const changed = await this.relayAllocations.update({
      id: allocation.id, agent_id: agentId, status: 'active', connection_id: IsNull(), expires_at: MoreThan(connectedAt),
    }, { status: 'connected', connection_id: input.connection_id, connected_at: connectedAt });
    if (!changed.affected) {
      const current = await this.relayAllocations.findOneBy({ id: allocation.id, agent_id: agentId });
      if (!current || current.status !== 'connected' || current.connection_id !== input.connection_id
        || current.expires_at.getTime() <= Date.now()) {
        fail(429, 'RELAY_LIMIT_REACHED');
      }
      return this.relayConnectionAck(current, peer.role, input.connection_id);
    }

    const connected = await this.relayAllocations.findOneBy({ id: allocation.id, agent_id: agentId });
    if (!connected || connected.status !== 'connected' || connected.connection_id !== input.connection_id
      || connected.expires_at.getTime() <= Date.now()) {
      fail(503, 'RELAY_UNAVAILABLE');
    }
    return this.relayConnectionAck(connected, peer.role, input.connection_id);
  }

  async revokeRelayAllocation(agentId: string, allocationId: string, connectionId?: string, credential?: string) {
    this.assertRelayAgentAllowed(agentId);
    const allocation = await this.relayAllocations.findOneBy({ id: allocationId, agent_id: agentId });
    if (!allocation) fail(404, 'RELAY_UNAVAILABLE');
    if (allocation.connection_id && allocation.connection_id !== connectionId) {
      fail(403, 'SESSION_PERMISSION_DENIED');
    }
    if (allocation.status === 'revoked') return { allocation_id: allocation.id, revoked: true };
    if (allocation.status === 'expired') return { allocation_id: allocation.id, revoked: false, status: 'expired' };

    if (!allocation.connection_id) {
      const secret = this.config.get<string>('multiplayer.relayCredentialSecret') || '';
      const claims = typeof credential === 'string' && secret.length >= 32
        ? verifyRelayCredential(credential, secret)
        : null;
      const expiresAtSeconds = Math.floor(allocation.expires_at.getTime() / 1000);
      const expiryMatches = claims?.expiry === expiresAtSeconds
        || claims?.expiry === expiresAtSeconds - 1;
      if (allocation.status !== 'active' || !connectionId || !claims
        || claims.relay_session_id !== allocation.id || claims.agent_id !== agentId
        || claims.session_id !== allocation.session_id || claims.peer_id !== allocation.peer_id
        || !expiryMatches) {
        fail(403, 'SESSION_PERMISSION_DENIED');
      }
    }
    if (!(await this.transitionRelayAllocation(allocation, 'revoked', {
      status: allocation.status === 'connected' ? 'connected' : 'active',
      connection_id: allocation.connection_id,
    }))) {
      const current = await this.relayAllocations.findOneBy({ id: allocation.id, agent_id: agentId });
      if (current?.status === 'revoked' && current.connection_id === allocation.connection_id) {
        return { allocation_id: current.id, revoked: true };
      }
      fail(404, 'RELAY_UNAVAILABLE');
    }
    await this.realtime.emitSession(allocation.session_id, 'relay.revoked', {
      session_id: allocation.session_id, peer_id: allocation.peer_id, allocation_id: allocation.id,
    });
    return { allocation_id: allocation.id, revoked: true };
  }

  async transitionRelayAllocation(
    allocation: MultiplayerRelayAllocation,
    status: 'revoked' | 'expired',
    guard?: { status: 'active' | 'connected'; connection_id: string | null },
  ): Promise<boolean> {
    const changed = await this.withRelayAgentLock(allocation.agent_id, async () => {
      const where = {
        id: allocation.id,
        agent_id: allocation.agent_id,
        status: guard?.status ?? In(['active', 'connected']),
        ...(guard ? { connection_id: guard.connection_id ?? IsNull() } : {}),
      };
      const result = await this.relayAllocations.update(where, { status });
      if (!result.affected) return false;
      const key = `multiplayer:relay:agent:${allocation.agent_id}`;
      const raw = await this.redis.get(key);
      if (raw) {
        try {
          const record = JSON.parse(raw) as RelayAgentRecord;
          record.active_allocations = await this.relayAllocations.count({ where: {
            agent_id: allocation.agent_id, status: In(['active', 'connected']), expires_at: MoreThan(new Date()),
          } });
          await this.redis.set(key, JSON.stringify(record), 45);
        } catch { /* 下次心跳将重建元数据 */ }
      }
      return true;
    });
    return changed === true;
  }

  async revokeRelayAllocationsForPeer(peerId: string): Promise<void> {
    const allocations = await this.relayAllocations.find({
      where: { peer_id: peerId, status: In(['active', 'connected']) },
    });
    for (const allocation of allocations) {
      if (await this.transitionRelayAllocation(allocation, 'revoked')) {
        await this.realtime.emitSession(allocation.session_id, 'relay.revoked', {
          session_id: allocation.session_id, peer_id: allocation.peer_id, allocation_id: allocation.id,
        });
      }
    }
  }

  private relayConnectionAck(allocation: MultiplayerRelayAllocation, peerRole: string, connectionId: string) {
    return {
      allocation_id: allocation.id,
      agent_id: allocation.agent_id,
      session_id: allocation.session_id,
      peer_id: allocation.peer_id,
      peer_role: peerRole,
      connection_id: connectionId,
      expires_at: allocation.expires_at,
    };
  }

  private assertRelayAgentAllowed(agentId: string): void {
    const allowList = (this.config.get<string>('multiplayer.relayAgentIds') || '').split(',').map((value) => value.trim()).filter(Boolean);
    if (!allowList.includes(agentId)) fail(403, 'SESSION_PERMISSION_DENIED');
  }

  private async withRelayAgentLock<T>(agentId: string, action: () => Promise<T>): Promise<T | null> {
    return this.withRelayLock(`multiplayer:relay:agent-lock:${agentId}`, action);
  }

  private async withRelayLock<T>(key: string, action: () => Promise<T>): Promise<T | null> {
    const token = randomBytes(24).toString('base64url');
    if (!(await this.redis.setIfNotExists(key, token, 30))) return null;
    try { return await action(); }
    finally { await this.redis.getAndDeleteIfMatches(key, token).catch(() => null); }
  }
}
