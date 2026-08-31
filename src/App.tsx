import { useEffect, useState } from "react";
import "./App.css";

interface EventLog {
	id: string;
	ip: string;
	path: string;
	method: string;
	userAgent: string;
	timestamp: number;
}

interface EventsResponse {
	events: EventLog[];
	nextCursor: string | null;
}

function App() {
	const [events, setEvents] = useState<EventLog[]>([]);
	const [loading, setLoading] = useState(true);
	const [nextCursor, setNextCursor] = useState<string | null>(null);

	const [cursorHistory, setCursorHistory] = useState<(string | null)[]>([
		null,
	]);
	const [pageIndex, setPageIndex] = useState(0);

	const [ipFilter, setIpFilter] = useState("");
	const [methodFilter, setMethodFilter] = useState("");
	const [pathFilter, setPathFilter] = useState("");

	const [fromFilter, setFromFilter] = useState("");
	const [toFilter, setToFilter] = useState("");

	async function loadEvents(cursor?: string, goingForward = false) {
		setLoading(true);

		const params = new URLSearchParams();

		params.set("limit", "5");

		if (cursor) params.set("cursor", cursor);
		if (ipFilter) params.set("ip", ipFilter);
		if (methodFilter) params.set("method", methodFilter);
		if (pathFilter) params.set("path", pathFilter);
		if (fromFilter) {
			const fromTimestamp = Math.floor(
				new Date(fromFilter).getTime() / 1000,
			);

			params.set("from", String(fromTimestamp));
		}

		if (toFilter) {
			const toTimestamp = Math.floor(new Date(toFilter).getTime() / 1000);

			params.set("to", String(toTimestamp));
		}

		if (
	fromFilter &&
	toFilter &&
	new Date(fromFilter) > new Date(toFilter)
) {
	alert("'From' must be earlier than 'To'");
	return;
}

		const response = await fetch(`/api/events?${params.toString()}`);

		const data: EventsResponse = await response.json();

		setEvents(data.events);
		setNextCursor(data.nextCursor);

		if (goingForward) {
			setCursorHistory((history) => [...history, cursor ?? null]);
			setPageIndex((index) => index + 1);
		}

		setLoading(false);
	}
	useEffect(() => {
		loadEvents();
	}, []);

	if (loading) {
		return <p>Loading events...</p>;
	}

	return (
		<div>
			<h1>EdgeShield Dashboard</h1>
			<div>
				<input
					type="text"
					placeholder="IP address"
					value={ipFilter}
					onChange={(e) => setIpFilter(e.target.value)}
				/>

				<select
					value={methodFilter}
					onChange={(e) => setMethodFilter(e.target.value)}
				>
					<option value="">All methods</option>
					<option value="GET">GET</option>
					<option value="POST">POST</option>
					<option value="PUT">PUT</option>
					<option value="PATCH">PATCH</option>
					<option value="DELETE">DELETE</option>
				</select>

				<input
					type="text"
					placeholder="Path"
					value={pathFilter}
					onChange={(e) => setPathFilter(e.target.value)}
				/>

				<input
					type="datetime-local"
					value={fromFilter}
					onChange={(e) => setFromFilter(e.target.value)}
				/>

				<input
					type="datetime-local"
					value={toFilter}
					onChange={(e) => setToFilter(e.target.value)}
				/>

				<button
					onClick={() => {
						setCursorHistory([null]);
						setPageIndex(0);
						loadEvents();
					}}
				>
					Apply Filters
				</button>
			</div>

			<table>
				<thead>
					<tr>
						<th>Method</th>
						<th>Path</th>
						<th>IP Address</th>
						<th>User Agent</th>
						<th>Timestamp</th>
					</tr>
				</thead>

				<tbody>
					{events.map((event) => (
						<tr key={event.id}>
							<td>{event.method}</td>
							<td>{event.path}</td>
							<td>{event.ip}</td>
							<td>{event.userAgent}</td>
							<td>
								{new Date(
									event.timestamp * 1000,
								).toLocaleString()}
							</td>
						</tr>
					))}
				</tbody>
			</table>

			{pageIndex > 0 && (
				<button
					onClick={() => {
						const previousCursor = cursorHistory[pageIndex - 1];

						loadEvents(previousCursor ?? undefined);

						setPageIndex((index) => index - 1);
						setCursorHistory((history) => history.slice(0, -1));
					}}
				>
					Previous
				</button>
			)}

			{nextCursor && (
				<button onClick={() => loadEvents(nextCursor, true)}>
					Next
				</button>
			)}
		</div>
	);
}

export default App;
