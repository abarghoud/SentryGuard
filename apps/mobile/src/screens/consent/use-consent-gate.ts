import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { resolveSupportedLanguage } from '../../core/i18n';
import type { RootStackParamList } from '../../core/navigation';
import { acceptConsentUseCase, getConsentTextUseCase } from '../../features/consent/di';
import { listConsentChanges, shouldShowFullConsentText } from './consent-gate.helpers';

export function useConsentGate(acceptedVersion: string | undefined) {
  const { i18n, t } = useTranslation();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const queryClient = useQueryClient();
  const language = resolveSupportedLanguage(i18n.language);
  const [isFullTextExpanded, setIsFullTextExpanded] = useState(false);

  const consentTextQuery = useQuery({
    queryFn: () => getConsentTextUseCase.execute(language, acceptedVersion),
    queryKey: ['consent-text', language, acceptedVersion],
  });

  const acceptConsentMutation = useMutation({
    mutationFn: acceptConsentUseCase.execute.bind(acceptConsentUseCase),
    onSuccess: async () => {
      await queryClient.invalidateQueries();
    },
  });

  const changes = useMemo(() => listConsentChanges(consentTextQuery.data), [consentTextQuery.data]);
  const hasChanges = changes.length > 0;
  const isFullTextVisible = useMemo(() => shouldShowFullConsentText(changes, isFullTextExpanded), [changes, isFullTextExpanded]);
  const consentText = useMemo(() => consentTextQuery.data?.text ?? t('onboarding.consentUnavailable'), [consentTextQuery.data, t]);
  const onToggleFullText = useCallback(() => setIsFullTextExpanded((isExpanded) => !isExpanded), []);
  const onOpenAccountDeletion = useCallback(() => navigation.navigate('DeleteAccount'), [navigation]);

  return {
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
  };
}
