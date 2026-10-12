import type { NextConfig } from 'next';

const apiOrigin = process.env.NEXT_PUBLIC_API_ORIGIN ?? 'http://localhost:4000';
const isProduction = process.env.NODE_ENV === 'production';
// Same-origin mode (NEXT_PUBLIC_API_ORIGIN is a path such as /backend): where the API really is,
// as seen from the web server. Read when the app is built.
const apiInternal = process.env.API_INTERNAL_URL;
const sameOrigin = apiOrigin.startsWith('/');

const config: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,

  typedRoutes: true,

  // Next writes its own CLAUDE.md and AGENTS.md into the app directory on
  // first dev run. The project's instructions live in the repo-root CLAUDE.md,
  // and a second, generated one next to it is only confusing.
  agentRules: false,

  experimental: {
    // Keeps the Lucide and Radix imports from pulling their whole packages in.
    optimizePackageImports: ['lucide-react', 'recharts'],
  },

  async rewrites() {
    if (!sameOrigin || !apiInternal) return [];
    return [{ source: `${apiOrigin}/:path*`, destination: `${apiInternal}/:path*` }];
  },

  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'X-Frame-Options', value: 'DENY' },
          // The product has no reason to read any of these.
          {
            key: 'Permissions-Policy',
            value: 'camera=(), microphone=(), geolocation=(), payment=()',
          },
          {
            key: 'Content-Security-Policy',
            value: [
              "default-src 'self'",
              // Next injects inline bootstrap and style tags. React's
              // development build also needs eval for its debugging features
              // (reconstructing stacks across environments); production never
              // uses it, so the allowance is scoped to development only.
              `script-src 'self' 'unsafe-inline'${isProduction ? '' : " 'unsafe-eval'"}`,
              "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
              "font-src 'self' https://fonts.gstatic.com data:",
              // Company logos come from arbitrary https hosts (UI 33).
              "img-src 'self' data: blob: https:",
              sameOrigin ? "connect-src 'self'" : `connect-src 'self' ${apiOrigin}`,
              "frame-ancestors 'none'",
              "base-uri 'self'",
              "form-action 'self'",
            ].join('; '),
          },
        ],
      },
    ];
  },
};

export default config;
