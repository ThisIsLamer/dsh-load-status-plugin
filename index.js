/**
 * Host half of dsh-server-metrics: server load numbers for the sidebar.
 *
 * One authenticated Connection Fetch route answers the browser:
 *
 * - `GET …/state` → `{ cpu, memory, disk, sampledAt }`:
 *   - `cpu`: `{ percent, cores }` — busy share between two reads of the
 *     cumulative per-core counters (`os.cpus()`), so each poll reports the
 *     load since the previous poll (~5 s); the first call after boot takes
 *     two quick samples 200 ms apart for an instant reading.
 *   - `memory`: `{ percent, usedBytes, totalBytes }` — from
 *     `/proc/meminfo` `MemTotal`/`MemAvailable` (accounts for reclaimable
 *     cache), falling back to `os.totalmem()/os.freemem()`.
 *   - `disk`: `{ percent, usedBytes, totalBytes, path }` — `statfs` of the
 *     configured directory (default `/workspace`); a missing or unreadable
 *     path answers zeros with `unavailable: true` instead of failing.
 *
 * `Config.diskPath` selects the watched directory. Percentages are rounded
 * to one decimal and clamped to [0, 100].
 */

import { readFile, statfs } from 'node:fs/promises';
import os from 'node:os';
import z from '@deepseek-ai/schemastery';

export const inject = ['connection'];

export const Config = z.object({
  diskPath: z.string().default('/workspace')
    .description('Directory whose filesystem usage the disk gauge reports.'),
});

const ROUTE_PREFIX = '/api/server-metrics';
/** Pause between the two counter reads that produce the first CPU reading. */
const FIRST_SAMPLE_MS = 200;

export function apply(ctx, config) {
  const diskPath = ((config?.diskPath ?? '').trim() !== '' ? config.diskPath : '/workspace').trim();
  const metrics = new Metrics(diskPath);
  ctx.effect(() => () => metrics.dispose(), 'server-metrics: sampler');
  ctx.effect(() => ctx.connection.fetch.register({
    path: `${ROUTE_PREFIX}/state`,
    methods: ['GET'],
    requestBody: 'buffered',
    fetch: () => respond(metrics.state()),
  }), 'server-metrics: state route');
}

/** Run the route handler, turning failures into a JSON `{ error, message }` body. */
async function respond(promise) {
  try {
    return await promise;
  } catch (error) {
    console.error('server-metrics: request failed', error);
    return Response.json({ error: 'io', message: error instanceof Error ? error.message : String(error) }, { status: 500 });
  }
}

const clamp100 = (value) => Math.min(100, Math.max(0, value));
const round1 = (value) => Math.round(value * 10) / 10;
const delay = (ms) => new Promise((resolve) => {
  setTimeout(resolve, ms);
});

class Metrics {
  constructor(diskPath) {
    this.diskPath = diskPath;
    /** Last cumulative CPU counter read; null until the first request. */
    this.cpu = null;
  }

  dispose() {
    // Nothing held: counters are read per request, no timers keep the loop alive.
  }

  async state() {
    const [cpu, memory, disk] = await Promise.all([this.cpuPercent(), this.memory(), this.disk()]);
    return Response.json({ cpu, memory, disk, sampledAt: new Date().toISOString() }, {
      headers: { 'cache-control': 'no-store' },
    });
  }

  /** Summed per-core counters: `{ idle, total }` in scheduler ticks. */
  cpuCounters() {
    let idle = 0;
    let total = 0;
    const cores = os.cpus();
    for (const { times } of cores) {
      idle += times.idle;
      total += times.user + times.nice + times.sys + times.idle + times.irq;
    }
    return { idle, total, cores: cores.length };
  }

  /** Busy share between the previous request's counters and now. */
  async cpuPercent() {
    const before = this.cpu ?? await this.firstSample();
    const now = this.cpuCounters();
    this.cpu = now;
    const totalDelta = now.total - before.total;
    const idleDelta = now.idle - before.idle;
    const percent = totalDelta > 0 ? clamp100((1 - idleDelta / totalDelta) * 100) : 0;
    return { percent: round1(percent), cores: before.cores };
  }

  /** Two quick reads, so the first request after boot has a real reading. */
  async firstSample() {
    const start = this.cpuCounters();
    this.cpu = start;
    await delay(FIRST_SAMPLE_MS);
    return start;
  }

  /** Physical memory in use, preferring /proc/meminfo's reclaim-aware numbers. */
  async memory() {
    try {
      const info = await readFile('/proc/meminfo', 'utf8');
      const total = meminfoKb(info, 'MemTotal');
      const available = meminfoKb(info, 'MemAvailable') ?? meminfoKb(info, 'MemFree');
      if (total !== undefined && available !== undefined) {
        const totalBytes = total * 1024;
        const usedBytes = Math.max(0, totalBytes - available * 1024);
        return { percent: round1(clamp100((usedBytes / totalBytes) * 100)), usedBytes, totalBytes };
      }
    } catch {
      // Not Linux or unreadable: fall through to os.
    }
    const totalBytes = os.totalmem();
    const usedBytes = totalBytes - os.freemem();
    return { percent: round1(clamp100((usedBytes / totalBytes) * 100)), usedBytes, totalBytes };
  }

  /** Filesystem usage of the configured directory. */
  async disk() {
    try {
      const stats = await statfs(this.diskPath);
      const totalBytes = Number(stats.blocks) * Number(stats.bsize);
      const usedBytes = (Number(stats.blocks) - Number(stats.bfree)) * Number(stats.bsize);
      if (totalBytes <= 0) throw new Error('empty filesystem');
      return { percent: round1(clamp100((usedBytes / totalBytes) * 100)), usedBytes, totalBytes, path: this.diskPath };
    } catch (error) {
      return { percent: 0, usedBytes: 0, totalBytes: 0, path: this.diskPath, unavailable: true, message: error instanceof Error ? error.message : String(error) };
    }
  }
}

/** One `Name:  n kB` line of /proc/meminfo, in kB, or undefined. */
function meminfoKb(info, name) {
  const match = new RegExp(`^${name}:\\s+(\\d+) kB$`, 'm').exec(info);
  return match === null ? undefined : Number(match[1]);
}
