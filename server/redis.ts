import { createClient } from 'redis';
import dotenv from 'dotenv';

dotenv.config();

// Single shared client for both caching (cache-aside) and rate limiting.
// REDIS_URL defaults to the docker-compose service on localhost:6379.
const redisClient = createClient({
    url: process.env.REDIS_URL || 'redis://localhost:6379',
});

redisClient.on('connect', () => {
    console.log('Successfully connected to Redis.');
});

redisClient.on('error', (err) => {
    // Log and continue rather than crashing the process — Redis is used for
    // caching/rate-limiting here, not as the source of truth, so the app
    // should degrade gracefully (see safeGet/safeSet below) if it's down.
    console.error('Redis client error:', err.message);
});

// Connect immediately; callers await this where they need a guaranteed connection.
export const redisConnection = redisClient.connect().catch((err) => {
    console.error('Initial Redis connection failed:', err.message);
});

// --- Cache-aside helpers -------------------------------------------------
// Wrapped in try/catch so a Redis outage degrades to "always hit Postgres"
// instead of taking the API down.

export async function cacheGet<T>(key: string): Promise<T | null> {
    try {
        const value = await redisClient.get(key);
        return value ? (JSON.parse(value) as T) : null;
    } catch (error: any) {
        console.error(`Redis GET failed for key ${key}:`, error.message);
        return null;
    }
}

export async function cacheSet(key: string, value: unknown, ttlSeconds: number): Promise<void> {
    try {
        await redisClient.set(key, JSON.stringify(value), { EX: ttlSeconds });
    } catch (error: any) {
        console.error(`Redis SET failed for key ${key}:`, error.message);
    }
}

export async function cacheDel(...keys: string[]): Promise<void> {
    try {
        if (keys.length) await redisClient.del(keys);
    } catch (error: any) {
        console.error(`Redis DEL failed for keys ${keys.join(', ')}:`, error.message);
    }
}

// --- Rate limiting ---------------------------------------------------------
// Fixed-window counter using INCR + EXPIRE. Returns true if the caller is
// still within the allowed limit for this window.
export async function checkRateLimit(
    key: string,
    limit: number,
    windowSeconds: number
): Promise<{ allowed: boolean; remaining: number }> {
    try {
        const count = await redisClient.incr(key);
        if (count === 1) {
            // First hit in this window — set the window to expire.
            await redisClient.expire(key, windowSeconds);
        }
        return { allowed: count <= limit, remaining: Math.max(0, limit - count) };
    } catch (error: any) {
        console.error(`Redis rate limit check failed for key ${key}:`, error.message);
        // Fail open: if Redis is unavailable, don't block bidding.
        return { allowed: true, remaining: limit };
    }
}

export default redisClient;
