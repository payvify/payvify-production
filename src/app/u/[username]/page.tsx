import React from "react";
import { notFound } from "next/navigation";
import { cookies } from "next/headers";
import type { Metadata } from "next";
import { queryOne, type UserRow, type MerchantRow } from "@/lib/db";
import { getRuntimeConfig } from "@/lib/runtime-config";
import { toSafeStore } from "@/lib/merchant-scope";
import { readPaymentLinkQuery, verifyPaymentLink } from "@/lib/payment-links";
import { listStoreRails } from "@/app/dashboard/links/store-rails";
import { LOCALE_COOKIE_NAME, resolveLocale } from "@/i18n";
import { getSettingsDictionary } from "@/i18n/server";
import {
  PublicProfileClient,
  type PublicProfileRail,
} from "@/components/PublicProfileClient";
import { JsonLd } from "@/components/JsonLd";

export const dynamic = "force-dynamic";

type SearchParams = Record<string, string | string[] | undefined>;

function cleanUsernameParam(raw: string): string {
  let value = raw;
  try {
    value = decodeURIComponent(raw);
  } catch {
    // keep the raw segment
  }
  return value.replace(/^@/, "").trim();
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ username: string }>;
}): Promise<Metadata> {
  const { username } = await params;
  const clean = cleanUsernameParam(username);
  const user = await queryOne<Pick<UserRow, "username" | "bio">>(
    "SELECT username, bio FROM users WHERE LOWER(username) = LOWER($1) AND status = 'active'",
    [clean]
  );

  if (!user) {
    return { title: "Payment Page Not Found" };
  }

  return {
    title: `Pay @${user.username} in crypto`,
    description:
      user.bio ||
      `Pay @${user.username} in USDC, USDT, Bitcoin, Ether, Solana and more. The payment goes straight to their own wallet through Payvify.`,
    alternates: {
      canonical: `/@${encodeURIComponent(user.username)}`,
    },
  };
}

export default async function PublicFreelancerProfilePage({
  params,
  searchParams,
}: {
  params: Promise<{ username: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const { username } = await params;
  const sp = await searchParams;
  const cleanUsername = cleanUsernameParam(username);

  const user = await queryOne<Pick<UserRow, "id" | "username" | "bio" | "is_verified">>(
    "SELECT id, username, bio, is_verified FROM users WHERE LOWER(username) = LOWER($1) AND status = 'active'",
    [cleanUsername]
  );

  if (!user) {
    notFound();
  }

  // The public page is paid into the account's first store. Its secrets
  // are removed at once and nothing of it but the coin list reaches the page.
  const storeRow = await queryOne<MerchantRow>(
    "SELECT * FROM merchants WHERE user_id = $1 ORDER BY created_at ASC LIMIT 1",
    [user.id]
  );
  const primaryStore = storeRow ? toSafeStore(storeRow) : null;

  const runtime = await getRuntimeConfig();
  let rails: PublicProfileRail[] = [];
  if (primaryStore) {
    try {
      rails = (await listStoreRails(primaryStore, user.id))
        .filter((rail) => rail.available)
        .map((rail) => ({
          key: rail.key,
          network: rail.network,
          currency: rail.currency,
          label: rail.label,
        }));
    } catch {
      rails = [];
    }
  }

  // A link from the dashboard: locked when its signature matches, otherwise
  // only a suggestion the payer may change.
  const link = readPaymentLinkQuery(sp);
  const locked =
    link.sig !== "" &&
    link.values.amount !== null &&
    verifyPaymentLink({
      username: user.username,
      amount: link.values.amount,
      currency: link.values.currency,
      note: link.values.note,
      coin: link.values.coin,
      sig: link.sig,
    });

  const cookieStore = await cookies();
  const locale = resolveLocale(cookieStore.get(LOCALE_COOKIE_NAME)?.value);
  const dict = await getSettingsDictionary(locale);

  return (
    <>
      <JsonLd
        breadcrumbs={[
          { name: "Home", path: "/" },
          {
            name: `@${user.username}`,
            path: `/@${encodeURIComponent(user.username)}`,
          },
        ]}
      />
      <PublicProfileClient
        dict={dict}
        freelancer={{
          username: user.username,
          bio: user.bio ?? null,
          isVerified: Number(user.is_verified) === 1,
          hasStore: Boolean(primaryStore),
        }}
        activeFeePercent={runtime.effectiveFeePercent}
        rails={rails}
        link={{
          amount: link.values.amount,
          currency: link.values.currency,
          note: link.values.note,
          coin: link.values.coin,
          locked,
          sig: locked ? link.sig : "",
          tampered: link.sig !== "" && !locked,
        }}
        minAmountUsd={runtime.minInvoiceUsd}
      />
    </>
  );
}
