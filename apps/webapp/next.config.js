//@ts-check

 
const { composePlugins, withNx } = require('@nx/next');

const retiredDashboardPaths = [
  '/dashboard',
  '/dashboard/:path*',
  '/onboarding',
  '/consent',
  '/callback',
  '/revoked',
  '/scopes-fix',
  '/waitlist',
];

/**
 * @type {import('@nx/next/plugins/with-nx').WithNxOptions}
 **/
const nextConfig = {
  nx: {},
  output: process.env.VERCEL ? undefined : 'standalone',
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'img.buymeacoffee.com',
      },
    ],
  },
  typescript: {
    ignoreBuildErrors: true,
  },
  productionBrowserSourceMaps: false,
  async redirects() {
    return retiredDashboardPaths.map((source) => ({
      source,
      destination: '/download',
      permanent: false,
    }));
  },
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          {
            key: 'X-Content-Type-Options',
            value: 'nosniff',
          },
          {
            key: 'X-Frame-Options',
            value: 'DENY',
          },
          {
            key: 'X-XSS-Protection',
            value: '0',
          },
          {
            key: 'Referrer-Policy',
            value: 'strict-origin-when-cross-origin',
          },
          {
            key: 'Strict-Transport-Security',
            value: 'max-age=31536000; includeSubDomains',
          },
        ],
      },
    ];
  },
};

const plugins = [
  withNx,
];

const composedConfig = composePlugins(...plugins)(nextConfig);
delete composedConfig.eslint;

module.exports = composedConfig;
