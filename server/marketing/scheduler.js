import { runLifecycleAutomationBatch } from './engine.js';

export function startMarketingScheduler({ repo, config }) {
  const intervalMs = Number(config?.marketing?.schedulerIntervalMs || 0);
  if (!Number.isFinite(intervalMs) || intervalMs < 10_000) {
    return { stop() {} };
  }

  let timer = null;
  let stopped = false;

  const tick = async () => {
    if (stopped) return;
    try {
      const res = await runLifecycleAutomationBatch({
        repo,
        config,
        dryRun: false,
        respectAutomationToggle: true,
        triggeredBy: 'scheduler'
      });
      if (res.sentCount > 0 || res.failedCount > 0) {
        console.log(`[submitt:marketing-scheduler] sent=${res.sentCount} failed=${res.failedCount}`);
      }
    } catch (err) {
      console.error('[submitt:marketing-scheduler]', err?.message || err);
    }
  };

  timer = setInterval(tick, intervalMs);
  timer.unref?.();

  return {
    stop() {
      stopped = true;
      if (timer) clearInterval(timer);
    }
  };
}
