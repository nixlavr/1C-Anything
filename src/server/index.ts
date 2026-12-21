import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { TOOL_REGISTRY, executeTool } from '../contracts/index.js';

export function createMcpServer(): McpServer {
  const server = new McpServer({
    name: '1c-anything',
    version: '0.1.0',
  });

  for (const tool of TOOL_REGISTRY) {
    server.registerTool(
      tool.name,
      {
        title: tool.name,
        description: `[${tool.family}] ${tool.description}`,
        inputSchema: tool.inputShape,
        annotations: {
          readOnlyHint: tool.readOnly,
          destructiveHint: tool.destructive ?? false,
          openWorldHint: tool.family === 'web' || tool.family === 'vanessa' || tool.family === 'testclient' || tool.family === 'platform',
        },
      },
      async (args: Record<string, unknown>) => {
        const envelope = await executeTool(tool.name, args);
        return {
          isError: !envelope.ok,
          content: [
            {
              type: 'text' as const,
              text: JSON.stringify(envelope, null, 2),
            },
          ],
        };
      },
    );
  }

  server.registerPrompt(
    '1c_develop_feature',
    {
      description: 'Guided workflow to inspect, implement, validate, load, and test a 1C feature.',
      argsSchema: {
        task: z.string().describe('Feature or change description'),
        dbId: z.string().optional().describe('Target database id or alias'),
      },
    },
    async ({ task, dbId }) => ({
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: [
              `Implement and verify the following 1C task: ${task}`,
              dbId ? `Target database: ${dbId}` : 'Target database: default from .v8-project.json / autumn-properties.json',
              'Workflow:',
              '1. Call env_doctor and config_info to verify tools and database.',
              '2. Inspect existing metadata/forms/extensions via cf_info, meta_info, form_info, cfe_scan.',
              '3. Check relevant 1C standards via standards_search.',
              '4. Apply changes, validate XML (xml_validate / form_validate / meta_validate / epf_validate).',
              '5. Load into infobase (db_load_xml / epf_build), update DB (db_update), run db_syntax_check.',
              '6. Verify in live UI via web_form_action/web_exec or tc_run_scenario/tc_run_feature (TestManager + TestClient) or va_start/va_run_feature.',
            ].join('\n'),
          },
        },
      ],
    }),
  );

  server.registerPrompt(
    '1c_test_in_web',
    {
      description: 'Guided workflow to open a 1C web client, navigate forms, fill data, and capture evidence.',
      argsSchema: {
        url: z.string().describe('1C web client URL'),
        scenario: z.string().describe('Scenario to execute'),
      },
    },
    async ({ url, scenario }) => ({
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: [
              `Run this test scenario in the 1C web client at ${url}: ${scenario}`,
              '1. Start a named session with web_start and poll web_status until ready.',
              '2. Use web_form_action or web_exec to open forms, fill fields, click buttons, and read state.',
              '3. Capture a screenshot with web_shot.',
              '4. Stop the session with web_stop and report observations.',
            ].join('\n'),
          },
        },
      ],
    }),
  );

  server.registerPrompt(
    '1c_review_standards',
    {
      description: 'Guided workflow to audit a 1C configuration or extension against v8std/ACC/BSLLS standards.',
      argsSchema: {
        path: z.string().describe('Path to configuration or extension directory'),
      },
    },
    async ({ path }) => ({
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: [
              `Review 1C sources at ${path} against standards:`,
              '1. Inspect structure with cf_info / cfe_scan.',
              '2. Validate XML files and forms with cf_validate, form_validate, meta_validate.',
              '3. Look up any findings via standards_search / standards_get_diagnostic.',
              '4. Summarize issues with severity, evidence paths, and recommended fixes.',
            ].join('\n'),
          },
        },
      ],
    }),
  );

  return server;
}

export async function startStdioMcpServer(): Promise<void> {
  const server = createMcpServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
}
