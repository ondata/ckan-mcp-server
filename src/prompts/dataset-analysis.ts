import { z } from "zod";
import { createTextPrompt } from "./types.js";
import type { PromptResult } from "./types.js";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

export const DATASET_ANALYSIS_PROMPT_NAME = "ckan-analyze-dataset";

export const buildDatasetAnalysisPromptText = (serverUrl: string, id: string): string => `# Guided analysis: dataset

## Step 1: Get dataset metadata
Use \`ckan_package_show\` to load full metadata and resources:

ckan_package_show({
  server_url: "${serverUrl}",
  id: "${id}"
})

## Step 2: Inspect resources
Use \`ckan_list_resources\` to compare format, url, and datastore availability of its resources:

ckan_list_resources({
  server_url: "${serverUrl}",
  id: "${id}"
})

## Step 3: Explore DataStore (if available)
If a resource has \`datastore_active=true\`, use:

ckan_datastore_search({
  server_url: "${serverUrl}",
  resource_id: "<resource-id>",
  limit: 10
})

For aggregates, use SQL:

ckan_datastore_search_sql({
  server_url: "${serverUrl}",
  sql: "SELECT * FROM \"<resource-id>\" LIMIT 10"
})`;

export const registerDatasetAnalysisPrompt = (server: McpServer): void => {
  server.registerPrompt(
    DATASET_ANALYSIS_PROMPT_NAME,
    {
      title: "Analyze a dataset",
      description: "Guided prompt to inspect dataset metadata and explore DataStore tables.",
      argsSchema: {
        server_url: z.string().url().describe("Base URL of the CKAN server"),
        id: z.string().min(1).describe("Dataset id or name (CKAN package id)")
      }
    },
    async ({ server_url, id }): Promise<PromptResult> =>
      createTextPrompt(buildDatasetAnalysisPromptText(server_url, id))
  );
};
