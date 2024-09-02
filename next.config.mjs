/** @type {import('next').NextConfig} */
const nextConfig = {
    redirects: async () => {
       return [
        {
            source: '/',
            destination: '/lab',
            permanent: true,
        }
       ];
    },
};

export default nextConfig;
