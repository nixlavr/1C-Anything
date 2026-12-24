import { createInterface } from 'node:readline/promises';
import { Command } from 'commander';
import { SETUP_AGENTS, applySetup, formatChecks, formatPlan, planSetup, verifySetup } from '../application/install.js';
import {
  MCP_AGENT_CONFIGS,
  SKILL_PLATFORM_DIRS,
  installSkills,
  listBundledSkills,
  packageVersion,
  registerMcpForAgent,
  standardsAgentsBlock,
  uninstallSkills,
  writeStandardsAgentsBlock,
} from '../application/setup.js';
import { TOOL_REGISTRY, executeTool } from '../contracts/index.js';
import { readFormStyleGuide, readStandardsRules } from '../providers/standards/index.js';
import { startStdioMcpServer } from '../server/index.js';

function printResult(value: unknown, asJson: boolean): void {
  console.log(JSON.stringify(value, null, asJson ? 0 : 2));
}

async function runAndPrint(toolName: string, input: Record<string, unknown>, asJson = false): Promise<void> {
  const env = await executeTool(toolName, input);
  printResult(env, asJson);
  if (!env.ok) process.exitCode = 1;
}

const program = new Command();
program
  .name('1ca')
  .description('1C-Anything — unified AI toolkit for 1C:Enterprise (MCP, CLI, XML, Web UI, Vanessa, v8std)')
  .version(packageVersion());

program
  .command('mcp')
  .description('Start the unified 1C-Anything MCP server over stdio')
  .action(async () => {
    await startStdioMcpServer();
  });

program
  .command('doctor')
  .description('Inspect local 1C platform tools, browsers, project config, and standards index')
  .option('--project-dir <dir>', 'Project directory')
  .option('--json', 'Compact JSON output')
  .action(async (opts) => {
    await runAndPrint('env_doctor', { projectDir: opts.projectDir }, Boolean(opts.json));
  });

program
  .command('tools')
  .description('List all unified MCP/CLI tools')
  .option('--family <family>', 'Filter by family (platform, xml, web, vanessa, testclient, standards, bsl)')
  .option('--json', 'Output as JSON')
  .action((opts) => {
    const items = opts.family ? TOOL_REGISTRY.filter((t) => t.family === opts.family) : TOOL_REGISTRY;
    if (opts.json) {
      printResult(
        items.map((t) => ({ name: t.name, family: t.family, readOnly: t.readOnly, description: t.description })),
        true,
      );
      return;
    }
    for (const t of items) {
      console.log(`${t.family.padEnd(10)} ${t.name.padEnd(26)} ${t.description}`);
    }
    console.log(`\nTotal: ${items.length} tools`);
  });

program
  .command('call <tool>')
  .description('Execute any unified tool by name with JSON input')
  .option('-i, --input <json>', 'JSON object of tool arguments', '{}')
  .option('--json', 'Compact JSON output')
  .action(async (tool, opts) => {
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(opts.input) as Record<string, unknown>;
    } catch (e) {
      console.error(`Invalid JSON for --input: ${e instanceof Error ? e.message : String(e)}`);
      process.exit(1);
    }
    await runAndPrint(tool, parsed, Boolean(opts.json));
  });

