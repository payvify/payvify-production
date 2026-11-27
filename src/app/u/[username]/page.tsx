import React from "react";
import { notFound } from "next/navigation";
import { cookies } from "next/headers";
import type { Metadata } from "next";
import {
  getPlatformSettings,
  getEffectiveFeePercent,
  queryOne,
  type UserRow,
  type MerchantRow,
} from "@/lib/db";
import { LOCALE_COOKIE_NAME, resolveLocale, getDictionary } from "@/i18n";
import { PublicProfileClient } from "@/components/PublicProfileClient";
import { JsonLd } from "@/components/JsonLd";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ username: string }>;
}): Promise<Metadata> {
  const { username } = await params;
  const clean = decodeURIComponent(username).replace(/^@/, "").trim();
  const user = await queryOne<Pick<UserRow, "username" | "bio">>(
    "SELECT username, bio FROM users WHERE LOWER(username) = LOWER($1) AND status = 'active'",
    [clean]
  );

  if (!user) {
    return { title: "Freelancer Profile Not Found" };
  }

  return {
    title: `Pay @${user.username} Directly in USDC & USDT`,
    description:
      user.bio ||
      `Send instant non-custodial USDC or USDT payments directly to @${user.username} via Payvify.`,
    alternates: {
      canonical: `/@${encodeURIComponent(user.username)}`,
    },
  };
}

export default async function PublicFreelancerProfilePage({
  params,
}: {
  params: Promise<{ username: string }>;
}) {
  const { username } = await params;
  const cleanUsername = decodeURIComponent(username).replace(/^@/, "").trim();

  const user = await queryOne<UserRow>(
    "SELECT * FROM users WHERE LOWER(username) = LOWER($1) AND status = 'active'",
    [cleanUsername]
  );

  if (!user) {
    notFound();
  }

  const primaryStore = await queryOne<
    Pick<
      MerchantRow,
      "wallet_base" | "solana_payout_address" | "bitcoin_payout_address"
    >
  >(
    "SELECT wallet_base, solana_payout_address, bitcoin_payout_address FROM merchants WHERE user_id = $1 ORDER BY created_at ASC LIMIT 1",
    [user.id]
  );

  const wallet = primaryStore?.wallet_base || user.default_payout_wallet;
  const walletPreview = `${wallet.slice(0, 8)}...${wallet.slice(-6)}`;
  const hasSolanaWallet = Boolean(
    primaryStore?.solana_payout_address?.trim()
  );
  const hasBitcoinWallet = Boolean(
    primaryStore?.bitcoin_payout_address?.trim()
  );

  const settings = await getPlatformSettings();
  const activeFeePercent = getEffectiveFeePercent(settings);

  const cookieStore = await cookies();
  const locale = resolveLocale(cookieStore.get(LOCALE_COOKIE_NAME)?.value);
  const dict = getDictionary(locale);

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
          payoutWalletPreview: walletPreview,
          hasSolanaWallet,
          hasBitcoinWallet,
        }}
        activeFeePercent={activeFeePercent}
      />
    </>
  );
}
