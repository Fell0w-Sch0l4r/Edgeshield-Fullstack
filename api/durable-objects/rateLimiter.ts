import { DurableObject } from "cloudflare:workers";

export class RateLimiter extends DurableObject {
	async checkLimit(): Promise<boolean> {
		const now = Date.now();
		let requestCount =
			(await this.ctx.storage.get<number>("requestCount")) ?? 0;

		let windowStart = await this.ctx.storage.get<number>("windowStart");

		if (windowStart === undefined) {
			windowStart = now;

			await this.ctx.storage.put("windowStart", windowStart);
		}

		if (Date.now() - windowStart > 10_000) {
			requestCount = 0;
			await this.ctx.storage.put("requestCount", requestCount);

			windowStart = now
			await this.ctx.storage.put("windowStart", windowStart);
		}

		if (requestCount < 10) {
			requestCount++;
			await this.ctx.storage.put("requestCount", requestCount);
			return true;
		}

		return false;
	}

	async fetch(): Promise<Response> {
		// call checkLimit()

		// if allowed...

		// otherwise...

		let allowed = await this.checkLimit();

		if (!allowed) {
			const windowStart =
				(await this.ctx.storage.get<number>("windowStart")) ??
				Date.now();
			const elapsed = Date.now() - windowStart;
			const timeRemaining = 10_000 - elapsed;

			return Response.json(
				{
					error: "Too Many Requests",
					message: `Rate limit exceeded. Please wait ${timeRemaining / 1000} seconds before retrying.`,
				},
				{ status: 429 },
			);
		}

		return Response.json({ allowed: true }, { status: 200 });
	}
}
