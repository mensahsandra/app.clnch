import type {
  BillingReconciliationRecord,
  CostAlertRuleType,
  UsageAlert,
  UsageAlertRule,
  UsageEvent,
} from './types';

export function getDefaultAlertRules(): UsageAlertRule[] {
  const now = '2026-12-01T00:00:00.000Z';
  return [
    {
      id: 'rule_monthly_spend',
      ruleType: 'monthly_spend_threshold',
      name: 'Monthly Total Spend Threshold ($50 USD)',
      enabled: true,
      thresholdValue: 50,
      windowHours: 720,
      cooldownMinutes: 180,
      updatedAt: now,
    },
    {
      id: 'rule_provider_spike',
      ruleType: 'provider_spike',
      name: 'Unusual Provider Request Spike (3x Daily Baseline)',
      enabled: true,
      thresholdValue: 3,
      windowHours: 24,
      cooldownMinutes: 120,
      updatedAt: now,
    },
    {
      id: 'rule_account_spend',
      ruleType: 'account_spend_threshold',
      name: 'High Single-Account Monthly Spend ($25 USD)',
      enabled: true,
      thresholdValue: 25,
      windowHours: 720,
      cooldownMinutes: 180,
      updatedAt: now,
    },
    {
      id: 'rule_quota_errors',
      ruleType: 'repeated_provider_errors',
      name: 'Repeated Provider Billing / Quota Errors (>= 3)',
      enabled: true,
      thresholdValue: 3,
      windowHours: 24,
      cooldownMinutes: 60,
      updatedAt: now,
    },
    {
      id: 'rule_cost_divergence',
      ruleType: 'cost_divergence',
      name: 'Estimated vs Confirmed Billing Divergence (> 20%)',
      enabled: true,
      thresholdValue: 20,
      windowHours: 720,
      cooldownMinutes: 60,
      updatedAt: now,
    },
  ];
}

function getEffectiveEventCost(event: UsageEvent): number {
  if (typeof event.confirmedCostUsd === 'number' && Number.isFinite(event.confirmedCostUsd)) {
    return event.confirmedCostUsd;
  }
  if (typeof event.estimatedCostUsd === 'number' && Number.isFinite(event.estimatedCostUsd)) {
    return event.estimatedCostUsd;
  }
  return 0;
}

function isQuotaOrBillingError(event: UsageEvent): boolean {
  if (event.status !== 'failed') return false;
  const code = (event.errorCode || '').toUpperCase();
  const msg = (event.errorMessage || '').toLowerCase();
  return (
    code === 'RATE_LIMIT' ||
    code === 'QUOTA_EXCEEDED' ||
    code === 'BILLING_ERROR' ||
    code === 'AUTH_ERROR' ||
    /402|429|quota|insufficient credits|payment required|billing|rate limit/i.test(msg)
  );
}

function isInCooldown(
  existingAlerts: UsageAlert[],
  ruleType: CostAlertRuleType,
  cooldownMinutes: number,
  match?: { provider?: string; accountId?: string }
): boolean {
  const cutoffMs = Date.now() - Math.max(1, cooldownMinutes) * 60_000;
  return existingAlerts.some((alert) => {
    if (alert.ruleType !== ruleType) return false;
    if (match?.provider && alert.provider !== match.provider) return false;
    if (match?.accountId && alert.accountId !== match.accountId) return false;
    const createdMs = Date.parse(alert.createdAt);
    return Number.isFinite(createdMs) && createdMs >= cutoffMs;
  });
}

/**
 * Evaluates non-blocking usage/cost alerts against recent ledger events.
 * Strictly monitoring and notification only — NEVER blocks provider or Alexandria execution.
 */
