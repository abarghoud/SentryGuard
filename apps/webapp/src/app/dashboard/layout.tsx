'use client';

import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useRouter, usePathname } from 'next/navigation';
import Link from 'next/link';
import { useAuthQuery } from '../../features/auth/di';
import { useConsentQuery } from '../../features/consent/di';
import { useOnboardingQuery } from '../../features/onboarding/di';
import BetaBadge from '../../components/BetaBadge';
import MissingScopesBanner from '../../components/MissingScopesBanner';
import { WebappSunsetBanner } from '../../components/WebappSunsetBanner';
import { DiscordLink } from '../../components/DiscordLink';
import LanguageSwitcher from '../../components/LanguageSwitcher';
import { ScopeError } from '../../core/api/api-client';

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { t } = useTranslation('common');
  const { query: authQuery, logoutMutation } = useAuthQuery();
  const scopeError = authQuery.error instanceof ScopeError ? authQuery.error : null;
  const { data: authData, isLoading } = authQuery;
  const isAuthenticated = authData?.status.authenticated ?? false;
  const profile = authData?.profile;

  const logout = async () => {
    try {
      await logoutMutation.mutateAsync();
      router.push('/dashboard');
    } catch (error) {
      console.error('Logout failed:', error);
    }
  };
  const { query: consentQuery } = useConsentQuery();
  const { data: status, isLoading: consentLoading } = consentQuery;
  const hasConsent = status?.hasConsent ?? false;
  const { query: onboardingQuery } = useOnboardingQuery();
  const { data: onboardingData, isLoading: onboardingLoading } = onboardingQuery;
  const isOnboardingComplete = onboardingData?.isComplete ?? false;
  const pendingAnnouncementKey = onboardingData?.pendingAnnouncementKey ?? null;
  const router = useRouter();
  const pathname = usePathname();
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  const handleFixScopes = () => {
    const missingScopes = scopeError?.missingScopes.join(',') || '';
    const currentPath = pathname;
    router.push(
      `/scopes-fix?missing=${missingScopes}&return=${encodeURIComponent(
        currentPath
      )}`
    );
  };

  const onMobileMenuToggle = () => {
    setIsMobileMenuOpen(!isMobileMenuOpen);
  };

  const onNavigationLinkClick = () => {
    setIsMobileMenuOpen(false);
  };

  useEffect(() => {
    if (!isLoading && !isAuthenticated) {
      router.push('/');
    }
  }, [isAuthenticated, isLoading, router]);

  useEffect(() => {
    if (!consentLoading && isAuthenticated && !hasConsent) {
      router.push('/consent');
    }
  }, [isAuthenticated, hasConsent, consentLoading, router]);

  useEffect(() => {
    if (!onboardingLoading && isAuthenticated && hasConsent && (!isOnboardingComplete || pendingAnnouncementKey !== null)) {
      router.push('/onboarding');
    }
  }, [isAuthenticated, hasConsent, isOnboardingComplete, pendingAnnouncementKey, onboardingLoading, router]);

  if (isLoading || consentLoading || onboardingLoading) {
    return (
      <div className="min-h-screen bg-gray-50 dark:bg-gray-900 flex items-center justify-center">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-red-600"></div>
      </div>
    );
  }

  if (!isAuthenticated || !hasConsent || !isOnboardingComplete || pendingAnnouncementKey !== null) {
    return null;
  }

  const navigation = [
    {
      name: t('Dashboard'),
      href: '/dashboard',
      icon: 'M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6',
    },
    {
      name: t('Vehicles'),
      href: '/dashboard/vehicles',
      icon: 'M12 5.362l2.475-3.026h-4.95L12 5.362zm-2.475 4.07L7.05 6.406 2.475 11.93h7.05v-2.5zm4.95 0v2.5h7.05l-4.575-5.525-2.475 3.025zM12 14.407l2.475 3.025 2.475-3.025H12zm-6.525-2.407L2 19.594h9V12H5.475zm13.05 0H14v7.594h9L19.525 12z',
    },
    {
      name: t('Telegram'),
      href: '/dashboard/telegram',
      icon: 'M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10c5.51 0 10-4.48 10-10S17.51 2 12 2zm4.64 6.8c-.15 1.58-.8 5.42-1.13 7.19-.14.75-.42 1-.68 1.03-.58.05-1.02-.38-1.58-.75-.88-.58-1.38-.94-2.23-1.5-.99-.65-.35-1.01.22-1.59.15-.15 2.71-2.48 2.76-2.69a.2.2 0 00-.05-.18c-.06-.05-.14-.03-.21-.02-.09.02-1.49.95-4.22 2.79-.4.27-.76.41-1.08.4-.36-.01-1.04-.2-1.55-.37-.63-.2-1.12-.31-1.08-.66.02-.18.27-.36.74-.55 2.92-1.27 4.86-2.11 5.83-2.51 2.78-1.16 3.35-1.36 3.73-1.36.08 0 .27.02.39.12.1.08.13.19.14.27-.01.06.01.24 0 .38z',
    },
    {
      name: t('FAQ'),
      href: '/dashboard/faq',
      icon: 'M8.228 9c.549-1.165 2.03-2 3.772-2 2.21 0 4 1.343 4 3 0 1.4-1.278 2.575-3.006 2.907-.542.104-.994.54-.994 1.093m0 3h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z',
    },
    {
      name: t('Settings'),
      href: '/dashboard/settings',
      icon: 'M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z M15 12a3 3 0 11-6 0 3 3 0 016 0z',
    },
  ];

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900">
      <WebappSunsetBanner
        ctaLabel={t('Download the app')}
        message={t('The SentryGuard web dashboard is closing soon. Everything now happens in the mobile app: download it and sign in with the same Tesla account. Your Telegram alerts keep working.')}
      />
      {scopeError ? (
        <div className="bg-yellow-50 dark:bg-yellow-900/20 border-b border-yellow-200 dark:border-yellow-800">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4">
            <MissingScopesBanner
              missingScopes={scopeError.missingScopes}
              onFixClick={handleFixScopes}
            />
          </div>
        </div>
      ) : null}

      <nav className="bg-white dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex justify-between h-16">
            <div className="flex">
              <div className="flex-shrink-0 flex items-center">
                <Link href="/dashboard" className="flex items-center gap-2">
                  <img
                    src="/sentry-guard-logo.webp"
                    alt="SentryGuard Logo"
                    className="w-14 h-14 object-contain"
                  />
                  <div className="flex items-center gap-2">
                    <span className="text-xl font-bold text-gray-900 dark:text-white">
                      {t('SentryGuard')}
                    </span>
                    <BetaBadge className="sm:hidden" />
                  </div>
                </Link>
              </div>
              <div className="hidden sm:ml-6 sm:flex sm:space-x-8">
                {navigation.map((item) => {
                  const isActive = pathname === item.href;
                  return (
                    <Link
                      key={item.name}
                      href={item.href}
                      className={`inline-flex items-center px-1 pt-1 border-b-2 text-sm font-medium ${
                        isActive
                          ? 'border-red-600 text-gray-900 dark:text-white'
                          : 'border-transparent text-gray-500 hover:border-gray-300 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-300'
                      }`}
                    >
                      {item.name}
                    </Link>
                  );
                })}
              </div>
            </div>
            <div className="hidden sm:flex items-center gap-4">
              <LanguageSwitcher className="w-auto" variant="minimal" />
              <DiscordLink className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-indigo-100 hover:bg-indigo-200 text-indigo-700 rounded-md transition-colors duration-200 text-sm font-medium">
                Discord
              </DiscordLink>
              {profile ? (
                <div className="hidden sm:flex items-center gap-2">
                  <BetaBadge />
                  <span className="text-sm text-gray-700 dark:text-gray-300">
                    {profile.full_name || profile.email || 'User'}
                  </span>
                </div>
              ) : null}
              <button
                onClick={logout}
                className="inline-flex items-center px-4 py-2 border border-gray-300 dark:border-gray-600 text-sm font-medium rounded-md text-gray-700 dark:text-gray-200 bg-white dark:bg-gray-800 hover:bg-gray-50 dark:hover:bg-gray-700"
              >
                {t('Logout')}
              </button>
            </div>
            <div className="flex items-center sm:hidden">
              <button
                onClick={onMobileMenuToggle}
                className="inline-flex items-center justify-center p-2 rounded-md text-gray-500 hover:text-gray-700 hover:bg-gray-100 dark:text-gray-400 dark:hover:text-gray-300 dark:hover:bg-gray-700 focus:outline-none focus:ring-2 focus:ring-inset focus:ring-red-600"
                aria-expanded={isMobileMenuOpen}
              >
                <span className="sr-only">Open main menu</span>
                <svg
                  className={`${isMobileMenuOpen ? 'hidden' : 'block'} h-6 w-6`}
                  xmlns="http://www.w3.org/2000/svg"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M4 6h16M4 12h16M4 18h16"
                  />
                </svg>
                <svg
                  className={`${isMobileMenuOpen ? 'block' : 'hidden'} h-6 w-6`}
                  xmlns="http://www.w3.org/2000/svg"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M6 18L18 6M6 6l12 12"
                  />
                </svg>
              </button>
            </div>
          </div>
        </div>

        <div
          className={`sm:hidden overflow-hidden transition-all duration-300 ease-in-out ${
            isMobileMenuOpen ? 'max-h-screen opacity-100' : 'max-h-0 opacity-0'
          }`}
        >
          <div className="pt-2 pb-3 space-y-1">
            {navigation.map((item) => {
              const isActive = pathname === item.href;
              return (
                <Link
                  key={item.name}
                  href={item.href}
                  onClick={onNavigationLinkClick}
                  className={`block pl-3 pr-4 py-2 border-l-4 text-base font-medium ${
                    isActive
                      ? 'border-red-600 text-red-600 bg-red-50 dark:bg-red-900/20'
                      : 'border-transparent text-gray-500 hover:bg-gray-50 hover:border-gray-300 hover:text-gray-700 dark:text-gray-400 dark:hover:bg-gray-700'
                  }`}
                >
                  {item.name}
                </Link>
              );
            })}
          </div>
          <div className="pt-4 pb-3 border-t border-gray-200 dark:border-gray-700">
            <div className="px-4 space-y-3">
              {profile ? (
                <div className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300 mb-3">
                  <BetaBadge />
                  <span>{profile.full_name || profile.email || 'User'}</span>
                </div>
              ) : null}
              <LanguageSwitcher className="w-full" variant="minimal" />
              <DiscordLink className="w-full flex items-center justify-center gap-2 px-4 py-2 bg-indigo-100 hover:bg-indigo-200 text-indigo-700 rounded-md transition-colors duration-200 text-sm font-medium">
                Discord
              </DiscordLink>
              <button
                onClick={logout}
                className="w-full flex items-center justify-center px-4 py-2 border border-gray-300 dark:border-gray-600 text-sm font-medium rounded-md text-gray-700 dark:text-gray-200 bg-white dark:bg-gray-800 hover:bg-gray-50 dark:hover:bg-gray-700"
              >
                {t('Logout')}
              </button>
            </div>
          </div>
        </div>
      </nav>

      <main className="max-w-7xl mx-auto py-6 sm:px-6 lg:px-8">{children}</main>
    </div>
  );
}
