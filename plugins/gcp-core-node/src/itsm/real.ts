import { createHmac } from 'node:crypto';
import { GcpCoreError, ItsmRecordInput, ItsmRecordResult, safeErrorSummary } from '@gcp-backstage/backstage-plugin-gcp-core-common';
import { createHeaderAuth } from '../auth/headerAuth';
import { createGcpHttpClient, FetchLike, GcpHttpClient } from '../auth/http';
import { inertBlock, inertLine, inertText } from '../helpers/inertText';
import { safeLink } from '../helpers/safeLink';
import { keepable, trustedField, writtenValue } from '../helpers/trustedFields';
import type { GcpItsmHook } from './index';
import type { TelemetryRecorder } from '../helpers/telemetry';

/** Test seams shared by the real hooks. */
export interface HttpSeams {
  fetch?: FetchLike;
  sleep?: (ms: number) => Promise<void>;
  /** Records one event per outbound call (SUITE §5 "Telemetry"). */
  telemetry?: TelemetryRecorder;
}

const trimSlash = (u: string) => u.replace(/\/+$/, '');

/** `owner/repo` (GitHub) only: no extra segment, no traversal. */
export function githubRepo(value: string): string {
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(value) || value.includes('..')) {
    throw new GcpCoreError('CONFIG_INVALID', `"${value}" is not an owner/repo repository`);
  }
  return value;
}

/** GitHub REST headers (https://docs.github.com/en/rest/using-the-rest-api/getting-started-with-the-rest-api). */
export const githubHeaders = (token: string) => ({
  authorization: `Bearer ${token}`,
  accept: 'application/vnd.github+json',
  'x-github-api-version': '2022-11-28',
});

/** GitLab REST authentication with a personal, project or group access token (https://docs.gitlab.com/api/rest/authentication/). */
export const gitlabHeaders = (token: string) => ({ 'private-token': token });

/**
 * The plugin's own fields (plugin, action, project, actor), checked against their strict format
 * (helpers/trustedFields) and then written as they are; an invalid value is refused (INVALID_REQUEST) before any
 * call. The user text (summary, details) is neutralised, the project id and actor e-mail in it left intact.
 */
function trusted(input: ItsmRecordInput): string[] {
  trustedField('plugin', input.plugin);
  trustedField('action', input.action);
  return keepable([trustedField('projectId', input.projectId), trustedField('actorEmail', input.actorEmail)]);
}

/** Ticket title shared by every hook: plugin and project as they are, then the summary (user text, inert). */
function title(input: ItsmRecordInput, keep: string[]) {
  const head = `[${input.plugin}] ${writtenValue(input.projectId)}: `;
  return head + inertLine(input.summary, 250 - head.length, keep);
}

/** The user-supplied part of a ticket: summary and details (`key: value` lines). */
function userText(input: ItsmRecordInput): string {
  const lines = [input.summary];
  const details = Object.entries(input.details ?? {});
  if (details.length) {
    lines.push('', 'Details:');
    for (const [k, v] of details) lines.push(`${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`);
  }
  return lines.join('\n');
}

/** What the plugin states about the event: plugin, action, project, actor, link. */
function facts(input: ItsmRecordInput): string[] {
  // Checked by trusted(): no markup can form, so the lines are written as they are.
  const lines = [`Plugin: ${input.plugin}`, `Action: ${input.action}`, `Project: ${writtenValue(input.projectId)}`, `Actor: ${writtenValue(input.actorEmail)}`];
  const link = safeLink(input.externalUrl);
  // The link stays clickable: safeLink already kept only a parsed https URL (no space, newline or markup), set by the
  // plugin, not by the requester.
  if (link && link.length <= 2000) lines.push('', `Change: ${link}`);
  return lines;
}

/** Plain-text body (Jira): user text inert, then the facts. */
function descriptionLines(input: ItsmRecordInput, keep: string[]): string[] {
  return [...inertText(userText(input), 8000, keep).split('\n'), '', ...facts(input)];
}

/** Jira Data Center body (wiki renderer): the user text inert in one {noformat} block, then the facts. */
function jiraWikiDescription(input: ItsmRecordInput, keep: string[]): string {
  return ['{noformat}', inertText(userText(input), 8000, keep), '{noformat}', '', ...facts(input)].join('\n');
}

