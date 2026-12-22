import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  logging: { incomingRequests: { ignore: [/^\/api\/v1(?:\/|$)/] } },
  poweredByHeader: false,
  devIndicators: false,
  async headers() {
    return [
      ...['/workspace/:path*', '/platform/companies/:path*', '/api/v1/:path*'].map((source) => ({
        source,
        headers: [{ key: 'Cache-Control', value: 'private, no-store' }],
      })),
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'no-referrer' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
          { key: 'Strict-Transport-Security', value: 'max-age=31536000' },
          {
            key: 'Content-Security-Policy',
            value:
              "base-uri 'self'; frame-ancestors 'none'; object-src 'none'; form-action 'self'; font-src 'self'; img-src 'self' data: blob:",
          },
        ],
      },
    ]
  },
}

export default nextConfig
