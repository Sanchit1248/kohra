import { defineBackend } from "@aws-amplify/backend";
import { Duration, RemovalPolicy } from "aws-cdk-lib";
import { CfnStage, CorsHttpMethod, HttpApi, HttpMethod } from "aws-cdk-lib/aws-apigatewayv2";
import { HttpLambdaIntegration } from "aws-cdk-lib/aws-apigatewayv2-integrations";
import { AttributeType, BillingMode, Table } from "aws-cdk-lib/aws-dynamodb";
import { PolicyStatement } from "aws-cdk-lib/aws-iam";
import { api } from "./functions/api/resource";
import { collector } from "./functions/collector/resource";

const backend = defineBackend({ api, collector });

const data = backend.createStack("fog-data");
const common = { billingMode: BillingMode.PAY_PER_REQUEST, timeToLiveAttribute: "expiresAt", removalPolicy: RemovalPolicy.DESTROY };
const readings = new Table(data, "Readings", {
  ...common,
  partitionKey: { name: "stationId", type: AttributeType.STRING },
  sortKey: { name: "observedAt", type: AttributeType.STRING },
});
const trips = new Table(data, "Trips", { ...common, partitionKey: { name: "tripId", type: AttributeType.STRING } });

for (const fn of [backend.api, backend.collector]) {
  fn.addEnvironment("READINGS_TABLE", readings.tableName);
  fn.addEnvironment("TRIPS_TABLE", trips.tableName);
  readings.grantReadWriteData(fn.resources.lambda);
  trips.grantReadWriteData(fn.resources.lambda);
}
backend.api.resources.lambda.addToRolePolicy(
  new PolicyStatement({ actions: ["geo-routes:CalculateRoutes"], resources: ["arn:aws:geo-routes:*::provider/default"] }),
);

const web = backend.createStack("fog-api");
const http = new HttpApi(web, "Http", {
  apiName: "fog-trip-planner",
  corsPreflight: { allowOrigins: ["*"], allowMethods: [CorsHttpMethod.POST], allowHeaders: ["content-type"], maxAge: Duration.hours(1) },
});
const integration = new HttpLambdaIntegration("Api", backend.api.resources.lambda);
for (const path of ["/trips/plan", "/fog/now", "/trips", "/telegram/webhook"]) http.addRoutes({ path, methods: [HttpMethod.POST], integration });

// A ceiling on cost and on the free weather services we depend on.
const stage = http.defaultStage!.node.defaultChild as CfnStage;
stage.defaultRouteSettings = { throttlingRateLimit: 5, throttlingBurstLimit: 20 };

backend.addOutput({ custom: { apiUrl: http.apiEndpoint } });
