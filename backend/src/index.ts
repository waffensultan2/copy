import { Hono } from "hono";
import { ScanCommand } from "@aws-sdk/lib-dynamodb";
import { dynamodb } from "./lib/dynamodb";
import { cors } from "hono/cors";

const app = new Hono();

app.use(
    "/api/*",
    cors({
        origin: "http://localhost:3000",
    }),
);

app.get("/api/companies", async (c) => {
    try {
        const result = await dynamodb.send(
            new ScanCommand({
                TableName: process.env.DYNAMODB_BOOTHS_TABLE,
                ProjectionExpression: "#name",
                ExpressionAttributeNames: {
                    "#name": "name",
                },
            }),
        );

        const companies = [
            ...new Set(
                (result.Items ?? [])
                    .map((booth) => {
                        const name = booth.name as string;

                        // "AWS-Amazon Web Services - Infrastructure & DevOps Booth"
                        // → "AWS-Amazon Web Services"
                        return name.split(" - ")[0];
                    })
                    .filter(Boolean),
            ),
        ];

        return c.json({
            companies,
        });
    } catch (error) {
        console.error("DynamoDB error:", error);

        return c.json(
            {
                error: "Failed to retrieve companies",
            },
            500,
        );
    }
});

// GET /api/:company
app.get("/api/:company", async (c) => {
    try {
        const company = decodeURIComponent(c.req.param("company"));
        const search = c.req.query("search")?.toLowerCase();

        // Get all booths
        const boothsResult = await dynamodb.send(
            new ScanCommand({
                TableName: process.env.DYNAMODB_BOOTHS_TABLE,
                ProjectionExpression: "id, #name, eventId",
                ExpressionAttributeNames: {
                    "#name": "name",
                },
            }),
        );

        // Find booths belonging to this company
        const companyBooths = (boothsResult.Items ?? []).filter((booth) => {
            const boothName = booth.name as string;
            return (
                boothName.split(" - ")[0].toLowerCase() ===
                company.toLowerCase()
            );
        });

        if (companyBooths.length === 0) {
            return c.json({ error: "Company not found" }, 404);
        }

        // Get all events
        const eventsResult = await dynamodb.send(
            new ScanCommand({
                TableName: process.env.DYNAMODB_EVENTS_TABLE,
            }),
        );

        const eventMap = new Map(
            (eventsResult.Items ?? []).map((event) => [event.id, event]),
        );

        // Get all passes, count attendees per event
        const passesResult = await dynamodb.send(
            new ScanCommand({
                TableName: process.env.DYNAMODB_PASSES_TABLE,
                ProjectionExpression: "eventId",
            }),
        );

        const attendeeCountByEvent = new Map<string, number>();
        for (const pass of passesResult.Items ?? []) {
            const eventId = pass.eventId as string;
            attendeeCountByEvent.set(
                eventId,
                (attendeeCountByEvent.get(eventId) ?? 0) + 1,
            );
        }

        // Build event response
        let events = companyBooths
            .map((booth) => {
                const event = eventMap.get(booth.eventId);
                if (!event) return null;
                return {
                    id: event.id,
                    name: event.name,
                    venue: event.venue,
                    startDate: event.startDate,
                    endDate: event.endDate,
                    maxCapacity: event.maxCapacity,
                    status: event.status,
                    attendeeCount:
                        attendeeCountByEvent.get(event.id as string) ?? 0,
                    booth: {
                        id: booth.id,
                        name: booth.name,
                    },
                };
            })
            .filter(Boolean);

        // Optional event search
        if (search) {
            events = events.filter((event) =>
                event!.name.toLowerCase().includes(search),
            );
        }

        return c.json({ company, events });
    } catch (error) {
        console.error("DynamoDB error:", error);
        return c.json({ error: "Failed to retrieve company events" }, 500);
    }
});