program
  .command('setup')
  .description(
    'Set up 1C-Anything for a coding agent: MCP server, skills and BSL Language Server. Shows the plan first; ' +
      'without a terminal it only prints the plan until run again with --yes. Verifies the installation at the end.',
  )
  .option('--agent <agent>', `Agent (${SETUP_AGENTS.join(', ')}; also claude, chatgpt); detected when omitted`)
  .option('--project-dir <dir>', 'Project to set up (default: current directory)')
  .option('--global', "Set up every project of this user: the agent's user-level MCP config and skills folder (always so for claude-desktop and windsurf)")
  .option(
    '--v8path <path>',
    '1C platform: the folder with 1cv8 and 1cv8c, the version folder above its bin, or a binary; passed to the MCP server as V8PATH. ' +
      'Asked for in a terminal when the platform is not found',
  )
  .option('--yes', 'Apply the plan without asking')
  .option('--dry-run', 'Only print the plan')
  .option('--verify', 'Only verify an existing installation')
  .option('--no-skills', 'Do not install agent skills')
  .option('--no-bsl', 'Do not install BSL Language Server')
  .option('--with-skills', 'Kept for compatibility: skills are installed by default')
  .option('--json', 'Machine-readable output')
  .action(async (opts) => {
    const options = { agent: opts.agent, projectDir: opts.projectDir, global: opts.global, v8path: opts.v8path, skills: opts.skills, bsl: opts.bsl };
    let planned = planSetup(options);
    if (!planned.ok) {
      console.error(`${planned.error.message}${planned.error.remediation ? `\n${planned.error.remediation}` : ''}`);
      process.exit(1);
    }
    const interactive = Boolean(process.stdin.isTTY && process.stdout.isTTY) && !opts.json;
    // In a terminal, a platform that is not found can be typed in; an agent passes --v8path instead.
    if (interactive && !opts.yes && !opts.dryRun && !opts.verify && !planned.value.platform.found) {
      const rl = createInterface({ input: process.stdin, output: process.stdout });
      try {
        for (;;) {
          const answer = (await rl.question('1C platform was not found. Folder with 1cv8 (Enter to skip): ')).trim();
          if (!answer) break;
          const retry = planSetup({ ...options, v8path: answer });
          if (retry.ok) {
            planned = retry;
            break;
          }
          console.log(`${retry.error.message}${retry.error.remediation ? ` ${retry.error.remediation}` : ''}`);
        }
      } finally {
        rl.close();
      }
    }
    const plan = planned.value;
    const verify = async () => {
      const checks = await verifySetup(plan, TOOL_REGISTRY.length, { skills: opts.skills, bsl: opts.bsl });
      const failed = checks.some((c) => c.required && !c.ok);
      if (failed) process.exitCode = 1;
      return { checks, failed };
    };
    if (opts.verify) {
      const { checks, failed } = await verify();
      if (opts.json) printResult({ verified: !failed, checks }, true);
      else console.log(`Verification\n${formatChecks(checks)}`);
      return;
    }
    if (opts.dryRun || (!opts.yes && !interactive)) {
      if (opts.json) printResult({ plan, applied: false }, true);
      else {
        console.log(formatPlan(plan));
        console.log(
          `\nNothing was changed. Show this plan to the user; after they approve it, apply it with:\n  ${plan.applyCommand}\n` +
            'Then restart the agent (or reload its MCP servers) so it starts 1c-anything.',
        );
      }
      return;
    }
    if (!opts.json) console.log(formatPlan(plan));
    if (!opts.yes) {
      const rl = createInterface({ input: process.stdin, output: process.stdout });
      const answer = (await rl.question('\nApply this plan? [y/N] ')).trim().toLowerCase();
      rl.close();
      if (!['y', 'yes', 'д', 'да'].includes(answer)) {
        console.log('Cancelled, nothing was changed.');
        return;
      }
    }
    const steps = await applySetup(plan, (step) => {
      if (!opts.json) console.log(`  ${step.ok ? '✓' : '✗'} ${step.id.padEnd(10)} ${step.detail}`);
    });
    const { checks, failed } = await verify();
    if (steps.some((s) => !s.ok)) process.exitCode = 1;
    if (opts.json) {
      printResult({ plan, applied: true, steps, verified: !failed, checks }, true);
      return;
    }
    console.log(`\nVerification\n${formatChecks(checks)}`);
    console.log(
      failed || steps.some((s) => !s.ok)
        ? '\nSetup is incomplete: see the ✗ lines above.'
        : plan.agent === 'claude-desktop'
          ? '\nDone. Quit the Claude app completely (closing its window may leave it running) and open it again so it starts ' +
            '1c-anything, then ask it in a chat to check with env_doctor.'
          : `\nDone. Restart ${plan.agent} (or reload its MCP servers) so it starts 1c-anything, then ask it to check with env_doctor.`,
    );
  });

const skillsCmd = program.command('skills').description('Manage bundled 1C Agent Skills across AI platforms');
skillsCmd
  .command('list')
  .description('List bundled skills')
  .action(() => {
    const skills = listBundledSkills();
    for (const s of skills) console.log(s);
    console.log(`\nTotal: ${skills.length} skills`);
  });
skillsCmd
  .command('install <platform>')
  .description(`Install skills into platform directory (${Object.keys(SKILL_PLATFORM_DIRS).join(', ')})`)
  .option('--project-dir <dir>', 'Target project directory', process.cwd())
  .action((platform, opts) => {
    const res = installSkills(platform, opts.projectDir);
    if (!res.ok) {
      console.error(res.error.message);
      process.exit(1);
    }
    printResult({ platform: res.value.platform, targetDir: res.value.targetDir, count: res.value.installed.length }, false);
  });
