import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from "aws-lambda";
import { awsDeps } from "../../../server/awsDeps";
import { handleApi } from "../../../server/http";

const deps = awsDeps();

export const handler = async (event: APIGatewayProxyEventV2): Promise<APIGatewayProxyStructuredResultV2> => {
  const body = event.body ?? "";
  const result = await handleApi(
    {
      method: event.requestContext.http.method,
      path: event.rawPath,
      headers: event.headers,
      body: event.isBase64Encoded ? Buffer.from(body, "base64").toString("utf8") : body,
    },
    deps,
  );
  return { statusCode: result.status, headers: { "content-type": "application/json" }, body: JSON.stringify(result.body) };
};
