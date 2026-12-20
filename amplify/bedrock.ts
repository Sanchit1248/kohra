/** "Describe your trip" stays off, and Claude can't be called, until BEDROCK_MODEL_ID is set in Amplify. */
export const bedrockModel = process.env.BEDROCK_MODEL_ID;

/** The same model without the "global." or "in." in front, which is how AWS names it in permissions. */
export const bedrockBaseModel = bedrockModel?.replace(/^[a-z-]+\.(?=anthropic\.)/, "");
