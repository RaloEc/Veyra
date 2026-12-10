import React from 'react';
import { Text, View, StyleProp, TextStyle, ViewStyle } from 'react-native';
import { useVeyraTheme } from '../../theme/useVeyraTheme';

export interface IndexWordmarkProps {
  fontSize?: number;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
  color?: string;
  dotColor?: string;
}

/**
 * Wordmark oficial de Index:
 * - Space Grotesk Bold (700)
 * - Minúsculas ("index") con tracking -0.03em
 * - Punto de la "i" en teal (#116b67 light / #2DD4BF dark)
 * - Texto grafito (#18181B) en light mode, blanco hueso (#FAFAFA) en dark mode
 */
export const IndexWordmark: React.FC<IndexWordmarkProps> = ({
  fontSize = 18,
  style,
  textStyle,
  color,
  dotColor,
}) => {
  const { isDark } = useVeyraTheme();
  const resolvedTextColor = color ?? (isDark ? '#FAFAFA' : '#18181B');
  const resolvedDotColor = dotColor ?? (isDark ? '#2DD4BF' : '#116b67');
  const dotSize = Math.max(3, Math.round(fontSize * 0.19));
  const letterSpacing = Number((-0.03 * fontSize).toFixed(2));

  return (
    <View style={[{ flexDirection: 'row', alignItems: 'baseline' }, style]}>
      <View style={{ position: 'relative', alignItems: 'center' }}>
        <Text
          style={[
            {
              fontFamily: 'SpaceGroteskBold',
              fontWeight: '700',
              fontSize,
              lineHeight: Math.round(fontSize * 1.1),
              letterSpacing,
              color: resolvedTextColor,
            },
            textStyle,
          ]}
        >
          ı
        </Text>
        <View
          style={{
            position: 'absolute',
            top: Math.round(fontSize * 0.08),
            width: dotSize,
            height: dotSize,
            borderRadius: dotSize / 2,
            backgroundColor: resolvedDotColor,
          }}
        />
      </View>
      <Text
        style={[
          {
            fontFamily: 'SpaceGroteskBold',
            fontWeight: '700',
            fontSize,
            lineHeight: Math.round(fontSize * 1.1),
            letterSpacing,
            color: resolvedTextColor,
          },
          textStyle,
        ]}
      >
        ndex
      </Text>
    </View>
  );
};
