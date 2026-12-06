import i18n from '../../../i18n';
import { LateSentrySummary } from '../sentry/late-sentry-summary.types';

const summaryTimeZone = 'Europe/Paris';
const localeByLanguage: Record<'en' | 'fr', string> = { en: 'en-GB', fr: 'fr-FR' };
const parisCalendarDay = new Intl.DateTimeFormat('en-CA', { day: '2-digit', month: '2-digit', timeZone: summaryTimeZone, year: 'numeric' });

export function describeLateSentrySummary(summary: LateSentrySummary, lng: 'en' | 'fr'): string {
  return i18n.t('lateSentrySummary', {
    count: summary.detectionCount,
    from: formatParisTime(summary.firstDetectedAt, lng),
    lng,
    to: formatParisTime(summary.lastDetectedAt, lng),
  });
}

function formatParisTime(date: Date, lng: 'en' | 'fr'): string {
  const time = new Intl.DateTimeFormat(localeByLanguage[lng], { hour: '2-digit', hourCycle: 'h23', minute: '2-digit', timeZone: summaryTimeZone }).format(date);

  return isTodayInParis(date) ? time : `${formatParisDay(date, lng)} ${time}`;
}

function formatParisDay(date: Date, lng: 'en' | 'fr'): string {
  return new Intl.DateTimeFormat(localeByLanguage[lng], { day: 'numeric', month: 'short', timeZone: summaryTimeZone }).format(date);
}

function isTodayInParis(date: Date): boolean {
  return parisCalendarDay.format(date) === parisCalendarDay.format(new Date());
}
