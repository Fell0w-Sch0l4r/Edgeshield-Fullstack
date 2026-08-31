import { DurableObject } from "cloudflare:workers";
import type { EventLog, PaginatedEvents } from "../types/events";

export class EventStore extends DurableObject {
	async addEvent(event: EventLog): Promise<EventLog> {
		const id = crypto.randomUUID();
		const newEvent = { ...event, id };
		await this.ctx.storage.put(`event:${id}`, newEvent);
		return newEvent;
	}

	async getEvent(id: string): Promise<EventLog | null> {
		const event = await this.ctx.storage.get<EventLog>(`event:${id}`);
		return event ?? null;
	}

	filterEvents(
		events: EventLog[],
		ip?: string | null,
		method?: string | null,
		path?: string | null,
		from?: number | null,
		to?: number | null,
	): EventLog[] {
		let filteredEvents: EventLog[] = [...events];

		if (ip) {
			filteredEvents = filteredEvents.filter((event) => event.ip === ip);
		}

		if (method) {
			filteredEvents = filteredEvents.filter(
				(event) => event.method === method,
			);
		}

		if (path) {
			filteredEvents = filteredEvents.filter(
				(event) => event.path === path,
			);
		}

		if (from !== null && from !== undefined) {
			filteredEvents = filteredEvents.filter(
				(event) => event.timestamp >= from,
			);
		}

		if (to !== null && to !== undefined) {
			filteredEvents = filteredEvents.filter(
				(event) => event.timestamp <= to,
			);
		}
		return filteredEvents;
	}

	async listEvents(
		limit: number,
		cursor?: string | null,
		ip?: string | null,
		method?: string | null,
		path?: string | null,
		from?: number | null,
		to?: number | null,
	): Promise<PaginatedEvents> {
		//later un syant it mmelhor
		// 1. Fetch all matching event records from Durable Object storage
		const data = await this.ctx.storage.list<EventLog>({
			prefix: "event:",
		});

		//console.log(cursor);
		console.log(`from in list event is ${from}`);

		const allEvents = [...data.values()];

		// 2. Filter events (e.g. by IP address)
		const filteredEvents = this.filterEvents(
			allEvents,
			ip,
			method,
			path,
			from,
			to,
		);

		// 3. Handle cursor position if a valid cursor is provided
		let startIndex = 0;
		if (cursor) {
			const cursorIndex = filteredEvents.findIndex(
				(event) => event.id === cursor,
			);

			if (cursorIndex === -1) {
				throw new Error("Invalid cursor");
			}

			startIndex = cursorIndex + 1;
		}

		// 4. Slice the items for the current page
		const pageEvents = filteredEvents.slice(startIndex, startIndex + limit);

		// 5. Determine if additional items exist past this page
		const hasMore = startIndex + limit < filteredEvents.length;
		const nextCursor =
			hasMore && pageEvents.length > 0
				? pageEvents[pageEvents.length - 1].id
				: null;

		return {
			events: pageEvents,
			nextCursor,
		};
	}

	async fetch(request: Request): Promise<Response> {
		const url = new URL(request.url);

		// GET /events
		if (request.method === "GET" && url.pathname === "/events") {
			// 1. Extract raw query string parameters from the request URL
			const limitParam = url.searchParams.get("limit");
			const cursor = url.searchParams.get("cursor");
			const ip = url.searchParams.get("ip");
			const method = url.searchParams.get("method");
			const path = url.searchParams.get("path");
			const from = url.searchParams.get("from");
			const to = url.searchParams.get("to");

			console.log(`from is ${from}`);

			// 2. Declare variables for parsed numeric timestamps, defaulting to null
			let parsedFrom: number | null = null;
			let parsedTo: number | null = null;

			try {
				// 3. Parse and validate the 'from' parameter if present (explicit null check allows '0')
				if (from !== null) {
					const val = Number(from);
					// Verify 'from' evaluates to a valid number
					if (!Number.isNaN(val)) {
						parsedFrom = val;
					} else {
						throw new Error("Invalid from timestamp");
					}
				}

				// 4. Parse and validate the 'to' parameter if present
				if (to !== null) {
					const val = Number(to);
					// Verify 'to' evaluates to a valid number
					if (!Number.isNaN(val)) {
						parsedTo = val;
					} else {
						throw new Error("Invalid to timestamp");
					}
				}

				// 5. Enforce range rule: 'from' timestamp cannot exceed 'to' timestamp
				if (
					typeof parsedFrom === "number" &&
					typeof parsedTo === "number"
				) {
					if (parsedFrom > parsedTo) {
						return Response.json(
							{
								error: "Invalid timestamp range",
								message:
									"'from' must be less than or equal to 'to'",
							},
							{ status: 400 }, // Added HTTP 400 status to match validation responses
						);
					}
				}

				// 6. Parse 'limit' string into a base-10 integer, falling back to 10 if omitted
				const limit = limitParam ? parseInt(limitParam, 10) : 10;

				console.log(`from is ${parsedFrom}`);

				// 7. Fetch the filtered and paginated events from storage
				const result = await this.listEvents(
					limit,
					cursor,
					ip,
					method,
					path,
					parsedFrom,
					parsedTo,
				);

				// 8. Return the successful response as JSON
				return Response.json(result);
			} catch (error) {
				// 9. Safely extract error message regardless of thrown type
				const errorMessage =
					error instanceof Error
						? error.message
						: "An unknown error occurred";

				// 10. Return a 400 Bad Request JSON response for validation/runtime failures
				return Response.json(
					{
						error: errorMessage,
					},
					{ status: 400 },
				);
			}
		}

		// GET /events/:id
		if (request.method === "GET" && url.pathname.startsWith("/events/")) {
			const id = url.pathname.replace("/events/", "");
			const event = await this.getEvent(id);

			if (!event) {
				return Response.json(
					{
						error: "Not Found",
						message: `Event with ID ${id} does not exist`,
					},
					{ status: 404 },
				);
			}

			return Response.json(event);
		}

		if (request.method === "GET" && url.pathname === "/recent-events") {
			const ip = url.searchParams.get("ip");
			const path = url.searchParams.get("path");

			const fromParam = url.searchParams.get("from");
			const toParam = url.searchParams.get("to");

			const from = fromParam !== null ? Number(fromParam) : null;
			const to = toParam !== null ? Number(toParam) : null;

			console.log(from)

			const result = await this.listEvents(
				100,
				null,
				ip,
				null,
				path,
				from,
				to,
			);

			return Response.json(result.events);
		}

		// POST /events
		if (request.method === "POST" && url.pathname === "/events") {
			let event: EventLog;

			try {
				event = await request.json<EventLog>();
			} catch {
				return Response.json(
					{ error: "Invalid JSON body" },
					{ status: 400 },
				);
			}

			const newEvent = await this.addEvent(event);
			return Response.json(newEvent, { status: 201 });
		}

		// 404
		return Response.json(
			{
				error: "Not Found",
				message: `Cannot ${request.method} ${url.pathname}`,
			},
			{ status: 404 },
		);
	}
}
