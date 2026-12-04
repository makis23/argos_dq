// apps/server/src/modules/checks/checks/conversion-tracking-data-quality/check.test.ts
//
// The spec's gates, severity rule and run-outcome table. The live portfolio raises two issues and
// both are no_revenue, so pixel_without_value is only ever proven here.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { enums } from 'google-ads-api';
import type {
  CheckRunContext,
  ConversionTrackingCampaign,
  GoogleAdsAccountTarget,
} from '@argos/types';
import { conversionTrackingDataQualityCheck as check } from './check';
import { detect, severityFor, MIN_SPEND, MIN_CLICKS_NO_REVENUE, CRITICAL_SPEND } from './detect';

const { managerStatuses, campaignTotals } = vi.hoisted(() => ({
  managerStatuses: vi.fn(),
  campaignTotals: vi.fn(),
}));

vi.mock('../../services/google-ads', async () => {
  const actual = await vi.importActual<typeof import('../../services/google-ads')>(
    '../../services/google-ads',
  );
  return {
    asError: actual.asError,
    customerStatusName: actual.customerStatusName,
    managerStatuses: (...a: unknown[]) => managerStatuses(...a),
  };
});
vi.mock('../../services/targets', () => ({ listGoogleAdsAccountTargets: async () => [] }));
vi.mock('./services/google-ads', () => ({
  campaignTotals: (...a: unknown[]) => campaignTotals(...a),
}));
vi.mock('../../../../config/env', () => ({ default: {} }));

function campaign(spec: Partial<ConversionTrackingCampaign> = {}): ConversionTrackingCampaign {
  return {
    campaignId: '555',
    resourceName: 'customers/123/campaigns/555',
    name: '[SB] Tier A: Search - US',
    channelType: 'SEARCH',
    spend: 500,
    clicks: 200,
    conversions: 0,
    conversionsValue: 0,
    ...spec,
  };
}

const target: GoogleAdsAccountTarget = {
  customerId: '123',
  clientId: 1,
  clientName: 'Microscope.com',
  websiteId: 10,
  websiteName: 'Microscope.com',
  websites: [{ websiteId: 10, websiteName: 'Microscope.com' }],
  ended: false,
} as GoogleAdsAccountTarget;

const ctx = { startedAt: new Date('2026-10-09T05:00:00Z') } as CheckRunContext;

beforeEach(() => {
  managerStatuses.mockReset();
  campaignTotals.mockReset();
  managerStatuses.mockResolvedValue(
    new Map([
      ['123', { customerId: '123', status: enums.CustomerStatus.ENABLED, descriptiveName: 'Acct' }],
    ]),
  );
  campaignTotals.mockResolvedValue([]);
});

describe('conversion_tracking_data_quality detection', () => {
  it('raises no_revenue when there is no conversion value and enough clicks', () => {
    const { findings } = detect([campaign()]);
    expect(findings).toHaveLength(1);
    expect(findings[0]!.flagType).toBe('no_revenue');
  });

  it('raises pixel_without_value when conversions are counted but carry no value', () => {
    const { findings } = detect([campaign({ conversions: 12 })]);
    expect(findings[0]!.flagType).toBe('pixel_without_value');
  });

  it('prefers the specific diagnosis when both conditions apply', () => {
    // The legacy handler tests "no value at all" first, which shadows this case. Reversed here:
    // a campaign with conversions AND no value is a pixel fault, not a blank one.
    const { findings } = detect([campaign({ conversions: 5, clicks: 5_000 })]);
    expect(findings[0]!.flagType).toBe('pixel_without_value');
  });

  it('ignores a campaign that recorded any conversion value, however small', () => {
    const { findings, campaignsWithValue } = detect([campaign({ conversionsValue: 0.01 })]);
    expect(findings).toHaveLength(0);
    expect(campaignsWithValue).toBe(1);
  });

  it(`drops a campaign under $${MIN_SPEND} and says so`, () => {
    const { findings, skipped } = detect([campaign({ spend: MIN_SPEND - 0.01 })]);
    expect(findings).toHaveLength(0);
    expect(skipped[0]).toMatchObject({ reason: 'below_spend_floor' });
  });

  it(`drops a campaign with no conversions and ${MIN_CLICKS_NO_REVENUE} clicks or fewer`, () => {
    const { findings, skipped } = detect([campaign({ clicks: MIN_CLICKS_NO_REVENUE })]);
    expect(findings).toHaveLength(0);
    expect(skipped[0]).toMatchObject({ reason: 'too_few_clicks' });
  });

  it('counts the account context separately from the findings', () => {
    const { findings, campaignsWithValue } = detect([
      campaign({ campaignId: '1' }),
      campaign({ campaignId: '2', conversionsValue: 900 }),
      campaign({ campaignId: '3', conversionsValue: 40 }),
    ]);
    expect(findings).toHaveLength(1);
    expect(campaignsWithValue).toBe(2);
  });

  it.each([
    [CRITICAL_SPEND, 'critical'],
    [CRITICAL_SPEND - 0.01, 'high'],
    [MIN_SPEND, 'high'],
  ])('severityFor(%j) = %j', (spend, want) => {
    expect(severityFor(spend as number)).toBe(want);
  });
});