/** Markdown body (GitLab, GitHub issues): user text fenced and inert, then the facts. */
function markdownDescription(input: ItsmRecordInput, keep: string[]): string {
  return [inertBlock(userText(input), 8000, keep), '', ...facts(input)].join('\n');
}

/** Runs a create call; any error becomes `failed` with the suite code and HTTP status only (no response body). */
async function safely(fn: () => Promise<ItsmRecordResult>): Promise<ItsmRecordResult> {
  try {
    return await fn();
  } catch (err) {
    const e = err as GcpCoreError;
    const status = (e.details as { status?: number } | undefined)?.status;
    return { status: 'failed', error: `${e.code ?? 'INTERNAL'}${status ? ` (HTTP ${status})` : ''}` };
  }
}

function client(headers: Record<string, string>, seams: HttpSeams): GcpHttpClient {
  return createGcpHttpClient({ auth: createHeaderAuth(headers), fetch: seams.fetch, sleep: seams.sleep, telemetry: seams.telemetry });
}

/**
 * Jira issue creation. Data Center: REST API 2 with a personal access token as bearer
 * (https://developer.atlassian.com/server/jira/platform/rest/v10000/api-group-issue/#api-api-2-issue-post,
 * https://confluence.atlassian.com/enterprise/using-personal-access-tokens-1026032365.html). Cloud: REST API 3 with
 * basic auth e-mail + API token and an Atlassian Document Format description
 * (https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-issues/#api-rest-api-3-issue-post,
 * https://developer.atlassian.com/cloud/jira/platform/basic-auth-for-rest-apis/).
 */
export function createJiraItsmHook(
  options: {
    flavor: 'dc' | 'cloud';
    baseUrl: string;
    projectKey: string;
    issueType?: string;
    authType: 'bearer' | 'basic';
    email?: string;
    token: string;
    labels?: string[];
    /** Optional workflow transition applied right after creation (`POST /issue/{key}/transitions`). */
    transitionId?: string;
  } & HttpSeams,
): GcpItsmHook {
  const base = trimSlash(options.baseUrl);
  const auth =
    options.authType === 'basic'
      ? `Basic ${Buffer.from(`${options.email ?? ''}:${options.token}`).toString('base64')}`
      : `Bearer ${options.token}`;
  const http = client({ authorization: auth, accept: 'application/json' }, options);
  const api = options.flavor === 'cloud' ? '3' : '2';
  return {
    id: options.flavor === 'cloud' ? 'jira-cloud' : 'jira-dc',
    recordEvent: input =>
      safely(async () => {
        const keep = trusted(input);
        const lines = descriptionLines(input, keep);
        const description =
          options.flavor === 'cloud'
            ? {
                type: 'doc',
                version: 1,
                content: lines.filter(l => l !== '').map(text => ({ type: 'paragraph', content: [{ type: 'text', text }] })),
              }
            : // Data Center renders the description as wiki markup: the user text goes in a {noformat} block, which
              // the neutralised text cannot close (helpers/inertText breaks every `{macro`).
              jiraWikiDescription(input, keep);
        const r = await http.request<{ key?: string }>({
          method: 'POST',
          url: `${base}/rest/api/${api}/issue`,
          body: {
            fields: {
              project: { key: options.projectKey },
              issuetype: { name: options.issueType ?? 'Task' },
              summary: title(input, keep),
              description,
              ...(options.labels?.length ? { labels: options.labels } : {}),
            },
          },
          target: 'jira',
          operation: 'issue.create',
        });
        if (!r.key) return { status: 'recorded' };
        const result: ItsmRecordResult = { status: 'recorded', ticketKey: r.key, ticketUrl: `${base}/browse/${r.key}` };
        if (options.transitionId) {
          // Transition an issue: DC https://developer.atlassian.com/server/jira/platform/rest/v10000/api-group-issue/#api-api-2-issue-issueidorkey-transitions-post
          // Cloud https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-issues/#api-rest-api-3-issue-issueidorkey-transitions-post
          try {
            await http.request({
              method: 'POST',
              url: `${base}/rest/api/${api}/issue/${encodeURIComponent(r.key)}/transitions`,
              body: { transition: { id: options.transitionId } },
              target: 'jira',
              operation: 'issue.transition',
              responseType: 'none',
            });
          } catch (err) {
            result.warnings = [`transition not applied (${safeErrorSummary(err).code})`];
          }
        }
        return result;
      }),
  };
}

