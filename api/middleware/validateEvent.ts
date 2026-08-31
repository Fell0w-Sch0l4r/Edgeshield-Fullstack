import type { MiddlewareHandler } from "hono";
import type { Env, EventLog } from "../types/events";

const validateEvent: MiddlewareHandler<Env> = async(c, next) => {

    try {
        // Parse the JSON request body and cast it to the EventLog interface type
        const body = await c.req.json<EventLog>();
        console.log(body.ip)

        // Helper function using a TypeScript Type Predicate (val is string)
        // Ensures a value is a string and not empty or whitespace-only
        const isNonEmptyString = (val: unknown): val is string =>
            typeof val === "string" && val.trim().length > 0;

        // Validate the 'ip' property
        if (!isNonEmptyString(body.ip)) {
            return c.json(
                {
                    error: "Validation Error",
                    message: "ip must be a non-empty string",
                },
                400,
            );
        }

        // Validate the 'path' property
        if (!isNonEmptyString(body.path)) {
            return c.json(
                {
                    error: "Validation Error",
                    message: "path must be a non-empty string",
                },
                400,
            );
        }

        // Validate the 'method' property
        if (!isNonEmptyString(body.method)) {
            return c.json(
                {
                    error: "Validation Error",
                    message: "method must be a non-empty string",
                },
                400,
            );
        }

        // Validate the 'userAgent' property
        if (!isNonEmptyString(body.userAgent)) {
            return c.json(
                {
                    error: "Validation Error",
                    message: "userAgent must be a non-empty string",
                },
                400,
            );
        }

        c.set("parsedEvent", body)
        await next()
    } catch (error) {
        // Catch JSON syntax parsing errors (e.g., malformed body) and return a 400 response
        console.log("yes")
        return c.json({ error: "Invalid JSON body" }, 400);
    }


    
}

export default validateEvent