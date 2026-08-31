import type { EventLog } from "./types/events";

export function countRecentPathAttempts(
	currentEvent: EventLog,
	recentEvents: EventLog[],
): number {
	const matchingEvents = recentEvents.filter(
		(event) =>
			event.ip === currentEvent.ip && event.path === currentEvent.path,
	);

	return matchingEvents.length;
}


export function getRepeatedPathRisk(attempts: number): number {
	if (attempts >= 30) return 40;
	if (attempts >= 15) return 25;
	if (attempts >= 5) return 10;

	return 0;
}