describe('conversion_tracking_data_quality findings', () => {
  it('keys the issue on the resource name and discriminates on the flag type', async () => {
    // Microscope.com's live case on 9 October 2026, rounded.
    campaignTotals.mockResolvedValue([
      campaign({ name: '[SB] Tier A: Search Omano Zoom PRO - US', spend: 1_805, clicks: 232 }),
    ]);
    const result = await check.evaluate(target, ctx);
    expect('findings' in result).toBe(true);
    const finding = (result as { findings: Array<Record<string, unknown>> }).findings[0]!;
    expect(finding.entityId).toBe('customers/123/campaigns/555');
    expect(finding.discriminator).toBe('no_revenue');
    expect(finding.severity).toBe('critical');
    expect(String(finding.title)).toContain('$1,805');
    expect(finding.measures).toEqual({ spend_37d: 1805, clicks_37d: 232, conversions_37d: 0 });
  });

  it('names how many campaigns on the account did record value, so the reader can place the fault', async () => {
    campaignTotals.mockResolvedValue([
      campaign(),
      campaign({ campaignId: '9', conversionsValue: 100 }),
    ]);
    const result = await check.evaluate(target, ctx);
    const finding = (result as { findings: Array<Record<string, unknown>> }).findings[0]!;
    expect(
      (finding.payload as { campaignsWithValueOnAccount: number }).campaignsWithValueOnAccount,
    ).toBe(1);
    expect(String(finding.rationale)).toContain(
      '1 other campaigns on this account did record value',
    );
  });

  it('reads 37 days ending yesterday', async () => {
    await check.evaluate(target, ctx);
    expect(campaignTotals).toHaveBeenCalledWith('123', '2026-09-02', '2026-10-08');
  });
});

describe('conversion_tracking_data_quality run outcomes', () => {
  it('skips a CANCELED account rather than failing it', async () => {
    // Link Imaging's 1440992347 and 9298596550 are CANCELED while their client is still Active.
    managerStatuses.mockResolvedValue(
      new Map([
        [
          '123',
          {
            customerId: '123',
            status: enums.CustomerStatus.CANCELED,
            descriptiveName: '4inkjets.com - LI',
          },
        ],
      ]),
    );
    const result = await check.evaluate(target, ctx);
    expect(result).toEqual({ skipped: expect.stringContaining('customer_client.status=') });
    expect(campaignTotals).not.toHaveBeenCalled();
  });

  it('skips an account the manager does not list', async () => {
    managerStatuses.mockResolvedValue(new Map());
    const result = await check.evaluate(target, ctx);
    expect(result).toEqual({ skipped: expect.stringContaining('customer_client children') });
  });

  it('succeeds with no findings when the account ended in Client Management', async () => {
    const result = await check.evaluate({ ...target, ended: true }, ctx);
    expect(result).toMatchObject({ findings: [] });
    expect(managerStatuses).not.toHaveBeenCalled();
  });

  it('succeeds with no findings when the account has no qualifying campaigns', async () => {
    campaignTotals.mockResolvedValue([]);
    const result = await check.evaluate(target, ctx);
    expect(result).toMatchObject({ findings: [] });
  });

  it('throws when the campaign query fails, so the run closes nothing', async () => {
    campaignTotals.mockRejectedValue(new Error('INTERNAL_ERROR'));
    await expect(check.evaluate(target, ctx)).rejects.toThrow(/Campaign totals query failed/);
  });
});
