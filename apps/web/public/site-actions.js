// Registers this website's operations with the agent runtime.
// agent-manifest.json loads this module through "actions.module". Only the names in
// "actions.agentTools" become model tools, called website_<name>.
//
// The page is a React/Vite app, so there is no "./script.js" to import: the
// bundle's file name is hashed at build time. Instead, main.tsx publishes the
// one page object (apps/web/src/page.ts) as window.__repoExorcistPage before
// React mounts, and this module reads it at call time, not import time, so
// load order never matters. The page's own buttons call the same methods.
// Operations return {ok: false, reason} when they refuse input, before changing
// anything, and throw only on unexpected failures. A throw is reported as "unknown".
// All four actions here are reads: none of them changes anything on the page.
// The patch download is a download, not a state change. Opening a PR is a write
// with an external effect, so it is deliberately NOT exposed to agents.

/**
 * The page object, or null while the dashboard is still loading.
 *
 * :return: The page object, or null.
 */
function pageObject() {
  const page = globalThis.__repoExorcistPage;
  return page && typeof page.getReport === "function" ? page : null;
}

/**
 * The refusal every action returns while the dashboard has not finished
 * loading. The agent can try again once the page is up.
 */
const PAGE_NOT_READY = {
  ok: false,
  reason: "The dashboard has not finished loading yet. Wait a moment and try again.",
};

/**
 * Describes the site's operations as actions the agents can call.
 *
 * Each action wraps a function the page already uses, so the assistant and the manual
 * UI share one set of rules. The runtime validates arguments against inputSchema before
 * execute runs.
 */
class SiteActions {
  /**
   * Register every site action with the runtime.
   *
   * :param actions: The runtime registry facade with a register(definition) method.
   */
  static registerActions(actions) {
    actions.register(SiteActions.getReportAction());
    actions.register(SiteActions.listGhostsAction());
    actions.register(SiteActions.explainGhostAction());
    actions.register(SiteActions.getPatchAction());
  }

  /**
   * Describe the read action that returns the current analysis report.
   *
   * :return: The action definition.
   */
  static getReportAction() {
    return {
      name: "get_report",
      description: "Read the current Repo Exorcist report for the repository loaded in the dashboard: hauntedness score (0-100), ghost counts by type, files analyzed, lines of code, which repo it is for, and when it was analyzed. Call it before answering about the score or the report, and again in each turn that needs it: the visitor can analyze another repo on the page. Returns {ok: false, reason} when no report is loaded yet; then tell the visitor to press Analyze on the page first. Changes nothing.",
      effect: "read",
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      execute: SiteActions.getReport,
    };
  }

  /**
   * Return the current report, or a refusal when none is loaded.
   *
   * :return: The report, or {ok: false, reason}.
   */
  static getReport() {
    const page = pageObject();
    if (!page) return PAGE_NOT_READY;
    return page.getReport();
  }

  /**
   * Describe the read action that lists ghosts, with optional filters.
   *
   * :return: The action definition.
   */
  static listGhostsAction() {
    return {
      name: "list_ghosts",
      description: "List the ghosts in the current report, optionally filtered by type and/or severity. Call website_get_report first when you need the score or the counts. Call it again in each turn that needs it: the visitor can analyze another repo on the page. Each ghost has an id, type, severity, file, line, symbol, epitaph and whether it is safe to remove. Returns {ok: false, reason} when no report is loaded yet. Changes nothing.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          type: {
            type: "string",
            enum: ["all", "dead-code", "zombie-dep", "haunted-todo", "ghost-file"],
            description: "Ghost type to keep, or \"all\" for every type. Omit for every type.",
          },
          severity: {
            type: "string",
            enum: ["all", "low", "medium", "high"],
            description: "Severity to keep, or \"all\" for every severity. Omit for every severity.",
          },
        },
      },
      execute: SiteActions.listGhosts,
    };
  }

  /**
   * List ghosts from the current report, with the caller's filters.
   *
   * :param args: The validated arguments with optional type and severity.
   * :return: The filtered ghosts, or {ok: false, reason}.
   */
  static listGhosts(args) {
    const page = pageObject();
    if (!page) return PAGE_NOT_READY;
    return page.listGhosts(args);
  }

  /**
   * Describe the read action that explains one ghost.
   *
   * :return: The action definition.
   */
  static explainGhostAction() {
    return {
      name: "explain_ghost",
      description: "Explain one ghost from the current report: its file, line, symbol, type, severity, epitaph and whether it is safe to remove. Take the ghost id from website_list_ghosts, never guess one. Returns {ok: false, reason} when no report is loaded yet or when no ghost has that id. Changes nothing.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["id"],
        properties: {
          id: {
            type: "string",
            minLength: 1,
            maxLength: 80,
            description: "The ghost id from website_list_ghosts, such as \"dead-code-0\".",
          },
        },
      },
      execute: SiteActions.explainGhost,
    };
  }

  /**
   * Explain one ghost from the current report.
   *
   * :param args: The validated arguments with the ghost id.
   * :return: The ghost, or {ok: false, reason}.
   */
  static explainGhost(args) {
    const page = pageObject();
    if (!page) return PAGE_NOT_READY;
    return page.explainGhost(args);
  }

  /**
   * Describe the read action that returns the exorcism patch text.
   *
   * :return: The action definition.
   */
  static getPatchAction() {
    return {
      name: "get_patch",
      description: "Get the exorcism patch (a unified diff) for the current report: the safe removals the dashboard's Download patch button would save as exorcism.patch. Call website_get_report first in the same turn, so the patch matches the report you just described. Returns {ok: false, reason} when no report is loaded yet. This only returns the patch text; it removes nothing and never opens a pull request.",
      effect: "read",
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      execute: SiteActions.getPatch,
    };
  }

  /**
   * Return the exorcism patch text for the current report.
   *
   * :return: The patch text, or {ok: false, reason}.
   */
  static async getPatch() {
    const page = pageObject();
    if (!page) return PAGE_NOT_READY;
    return page.getPatch();
  }
}

// The runtime calls the module's registerActions export.
export const registerActions = SiteActions.registerActions;
