/** Builds the AWS templates without deploying or needing an account: node scripts/synth.mjs <output folder> */
import { spawnSync } from "node:child_process";
const result = spawnSync("npx", ["tsx", "amplify/backend.ts"], {
  stdio: "inherit",
  shell: true,
  env: {
    ...process.env,
    CDK_OUTDIR: process.argv[2],
    CDK_CONTEXT_JSON: JSON.stringify({ "amplify-backend-namespace": "check", "amplify-backend-name": "main", "amplify-backend-type": "branch" }),
  },
});
process.exit(result.status ?? 1);
