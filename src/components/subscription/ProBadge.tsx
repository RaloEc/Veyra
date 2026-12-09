import React from 'react';
import { View, Text, StyleSheet, ViewStyle, StyleProp } from 'react-native';
import { Crown } from '@tamagui/lucide-icons';

export interface ProBadgeProps {
  size?: 'xs' | 'sm';
  label?: string;
  style?: StyleProp<ViewStyle>;
}

export const ProBadge: React.FC<ProBadgeProps> = ({
  size = 'xs',
  label = 'PRO',
  style,
}) => {
  const isSm = size === 'sm';
  return (
    <View style={[styles.badge, isSm ? styles.badgeSm : styles.badgeXs, style]}>
      <Crown size={isSm ? 12 : 10} color="#F59E0B" />
      <Text style={[styles.text, isSm ? styles.textSm : styles.textXs]}>{label}</Text>
    </View>
  );
};

const styles = StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(245, 158, 11, 0.35)',
    backgroundColor: 'rgba(245, 158, 11, 0.14)',
  },
  badgeXs: {
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  badgeSm: {
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  text: {
    color: '#F59E0B',
    fontWeight: '700',
    letterSpacing: 0.4,
  },
  textXs: {
    fontSize: 9.5,
  },
  textSm: {
    fontSize: 11,
  },
});
