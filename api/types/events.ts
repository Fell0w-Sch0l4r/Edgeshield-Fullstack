export interface EventLog {
	id: string;
	ip: string;
	path: string;
	method: string;
	userAgent: string;
	timestamp: number;
}


export interface PaginatedEvents {
    events: EventLog[];
    nextCursor: string | null;
}

export interface RiskAssessment {
	riskScore: number;
	allowed: boolean;
	reasons: string[];
}

export interface RiskRule {
	name: string;
	score: number;
	check: (event: EventLog) => boolean;
}

export type Bindings = {
	EVENT_STORE: DurableObjectNamespace;
	RATE_LIMITER: DurableObjectNamespace;
	AI: Ai
};

export type Variables = {
	parsedEvent: EventLog;
};

export type Env = {
	Bindings: Bindings;
	Variables: Variables;
};

export interface AIRiskAssessment {
	riskScore: number;
	reasons: string[];
}