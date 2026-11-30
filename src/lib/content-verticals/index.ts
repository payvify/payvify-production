import type { ScheduledArticle, ScheduledGuide } from "./types";
import tronUsdt from "./articles/accept-usdt-trc20-tron-merchant-guide";
import litecoinDogecoin from "./articles/litecoin-dogecoin-payments-for-merchants";
import whiteLabel from "./articles/white-label-crypto-checkout-brand-owned-payment-page";
import aiSaas from "./articles/ai-saas-api-credits-stablecoin-payments";
import coursesCoaching from "./articles/online-courses-coaching-crypto-payments";
import travel from "./articles/travel-agencies-tour-operators-stablecoin-payments";
import ticketing from "./articles/event-ticketing-crypto-payments";
import dating from "./articles/dating-membership-platforms-crypto-payments";
import paidCommunity from "./guides/telegram-discord-paid-community-crypto-payments";

export type { ScheduledArticle, ScheduledGuide } from "./types";

/** Recorded in system_settings once the calendar below has been added. */
export const CONTENT_VERTICALS_MARKER_KEY = "content_verticals_v1";

/**
 * The content calendar that follows the 2026-11 product additions (TRON,
 * Litecoin, Dogecoin, white-label) and a handful of legal businesses that card
 * processors treat as high risk. One item a week, on days the existing
 * calendar leaves free, so each piece can be read and edited in Admin > Blog
 * before it goes live.
 */
export const VERTICAL_ARTICLES: ScheduledArticle[] = [
  { ...tronUsdt, id: "blog_cal_01_tron_usdt_trc20", scheduled_for: "2026-12-04T09:00:00.000Z" },
  { ...litecoinDogecoin, id: "blog_cal_02_litecoin_dogecoin", scheduled_for: "2026-12-11T09:00:00.000Z" },
  { ...whiteLabel, id: "blog_cal_03_white_label_checkout", scheduled_for: "2026-12-17T09:00:00.000Z" },
  { ...aiSaas, id: "blog_cal_04_ai_saas_api_credits", scheduled_for: "2026-12-23T09:00:00.000Z" },
  { ...coursesCoaching, id: "blog_cal_05_courses_coaching", scheduled_for: "2026-12-29T09:00:00.000Z" },
  { ...travel, id: "blog_cal_06_travel_tour_operators", scheduled_for: "2027-01-04T09:00:00.000Z" },
  { ...ticketing, id: "blog_cal_07_event_ticketing", scheduled_for: "2027-01-10T09:00:00.000Z" },
  { ...dating, id: "blog_cal_08_dating_membership", scheduled_for: "2027-01-16T09:00:00.000Z" },
];

export const VERTICAL_GUIDES: ScheduledGuide[] = [
  { ...paidCommunity, id: "gde_dev_06_paid_community_access", scheduled_for: "2026-12-02T09:00:00.000Z" },
];