skillsCmd
  .command('uninstall <platform>')
  .description('Remove skills previously installed by 1c-anything')
  .option('--project-dir <dir>', 'Target project directory', process.cwd())
  .action((platform, opts) => {
    const res = uninstallSkills(platform, opts.projectDir);
    if (!res.ok) {
      console.error(res.error.message);
      process.exit(1);
    }
    printResult(res.value, false);
  });

const standardsCmd = program.command('standards').description('Query local v8std/ACC/BSLLS standards and diagnostics');
standardsCmd
  .command('search <query>')
  .option('--limit <n>', 'Max results', '10')
  .option('--family <family>', 'Filter family (acc, bslls, etc.)')
  .option('--severity <severity>', 'Filter ACC severity')
  .action(async (query, opts) => {
    await runAndPrint('standards_search', {
      query,
      limit: Number(opts.limit),
      family: opts.family,
      severity: opts.severity,
    });
  });
standardsCmd
  .command('get <code>')
  .description('Explain an ACC / EDT / BSLLS diagnostic code')
  .action(async (code) => {
    await runAndPrint('standards_get_diagnostic', { code });
  });
standardsCmd
  .command('std <ref>')
  .description('Show a standard or one clause: 783, std783, std783:1.3')
  .action(async (ref) => {
    await runAndPrint('standards_get', { ref });
  });
standardsCmd
  .command('catalog [section]')
  .description('Table of contents of the standards, optionally filtered by section or title')
  .option('--deprecated', 'Include deprecated standards')
  .action(async (section, opts) => {
    await runAndPrint('standards_catalog', { section, includeDeprecated: opts.deprecated });
  });
standardsCmd
  .command('agents-md [file]')
  .description('Print, or add to a 1C project\'s AGENTS.md / CLAUDE.md, the instruction to follow the standards')
  .action((file) => {
    const rules = readStandardsRules();
    if (!rules.ok) {
      console.error(rules.error.message);
      process.exitCode = 1;
      return;
    }
    if (!file) {
      process.stdout.write(standardsAgentsBlock(rules.value));
      return;
    }
    const res = writeStandardsAgentsBlock(file, rules.value);
    if (!res.ok) {
      console.error(res.error.message);
      process.exitCode = 1;
      return;
    }
    console.log(`${res.value.action}: ${res.value.path}`);
  });
standardsCmd
  .command('rules')
  .description('Print the short set of key rules agents follow (skills/1c-standards/RULES.md)')
  .action(() => {
    const res = readStandardsRules();
    if (!res.ok) {
      console.error(res.error.message);
      process.exitCode = 1;
      return;
    }
    process.stdout.write(res.value);
  });
standardsCmd
  .command('forms')
  .description('Print the default style guide for managed forms, derived from УНФ (skills/1c-forms/UNF-STYLE.md)')
  .action(() => {
    const res = readFormStyleGuide();
    if (!res.ok) {
      console.error(res.error.message);
      process.exitCode = 1;
      return;
    }
    process.stdout.write(res.value);
  });
standardsCmd.command('sources').action(async () => {
  await runAndPrint('standards_sources', {});
});

const xmlCmd = program.command('xml').description('Inspect, scaffold, and validate 1C XML artifacts');
xmlCmd.command('validate <filePath>').action(async (filePath) => runAndPrint('xml_validate', { filePath }));
xmlCmd.command('cf-info <path>').action(async (path) => runAndPrint('cf_info', { path }));
xmlCmd
  .command('cf-init <outputDir> <name>')
  .option('--synonym <synonym>')
  .option('--compatibility-mode <mode>')
  .action(async (outputDir, name, opts) => runAndPrint('cf_init', { outputDir, name, ...opts }));
xmlCmd.command('cf-validate <path>').action(async (path) => runAndPrint('cf_validate', { path }));
xmlCmd
  .command('cfe-init <outputDir> <name>')
  .option('--prefix <namePrefix>')
  .option('--purpose <purpose>')
  .action(async (outputDir, name, opts) =>
    runAndPrint('cfe_init', { outputDir, name, namePrefix: opts.prefix, purpose: opts.purpose }),
  );
