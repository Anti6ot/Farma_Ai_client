// src/services/ai-cache.ts
interface CacheEntry {
  response: string;
  timestamp: number;
  hitCount: number;
}

export class AICache {
  private cache = new Map<string, CacheEntry>();
  private ttl: number;
  private stats = { hits: 0, misses: 0, tokens_saved: 0 };

  constructor(ttlSeconds: number = 180) {
    this.ttl = ttlSeconds * 1000;
    // unref() чтобы интервал не мешал выходу из процесса
    if (typeof setInterval !== 'undefined') {
      const timer = setInterval(() => this.cleanup(), 10 * 60 * 1000);
      if (timer.unref) timer.unref();
    }
  }

  private buildKey(prompt: string): string {
    const normalized = prompt.substring(0, 500).replace(/\s+/g, ' ').trim();
    let hash = 0;
    for (let i = 0; i < normalized.length; i++) {
      const char = normalized.charCodeAt(i);
      hash = ((hash << 5) - hash) + char;
      hash |= 0;
    }
    return `c_${Math.abs(hash).toString(36)}`;
  }

  async getOrFetch(prompt: string, fetchFn: () => Promise<string>): Promise<string> {
    const key = this.buildKey(prompt);
    const now = Date.now();

    const cached = this.cache.get(key);
    if (cached && (now - cached.timestamp) < this.ttl) {
      this.stats.hits++;
      this.stats.tokens_saved += Math.ceil(prompt.length / 4);
      cached.hitCount++;
      console.log(`💾 CACHE HIT (${cached.hitCount}×)`);
      return cached.response;
    }

    this.stats.misses++;
    const response = await fetchFn();

    this.cache.set(key, { response, timestamp: now, hitCount: 1 });
    return response;
  }

  getStats() {
    const total = this.stats.hits + this.stats.misses;
    const hitRate = total > 0 ? ((this.stats.hits / total) * 100).toFixed(1) : '0';
    return {
      hits: this.stats.hits,
      misses: this.stats.misses,
      hitRate: `${hitRate}%`,
      cachedEntries: this.cache.size,
      estimatedTokensSaved: this.stats.tokens_saved
    };
  }

  clear() {
    this.cache.clear();
    this.stats = { hits: 0, misses: 0, tokens_saved: 0 };
  }

  private cleanup() {
    const now = Date.now();
    for (const [key, entry] of this.cache) {
      if (now - entry.timestamp > this.ttl) {
        this.cache.delete(key);
      }
    }
  }
}

const ttl = parseInt(process.env.AI_CACHE_TTL || '180');
export const aiCache = new AICache(ttl);