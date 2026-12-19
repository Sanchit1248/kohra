import { gunzipSync, gzipSync } from "node:zlib";
import { ConditionalCheckFailedException, DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { BatchWriteCommand, DynamoDBDocumentClient, GetCommand, PutCommand, QueryCommand, ScanCommand } from "@aws-sdk/lib-dynamodb";
import { STATIONS } from "../shared/stations";
import type { Reading } from "../shared/types";
import type { SavedTrip, Store } from "./store";

const READING_DAYS = 3;
const BATCH = 25;

/** Routes and forecasts are long lists of numbers, so they are stored compressed. */
export function packTrip({ route, forecast, ...trip }: SavedTrip) {
  return { ...trip, packed: gzipSync(JSON.stringify({ route, forecast })) };
}

export function unpackTrip(item: Record<string, unknown>): SavedTrip {
  const { packed, ...trip } = item;
  return { ...trip, ...JSON.parse(gunzipSync(packed as Uint8Array).toString("utf8")) } as SavedTrip;
}

export function dynamoStore(readingsTable: string, tripsTable: string): Store {
  const db = DynamoDBDocumentClient.from(new DynamoDBClient({}), { marshallOptions: { removeUndefinedValues: true } });

  return {
    async putReadings(readings) {
      // One batch may not contain the same key twice, and airports do send corrections.
      const unique = [...new Map(readings.map((r) => [`${r.stationId}|${r.observedAt}`, r])).values()];
      for (let i = 0; i < unique.length; i += BATCH) {
        let pending = unique.slice(i, i + BATCH).map((r) => ({
          PutRequest: { Item: { ...r, expiresAt: Math.floor(Date.parse(r.observedAt) / 1000) + READING_DAYS * 86_400 } },
        }));
        for (let attempt = 0; pending.length > 0; attempt++) {
          if (attempt === 5) throw new Error(`${pending.length} readings were not saved`);
          if (attempt > 0) await new Promise((done) => setTimeout(done, 100 * 2 ** attempt));
          const result = await db.send(new BatchWriteCommand({ RequestItems: { [readingsTable]: pending } }));
          pending = (result.UnprocessedItems?.[readingsTable] ?? []) as typeof pending;
        }
      }
    },

    async recentReadings(since) {
      const perStation = await Promise.all(
        STATIONS.map((station) =>
          db.send(
            new QueryCommand({
              TableName: readingsTable,
              KeyConditionExpression: "stationId = :id AND observedAt >= :since",
              ExpressionAttributeValues: { ":id": station.id, ":since": since },
            }),
          ),
        ),
      );
      return perStation.flatMap((r) => (r.Items ?? []) as Reading[]);
    },

    async saveTrip(trip) {
      await db.send(new PutCommand({ TableName: tripsTable, Item: packTrip(trip) }));
    },

    async updateWatched(trip) {
      try {
        await db.send(
          new PutCommand({
            TableName: tripsTable,
            Item: packTrip(trip),
            ConditionExpression: "#status = :watching",
            ExpressionAttributeNames: { "#status": "status" },
            ExpressionAttributeValues: { ":watching": "watching" },
          }),
        );
      } catch (error) {
        if (!(error instanceof ConditionalCheckFailedException)) throw error;
      }
    },

    async getTrip(tripId) {
      const { Item } = await db.send(new GetCommand({ TableName: tripsTable, Key: { tripId }, ConsistentRead: true }));
      return Item ? unpackTrip(Item) : null;
    },

    // A scan is fine here: trips delete themselves a day after departure.
    async watchedTrips() {
      const trips: SavedTrip[] = [];
      let from: Record<string, unknown> | undefined;
      do {
        const page = await db.send(
          new ScanCommand({
            TableName: tripsTable,
            FilterExpression: "#status = :watching",
            ExpressionAttributeNames: { "#status": "status" },
            ExpressionAttributeValues: { ":watching": "watching" },
            ExclusiveStartKey: from,
          }),
        );
        trips.push(...(page.Items ?? []).map(unpackTrip));
        from = page.LastEvaluatedKey;
      } while (from);
      return trips;
    },
  };
}
