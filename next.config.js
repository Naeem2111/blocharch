/** @type {import('next').NextConfig} */
const nextConfig = {
  async redirects() {
    return [
      {
        source: "/favicon.ico",
        destination: "/brand/favicon-192.png",
        permanent: false,
      },
      {
        source: "/presentations/2027-roadmap",
        destination: "/presentations/2027-roadmap/",
        permanent: false,
      },
    ];
  },
  async rewrites() {
    return [
      {
        source: "/presentations/2027-roadmap/",
        destination: "/presentations/2027-roadmap/index.html",
      },
    ];
  },
};

module.exports = nextConfig;
