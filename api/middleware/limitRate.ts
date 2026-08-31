import type { MiddlewareHandler } from "hono";
import type { Env } from "../types/events";

const limitRate: MiddlewareHandler<Env> = async (c, next) => {
  // Extract client IP address (fallback to standard loopback)
  const clientIp = c.req.header("cf-connecting-ip") || "127.0.0.1";

  // Route to the IP-specific RateLimiter Durable Object instance
  const idLimit = c.env.RATE_LIMITER.idFromName(clientIp);
  const stubLimit = c.env.RATE_LIMITER.get(idLimit);

  // Execute limit check
  const response = await stubLimit.fetch(new Request("http://internal/events"));

  // Intercept and return 429 if rate limited
  if (response.status === 429) {
    return response;
  }

  await next();
};

export default limitRate;