interface WebappSunsetBannerProps {
  ctaLabel: string;
  message: string;
}

export function WebappSunsetBanner({ ctaLabel, message }: WebappSunsetBannerProps) {
  return (
    <div
      role="status"
      className="bg-red-50 dark:bg-red-900/20 border-b border-red-200 dark:border-red-800"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <p className="text-sm font-medium text-red-800 dark:text-red-200">{message}</p>
        <a
          href="/download"
          className="inline-flex items-center justify-center gap-2 px-4 py-2 bg-red-600 hover:bg-red-700 text-white text-sm font-medium rounded-lg transition-colors duration-200 shrink-0"
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"
            />
          </svg>
          {ctaLabel}
        </a>
      </div>
    </div>
  );
}
