import { useQuery } from '@tanstack/react-query';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import type { JSX } from 'react';
import { useCallback, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { type RootStackParamList } from './navigation';
import { appLogger } from './logging';
import { useTheme } from './theme';
import { MainScreen } from './shell/MainScreen';
import { createNavigationTheme } from './shell/navigation-theme';
import { resolveActiveRouteName } from './shell/navigation-logging';
import { useMainStackScreenOptions } from './shell/use-main-stack-screen-options';
import { AuthScreen } from '../screens/AuthScreen';
import { ConsentScreen } from '../screens/ConsentScreen';
import { DeleteAccountScreen } from '../screens/DeleteAccountScreen';
import { OnboardingScreen } from '../screens/OnboardingScreen';
import { shouldRequestConsent } from '../screens/consent/consent-gate.helpers';
import { getConsentStatusUseCase } from '../features/consent/di';
import { deletePushTokenUseCase, pushNotificationService } from '../features/notifications/di';
import { getOnboardingStatusUseCase } from '../features/onboarding/di';
import { getUserLanguageUseCase } from '../features/user/di';
import { useSession } from './session/use-session';

const Stack = createNativeStackNavigator<RootStackParamList>();

export function MobileShell(): JSX.Element {
  const session = useSession();
  const { colors, isDark } = useTheme();
  const { i18n } = useTranslation();
  const mainStackScreenOptions = useMainStackScreenOptions();
  const onboardingQuery = useQuery({
    enabled: session.isReady && !!session.token,
    queryFn: () => getOnboardingStatusUseCase.execute(),
    queryKey: ['onboarding-status'],
  });
  const consentQuery = useQuery({
    enabled: session.isReady && !!session.token,
    queryFn: () => getConsentStatusUseCase.execute(),
    queryKey: ['consent-status'],
  });
  const languageQuery = useQuery({
    enabled: session.isReady && !!session.token,
    queryFn: () => getUserLanguageUseCase.execute(),
    queryKey: ['user-language'],
  });

  const handleLogout = useCallback(async () => {
    try {
      const pushToken = await pushNotificationService.getCachedExpoPushToken();
      if (pushToken) {
        await deletePushTokenUseCase.execute(pushToken);
        await pushNotificationService.clearCachedExpoPushToken();
      }
      await pushNotificationService.clearPushSetupCompleted();
    } catch {
      appLogger.warn('push', 'Push token cleanup failed during logout');
    }
    await session.clearToken();
  }, [session.clearToken]);

  const isOnboardingComplete = onboardingQuery.data?.isComplete === true;
  const isOnboardingResolved = isOnboardingComplete || onboardingQuery.data?.isSkipped === true;
  const isConsentRequestNeeded = shouldRequestConsent(consentQuery.data, isOnboardingComplete);
  const acceptedConsentVersion = consentQuery.data?.acceptedVersion;
  const activeShellGate = resolveActiveShellGate(!!session.token, isConsentRequestNeeded, isOnboardingResolved);

  useEffect(() => {
    if (session.isReady) {
      appLogger.info('nav', `Shell gate → ${activeShellGate}`);
    }
  }, [activeShellGate, session.isReady]);

  useEffect(() => {
    const language = languageQuery.data?.language;
    if (isOnboardingComplete && language && i18n.language !== language) {
      void i18n.changeLanguage(language);
    }
  }, [i18n, isOnboardingComplete, languageQuery.data?.language]);

  if (!session.isReady || (session.token && (onboardingQuery.isLoading || consentQuery.isLoading))) {
    return (
      <SafeAreaView style={{ alignItems: 'center', backgroundColor: colors.systemBackground, flex: 1, justifyContent: 'center' }}>
        <Text style={{ color: colors.label, fontSize: 22, fontWeight: '700' }}>SentryGuard</Text>
      </SafeAreaView>
    );
  }

  return (
    <NavigationContainer
      theme={createNavigationTheme(colors, isDark)}
      onStateChange={(state) => {
        const routeName = resolveActiveRouteName(state);
        if (routeName) {
          appLogger.info('nav', `Screen → ${routeName}`);
        }
      }}
    >
      <Stack.Navigator screenOptions={{ contentStyle: { backgroundColor: colors.systemBackground }, headerShown: false }}>
        {session.token ? (
          isConsentRequestNeeded ? (
            <>
              <Stack.Screen name="Main" options={{ animation: 'none' }}>
                {() => <ConsentScreen acceptedVersion={acceptedConsentVersion} onLogout={handleLogout} />}
              </Stack.Screen>
              <Stack.Screen name="DeleteAccount" options={{ ...mainStackScreenOptions, headerShown: true, presentation: 'card' }}>
                {() => <DeleteAccountScreen onLogout={handleLogout} />}
              </Stack.Screen>
            </>
          ) : isOnboardingResolved ? (
            <Stack.Screen name="Main" options={{ animation: 'none' }}>
              {() => <MainScreen onLogout={handleLogout} />}
            </Stack.Screen>
          ) : (
            <Stack.Screen name="Main" options={{ animation: 'none' }}>
              {() => <OnboardingScreen onComplete={() => void onboardingQuery.refetch()} />}
            </Stack.Screen>
          )
        ) : (
          <Stack.Screen name="Auth" options={{ animation: 'none' }}>
            {() => <AuthScreen onAuthenticated={session.setToken} />}
          </Stack.Screen>
        )}
      </Stack.Navigator>
    </NavigationContainer>
  );
}

function resolveActiveShellGate(hasToken: boolean, isConsentRequestNeeded: boolean, isOnboardingResolved: boolean): string {
  if (!hasToken) {
    return 'Auth';
  }

  if (isConsentRequestNeeded) {
    return 'Consent';
  }

  return isOnboardingResolved ? 'Main' : 'Onboarding';
}