xmlCmd.command('cfe-scan <path>').action(async (path) => runAndPrint('cfe_scan', { path }));
xmlCmd.command('epf-init <outputDir> <name>').action(async (outputDir, name) => runAndPrint('epf_init', { outputDir, name }));
xmlCmd.command('erf-init <outputDir> <name>').action(async (outputDir, name) => runAndPrint('erf_init', { outputDir, name }));
xmlCmd.command('epf-validate <xmlPath>').action(async (xmlPath) => runAndPrint('epf_validate', { xmlPath }));
xmlCmd.command('meta-info <xmlPath>').action(async (xmlPath) => runAndPrint('meta_info', { xmlPath }));
xmlCmd.command('meta-validate <xmlPath>').action(async (xmlPath) => runAndPrint('meta_validate', { xmlPath }));
xmlCmd.command('form-info <path>').action(async (path) => runAndPrint('form_info', { path }));
xmlCmd.command('form-validate <path>').action(async (path) => runAndPrint('form_validate', { path }));
xmlCmd.command('role-info <xmlPath>').action(async (xmlPath) => runAndPrint('role_info', { xmlPath }));
xmlCmd.command('skd-info <xmlPath>').action(async (xmlPath) => runAndPrint('skd_info', { xmlPath }));
xmlCmd.command('subsystem-info <xmlPath>').action(async (xmlPath) => runAndPrint('subsystem_info', { xmlPath }));

const dbCmd = program.command('db').description('Manage 1C infobases');
dbCmd.command('list').action(async () => runAndPrint('db_list', {}));
dbCmd.command('create <path>').option('--template <useTemplate>').action(async (path, opts) => runAndPrint('db_create', { path, useTemplate: opts.template }));
dbCmd.command('update').option('--db <dbId>').option('--connection <ibConnection>').option('--extension <extension>').action(async (opts) => runAndPrint('db_update', { dbId: opts.db, ibConnection: opts.connection, extension: opts.extension }));
dbCmd.command('syntax-check').option('--db <dbId>').option('--connection <ibConnection>').option('--extension <extension>').action(async (opts) => runAndPrint('db_syntax_check', { dbId: opts.db, ibConnection: opts.connection, extension: opts.extension }));
dbCmd.command('run').option('--db <dbId>').option('--connection <ibConnection>').option('--execute <execute>').option('--params <params>').option('--test-manager').option('--test-client').action(async (opts) =>
  runAndPrint('db_run', {
    dbId: opts.db,
    ibConnection: opts.connection,
    execute: opts.execute,
    params: opts.params,
    testManager: opts.testManager,
    testClient: opts.testClient,
  }),
);

const webCmd = program.command('web').description('Automate 1C web client via Playwright');
webCmd.command('start <url>').option('--session <session>').option('--headless').action(async (url, opts) => runAndPrint('web_start', { url, session: opts.session, headless: opts.headless }));
webCmd.command('status').option('--session <session>').action(async (opts) => runAndPrint('web_status', { session: opts.session }));
webCmd.command('sessions').action(async () => runAndPrint('web_sessions', {}));
webCmd.command('stop').option('--session <session>').action(async (opts) => runAndPrint('web_stop', { session: opts.session }));
webCmd.command('shot <outputPath>').option('--session <session>').action(async (outputPath, opts) => runAndPrint('web_shot', { outputPath, session: opts.session }));
webCmd.command('run <url> <scriptPath>').action(async (url, scriptPath) => runAndPrint('web_run', { url, scriptPath }));

const vaCmd = program.command('va').description('Vanessa Automation MCP bridge & Gherkin tools');
vaCmd.command('tools').action(async () => runAndPrint('va_list_tools', {}));
vaCmd.command('status').option('--port <port>').action(async (opts) => runAndPrint('va_status', { port: opts.port ? Number(opts.port) : undefined }));
vaCmd.command('run <featurePath>').option('--scenario <scenario>').option('--port <port>').action(async (featurePath, opts) => runAndPrint('va_run_feature', { featurePath, scenario: opts.scenario, port: opts.port ? Number(opts.port) : undefined }));
vaCmd.command('parse <filePath>').action(async (filePath) => runAndPrint('gherkin_parse', { filePath }));

const bslCmd = program.command('bsl').description('BSL Language Server: install from GitHub releases, lint, format');
bslCmd
  .command('install')
  .description('Download BSL Language Server from its GitHub release (sha256-checked) into the user cache')
  .option('--version <version>', 'Release version (default: latest stable)')
  .option('--prerelease', 'Allow release candidates')
  .option('--force', 'Download again')
  .action(async (opts) => {
    await runAndPrint('bsl_install', { version: opts.version, prerelease: opts.prerelease, force: opts.force });
  });
