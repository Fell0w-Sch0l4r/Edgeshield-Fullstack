import { Hono } from "hono";
import validateEvent from "./middleware/validateEvent";
import { analyzeRisk } from "./service/riskAnalyzer";
import limitRate from "./middleware/limitRate";
import type { EventLog, RiskAssessment, Variables, Bindings } from "./types/events";
import { countRecentPathAttempts, getRepeatedPathRisk } from "./tt";
import { analyzeRiskWithAI } from "./analizeRiskWithAI";

export { EventStore } from "./durable-objects/eventStore";
export { RateLimiter } from "./durable-objects/rateLimiter";

// Initialize the Hono application instance
const app = new Hono<{ Bindings: Bindings; Variables: Variables }>();

console.log(
	analyzeRisk({
		id: "",
		ip: "192.168.1.100",
		path: "/login",
		method: "GET",
		userAgent: "Mozilla/5.0",
		timestamp: 1724420000,
	}),
);

console.log(
	analyzeRisk({
		id: "",
		ip: "192.168.1.100",
		path: "/admin/users",
		method: "GET",
		userAgent: "Mozilla/5.0",
		timestamp: 1724420000,
	}),
);

console.log(
	analyzeRisk({
		id: "",
		ip: "192.168.1.100",
		path: "/login",
		method: "GET",
		userAgent: "curl/8.0",
		timestamp: 1724420000,
	}),
);

console.log(
	analyzeRisk({
		id: "",
		ip: "192.168.1.100",
		path: "/admin/users",
		method: "Delete",
		userAgent: "sqlmap",
		timestamp: 1724420000,
	}),
);

console.log(
	analyzeRisk({
		id: "",
		ip: "192.168.1.100",
		path: "/ADMIN/users",
		method: "DELETE",
		userAgent: "SQLMAP",
		timestamp: 1724420000,
	}),
);

// Global Middleware: Runs for every request matching any path ("*")
app.use("*", async (c, next) => {
	// Log request details before reaching the handler
	const methodAndPath = `[REQUEST] ${c.req.method} ${c.req.path}`;
	console.log(methodAndPath);

	// Pass control to the next middleware or route handler in line
	await next();

	// Log the HTTP response status code after the handler finishes executing
	console.log(`[RESPONSE] ${c.res.status}`);
});

app.use("/api/*", limitRate);

// GET /api/health: Health check endpoint
app.get("/api/health", (c) => {
	return c.json({
		status: "ok",
		service: "EdgeShield",
	});
});

// Helper function to handle risk computation & fetching historical context
async function evaluateEventRisk(
    event: EventLog,
    storeStub: DurableObjectStub,
	ai: Ai
): Promise<{ allowed: boolean; risk: RiskAssessment }> {
    const to = event.timestamp;
    const from = to - 60; // 60-second sliding window

    // Fetch recent events for IP and path analysis
    const recentUrl = `http://internal/recent-events?ip=${encodeURIComponent(event.ip)}&path=${encodeURIComponent(event.path)}&from=${from}&to=${to}`;
    const recentResponse = await storeStub.fetch(new Request(recentUrl));
    const recentEvents = await recentResponse.json<EventLog[]>();

	const aiRisk = await analyzeRiskWithAI(ai, event, recentEvents)
	console.log(aiRisk)
	const cappedAiRisk = Math.min(aiRisk.riskScore, 25);


    // Calculate path repetitions & calculate dynamic risk additions
    const recentAttempts = countRecentPathAttempts(event, recentEvents);
    const repeatedPathRisk = getRepeatedPathRisk(recentAttempts);

    // Run core risk analysis
    const risk = analyzeRisk(event);
    risk.riskScore += repeatedPathRisk;
	risk.riskScore += cappedAiRisk;

	if (cappedAiRisk > 0) {
	risk.reasons.push(
		...aiRisk.reasons.map((reason) => `AI: ${reason}`),
	);
}

    if (repeatedPathRisk > 0) {
        risk.reasons.push(
            `Repeated requests to the same path: ${recentAttempts} recent attempts`
        );
    }

    const RISK_THRESHOLD = 90;
    risk.allowed = risk.riskScore < RISK_THRESHOLD;

    return { allowed: risk.allowed, risk };
}

// POST /api/events Route Handler
app.post("/api/events", validateEvent, async (c) => {
    const event = c.get("parsedEvent");
    event.timestamp = Math.floor(Date.now() / 1000);

    // Single Durable Object stub initialization
    const storeId = c.env.EVENT_STORE.idFromName("global-store");
    const storeStub = c.env.EVENT_STORE.get(storeId);

    // 1. Evaluate Riskc.
    const { allowed, risk } = await evaluateEventRisk(event, storeStub, c.env.AI);
	

    // 2. Reject if risk threshold exceeded
    if (!allowed) {
        return c.json(
            {
                error: "Event not allowed",
                riskScore: risk.riskScore,
                reasons: risk.reasons,
            },
            403
        );
    }

    // 3. Save Event if allowed
	
    const saveResponse = await storeStub.fetch(
        new Request("http://internal/events", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(event),
        })
    );

    const savedEvent = await saveResponse.json();
    return c.json({ event: savedEvent, risk }, 201);
});
app.get("/api/events", async (c) => {
	const limitParam = c.req.query("limit");
	const cursorParam = c.req.query("cursor") ?? null;
	const ipParam = c.req.query("ip") ?? "";
	const methodParam = c.req.query("method");
	const pathParam = c.req.query("path");

	const fromParam = c.req.query("from");
	const toParam = c.req.query("to");

	const limit = limitParam ? parseInt(limitParam, 10) : 10;

	const params = new URLSearchParams();

	params.set("limit", String(limit));

	if (cursorParam) {
		params.set("cursor", cursorParam);
	}

	if (ipParam) {
		params.set("ip", ipParam);
	}

	if (methodParam) {
		params.set("method", methodParam);
	}

	if (pathParam) {
		params.set("path", pathParam);
	}

	if (fromParam) {
		params.set("from", fromParam);
	}

	if (toParam) {
		params.set("to", toParam);
	}

	if (!Number.isNaN(limit) && limit >= 1 && limit <= 100) {
		const id = c.env.EVENT_STORE.idFromName("global-store");
		const stub = c.env.EVENT_STORE.get(id);
		const response = await stub.fetch(
			new Request(
				new Request(`http://internal/events?${params.toString()}`),
			),
		);

		return response;
	}

	return c.json(
		{
			error: "Validation Error",
			message: "limit must be a number between 1 and 100",
		},
		400,
	);
});

app.get("/api/events/:id", async (c) => {
	const id = c.env.EVENT_STORE.idFromName("global-store");
	const stub = c.env.EVENT_STORE.get(id);

	const eventId = c.req.param("id");

	const response = await stub.fetch(
		new Request(`http://internal/events/${eventId}`),
	);

	return response;
});

// Export the app instance as the default module handler for runtime environments like Cloudflare Workers
export default app;
