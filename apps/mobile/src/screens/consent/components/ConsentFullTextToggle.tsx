import type { JSX } from 'react';
import { Pressable, StyleSheet } from 'react-native';

import { spacing } from '../../../core/design/metrics';
import { TextVariant } from '../../../core/design/typography';
import { useThemeColors } from '../../../core/theme';
import { AppText, Icon } from '../../../core/ui';

interface ConsentFullTextToggleProps {
  isExpanded: boolean;
  label: string;
  onPress(): void;
}

export function ConsentFullTextToggle({ isExpanded, label, onPress }: ConsentFullTextToggleProps): JSX.Element {
  const colors = useThemeColors();

  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="button"
      accessibilityState={{ expanded: isExpanded }}
      onPress={onPress}
      style={[styles.row, { borderTopColor: colors.separator }]}
    >
      <AppText variant={TextVariant.Subhead} color={colors.accent} style={styles.label}>
        {label}
      </AppText>
      <Icon name={isExpanded ? 'chevron.up' : 'chevron.down'} size={14} color={colors.accent} weight="semibold" />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  label: {
    flex: 1,
  },
  row: {
    alignItems: 'center',
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: spacing.sm,
    paddingTop: spacing.md,
  },
});
