import type { EventLog, RiskAssessment } from "../types/events";
import { riskRules } from "../config/riskRules";

export const analyzeRisk = (event: EventLog): RiskAssessment => {
    let riskScore = 0;
    const reasons: string[] = [];

    for (const rule of riskRules) {
        if (rule.check(event)) {
            riskScore += rule.score;
            reasons.push(rule.name);
        }
    }

    return {
        riskScore,
        allowed: riskScore < 50,
        reasons,
    };
};