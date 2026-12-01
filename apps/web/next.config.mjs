const nextConfig = {
  transpilePackages: ['@hackmate/shared'],
  poweredByHeader: false,
  async redirects() {
    return [
      { source: '/organizer', destination: '/organizer/setup', permanent: false },
    ];
  },
};
export default nextConfig;
