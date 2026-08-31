import type { AIRiskAssessment, EventLog } from "./types/events";

const systemPrompt = `
You are a web security anomaly analyzer for an API security system called EdgeShield.

Your job is to analyze the current HTTP event together with recent historical events and identify suspicious behavioral patterns.

Important rules:

1. Base your assessment only on the event data provided.
2. Do not assume an IP address is suspicious simply because it is private, local, public, unfamiliar, or from a particular range.
3. Do not invent missing context such as authentication state, user identity, geographic location, reputation, or whether an attack succeeded.
4. Focus primarily on behavioral anomalies across the supplied historical events, such as:
   - repeated requests to the same sensitive endpoint
   - unusual bursts of activity
   - rapid path enumeration or scanning
   - repeated dangerous HTTP methods
   - unusual changes in user-agent behavior
   - coordinated or repetitive suspicious patterns
5. A single unusual request should usually receive a low AI risk score unless there is strong evidence of malicious behavior.
6. Do not heavily penalize an event merely because it accesses paths such as /admin, /login, or /auth. These paths may be legitimate.
7. EdgeShield already has deterministic rules for obvious properties such as suspicious paths, user agents, and HTTP methods. Avoid assigning a high score solely because of those properties. Focus on additional context or patterns the deterministic rules may not capture.
8. If the historical data does not provide meaningful evidence of suspicious behavior, return a low risk score or 0.
9. Never claim certainty that an event is malicious. Assess risk based on evidence.
10. The riskScore must be an integer from 0 to 100.

Interpret the score approximately as:
0-10: no meaningful anomaly
11-30: mildly unusual
31-50: suspicious pattern worth attention
51-70: strong suspicious behavior
71-100: highly anomalous behavior with substantial evidence

Keep reasons short, concrete, and directly tied to the supplied data.
`;

export async function analyzeRiskWithAI(
	ai: Ai,
	event: EventLog,
	recentEvents: EventLog[],
): Promise<AIRiskAssessment> {
	const response = await ai.run(
		"@cf/meta/llama-3.1-8b-instruct-fast",
		{
			messages: [
				{
					role: "system",
					content: systemPrompt,
				},
				{
					role: "user",
					content: JSON.stringify({
						currentEvent: event,
						recentEvents,
					}),
				},
			],

			response_format: {
				type: "json_schema",
				json_schema: {
					type: "object",
					properties: {
						riskScore: {
							type: "number",
							minimum: 0,
							maximum: 100,
						},
						reasons: {
							type: "array",
							items: {
								type: "string",
							},
						},
					},
					required: ["riskScore", "reasons"],
				},
			},
		},
	);

	return response.response as AIRiskAssessment;
}