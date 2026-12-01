// Manual and automatic runs share one code path; this keeps them from running at the same time.
// Automatic: GitHub Actions (its own concurrency group). Manual: from Claude Code on the owner's Mac (AGENTS.md).
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';

const LOCK = '.lock';

export const runner = () => (process.env.GITHUB_ACTIONS ? 'actions' : 'manual');

export function acquireLock(task: string) {
    if (fs.existsSync(LOCK)) {
        const held = JSON.parse(fs.readFileSync(LOCK, 'utf8'));
        if (Date.now() - Date.parse(held.at) < 3 * 3600_000) throw new Error(`another run holds the lock: ${JSON.stringify(held)}`);
    }
    if (runner() === 'manual') {
        // A manual run never overlaps an automatic one.
        try {
            const running = execFileSync('gh', ['run', 'list', '--status', 'in_progress', '--json', 'name'], {encoding: 'utf8'});
            if (JSON.parse(running).length) throw new Error('an automatic run is in progress on GitHub: wait for it (gh run list)');
        } catch (e) {
            if ((e as Error).message.startsWith('an automatic run')) throw e; // gh missing or offline: the lock file still guards
        }
    }
    fs.writeFileSync(LOCK, JSON.stringify({task, at: new Date().toISOString(), runner: runner(), pid: process.pid}));
}

export function releaseLock() {
    fs.rmSync(LOCK, {force: true});
}
