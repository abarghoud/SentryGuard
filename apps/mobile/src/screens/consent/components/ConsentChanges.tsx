import type { JSX } from 'react';
import { StyleSheet, View } from 'react-native';

import { spacing } from '../../../core/design/metrics';
import { TextVariant } from '../../../core/design/typography';
import { useThemeColors } from '../../../core/theme';
import { AppText } from '../../../core/ui';
import { ConsentChange } from '../../../features/consent/domain/entities';

interface ConsentChangesProps {
  changes: ConsentChange[];
  title: string;
}

export function ConsentChanges({ changes, title }: ConsentChangesProps): JSX.Element {
  const colors = useThemeColors();

  return (
    <View style={styles.container}>
      <AppText variant={TextVariant.Title3}>{title}</AppText>
      {changes.map((change, position) => (
        <View key={`${position}:${change.title}`} style={styles.change}>
          <AppText variant={TextVariant.Headline} color={colors.accent}>
            •
          </AppText>
          <View style={styles.changeText}>
            <AppText variant={TextVariant.Headline}>{change.title}</AppText>
            <AppText variant={TextVariant.Body} color={colors.secondaryLabel}>
              {change.description}
            </AppText>
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  change: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  changeText: {
    flex: 1,
    gap: spacing.xs,
  },
  container: {
    gap: spacing.md,
  },
});
