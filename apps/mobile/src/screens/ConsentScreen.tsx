import type { JSX } from 'react';
import { StyleSheet, View } from 'react-native';

import { spacing } from '../core/design/metrics';
import { TextVariant } from '../core/design/typography';
import { useThemeColors } from '../core/theme';
import { AppText, GlassButton, GlassButtonVariant } from '../core/ui';
import { ConsentChanges } from './consent/components/ConsentChanges';
import { ConsentFullTextToggle } from './consent/components/ConsentFullTextToggle';
import { useConsentGate } from './consent/use-consent-gate';
import { OnboardingFrame } from './onboarding/components/OnboardingFrame';
import { PrimaryButton } from './onboarding/components/PrimaryButton';
import { SecondaryButton } from './onboarding/components/SecondaryButton';
import { resolveError } from './onboarding/onboarding.helpers';

interface ConsentScreenProps {
  acceptedVersion?: string;
  onLogout(): Promise<void>;
}

export function ConsentScreen({ acceptedVersion, onLogout }: ConsentScreenProps): JSX.Element {
  const colors = useThemeColors();
  const {
    acceptConsentMutation,
    changes,
    consentText,
    consentTextQuery,
    hasChanges,
    isFullTextExpanded,
    isFullTextVisible,
    onOpenAccountDeletion,
    onToggleFullText,
    t,
  } = useConsentGate(acceptedVersion);

  return (
    <OnboardingFrame
      kicker={t('consentGate.kicker')}
      title={t('consentGate.title')}
      subtitle={t('consentGate.subtitle')}
      t={t}
      message={resolveError(acceptConsentMutation.error) ?? resolveError(consentTextQuery.error)}
      actions={
        <>
          <PrimaryButton
            disabled={acceptConsentMutation.isPending || !consentTextQuery.data}
            label={acceptConsentMutation.isPending ? t('onboarding.accepting') : t('onboarding.accept')}
            onPress={() => {
              if (consentTextQuery.data) {
                acceptConsentMutation.mutate(consentTextQuery.data);
              }
            }}
          />
          <SecondaryButton label={t('settings.logout')} onPress={() => void onLogout()} />
          <GlassButton destructive label={t('settings.deleteAccount')} onPress={onOpenAccountDeletion} variant={GlassButtonVariant.Secondary} />
        </>
      }
    >
      <View style={styles.body}>
        {hasChanges ? <ConsentChanges changes={changes} title={t('consentGate.changesTitle')} /> : null}
        {hasChanges ? (
          <ConsentFullTextToggle
            isExpanded={isFullTextExpanded}
            label={isFullTextExpanded ? t('consentGate.hideFullText') : t('consentGate.readFullText')}
            onPress={onToggleFullText}
          />
        ) : null}
        {isFullTextVisible ? (
          <AppText android_hyphenationFrequency="full" variant={TextVariant.Footnote} color={colors.secondaryLabel} style={styles.paragraph}>
            {consentText}
          </AppText>
        ) : null}
      </View>
    </OnboardingFrame>
  );
}

const styles = StyleSheet.create({
  body: {
    gap: spacing.md,
  },
  paragraph: {
    textAlign: 'justify',
  },
});
