import type { JSX } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import ReanimatedSwipeable from 'react-native-gesture-handler/ReanimatedSwipeable';
import Animated, { type SharedValue, useAnimatedStyle } from 'react-native-reanimated';

import { radius, spacing } from '../../../core/design/metrics';
import { TextVariant } from '../../../core/design/typography';
import { useThemeColors } from '../../../core/theme';
import { AppText, Icon, Surface } from '../../../core/ui';
import { AlertEvent } from '../../../features/alerts/domain/entities';
import {
  formatAlertDate,
  isSuppressedByQuietLocation,
  resolveAlertIcon,
  resolveAlertMessageKey,
  resolveAlertTitleKey,
  resolveAlertTone,
} from '../alerts.helpers';

interface AlertCardProps {
  alert: AlertEvent;
  isSelected?: boolean;
  isUnread: boolean;
  language: string;
  onDelete(): void;
  onSelect?(): void;
  t(key: string): string;
}

export function AlertCard({ alert, isSelected = false, isUnread, language, onDelete, onSelect, t }: AlertCardProps): JSX.Element {
  const colors = useThemeColors();
  const tone = resolveAlertTone(alert, colors);

  const surface = (
    <Surface style={[styles.card, isSelected ? [styles.selectedCard, { borderColor: colors.accent }] : null]}>
      <View style={[styles.iconWrap, { backgroundColor: tone.background }]}>
        <Icon name={resolveAlertIcon(alert)} size={18} color={tone.icon} />
      </View>
      <View style={styles.cardText}>
        <View style={styles.cardHeader}>
          <View style={styles.titleWrap}>
            {isUnread ? (
              <View
                accessible
                accessibilityLabel={t('alerts.unread')}
                style={[styles.unreadDot, { backgroundColor: colors.accent }]}
              />
            ) : null}
            <AppText variant={TextVariant.Headline} style={styles.cardTitle}>
              {t(resolveAlertTitleKey(alert))}
            </AppText>
            {alert.muted ? (
              <View
                accessible
                accessibilityLabel={t('alerts.muted')}
                style={[styles.mutedBadge, { backgroundColor: colors.secondaryFill }]}
              >
                <Icon name="bell.slash.fill" size={10} color={colors.secondaryLabel} />
                <AppText variant={TextVariant.Caption2} color={colors.secondaryLabel}>
                  {t('alerts.muted')}
                </AppText>
              </View>
            ) : null}
            {isSuppressedByQuietLocation(alert) ? (
              <View
                accessible
                accessibilityLabel={t('alerts.quietLocation')}
                style={[styles.mutedBadge, { backgroundColor: colors.secondaryFill }]}
              >
                <Icon name="moon.fill" size={10} color={colors.secondaryLabel} />
                <AppText variant={TextVariant.Caption2} color={colors.secondaryLabel}>
                  {t('alerts.quietLocation')}
                </AppText>
              </View>
            ) : null}
          </View>
          <AppText variant={TextVariant.Caption1} color={colors.secondaryLabel}>
            {formatAlertDate(alert.created_at, language)}
          </AppText>
        </View>
        <AppText variant={TextVariant.Subhead} color={colors.secondaryLabel}>
          {t(resolveAlertMessageKey(alert))}
        </AppText>
        <AppText variant={TextVariant.Caption1} color={colors.secondaryLabel}>
          {alert.vehicle_display_name ?? alert.vin}
        </AppText>
      </View>
    </Surface>
  );
  const card = onSelect ? (
    <Pressable accessibilityRole="button" accessibilityState={{ selected: isSelected }} onPress={onSelect}>
      {surface}
    </Pressable>
  ) : (
    surface
  );

  if (Platform.OS === 'web') {
    return card;
  }

  return (
    <ReanimatedSwipeable
      friction={2}
      overshootRight={false}
      rightThreshold={48}
      renderRightActions={(progress) => (
        <DeleteAction
          accessibilityLabel={t('alerts.delete')}
          backgroundColor={colors.criticalFill}
          iconColor={colors.onCritical}
          onPress={onDelete}
          progress={progress}
        />
      )}
      onSwipeableOpen={(direction) => {
        if (direction === 'right') {
          onDelete();
        }
      }}
    >
      {card}
    </ReanimatedSwipeable>
  );
}

interface DeleteActionProps {
  accessibilityLabel: string;
  backgroundColor: string;
  iconColor: string;
  onPress(): void;
  progress: SharedValue<number>;
}

function DeleteAction({ accessibilityLabel, backgroundColor, iconColor, onPress, progress }: DeleteActionProps): JSX.Element {
  const visibilityStyle = useAnimatedStyle(() => ({ opacity: progress.value > 0 ? 1 : 0 }));

  return (
    <Animated.View style={[styles.deleteAction, { backgroundColor }, visibilityStyle]}>
      <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel} onPress={onPress} style={styles.deleteActionButton}>
        <Icon name="trash.fill" size={20} color={iconColor} />
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  cardHeader: {
    alignItems: 'flex-start',
    flexDirection: 'row',
    gap: spacing.sm,
    justifyContent: 'space-between',
  },
  cardText: {
    flex: 1,
    gap: spacing.xs,
  },
  cardTitle: {
    flex: 1,
  },
  deleteAction: {
    borderRadius: radius.card,
    marginLeft: spacing.sm,
    width: 72,
  },
  deleteActionButton: {
    alignItems: 'center',
    flex: 1,
    justifyContent: 'center',
  },
  iconWrap: {
    alignItems: 'center',
    borderRadius: 10,
    height: 36,
    justifyContent: 'center',
    width: 36,
  },
  mutedBadge: {
    alignItems: 'center',
    borderRadius: radius.capsule,
    flexDirection: 'row',
    gap: spacing.xs,
    paddingHorizontal: spacing.xs + 2,
    paddingVertical: 2,
  },
  selectedCard: {
    borderWidth: 2,
  },
  titleWrap: {
    alignItems: 'center',
    flex: 1,
    flexDirection: 'row',
    gap: spacing.sm,
  },
  unreadDot: {
    borderRadius: radius.capsule,
    height: 8,
    width: 8,
  },
});