// GET /api/:company/event/:eventId
app.get("/api/:company/event/:eventId", async (c) => {
    try {
        const company = decodeURIComponent(c.req.param("company"));
        const eventId = c.req.param("eventId");

        // Get all booths, find the one belonging to this company for this event
        const boothsResult = await dynamodb.send(
            new ScanCommand({
                TableName: process.env.DYNAMODB_BOOTHS_TABLE,
                ProjectionExpression: "id, #name, eventId",
                ExpressionAttributeNames: {
                    "#name": "name",
                },
            }),
        );

        const eventBooths = (boothsResult.Items ?? []).filter(
            (booth) => booth.eventId === eventId,
        );

        const booth = eventBooths.find((booth) => {
            const boothName = booth.name as string;
            return (
                boothName.split(" - ")[0].toLowerCase() ===
                company.toLowerCase()
            );
        });

        if (!booth) {
            return c.json(
                { error: "Booth not found for this company and event" },
                404,
            );
        }

        // Get the event
        const eventResult = await dynamodb.send(
            new ScanCommand({
                TableName: process.env.DYNAMODB_EVENTS_TABLE,
            }),
        );

        const event = (eventResult.Items ?? []).find((e) => e.id === eventId);

        if (!event) {
            return c.json({ error: "Event not found" }, 404);
        }

        // Get all visits for this event (across all booths, to compute peer ranking)
        const visitsResult = await dynamodb.send(
            new ScanCommand({
                TableName: process.env.DYNAMODB_VISITS_TABLE,
                ProjectionExpression: "boothId, visitedAt, passId",
                FilterExpression: "eventId = :eventId",
                ExpressionAttributeValues: {
                    ":eventId": eventId,
                },
            }),
        );

        const visits = visitsResult.Items ?? [];

        // Count visits per booth for peer ranking
        const visitCountByBooth = new Map<string, number>();
        for (const visit of visits) {
            const boothId = visit.boothId as string;
            visitCountByBooth.set(
                boothId,
                (visitCountByBooth.get(boothId) ?? 0) + 1,
            );
        }

        const visitCount = visitCountByBooth.get(booth.id as string) ?? 0;

        // Rank this booth against all booths at the event by visit count (descending)
        const rankedBooths = eventBooths
            .map((b) => ({
                boothId: b.id as string,
                count: visitCountByBooth.get(b.id as string) ?? 0,
            }))
            .sort((a, b) => b.count - a.count);

        const rank = rankedBooths.findIndex((b) => b.boothId === booth.id) + 1;

        // Bucket this booth's visits over time.
        // Single-day events bucket by hour, multi-day events bucket by day.
        const boothVisits = visits.filter(
            (visit) => visit.boothId === booth.id,
        );

        const startDate = new Date(event.startDate as string);
        const endDate = new Date(event.endDate as string);
        const spanMs = endDate.getTime() - startDate.getTime();
        const isSingleDay = spanMs <= 24 * 60 * 60 * 1000;

        const bucketCounts = new Map<string, number>();
        for (const visit of boothVisits) {
            const visitedAt = new Date(visit.visitedAt as string);

            const bucketKey = isSingleDay
                ? visitedAt.toISOString().slice(0, 13) + ":00" // hour bucket
                : visitedAt.toISOString().slice(0, 10); // day bucket

            bucketCounts.set(bucketKey, (bucketCounts.get(bucketKey) ?? 0) + 1);
        }

        const trafficOverTime = [...bucketCounts.entries()]
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([key, count]) => ({
                label: isSingleDay
                    ? new Date(key).toLocaleTimeString("en-US", {
                          hour: "numeric",
                          minute: "2-digit",
                      })
                    : new Date(key).toLocaleDateString("en-US", {
                          month: "short",
                          day: "numeric",
                      }),
                count,
            }));

        const passesResult = await dynamodb.send(
            new ScanCommand({
                TableName: process.env.DYNAMODB_PASSES_TABLE,
                ProjectionExpression: "id, guestId, company, jobRole, eventId",
            }),
        );

        const passById = new Map(
            (passesResult.Items ?? []).map((pass) => [pass.id, pass]),
        );

        // Unique visitors to this booth, by guestId (avoid double-counting repeat scans)
        const seenGuests = new Set<string>();
        const uniqueBoothVisitors: { company: string; jobRole: string }[] = [];

        for (const visit of boothVisits) {
            const pass = passById.get(visit.passId as string);
            if (!pass) continue;

            const guestId = pass.guestId as string;
            if (seenGuests.has(guestId)) continue;
            seenGuests.add(guestId);

            uniqueBoothVisitors.push({
                company: (pass.company as string) || "Unknown",
                jobRole: (pass.jobRole as string) || "Unknown",
            });
        }

        function breakdown(key: "company" | "jobRole") {
            const counts = new Map<string, number>();
            for (const visitor of uniqueBoothVisitors) {
                const value = visitor[key];
                counts.set(value, (counts.get(value) ?? 0) + 1);
            }
            return [...counts.entries()]
                .map(([label, count]) => ({ label, count }))
                .sort((a, b) => b.count - a.count);
        }

        const visitorProfile = {
            totalVisitors: uniqueBoothVisitors.length,
            companyBreakdown: breakdown("company"),
            jobTitleBreakdown: breakdown("jobRole"),
        };

        // Get surveys for this event, to identify the partner-question and
        // timeline-question IDs (question IDs differ per survey instance)
        const surveysResult = await dynamodb.send(
            new ScanCommand({
                TableName: process.env.DYNAMODB_SURVEYS_TABLE,
                FilterExpression: "eventId = :eventId",
                ExpressionAttributeValues: {
                    ":eventId": eventId,
                },
            }),
        );

        type QuestionMeta = {
            partnerQuestionId?: string;
            timelineQuestionId?: string;
        };

        const questionMetaBySurveyId = new Map<string, QuestionMeta>();

        for (const survey of surveysResult.Items ?? []) {
            const questions = JSON.parse(survey.questionsJson as string) as {
                id: string;
                label: string;
            }[];

            const partnerQuestion = questions.find((q) =>
                q.label.toLowerCase().includes("partner"),
            );
            const timelineQuestion = questions.find((q) =>
                q.label.toLowerCase().includes("timeline"),
            );

            questionMetaBySurveyId.set(survey.id as string, {
                partnerQuestionId: partnerQuestion?.id,
                timelineQuestionId: timelineQuestion?.id,
            });
        }

        // Get survey responses for this event
        const responsesResult = await dynamodb.send(
            new ScanCommand({
                TableName: process.env.DYNAMODB_SURVEY_RESPONSES_TABLE,
                FilterExpression: "eventId = :eventId",
                ExpressionAttributeValues: {
                    ":eventId": eventId,
                },
            }),
        );

        // Passes for this event only, keyed by guestId (a guest could have
        // passes across multiple events, so scope this to the current one)
        const eventPasses = (passesResult.Items ?? []).filter(
            (pass) => pass.eventId === eventId,
        );
        const passByGuestId = new Map(
            eventPasses.map((pass) => [pass.guestId as string, pass]),
        );

        function bucketIntent(value: string | undefined): string {
            switch (value) {
                case "Already using Cloud Services":
                    return "Already using";
                case "1-3 months":
                    return "1-3mo";
                case "3-6 months":
                    return "3-6mo";
                case "7-12 months":
                    return "7-12mo";
                case "Not Planning":
                    return "Not planning";
                default:
                    return "Unknown";
            }
        }

        // Match survey respondents whose "connect with a partner" answer is this sponsor
        const seenLeadGuests = new Set<string>();
        const leads: {
            guestId: string;
            company: string;
            jobTitle: string;
            intentBucket: string;
            visitedBooth: boolean;
        }[] = [];

        for (const response of responsesResult.Items ?? []) {
            const meta = questionMetaBySurveyId.get(
                response.surveyId as string,
            );
            if (!meta?.partnerQuestionId) continue;

            const answers = JSON.parse(response.answersJson as string) as {
                questionId: string;
                value: string;
            }[];

            const partnerAnswer = answers.find(
                (a) => a.questionId === meta.partnerQuestionId,
            )?.value;

            if (!partnerAnswer) continue;
            if (partnerAnswer.toLowerCase() !== company.toLowerCase()) continue;

            const guestId = response.guestId as string;
            if (seenLeadGuests.has(guestId)) continue; // dedupe repeat submissions
            seenLeadGuests.add(guestId);

            const timelineAnswer = answers.find(
                (a) => a.questionId === meta.timelineQuestionId,
            )?.value;

            const pass = passByGuestId.get(guestId);

            leads.push({
                guestId,
                company: (pass?.company as string) || "Unknown",
                jobTitle: (pass?.jobRole as string) || "Unknown",
                intentBucket: bucketIntent(timelineAnswer),
                visitedBooth: seenGuests.has(guestId), // reuses the booth-visitor set from visitor_profile
            });
        }

        const totalLeads = leads.length;
        const visitedCount = leads.filter((l) => l.visitedBooth).length;
        const boothVisitOverlapPct =
            totalLeads > 0 ? Math.round((visitedCount / totalLeads) * 100) : 0;

        const intentOrder = [
            "Already using",
            "1-3mo",
            "3-6mo",
            "7-12mo",
            "Not planning",
        ];

        const intentBreakdown = intentOrder.map((bucket) => ({
            label: bucket,
            count: leads.filter((l) => l.intentBucket === bucket).length,
        }));

        const leadsPayload = {
            totalLeads,
            intentBreakdown,
            boothVisitOverlapPct,
            leadList: leads.map((l) => ({
                company: l.company,
                jobTitle: l.jobTitle,
                intentBucket: l.intentBucket,
                visitedBooth: l.visitedBooth,
            })),
        };

        return c.json({
            overview: {
                event: {
                    id: event.id,
                    name: event.name,
                    venue: event.venue,
                    startDate: event.startDate,
                    endDate: event.endDate,
                    status: event.status,
                },
                booth: {
                    id: booth.id,
                    name: booth.name,
                },
                visitCount,
                peerRanking: {
                    rank,
                    totalBooths: eventBooths.length,
                },
                trafficOverTime,
            },
            visitor_profile: visitorProfile,
            leads: leadsPayload,
        });
    } catch (error) {
        console.error("DynamoDB error:", error);
        return c.json({ error: "Failed to retrieve event data" }, 500);
    }
});

export default app;
