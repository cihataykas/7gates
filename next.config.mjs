/** @type {import('next').NextConfig} */
const nextConfig = {
    reactStrictMode: false,
    // Built as plain files (out/) and served by Cloudflare Pages: the site has no server code.
    output: 'export',
    images: { unoptimized: true },
};

export default nextConfig;