bslCmd.command('status').action(async () => {
  await runAndPrint('bsl_status', {});
});
bslCmd
  .command('lint <path>')
  .description('Lint a source directory or a .bsl file; prints file:line severity code message [standards]')
  .option('--files <files...>', 'Report only these files/folders (relative to path)')
  .option('--min-severity <severity>', 'Error | Warning | Information | Hint')
  .option('--max <n>', 'Max diagnostics to print', '200')
  .option('--json', 'Print the JSON envelope')
  .action(async (path, opts) => {
    const input = { path, files: opts.files, minSeverity: opts.minSeverity, maxDiagnostics: Number(opts.max) };
    if (opts.json) return runAndPrint('bsl_lint', input, true);
    const env = await executeTool('bsl_lint', input);
    if (!env.ok) {
      printResult(env, false);
      process.exitCode = 1;
      return;
    }
    const report = env.data as {
      files: number;
      total: number;
      bySeverity: Record<string, number>;
      truncated: boolean;
      diagnostics: { file: string; line: number; column: number; severity: string; code: string; message: string; standards?: string[] }[];
    };
    for (const d of report.diagnostics) {
      const std = d.standards?.length ? ` [${d.standards.join(', ')}]` : '';
      console.log(`${d.file}:${d.line}:${d.column} ${d.severity} ${d.code}: ${d.message}${std}`);
    }
    const counts = Object.entries(report.bySeverity).map(([k, v]) => `${k} ${v}`).join(', ');
    console.log(`\n${report.files} files, ${report.total} diagnostics${counts ? ` (${counts})` : ''}${report.truncated ? ', list truncated' : ''}`);
    if (report.bySeverity.Error) process.exitCode = 1;
  });
bslCmd
  .command('format <path>')
  .description('Format .bsl files in place')
  .action(async (path) => {
    await runAndPrint('bsl_format', { path });
  });

const tcCmd = program.command('tc').description('Native TestManager → TestClient UI testing (no Vanessa required)');
const toPort = (value: unknown) => (value === undefined ? undefined : Number(value));
tcCmd.command('steps').description('List supported actions and Gherkin phrases').action(async () => runAndPrint('tc_steps', {}));
tcCmd
  .command('start')
  .option('--db <dbId>')
  .option('--connection <ibConnection>')
  .option('--port <port>')
  .option('--user <user>', '1C infobase user')
  .option('--params <text>', 'Launch parameter of the client (/C)')
  .option('--startup-dialogs', 'Show login and password windows; the first command starts the TestManager')
  .option('--manager-user <user>', 'Infobase user of the TestManager if it differs from --user')
  .option('--no-manager', 'Start only the client; the first command starts the TestManager')
  .action(async (opts) =>
    runAndPrint('tc_start', {
      dbId: opts.db,
      ibConnection: opts.connection,
      port: toPort(opts.port),
      user: opts.user,
      params: opts.params,
      startupDialogs: opts.startupDialogs,
      managerUser: opts.managerUser,
      manager: opts.manager ? undefined : false,
    }),
  );
tcCmd.command('status').action(async () => runAndPrint('tc_status', {}));
tcCmd.command('stop <port>').action(async (port) => runAndPrint('tc_stop', { port: Number(port) }));
tcCmd
  .command('inspect')
  .description('Describe the current form of a running TestClient')
  .option('--db <dbId>')
  .option('--connection <ibConnection>')
  .option('--port <port>')
  .option('--link <link>', 'Navigation link to open first')
  .option('--title <title>', 'Form title to wait for')
  .option('--filter <text>', 'Return only elements whose name or title contains the text, hidden ones too')
  .option('--full', 'Return all elements, including hidden ones')
  .action(async (opts) =>
    runAndPrint('tc_inspect', {
      dbId: opts.db,
      ibConnection: opts.connection,
      port: toPort(opts.port),
      link: opts.link,
      title: opts.title,
      filter: opts.filter,
      full: opts.full,
    }),
  );
tcCmd
  .command('run <featurePath>')
  .description('Run a .feature file')
  .option('--db <dbId>')
  .option('--connection <ibConnection>')
  .option('--scenario <scenario>')
  .option('--port <port>')
  .option('--attach', 'Use an already running TestClient')
  .option('--dry-run', 'Only check that every step is supported')
  .action(async (featurePath, opts) =>
    runAndPrint('tc_run_feature', {
      featurePath,
      dbId: opts.db,
      ibConnection: opts.connection,
      scenario: opts.scenario,
      port: toPort(opts.port),
      startClient: opts.attach ? false : undefined,
      dryRun: opts.dryRun,
    }),
  );

program.parseAsync(process.argv).catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
