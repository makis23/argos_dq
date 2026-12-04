// apps/server/src/modules/checks/checks/conversion-tracking-data-quality/detect.ts
//
// The rule, pure. Spec 983629825, "How is the data processed".
//
// No targets, no conversion lag, no labels. The question is whether conversion value is exactly
// zero, and no lag factor changes that: multiplying nothing gives nothing. That is why this check
// is the one that establishes whether the other checks' figures can be believed, and why its
// answer does not drift between runs the way a lag-adjusted figure does.

import type {
  ConversionTrackingCampaign,
  ConversionTrackingDetection,
  ConversionTrackingFinding,
  ConversionTrackingSkipped,
} from '@argos/types';

/** Spec, step 2. Below this the spend is not worth a specialist's time. */
export const MIN_SPEND = 50;

/**
 * Spec, step 4. A campaign with no conversions at all needs enough clicks before "no revenue"
 * means anything: a handful of clicks that did not convert is ordinary.
 *
 * Measured 9 October 2026: this gate excluded nothing. Every campaign over the spend floor with
 * no conversion value had well over 50 clicks, so the floor is doing the work and this is a
 * guard rather than a filter.
 */
export const MIN_CLICKS_NO_REVENUE = 50;

/** Spec, Severity Rule. */
export const CRITICAL_SPEND = 1000;

/**
 * Steps 3 and 4 are deliberately in this order, reversed from the legacy handler. The legacy
 * tests the broad condition ("no value at all") first, which shadows the specific one ("the pixel
 * fires but carries no value"). Nothing in the portfolio is affected today, because
 * pixel_without_value has no live example, but the specific diagnosis is the more useful message
 * and should win whenever both apply.
 */
export function detect(
  campaigns: readonly ConversionTrackingCampaign[],
): ConversionTrackingDetection {
  const findings: ConversionTrackingFinding[] = [];
  const skipped: ConversionTrackingSkipped[] = [];
  let campaignsWithValue = 0;

  for (const campaign of campaigns) {
    if (campaign.conversionsValue > 0) {
      campaignsWithValue++;
      continue;
    }
    if (campaign.spend < MIN_SPEND) {
      skipped.push({
        campaignName: campaign.name,
        reason: 'below_spend_floor',
        spend: campaign.spend,
        clicks: campaign.clicks,
      });
      continue;
    }
    if (campaign.conversions > 0) {
      findings.push({ campaign, flagType: 'pixel_without_value' });
      continue;
    }
    if (campaign.clicks > MIN_CLICKS_NO_REVENUE) {
      findings.push({ campaign, flagType: 'no_revenue' });
      continue;
    }
    skipped.push({
      campaignName: campaign.name,
      reason: 'too_few_clicks',
      spend: campaign.spend,
      clicks: campaign.clicks,
    });
  }

  return { findings, skipped, campaignsWithValue };
}

export function severityFor(spend: number): 'critical' | 'high' {
  return spend >= CRITICAL_SPEND ? 'critical' : 'high';
}
