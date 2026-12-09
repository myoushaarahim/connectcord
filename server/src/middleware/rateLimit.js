// Lightweight in-memory sliding-window IP rate limiter for production endpoints.
export const createRateLimiter = ({ windowMs = 60_000, max = 30, message = "Too many requests, please try again shortly." } = {}) => {
  const hits = new Map();

  // Periodically prune expired entries so memory stays bounded.
  const cleanup = setInterval(() => {
    const now = Date.now();
    for (const [key, timestamps] of hits.entries()) {
      const recent = timestamps.filter((t) => now - t < windowMs);
      if (recent.length === 0) hits.delete(key);
      else hits.set(key, recent);
    }
  }, Math.max(windowMs, 60_000));
  cleanup.unref?.();

  return (req, res, next) => {
    const ip = req.ip || req.socket?.remoteAddress || "unknown";
    const now = Date.now();
    const recent = (hits.get(ip) || []).filter((t) => now - t < windowMs);

    if (recent.length >= max) {
      res.set("Retry-After", String(Math.ceil(windowMs / 1000)));
      return res.status(429).json({ message });
    }

    recent.push(now);
    hits.set(ip, recent);
    next();
  };
};
