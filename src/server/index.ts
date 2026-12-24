import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { packageVersion } from '../application/setup.js';
import { TOOL_REGISTRY, executeTool } from '../contracts/index.js';
import { readFormStyleGuide, readStandardsRules } from '../providers/standards/index.js';

const INSTRUCTIONS = [
  '1c-anything: tools for 1C:Enterprise development, infobases, UI testing and the 1C development standards.',
  'Every 1C code, query, form or metadata change must follow the 1C development standards:',
  'read the key rules (prompt 1c_coding_standards, or `1ca standards rules`) before writing code,',
  'look up the standards for the task with standards_search / standards_catalog / standards_get,',
  'check the result against them, and cite std numbers for non-obvious decisions and deviations.',
  'Before an extension, an external data processor or a configuration change alters an existing mechanism',
  '(an interceptor, an event handler or subscription, posting, rights, exchanges, a processor that rewrites objects),',
  'analyse its impact: callers, other interceptors (db_ext_list + cfe_scan), subscriptions, exchanges, background jobs, vendor updates.',
  'If it changes how the vendor configuration works beyond the task, stop and warn the user (what changes, what it affects,',
  'risks, narrower alternatives) and wait for explicit approval before changing anything;',
  'report the impact in a section «Влияние на типовую» (key rules, section «Изменение существующих механизмов»).',
  'Managed forms you create or change follow the typical 1C form style by default (prompt 1c_form_style, skill 1c-forms):',
  'invisible layout groups, document layout Шапка → Страницы → Подвал, style items instead of literal colours,',
  'element and handler names, module areas; an existing form keeps its own structure.',
].join(' ');

export function createMcpServer(): McpServer {
  const server = new McpServer({ name: '1c-anything', version: packageVersion() }, { instructions: INSTRUCTIONS });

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
          openWorldHint: tool.family === 'web' || tool.family === 'vanessa' || tool.family === 'testclient' || tool.family === 'platform' || tool.name === 'bsl_install',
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
              '3. Follow the 1C development standards: read the key rules (prompt 1c_coding_standards), look up the standards for this kind of change (standards_search / standards_get), check the code against them and lint the changed modules with bsl_lint before loading it.',
              '4. Apply changes; forms follow the typical form style (prompt 1c_form_style). Validate XML (xml_validate / form_validate / meta_validate / epf_validate).',
              '5. Load into infobase (db_load_xml with backupTo / epf_build), update DB (db_update), run db_syntax_check; for extensions db_ext_check.',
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
    '1c_form_style',
    {
      description: 'The default typical style for 1C managed forms (as in the vendor configurations, derived from УНФ): layouts of document, catalog, list, choice and dialog forms, properties, names, style items and the form module.',
    },
    async () => {
      const guide = readFormStyleGuide();
      return {
        messages: [
          {
            role: 'user' as const,
            content: {
              type: 'text' as const,
              text: guide.ok
                ? `Create and change 1C managed forms following this guide.\n\n${guide.value}`
                : `The form style guide is unavailable: ${guide.error.message}`,
            },
          },
        ],
      };
    },
  );

  server.registerPrompt(
    '1c_coding_standards',
    {
      description: 'The key 1C development standards an agent must follow when writing or changing 1C code, and how to look up the rest.',
    },
    async () => {
      const rules = readStandardsRules();
      return {
        messages: [
          {
            role: 'user',
            content: {
              type: 'text',
              text: [
                'Follow these 1C development standards in all code you write or change in this task.',
                'Before writing: for each kind of change, find its standards with standards_search / standards_catalog and read the clauses with standards_get.',
                'After writing: check every changed method against these rules and the clauses you looked up; fix what does not comply.',
                'In the report: cite std numbers for non-obvious decisions and name every deliberate deviation.',
                'Do not reformat or rename existing code outside the task; mention its violations instead.',
                '',
                rules.ok ? rules.value : `(rules unavailable: ${rules.error.message}; use standards_search)`,
              ].join('\n'),
            },
          },
        ],
      };
    },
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
              '2. Validate XML files and forms with cf_validate, form_validate, meta_validate; lint the modules with bsl_lint (install once with bsl_install).',
              '3. Check modules against the key rules (prompt 1c_coding_standards) and the standards for each area (standards_search / standards_get); explain diagnostics with standards_get_diagnostic.',
              '4. Summarize issues with severity, the violated clause (std456:5), evidence paths, and recommended fixes.',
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
