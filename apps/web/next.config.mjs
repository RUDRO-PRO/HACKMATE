const nextConfig = {
  transpilePackages: ['@hackmate/shared'],
  poweredByHeader: false,
  async redirects() {
    return [
      { source: '/', destination: '/organizer/setup', permanent: false },
      { source: '/organizer', destination: '/organizer/setup', permanent: false },
    ];
  },
};
export default nextConfig;