export function evaluateAlertsForEvent(params: {
  latestEvent: UsageEvent;
  allEvents: UsageEvent[];
  rules: UsageAlertRule[];
  existingAlerts: UsageAlert[];
}): UsageAlert[] {
  const generated: UsageAlert[] = [];
  const nowIso = new Date().toISOString();
  const nowMs = Date.now();
  const monthPrefix = nowIso.slice(0, 7); // YYYY-MM

  for (const rule of params.rules) {
    if (!rule.enabled) continue;

    if (rule.ruleType === 'monthly_spend_threshold') {
      const monthSpend = params.allEvents
        .filter((e) => e.createdAt.startsWith(monthPrefix))
        .reduce((sum, e) => sum + getEffectiveEventCost(e), 0);

      if (
        monthSpend >= rule.thresholdValue &&
        !isInCooldown(params.existingAlerts, 'monthly_spend_threshold', rule.cooldownMinutes)
      ) {
        generated.push({
          id: `alert_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          ruleId: rule.id,
          ruleType: 'monthly_spend_threshold',
          severity: monthSpend >= rule.thresholdValue * 1.5 ? 'critical' : 'warning',
          title: 'Monthly Spend Threshold Reached',
          message: `Current month spend ($${monthSpend.toFixed(4)} USD) reached configured alert threshold ($${rule.thresholdValue.toFixed(2)} USD). Execution remains active (non-blocking).`,
          metricValue: Number(monthSpend.toFixed(6)),
          thresholdValue: rule.thresholdValue,
          acknowledged: false,
          createdAt: nowIso,
        });
      }
    } else if (rule.ruleType === 'account_spend_threshold') {
      const targetAccount = rule.accountId || params.latestEvent.accountId;
      if (rule.accountId && rule.accountId !== params.latestEvent.accountId) continue;

      const accountMonthSpend = params.allEvents
        .filter((e) => e.accountId === targetAccount && e.createdAt.startsWith(monthPrefix))
        .reduce((sum, e) => sum + getEffectiveEventCost(e), 0);

      if (
        accountMonthSpend >= rule.thresholdValue &&
        !isInCooldown(params.existingAlerts, 'account_spend_threshold', rule.cooldownMinutes, {
          accountId: targetAccount,
        })
      ) {
        generated.push({
          id: `alert_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          ruleId: rule.id,
          ruleType: 'account_spend_threshold',
          severity: 'warning',
          title: `High Account Expenditure (${targetAccount})`,
          message: `Account "${targetAccount}" reached $${accountMonthSpend.toFixed(4)} USD this month (threshold: $${rule.thresholdValue.toFixed(2)} USD). Monitoring alert only.`,
          accountId: targetAccount,
          metricValue: Number(accountMonthSpend.toFixed(6)),
          thresholdValue: rule.thresholdValue,
          acknowledged: false,
          createdAt: nowIso,
        });
      }
    } else if (rule.ruleType === 'repeated_provider_errors') {
      const targetProvider = rule.provider || params.latestEvent.provider;
      if (rule.provider && rule.provider !== params.latestEvent.provider) continue;
      if (!isQuotaOrBillingError(params.latestEvent)) continue;

      const windowStartMs = nowMs - Math.max(1, rule.windowHours) * 3_600_000;
      const quotaErrors = params.allEvents.filter((e) => {
        if (e.provider !== targetProvider) return false;
        const ts = Date.parse(e.createdAt);
        return Number.isFinite(ts) && ts >= windowStartMs && isQuotaOrBillingError(e);
      });

      if (
        quotaErrors.length >= rule.thresholdValue &&
        !isInCooldown(params.existingAlerts, 'repeated_provider_errors', rule.cooldownMinutes, {
          provider: targetProvider,
        })
      ) {
        generated.push({
          id: `alert_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          ruleId: rule.id,
          ruleType: 'repeated_provider_errors',
          severity: 'critical',
          title: `Repeated ${targetProvider} Billing/Quota Errors`,
          message: `${quotaErrors.length} quota, billing, or rate-limit errors detected on "${targetProvider}" in the last ${rule.windowHours}h (threshold: ${rule.thresholdValue}).`,
          provider: targetProvider,
          metricValue: quotaErrors.length,
          thresholdValue: rule.thresholdValue,
          acknowledged: false,
          createdAt: nowIso,
        });
      }
    } else if (rule.ruleType === 'provider_spike') {
      const targetProvider = rule.provider || params.latestEvent.provider;
      if (rule.provider && rule.provider !== params.latestEvent.provider) continue;

      const last24hMs = nowMs - 24 * 3_600_000;
      const baselineStartMs = nowMs - 8 * 24 * 3_600_000;

      const recentCount = params.allEvents.filter((e) => {
        if (e.provider !== targetProvider) return false;
        const ts = Date.parse(e.createdAt);
        return Number.isFinite(ts) && ts >= last24hMs;
      }).length;

      const baselineEvents = params.allEvents.filter((e) => {
        if (e.provider !== targetProvider) return false;
        const ts = Date.parse(e.createdAt);
        return Number.isFinite(ts) && ts >= baselineStartMs && ts < last24hMs;
      });

      // Require meaningful baseline volume (>= 5 prior events across 7d) before triggering spike alerts
      if (baselineEvents.length >= 5) {
        const baselineDailyAvg = baselineEvents.length / 7;
        const ratio = recentCount / Math.max(1, baselineDailyAvg);
        if (
          recentCount >= 5 &&
          ratio >= rule.thresholdValue &&
          !isInCooldown(params.existingAlerts, 'provider_spike', rule.cooldownMinutes, {
            provider: targetProvider,
          })
        ) {
          generated.push({
            id: `alert_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            ruleId: rule.id,
            ruleType: 'provider_spike',
            severity: 'warning',
            title: `Unusual ${targetProvider} Usage Spike`,
            message: `24h volume for "${targetProvider}" (${recentCount} requests) is ${ratio.toFixed(1)}x the 7-day daily average (${baselineDailyAvg.toFixed(1)}/day).`,
            provider: targetProvider,
            metricValue: Number(ratio.toFixed(2)),
            thresholdValue: rule.thresholdValue,
            acknowledged: false,
            createdAt: nowIso,
          });
        }
      }
    }
  }

  return generated;
}

