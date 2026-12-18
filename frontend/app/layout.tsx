import type { Metadata } from 'next';
import { Public_Sans } from 'next/font/google';
import localFont from 'next/font/local';
import { ThemeProvider } from '@/components/app/theme-provider';
import { ThemeToggle } from '@/components/app/theme-toggle';
import { BRAND } from '@/lib/brand';
import { cn } from '@/lib/shadcn/utils';
import '@/styles/globals.css';

const publicSans = Public_Sans({
  variable: '--font-public-sans',
  subsets: ['latin'],
});

const commitMono = localFont({
  display: 'swap',
  variable: '--font-commit-mono',
  src: [
    {
      path: '../fonts/CommitMono-400-Regular.otf',
      weight: '400',
      style: 'normal',
    },
    {
      path: '../fonts/CommitMono-700-Regular.otf',
      weight: '700',
      style: 'normal',
    },
    {
      path: '../fonts/CommitMono-400-Italic.otf',
      weight: '400',
      style: 'italic',
    },
    {
      path: '../fonts/CommitMono-700-Italic.otf',
      weight: '700',
      style: 'italic',
    },
  ],
});

const SITE_URL = process.env.SITE_URL;

export const metadata: Metadata = {
  ...(SITE_URL ? { metadataBase: new URL(SITE_URL) } : {}),
  title: `${BRAND.name} · by ${BRAND.author.name}`,
  description: BRAND.tagline,
  authors: [{ name: BRAND.author.name, url: BRAND.author.linkedin }],
  creator: BRAND.author.name,
  openGraph: {
    type: 'website',
    title: BRAND.name,
    description: BRAND.tagline,
    siteName: BRAND.name,
  },
  twitter: { card: 'summary_large_image', title: BRAND.name, description: BRAND.tagline },
  // Shared privately (resume, recruiters), so keep it out of search results.
  robots: { index: false, follow: false },
};

interface RootLayoutProps {
  children: React.ReactNode;
}

export default function RootLayout({ children }: RootLayoutProps) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={cn(
        publicSans.variable,
        commitMono.variable,
        'scroll-smooth font-sans antialiased'
      )}
    >
      <body className="overflow-x-hidden">
        <ThemeProvider
          attribute="class"
          defaultTheme="system"
          enableSystem
          disableTransitionOnChange
        >
          <header className="pointer-events-none fixed top-0 left-0 z-50 hidden w-full flex-row items-center justify-between p-6 md:flex">
            <span className="flex items-center gap-2 text-sm font-semibold">
              <span
                aria-hidden="true"
                className="bg-primary text-primary-foreground grid size-6 place-items-center rounded-md font-mono text-[11px] font-bold"
              >
                {BRAND.monogram}
              </span>
              {BRAND.name}
            </span>
            <a
              href={BRAND.author.linkedin}
              target="_blank"
              rel="noopener noreferrer"
              className="text-muted-foreground hover:text-foreground pointer-events-auto font-mono text-xs font-bold tracking-wider uppercase"
            >
              by {BRAND.author.name}
            </a>
          </header>

          {children}
          <div className="group fixed bottom-0 left-1/2 z-50 mb-2 -translate-x-1/2">
            <ThemeToggle className="translate-y-20 transition-transform delay-150 duration-300 group-hover:translate-y-0" />
          </div>
        </ThemeProvider>
      </body>
    </html>
  );
}
