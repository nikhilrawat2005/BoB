import { spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { AgyPromptRequest, AgyStreamEvent } from './types';

interface ActiveRun {
  child: ChildProcess;
  sessionId: string;
  aborted: boolean;
}

const activeRuns = new Map<string, ActiveRun>();

export async function checkAgyStatus(
  executable = 'agy',
): Promise<{ available: boolean; version: string; error?: string }> {
  return new Promise((resolve) => {
    const child = spawn(executable, ['--version'], {
      windowsHide: true,
      shell: false,
    });
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => {
      out += d.toString('utf8');
    });
    child.stderr.on('data', (d) => {
      err += d.toString('utf8');
    });
    child.on('error', (e) => {
      resolve({ available: false, version: '', error: e.message });
    });
    child.on('close', (code) => {
      const text = (out || err).trim();
      resolve({
        available: code === 0,
        version: text || (code === 0 ? 'installed' : ''),
        error: code === 0 ? undefined : text || `Exited ${code}`,
      });
    });
  });
}

export function abortAgyRun(runId: string): boolean {
  const run = activeRuns.get(runId);
  if (!run) return false;
  run.aborted = true;
  try {
    if (process.platform === 'win32' && run.child.pid) {
      const killer = spawn('taskkill', ['/PID', String(run.child.pid), '/T', '/F'], {
        windowsHide: true,
      });
      killer.on('error', () => {});
    } else {
      run.child.kill('SIGTERM');
    }
  } catch {
    // ignore cleanup error
  }
  activeRuns.delete(runId);
  return true;
}

export function abortAllAgyRuns() {
  for (const runId of [...activeRuns.keys()]) {
    abortAgyRun(runId);
  }
}

export function runAgyPrompt(
  req: AgyPromptRequest,
  executable: string,
  onEvent: (ev: AgyStreamEvent) => void,
): { runId: string; done: Promise<void> } {
  const runId = crypto.randomUUID();
  const args: string[] = ['--output-format', 'stream-json'];

  if (req.mode) {
    args.push('--mode', req.mode);
  }
  if (req.effort) {
    args.push('--effort', req.effort);
  }
  if (req.model && req.model.trim()) {
    args.push('--model', req.model.trim());
  }
  if (req.agyConversationId && req.agyConversationId.trim()) {
    args.push('--conversation', req.agyConversationId.trim());
  }

  const workspaceDir =
    req.workspaceDir && fs.existsSync(req.workspaceDir)
      ? path.resolve(req.workspaceDir)
      : undefined;

  if (workspaceDir) {
    args.push('--add-dir', workspaceDir);
  }

  const useStdin = req.prompt.length > 8000;
  if (useStdin) {
    // Pass long prompts via stdin to avoid OS command-line length limits (ENAMETOOLONG)
    args.push('--print');
  } else {
    // Note: -p=<prompt> syntax avoids agy mis-parsing flags as prompt text
    args.push(`-p=${req.prompt}`);
  }

  const child = spawn(executable || 'agy', args, {
    cwd: workspaceDir || process.cwd(),
    windowsHide: true,
    shell: false,
    env: { ...process.env },
  });

  if (child.stdin) {
    child.stdin.on('error', () => {});
    if (useStdin) {
      child.stdin.write(req.prompt, 'utf8');
    }
    child.stdin.end();
  }

  const runEntry: ActiveRun = { child, sessionId: req.sessionId, aborted: false };
  activeRuns.set(runId, runEntry);
  onEvent({ runId, sessionId: req.sessionId, type: 'start' });

  const done = new Promise<void>((resolve) => {
    let buffer = '';
    let stderrText = '';
    let emittedFinal = false;

    const handleLine = (line: string) => {
      const trimmed = line.trim();
      if (!trimmed.startsWith('{')) return;

      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(trimmed) as Record<string, unknown>;
      } catch {
        return;
      }

      const eventType = String(parsed.event || '');
      const convId =
        (parsed.conversation_id as string | undefined) ||
        ((parsed.step_update as Record<string, unknown> | undefined)?.conversation_id as
          | string
          | undefined) ||
        ((parsed.result as Record<string, unknown> | undefined)?.conversation_id as
          | string
          | undefined);

      if (convId) {
        onEvent({
          runId,
          sessionId: req.sessionId,
          type: 'conversation',
          agyConversationId: convId,
        });
      }

      if (eventType === 'step_update' && parsed.step_update && typeof parsed.step_update === 'object') {
        const su = parsed.step_update as Record<string, unknown>;
        const stepType = String(su.step_type || '');
        const delta = typeof su.text_delta === 'string' ? su.text_delta : '';

        if (delta) {
          onEvent({
            runId,
            sessionId: req.sessionId,
            type: 'delta',
            text: delta,
            agyConversationId: convId,
          });
        } else if (
          stepType &&
          stepType !== 'user_input' &&
          stepType !== 'agent_response' &&
          String(su.state || '') === 'ACTIVE'
        ) {
          onEvent({
            runId,
            sessionId: req.sessionId,
            type: 'tool',
            toolName: stepType,
          });
        }
      } else if (eventType === 'result' && parsed.result && typeof parsed.result === 'object') {
        const resObj = parsed.result as Record<string, unknown>;
        emittedFinal = true;
        onEvent({
          runId,
          sessionId: req.sessionId,
          type: 'done',
          text: typeof resObj.response === 'string' ? resObj.response : undefined,
          agyConversationId: convId,
          exitCode: resObj.status === 'SUCCESS' ? 0 : 1,
        });
      }
    };

    child.stdout.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() || '';
      for (const line of lines) handleLine(line);
    });

    child.stderr.on('data', (chunk) => {
      stderrText += chunk.toString('utf8');
    });

    child.on('error', (err) => {
      activeRuns.delete(runId);
      if (runEntry.aborted) {
        resolve();
        return;
      }
      onEvent({
        runId,
        sessionId: req.sessionId,
        type: 'error',
        error: err.message,
      });
      resolve();
    });

    child.on('close', (code) => {
      activeRuns.delete(runId);
      if (runEntry.aborted) {
        resolve();
        return;
      }
      if (buffer.trim()) handleLine(buffer);
      if (!emittedFinal) {
        if (code === 0) {
          onEvent({ runId, sessionId: req.sessionId, type: 'done', exitCode: 0 });
        } else {
          onEvent({
            runId,
            sessionId: req.sessionId,
            type: 'error',
            exitCode: code ?? 1,
            error: stderrText.trim() || `agy exited with code ${code}`,
          });
        }
      }
      resolve();
    });
  });

  return { runId, done };
}
