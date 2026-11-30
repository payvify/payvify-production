/** @type {import('next').NextConfig} */
const isDev = process.env.NODE_ENV !== "production";

const cspHeader = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data: https:",
  "font-src 'self' data:",
  `connect-src 'self' https:${isDev ? " http://localhost:* ws://localhost:*" : ""}`,
  `frame-src 'self' blob: data: https:${isDev ? " http:" : ""}`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'",
].join("; ");

const securityHeaders = [
  {
    key: "Content-Security-Policy",
    value: cspHeader,
  },
  ...(isDev
    ? []
    : [
        {
          key: "Strict-Transport-Security",
          value: "max-age=63072000; includeSubDomains; preload",
        },
      ]),
  {
    key: "X-Content-Type-Options",
    value: "nosniff",
  },
  {
    key: "X-Frame-Options",
    value: "SAMEORIGIN",
  },
  {
    key: "Referrer-Policy",
    value: "strict-origin-when-cross-origin",
  },
  {
    key: "X-DNS-Prefetch-Control",
    value: "on",
  },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), payment=(self)",
  },
];

const nextConfig = {
  distDir: isDev ? ".next-dev" : ".next",
  poweredByHeader: false,
  // Metadata is always in <head>. Streamed metadata lands at the end of the
  // body for clients Next does not list as bots, and SEO auditors and AI
  // crawlers that read raw HTML then report the title and description missing.
  htmlLimitedBots: /.*/,
  reactStrictMode: true,
  async redirects() {
    // /accept/eth used to send visitors to /accept/usdc; it is a page of its
    // own now (ETH on Base and Arbitrum One). The WooCommerce guide keeps its
    // original address, so the integrations pattern URL points there.
    return [
      {
        source: "/integrations/woocommerce",
        destination: "/docs/woocommerce",
        permanent: true,
      },
    ];
  },
  async rewrites() {
    return [
      {
        source: "/@:username",
        destination: "/u/:username",
      },
    ];
  },
  async headers() {
    // The llms files quote values set in the super admin (the fee balance
    // limit, the fee): cached for minutes, not a day, so a change reaches
    // crawlers soon after it reaches the pages. The routes send the same value.
    return [
      {
        source: "/llms.txt",
        headers: [
          {
            key: "Content-Type",
            value: "text/plain; charset=utf-8",
          },
          {
            key: "Cache-Control",
            value: "public, max-age=300, s-maxage=600, stale-while-revalidate=300",
          },
        ],
      },
      {
        source: "/llms-full.txt",
        headers: [
          {
            key: "Content-Type",
            value: "text/plain; charset=utf-8",
          },
          {
            key: "Cache-Control",
            value: "public, max-age=300, s-maxage=600, stale-while-revalidate=300",
          },
        ],
      },
      {
        source: "/(.*)",
        headers: securityHeaders,
      },
    ];
  },
};

export default nextConfig;