export function evaluateCostDivergenceAlert(params: {
  reconciliation: BillingReconciliationRecord;
  rules: UsageAlertRule[];
  existingAlerts: UsageAlert[];
}): UsageAlert | null {
  const { reconciliation } = params;
  if (reconciliation.divergencePct === null || !Number.isFinite(reconciliation.divergencePct)) {
    return null;
  }
  const absDiv = Math.abs(reconciliation.divergencePct);

  for (const rule of params.rules) {
    if (!rule.enabled || rule.ruleType !== 'cost_divergence') continue;
    if (rule.provider && rule.provider !== reconciliation.provider) continue;

    if (
      absDiv >= rule.thresholdValue &&
      !isInCooldown(params.existingAlerts, 'cost_divergence', rule.cooldownMinutes, {
        provider: reconciliation.provider,
      })
    ) {
      return {
        id: `alert_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        ruleId: rule.id,
        ruleType: 'cost_divergence',
        severity: absDiv >= rule.thresholdValue * 2 ? 'critical' : 'warning',
        title: `Billing Divergence on ${reconciliation.provider}`,
        message: `Confirmed provider bill ($${reconciliation.providerConfirmedBilledUsd.toFixed(4)}) diverged ${absDiv.toFixed(1)}% from internal estimates ($${(reconciliation.internalEstimatedUsd ?? 0).toFixed(4)}). Consider updating manual unit pricing.`,
        provider: reconciliation.provider,
        metricValue: Number(absDiv.toFixed(2)),
        thresholdValue: rule.thresholdValue,
        acknowledged: false,
        createdAt: new Date().toISOString(),
      };
    }
  }

  return null;
}