/** GitLab issue (https://docs.gitlab.com/api/issues/#new-issue). */
export function createGitlabIssueItsmHook(
  options: { baseUrl: string; project: string; token: string; labels?: string[] } & HttpSeams,
): GcpItsmHook {
  const base = trimSlash(options.baseUrl);
  const http = client(gitlabHeaders(options.token), options);
  return {
    id: 'gitlab-issue',
    recordEvent: input =>
      safely(async () => {
        const keep = trusted(input);
        const r = await http.request<{ iid?: number; web_url?: string }>({
          method: 'POST',
          url: `${base}/api/v4/projects/${encodeURIComponent(options.project)}/issues`,
          body: {
            title: title(input, keep),
            description: markdownDescription(input, keep),
            ...(options.labels?.length ? { labels: options.labels.join(',') } : {}),
          },
          target: 'gitlab',
          operation: 'issues.create',
        });
        const ticketUrl = safeLink(r.web_url, base);
        return { status: 'recorded', ticketKey: `${options.project}#${r.iid}`, ...(ticketUrl ? { ticketUrl } : {}) };
      }),
  };
}

/** GitHub issue (https://docs.github.com/en/rest/issues/issues#create-an-issue). */
export function createGithubIssueItsmHook(
  options: { apiBaseUrl?: string; repository: string; token: string; labels?: string[] } & HttpSeams,
): GcpItsmHook {
  const repo = githubRepo(options.repository);
  const base = trimSlash(options.apiBaseUrl ?? 'https://api.github.com');
  const http = client(githubHeaders(options.token), options);
  return {
    id: 'github-issue',
    recordEvent: input =>
      safely(async () => {
        const keep = trusted(input);
        const r = await http.request<{ number?: number; html_url?: string }>({
          method: 'POST',
          url: `${base}/repos/${repo}/issues`,
          body: { title: title(input, keep), body: markdownDescription(input, keep), ...(options.labels?.length ? { labels: options.labels } : {}) },
          target: 'github',
          operation: 'issues.create',
        });
        const ticketUrl = safeLink(r.html_url);
        return { status: 'recorded', ticketKey: `${repo}#${r.number}`, ...(ticketUrl ? { ticketUrl } : {}) };
      }),
  };
}

/**
 * Generic webhook (gcp-core's own protocol, documented in HOW_TO_INTEGRATE.md): `POST` of the event as JSON plus
 * `timestamp`; with a secret, `X-Gcp-Core-Timestamp: <unix seconds>` and
 * `X-Gcp-Core-Signature: sha256=<hex HMAC-SHA256 of "<timestamp>.<body>">` so the receiver can reject forgeries and
 * replays. A JSON answer `{ ticketKey, ticketUrl }` is taken as the ticket; any other 2xx answer means recorded.
 */
export function createWebhookItsmHook(options: { url: string; secret?: string; now?: () => number } & HttpSeams): GcpItsmHook {
  const now = options.now ?? Date.now;
  return {
    id: 'webhook',
    recordEvent: input =>
      safely(async () => {
        const at = now();
        const body = JSON.stringify({ ...input, timestamp: new Date(at).toISOString() });
        const ts = String(Math.floor(at / 1000));
        const headers: Record<string, string> = {};
        if (options.secret) {
          headers['x-gcp-core-timestamp'] = ts;
          headers['x-gcp-core-signature'] = `sha256=${createHmac('sha256', options.secret).update(`${ts}.${body}`).digest('hex')}`;
        }
        const http = client(headers, options);
        const text = await http.request<string>({
          method: 'POST',
          url: options.url,
          // The exact signed string, so the receiver verifies the bytes it gets.
          rawBody: body,
          target: 'webhook',
          operation: 'event.post',
          responseType: 'text',
        });
        let answer: { ticketKey?: unknown; ticketUrl?: unknown } = {};
        try {
          answer = text ? JSON.parse(text) : {};
        } catch {
          answer = {};
        }
        return {
          status: 'recorded',
          ...(typeof answer.ticketKey === 'string' ? { ticketKey: answer.ticketKey } : {}),
          ...(safeLink(answer.ticketUrl, options.url) ? { ticketUrl: safeLink(answer.ticketUrl, options.url) } : {}),
        };
      }),
  };
}
