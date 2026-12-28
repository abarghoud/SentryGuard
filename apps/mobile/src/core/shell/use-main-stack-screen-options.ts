import type { NativeStackNavigationOptions } from '@react-navigation/native-stack';
import { useMemo } from 'react';

import { TextVariant, textStyle } from '../design/typography';
import { useHorizontalScreenInsets } from '../design/use-screen-inset';
import { useTheme } from '../theme';

export function useMainStackScreenOptions(): NativeStackNavigationOptions {
  const { colors } = useTheme();
  const { paddingLeft, paddingRight } = useHorizontalScreenInsets();

  return useMemo(
    () => ({
      contentStyle: [{ backgroundColor: colors.systemGroupedBackground }, { paddingLeft, paddingRight }],
      headerBackButtonDisplayMode: 'minimal',
      headerShadowVisible: false,
      headerStyle: { backgroundColor: colors.systemGroupedBackground },
      headerTintColor: colors.accent,
      headerTitleStyle: { color: colors.label, fontSize: textStyle(TextVariant.Headline).fontSize, fontWeight: '600' },
    }),
    [colors, paddingLeft, paddingRight]
  );
}
