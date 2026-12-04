// packages/types/src/checks/conversion-tracking-data-quality.ts
//
// Conversion Tracking Data Quality: a campaign spending real money over 37 days with no
// conversion value recorded against it.
// Spec: https://statbid.atlassian.net/wiki/spaces/sb/pages/983629825

/**
 * Which fault was found. Kept as the issue discriminator, because the two have different fixes
 * and a campaign can move between them while the problem is being worked on.
 */
export type ConversionTrackingFlagType = 'no_revenue' | 'pixel_without_value';

/** Why a campaign with no conversion value was not raised. Carried so the gap is visible. */
export type ConversionTrackingSkipReason = 'below_spend_floor' | 'too_few_clicks';

export interface ConversionTrackingCampaign {
  campaignId: string;
  resourceName: string;
  name: string;
  channelType: string;
  /** Totals over the 37-day window. The daily grain is not used. */
  spend: number;
  clicks: number;
  conversions: number;
  conversionsValue: number;
}

export interface ConversionTrackingSkipped {
  campaignName: string;
  reason: ConversionTrackingSkipReason;
  spend: number;
  clicks: number;
}

export interface ConversionTrackingFinding {
  campaign: ConversionTrackingCampaign;
  flagType: ConversionTrackingFlagType;
}

export interface ConversionTrackingDetection {
  findings: ConversionTrackingFinding[];
  skipped: ConversionTrackingSkipped[];
  /** Campaigns that recorded conversion value, so the account is not wholly dark. */
  campaignsWithValue: number;
}

/** Stored as the conversion_tracking_data_quality issue payload. */
export interface ConversionTrackingPayload {
  accountId: string;
  clientName: string;
  websiteName: string;
  campaignId: string;
  campaignName: string;
  channelType: string;
  campaignUrl: string;
  flagType: ConversionTrackingFlagType;
  windowStart: string;
  windowEnd: string;
  spend: number;
  clicks: number;
  conversions: number;
  /**
   * How many other campaigns on the same account did record conversion value over the window.
   * Above zero means tracking works somewhere on the account, which points at this campaign
   * rather than at the whole property.
   */
  campaignsWithValueOnAccount: number;
  skipped: ConversionTrackingSkipped[];
}
